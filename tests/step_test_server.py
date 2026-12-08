"""Load actual STEP HTTP handlers without application config/startup side effects."""
import ast
import json
import logging
import os
from pathlib import Path
import sys
import tempfile
import threading
import time
import types
from urllib.parse import urlsplit
from flask import Flask, Response, jsonify, request
import step_geometry
from step_worker import StepBackendBusyError, StepJobCancelledError, StepJobTerminationError, StepJobRunner, StepWorkerFailure

ROOT = Path(__file__).resolve().parents[1]


def create_server(runner=None):
    module = types.ModuleType('isolated_step_server')
    module.__dict__.update(globals())
    for name in step_geometry.__all__:
        module.__dict__[name] = getattr(step_geometry, name)
    module.__dict__.update(app=Flask('isolated-step-tests'), OCC_AVAILABLE=step_geometry.OCC_AVAILABLE,
        STEP_TIMEOUT_SECS=60, ASSEMBLY_STEP_TIMEOUT_SECS=180,
        ASSEMBLY_PREVIEW_TIMEOUT_SECS=20,
        _ASSEMBLY_PREVIEW_STATE={'lock': threading.Lock(), 'cancel': None, 'foreground_waiting': False, 'quarantined': False},
        _ASSEMBLY_XCAF_LOCK=threading.Lock(), _STEP_JOB_RUNNER=runner or StepJobRunner())
    names = {'_run_with_timeout', '_run_assembly_xcaf', '_trusted_desktop_origins',
             '_is_trusted_desktop_request', '_require_local_api_request', 'add_cors_headers',
             'api_step_volume', 'api_step_area', 'api_step_mprops', 'api_step_stock',
             'api_step_preview', 'api_assembly_geometry', 'api_assembly_inventory', 'api_health'}
    source = ast.parse((ROOT / 'server.py').read_text(encoding='utf-8-sig'))
    exec(compile(ast.Module(body=[node for node in source.body
        if isinstance(node, ast.FunctionDef) and node.name in names], type_ignores=[]),
        'server.py', 'exec'), module.__dict__)
    return module


server = create_server()
