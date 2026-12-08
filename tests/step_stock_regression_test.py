"""Geometry regressions using real OCC without importing user config/server startup."""

import ast
import logging
import math
from pathlib import Path
import time
import unittest
import warnings

from OCC.Core.BRepAlgoAPI import BRepAlgoAPI_Cut, BRepAlgoAPI_Fuse
from OCC.Core.BRepBuilderAPI import BRepBuilderAPI_Transform
from OCC.Core.BRepGProp import brepgprop_VolumeProperties
from OCC.Core.BRepPrimAPI import BRepPrimAPI_MakeBox, BRepPrimAPI_MakeCylinder, BRepPrimAPI_MakeSphere
from OCC.Core.GProp import GProp_GProps
from OCC.Core.TopAbs import TopAbs_SOLID
from OCC.Core.TopExp import TopExp_Explorer
from OCC.Core.gp import gp_Ax1, gp_Dir, gp_Pnt, gp_Trsf


ROOT = Path(__file__).resolve().parents[1]
NAMES = {
    'StepGeometryError', '_step_solids', '_ceil_mm', '_mesh_shape_points',
    '_verified_cylinder_stock', '_safe_stock_from_product_shape',
}
source = ast.parse((ROOT / 'step_geometry.py').read_text(encoding='utf-8-sig'))
namespace = {
    'logging': logging, 'time': time, 'GProp_GProps': GProp_GProps,
    'brepgprop_VolumeProperties': brepgprop_VolumeProperties,
    'TopExp_Explorer': TopExp_Explorer, 'TopAbs_SOLID': TopAbs_SOLID,
}
exec(compile(ast.Module(body=[
    node for node in source.body
    if isinstance(node, (ast.FunctionDef, ast.ClassDef)) and node.name in NAMES
], type_ignores=[]), str(ROOT / 'step_geometry.py'), 'exec'), namespace)
stock_for = namespace['_safe_stock_from_product_shape']


class StockRegressionTests(unittest.TestCase):
    def setUp(self):
        warnings.simplefilter('ignore', DeprecationWarning)

    def test_cylinders_keep_nominal_dimensions_including_short_disks(self):
        for diameter, length in ((20, 100), (100, 100), (100, 20), (100, 5), (100, 0.5), (20, 5)):
            with self.subTest(diameter=diameter, length=length):
                result = stock_for(BRepPrimAPI_MakeCylinder(diameter / 2, length).Shape())
                self.assertEqual(result['type'], 'cylinder')
                self.assertEqual(result['stock'], {'diameter_mm': diameter, 'length_mm': length})
                self.assertAlmostEqual(result['volume_mm3'], math.pi * (diameter / 2) ** 2 * length)
                self.assertTrue(result['containment']['ok'])

    def test_rotated_translated_disk_uses_its_own_axis(self):
        shape = BRepPrimAPI_MakeCylinder(50, 20).Shape()
        transform = gp_Trsf()
        transform.SetRotation(gp_Ax1(gp_Pnt(0, 0, 0), gp_Dir(1, 1, 0)), 0.73)
        shape = BRepBuilderAPI_Transform(shape, transform, False).Shape()
        result = stock_for(shape)
        self.assertEqual(result['type'], 'cylinder')
        self.assertEqual(result['stock'], {'diameter_mm': 100, 'length_mm': 20})

    def test_curved_lobes_are_not_approved_from_mesh_nodes_alone(self):
        angle = math.radians(30)
        shape = BRepPrimAPI_MakeCylinder(10, 100).Shape()
        for sign in (1, -1):
            center = gp_Pnt(sign * 9.1 * math.cos(angle), sign * 9.1 * math.sin(angle), 50)
            shape = BRepAlgoAPI_Fuse(shape, BRepPrimAPI_MakeSphere(center, 1.1).Shape()).Shape()
        result = stock_for(shape)
        self.assertEqual(result['type'], 'cylinder')
        self.assertGreaterEqual(result['stock']['diameter_mm'], 20.40)
        self.assertEqual(result['stock']['length_mm'], 100)
        cylinder = BRepPrimAPI_MakeCylinder(result['stock']['diameter_mm'] / 2, 100).Shape()
        outside = BRepAlgoAPI_Cut(shape, cylinder).Shape()
        self.assertEqual(namespace['_step_solids'](outside), [])

    def test_square_plate_with_small_hole_stays_box_without_dense_meshing(self):
        plate = BRepPrimAPI_MakeBox(gp_Pnt(-50, -50, 0), 100, 100, 5).Shape()
        shape = BRepAlgoAPI_Cut(plate, BRepPrimAPI_MakeCylinder(5, 5).Shape()).Shape()
        original_mesh = namespace['_mesh_shape_points']
        try:
            def unexpected_mesh(_shape):
                self.fail('Small holes in square plates should not trigger dense cylinder meshing')
            namespace['_mesh_shape_points'] = unexpected_mesh
            result = stock_for(shape)
        finally:
            namespace['_mesh_shape_points'] = original_mesh
        self.assertEqual(result['type'], 'box')
        self.assertEqual(sorted(result['stock'].values()), [5, 100, 100])

    def test_square_bar_stays_box(self):
        result = stock_for(BRepPrimAPI_MakeBox(30, 30, 100).Shape())
        self.assertEqual(result['type'], 'box')
        self.assertEqual(result['volume_mm3'], 90000)

    def test_unverified_cylinder_falls_back_to_safe_box(self):
        original = namespace['_verified_cylinder_stock']
        try:
            namespace['_verified_cylinder_stock'] = lambda *args: None
            result = stock_for(BRepPrimAPI_MakeCylinder(10, 100).Shape())
        finally:
            namespace['_verified_cylinder_stock'] = original
        self.assertEqual(result['type'], 'box')
        self.assertGreaterEqual(result['volume_mm3'], result['finished_volume_mm3'])


if __name__ == '__main__':
    unittest.main()
