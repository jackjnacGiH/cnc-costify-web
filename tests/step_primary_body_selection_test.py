"""Regression checks for CAD primary-body selection in single STEP files."""

from pathlib import Path
import sys


ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import step_geometry as server
from OCC.Core.BRepGProp import brepgprop_VolumeProperties
from OCC.Core.BRepPrimAPI import BRepPrimAPI_MakeBox
from OCC.Core.GProp import GProp_GProps


def volume_mm3(shape):
    props = GProp_GProps()
    brepgprop_VolumeProperties(shape, props)
    return abs(float(props.Mass()))


def run():
    primary = BRepPrimAPI_MakeBox(10, 10, 10).Solid()
    construction_a = BRepPrimAPI_MakeBox(4, 4, 4).Solid()
    construction_b = BRepPrimAPI_MakeBox(3, 3, 3).Solid()
    primary_stock = server._safe_stock_from_product_shape(primary)
    assert abs(primary_stock['surface_area_mm2'] - 600.0) < 1e-6
    selected = server._select_dominant_single_product_solid(
        [construction_a, primary, construction_b]
    )
    assert abs(volume_mm3(selected) - 1000.0) < 1e-6

    equal_a = BRepPrimAPI_MakeBox(10, 10, 10).Solid()
    equal_b = BRepPrimAPI_MakeBox(10, 10, 10).Solid()
    try:
        server._select_dominant_single_product_solid([equal_a, equal_b])
    except server.StepGeometryError as exc:
        assert exc.code == 'ASSEMBLY_NOT_SUPPORTED'
    else:
        raise AssertionError('Ambiguous multi-body STEP must be rejected')

    near_tie_a = BRepPrimAPI_MakeBox(51, 1, 1).Solid()
    near_tie_b = BRepPrimAPI_MakeBox(49, 1, 1).Solid()
    try:
        server._select_dominant_single_product_solid([near_tie_a, near_tie_b])
    except server.StepGeometryError as exc:
        assert exc.code == 'ASSEMBLY_NOT_SUPPORTED'
    else:
        raise AssertionError('A 51/49 multi-body STEP must not auto-select a body')

    original_loader = server._load_and_clean_step_shape
    original_solids = server._step_solids
    original_product_count = server._xcaf_measurable_product_count
    try:
        server._load_and_clean_step_shape = lambda _path: primary
        server._step_solids = lambda _shape: [primary, construction_a]
        for product_count in (None, 0, 2):
            server._xcaf_measurable_product_count = lambda _path, count=product_count: count
            try:
                server._validated_single_product_from_step('synthetic.step')
            except server.StepGeometryError as exc:
                assert exc.code == 'ASSEMBLY_NOT_SUPPORTED'
            else:
                raise AssertionError(
                    f'Multi-solid product_count={product_count!r} must be rejected'
                )
    finally:
        server._load_and_clean_step_shape = original_loader
        server._step_solids = original_solids
        server._xcaf_measurable_product_count = original_product_count

    # Local regression corpus: the CAD application imports only the dominant
    # finished body from this NX STEP, while eight smaller construction bodies
    # share the same XCAF product.
    fixture = ROOT / 'Test File' / 'Test00' / 'ENGINE OIL FLANGE_2026.stp'
    if fixture.exists():
        selected = server._validated_single_product_from_step(str(fixture))
        assert abs(volume_mm3(selected) - 114731.767006) < 0.01
        stock = server.analyze_single_step_file(str(fixture))
        selection = stock['geometry_selection']
        assert selection['source_solid_count'] == 9
        assert selection['ignored_solid_count'] == 8
        assert abs(selection['ignored_volume_mm3'] - 44099.065089) < 0.01

        area = server.compute_step_area(str(fixture))
        mass_properties = server.compute_step_mass_properties(str(fixture))
        assert abs(mass_properties['volume_mm3'] - volume_mm3(selected)) < 0.01
        assert abs(mass_properties['surface_area_mm2'] - area) < 0.01
        assert abs(stock['surface_area_mm2'] - area) < 0.01

    print('STEP primary-body selection passed')


if __name__ == '__main__':
    run()
