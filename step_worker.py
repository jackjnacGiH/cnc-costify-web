"""Hard-cancellable, bounded STEP work without importing the application server.

The parent caches immutable encoded results, not OCC objects. Every native job
owns a child process and private snapshot directory; a timeout terminates and
reaps that child before its admission slot can be reused.
"""
from collections import OrderedDict
import atexit
import base64
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import threading
import time


METRIC_OPERATIONS = ('compute_step_volume', 'compute_step_area', 'compute_step_mass_properties')
SINGLE_OPERATIONS = METRIC_OPERATIONS + ('analyze_single_step_file', 'build_single_step_preview')
ASSEMBLY_OPERATIONS = ('extract_xcaf_assembly_geometry', 'extract_xcaf_assembly_inventory', 'build_xcaf_part_preview')
ALLOWED_OPERATIONS = frozenset(SINGLE_OPERATIONS + ASSEMBLY_OPERATIONS)
MAX_RESULT_BYTES = 128 * 1024 * 1024


class StepBackendBusyError(RuntimeError):
    pass


class StepJobCancelledError(RuntimeError):
    """Display-only work was superseded; no real analysis is canceled."""


class StepJobTerminationError(RuntimeError):
    """Cancelable preview teardown could not be confirmed; restart is required."""


def _check_cancelled(cancel_event):
    if cancel_event is not None and cancel_event.is_set():
        raise StepJobCancelledError('STEP preview was superseded by foreground analysis')


class StepWorkerFailure(RuntimeError):
    def __init__(self, error):
        super().__init__(error.get('message') or 'STEP worker failed')
        self.code = error.get('code')
        self.solid_count = error.get('solid_count')
        self.status_code = error.get('status_code', 422)


def _worker_environment():
    # Deliberate allowlist: no AI keys, auth tokens, app config paths, or proxy
    # credentials are inherited by the CAD-only child.
    allowed = {'SYSTEMROOT', 'WINDIR', 'COMSPEC', 'PATH', 'PATHEXT', 'TEMP', 'TMP',
               'LANG', 'LC_ALL', 'LD_LIBRARY_PATH', 'DYLD_LIBRARY_PATH', 'CASROOT'}
    return {key: value for key, value in os.environ.items()
            if key.upper() in allowed or key.startswith(('CSF_', '_PYI_'))}


def _worker_command():
    if getattr(sys, 'frozen', False):
        return [sys.executable, '--cnc-step-worker']
    return [sys.executable, '-B', str(Path(__file__).resolve()), '--cnc-step-worker']


