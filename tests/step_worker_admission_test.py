"""Actual child termination, bounded admission, content cache, and safe reuse."""
import concurrent.futures
import ctypes
import json
import os
from pathlib import Path
import sys
import tempfile
import time
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from step_worker import StepBackendBusyError, StepJobRunner, StepWorkerFailure, _single_product_bundle


def process_alive(pid):
    if os.name == 'nt':
        kernel = ctypes.WinDLL('kernel32', use_last_error=True)
        kernel.OpenProcess.argtypes = (ctypes.c_uint32, ctypes.c_int, ctypes.c_uint32)
        kernel.OpenProcess.restype = ctypes.c_void_p
        kernel.WaitForSingleObject.argtypes = (ctypes.c_void_p, ctypes.c_uint32)
        kernel.CloseHandle.argtypes = (ctypes.c_void_p,)
        handle = kernel.OpenProcess(0x00100000, False, pid)
        if not handle:
            return False
        try:
            return kernel.WaitForSingleObject(handle, 0) == 258
        finally:
            kernel.CloseHandle(handle)
    try:
        os.kill(pid, 0)
        return True
    except ProcessLookupError:
        return False


class StepWorkerTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix='cnc-worker-test-')
        self.directory = Path(self.temp.name)
        self.runners = []
        self.runner = self.make_runner(max_workers=1)

    def tearDown(self):
        for runner in self.runners:
            runner.close()
        self.temp.cleanup()

    def make_runner(self, **options):
        runner = StepJobRunner(worker_command=[sys.executable, '-B',
            str(ROOT / 'tests' / 'fixtures' / 'step_worker_fixture.py')], **options)
        self.runners.append(runner)
        return runner

    def source(self, name, value):
        path = self.directory / name
        path.write_text(value, encoding='utf-8')
        return path

    def wait_pid(self, runner=None):
        runner = runner or self.runner
        for _ in range(200):
            pids = runner.diagnostics['active_pids']
            if pids:
                return pids[0]
            time.sleep(0.01)
        self.fail('Child did not start')

    def test_hung_child_is_dead_at_timeout_and_slot_recovers(self):
        hung = self.source('hung.step', 'hang')
        with concurrent.futures.ThreadPoolExecutor() as executor:
            future = executor.submit(self.runner.run, 'compute_step_volume', hung, timeout=0.5)
            pid = self.wait_pid()
            self.assertTrue(process_alive(pid))
            with self.assertRaises(TimeoutError):
                future.result(timeout=3)
        self.assertFalse(process_alive(pid))
        self.assertEqual(self.runner.diagnostics['active_pids'], [])
        result = self.runner.run('compute_step_volume', self.source('ok.step', 'ready'))
        self.assertEqual(result['source'], 'ready')

    def test_active_worker_limit_rejects_other_file_without_queue(self):
        with concurrent.futures.ThreadPoolExecutor() as executor:
            future = executor.submit(self.runner.run, 'compute_step_volume',
                self.source('hung.step', 'hang'), timeout=0.5)
            self.wait_pid()
            with self.assertRaises(StepBackendBusyError):
                self.runner.run('compute_step_volume', self.source('second.step', 'second'))
            self.assertEqual(len(self.runner.diagnostics['active_pids']), 1)
            with self.assertRaises(TimeoutError):
                future.result(timeout=3)

    def test_worker_crash_releases_slot(self):
        with self.assertRaisesRegex(RuntimeError, 'stopped unexpectedly'):
            self.runner.run('compute_step_area', self.source('bad.step', 'crash'))
        self.assertEqual(self.runner.run('compute_step_area', self.source('ok.step', 'ok'))['source'], 'ok')

    def test_source_error_code_and_details_survive_process_boundary(self):
        with self.assertRaises(StepWorkerFailure) as caught:
            self.runner.run('compute_step_volume', self.source('bad.step', 'error'))
        self.assertEqual(caught.exception.code, 'NO_CLOSED_SOLID')
        self.assertEqual(caught.exception.solid_count, 0)
        self.assertEqual(caught.exception.status_code, 422)
        self.assertEqual(str(caught.exception), 'Expected source error')
        self.assertEqual(self.runner.diagnostics['cache_entries'], 0)

    def test_cached_result_uses_content_not_name_mtime_or_size_and_is_independent(self):
        path = self.source('same.step', 'aaaa')
        before = path.stat()
        first = self.runner.run('compute_step_volume', path)
        first['source'] = 'mutated'
        second = self.runner.run('compute_step_area', self.source('renamed.step', 'aaaa'))
        self.assertEqual(second['pid'], first['pid'])
        self.assertEqual(second['source'], 'aaaa')
        path.write_text('bbbb', encoding='utf-8')
        os.utime(path, ns=(before.st_atime_ns, before.st_mtime_ns))
        changed = self.runner.run('compute_step_volume', path)
        self.assertEqual(changed['source'], 'bbbb')
        self.assertNotEqual(changed['pid'], second['pid'])

    def test_concurrent_same_file_operations_join_one_child(self):
        path = self.source('slow.step', 'slow')
        with concurrent.futures.ThreadPoolExecutor() as executor:
            first = executor.submit(self.runner.run, 'compute_step_volume', path)
            self.wait_pid()
            second = executor.submit(self.runner.run, 'compute_step_area', path)
            self.assertEqual(first.result(timeout=3)['pid'], second.result(timeout=3)['pid'])

    def test_completed_flight_between_lookup_and_registration_is_not_restarted(self):
        original_cached = self.runner._cached
        lookups = []
        def race(key, operation):
            lookups.append(operation)
            result = original_cached(key, operation)
            if len(lookups) == 1:
                # Simulate the prior owner finishing after our cache miss but
                # before we acquire the lock that creates a new flight.
                self.runner._remember(key, {'results': {operation: {
                    'kind': 'json', 'value': {'source': 'already-completed', 'pid': 12345}}}})
            return result
        with patch.object(self.runner, '_cached', race):
            result = self.runner.run('compute_step_volume', self.source('race.step', 'ready'))
        self.assertEqual(result, {'source': 'already-completed', 'pid': 12345})
        self.assertEqual(len(lookups), 2)

    def test_assembly_filter_arguments_are_part_of_cache_key(self):
        path = self.source('assembly.step', 'same')
        first = self.runner.run('extract_xcaf_assembly_geometry', path, [[], ['part-a']])
        second = self.runner.run('extract_xcaf_assembly_geometry', path, [[], ['part-b']])
        self.assertNotEqual(first['pid'], second['pid'])
        self.assertEqual(second['args'], [[], ['part-b']])

    def test_cache_is_lru_bounded_and_expires(self):
        runner = self.make_runner(cache_entries=1, cache_bytes=8192, cache_ttl=0.05)
        first = runner.run('compute_step_volume', self.source('one.step', 'one'))
        runner.run('compute_step_volume', self.source('two.step', 'two'))
        self.assertEqual(runner.diagnostics['cache_entries'], 1)
        self.assertLessEqual(runner.diagnostics['cache_bytes'], 8192)
        later = runner.run('compute_step_volume', self.directory / 'one.step')
        self.assertNotEqual(first['pid'], later['pid'])
        time.sleep(0.06)
        expired = runner.run('compute_step_volume', self.directory / 'one.step')
        self.assertNotEqual(later['pid'], expired['pid'])

    def test_oversized_result_is_returned_but_not_retained_in_cache(self):
        runner = self.make_runner(cache_bytes=32)
        result = runner.run('compute_step_volume', self.source('large.step', 'value' * 100))
        self.assertEqual(result['source'], 'value' * 100)
        self.assertEqual(runner.diagnostics['cache_entries'], 0)
        self.assertEqual(runner.diagnostics['cache_bytes'], 0)

    def test_timeout_removes_snapshot_and_result_directory(self):
        original_tempdir = tempfile.TemporaryDirectory
        path = self.source('hung.step', 'hang')
        def private_directory(**options):
            return original_tempdir(dir=self.directory, **options)
        with patch('step_worker.tempfile.TemporaryDirectory', private_directory):
            with self.assertRaises(TimeoutError):
                self.runner.run('compute_step_volume', path, timeout=0.3)
        self.assertEqual(list(self.directory.iterdir()), [path])

    @unittest.skipUnless(os.name == 'nt', 'Windows onefile process-tree containment')
    def test_timeout_terminates_and_reaps_bootloader_style_descendant(self):
        original_tempdir = tempfile.TemporaryDirectory
        directories = []
        def private_directory(**options):
            result = original_tempdir(dir=self.directory, **options)
            directories.append(Path(result.name))
            return result
        path = self.source('tree.step', 'hang-tree')
        with patch('step_worker.tempfile.TemporaryDirectory', private_directory):
            with concurrent.futures.ThreadPoolExecutor() as executor:
                future = executor.submit(self.runner.run, 'compute_step_volume', path, timeout=0.8)
                parent_pid = self.wait_pid()
                descendant_pid = None
                for _ in range(100):
                    marker = directories[0] / 'descendant.json'
                    if marker.exists():
                        descendant_pid = json.loads(marker.read_text(encoding='utf-8'))['pid']
                        break
                    time.sleep(0.005)
                self.assertIsNotNone(descendant_pid)
                self.assertTrue(process_alive(descendant_pid))
                with self.assertRaises(TimeoutError):
                    future.result(timeout=3)
        self.assertFalse(process_alive(parent_pid))
        self.assertFalse(process_alive(descendant_pid))
        self.assertFalse(directories[0].exists())

    def test_source_mutation_during_job_cannot_change_its_hashed_snapshot(self):
        path = self.source('changing.step', 'slow-original')
        with concurrent.futures.ThreadPoolExecutor() as executor:
            first = executor.submit(self.runner.run, 'compute_step_volume', path)
            self.wait_pid()
            path.write_text('changed', encoding='utf-8')
            self.assertEqual(first.result(timeout=3)['source'], 'slow-original')
        self.assertEqual(self.runner.run('compute_step_volume', path)['source'], 'changed')

    def test_duplicate_waiters_also_obey_total_caller_bound(self):
        runner = self.make_runner(max_workers=1, max_callers=1)
        path = self.source('slow.step', 'slow')
        with concurrent.futures.ThreadPoolExecutor() as executor:
            first = executor.submit(runner.run, 'compute_step_volume', path)
            self.wait_pid(runner)
            with self.assertRaises(StepBackendBusyError):
                runner.run('compute_step_area', path)
            self.assertEqual(first.result(timeout=3)['source'], 'slow')

    def test_hanging_stock_or_preview_cannot_delay_cached_metrics(self):
        for operation, source in (('analyze_single_step_file', 'hang-stock-only'),
                                  ('build_single_step_preview', 'hang-preview-only')):
            with self.subTest(operation=operation):
                path = self.source(source + '.step', source)
                cached = self.runner.run('compute_step_volume', path)
                with concurrent.futures.ThreadPoolExecutor() as executor:
                    hung = executor.submit(self.runner.run, operation, path, timeout=0.5)
                    self.wait_pid()
                    started = time.monotonic()
                    self.assertEqual(self.runner.run('compute_step_area', path), cached)
                    self.assertLess(time.monotonic() - started, 0.2)
                    with self.assertRaises(TimeoutError):
                        hung.result(timeout=3)

    def test_hanging_preview_does_not_share_a_flight_with_uncached_volume(self):
        runner = self.make_runner(max_workers=2)
        path = self.source('preview.step', 'hang-preview-only')
        with concurrent.futures.ThreadPoolExecutor() as executor:
            hung = executor.submit(runner.run, 'build_single_step_preview', path, timeout=1)
            self.wait_pid(runner)
            started = time.monotonic()
            self.assertEqual(runner.run('compute_step_volume', path)['source'], 'hang-preview-only')
            self.assertLess(time.monotonic() - started, 0.5)
            self.assertFalse(hung.done())
            with self.assertRaises(TimeoutError):
                hung.result(timeout=3)

    def test_sensitive_environment_is_not_inherited(self):
        with patch.dict(os.environ, {'GEMINI_API_KEY': 'fake-test-key', 'OPENAI_API_KEY': 'fake',
                'JWT_SECRET': 'fake', 'GOOGLE_API_KEY': 'fake', 'LOCALAPPDATA': 'fake'}):
            result = self.runner.run('compute_step_volume', self.source('env.step', 'env'))
        self.assertFalse(result['secret_present'])

    def test_close_terminates_active_child(self):
        with concurrent.futures.ThreadPoolExecutor() as executor:
            future = executor.submit(self.runner.run, 'compute_step_volume',
                self.source('hung.step', 'hang'), timeout=20)
            pid = self.wait_pid()
            self.runner.close()
            with self.assertRaises(RuntimeError):
                future.result(timeout=3)
        self.assertFalse(process_alive(pid))

    def test_metrics_bundle_validates_once_without_running_stock_or_preview(self):
        from types import SimpleNamespace
        calls = []
        shape = object()
        def validate(path, include_metadata=False):
            calls.append(('validate', path))
            return shape, {'selected': True}
        geometry = SimpleNamespace(_validated_single_product_from_step=validate)
        for name in ('analyze_single_step_file', 'compute_step_volume', 'compute_step_area',
                     'compute_step_mass_properties', 'build_single_step_preview'):
            def operation(path, name=name):
                calls.append((name, path))
                self.assertIs(geometry._validated_single_product_from_step(path), shape)
                return b'preview' if name == 'build_single_step_preview' else {'value': name}
            setattr(geometry, name, operation)
        payload = _single_product_bundle(geometry, 'part.step')
        self.assertEqual(sum(name == 'validate' for name, _ in calls), 1)
        self.assertEqual(calls[-1][0], 'compute_step_mass_properties')
        self.assertFalse(any(name in ('analyze_single_step_file', 'build_single_step_preview')
                             for name, _ in calls))
        self.assertEqual(len(payload['results']), 3)
        self.assertIs(geometry._validated_single_product_from_step, validate)


if __name__ == '__main__':
    unittest.main()
