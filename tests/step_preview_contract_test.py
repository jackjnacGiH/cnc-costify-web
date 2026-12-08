"""Contract test for the display-only STEP preview endpoint."""

from __future__ import annotations

import io
import sys
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from step_test_server import server  # noqa: E402


def main() -> int:
    original_occ_available = server.OCC_AVAILABLE
    original_builder = server.build_single_step_preview
    original_timeout = server._run_with_timeout
    try:
        server.OCC_AVAILABLE = True
        server.build_single_step_preview = lambda _path: b"solid preview\nendsolid preview\n"
        server._run_with_timeout = lambda function, *args, **_kwargs: function(*args)

        client = server.app.test_client()
        missing = client.post('/api/step/preview', data={})
        assert missing.status_code == 400

        response = client.post(
            '/api/step/preview',
            data={'file': (io.BytesIO(b'ISO-10303-21;ENDSEC;'), 'sample.step')},
            content_type='multipart/form-data',
        )
        assert response.status_code == 200
        assert response.mimetype == 'model/stl'
        assert response.headers['X-CNC-Geometry-Source'] == 'STEP_EXACT'
        assert response.headers['X-CNC-Preview-Role'] == 'DISPLAY_ONLY'
        assert response.data.startswith(b'solid preview')
        print('STEP preview endpoint contract passed')
        return 0
    finally:
        server.OCC_AVAILABLE = original_occ_available
        server.build_single_step_preview = original_builder
        server._run_with_timeout = original_timeout


if __name__ == '__main__':
    raise SystemExit(main())