class _WindowsJob:
    """Own the complete worker/onefile-bootloader tree, not just its first PID."""
    def __init__(self, process):
        import ctypes
        from ctypes import wintypes

        class BasicLimits(ctypes.Structure):
            _fields_ = [('PerProcessUserTimeLimit', ctypes.c_longlong),
                        ('PerJobUserTimeLimit', ctypes.c_longlong), ('LimitFlags', wintypes.DWORD),
                        ('MinimumWorkingSetSize', ctypes.c_size_t), ('MaximumWorkingSetSize', ctypes.c_size_t),
                        ('ActiveProcessLimit', wintypes.DWORD), ('Affinity', ctypes.c_size_t),
                        ('PriorityClass', wintypes.DWORD), ('SchedulingClass', wintypes.DWORD)]

        class IoCounters(ctypes.Structure):
            _fields_ = [(name, ctypes.c_ulonglong) for name in
                        ('ReadOperationCount', 'WriteOperationCount', 'OtherOperationCount',
                         'ReadTransferCount', 'WriteTransferCount', 'OtherTransferCount')]

        class ExtendedLimits(ctypes.Structure):
            _fields_ = [('BasicLimitInformation', BasicLimits), ('IoInfo', IoCounters),
                        ('ProcessMemoryLimit', ctypes.c_size_t), ('JobMemoryLimit', ctypes.c_size_t),
                        ('PeakProcessMemoryUsed', ctypes.c_size_t), ('PeakJobMemoryUsed', ctypes.c_size_t)]

        self._kernel = ctypes.WinDLL('kernel32', use_last_error=True)
        self._kernel.CreateJobObjectW.argtypes = (ctypes.c_void_p, wintypes.LPCWSTR)
        self._kernel.CreateJobObjectW.restype = wintypes.HANDLE
        self._kernel.SetInformationJobObject.argtypes = (wintypes.HANDLE, ctypes.c_int,
                                                        ctypes.c_void_p, wintypes.DWORD)
        self._kernel.AssignProcessToJobObject.argtypes = (wintypes.HANDLE, wintypes.HANDLE)
        self._kernel.TerminateJobObject.argtypes = (wintypes.HANDLE, wintypes.UINT)
        self._kernel.CloseHandle.argtypes = (wintypes.HANDLE,)
        self._lock = threading.Lock()
        self._handle = self._kernel.CreateJobObjectW(None, None)
        if not self._handle:
            raise ctypes.WinError(ctypes.get_last_error())
        try:
            limits = ExtendedLimits()
            limits.BasicLimitInformation.LimitFlags = 0x00002000  # KILL_ON_JOB_CLOSE
            if not self._kernel.SetInformationJobObject(self._handle, 9, ctypes.byref(limits), ctypes.sizeof(limits)):
                raise ctypes.WinError(ctypes.get_last_error())
            if not self._kernel.AssignProcessToJobObject(self._handle, int(process._handle)):
                error = ctypes.get_last_error()
                if process.poll() is None:
                    raise ctypes.WinError(error)
        except BaseException:
            self.close()
            raise

    def terminate(self):
        with self._lock:
            if self._handle:
                self._kernel.TerminateJobObject(self._handle, 1)

    def resume(self, process):
        """Resume its suspended primary thread only after tree ownership exists."""
        import ctypes
        from ctypes import wintypes

        class ThreadEntry(ctypes.Structure):
            _fields_ = [('dwSize', wintypes.DWORD), ('cntUsage', wintypes.DWORD),
                        ('th32ThreadID', wintypes.DWORD), ('th32OwnerProcessID', wintypes.DWORD),
                        ('tpBasePri', wintypes.LONG), ('tpDeltaPri', wintypes.LONG),
                        ('dwFlags', wintypes.DWORD)]

        kernel = self._kernel
        kernel.CreateToolhelp32Snapshot.argtypes = (wintypes.DWORD, wintypes.DWORD)
        kernel.CreateToolhelp32Snapshot.restype = wintypes.HANDLE
        kernel.Thread32First.argtypes = (wintypes.HANDLE, ctypes.POINTER(ThreadEntry))
        kernel.Thread32Next.argtypes = (wintypes.HANDLE, ctypes.POINTER(ThreadEntry))
        kernel.OpenThread.argtypes = (wintypes.DWORD, wintypes.BOOL, wintypes.DWORD)
        kernel.OpenThread.restype = wintypes.HANDLE
        kernel.ResumeThread.argtypes = (wintypes.HANDLE,)
        kernel.ResumeThread.restype = wintypes.DWORD
        snapshot = kernel.CreateToolhelp32Snapshot(0x00000004, 0)
        if snapshot == ctypes.c_void_p(-1).value:
            raise ctypes.WinError(ctypes.get_last_error())
        try:
            entry = ThreadEntry()
            entry.dwSize = ctypes.sizeof(entry)
            present = kernel.Thread32First(snapshot, ctypes.byref(entry))
            while present:
                if entry.th32OwnerProcessID == process.pid:
                    thread = kernel.OpenThread(0x0002, False, entry.th32ThreadID)
                    if not thread:
                        raise ctypes.WinError(ctypes.get_last_error())
                    try:
                        if kernel.ResumeThread(thread) == 0xFFFFFFFF:
                            raise ctypes.WinError(ctypes.get_last_error())
                        return
                    finally:
                        kernel.CloseHandle(thread)
                present = kernel.Thread32Next(snapshot, ctypes.byref(entry))
            raise RuntimeError('STEP worker primary thread is unavailable')
        finally:
            kernel.CloseHandle(snapshot)

    def close(self):
        with self._lock:
            if self._handle:
                self._kernel.CloseHandle(self._handle)
                self._handle = None

    def wait_stopped(self, process, timeout=2):
        import ctypes
        from ctypes import wintypes

        class Accounting(ctypes.Structure):
            _fields_ = [(name, ctypes.c_longlong) for name in
                        ('TotalUserTime', 'TotalKernelTime', 'ThisPeriodTotalUserTime', 'ThisPeriodTotalKernelTime')]
            _fields_ += [(name, wintypes.DWORD) for name in
                         ('TotalPageFaultCount', 'TotalProcesses', 'ActiveProcesses', 'TotalTerminatedProcesses')]

        deadline = time.monotonic() + timeout
        kernel = self._kernel
        kernel.WaitForSingleObject.argtypes = (wintypes.HANDLE, wintypes.DWORD)
        kernel.WaitForSingleObject.restype = wintypes.DWORD
        # Popen.terminate may cache an exit code while Windows is still tearing
        # the process down. Wait on its handle regardless of Popen.returncode.
        if kernel.WaitForSingleObject(int(process._handle), int(timeout * 1000)) != 0:
            return False
        kernel.QueryInformationJobObject.argtypes = (wintypes.HANDLE, ctypes.c_int,
            ctypes.c_void_p, wintypes.DWORD, ctypes.c_void_p)
        while time.monotonic() < deadline:
            with self._lock:
                if not self._handle:
                    return True
                accounting = Accounting()
                if not kernel.QueryInformationJobObject(self._handle, 1,
                        ctypes.byref(accounting), ctypes.sizeof(accounting), None):
                    return False
                if accounting.ActiveProcesses == 0:
                    return True
            time.sleep(0.01)
        return False


