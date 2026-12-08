"""Regression tests for collision-safe XCAF product identity."""

from __future__ import annotations

import io
import json
import os
import sys
import tempfile
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from step_test_server import server  # noqa: E402

from OCC.Core.BRepPrimAPI import BRepPrimAPI_MakeBox  # noqa: E402
from OCC.Core.IFSelect import IFSelect_RetDone  # noqa: E402
from OCC.Core.STEPCAFControl import STEPCAFControl_Writer  # noqa: E402
from OCC.Core.STEPControl import STEPControl_AsIs  # noqa: E402
from OCC.Core.TDataStd import TDataStd_Name  # noqa: E402
from OCC.Core.TDocStd import TDocStd_Document  # noqa: E402
from OCC.Core.XCAFDoc import XCAFDoc_DocumentTool  # noqa: E402


def _write_duplicate_name_step(path: str) -> None:
    """Write two distinct products with the same generic display name."""
    doc = TDocStd_Document('xcaf-identity-regression')
    shape_tool = XCAFDoc_DocumentTool.ShapeTool(doc.Main())
    for dimensions in ((10, 10, 10), (20, 10, 10)):
        label = shape_tool.AddShape(BRepPrimAPI_MakeBox(*dimensions).Shape(), False)
        TDataStd_Name.Set(label, 'Part')

    writer = STEPCAFControl_Writer()
    assert writer.Transfer(doc, STEPControl_AsIs)
    assert writer.Write(path) == IFSelect_RetDone


def run() -> None:
    handle, step_path = tempfile.mkstemp(suffix='.step')
    os.close(handle)
    try:
        _write_duplicate_name_step(step_path)

        first = server.extract_xcaf_assembly_inventory(step_path)
        second = server.extract_xcaf_assembly_inventory(step_path)
        first_items = first['items']
        second_items = second['items']

        assert first['identity_version'] == 'xcaf-label-v1'
        assert first['source_fingerprint'].startswith('sha256:')
        assert len(first_items) == 2
        assert len({item['product_id'] for item in first_items}) == 2
        assert len({item['label_entry'] for item in first_items}) == 2
        assert {item['part_no'] for item in first_items} == {'Part'}
        assert all(item['name_ambiguous'] for item in first_items)
        assert all(item['name_collision_count'] == 2 for item in first_items)
        assert first['has_name_collisions'] is True
        assert first['name_collisions'][0]['count'] == 2

        # Reading the same source file again must reproduce the same identities.
        assert [item['product_id'] for item in first_items] == [
            item['product_id'] for item in second_items
        ]
        assert [item['label_entry'] for item in first_items] == [
            item['label_entry'] for item in second_items
        ]
        assert server._xcaf_product_id('part', '0:1:1:1', 'sha256:a') != (
            server._xcaf_product_id('part', '0:1:1:1', 'sha256:b')
        )

        # Legacy name selection remains backward compatible but explicitly
        # returns both ambiguous products rather than silently merging them.
        legacy = server.extract_xcaf_assembly_geometry(step_path, ['Part'])
        assert legacy['has_name_collisions'] is True
        assert legacy['unique_part_count'] == 2
        assert {part['finished_volume_mm3'] for part in legacy['parts']} == {1000.0, 2000.0}
        assert {part['surface_area_mm2'] for part in legacy['parts']} == {600.0, 1000.0}

        # Stable identity selection resolves exactly one product despite the
        # duplicate display name.
        chosen_id = first_items[0]['product_id']
        selected = server.extract_xcaf_assembly_geometry(step_path, [], [chosen_id])
        assert selected['unique_part_count'] == 1
        assert selected['parts'][0]['product_id'] == chosen_id
        assert selected['has_name_collisions'] is False

        # Endpoint contract forwards stable IDs while preserving the legacy
        # part_numbers field for older desktop builds.
        original_occ_available = server.OCC_AVAILABLE
        original_runner = server._run_assembly_xcaf
        captured = {}
        try:
            server.OCC_AVAILABLE = True

            def capture_runner(function, _path, part_numbers, part_ids):
                captured['function'] = function
                captured['part_numbers'] = part_numbers
                captured['part_ids'] = part_ids
                return {'parts': [], 'errors': [], 'unique_part_count': 0}

            server._run_assembly_xcaf = capture_runner
            client = server.app.test_client()
            response = client.post(
                '/api/assembly/geometry',
                data={
                    'file': (io.BytesIO(b'ISO-10303-21;ENDSEC;'), 'sample.step'),
                    'part_numbers': json.dumps(['Part']),
                    'part_ids': json.dumps([chosen_id]),
                },
                content_type='multipart/form-data',
            )
            assert response.status_code == 200
            assert captured['function'] is server.extract_xcaf_assembly_geometry
            assert captured['part_numbers'] == ['Part']
            assert captured['part_ids'] == [chosen_id]
            assert response.get_json()['units']['area'] == 'mm^2'

            invalid = client.post(
                '/api/assembly/geometry',
                data={
                    'file': (io.BytesIO(b'ISO-10303-21;ENDSEC;'), 'sample.step'),
                    'part_ids': json.dumps({'not': 'an array'}),
                },
                content_type='multipart/form-data',
            )
            assert invalid.status_code == 400
            assert 'part_ids must be an array' in invalid.get_json()['error']
        finally:
            server.OCC_AVAILABLE = original_occ_available
            server._run_assembly_xcaf = original_runner

        print('Assembly XCAF stable identity passed')
    finally:
        if os.path.exists(step_path):
            os.unlink(step_path)


if __name__ == '__main__':
    run()
