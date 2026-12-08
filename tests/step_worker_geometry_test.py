"""Real OCC integration: exact result parity and isolated API responsiveness."""
import ast
import builtins
import concurrent.futures
import io
import json
from pathlib import Path
import sys
import tempfile
import time
import unittest
import warnings
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import step_geometry as geometry
from step_worker import StepJobRunner, StepWorkerFailure, worker_main
from step_test_server import create_server
from OCC.Core.BRepPrimAPI import BRepPrimAPI_MakeBox
from OCC.Core.IFSelect import IFSelect_RetDone
from OCC.Core.STEPControl import STEPControl_Writer, STEPControl_AsIs


def write_box(path, width):
    writer = STEPControl_Writer()
    assert writer.Transfer(BRepPrimAPI_MakeBox(width, 20, 30).Shape(), STEPControl_AsIs) == IFSelect_RetDone
    assert writer.Write(str(path)) == IFSelect_RetDone


class StepWorkerGeometryTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix='cnc-step-geometry-')
        self.directory = Path(self.temp.name)
        self.runner = StepJobRunner()
        self.path = self.directory / 'box.step'
        write_box(self.path, 10)

    def tearDown(self):
        self.runner.close()
        self.temp.cleanup()

    def test_missing_occ_dll_does_not_crash_geometry_module_initialization(self):
        tree = ast.parse((ROOT / 'step_geometry.py').read_text(encoding='utf-8'))
        import_guard = next(node for node in tree.body if isinstance(node, ast.Try))
        original_import = builtins.__import__
        def missing_dll(name, *args, **kwargs):
            if name.startswith('OCC.'):
                raise OSError('Synthetic unavailable native DLL')
            return original_import(name, *args, **kwargs)
        namespace = {}
        with patch('builtins.__import__', missing_dll):
            exec(compile(ast.Module(body=[import_guard], type_ignores=[]),
                         'step_geometry.py', 'exec'), namespace)
        self.assertFalse(namespace['OCC_AVAILABLE'])

    def test_worker_matches_existing_exact_functions_and_changed_source(self):
        started = time.monotonic()
        actual = self.runner.run('analyze_single_step_file', self.path, timeout=20)
        expected = geometry.analyze_single_step_file(str(self.path))
        self.assertEqual(actual, expected)
        self.assertAlmostEqual(self.runner.run('compute_step_volume', self.path), 6000)
        self.assertAlmostEqual(self.runner.run('compute_step_area', self.path), 2200)
        self.assertEqual(self.runner.run('compute_step_mass_properties', self.path)['volume_mm3'],
                         geometry.compute_step_mass_properties(str(self.path))['volume_mm3'])
        preview = self.runner.run('build_single_step_preview', self.path)
        self.assertIsInstance(preview, bytes)
        self.assertGreater(len(preview), 84)
        self.assertEqual(self.runner.diagnostics['cache_entries'], 3)
        self.assertLess(time.monotonic() - started, 20)
        write_box(self.path, 15)
        self.assertAlmostEqual(self.runner.run('compute_step_volume', self.path), 9000)

    def test_early_server_cli_dispatch_uses_no_app_startup(self):
        # The production frozen executable has the same early command branch.
        runner = StepJobRunner(worker_command=[sys.executable, '-B', str(ROOT / 'server.py'),
                                               '--cnc-step-worker'])
        try:
            result = runner.run('compute_step_volume', self.path, timeout=20)
            self.assertAlmostEqual(result, 6000)
        finally:
            runner.close()
        tree = ast.parse((ROOT / 'server.py').read_text(encoding='utf-8-sig'))
        self.assertIsInstance(tree.body[1], ast.If)
        self.assertIn('--cnc-step-worker', ast.unparse(tree.body[1]))
        self.assertLess(tree.body[1].lineno, next(node.lineno for node in tree.body
            if isinstance(node, ast.ImportFrom) and node.module == 'flask'))

    def test_source_validation_error_retains_api_contract(self):
        from OCC.Core.BRep import BRep_Builder
        from OCC.Core.TopoDS import TopoDS_Compound
        compound = TopoDS_Compound()
        builder = BRep_Builder()
        builder.MakeCompound(compound)
        builder.Add(compound, BRepPrimAPI_MakeBox(10, 10, 10).Shape())
        builder.Add(compound, BRepPrimAPI_MakeBox(10, 10, 10).Shape())
        writer = STEPControl_Writer()
        writer.Transfer(compound, STEPControl_AsIs)
        writer.Write(str(self.path))
        server = create_server(self.runner)
        with self.path.open('rb') as source:
            response = server.app.test_client().post('/api/step/stock',
                data={'file': (io.BytesIO(source.read()), 'assembly.step')})
        self.assertEqual(response.status_code, 422)
        self.assertEqual(response.get_json()['code'], 'ASSEMBLY_NOT_SUPPORTED')
        self.assertEqual(response.get_json()['solid_count'], 2)

    def test_hung_child_does_not_block_health_or_leave_native_work(self):
        runner = StepJobRunner(max_workers=1, worker_command=[sys.executable, '-B',
            str(ROOT / 'tests' / 'fixtures' / 'step_worker_fixture.py')])
        server = create_server(runner)
        server.STEP_TIMEOUT_SECS = 0.6
        try:
            with concurrent.futures.ThreadPoolExecutor() as pool:
                future = pool.submit(lambda: server.app.test_client().post('/api/step/volume',
                    data={'file': (io.BytesIO(b'hang'), 'hung.step')}))
                for _ in range(100):
                    if runner.diagnostics['active_pids']:
                        break
                    time.sleep(0.01)
                started = time.monotonic()
                health = server.app.test_client().get('/api/health')
                self.assertEqual(health.status_code, 200)
                self.assertTrue(health.get_json()['ok'])
                self.assertLess(time.monotonic() - started, 0.25)
                response = future.result(timeout=4)
                self.assertEqual(response.status_code, 504)
                self.assertTrue(response.get_json()['timeout'])
            self.assertEqual(runner.diagnostics['active_pids'], [])
        finally:
            runner.close()


if __name__ == '__main__':
    warnings.showwarning = lambda *args, **kwargs: None
    unittest.main()