def _stop_process(process):
    job = getattr(process, '_cnc_job', None)
    if job is not None:
        job.terminate()
    if process.poll() is None:
        try:
            process.terminate()
            process.wait(timeout=0.5)
        except subprocess.TimeoutExpired:
            try:
                process.kill()
                process.wait(timeout=2)
            except (OSError, subprocess.TimeoutExpired):
                pass
        except OSError:
            pass
    stopped = job.wait_stopped(process) if job is not None else process.poll() is not None
    if stopped and job is not None:
        job.close()
    return stopped


class StepJobRunner:
    def __init__(self, *, max_workers=2, max_callers=8, cache_entries=16,
                 cache_bytes=64 * 1024 * 1024, cache_ttl=300, worker_command=None):
        self._slots = threading.BoundedSemaphore(max_workers)
        self._callers = threading.BoundedSemaphore(max_callers)
        self._lock = threading.RLock()
        self._cache = OrderedDict()
        self._cache_bytes = 0
        self._cache_entries_limit = cache_entries
        self._cache_bytes_limit = cache_bytes
        self._cache_ttl = cache_ttl
        self._flights = {}
        self._processes = set()
        self._command = list(worker_command) if worker_command else _worker_command()
        self._closed = False
        atexit.register(self.close)

    @property
    def diagnostics(self):
        with self._lock:
            return {'active_pids': [p.pid for p in self._processes if p.poll() is None],
                    'cache_entries': len(self._cache), 'cache_bytes': self._cache_bytes,
                    'in_flight': len(self._flights)}

    def close(self):
        with self._lock:
            self._closed = True
            processes = list(self._processes)
            self._cache.clear()
            self._cache_bytes = 0
        for process in processes:
            _stop_process(process)

    @staticmethod
    def _busy():
        return StepBackendBusyError('ระบบกำลังวิเคราะห์ STEP ก่อนหน้า กรุณารอให้เสร็จแล้วลองอีกครั้ง')

    @staticmethod
    def _timeout(timeout):
        return TimeoutError(
            f'การประมวลผลไฟล์ STEP ใช้เวลาเกิน {timeout} วินาที — '
            'หยุดงานนี้แล้ว กรุณาลองไฟล์ที่เล็กหรือเรียบกว่า'
        )

    def _cached(self, key, operation):
        now = time.monotonic()
        with self._lock:
            expired = [k for k, (at, _) in self._cache.items() if now - at > self._cache_ttl]
            for old in expired:
                _, encoded = self._cache.pop(old)
                self._cache_bytes -= len(encoded)
            item = self._cache.get(key)
            if item is None:
                return None
            payload = json.loads(item[1])
            if operation not in payload.get('results', {}):
                return None
            self._cache.move_to_end(key)
            return payload

    def _remember(self, key, payload):
        # Errors are not cached. A transient failure must be retryable, and a
        # stock/preview failure must not invalidate a successful volume result.
        if not payload.get('results'):
            return
        encoded = json.dumps({'results': payload['results']}, ensure_ascii=False,
                             allow_nan=False, separators=(',', ':')).encode('utf-8')
        if len(encoded) > self._cache_bytes_limit or self._cache_entries_limit < 1:
            return
        with self._lock:
            if self._closed:
                return
            if key in self._cache:
                self._cache_bytes -= len(self._cache.pop(key)[1])
            self._cache[key] = (time.monotonic(), encoded)
            self._cache_bytes += len(encoded)
            while (len(self._cache) > self._cache_entries_limit
                   or self._cache_bytes > self._cache_bytes_limit):
                _, (_, old) = self._cache.popitem(last=False)
                self._cache_bytes -= len(old)

    @staticmethod
    def _unpack(payload, operation):
        item = payload.get('results', {}).get(operation)
        if item is None:
            error = payload.get('errors', {}).get(operation) or payload.get('error') or {}
            raise StepWorkerFailure(error)
        if item.get('kind') == 'bytes':
            return base64.b64decode(item['value'], validate=True)
        if item.get('kind') != 'json':
            raise RuntimeError('Invalid STEP worker result')
        # Each caller gets an independent object; API filename/runtime metadata
        # and UI selections must never mutate a cached geometry result.
        return item['value']

    def run(self, operation, filepath, args=(), *, timeout=60, cancel_event=None):
        if operation not in ALLOWED_OPERATIONS:
            raise ValueError('Unsupported STEP operation')
        _check_cancelled(cancel_event)
        if not self._callers.acquire(blocking=False):
            raise self._busy()
        deadline = time.monotonic() + max(0.01, float(timeout))
        try:
            with self._lock:
                if self._closed:
                    raise RuntimeError('STEP worker has been closed')
            # Snapshot and hash the same bytes. Temp filenames, uploaded names,
            # mtime and size alone are never trusted as geometry identities.
            with tempfile.TemporaryDirectory(prefix='cnc-step-job-') as directory:
                directory = Path(directory)
                snapshot = directory / 'input.step'
                digest = hashlib.sha256()
                with open(filepath, 'rb') as source, snapshot.open('wb') as target:
                    while True:
                        chunk = source.read(1024 * 1024)
                        if not chunk:
                            break
                        target.write(chunk)
                        digest.update(chunk)
                        _check_cancelled(cancel_event)
                        if time.monotonic() >= deadline:
                            raise self._timeout(timeout)
                group = 'single-metrics' if operation in METRIC_OPERATIONS else operation
                key = (digest.hexdigest(), group,
                       json.dumps(list(args), sort_keys=True, allow_nan=False))
                cached = self._cached(key, operation)
                _check_cancelled(cancel_event)
                if cached is not None:
                    return self._unpack(cached, operation)
                with self._lock:
                    # The previous owner may have committed its result between
                    # our first lookup and this lock. Recheck atomically with
                    # flight creation so that boundary cannot launch a duplicate.
                    cached = self._cached(key, operation)
                    if cached is not None:
                        return self._unpack(cached, operation)
                    flight = self._flights.get(key)
                    owner = flight is None
                    if owner:
                        flight = {'event': threading.Event()}
                        self._flights[key] = flight
                if not owner:
                    if cancel_event is None:
                        if not flight['event'].wait(max(0, deadline - time.monotonic())):
                            raise self._timeout(timeout)
                    else:
                        while not flight['event'].is_set():
                            _check_cancelled(cancel_event)
                            remaining = deadline - time.monotonic()
                            if remaining <= 0:
                                raise self._timeout(timeout)
                            flight['event'].wait(min(0.05, remaining))
                        _check_cancelled(cancel_event)
                    if 'failure' in flight:
                        failure = flight['failure']
                        if isinstance(failure, StepJobCancelledError):
                            raise StepJobCancelledError(str(failure))
                        if isinstance(failure, TimeoutError):
                            raise self._timeout(timeout)
                        if isinstance(failure, StepBackendBusyError):
                            raise self._busy()
                        raise RuntimeError(str(failure))
                    # Decode again rather than sharing the owner response.
                    return self._unpack(json.loads(flight['payload']), operation)
                try:
                    payload = self._execute(directory, snapshot, operation, args, deadline, timeout, cancel_event)
                    _check_cancelled(cancel_event)
                    self._remember(key, payload)
                    flight['payload'] = json.dumps(payload, ensure_ascii=False, allow_nan=False)
                    return self._unpack(json.loads(flight['payload']), operation)
                except BaseException as exc:
                    # A valid response with an operation-specific source error
                    # remains available to other operations waiting on the job.
                    if 'payload' not in flight:
                        flight['failure'] = exc
                    raise
                finally:
                    with self._lock:
                        self._flights.pop(key, None)
                        flight['event'].set()
        finally:
            self._callers.release()

    def _execute(self, directory, snapshot, operation, args, deadline, timeout, cancel_event=None):
        if not self._slots.acquire(blocking=False):
            raise self._busy()
        process = None
        try:
            request_path, result_path = directory / 'request.json', directory / 'result.json'
            request_path.write_text(json.dumps({'operation': operation,
                'filepath': str(snapshot), 'args': list(args)}, allow_nan=False), encoding='utf-8')
            options = {}
            if os.name == 'nt':
                # Suspend before assigning the Job Object so even a onefile
                # bootloader cannot spawn an unowned descendant in the gap.
                options['creationflags'] = subprocess.CREATE_NO_WINDOW | 0x00000004
            environment = _worker_environment()
            # Child-created preview STL/native scratch files are reclaimed with
            # the snapshot even if native work is terminated before its finally.
            environment.update(TEMP=str(directory), TMP=str(directory), TMPDIR=str(directory))
            with self._lock:
                if self._closed:
                    raise RuntimeError('STEP worker has been closed')
                _check_cancelled(cancel_event)
                process = subprocess.Popen(self._command + [str(request_path), str(result_path)],
                    stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                    env=environment, close_fds=True, **options)
                if os.name == 'nt':
                    process._cnc_job = _WindowsJob(process)
                    process._cnc_job.resume(process)
                self._processes.add(process)
            try:
                if cancel_event is None:
                    process.wait(timeout=max(0.001, deadline - time.monotonic()))
                else:
                    while True:
                        _check_cancelled(cancel_event)
                        remaining = deadline - time.monotonic()
                        if remaining <= 0:
                            raise subprocess.TimeoutExpired(process.args, timeout)
                        try:
                            process.wait(timeout=min(0.05, remaining))
                            _check_cancelled(cancel_event)
                            break
                        except subprocess.TimeoutExpired:
                            if time.monotonic() >= deadline:
                                raise
            except subprocess.TimeoutExpired:
                if not _stop_process(process):
                    raise RuntimeError('Cannot stop STEP worker; restart the application')
                raise self._timeout(timeout)
            if not result_path.exists():
                raise RuntimeError(f'STEP worker stopped unexpectedly ({process.returncode})')
            if result_path.stat().st_size > MAX_RESULT_BYTES:
                raise RuntimeError('STEP result exceeds the safe size limit')
            payload = json.loads(result_path.read_text(encoding='utf-8'))
            if not isinstance(payload, dict):
                raise RuntimeError('Invalid STEP worker response')
            return payload
        finally:
            stopped = process is None or _stop_process(process)
            if stopped:
                with self._lock:
                    self._processes.discard(process)
                self._slots.release()
            # If the OS refuses termination, keep the slot quarantined. Never
            # start more native work while that process may still be active.
            elif cancel_event is not None:
                # XCAF also owns an exclusive admission lock above this runner.
                # Tell that caller not to release it into the other native slot.
                raise StepJobTerminationError('Cannot stop STEP preview; restart the application')


