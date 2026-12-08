"""Real child-process fixture; never imported by or bundled into the app."""
import json
import os
from pathlib import Path
import sys
import time
import subprocess

request_path, result_path = map(Path, sys.argv[-2:])
request = json.loads(request_path.read_text(encoding='utf-8'))
operation = request['operation']
source = Path(request['filepath']).read_text(encoding='utf-8')
if source == 'hang-tree':
    child = subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(60)'],
        creationflags=subprocess.CREATE_NO_WINDOW if os.name == 'nt' else 0)
    # The test polls for existence: publish a complete JSON marker atomically
    # so a reader cannot observe the gap between file creation and its write.
    marker_pending = request_path.parent / 'descendant.pending'
    marker_pending.write_text(json.dumps({'pid': child.pid}), encoding='utf-8')
    marker_pending.replace(request_path.parent / 'descendant.json')
hang_only_operation = {'hang-stock-only': 'analyze_single_step_file',
                       'hang-preview-only': 'build_single_step_preview'}.get(source)
if (hang_only_operation == operation
        or (source.startswith('hang') and hang_only_operation is None)):
    while True:
        time.sleep(10)
if source.startswith('slow'):
    time.sleep(0.25)
if source == 'crash':
    os._exit(7)
if source == 'error':
    payload = {'error': {'message': 'Expected source error', 'code': 'NO_CLOSED_SOLID',
                         'solid_count': 0, 'status_code': 422}}
else:
    operations = [operation]
    if operation in ('compute_step_volume', 'compute_step_area', 'compute_step_mass_properties'):
        operations = ['compute_step_volume', 'compute_step_area', 'compute_step_mass_properties']
    value = {'pid': os.getpid(), 'source': source, 'args': request.get('args'),
             'secret_present': any(key in os.environ for key in
                 ('GEMINI_API_KEY', 'OPENAI_API_KEY', 'JWT_SECRET', 'LOCALAPPDATA', 'GOOGLE_API_KEY'))}
    payload = {'results': {name: {'kind': 'json', 'value': value} for name in operations}}
result_path.write_text(json.dumps(payload), encoding='utf-8')
