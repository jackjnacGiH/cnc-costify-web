"""Verify single-STEP stock safety against the local Test File corpus."""

from __future__ import annotations

import argparse
import logging
import sys
import time
import warnings
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
try:
    sys.stdout.reconfigure(encoding="utf-8")
except Exception:
    pass

warnings.filterwarnings("ignore", category=DeprecationWarning)
logging.getLogger().setLevel(logging.ERROR)

import server  # noqa: E402

warnings.simplefilter("ignore")
warnings.showwarning = lambda *args, **kwargs: None
logging.disable(logging.CRITICAL)


def _assert_result(path: Path, result: dict) -> None:
    containment = result.get("containment") or {}
    assert containment.get("checked") is True, f"{path.name}: containment not checked"
    assert containment.get("ok") is True, f"{path.name}: containment failed"
    assert result["volume_mm3"] + 1e-6 >= result["finished_volume_mm3"], f"{path.name}: stock volume is too small"

    stock = result["stock"]
    exact = result["exact_envelope_mm"]
    tolerance = 1e-6
    if result["type"] == "cylinder":
        assert containment.get("outer_cylindrical_surface_confirmed") is True, f"{path.name}: cylinder outer surface not confirmed"
        assert stock["diameter_mm"] + tolerance >= exact["diameter_mm"], f"{path.name}: diameter rounded down"
        assert stock["length_mm"] + tolerance >= exact["length_mm"], f"{path.name}: length rounded down"
    else:
        stock_dims = sorted([stock["height_mm"], stock["width_mm"], stock["depth_mm"]])
        exact_dims = sorted([exact["height_mm"], exact["width_mm"], exact["depth_mm"]])
        assert all(stock_dims[index] + tolerance >= exact_dims[index] for index in range(3)), f"{path.name}: box rounded down"


def _synthetic_classification_checks() -> None:
    from OCC.Core.BRepPrimAPI import BRepPrimAPI_MakeBox, BRepPrimAPI_MakeCylinder

    square_bar = BRepPrimAPI_MakeBox(30.0, 30.0, 100.0).Shape()
    square_result = server._safe_stock_from_product_shape(square_bar)
    assert square_result["type"] == "box", "30x30x100 square bar was incorrectly forced to cylinder"
    _assert_result(Path("synthetic-square-bar"), square_result)

    cylinder = BRepPrimAPI_MakeCylinder(10.0, 100.0).Shape()
    cylinder_result = server._safe_stock_from_product_shape(cylinder)
    assert cylinder_result["type"] == "cylinder", "true cylinder was not detected"
    _assert_result(Path("synthetic-cylinder"), cylinder_result)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--dir", default=str(ROOT / "Test File"))
    args = parser.parse_args()
    test_dir = Path(args.dir).resolve()
    files = sorted([*test_dir.glob("*.stp"), *test_dir.glob("*.step"), *test_dir.glob("*.STP"), *test_dir.glob("*.STEP")])
    files = list(dict.fromkeys(files))
    if not files:
        print(f"FAIL: no STEP files found in {test_dir}")
        return 1

    passed = []
    rejected = []
    failed = []
    suite_started = time.perf_counter()
    for path in files:
        started = time.perf_counter()
        try:
            result = server.analyze_single_step_file(str(path))
            _assert_result(path, result)
            if path.name.lower() == "pom21.stp" and result["type"] != "cylinder":
                raise AssertionError("POM21 calibration part must remain a cylinder")
            if path.name.lower() == "al_base_1 modify 13092025.step":
                actual = sorted([
                    result["stock"]["height_mm"],
                    result["stock"]["width_mm"],
                    result["stock"]["depth_mm"],
                ])
                assert all(abs(a - b) <= 0.001 for a, b in zip(actual, [25.0, 300.0, 920.0])), (
                    f"AL_Base stock mismatch: {actual}"
                )
                assert time.perf_counter() - started <= 5.0, "AL_Base stock analysis exceeded 5 seconds"
            stock = result["stock"]
            passed.append(path.name)
            print(f"PASS   {path.name} | {time.perf_counter() - started:.3f}s | {result['type']} | {stock}")
        except server.StepGeometryError as exc:
            if exc.code == "ASSEMBLY_NOT_SUPPORTED":
                assembly = server.extract_xcaf_assembly_geometry(str(path))
                if not assembly.get("parts"):
                    raise AssertionError(f"{path.name}: XCAF assembly produced no measurable parts")
                for part in assembly["parts"]:
                    containment = part.get("containment") or {}
                    if containment.get("checked") is not True or containment.get("ok") is not True:
                        raise AssertionError(f"{path.name}/{part.get('part_no')}: unsafe XCAF stock")
                rejected.append(path.name)
                print(f"REJECT {path.name} | {exc.code} | solids={exc.solid_count} | XCAF parts={len(assembly['parts'])}")
            else:
                failed.append((path.name, f"{exc.code}: {exc}"))
                print(f"FAIL   {path.name} | {exc.code}: {exc}")
        except Exception as exc:
            failed.append((path.name, str(exc)))
            print(f"FAIL   {path.name} | {exc}")

    try:
        _synthetic_classification_checks()
        print("PASS   synthetic square-bar and cylinder classification")
    except Exception as exc:
        failed.append(("synthetic", str(exc)))
        print(f"FAIL   synthetic | {exc}")

    expected_reject = "D2514-001-23.stp"
    if expected_reject not in rejected:
        failed.append((expected_reject, "known five-solid file was not rejected"))
    if len(passed) < 10:
        failed.append(("corpus", f"too few single parts passed: {len(passed)}"))

    print(
        f"SUMMARY pass={len(passed)} rejected={len(rejected)} failed={len(failed)} "
        f"total={len(files)} elapsed={time.perf_counter() - suite_started:.3f}s"
    )
    if failed:
        for name, reason in failed:
            print(f"ERROR  {name}: {reason}")
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