def _encode_error(exc):
    result = {'message': str(exc), 'type': type(exc).__name__}
    for attribute in ('code', 'solid_count', 'status_code'):
        if hasattr(exc, attribute):
            result[attribute] = getattr(exc, attribute)
    return result


def _single_product_bundle(geometry, filepath):
    """Reuse one validated shape for exact mass metrics, not stock or preview.

Containment booleans and display meshing have independent failure/timeout
domains; neither is allowed to delay an otherwise valid volume response.
"""
    results, errors = {}, {}
    original = geometry._validated_single_product_from_step
    try:
        shape, metadata = original(filepath, include_metadata=True)
    except Exception as exc:
        return {'results': {}, 'errors': {name: _encode_error(exc) for name in METRIC_OPERATIONS}}

    def validated(path, include_metadata=False):
        if path != filepath:
            raise ValueError('Unexpected STEP source in isolated job')
        return (shape, dict(metadata)) if include_metadata else shape

    geometry._validated_single_product_from_step = validated
    try:
        for name in METRIC_OPERATIONS:
            try:
                value = getattr(geometry, name)(filepath)
                results[name] = ({'kind': 'bytes', 'value': base64.b64encode(value).decode('ascii')}
                                 if isinstance(value, bytes) else {'kind': 'json', 'value': value})
            except Exception as exc:
                errors[name] = _encode_error(exc)
    finally:
        geometry._validated_single_product_from_step = original
    return {'results': results, 'errors': errors}


