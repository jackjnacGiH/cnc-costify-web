"""Display-only XCAF previews: exact identity, bounded HTTP, no quote mutation."""

from __future__ import annotations

import ast
import concurrent.futures
import io
import os
from pathlib import Path
import struct
import sys
import tempfile
import threading
import time
import unittest
import warnings
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import step_geometry as geometry
from step_worker import StepBackendBusyError, StepJobCancelledError, StepJobTerminationError, StepJobRunner
from step_test_server import create_server
from OCC.Core.BRep import BRep_Builder
from OCC.Core.BRepPrimAPI import BRepPrimAPI_MakeBox
from OCC.Core.IFSelect import IFSelect_RetDone
from OCC.Core.STEPCAFControl import STEPCAFControl_Writer
from OCC.Core.STEPControl import STEPControl_AsIs
from OCC.Core.TDataStd import TDataStd_Name
from OCC.Core.TDocStd import TDocStd_Document
from OCC.Core.TopoDS import TopoDS_Compound
from OCC.Core.TopLoc import TopLoc_Location
from OCC.Core.XCAFDoc import XCAFDoc_DocumentTool


def write_parts(path, widths=(10, 20), assembly=False):
    doc = TDocStd_Document('cnc-part-preview-test')
    tool = XCAFDoc_DocumentTool.ShapeTool(doc.Main())
    parts = []
    for width in widths:
        label = tool.AddShape(BRepPrimAPI_MakeBox(width, 10, 10).Shape(), False)
        TDataStd_Name.Set(label, 'Part')
        parts.append(label)
    if assembly:
        compound = TopoDS_Compound()
        BRep_Builder().MakeCompound(compound)
        root = tool.AddShape(compound, True)
        TDataStd_Name.Set(root, 'Fixture')
        for label in [parts[0], parts[0], *parts[1:]]:
            tool.AddComponent(root, label, TopLoc_Location())
        tool.UpdateAssemblies()
    writer = STEPCAFControl_Writer()
    assert writer.Transfer(doc, STEPControl_AsIs)
    assert writer.Write(str(path)) == IFSelect_RetDone


def stl_dimensions(payload):
    count = struct.unpack_from('<I', payload, 80)[0]
    assert len(payload) == 84 + count * 50, 'Expected a bounded binary STL'
    vertices = []
    for index in range(count):
        vertices.extend(struct.unpack_from('<12f', payload, 84 + index * 50)[3:12])
    return tuple(round(max(vertices[axis::3]) - min(vertices[axis::3]), 5) for axis in range(3))


def preview_server(runner=None):
    # Load actual handlers without app config, user keys, logging or startup.
    server = create_server(runner)
    route = next(node for node in ast.parse((ROOT / 'server.py').read_text(encoding='utf-8-sig')).body
                 if isinstance(node, ast.FunctionDef) and node.name == 'api_assembly_part_preview')
    exec(compile(ast.Module(body=[route], type_ignores=[]), 'server.py', 'exec'), server.__dict__)
    return server


class AssemblyPartPreviewTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix='cnc-part-preview-test-')
        self.directory = Path(self.temp.name)
        self.path = self.directory / 'duplicates.step'
        write_parts(self.path)
        self.inventory = geometry.extract_xcaf_assembly_inventory(str(self.path))
        self.parts = self.inventory['items']
        self.runners = []

    def tearDown(self):
        for runner in self.runners:
            runner.close()
        self.temp.cleanup()

    def preview(self, item, path=None, **changes):
        selector = {'product_id': item['product_id'], 'label_entry': item['label_entry'],
                    'source_fingerprint': item['source_fingerprint'], **changes}
        return geometry.build_xcaf_part_preview(str(path or self.path), **selector)

    def test_duplicate_display_names_select_only_the_requested_geometry(self):
        self.assertEqual({part['part_no'] for part in self.parts}, {'Part'})
        with patch.object(geometry, '_safe_stock_from_product_shape', side_effect=AssertionError('pricing called')):
            dimensions = {stl_dimensions(self.preview(part)) for part in self.parts}
        self.assertEqual(dimensions, {(10, 10, 10), (20, 10, 10)})
        self.assertEqual(geometry.extract_xcaf_assembly_inventory(str(self.path)), self.inventory)

    def test_missing_and_wrong_source_ids_never_fall_back_to_whole_file(self):
        item = self.parts[0]
        for selector, code in [
            ({'source_fingerprint': 'sha256:' + '0' * 64}, 'PREVIEW_SOURCE_MISMATCH'),
            ({'product_id': 'xcaf-v1-part-' + '0' * 24}, 'PREVIEW_PRODUCT_NOT_FOUND'),
            ({'label_entry': '0:9:9:9'}, 'PREVIEW_LABEL_MISMATCH'),
        ]:
            with self.subTest(code=code), self.assertRaises(geometry.StepGeometryError) as caught:
                self.preview(item, **selector)
            self.assertEqual(caught.exception.code, code)
        changed = self.directory / 'changed.step'
        write_parts(changed, widths=(30, 40))
        with self.assertRaises(geometry.StepGeometryError) as caught:
            self.preview(item, path=changed, source_fingerprint='')
        self.assertEqual(caught.exception.code, 'PREVIEW_PRODUCT_NOT_FOUND')

    def test_selection_rejects_names_paths_invalid_kind_and_oversized_label(self):
        for product_id, entry, fingerprint in [
            ('Part', '', ''), ('../../secrets', '', ''), ('xcaf-v1-file-' + 'a' * 24, '', ''),
            (self.parts[0]['product_id'], '../../file', ''),
            (self.parts[0]['product_id'], '0:' * 200 + '1', ''),
            (self.parts[0]['product_id'], '', 'sha256:bad'),
        ]:
            with self.subTest(product_id=product_id, entry=entry):
                with self.assertRaises(geometry.StepGeometryError) as caught:
                    geometry._validate_xcaf_preview_selector(product_id, entry, fingerprint)
                self.assertEqual(caught.exception.code, 'PREVIEW_INVALID_SELECTION')

    def test_subassembly_preview_preserves_occurrence_counts(self):
        path = self.directory / 'fixture.step'
        write_parts(path, assembly=True)
        before = geometry.extract_xcaf_assembly_inventory(str(path))
        parts = [item for item in before['items'] if item['kind'] == 'part']
        self.assertEqual(sorted(item['quantity'] for item in parts), [1, 2])
        selected = next(item for item in before['items'] if item['kind'] == 'assembly')
        self.assertEqual(stl_dimensions(self.preview(selected, path=path)), (20, 10, 10))
        self.assertEqual(geometry.extract_xcaf_assembly_inventory(str(path)), before)

    def test_binary_output_is_size_bounded_and_temp_mesh_is_removed(self):
        original_getsize = os.path.getsize
        seen = []

        def oversized(path):
            if str(path).endswith('.stl'):
                seen.append(path)
                return 8 * 1024 * 1024 + 1
            return original_getsize(path)

        with patch.object(geometry.os.path, 'getsize', side_effect=oversized):
            with self.assertRaises(geometry.StepGeometryError) as caught:
                self.preview(self.parts[0])
        self.assertEqual(caught.exception.code, 'PREVIEW_TOO_LARGE')
        self.assertTrue(seen)
        self.assertTrue(all(not os.path.exists(path) for path in seen))

    def test_killable_worker_cache_includes_selected_product(self):
        runner = StepJobRunner(max_workers=1)
        self.runners.append(runner)
        values = []
        for item in self.parts:
            args = (item['product_id'], item['label_entry'], item['source_fingerprint'])
            payload = runner.run('build_xcaf_part_preview', self.path, args, timeout=20)
            values.append(stl_dimensions(payload))
            self.assertEqual(runner.run('build_xcaf_part_preview', self.path, args), payload)
        self.assertEqual(set(values), {(10, 10, 10), (20, 10, 10)})
        self.assertEqual(runner.diagnostics['cache_entries'], 2)
        self.assertEqual(runner.diagnostics['active_pids'], [])

    def post(self, server, **fields):
        return server.app.test_client().post('/api/assembly/part-preview',
            data={'file': (io.BytesIO(self.path.read_bytes()), 'fixture.step'),
                  'product_id': self.parts[0]['product_id'],
                  'label_entry': self.parts[0]['label_entry'],
                  'source_fingerprint': self.inventory['source_fingerprint'], **fields})

    def test_http_contract_bounded_selection_and_cleanup(self):
        server = preview_server()
        self.runners.append(server._STEP_JOB_RUNNER)
        calls = []

        def render(function, path, *selector):
            self.assertEqual(function.__name__, 'build_xcaf_part_preview')
            self.assertTrue(os.path.exists(path))
            calls.append((path, selector))
            return b'preview-only'

        server._run_assembly_xcaf = render
        response = self.post(server)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.mimetype, 'model/stl')
        self.assertEqual(response.headers['X-CNC-Preview-Role'], 'DISPLAY_ONLY')
        self.assertEqual(response.headers['X-CNC-Product-ID'], self.parts[0]['product_id'])
        self.assertEqual(response.headers['Cache-Control'], 'no-store')
        self.assertEqual(response.data, b'preview-only')
        self.assertFalse(os.path.exists(calls[0][0]))
        self.assertEqual(calls[0][1], (self.parts[0]['product_id'], self.parts[0]['label_entry'],
                                     self.inventory['source_fingerprint']))
        for fields in ({'product_id': ''}, {'product_id': 'Part'}, {'label_entry': '../../file'}):
            self.assertEqual(self.post(server, **fields).status_code, 400)
        self.assertEqual(len(calls), 1)

    def test_http_errors_are_explicit_and_do_not_retain_uploaded_file(self):
        server = preview_server()
        self.runners.append(server._STEP_JOB_RUNNER)
        for error, status in [(StepBackendBusyError('busy'), 409), (TimeoutError('timeout'), 504),
                              (geometry.StepGeometryError('PREVIEW_PRODUCT_NOT_FOUND', 'missing'), 422)]:
            paths = []

            def reject(_function, path, *_selector):
                paths.append(path)
                raise error

            server._run_assembly_xcaf = reject
            response = self.post(server)
            self.assertEqual(response.status_code, status)
            self.assertTrue(all(not os.path.exists(path) for path in paths))
        self.assertEqual(server.app.test_client().post('/api/assembly/part-preview').status_code, 400)
        self.assertEqual(self.post(server, file=(io.BytesIO(b''), 'empty.step')).status_code, 400)
        self.assertEqual(self.post(server, file=(io.BytesIO(b'data'), 'file.exe')).status_code, 400)

    def test_http_local_origin_guard_rejects_remote_requests(self):
        server = preview_server()
        self.runners.append(server._STEP_JOB_RUNNER)
        server._run_assembly_xcaf = lambda *_args: self.fail('Untrusted request reached STEP worker')
        response = server.app.test_client().post('/api/assembly/part-preview',
            headers={'Origin': 'https://untrusted.invalid'},
            data={'file': (io.BytesIO(b'file'), 'file.step')})
        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.get_json()['error'], 'LOCAL_ONLY')

    def test_http_rejects_oversized_body_before_parsing_or_native_work(self):
        server = preview_server()
        self.runners.append(server._STEP_JOB_RUNNER)
        server._run_assembly_xcaf = lambda *_args: self.fail('Oversized upload reached STEP worker')
        response = server.app.test_client().post('/api/assembly/part-preview', data=b'not-parsed',
            content_type='multipart/form-data; boundary=test',
            environ_overrides={'CONTENT_LENGTH': str(130 * 1024 * 1024)})
        self.assertEqual(response.status_code, 413)
        self.assertEqual(response.get_json()['code'], 'PREVIEW_UPLOAD_TOO_LARGE')


class AssemblyPreviewPriorityTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix='cnc-preview-priority-')
        self.directory = Path(self.temp.name)
        self.runner = StepJobRunner(max_workers=2, worker_command=[sys.executable, '-B',
            str(ROOT / 'tests' / 'fixtures' / 'step_worker_fixture.py')])
        self.server = preview_server(self.runner)
        self.hung = self.directory / 'hung.step'
        self.hung.write_text('hang', encoding='utf-8')
        self.ready = self.directory / 'ready.step'
        self.ready.write_text('ready', encoding='utf-8')

    def tearDown(self):
        self.runner.close()
        self.temp.cleanup()

    def wait_active(self):
        for _ in range(200):
            pids = self.runner.diagnostics['active_pids']
            if pids:
                return pids[0]
            time.sleep(0.005)
        self.fail('Native worker did not start')

    def start_preview(self, executor, path=None):
        return executor.submit(self.server._run_assembly_xcaf, geometry.build_xcaf_part_preview,
            path or self.hung, 'xcaf-v1-part-' + '0' * 24, '', '')

    def test_foreground_supersedes_hung_preview_and_admits_without_busy(self):
        with concurrent.futures.ThreadPoolExecutor() as executor:
            preview = self.start_preview(executor)
            self.wait_active()
            started = time.monotonic()
            result = self.server._run_assembly_xcaf(geometry.extract_xcaf_assembly_inventory, self.ready)
            self.assertEqual(result['source'], 'ready')
            self.assertLess(time.monotonic() - started, 2)
            with self.assertRaises(StepJobCancelledError):
                preview.result(timeout=3)
        self.assertFalse(self.server._ASSEMBLY_XCAF_LOCK.locked())
        self.assertIsNone(self.server._ASSEMBLY_PREVIEW_STATE['cancel'])
        self.assertFalse(self.server._ASSEMBLY_PREVIEW_STATE['foreground_waiting'])
        self.assertEqual(self.runner.diagnostics['active_pids'], [])

    def test_real_analysis_is_never_canceled_by_preview_or_other_analysis(self):
        self.server.ASSEMBLY_STEP_TIMEOUT_SECS = 0.5
        with concurrent.futures.ThreadPoolExecutor() as executor:
            analysis = executor.submit(self.server._run_assembly_xcaf,
                geometry.extract_xcaf_assembly_inventory, self.hung)
            pid = self.wait_active()
            with self.assertRaises(StepBackendBusyError):
                self.server._run_assembly_xcaf(geometry.build_xcaf_part_preview,
                    self.ready, 'xcaf-v1-part-' + '0' * 24, '', '')
            with self.assertRaises(StepBackendBusyError):
                self.server._run_assembly_xcaf(geometry.extract_xcaf_assembly_inventory, self.ready)
            self.assertEqual(self.runner.diagnostics['active_pids'], [pid])
            self.assertIsNone(self.server._ASSEMBLY_PREVIEW_STATE['cancel'])
            with self.assertRaises(TimeoutError):
                analysis.result(timeout=3)

    def test_new_preview_cannot_jump_a_waiting_foreground_job(self):
        started, allow_cleanup = threading.Event(), threading.Event()

        def controlled(function, *_args, **options):
            if function.__name__ == 'build_xcaf_part_preview':
                started.set()
                self.assertTrue(options['cancel_event'].wait(2))
                self.assertTrue(allow_cleanup.wait(2))
                raise StepJobCancelledError('superseded')
            return 'foreground-result'

        self.server._run_with_timeout = controlled
        with concurrent.futures.ThreadPoolExecutor() as executor:
            preview = self.start_preview(executor)
            self.assertTrue(started.wait(2))
            foreground = executor.submit(self.server._run_assembly_xcaf,
                geometry.extract_xcaf_assembly_inventory, self.ready)
            for _ in range(200):
                if self.server._ASSEMBLY_PREVIEW_STATE['foreground_waiting']:
                    break
                time.sleep(0.005)
            self.assertTrue(self.server._ASSEMBLY_PREVIEW_STATE['foreground_waiting'])
            with self.assertRaises(StepBackendBusyError):
                self.server._run_assembly_xcaf(geometry.build_xcaf_part_preview,
                    self.ready, 'xcaf-v1-part-' + '0' * 24, '', '')
            allow_cleanup.set()
            self.assertEqual(foreground.result(timeout=3), 'foreground-result')
            with self.assertRaises(StepJobCancelledError):
                preview.result(timeout=3)

    def test_only_new_display_preview_has_short_timeout_and_cancel_token(self):
        calls = []
        self.server.ASSEMBLY_PREVIEW_TIMEOUT_SECS = 999
        self.server._run_with_timeout = lambda function, *_args, **options: calls.append((function.__name__, options))
        self.server._run_assembly_xcaf(geometry.build_xcaf_part_preview,
            self.ready, 'xcaf-v1-part-' + '0' * 24, '', '')
        self.server._run_assembly_xcaf(geometry.extract_xcaf_assembly_inventory, self.ready)
        self.assertEqual(calls[0][1]['timeout'], 20)
        self.assertIsInstance(calls[0][1]['cancel_event'], threading.Event)
        self.assertEqual(calls[1][1], {'timeout': 180})

    def test_pre_canceled_job_never_reads_source_or_starts_worker(self):
        cancel = threading.Event()
        cancel.set()
        with self.assertRaises(StepJobCancelledError):
            self.runner.run('build_xcaf_part_preview', self.directory / 'not-a-file',
                timeout=20, cancel_event=cancel)
        self.assertEqual(self.runner.diagnostics['active_pids'], [])
        self.assertEqual(self.runner.diagnostics['cache_entries'], 0)

    def test_teardown_refusal_quarantines_xcaf_instead_of_using_second_slot(self):
        import step_worker
        original_stop = step_worker._stop_process

        def unconfirmed_stop(process):
            # Exercise OS-refusal reporting, but actually reap our synthetic
            # child so this regression cannot leave a native process behind.
            original_stop(process)
            return False

        with patch('step_worker._stop_process', unconfirmed_stop):
            with concurrent.futures.ThreadPoolExecutor() as executor:
                preview = self.start_preview(executor)
                self.wait_active()
                self.server._ASSEMBLY_PREVIEW_STATE['cancel'].set()
                with self.assertRaises(StepJobTerminationError):
                    preview.result(timeout=3)
        self.assertTrue(self.server._ASSEMBLY_PREVIEW_STATE['quarantined'])
        self.assertTrue(self.server._ASSEMBLY_XCAF_LOCK.locked())
        self.assertEqual(self.runner.diagnostics['active_pids'], [])
        for function in (geometry.extract_xcaf_assembly_inventory, geometry.build_xcaf_part_preview):
            with self.assertRaises(StepBackendBusyError) as caught:
                self.server._run_assembly_xcaf(function, self.ready)
            self.assertIn('ปิดแล้วเปิดโปรแกรมใหม่', str(caught.exception))

    @unittest.skipUnless(os.name == 'nt', 'Windows native process-tree cleanup')
    def test_preempted_preview_reaps_native_descendants_and_private_snapshot(self):
        from step_worker_admission_test import process_alive
        self.hung.write_text('hang-tree', encoding='utf-8')
        directories = []
        original_tempdir = tempfile.TemporaryDirectory

        def private_directory(**options):
            result = original_tempdir(dir=self.directory, **options)
            directories.append(Path(result.name))
            return result

        with patch('step_worker.tempfile.TemporaryDirectory', private_directory):
            with concurrent.futures.ThreadPoolExecutor() as executor:
                preview = self.start_preview(executor)
                pid = self.wait_active()
                descendant = None
                for _ in range(200):
                    marker = directories[0] / 'descendant.json'
                    if marker.exists():
                        import json
                        descendant = json.loads(marker.read_text(encoding='utf-8'))['pid']
                        break
                    time.sleep(0.005)
                self.assertIsNotNone(descendant)
                self.assertTrue(process_alive(descendant))
                self.assertEqual(self.server._run_assembly_xcaf(
                    geometry.extract_xcaf_assembly_inventory, self.ready)['source'], 'ready')
                with self.assertRaises(StepJobCancelledError):
                    preview.result(timeout=3)
        self.assertFalse(process_alive(pid))
        self.assertFalse(process_alive(descendant))
        self.assertTrue(all(not directory.exists() for directory in directories))


if __name__ == '__main__':
    warnings.simplefilter('ignore', DeprecationWarning)
    unittest.main()
