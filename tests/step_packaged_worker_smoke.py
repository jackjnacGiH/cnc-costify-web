"""Exercise only a packaged --cnc-step-worker; never start a server or user app."""
import argparse
import json
from pathlib import Path
import sys
import time

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from step_worker import StepJobRunner


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--exe', required=True, type=Path)
    parser.add_argument('--fixture', type=Path, default=ROOT / 'Test File' / 'Test00' / 'POM21.stp')
    args = parser.parse_args()
    executable, fixture = args.exe.resolve(strict=True), args.fixture.resolve(strict=True)
    runner = StepJobRunner(worker_command=[str(executable), '--cnc-step-worker'])
    report = {}
    try:
        # Cancel during onefile startup; the Job Object must also stop any
        # bootloader descendant, remove private extraction files, and recover.
        try:
            runner.run('compute_step_volume', fixture, timeout=0.01)
        except TimeoutError:
            report['startup_timeout_recovered'] = runner.diagnostics['active_pids'] == []
        else:
            report['startup_timeout_recovered'] = True  # Already finished legitimately.
        assert report['startup_timeout_recovered']
        started = time.monotonic()
        volume = runner.run('compute_step_volume', fixture, timeout=60)
        report['cold_metrics_seconds'] = round(time.monotonic() - started, 3)
        started = time.monotonic()
        area = runner.run('compute_step_area', fixture, timeout=60)
        mass = runner.run('compute_step_mass_properties', fixture, timeout=60)
        report['cached_area_mass_seconds'] = round(time.monotonic() - started, 4)
        assert volume > 0 and area > 0
        assert abs(mass['volume_mm3'] - volume) < 0.001
        assert abs(mass['surface_area_mm2'] - area) < 0.001
        stock = runner.run('analyze_single_step_file', fixture, timeout=60)
        assert stock['containment']['ok']
        assert abs(stock['finished_volume_mm3'] - volume) < 0.001
        preview = runner.run('build_single_step_preview', fixture, timeout=60)
        assert isinstance(preview, bytes) and len(preview) > 84
        inventory = runner.run('extract_xcaf_assembly_inventory', fixture, timeout=60)
        products = [item for item in inventory['items'] if item['kind'] == 'part']
        assert products
        # This real fixture also contains an empty COMPOUND product. Inventory
        # deliberately retains it; never assume its first item is a closed solid.
        geometry = runner.run('extract_xcaf_assembly_geometry', fixture, timeout=60)
        assert geometry['parts'], geometry.get('errors')
        product_id = geometry['parts'][0]['product_id']
        product = next(item for item in products if item['product_id'] == product_id)
        selected = runner.run('extract_xcaf_assembly_geometry', fixture,
                              [[], [product_id]], timeout=60)
        assert selected['unique_part_count'] == 1
        assert len(selected['parts']) == 1, selected.get('errors')
        assert selected['parts'][0]['product_id'] == product_id
        assert selected['parts'][0]['quantity'] == product['quantity']
        part_preview = runner.run('build_xcaf_part_preview', fixture,
            [product_id, product['label_entry'], product['source_fingerprint']], timeout=20)
        assert isinstance(part_preview, bytes) and 84 < len(part_preview) <= 8 * 1024 * 1024
        report.update(volume_mm3=volume, area_mm2=area, stock=stock['stock'],
                      preview_bytes=len(preview), xcaf_identity_quantity_preserved=True,
                      selected_part_preview_bytes=len(part_preview),
                      rejected_non_solid_products=len(geometry.get('errors', [])),
                      active_processes=len(runner.diagnostics['active_pids']))
        assert report['active_processes'] == 0
        print(json.dumps(report, ensure_ascii=True))
    finally:
        runner.close()


if __name__ == '__main__':
    main()