def worker_main(arguments=None):
    # This function is dispatched before importing Flask/server configuration.
    arguments = list(sys.argv[2:] if arguments is None else arguments)
    if len(arguments) != 2:
        return 2
    request_path, result_path = map(Path, arguments)
    tempfile.tempdir = str(request_path.resolve().parent)
    try:
        request = json.loads(request_path.read_text(encoding='utf-8'))
        operation = request['operation']
        if operation not in ALLOWED_OPERATIONS:
            raise ValueError('Unsupported STEP operation')
        import step_geometry as geometry
        if not geometry.OCC_AVAILABLE:
            raise RuntimeError('pythonocc-core not installed')
        if operation in METRIC_OPERATIONS:
            payload = _single_product_bundle(geometry, request['filepath'])
        else:
            value = getattr(geometry, operation)(request['filepath'], *request.get('args', []))
            item = ({'kind': 'bytes', 'value': base64.b64encode(value).decode('ascii')}
                    if isinstance(value, bytes) else {'kind': 'json', 'value': value})
            payload = {'results': {operation: item}}
    except Exception as exc:
        payload = {'error': _encode_error(exc)}
    try:
        encoded = json.dumps(payload, ensure_ascii=False, allow_nan=False).encode('utf-8')
        if len(encoded) > MAX_RESULT_BYTES:
            encoded = json.dumps({'error': {'message': 'STEP result exceeds the safe size limit'}}).encode('utf-8')
        result_path.write_bytes(encoded)
    except Exception:
        return 3
    return 0


if __name__ == '__main__':
    raise SystemExit(worker_main())
