# Frozen child jobs must branch before Flask, logging, or user config is loaded.
import sys
if __name__ == '__main__' and sys.argv[1:2] == ['--cnc-step-worker']:
    from step_worker import worker_main
    raise SystemExit(worker_main(sys.argv[2:]))

from flask import Flask, Response, send_from_directory, request, jsonify, g
import os
import sys
import time
import tempfile
import logging
import subprocess
import json
import urllib.request
import urllib.error
from urllib.parse import urlsplit
import socket
import io
import uuid
import base64
import hashlib
import threading
import re
from datetime import datetime
from logging.handlers import RotatingFileHandler

# Setup file logging for debugging packaged app (MOVED UP)
log_dir = os.path.join(os.path.expanduser('~'), 'Documents')
log_file = os.path.join(log_dir, 'CNC_Costify_AI_Log.txt')

# Configure root logger
root_logger = logging.getLogger()
root_logger.setLevel(logging.INFO)
# Remove existing handlers to avoid duplication
for handler in root_logger.handlers[:]:
    root_logger.removeHandler(handler)
# Add rotating file handler (max 5 MB x 3 backups) so health/runtime logs never grow unbounded
try:
    file_handler = RotatingFileHandler(log_file, maxBytes=5 * 1024 * 1024, backupCount=3, encoding='utf-8')
    file_handler.setFormatter(logging.Formatter('%(asctime)s [%(levelname)s] %(message)s'))
    root_logger.addHandler(file_handler)
except Exception as e:
    print(f"Failed to setup file logging: {e}")
# Add a console stream only in source/dev mode.  A windowed PyInstaller build
# has no valid stdout handle; attaching a StreamHandler there can raise
# ``OSError: [Errno 22] Invalid argument`` before the Flask server starts.
if not getattr(sys, 'frozen', False) and sys.stdout is not None:
    stream_handler = logging.StreamHandler(sys.stdout)
    stream_handler.setFormatter(logging.Formatter('%(asctime)s [%(levelname)s] %(message)s'))
    root_logger.addHandler(stream_handler)

logging.info("Backend Server Started")
logging.info(f"Python Version: {sys.version}")
logging.info(f"Server Script Version: 6.2.0")

# Fix OCC Environment Variables (Critical for OneFile)
if getattr(sys, 'frozen', False):
    base_dir = sys._MEIPASS
    logging.info(f"Running in frozen mode. Base dir: {base_dir}")
    
    # Add base_dir to DLL search path (Python 3.8+) and PATH
    try:
        os.add_dll_directory(base_dir)
    except (AttributeError, OSError):
        pass
    os.environ['PATH'] = base_dir + os.pathsep + os.environ['PATH']
    logging.info(f"Added {base_dir} to DLL search path and PATH")

    # Check bundled resources
    occ_res_dir = os.path.join(base_dir, 'share', 'opencascade', 'resources')
    if os.path.exists(occ_res_dir):
        logging.info(f"Found bundled OCC resources at {occ_res_dir}")
        if 'CSF_UnitsDefinition' not in os.environ:
             units_file = os.path.join(occ_res_dir, 'UnitsAPI', 'Units.dat')
             if os.path.exists(units_file):
                 os.environ['CSF_UnitsDefinition'] = units_file
                 logging.info(f"Set CSF_UnitsDefinition to {units_file}")
             else:
                 logging.error(f"Units.dat not found at {units_file}")
        
        if 'CSF_STEPDefaults' not in os.environ:
             step_dir = os.path.join(occ_res_dir, 'XSTEPResource')
             if os.path.exists(step_dir):
                 os.environ['CSF_STEPDefaults'] = step_dir
                 logging.info(f"Set CSF_STEPDefaults to {step_dir}")

        # Set other necessary variables
        if 'CASROOT' not in os.environ:
             os.environ['CASROOT'] = os.path.dirname(occ_res_dir)

        if 'CSF_StandardDefaults' not in os.environ:
             os.environ['CSF_StandardDefaults'] = os.path.join(occ_res_dir, 'StdResource')
             os.environ['CSF_PluginDefaults'] = os.path.join(occ_res_dir, 'StdResource')
             os.environ['CSF_XCAFDefaults'] = os.path.join(occ_res_dir, 'StdResource')
        
        if 'CSF_ShadersDirectory' not in os.environ:
             os.environ['CSF_ShadersDirectory'] = os.path.join(occ_res_dir, 'Shaders')

    else:
        logging.warning(f"Bundled OCC resources NOT found at {occ_res_dir}")

try:
    from OCC.Core.STEPControl import STEPControl_Reader
    from OCC.Core.IFSelect import IFSelect_RetDone
    from OCC.Core.TopExp import TopExp_Explorer
    from OCC.Core.TopAbs import TopAbs_SOLID
    from OCC.Core.GProp import GProp_GProps
    from OCC.Core.BRepGProp import brepgprop_VolumeProperties, brepgprop_SurfaceProperties
    from OCC.Core.gp import gp_Ax1
    OCC_AVAILABLE = True
except Exception as e:
    logging.error(f"Failed to import OCC: {e}")
    OCC_AVAILABLE = False
    if getattr(sys, 'frozen', False):
        try:
             logging.info(f"Listing _MEIPASS content: {os.listdir(sys._MEIPASS)}")
        except Exception as list_err:
             logging.error(f"Failed to list _MEIPASS: {list_err}")

app = Flask(__name__)


def _trusted_desktop_origins():
    """The local Electron UI and supported local development entry points."""
    ports = {5000, 5001, 5002, 5500}
    for setting in ('PORT', 'FLASK_PORT'):
        try:
            port = int(os.environ.get(setting, ''))
            if 1 <= port <= 65535:
                ports.add(port)
        except (TypeError, ValueError):
            pass
    origins = {
        f'http://{host}:{port}'
        for host in ('localhost', '127.0.0.1', '[::1]')
        for port in ports
    }
    if not getattr(sys, 'frozen', False):
        try:
            configured = urlsplit(os.environ.get('APP_URL', ''))
            if (configured.scheme in ('http', 'https')
                    and configured.hostname in ('localhost', '127.0.0.1', '::1')
                    and not configured.username and not configured.password):
                origins.add(f'{configured.scheme}://{configured.netloc}')
        except ValueError:
            pass
    return origins


def _is_trusted_desktop_request():
    if any(name.lower() == 'forwarded' or name.lower().startswith('x-forwarded-')
           or name.lower() == 'x-real-ip' for name in request.headers.keys()):
        return False
    address = str(request.remote_addr or '')
    if address.startswith('::ffff:'):
        address = address[len('::ffff:'):]
    if address not in ('127.0.0.1', '::1'):
        return False
    try:
        host = urlsplit(f'http://{request.host}')
        if (host.hostname not in ('localhost', '127.0.0.1', '::1')
                or host.username or host.password):
            return False
    except ValueError:
        return False
    origin = request.headers.get('Origin')
    if origin is not None:
        # In particular, do not trust opaque/file/sandboxed "null" origins.
        return origin in _trusted_desktop_origins()
    # Local native callers (including the Node proxy) do not send an Origin.
    # A browser's cross-site request must not gain access by omitting it.
    if request.headers.get('Sec-Fetch-Site', '').lower() == 'cross-site':
        return False
    referer = request.headers.get('Referer')
    if referer:
        try:
            parsed = urlsplit(referer)
            if f'{parsed.scheme}://{parsed.netloc}' not in _trusted_desktop_origins():
                return False
        except ValueError:
            return False
    return True


@app.before_request
def _require_local_api_request():
    if not request.path.startswith('/api/'):
        return None
    if not _is_trusted_desktop_request():
        return jsonify({'ok': False, 'error': 'LOCAL_ONLY'}), 403
    if request.method == 'OPTIONS':
        return Response(status=204)

logging.info(f"OCC_AVAILABLE: {OCC_AVAILABLE}")
if OCC_AVAILABLE:
    logging.info(f"CSF_UnitsDefinition: {os.environ.get('CSF_UnitsDefinition', 'Not Set')}")
    if os.environ.get('CSF_UnitsDefinition'):
        logging.info(f"  File exists: {os.path.exists(os.environ['CSF_UnitsDefinition'])}")
    logging.info(f"CSF_UnitsLexicon: {os.environ.get('CSF_UnitsLexicon', 'Not Set')}")

# Resolve base directory for static files (supports PyInstaller onefile via _MEIPASS)
BASE_DIR = getattr(sys, '_MEIPASS', os.path.dirname(__file__))

# Persistent calibration reference path — search bundled (_MEIPASS) and external locations
def _resolve_calibration_path():
    candidates = [
        os.path.join(BASE_DIR, 'calibration_reference.json'),
        os.path.join(os.path.dirname(__file__), 'calibration_reference.json'),
    ]
    for p in candidates:
        if os.path.exists(p):
            return p
    return candidates[0]
CALIBRATION_PATH = _resolve_calibration_path()

# --- AI Provider Config (persistent) ---
# Prefer LocalAppData (always writable); fallback to ProgramData; last resort next to script
def _pick_config_dir():
    """Pick config dir, preferring an EXISTING api_config.json with non-empty keys
    so Python doesn't ignore configs the Node frontend wrote elsewhere."""
    try:
        _localappdata = os.environ.get('LOCALAPPDATA') or os.path.join(os.path.expanduser('~'), 'AppData', 'Local')
    except Exception:
        _localappdata = os.path.join(os.path.expanduser('~'), 'AppData', 'Local')
    _candidates = [
        os.path.join(_localappdata, 'CNC Costify AI', 'config'),
        os.path.join(os.environ.get('PROGRAMDATA', r'C:\ProgramData'), 'CNC Costify AI', 'config'),
        os.path.join(os.path.dirname(__file__), 'config'),
    ]
    # Pass 1: existing config with non-empty Gemini key or OpenRouter key
    for _d in _candidates:
        _cfg = os.path.join(_d, 'api_config.json')
        if os.path.exists(_cfg):
            try:
                with open(_cfg, 'r', encoding='utf-8') as _f:
                    _data = json.load(_f) or {}
                _g = (_data.get('gemini') or {})
                _or = (_data.get('openrouter') or {})
                _oa = (_data.get('openai') or {})
                _has_keys = bool(_g.get('api_key') or _g.get('api_keys') or _or.get('api_key') or _oa.get('api_key'))
                if _has_keys:
                    return _d
            except Exception:
                pass
    # Pass 2: any existing config (even if empty)
    for _d in _candidates:
        if os.path.exists(os.path.join(_d, 'api_config.json')):
            return _d
    # Pass 3: first writable candidate
    for _d in _candidates:
        try:
            os.makedirs(_d, exist_ok=True)
            _t = os.path.join(_d, '.write_test')
            with open(_t, 'w') as _f:
                _f.write('ok')
            os.remove(_t)
            return _d
        except Exception:
            continue
    return _candidates[-1]

CONFIG_DIR = _pick_config_dir()

AI_CONFIG_PATH = os.path.join(CONFIG_DIR, 'api_config.json')
AI_CONFIG_PATH_LEGACY = os.path.join(os.path.dirname(__file__), 'api_config.json')

# --- Runtime timeouts (tunable via environment) ---
try:
    GEMINI_TIMEOUT_SECS = int(os.environ.get('GEMINI_TIMEOUT_SECS') or '25')
except Exception:
    GEMINI_TIMEOUT_SECS = 25

try:
    STEP_TIMEOUT_SECS = int(os.environ.get('STEP_TIMEOUT_SECS') or '60')
except Exception:
    STEP_TIMEOUT_SECS = 60

try:
    # Large, valid assemblies spend most of their time transferring the STEP
    # document into XCAF before per-part geometry can be calculated. Keep the
    # shorter timeout for single-part tools, but allow assembly work to finish.
    ASSEMBLY_STEP_TIMEOUT_SECS = max(
        STEP_TIMEOUT_SECS,
        int(os.environ.get('ASSEMBLY_STEP_TIMEOUT_SECS') or '180'),
    )
except Exception:
    ASSEMBLY_STEP_TIMEOUT_SECS = max(STEP_TIMEOUT_SECS, 180)


from step_worker import StepBackendBusyError, StepJobCancelledError, StepJobTerminationError, StepJobRunner, StepWorkerFailure
_ASSEMBLY_XCAF_LOCK = threading.Lock()
_ASSEMBLY_PREVIEW_STATE = {'lock': threading.Lock(), 'cancel': None, 'foreground_waiting': False, 'quarantined': False}
ASSEMBLY_PREVIEW_TIMEOUT_SECS = 20
_STEP_JOB_RUNNER = StepJobRunner()

def _run_with_timeout(fn, *args, timeout=None, cancel_event=None):
    """Run a fixed STEP operation in a killable, isolated native process."""
    t = timeout if timeout is not None else STEP_TIMEOUT_SECS
    try:
        options = {'timeout': t}
        if cancel_event is not None:
            options['cancel_event'] = cancel_event
        return _STEP_JOB_RUNNER.run(fn.__name__, args[0], args[1:], **options)
    except StepWorkerFailure as exc:
        if exc.code:
            raise StepGeometryError(exc.code, str(exc), solid_count=exc.solid_count,
                                    status_code=exc.status_code) from None
        raise RuntimeError(str(exc)) from None


def _run_assembly_xcaf(fn, *args):
    """Foreground XCAF takes priority over cancelable display-only work.

    Real analysis still uses the existing lock and timeout. Only the new part
    preview receives a cancellation token; a browser disconnect alone cannot
    cancel Flask/native work, so foreground admission explicitly supersedes it.
    """
    state = _ASSEMBLY_PREVIEW_STATE
    is_preview = fn.__name__ == 'build_xcaf_part_preview'
    cancel_event = threading.Event() if is_preview else None
    wait_for_preview = False
    with state['lock']:
        if state['quarantined']:
            raise StepBackendBusyError('ไม่สามารถหยุด STEP Preview ได้ กรุณาปิดแล้วเปิดโปรแกรมใหม่')
        if state['foreground_waiting']:
            raise StepBackendBusyError('ระบบกำลังวิเคราะห์ Assembly ก่อนหน้า กรุณารอให้เสร็จแล้วลองอีกครั้ง')
        if not is_preview and state['cancel'] is not None:
            state['foreground_waiting'] = True
            state['cancel'].set()
            wait_for_preview = True
        else:
            if not _ASSEMBLY_XCAF_LOCK.acquire(blocking=False):
                raise StepBackendBusyError('ระบบกำลังวิเคราะห์ Assembly ก่อนหน้า กรุณารอให้เสร็จแล้วลองอีกครั้ง')
            if is_preview:
                state['cancel'] = cancel_event
    if wait_for_preview:
        try:
            # Cancellation kills/reaps the native tree before releasing the
            # lock. New previews cannot jump ahead while this waiter exists.
            acquired = _ASSEMBLY_XCAF_LOCK.acquire(timeout=5)
        finally:
            with state['lock']:
                state['foreground_waiting'] = False
        if not acquired:
            raise StepBackendBusyError('ไม่สามารถหยุด STEP Preview ได้ กรุณารอแล้วลองอีกครั้ง')
    quarantined = False
    try:
        if is_preview:
            return _run_with_timeout(fn, *args,
                timeout=min(20, max(0.01, float(ASSEMBLY_PREVIEW_TIMEOUT_SECS))), cancel_event=cancel_event)
        return _run_with_timeout(fn, *args, timeout=ASSEMBLY_STEP_TIMEOUT_SECS)
    except StepJobTerminationError:
        quarantined = is_preview
        raise
    finally:
        with state['lock']:
            if is_preview and state['cancel'] is cancel_event:
                state['cancel'] = None
            if quarantined:
                # Preserve exclusive XCAF quarantine even though this runner's
                # second slot may otherwise admit more work after OS refusal.
                state['quarantined'] = True
            else:
                _ASSEMBLY_XCAF_LOCK.release()

def _mask_key(k: str) -> str:
    try:
        if not k:
            return ''
        k = str(k)
        if len(k) <= 8:
            return '*' * len(k)
        return f"{k[:4]}...{k[-4:]}"
    except Exception:
        return ''

def _load_ai_config() -> dict:
    cfg = {}
    loaded_from_legacy = False
    try:
        path_candidates = [AI_CONFIG_PATH, AI_CONFIG_PATH_LEGACY]
        for _p in path_candidates:
            if os.path.exists(_p):
                with open(_p, 'r', encoding='utf-8') as f:
                    cfg = json.load(f) or {}
                loaded_from_legacy = (_p == AI_CONFIG_PATH_LEGACY)
                break
    except Exception:
        try:
            app.logger.exception('Failed to read AI config')
        except Exception:
            pass
    # If read from legacy path, migrate to primary path when missing
    try:
        if loaded_from_legacy and not os.path.exists(AI_CONFIG_PATH):
            _save_ai_config(cfg)
    except Exception:
        try:
            app.logger.warning('Failed to migrate AI config from legacy path')
        except Exception:
            pass
    # defaults (no proxy Base URL, no Azure Speech)
    provider = cfg.get('provider') or os.environ.get('AI_PROVIDER') or 'gemini'
    gemini = cfg.get('gemini') or {}
    openrouter = cfg.get('openrouter') or {}
    openai = cfg.get('openai') or {}
    cfg = {
        'provider': provider,
        'gemini': {
            'api_key': gemini.get('api_key', os.environ.get('GOOGLE_API_KEY') or os.environ.get('GEMINI_API_KEY') or ''),
            # Preserve multi-key array (managed by Node server) — fall back to single key
            'api_keys': gemini.get('api_keys') if isinstance(gemini.get('api_keys'), list) else None,
            'model': gemini.get('model') or os.environ.get('GEMINI_MODEL') or 'gemini-1.5-flash'
        },
        'openrouter': {
            'api_key': openrouter.get('api_key') or '',
            'model': openrouter.get('model') or 'qwen/qwen2.5-vl-72b-instruct',
        },
        'openai': {
            'api_key': openai.get('api_key', os.environ.get('OPENAI_API_KEY') or ''),
            'model': openai.get('model') or os.environ.get('OPENAI_MODEL') or 'gpt-4o-mini',
        },
    }
    return cfg

def _get_gemini_keys(cfg: dict) -> list:
    """Return all configured Gemini API keys (api_keys array or single api_key)."""
    g = cfg.get('gemini') or {}
    keys = g.get('api_keys') if isinstance(g.get('api_keys'), list) else None
    if keys is not None:
        return [k.strip() for k in keys if isinstance(k, str) and k.strip()]
    single = str(g.get('api_key', os.environ.get('GOOGLE_API_KEY') or os.environ.get('GEMINI_API_KEY') or '') or '').strip()
    return [single] if single else []

def _save_ai_config(cfg: dict) -> None:
    try:
        # Preserve multi-key array + OpenRouter section (managed by Node server)
        g_in = cfg.get('gemini') or {}
        or_in = cfg.get('openrouter') or {}
        oa_in = cfg.get('openai') or {}
        gemini_out = {
            'api_key': g_in.get('api_key') or '',
            'model': g_in.get('model') or 'gemini-1.5-flash'
        }
        if isinstance(g_in.get('api_keys'), list):
            gemini_out['api_keys'] = [k for k in g_in['api_keys'] if k]
        sanitized = {
            'provider': cfg.get('provider'),
            'gemini': gemini_out,
        }
        if or_in.get('api_key') or or_in.get('model'):
            sanitized['openrouter'] = {
                'api_key': or_in.get('api_key') or '',
                'model': or_in.get('model') or 'qwen/qwen2.5-vl-72b-instruct',
            }
        if oa_in.get('api_key') or oa_in.get('model'):
            sanitized['openai'] = {
                'api_key': oa_in.get('api_key') or '',
                'model': oa_in.get('model') or 'gpt-4o-mini',
            }
        try:
            with open(AI_CONFIG_PATH, 'w', encoding='utf-8') as f:
                json.dump(sanitized, f, ensure_ascii=False, indent=2)
        except Exception as e1:
            # Fallback to legacy path if primary write fails
            try:
                with open(AI_CONFIG_PATH_LEGACY, 'w', encoding='utf-8') as f:
                    json.dump(sanitized, f, ensure_ascii=False, indent=2)
                try:
                    app.logger.warning('AI config saved to legacy path due to write error on primary')
                except Exception:
                    pass
            except Exception as e2:
                try:
                    app.logger.exception(f'Failed to save AI config: {e1} | fallback: {e2}')
                except Exception:
                    pass
                raise
    except Exception:
        try:
            app.logger.exception('Failed to save AI config')
        except Exception:
            pass
        # Propagate to caller so UI can report failure
        raise

def _refresh_env_from_cfg(cfg: dict) -> None:
    try:
        os.environ['AI_PROVIDER'] = str(cfg.get('provider') or 'gemini')
        g_ = cfg.get('gemini') or {}
        os.environ.pop('OPENAI_API_KEY', None)
        os.environ.pop('OPENAI_MODEL', None)
        os.environ.pop('OPENAI_BASE_URL', None)
        os.environ['GOOGLE_API_KEY'] = str(g_.get('api_key') or '')
        os.environ['GEMINI_API_KEY'] = os.environ['GOOGLE_API_KEY']
        os.environ['GEMINI_MODEL'] = str(g_.get('model') or 'gemini-1.5-flash')
        # Remove Azure Speech related envs
        os.environ.pop('AZURE_SPEECH_KEY', None)
        os.environ.pop('AZURE_SPEECH_REGION', None)
    except Exception:
        try:
            app.logger.exception('Failed to refresh env from cfg')
        except Exception:
            pass

# File logging suitable for No Console mode and Windows installer
# Test actual write access before committing to a log directory
def _pick_log_dir():
    _programdata = os.environ.get('PROGRAMDATA', r'C:\ProgramData')
    _localappdata = os.environ.get('LOCALAPPDATA', os.path.expanduser('~'))
    # LOCALAPPDATA first — always writable by current user without admin rights
    _candidates = [
        os.path.join(_localappdata, 'CNC Costify AI', 'logs'),
        os.path.join(_programdata,  'CNC Costify AI', 'logs'),
        os.path.join(os.path.dirname(__file__), 'logs'),
    ]
    for _d in _candidates:
        try:
            os.makedirs(_d, exist_ok=True)
            _test = os.path.join(_d, 'server.log')
            with open(_test, 'a', encoding='utf-8') as _f:
                pass
            return _d
        except Exception:
            continue
    return _candidates[-1]  # last-resort (may still fail, but try)

LOG_DIR = _pick_log_dir()

_log_path = os.path.join(LOG_DIR, 'server.log')
try:
    _handler = RotatingFileHandler(_log_path, maxBytes=2 * 1024 * 1024, backupCount=3, encoding='utf-8')
    _formatter = logging.Formatter('%(asctime)s | %(levelname)s | pid=%(process)d | %(name)s | %(message)s')
    _handler.setFormatter(_formatter)
    _handler.setLevel(logging.INFO)
    app.logger.addHandler(_handler)
    app.logger.setLevel(logging.INFO)
    _wz = logging.getLogger('werkzeug')
    _wz.addHandler(_handler)
    _wz.setLevel(logging.INFO)
except Exception as _log_err:
    # Log setup failed (e.g. permission denied) — continue without file logging
    import sys as _sys
    print(f"[WARN] File logging disabled: {_log_err}", file=_sys.stderr)

# Request/Response logging with duration
@app.before_request
def _log_req():
    try:
        g._start = time.time()
    except Exception:
        g._start = None
    try:
        qs = request.query_string.decode('utf-8', 'ignore')
    except Exception:
        qs = ''
    app.logger.info(f"REQ {request.method} {request.path} qs='{qs}' len={request.content_length} ip={request.remote_addr}")
    # Attempt to log route matching info
    try:
        b = app.url_map.bind('')
        match = b.match(request.path, method=request.method)
        try:
            app.logger.info(f"ROUTE MATCH endpoint={match[0]} values={match[1]}")
        except Exception:
            app.logger.info(f"ROUTE MATCH raw={match}")
    except Exception as _ex:
        try:
            app.logger.info(f"ROUTE NO MATCH: {str(_ex)}")
        except Exception:
            pass

@app.after_request
def _log_res(resp):
    # Force /api/health 200 if any handler returned 404
    try:
        p = request.path.rstrip('/')
    except Exception:
        p = request.path
    if p == '/api/health' and request.method in ('GET', 'HEAD') and getattr(resp, 'status_code', 200) == 404:
        try:
            app.logger.info('AFTER_REQUEST override 404 /api/health -> 200')
        except Exception:
            pass
        from flask import Response
        import json as _json
        payload = {
            'ok': True,
            'status': 'running',
            'occ_available': bool(OCC_AVAILABLE),
            'time': time.time()
        }
        resp = Response(_json.dumps(payload), status=200, mimetype='application/json')
    try:
        started = getattr(g, '_start', None) or time.time()
        dur_ms = int((time.time() - started) * 1000)
    except Exception:
        dur_ms = -1
    app.logger.info(f"RES {resp.status_code} {request.method} {request.path} {dur_ms}ms")
    return resp

# Ensure /api/health responds 200 for GET/HEAD regardless of route resolution
@app.before_request
def _health_short_circuit():
    try:
        p = request.path.rstrip('/')
    except Exception:
        p = request.path
    if p == '/api/health' and request.method in ('GET', 'HEAD'):
        try:
            app.logger.info('SHORT CIRCUIT /api/health -> 200')
        except Exception:
            pass
        return jsonify({
            'ok': True,
            'status': 'running',
            'occ_available': bool(OCC_AVAILABLE),
            'time': time.time()
        })

@app.errorhandler(404)
def _health_404_override(e):
    try:
        p = request.path.rstrip('/')
    except Exception:
        p = request.path
    if p == '/api/health' and request.method in ('GET', 'HEAD'):
        try:
            app.logger.info('ERRORHANDLER 404 override /api/health -> 200')
        except Exception:
            pass
        return jsonify({
            'ok': True,
            'status': 'running',
            'occ_available': bool(OCC_AVAILABLE),
            'time': time.time()
        }), 200
    return e

@app.route('/')
def serve_html():
    # In packaged mode, do NOT serve the front-end at "/" to avoid browsers opening
    # Only the Electron app should display the UI. Return a minimal text in packaged mode.
    try:
        _is_frozen = getattr(sys, 'frozen', False)
    except Exception:
        _is_frozen = False
    if _is_frozen:
        from flask import Response
        return Response('CNC Costify AI backend running', mimetype='text/plain')
    return send_from_directory(BASE_DIR, 'CNC_Costify_AI_V6.html')

# CORS only for the trusted local desktop UI. Origin checks above also block
# simple POSTs: withholding CORS alone would not prevent their side effects.
@app.after_request
def add_cors_headers(response):
    try:
        origin = request.headers.get('Origin', '')
    except Exception:
        origin = ''
    if origin in _trusted_desktop_origins() and _is_trusted_desktop_request():
        response.headers['Access-Control-Allow-Origin'] = origin
        response.headers['Access-Control-Allow-Methods'] = 'GET,POST,OPTIONS'
        response.headers['Access-Control-Allow-Headers'] = 'Content-Type'
        response.vary.add('Origin')
    return response


# Lightweight health-check endpoint used by dev auto-start logic
# Support both with/without trailing slash, and explicit HEAD
@app.route('/api/health', methods=['GET', 'HEAD', 'OPTIONS'])
@app.route('/api/health/', methods=['GET', 'HEAD', 'OPTIONS'])
def api_health():
    try:
        try:
            app.logger.debug('ROUTE api_health invoked')
        except Exception:
            pass
        return jsonify({
            'ok': True,
            'status': 'running',
            'occ_available': bool(OCC_AVAILABLE),
            'time': time.time()
        })
    except Exception as e:
        app.logger.exception('api_health failed')
        return jsonify({'ok': False, 'error': str(e)}), 500

# --- AI Provider Config Endpoints (Flask) ---
@app.route('/api/config/ai', methods=['GET'])
def api_config_ai_get():
    try:
        cfg = _load_ai_config()
        out = {
            'ok': True,
            'provider': cfg.get('provider') or 'gemini',
            'gemini': {
                'model': (cfg.get('gemini') or {}).get('model') or 'gemini-1.5-flash',
                'key_masked': _mask_key((cfg.get('gemini') or {}).get('api_key') or '')
            }
        }
        return jsonify(out)
    except Exception as e:
        try:
            app.logger.exception('api_config_ai_get failed')
        except Exception:
            pass
        return jsonify({'ok': False, 'error': str(e)}), 500

@app.route('/api/config/ai', methods=['POST'])
def api_config_ai_post():
    try:
        data = request.get_json(silent=True) or {}
        cfg = _load_ai_config()
        provider = data.get('provider')
        if provider:
            cfg['provider'] = str(provider).lower()
        g_ = cfg.get('gemini') or {}
        if isinstance(data.get('geminiApiKey'), str):
            g_['api_key'] = data.get('geminiApiKey').strip()
        if isinstance(data.get('geminiModel'), str):
            g_['model'] = data.get('geminiModel').strip()
        cfg['gemini'] = g_
        _save_ai_config(cfg)
        _refresh_env_from_cfg(cfg)
        return jsonify({
            'ok': True,
            'provider': cfg.get('provider'),
            'gemini': {
                'model': g_.get('model'),
                'key_masked': _mask_key(g_.get('api_key') or '')
            }
        })
    except Exception as e:
        try:
            app.logger.exception('api_config_ai_post failed')
        except Exception:
            pass
        return jsonify({'ok': False, 'error': str(e)}), 500

def _http_get(url: str, headers: dict = None, timeout: int = 6, retries: int = 0, backoff: float = 0.75):
    headers = headers or {}
    req = urllib.request.Request(url, headers=headers, method='GET')
    last_err = None
    attempt = 0
    while attempt <= max(0, int(retries)):
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                code = resp.getcode()
                data = resp.read()
                return code, data.decode('utf-8', 'ignore')
        except urllib.error.HTTPError:
            # Propagate HTTP errors to caller to handle status-specific fallbacks
            raise
        except (urllib.error.URLError, socket.timeout) as e:
            last_err = e
            if attempt >= retries:
                raise
            try:
                time.sleep(backoff * (2 ** attempt))
            except Exception:
                pass
            attempt += 1
    # Should not reach here; raise last error if present
    if last_err:
        raise last_err
    raise RuntimeError('Unknown error during _http_get')

def _http_post(url: str, headers: dict = None, json_body: dict = None, timeout: int = 8, retries: int = 0, backoff: float = 0.75):
    headers = headers or {}
    data_bytes = None
    if json_body is not None:
        try:
            data_bytes = json.dumps(json_body).encode('utf-8')
        except Exception:
            data_bytes = None
        headers.setdefault('Content-Type', 'application/json')
    req = urllib.request.Request(url, headers=headers, method='POST')
    last_err = None
    attempt = 0
    while attempt <= max(0, int(retries)):
        try:
            with urllib.request.urlopen(req, data=data_bytes, timeout=timeout) as resp:
                code = resp.getcode()
                data = resp.read()
                return code, data.decode('utf-8', 'ignore')
        except urllib.error.HTTPError:
            # Propagate HTTP errors to caller to handle status-specific fallbacks
            raise
        except (urllib.error.URLError, socket.timeout) as e:
            last_err = e
            if attempt >= retries:
                raise
            try:
                time.sleep(backoff * (2 ** attempt))
            except Exception:
                pass
            attempt += 1
    if last_err:
        raise last_err
    raise RuntimeError('Unknown error during _http_post')

# --- STT (Speech-to-Text) — disabled (OpenAI Whisper removed) ---
def _http_post_multipart(url: str, headers: dict, fields: dict, files: dict, timeout: int = 20):
    """Minimal multipart/form-data POST using urllib without external deps.
    fields: { name: value }
    files: { name: (filename, content_type, bytes) }
    Returns (code:int, text:str)
    """
    boundary = f"----CNCBoundary{uuid.uuid4().hex}"
    buf = io.BytesIO()
    # Write text fields
    for k, v in (fields or {}).items():
        buf.write((f"--{boundary}\r\n").encode('utf-8'))
        buf.write((f"Content-Disposition: form-data; name=\"{k}\"\r\n\r\n").encode('utf-8'))
        buf.write((str(v)).encode('utf-8'))
        buf.write(b"\r\n")
    # Write file parts
    for k, triple in (files or {}).items():
        try:
            filename, content_type, data = triple
        except Exception:
            # accept (filename, data) with auto content type
            if isinstance(triple, (list, tuple)) and len(triple) >= 2:
                filename, data = triple[0], triple[1]
                content_type = 'application/octet-stream'
            else:
                continue
        buf.write((f"--{boundary}\r\n").encode('utf-8'))
        buf.write((f"Content-Disposition: form-data; name=\"{k}\"; filename=\"{filename}\"\r\n").encode('utf-8'))
        buf.write((f"Content-Type: {content_type}\r\n\r\n").encode('utf-8'))
        if isinstance(data, str):
            data = data.encode('utf-8')
        buf.write(data)
        buf.write(b"\r\n")
    buf.write((f"--{boundary}--\r\n").encode('utf-8'))
    body = buf.getvalue()
    req_headers = dict(headers or {})
    req_headers['Content-Type'] = f"multipart/form-data; boundary={boundary}"
    req = urllib.request.Request(url, data=body, headers=req_headers, method='POST')
    with urllib.request.urlopen(req, timeout=timeout) as res:
        code = getattr(res, 'status', 200)
        text = res.read().decode('utf-8', 'ignore')
        return code, text

def _map_lang_for_whisper(lang: str) -> str:
    try:
        s = (lang or '').strip()
        if not s:
            return 'th'  # default
        s = s.lower()
        # map common locales
        if s in ('th', 'th-th'):
            return 'th'
        if s in ('en', 'en-us', 'en-gb'):
            return 'en'
        if '-' in s:
            return s.split('-')[0]
        return s
    except Exception:
        return 'th'

@app.route('/api/stt/transcribe', methods=['POST', 'OPTIONS'])
def api_stt_transcribe():
    # OpenAI Whisper removed — return 501 Not Implemented
    from flask import Response
    if request.method == 'OPTIONS':
        resp = Response('', status=200)
        try:
            resp.headers['Access-Control-Allow-Origin'] = '*'
            resp.headers['Access-Control-Allow-Methods'] = 'POST, OPTIONS'
            resp.headers['Access-Control-Allow-Headers'] = 'Content-Type'
        except Exception:
            pass
        return resp
    return jsonify({'ok': False, 'error': 'Speech-to-text is not configured (OpenAI Whisper removed).'}), 501

@app.route('/api/models/gemini', methods=['GET'])
def api_models_gemini():
    try:
        cfg = _load_ai_config()
        api_key = (cfg.get('gemini') or {}).get('api_key') or os.environ.get('GOOGLE_API_KEY') or os.environ.get('GEMINI_API_KEY') or ''
        if not api_key:
            return jsonify({'ok': False, 'error': 'GOOGLE_API_KEY/GEMINI_API_KEY not configured'}), 400
        api_base = 'https://generativelanguage.googleapis.com'
        def _list(ver: str):
            url = f"{api_base}/{ver}/models?key={api_key}"
            return _http_get(url, headers={}, timeout=GEMINI_TIMEOUT_SECS, retries=2)
        try:
            code, text = _list('v1beta')
        except urllib.error.HTTPError as he:
            # Fallback to v1 on NOT_FOUND/404
            try:
                body = he.read().decode('utf-8', 'ignore')
                obj = json.loads(body)
                status = (obj.get('error') or {}).get('status') or ''
                code_ = (obj.get('error') or {}).get('code') or he.code
            except Exception:
                status = ''
                code_ = getattr(he, 'code', 0)
            if status == 'NOT_FOUND' or code_ == 404:
                code, text = _list('v1')
            else:
                return jsonify({'ok': False, 'error': body or str(he)}), 500
        except urllib.error.URLError as ue:
            _r = getattr(ue, 'reason', ue)
            _msg = str(_r)
            if 'timed out' in _msg.lower():
                return jsonify({'ok': False, 'error': f'Timeout contacting Gemini ({GEMINI_TIMEOUT_SECS}s). Please try again.'}), 504
            return jsonify({'ok': False, 'error': f'Network error: {_msg}'}), 500
        except Exception as e:
            return jsonify({'ok': False, 'error': str(e)}), 500
        try:
            obj = json.loads(text)
        except Exception:
            obj = {}
        models = obj.get('models') or []
        out = []
        for m in models:
            mid = str(m.get('name') or m.get('id') or '')
            if not mid:
                continue
            disp = m.get('displayName') or mid
            methods = m.get('supportedGenerationMethods') or []
            can_gen = 'generateContent' in methods or 'create' in methods
            out.append({'id': mid.split('/')[-1], 'displayName': disp, 'canGenerateContent': bool(can_gen)})
        return jsonify({'ok': True, 'models': out})
    except Exception as e:
        try:
            app.logger.exception('api_models_gemini failed')
        except Exception:
            pass
        return jsonify({'ok': False, 'error': str(e)}), 500


# --- Chat endpoint (fixes 405 by providing POST /api/chat) ---
def _build_system_prompt(domain: str) -> str:
    """Domain-aware system prompt. ALL responses must be SHORT & CONCISE
    (3-6 bullet items max, ≤120 words). Avoid long paragraphs and intros."""
    d = str(domain or '').lower().strip()
    base_rules = (
        ' ตอบให้สั้น กระชับ ไม่เกิน 6 ข้อ/100 คำ '
        'เป็น bullet สั้นๆ ไม่ต้องอารัมภบท ห้ามเขียนคำขอบคุณหรือแนะนำตัวเอง '
        'ตอบเป็นภาษาไทยเสมอ ใช้ตัวเลข/ค่าจริง เมื่อเป็นไปได้'
    )
    prompts = {
        'density':       'ตอบ Density ของวัสดุ หน่วย g/cm³ + ตัวอย่างใช้งาน 1-2 ข้อ',
        'spec':          'สเปควัสดุ: ส่วนผสม, มาตรฐานเทียบเท่า (ASTM/JIS/DIN), Hardness',
        'substitute':    'แนะนำวัสดุทดแทน 2-3 ตัว + เหตุผลสั้นๆ',
        'hardening':     'การชุบแข็ง: วิธี, อุณหภูมิ, HRC ที่ได้, ข้อควรระวัง',
        'surface':       'การทำผิว: ตัวเลือก, ความหนา, ราคาประมาณการ',
        'machining':     'พารามิเตอร์ตัดเฉือน: Speed, Feed, DOC สำหรับ Endmill/Drill',
        'heat':          'ความทนความร้อน: อุณหภูมิสูงสุด + วัสดุเทียบเคียง',
        'corrosion':     'การกัดกร่อน: เกรด/coating ที่ทน + สภาพแวดล้อม',
        'mechanical':    'คุณสมบัติทางกล: Tensile, Yield, Elongation, Hardness',
        'welding':       'การเชื่อม: วิธีที่เหมาะ, เกรดลวดเชื่อม, Pre/post heat',
        'coating':       'Coating: เลือก Anodize/Hard/Black Oxide ตามการใช้งาน',
        'tolerance':     'ความเที่ยง/Tolerance ตามเกรด ISO 2768 หรือ Class fit',
        'general':       'ปรึกษาทั่วไปเรื่องวิศวกรรม/CNC',
    }
    persona = prompts.get(d) if d in prompts else None
    if not persona:
        # legacy aliases
        if 'วัสดุ' in d or d in ('material', 'สเปควัตถุดิบ'):
            persona = prompts['spec']
        else:
            persona = prompts['general']
    return f'คุณคือผู้ช่วยด้านงาน CNC. {persona}.{base_rules}'

def _coerce_messages_for_openai(raw_messages):
    out = []
    for m in (raw_messages or []):
        try:
            role = str(m.get('role') or '').strip() or 'user'
            content = m.get('content')
            if isinstance(content, (list, dict)):
                content = json.dumps(content, ensure_ascii=False)
            content = str(content or '')
            out.append({'role': role, 'content': content})
        except Exception:
            continue
    return out

def _coerce_messages_for_gemini(raw_messages, system_text: str):
    # Gemini REST: contents: [{role: 'user'|'model', parts: [{text}]}]
    contents = []
    # Send system text as first user part to steer generation (portable across versions)
    if system_text:
        contents.append({'role': 'user', 'parts': [{'text': system_text}]})
    for m in (raw_messages or []):
        try:
            role = str(m.get('role') or '').strip().lower() or 'user'
            content = m.get('content')
            if isinstance(content, (list, dict)):
                content = json.dumps(content, ensure_ascii=False)
            content = str(content or '')
            r = 'user'
            if role == 'assistant':
                r = 'model'
            contents.append({'role': r, 'parts': [{'text': content}]})
        except Exception:
            continue
    return contents

# --- Lightweight material density DB and detector (parity with Express) ---
# Approximate density values in kg/m^3 and common synonyms
MATERIAL_DENSITY_DB = [
    { 'name': 'Steel (Carbon)', 'density_kg_m3': 7850, 'synonyms': ['steel', 'เหล็ก', 's45c', 's50c', 's55c', 'aisi 1045', 'aisi 1018'] },
    { 'name': 'เหล็ก SS400', 'density_kg_m3': 7850, 'synonyms': ['ss400', 'jis ss400', 'เหล็ก ss400'] },
    { 'name': 'Tool Steel SKD11', 'density_kg_m3': 7700, 'synonyms': ['skd11', 'tool steel', 'เอสเคดี11'] },
    { 'name': 'Stainless Steel 304', 'density_kg_m3': 8000, 'synonyms': ['stainless 304', 'stainless', 'สแตนเลส 304', 'sus304', 'ss304'] },
    { 'name': 'Stainless Steel 316', 'density_kg_m3': 8000, 'synonyms': ['stainless 316', 'สแตนเลส 316', 'sus316', 'ss316'] },
    { 'name': 'Aluminum 6061', 'density_kg_m3': 2700, 'synonyms': ['aluminum 6061', 'alu 6061', 'al6061', '6061', 'อลูมิเนียม 6061', 'อลูมิเนียม'] },
    { 'name': 'Aluminum 7075', 'density_kg_m3': 2810, 'synonyms': ['aluminum 7075', 'alu 7075', 'al7075', '7075', 'อลูมิเนียม 7075'] },
    { 'name': 'Brass', 'density_kg_m3': 8500, 'synonyms': ['brass', 'ทองเหลือง'] },
    { 'name': 'Copper', 'density_kg_m3': 8960, 'synonyms': ['copper', 'ทองแดง'] },
    { 'name': 'Titanium Ti-6Al-4V', 'density_kg_m3': 4430, 'synonyms': ['titanium', 'ti6al4v', 'ti-6al-4v', 'ไทเทเนียม'] },
    { 'name': 'PVC', 'density_kg_m3': 1400, 'synonyms': ['pvc', 'พีวีซี'] },
    { 'name': 'ABS', 'density_kg_m3': 1050, 'synonyms': ['abs', 'เอ บี เอส'] },
    { 'name': 'Nylon (PA6)', 'density_kg_m3': 1150, 'synonyms': ['nylon', 'pa6', 'ไนลอน'] },
    { 'name': 'POM (Delrin/Acetal)', 'density_kg_m3': 1410, 'synonyms': ['pom', 'delrin', 'acetal', 'พีโอเอ็ม', 'เดลริน'] },
    { 'name': 'PEEK', 'density_kg_m3': 1320, 'synonyms': ['peek', 'พีอีอีเค'] },
]

def detect_material_density(text):
    try:
        inp = str(text or '').lower()
    except Exception:
        inp = ''
    matches = []
    for entry in MATERIAL_DENSITY_DB:
        try:
            syns = entry.get('synonyms') or []
            for syn in syns:
                s = str(syn or '').lower()
                if not s:
                    continue
                if s in inp:
                    matches.append({
                        'material': entry.get('name'),
                        'density_kg_m3': entry.get('density_kg_m3'),
                        'synonym': syn,
                    })
                    break
        except Exception:
            continue
    return matches

@app.route('/api/material/density', methods=['POST', 'OPTIONS'])
def api_material_density():
    # Allow automatic OPTIONS by Flask; we still include for clarity with CORS headers
    if request.method == 'OPTIONS':
        return jsonify({'ok': True})
    try:
        data = request.get_json(silent=True) or {}
        text = data.get('text')
        if not isinstance(text, str) or not text.strip():
            return jsonify({'ok': False, 'error': 'Missing text'}), 400
        matches = detect_material_density(text)
        return jsonify({'ok': True, 'matches': matches})
    except Exception as e:
        try:
            app.logger.exception('api_material_density failed')
        except Exception:
            pass
        return jsonify({'ok': False, 'error': str(e)}), 500

def _call_openrouter_chat(messages: list, system_text: str, api_key: str, model: str, provider='openrouter') -> str:
    """Call the selected compatible API only; never switch providers on error."""
    if provider not in ('openrouter', 'openai'):
        raise ValueError('Unsupported AI provider')
    url = ('https://api.openai.com/v1/chat/completions' if provider == 'openai'
           else 'https://openrouter.ai/api/v1/chat/completions')
    headers = {
        'Authorization': f'Bearer {api_key}',
        'Content-Type': 'application/json',
        'HTTP-Referer': 'https://cnccostify.cloud',
        'X-Title': 'CNC Costify AI',
    }
    or_messages = [{'role': 'system', 'content': system_text}] if system_text else []
    for m in messages:
        role = m.get('role') or 'user'
        if role == 'assistant':
            or_messages.append({'role': 'assistant', 'content': m.get('content') or ''})
        else:
            or_messages.append({'role': 'user', 'content': m.get('content') or ''})
    payload = {
        'model': model,
        'messages': or_messages,
        'temperature': 0.4,
        'top_p': 0.85,
        'max_tokens': 600,
    }
    code, text = _http_post(url, headers=headers, json_body=payload, timeout=GEMINI_TIMEOUT_SECS, retries=1)
    obj = json.loads(text)
    if isinstance(obj, dict) and obj.get('error'):
        raise RuntimeError('Provider returned an error')
    choices = obj.get('choices') or []
    if not choices:
        raise RuntimeError('Provider returned no choices')
    if choices[0].get('finish_reason') == 'length':
        raise RuntimeError('Provider response was truncated')
    content = (choices[0].get('message') or {}).get('content') or ''
    if not isinstance(content, str) or not content.strip():
        raise RuntimeError('Provider returned empty content')
    return content


@app.route('/api/chat', methods=['POST'])
def api_chat_post():
    try:
        data = request.get_json(silent=True) or {}
        provider = None
        messages = data.get('messages') or []
        domain = data.get('domain') or 'general'

        cfg = _load_ai_config()
        # Saved settings take precedence over a stale chat request. Snapshot all
        # values before network work; desktop normally uses the Node endpoint.
        provider = str(cfg.get('provider') or data.get('provider') or 'gemini').strip().lower()
        provider = {'gpt': 'openai', 'or': 'openrouter', 'google': 'gemini'}.get(provider, provider)
        if provider not in ('gemini', 'openrouter', 'openai'):
            return jsonify({'ok': False, 'error': 'Unsupported AI provider — ตรวจสอบ Settings'}), 400

        system_text = _build_system_prompt(domain)
        gemini_keys = _get_gemini_keys(cfg)
        or_cfg = cfg.get(provider) or {}
        or_key = (or_cfg.get('api_key') or '').strip()
        or_model = or_cfg.get('model') or ('gpt-4o-mini' if provider == 'openai' else 'qwen/qwen2.5-vl-72b-instruct')
        gemini_model = (cfg.get('gemini') or {}).get('model') or 'gemini-1.5-flash'

        # One selected provider/model; do not spend on another after a failure.
        if provider in ('openrouter', 'openai'):
            if not or_key:
                return jsonify({'ok': False, 'error': f'{provider}: ยังไม่ได้ตั้งค่า API key — ตรวจสอบ Settings'}), 400
            try:
                text = _call_openrouter_chat(messages, system_text, or_key, or_model, provider=provider)
                return jsonify({'ok': True, 'text': text, '_provider': provider, '_model': or_model})
            except Exception:
                return jsonify({'ok': False, 'error': f'{provider}: Provider request failed — ตรวจสอบ Key/Model/โควตา ไม่มีการเปลี่ยน Provider อัตโนมัติ'}), 502

        # Gemini key rotation remains within the saved provider/model.
        if provider == 'gemini':
            if not gemini_keys:
                return jsonify({'ok': False,
                                'error': 'ยังไม่ได้ตั้งค่า API key — กรุณาไปที่ Settings → ตั้งค่า API'}), 400

            api_base = 'https://generativelanguage.googleapis.com'
            contents = _coerce_messages_for_gemini(messages, system_text)
            last_gemini_err = None

            # Generation config tuned for SHORT + FAST chat responses.
            # gemini-2.5-* has built-in "thinking" that eats tokens before output;
            # set thinkingBudget=0 to skip it. maxOutputTokens covers final answer.
            gen_config = {
                'temperature': 0.4,
                'topP': 0.85,
                'maxOutputTokens': 1024,
                'thinkingConfig': {'thinkingBudget': 0},
            }
            for key_idx, api_key in enumerate(gemini_keys):
                def _gen(ver: str, key=api_key):
                    url = f"{api_base}/{ver}/models/{gemini_model}:generateContent?key={key}"
                    return _http_post(url, headers={},
                                      json_body={'contents': contents, 'generationConfig': gen_config},
                                      timeout=GEMINI_TIMEOUT_SECS, retries=1)
                try:
                    code, text = _gen('v1beta')
                except urllib.error.HTTPError as he:
                    body = ''
                    try:
                        body = he.read().decode('utf-8', 'ignore')
                        obj = json.loads(body)
                        status = (obj.get('error') or {}).get('status') or ''
                        code_ = (obj.get('error') or {}).get('code') or he.code
                    except Exception:
                        status, code_ = '', getattr(he, 'code', 0)
                    if status == 'NOT_FOUND' or code_ == 404:
                        try:
                            code, text = _gen('v1')
                        except Exception:
                            last_gemini_err = 'Gemini model request failed'
                            continue
                    elif code_ in (429, 403, 400):  # quota/auth/bad-request → try next key
                        last_gemini_err = f'Gemini HTTP {code_}'
                        continue
                    else:
                        last_gemini_err = 'Gemini HTTP request failed'
                        break
                except urllib.error.URLError as ue:
                    msg = str(getattr(ue, 'reason', ue))
                    last_gemini_err = 'Gemini network request failed'
                    if 'timed out' in msg.lower():
                        continue  # try next key
                    break
                except Exception:
                    last_gemini_err = 'Gemini request failed'
                    break
                # success — parse response
                try:
                    obj = json.loads(text)
                except Exception:
                    obj = {}
                content = ''
                cands = obj.get('candidates') or []
                if cands:
                    parts = ((cands[0] or {}).get('content') or {}).get('parts') or []
                    if parts and isinstance(parts[0], dict):
                        content = parts[0].get('text') or ''
                if content:
                    return jsonify({'ok': True, 'text': content, '_provider': 'gemini',
                                    '_model': gemini_model, '_key_index': key_idx + 1})
                last_gemini_err = 'Gemini returned empty response'

            return jsonify({'ok': False,
                            'error': 'Gemini request failed — ตรวจสอบ Key/Model/โควตา ไม่มีการเปลี่ยน Provider อัตโนมัติ'}), 502

        else:
            return jsonify({'ok': False, 'error': f'Unknown provider: {provider}'}), 400
    except Exception:
        # Raw HTTP exceptions can include API keys, request URLs and user text.
        return jsonify({'ok': False, 'error': 'AI request failed — ตรวจสอบ Settings แล้วลองใหม่'}), 500


# Compatibility exports: pure geometry now also runs in isolated STEP workers.
from step_geometry import *  # noqa: F403


@app.route('/api/step/volume', methods=['POST'])
def api_step_volume():
    if not OCC_AVAILABLE:
        return jsonify({
            'error': 'pythonocc-core not installed',
            'hint': 'Install Python and run: python -m pip install pythonocc-core'
        }), 501
    if 'file' not in request.files:
        return jsonify({'error': 'No file provided'}), 400
    file = request.files['file']
    if file.filename == '':
        return jsonify({'error': 'Empty filename'}), 400
    start = time.time()
    tmp_path = None
    try:
        with tempfile.NamedTemporaryFile(delete=False, suffix='.step') as tmp:
            file.save(tmp.name)
            tmp_path = tmp.name
        volume = _run_with_timeout(compute_step_volume, tmp_path)
        runtime_ms = int((time.time() - start) * 1000)
        return jsonify({
            'file': file.filename,
            'volume_mm3': volume,
            'runtime_ms': runtime_ms,
            'units': 'mm^3'
        })
    except StepGeometryError as exc:
        app.logger.info('api_step_volume rejected: %s (%s)', exc.code, file.filename)
        return jsonify(exc.as_dict()), exc.status_code
    except StepBackendBusyError as exc:
        return jsonify({'error': str(exc), 'busy': True}), 409
    except TimeoutError as te:
        app.logger.warning('api_step_volume timeout: %s', te)
        return jsonify({'error': str(te), 'timeout': True}), 504
    except Exception as e:
        app.logger.exception('api_step_volume failed')
        return jsonify({'error': str(e)}), 500
    finally:
        if tmp_path and os.path.exists(tmp_path):
            try: os.unlink(tmp_path)
            except Exception: pass


@app.route('/api/step/area', methods=['POST'])
def api_step_area():
    if not OCC_AVAILABLE:
        return jsonify({'error': 'pythonocc-core not installed'}), 501
    if 'file' not in request.files:
        return jsonify({'error': 'No file provided'}), 400
    file = request.files['file']
    if file.filename == '':
        return jsonify({'error': 'Empty filename'}), 400
    start = time.time()
    tmp_path = None
    try:
        with tempfile.NamedTemporaryFile(delete=False, suffix='.step') as tmp:
            file.save(tmp.name)
            tmp_path = tmp.name
        area = _run_with_timeout(compute_step_area, tmp_path)
        runtime_ms = int((time.time() - start) * 1000)
        return jsonify({
            'file': file.filename,
            'surface_area_mm2': area,
            'runtime_ms': runtime_ms,
            'units': 'mm^2'
        })
    except StepBackendBusyError as exc:
        return jsonify({'error': str(exc), 'busy': True}), 409
    except TimeoutError as te:
        app.logger.warning('api_step_area timeout: %s', te)
        return jsonify({'error': str(te), 'timeout': True}), 504
    except Exception as e:
        app.logger.exception('api_step_area failed')
        return jsonify({'error': str(e)}), 500
    finally:
        if tmp_path and os.path.exists(tmp_path):
            try: os.unlink(tmp_path)
            except Exception: pass


@app.route('/api/step/mprops', methods=['POST'])
def api_step_mprops():
    if not OCC_AVAILABLE:
        return jsonify({'error': 'pythonocc-core not installed'}), 501
    if 'file' not in request.files:
        return jsonify({'error': 'No file provided'}), 400
    file = request.files['file']
    if file.filename == '':
        return jsonify({'error': 'Empty filename'}), 400
    start = time.time()
    tmp_path = None
    try:
        with tempfile.NamedTemporaryFile(delete=False, suffix='.step') as tmp:
            file.save(tmp.name)
            tmp_path = tmp.name
        props = _run_with_timeout(compute_step_mass_properties, tmp_path)
        runtime_ms = int((time.time() - start) * 1000)
        props['file'] = file.filename
        props['runtime_ms'] = runtime_ms
        return jsonify(props)
    except StepBackendBusyError as exc:
        return jsonify({'error': str(exc), 'busy': True}), 409
    except TimeoutError as te:
        app.logger.warning('api_step_mprops timeout: %s', te)
        return jsonify({'error': str(te), 'timeout': True}), 504
    except Exception as e:
        app.logger.exception('api_step_mprops failed')
        return jsonify({'error': str(e)}), 500
    finally:
        if tmp_path and os.path.exists(tmp_path):
            try: os.unlink(tmp_path)
            except Exception: pass

@app.route('/api/step/stock', methods=['POST'])
def api_step_stock():
    if not OCC_AVAILABLE:
        return jsonify({'error': 'pythonocc-core not installed'}), 501
    if 'file' not in request.files:
        return jsonify({'error': 'No file provided'}), 400
    file = request.files['file']
    if file.filename == '':
        return jsonify({'error': 'Empty filename'}), 400
    start = time.time()
    tmp_path = None
    try:
        with tempfile.NamedTemporaryFile(delete=False, suffix='.step') as tmp:
            file.save(tmp.name)
            tmp_path = tmp.name
        stock = _run_with_timeout(analyze_single_step_file, tmp_path)
        runtime_ms = int((time.time() - start) * 1000)
        stock['file'] = file.filename
        stock['runtime_ms'] = runtime_ms
        # Log returned stock dimensions for debugging
        try:
            s = stock.get('stock', {})
            t = stock.get('type', '?')
            if t == 'box':
                logging.info(f"Stock result [{file.filename}]: {t} w={s.get('width_mm')} d={s.get('depth_mm')} h={s.get('height_mm')} vol={stock.get('volume_mm3')}")
            elif t == 'cylinder':
                logging.info(f"Stock result [{file.filename}]: {t} dia={s.get('diameter_mm')} len={s.get('length_mm')} vol={stock.get('volume_mm3')}")
        except Exception:
            pass
        return jsonify(stock)
    except StepGeometryError as exc:
        app.logger.info('api_step_stock rejected: %s (%s)', exc.code, file.filename)
        return jsonify(exc.as_dict()), exc.status_code
    except StepBackendBusyError as exc:
        return jsonify({'error': str(exc), 'busy': True}), 409
    except TimeoutError as te:
        app.logger.warning('api_step_stock timeout: %s', te)
        return jsonify({'error': str(te), 'timeout': True}), 504
    except Exception as e:
        app.logger.exception('api_step_stock failed')
        return jsonify({'error': str(e)}), 500
    finally:
        if tmp_path and os.path.exists(tmp_path):
            try: os.unlink(tmp_path)
            except Exception: pass


@app.route('/api/step/preview', methods=['POST'])
def api_step_preview():
    """Return a display-only STL mesh for the interactive desktop viewer."""
    if not OCC_AVAILABLE:
        return jsonify({'error': 'pythonocc-core not installed'}), 501
    if 'file' not in request.files:
        return jsonify({'error': 'No file provided'}), 400
    file = request.files['file']
    if file.filename == '':
        return jsonify({'error': 'Empty filename'}), 400

    tmp_path = None
    try:
        with tempfile.NamedTemporaryFile(delete=False, suffix='.step') as tmp:
            file.save(tmp.name)
            tmp_path = tmp.name
        preview_bytes = _run_with_timeout(build_single_step_preview, tmp_path)
        return Response(
            preview_bytes,
            mimetype='model/stl',
            headers={
                'Content-Disposition': 'inline; filename="cnc-costify-preview.stl"',
                'X-CNC-Geometry-Source': 'STEP_EXACT',
                'X-CNC-Preview-Role': 'DISPLAY_ONLY',
            },
        )
    except StepGeometryError as exc:
        app.logger.info('api_step_preview rejected: %s (%s)', exc.code, file.filename)
        return jsonify(exc.as_dict()), exc.status_code
    except StepBackendBusyError as exc:
        return jsonify({'error': str(exc), 'busy': True}), 409
    except TimeoutError as exc:
        app.logger.warning('api_step_preview timeout: %s', exc)
        return jsonify({'error': str(exc), 'timeout': True}), 504
    except Exception as exc:
        app.logger.exception('api_step_preview failed')
        return jsonify({'error': str(exc)}), 500
    finally:
        if tmp_path and os.path.exists(tmp_path):
            try:
                os.unlink(tmp_path)
            except Exception:
                pass


@app.route('/api/assembly/part-preview', methods=['POST'])
def api_assembly_part_preview():
    """Return only the selected XCAF product as a bounded display-only STL."""
    from werkzeug.exceptions import RequestEntityTooLarge
    if not OCC_AVAILABLE:
        return jsonify({'error': 'pythonocc-core/XCAF not installed'}), 501
    max_file_bytes = 128 * 1024 * 1024
    request.max_content_length = max_file_bytes + 1024 * 1024
    if request.content_length and request.content_length > request.max_content_length:
        return jsonify({'error': 'STEP preview upload exceeds 128 MiB', 'code': 'PREVIEW_UPLOAD_TOO_LARGE'}), 413
    try:
        file = request.files.get('file')
        if file is None or not file.filename:
            return jsonify({'error': 'No STEP file provided'}), 400
        if not str(file.filename).lower().endswith(('.step', '.stp')):
            return jsonify({'error': 'Expected a .step or .stp file'}), 400
        if not request.form.get('product_id'):
            return jsonify({'error': 'STEP product_id is required', 'code': 'PREVIEW_INVALID_SELECTION'}), 400
        selector = _validate_xcaf_preview_selector(
            request.form.get('product_id'), request.form.get('label_entry', ''),
            request.form.get('source_fingerprint', ''),
        )
    except RequestEntityTooLarge:
        return jsonify({'error': 'STEP preview upload exceeds 128 MiB', 'code': 'PREVIEW_UPLOAD_TOO_LARGE'}), 413
    except StepGeometryError as exc:
        return jsonify(exc.as_dict()), 400

    tmp_path = None
    try:
        with tempfile.NamedTemporaryFile(delete=False, suffix='.step') as tmp:
            tmp_path = tmp.name
            size = 0
            while True:
                chunk = file.stream.read(1024 * 1024)
                if not chunk:
                    break
                size += len(chunk)
                if size > max_file_bytes:
                    return jsonify({'error': 'STEP preview upload exceeds 128 MiB', 'code': 'PREVIEW_UPLOAD_TOO_LARGE'}), 413
                tmp.write(chunk)
        if size == 0:
            return jsonify({'error': 'STEP file is empty'}), 400
        preview_bytes = _run_assembly_xcaf(build_xcaf_part_preview, tmp_path, *selector)
        return Response(preview_bytes, mimetype='model/stl', headers={
            'Content-Disposition': 'inline; filename="cnc-costify-part-preview.stl"',
            'X-CNC-Geometry-Source': 'STEP_EXACT',
            'X-CNC-Preview-Role': 'DISPLAY_ONLY',
            'X-CNC-Product-ID': selector[0],
            'Cache-Control': 'no-store',
        })
    except StepGeometryError as exc:
        app.logger.info('api_assembly_part_preview rejected: %s', exc.code)
        return jsonify(exc.as_dict()), exc.status_code
    except StepJobCancelledError:
        return jsonify({'error': 'STEP preview superseded by analysis', 'code': 'PREVIEW_CANCELLED', 'cancelled': True}), 409
    except StepJobTerminationError:
        return jsonify({'error': 'Cannot stop STEP preview; restart the application', 'code': 'PREVIEW_RESTART_REQUIRED'}), 503
    except StepBackendBusyError as exc:
        return jsonify({'error': str(exc), 'busy': True}), 409
    except TimeoutError as exc:
        return jsonify({'error': str(exc), 'timeout': True}), 504
    except Exception:
        app.logger.exception('api_assembly_part_preview failed')
        return jsonify({'error': 'Unable to create STEP part preview', 'code': 'PREVIEW_FAILED'}), 500
    finally:
        if tmp_path and os.path.exists(tmp_path):
            try:
                os.unlink(tmp_path)
            except OSError:
                pass


@app.route('/api/assembly/geometry', methods=['POST'])
def api_assembly_geometry():
    """Extract per-part XCAF geometry and exact Removal % from one STEP assembly."""
    if not OCC_AVAILABLE:
        return jsonify({'error': 'pythonocc-core/XCAF not installed'}), 501
    if 'file' not in request.files:
        return jsonify({'error': 'No STEP assembly provided'}), 400
    file = request.files['file']
    if file.filename == '':
        return jsonify({'error': 'Empty filename'}), 400

    requested_parts = []
    raw_parts = request.form.get('part_numbers', '')
    if raw_parts:
        try:
            parsed_parts = json.loads(raw_parts)
            if not isinstance(parsed_parts, list):
                raise ValueError('part_numbers must be an array')
            requested_parts = [str(value) for value in parsed_parts]
        except Exception as exc:
            return jsonify({'error': f'Invalid part_numbers: {exc}'}), 400

    requested_part_ids = []
    raw_part_ids = request.form.get('part_ids', '')
    if raw_part_ids:
        try:
            parsed_part_ids = json.loads(raw_part_ids)
            if not isinstance(parsed_part_ids, list):
                raise ValueError('part_ids must be an array')
            requested_part_ids = [str(value) for value in parsed_part_ids]
        except Exception as exc:
            return jsonify({'error': f'Invalid part_ids: {exc}'}), 400

    start = time.time()
    tmp_path = None
    try:
        suffix = '.step' if str(file.filename).lower().endswith('.step') else '.stp'
        with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
            file.save(tmp.name)
            tmp_path = tmp.name
        result = _run_assembly_xcaf(
            extract_xcaf_assembly_geometry,
            tmp_path,
            requested_parts,
            requested_part_ids,
        )
        result.update({
            'file': file.filename,
            'runtime_ms': int((time.time() - start) * 1000),
            'units': {'length': 'mm', 'volume': 'mm^3', 'area': 'mm^2', 'removal': 'percent'},
            'extractor': 'OpenCASCADE XCAF',
        })
        logging.info(
            'XCAF assembly [%s]: %s/%s parts, %s errors, %sms',
            file.filename,
            len(result.get('parts', [])),
            result.get('unique_part_count', 0),
            len(result.get('errors', [])),
            result['runtime_ms'],
        )
        return jsonify(result)
    except StepBackendBusyError as exc:
        app.logger.warning('api_assembly_geometry busy: %s', exc)
        return jsonify({'error': str(exc), 'busy': True}), 409
    except TimeoutError as exc:
        app.logger.warning('api_assembly_geometry timeout: %s', exc)
        return jsonify({'error': str(exc), 'timeout': True}), 504
    except Exception as exc:
        app.logger.exception('api_assembly_geometry failed')
        return jsonify({'error': str(exc)}), 500
    finally:
        if tmp_path and os.path.exists(tmp_path):
            try: os.unlink(tmp_path)
            except Exception: pass


@app.route('/api/assembly/inventory', methods=['POST'])
def api_assembly_inventory():
    """Read XCAF assembly/subassembly/part names without heavy geometry work."""
    if not OCC_AVAILABLE:
        return jsonify({'error': 'pythonocc-core/XCAF not installed'}), 501
    if 'file' not in request.files:
        return jsonify({'error': 'No STEP assembly provided'}), 400
    file = request.files['file']
    if file.filename == '':
        return jsonify({'error': 'Empty filename'}), 400

    start = time.time()
    tmp_path = None
    try:
        with tempfile.NamedTemporaryFile(delete=False, suffix='.step') as tmp:
            file.save(tmp.name)
            tmp_path = tmp.name
        result = _run_assembly_xcaf(extract_xcaf_assembly_inventory, tmp_path)
        result.update({
            'file': file.filename,
            'runtime_ms': int((time.time() - start) * 1000),
            'extractor': 'OpenCASCADE XCAF hierarchy',
        })
        return jsonify(result)
    except StepBackendBusyError as exc:
        app.logger.warning('api_assembly_inventory busy: %s', exc)
        return jsonify({'error': str(exc), 'busy': True}), 409
    except TimeoutError as exc:
        app.logger.warning('api_assembly_inventory timeout: %s', exc)
        return jsonify({'error': str(exc), 'timeout': True}), 504
    except Exception as exc:
        app.logger.exception('api_assembly_inventory failed')
        return jsonify({'error': str(exc)}), 500
    finally:
        if tmp_path and os.path.exists(tmp_path):
            try: os.unlink(tmp_path)
            except Exception: pass


def _excel_column_letters_to_number(letters):
    value = 0
    for character in str(letters or '').upper():
        value = value * 26 + ord(character) - 64
    return value


def _excel_column_number_to_letters(column_number):
    value = int(column_number)
    result = ''
    while value > 0:
        value -= 1
        result = chr(65 + (value % 26)) + result
        value //= 26
    return result


def _normalize_excel_formula_sheet_name(sheet_prefix):
    if not sheet_prefix:
        return ''
    value = str(sheet_prefix)[:-1]
    if value.startswith("'") and value.endswith("'"):
        value = value[1:-1].replace("''", "'")
    return value.lower()


def _shift_excel_formula_chunk(chunk, formula_sheet_name, target_sheet_name, inserted_column):
    import re
    sheet_pattern = r"(?:'(?:[^']|'')+'|[A-Za-z_\\][A-Za-z0-9_.]*)!"
    cell_range_pattern = re.compile(
        rf"(?<![A-Za-z0-9_.\]!])({sheet_pattern})?(\$?)([A-Za-z]{{1,3}})(\$?)([1-9][0-9]*):"
        rf"({sheet_pattern})?(\$?)([A-Za-z]{{1,3}})(\$?)([1-9][0-9]*)(?![A-Za-z0-9_(])"
    )
    whole_column_pattern = re.compile(
        rf"(?<![A-Za-z0-9_.\]!])({sheet_pattern})?(\$?)([A-Za-z]{{1,3}}):(\$?)([A-Za-z]{{1,3}})(?![A-Za-z0-9_(])"
    )
    reference_pattern = re.compile(
        r"(?<![A-Za-z0-9_.\]!])((?:'(?:[^']|'')+'|[A-Za-z_\\][A-Za-z0-9_.]*)!)?"
        r"(\$?)([A-Za-z]{1,3})(\$?)([1-9][0-9]*)(?![A-Za-z0-9_(])"
    )
    target_key = str(target_sheet_name or '').lower()
    formula_sheet_key = str(formula_sheet_name or '').lower()

    def shift_column(sheet_prefix, absolute_column, letters):
        referenced_sheet_key = _normalize_excel_formula_sheet_name(sheet_prefix)
        belongs_to_target = (
            referenced_sheet_key == target_key if sheet_prefix
            else formula_sheet_key == target_key
        )
        column_number = _excel_column_letters_to_number(letters)
        if not belongs_to_target or column_number < inserted_column or column_number > 16384:
            return f'{absolute_column or ""}{letters}'
        shifted_letters = _excel_column_number_to_letters(column_number + 1)
        return f'{absolute_column or ""}{shifted_letters}'

    protected_references = []
    protected_prefix = '\ue000'
    while protected_prefix in chunk:
        protected_prefix += '\ue000'

    def protect_reference(value):
        token = f'{protected_prefix}{len(protected_references)}\ue001'
        protected_references.append(value)
        return token

    def replace_cell_range(match):
        (
            first_sheet_prefix,
            first_absolute_column,
            first_letters,
            first_absolute_row,
            first_row_number,
            second_sheet_prefix,
            second_absolute_column,
            second_letters,
            second_absolute_row,
            second_row_number,
        ) = match.groups()
        first = shift_column(first_sheet_prefix, first_absolute_column, first_letters)
        second_context = second_sheet_prefix or first_sheet_prefix
        second = shift_column(second_context, second_absolute_column, second_letters)
        return protect_reference(
            f'{first_sheet_prefix or ""}{first}{first_absolute_row or ""}{first_row_number}:'
            f'{second_sheet_prefix or ""}{second}{second_absolute_row or ""}{second_row_number}'
        )

    def replace_whole_column(match):
        sheet_prefix, first_absolute, first_letters, last_absolute, last_letters = match.groups()
        first = shift_column(sheet_prefix, first_absolute, first_letters)
        last = shift_column(sheet_prefix, last_absolute, last_letters)
        return protect_reference(f'{sheet_prefix or ""}{first}:{last}')

    def replace_reference(match):
        sheet_prefix, absolute_column, letters, absolute_row, row_number = match.groups()
        shifted_column = shift_column(sheet_prefix, absolute_column, letters)
        if shifted_column == f'{absolute_column or ""}{letters}':
            return match.group(0)
        return f'{sheet_prefix or ""}{shifted_column}{absolute_row or ""}{row_number}'

    shifted = reference_pattern.sub(
        replace_reference,
        whole_column_pattern.sub(
            replace_whole_column,
            cell_range_pattern.sub(replace_cell_range, chunk)
        )
    )
    return re.sub(
        re.escape(protected_prefix) + r'(\d+)' + re.escape('\ue001'),
        lambda match: protected_references[int(match.group(1))],
        shifted,
    )


def _shift_excel_formula_for_insert(formula, formula_sheet_name, target_sheet_name, inserted_column):
    import re
    source = str(formula or '')
    output = []
    chunk_start = 0
    in_string = False
    bracket_depth = 0
    index = 0
    while index < len(source):
        character = source[index]
        if in_string and character == '"' and index + 1 < len(source) and source[index + 1] == '"':
            index += 2
            continue
        if character == '"' and bracket_depth == 0:
            chunk = source[chunk_start:index]
            output.append(
                chunk if in_string else _shift_excel_formula_chunk(
                    chunk, formula_sheet_name, target_sheet_name, inserted_column
                )
            )
            output.append('"')
            in_string = not in_string
            chunk_start = index + 1
            index += 1
            continue
        if in_string:
            index += 1
            continue
        if character == '[':
            if bracket_depth == 0:
                output.append(_shift_excel_formula_chunk(
                    source[chunk_start:index], formula_sheet_name, target_sheet_name, inserted_column
                ))
                chunk_start = index
            bracket_depth += 1
            index += 1
            continue
        if character == ']' and bracket_depth > 0:
            bracket_depth -= 1
            if bracket_depth == 0:
                external_tail_match = re.match(
                    r"^[^!+\-*/^&=<>(),;:{}\[\]]+!"
                    r"(?:\$?[A-Za-z]{1,3}(?:\$?[1-9][0-9]*)?)"
                    r"(?::(?:\$?[A-Za-z]{1,3}(?:\$?[1-9][0-9]*)?))?",
                    source[index + 1:],
                )
                if external_tail_match:
                    protected_end = index + 1 + len(external_tail_match.group(0))
                    output.append(source[chunk_start:protected_end])
                    chunk_start = protected_end
                    index = protected_end
                    continue
                output.append(source[chunk_start:index])
                chunk_start = index
        index += 1
    final_chunk = source[chunk_start:]
    output.append(
        final_chunk if in_string or bracket_depth > 0 else _shift_excel_formula_chunk(
            final_chunk, formula_sheet_name, target_sheet_name, inserted_column
        )
    )
    return ''.join(output)


def _prepare_openpyxl_formulas_for_insert(workbook, target_sheet, inserted_column):
    formulas = []
    for formula_sheet in workbook.worksheets:
        for row_cells in formula_sheet.iter_rows():
            for cell in row_cells:
                if not isinstance(cell.value, str) or not cell.value.startswith('='):
                    continue
                formulas.append((
                    formula_sheet,
                    cell.coordinate,
                    _shift_excel_formula_for_insert(
                        cell.value,
                        formula_sheet.title,
                        target_sheet.title,
                        inserted_column
                    )
                ))
    for formula_sheet, coordinate, formula in formulas:
        formula_sheet[coordinate] = formula
    try:
        workbook.calculation.fullCalcOnLoad = True
        workbook.calculation.forceFullCalc = True
    except Exception:
        pass


def _is_valid_xlsx_file(file_path):
    import os
    import zipfile
    try:
        if not os.path.isfile(file_path) or os.path.getsize(file_path) <= 0 or not zipfile.is_zipfile(file_path):
            return False
        with zipfile.ZipFile(file_path, 'r') as archive:
            names = set(archive.namelist())
            if '[Content_Types].xml' not in names or 'xl/workbook.xml' not in names:
                return False
            if archive.testzip() is not None:
                return False
        # ZIP signatures alone are insufficient: truncated or malformed XML can
        # still contain the expected entry names. Parse the workbook before it
        # is accepted as a backup or recovery source.
        from openpyxl import load_workbook
        # Use a binary stream so valid `.xlsx.bak` files are parsed despite the
        # non-standard final extension that openpyxl otherwise rejects.
        with open(file_path, 'rb') as validation_stream:
            validation_workbook = load_workbook(
                validation_stream,
                read_only=True,
                data_only=False,
            )
            try:
                return bool(validation_workbook.sheetnames)
            finally:
                validation_workbook.close()
    except Exception:
        return False


def _unique_excel_recovery_snapshot_path(destination_path):
    import os

    stem, extension = os.path.splitext(destination_path)
    if not extension:
        stem, extension = destination_path, '.xlsx'
    candidate = f'{stem}.session-recovery{extension}'
    counter = 2
    while os.path.exists(candidate):
        candidate = f'{stem}.session-recovery ({counter}){extension}'
        counter += 1
    return candidate


def _save_openpyxl_workbook_safely(
    workbook,
    file_path,
    create_recovery_snapshot=False,
):
    import os
    import shutil
    import tempfile

    destination_path = os.path.abspath(file_path)
    destination_dir = os.path.dirname(destination_path) or os.getcwd()
    os.makedirs(destination_dir, exist_ok=True)
    workbook_temp = tempfile.NamedTemporaryFile(
        delete=False, suffix='.pending.xlsx', dir=destination_dir
    )
    workbook_temp_path = workbook_temp.name
    workbook_temp.close()
    backup_path = destination_path + '.bak'
    backup_temp_path = None
    recovery_temp_path = None
    recovery_snapshot_path = None

    try:
        workbook.save(workbook_temp_path)
        if not _is_valid_xlsx_file(workbook_temp_path):
            raise ValueError('Generated Excel workbook is invalid')

        if create_recovery_snapshot:
            recovery_source = (
                backup_path if _is_valid_xlsx_file(backup_path)
                else destination_path if _is_valid_xlsx_file(destination_path)
                else None
            )
            if recovery_source:
                recovery_snapshot_path = _unique_excel_recovery_snapshot_path(destination_path)
                recovery_temp = tempfile.NamedTemporaryFile(
                    delete=False, suffix='.pending.xlsx', dir=destination_dir
                )
                recovery_temp_path = recovery_temp.name
                recovery_temp.close()
                shutil.copy2(recovery_source, recovery_temp_path)
                if not _is_valid_xlsx_file(recovery_temp_path):
                    raise ValueError('Excel recovery snapshot validation failed')
                os.replace(recovery_temp_path, recovery_snapshot_path)
                recovery_temp_path = None

        if _is_valid_xlsx_file(destination_path):
            backup_temp = tempfile.NamedTemporaryFile(
                delete=False, suffix='.pending.xlsx', dir=destination_dir
            )
            backup_temp_path = backup_temp.name
            backup_temp.close()
            shutil.copy2(destination_path, backup_temp_path)
            if not _is_valid_xlsx_file(backup_temp_path):
                raise ValueError('Excel backup validation failed')
            os.replace(backup_temp_path, backup_path)
            backup_temp_path = None

        os.replace(workbook_temp_path, destination_path)
        workbook_temp_path = None
        return recovery_snapshot_path
    finally:
        for temp_path in (workbook_temp_path, backup_temp_path, recovery_temp_path):
            if temp_path:
                try:
                    if os.path.exists(temp_path):
                        os.unlink(temp_path)
                except Exception:
                    pass


_excel_path_locks = {}
_excel_path_locks_guard = threading.Lock()


def _get_excel_path_lock(file_path):
    key = os.path.normcase(os.path.realpath(os.path.abspath(file_path)))
    with _excel_path_locks_guard:
        lock = _excel_path_locks.get(key)
        if lock is None:
            lock = threading.Lock()
            _excel_path_locks[key] = lock
        return lock


_MAIN_EXCEL_SESSION_ID_PATTERN = re.compile(
    r'^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$',
    re.IGNORECASE,
)
_MAIN_EXCEL_SESSION_MANIFEST_MARKER = 'CNC_COSTIFY_MAIN_EXCEL_SESSIONS_V1'
_MAIN_EXCEL_SESSION_MANIFEST_BASE_NAME = '__CNC_MAIN_SESSIONS'
_MISSING_MAIN_EXCEL_SESSION = object()
_MAIN_COMPACT_EXCEL_HEADER_FILL = 'FF227ACB'
_MAIN_COMPACT_EXCEL_HEADERS = (
    'Date', 'Image', 'Workpiece Name', 'Material', 'Stock Mat Size (mm)',
    'Material Cost (THB)', 'CNC+Process/ชิ้น (THB)', 'Quantity',
    'Total Price (THB)', 'Price Note', 'Condition Note',
)
# Home Excel display footprint only: 70% of V5.98; source PNG data is unchanged.
_MAIN_EXCEL_IMAGE_MAX_DISPLAY_PX = 81.9
_MAIN_EXCEL_IMAGE_ROW_HEIGHT = 68.25
_MAIN_EXCEL_IMAGE_COLUMN_WIDTH = 13.65
_MAIN_COMPACT_EXCEL_COLUMN_WIDTHS = (20, _MAIN_EXCEL_IMAGE_COLUMN_WIDTH, 22, 13, 22, 18, 23, 10, 18, 42, 30)


class _InvalidMainExcelSessionError(ValueError):
    code = 'INVALID_EXCEL_SESSION'


class _MainExcelSessionManifestConflictError(ValueError):
    code = 'SESSION_MANIFEST_CONFLICT'


def _style_openpyxl_main_compact_sheet(sheet, data_row_number=None):
    from openpyxl.styles import Alignment, Font, PatternFill
    from openpyxl.utils import get_column_letter

    actual_headers = [sheet.cell(row=1, column=index).value for index in range(1, sheet.max_column + 1)]
    while actual_headers and (actual_headers[-1] is None or str(actual_headers[-1]).strip() == ''):
        actual_headers.pop()
    if len(actual_headers) != len(_MAIN_COMPACT_EXCEL_HEADERS):
        return False
    for index, expected in enumerate(_MAIN_COMPACT_EXCEL_HEADERS):
        actual = str(actual_headers[index] or '').strip()
        if index == 1:
            if actual.casefold() not in {'image', 'รูป', 'workpiece image', 'รูปชิ้นงาน'}:
                return False
        elif actual != expected:
            return False

    header_fill = PatternFill(fill_type='solid', fgColor=_MAIN_COMPACT_EXCEL_HEADER_FILL)
    header_font = Font(name='Calibri', size=11, bold=True, color='FFFFFFFF')
    for column_number, width in enumerate(_MAIN_COMPACT_EXCEL_COLUMN_WIDTHS, start=1):
        # Existing saved images keep their old size and must not overflow a
        # newly narrowed image column when another Home row is appended.
        if column_number == 2 and sheet._images:
            width = max(width, sheet.column_dimensions['B'].width or 0)
        sheet.column_dimensions[get_column_letter(column_number)].width = width
        cell = sheet.cell(row=1, column=column_number)
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = Alignment(horizontal='center', vertical='center', wrap_text=True)
    sheet.row_dimensions[1].height = 24
    sheet.freeze_panes = 'A2'

    if data_row_number is None:
        return True
    sheet.row_dimensions[data_row_number].height = max(sheet.row_dimensions[data_row_number].height or 15, _MAIN_EXCEL_IMAGE_ROW_HEIGHT)
    for column_number in range(1, len(_MAIN_COMPACT_EXCEL_HEADERS) + 1):
        horizontal = 'center' if column_number in {2, 4, 5, 8} else 'left'
        sheet.cell(row=data_row_number, column=column_number).alignment = Alignment(
            horizontal=horizontal,
            vertical='center',
            wrap_text=column_number >= 10,
        )
    for column_number in (6, 7, 9):
        cell = sheet.cell(row=data_row_number, column=column_number)
        cell.number_format = 'General'
        cell.alignment = Alignment(horizontal='right', vertical='center')
    sheet.cell(row=data_row_number, column=8).number_format = '0'
    return True


def _normalize_main_excel_session_id(session_id):
    normalized = session_id.strip().lower() if isinstance(session_id, str) else ''
    if not _MAIN_EXCEL_SESSION_ID_PATTERN.fullmatch(normalized):
        raise _InvalidMainExcelSessionError('Invalid main Excel session id')
    return normalized


def _main_excel_session_hash(session_id):
    normalized = str(session_id or '').strip().lower()
    return hashlib.sha256(normalized.encode('utf-8')).hexdigest()[:6].upper()


def _format_main_excel_session_sheet_name(value=None, session_id=None, collision_index=1):
    current = value if isinstance(value, datetime) else datetime.now()
    session_hash = _main_excel_session_hash(session_id)
    collision_suffix = (
        f'~{_base36(collision_index)}'
        if isinstance(collision_index, int) and not isinstance(collision_index, bool) and collision_index >= 2
        else ''
    )
    return current.strftime('STEP %d-%m-%y %H.%M') + collision_suffix + ' ' + session_hash


def _base36(value):
    digits = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'
    number = int(value)
    encoded = ''
    while number:
        number, remainder = divmod(number, 36)
        encoded = digits[remainder] + encoded
    return encoded or '0'


def _unique_openpyxl_main_session_sheet_name(workbook, value, session_id):
    collision_index = 1
    sheet_name = _format_main_excel_session_sheet_name(value, session_id, collision_index)
    existing_names = {name.casefold() for name in workbook.sheetnames}
    while sheet_name.casefold() in existing_names:
        collision_index += 1
        sheet_name = _format_main_excel_session_sheet_name(value, session_id, collision_index)
        if len(sheet_name) > 31:
            raise _MainExcelSessionManifestConflictError(
                'Main Excel session worksheet collision limit exceeded'
            )
    return sheet_name


def _unique_openpyxl_sheet_name(workbook, base_name):
    sheet_name = str(base_name or '')[:31]
    counter = 2
    existing_names = {name.lower() for name in workbook.sheetnames}
    while sheet_name.lower() in existing_names:
        suffix = f' ({counter})'
        counter += 1
        sheet_name = f'{str(base_name or "")[:31 - len(suffix)]}{suffix}'
    return sheet_name


def _find_openpyxl_sheet_case_insensitive(workbook, sheet_name):
    requested = str(sheet_name or '').casefold()
    for sheet in workbook.worksheets:
        if sheet.title.casefold() == requested:
            return sheet
    return None


def _openpyxl_cell_value_without_create(sheet, row, column):
    cell = sheet._cells.get((row, column))
    return cell.value if cell is not None else None


def _is_owned_openpyxl_main_session_sheet_name(sheet_name, session_id):
    expected_hash = re.escape(_main_excel_session_hash(session_id))
    ownership_pattern = re.compile(
        rf'^STEP \d{{2}}-\d{{2}}-\d{{2}} \d{{2}}\.\d{{2}}'
        rf'(?:~[0-9A-Z]+)? {expected_hash}(?: \(\d+\))?$',
        re.IGNORECASE,
    )
    return ownership_pattern.fullmatch(str(sheet_name or '')) is not None


def _find_openpyxl_main_session_manifests(workbook):
    return [
        sheet for sheet in workbook.worksheets
        if _openpyxl_cell_value_without_create(sheet, 1, 1) == _MAIN_EXCEL_SESSION_MANIFEST_MARKER
    ]


def _validate_openpyxl_main_session_manifest(workbook):
    manifests = _find_openpyxl_main_session_manifests(workbook)
    if len(manifests) > 1:
        raise _MainExcelSessionManifestConflictError(
            'Multiple main Excel session manifests found'
        )
    if not manifests:
        return None, {}, 0

    manifest = manifests[0]
    expected_headers = ['Session ID', 'Worksheet Name', 'Worksheet ID']
    actual_headers = [
        _openpyxl_cell_value_without_create(manifest, 2, index)
        for index in range(1, 4)
    ]
    if actual_headers != expected_headers:
        raise _MainExcelSessionManifestConflictError(
            'Invalid main Excel session manifest schema'
        )

    mappings = {}
    session_ids = set()
    target_names = set()
    orphan_row_numbers = []
    for row_number in range(3, manifest.max_row + 1):
        values = [
            _openpyxl_cell_value_without_create(manifest, row_number, index)
            for index in range(1, 4)
        ]
        if all(value is None or str(value).strip() == '' for value in values):
            continue

        raw_session_id, raw_sheet_name, _raw_worksheet_id = values
        session_id = raw_session_id.strip().lower() if isinstance(raw_session_id, str) else ''
        sheet_name = raw_sheet_name.strip() if isinstance(raw_sheet_name, str) else ''
        if (
            not _MAIN_EXCEL_SESSION_ID_PATTERN.fullmatch(session_id)
            or not sheet_name
            or len(sheet_name) > 31
            or re.search(r'[\\/?*\[\]:]', sheet_name)
        ):
            raise _MainExcelSessionManifestConflictError(
                f'Invalid main Excel session mapping at row {row_number}'
            )
        if not _is_owned_openpyxl_main_session_sheet_name(sheet_name, session_id):
            raise _MainExcelSessionManifestConflictError(
                f'Main Excel session mapping ownership mismatch at row {row_number}'
            )

        target_key = sheet_name.casefold()
        # Duplicate metadata remains ambiguous even when one target worksheet
        # is missing. Only a unique, otherwise-valid orphan can be cleaned up.
        if session_id in session_ids or target_key in target_names:
            raise _MainExcelSessionManifestConflictError(
                f'Duplicate main Excel session mapping at row {row_number}'
            )
        session_ids.add(session_id)
        target_names.add(target_key)
        target_sheet = _find_openpyxl_sheet_case_insensitive(workbook, sheet_name)
        if target_sheet is None:
            # Old STEP quote sheets can be intentionally removed by the user.
            # A correctly owned UUID/hash row with no target is stale manifest
            # metadata, not workbook corruption. Cleanup is deferred until the
            # complete manifest has passed validation.
            orphan_row_numbers.append(row_number)
            continue
        if target_sheet is manifest:
            raise _MainExcelSessionManifestConflictError(
                f'Missing main Excel session worksheet at row {row_number}'
            )
        mappings[session_id] = target_sheet

    for row_number in orphan_row_numbers:
        for column_number in range(1, 4):
            manifest.cell(row=row_number, column=column_number).value = None

    manifest.sheet_state = 'veryHidden'
    for row_number in range(3, manifest.max_row + 1):
        raw_session_id = manifest.cell(row=row_number, column=1).value
        normalized_session_id = raw_session_id.strip().lower() if isinstance(raw_session_id, str) else ''
        mapped_sheet = mappings.get(normalized_session_id)
        if mapped_sheet is not None:
            manifest.cell(row=row_number, column=2).value = mapped_sheet.title
            # Numeric worksheet IDs are not stable across OpenPyXL round-trips.
            manifest.cell(row=row_number, column=3).value = None
    return manifest, mappings, len(orphan_row_numbers)


def _ensure_openpyxl_main_session_manifest(workbook):
    manifest_name = _unique_openpyxl_sheet_name(
        workbook,
        _MAIN_EXCEL_SESSION_MANIFEST_BASE_NAME,
    )
    manifest = workbook.create_sheet(manifest_name)
    manifest.sheet_state = 'veryHidden'
    manifest.cell(row=1, column=1).value = _MAIN_EXCEL_SESSION_MANIFEST_MARKER
    manifest.append(['Session ID', 'Worksheet Name', 'Worksheet ID'])
    return manifest


def _is_blank_openpyxl_default_sheet(workbook):
    return (
        len(workbook.worksheets) == 1
        and workbook.active.title == 'Sheet'
        and workbook.active.max_row == 1
        and workbook.active.max_column == 1
        and all(cell.value is None for cell in workbook.active._cells.values())
    )


def _move_new_openpyxl_sheet_first(workbook, sheet):
    """Focus only a newly created quote sheet without changing old sheet data."""
    from openpyxl.workbook.views import BookView

    if sheet.sheet_state != 'visible':
        raise ValueError('A new quote worksheet must be visible')
    # Use all tab names, including chart sheets, rather than worksheet-only
    # indexes. Moving an existing object preserves formulas, names and images.
    previous_index = workbook.sheetnames.index(sheet.title)
    if previous_index:
        workbook.move_sheet(sheet, offset=-previous_index)
    workbook.active = sheet
    if not workbook.views:
        workbook.views = [BookView()]
    for view in workbook.views:
        view.firstSheet = 0
        view.activeTab = 0
    for title in workbook.sheetnames:
        candidate = workbook[title]
        for view in getattr(getattr(candidate, 'views', None), 'sheetView', ()):
            if hasattr(view, 'tabSelected'):
                view.tabSelected = candidate is sheet


def _resolve_openpyxl_main_session_sheet(
    workbook,
    session_id=_MISSING_MAIN_EXCEL_SESSION,
    now=None,
):
    # Older renderers did not send a session id. Preserve their original
    # append-to-Data behavior instead of creating a new worksheet per save.
    if session_id is _MISSING_MAIN_EXCEL_SESSION:
        legacy_sheet = _find_openpyxl_sheet_case_insensitive(workbook, 'Data')
        if legacy_sheet is None:
            if _is_blank_openpyxl_default_sheet(workbook):
                workbook.active.title = 'Data'
                legacy_sheet = workbook.active
            else:
                legacy_sheet = workbook.create_sheet('Data')
            _move_new_openpyxl_sheet_first(workbook, legacy_sheet)
        return legacy_sheet, legacy_sheet.title, 0

    normalized_session_id = _normalize_main_excel_session_id(session_id)
    manifest, mappings, orphan_mappings_repaired = _validate_openpyxl_main_session_manifest(workbook)
    mapped_sheet = mappings.get(normalized_session_id)
    if mapped_sheet is not None:
        return mapped_sheet, mapped_sheet.title, orphan_mappings_repaired

    has_blank_default = (
        _is_blank_openpyxl_default_sheet(workbook)
    )
    sheet_name = _unique_openpyxl_main_session_sheet_name(
        workbook,
        now,
        normalized_session_id,
    )
    if has_blank_default:
        workbook.active.title = sheet_name
        sheet = workbook.active
    else:
        sheet = workbook.create_sheet(sheet_name)

    session_manifest = manifest or _ensure_openpyxl_main_session_manifest(workbook)
    mapping_row = session_manifest.max_row + 1
    session_manifest.cell(row=mapping_row, column=1).value = normalized_session_id
    session_manifest.cell(row=mapping_row, column=2).value = sheet.title
    # ExcelJS uses this optional column to validate mappings it created. Leave
    # it empty here because openpyxl does not retain Excel's stable sheetId on
    # load; an empty value is intentionally accepted by the shared JS reader.
    session_manifest.cell(row=mapping_row, column=3).value = None
    _move_new_openpyxl_sheet_first(workbook, sheet)
    return sheet, sheet.title, orphan_mappings_repaired


@app.route('/api/save-excel', methods=['POST'])
def api_save_excel():
    """Browser fallback: save Main results to the current quote-session sheet."""
    path_lock = None
    path_lock_acquired = False
    try:
        payload = request.get_json(silent=True, force=True) or {}
        if not isinstance(payload, dict):
            return jsonify({'ok': False, 'error': 'Invalid payload'}), 400
        file_path = payload.get('filePath')
        headers = payload.get('headers')
        row = payload.get('row')
        thumbnail_header = str(payload.get('thumbnailHeader') or 'Image').strip()[:40] or 'Image'
        thumbnail = payload.get('thumbnail')
        sheet_session_id = (
            payload['sheetSessionId']
            if 'sheetSessionId' in payload
            else _MISSING_MAIN_EXCEL_SESSION
        )
        thumbnail_provided = 'thumbnail' in payload
        if not file_path or not isinstance(headers, list) or not isinstance(row, list):
            return jsonify({'ok': False, 'error': 'Invalid payload'}), 400
        if sheet_session_id is not _MISSING_MAIN_EXCEL_SESSION:
            try:
                _normalize_main_excel_session_id(sheet_session_id)
            except _InvalidMainExcelSessionError:
                return jsonify({
                    'ok': False,
                    'error': 'INVALID_EXCEL_SESSION',
                    'message': 'Invalid Excel session.',
                }), 400
        headers = [("Condition Note" if str(h) == "Sandblast Note" else h) for h in headers]

        path_lock = _get_excel_path_lock(file_path)
        path_lock.acquire()
        path_lock_acquired = True

        import os
        dir_path = os.path.dirname(file_path)
        if dir_path and not os.path.exists(dir_path):
            os.makedirs(dir_path, exist_ok=True)

        try:
            from openpyxl import Workbook, load_workbook
            from openpyxl.drawing.image import Image as OpenpyxlImage
            from openpyxl.utils import get_column_letter
        except Exception as e:
            return jsonify({'ok': False, 'error': 'openpyxl not installed'}), 501

        wb = None
        if os.path.exists(file_path):
            try:
                wb = load_workbook(file_path)
            except Exception as e:
                # Common case: file locked by Excel
                msg = str(e)
                if 'in use' in msg or 'Permission denied' in msg or 'Access is denied' in msg:
                    return jsonify({'ok': False, 'error': 'FILE_BUSY', 'message': 'Excel file is open. Please close it and try again.'}), 423
                return jsonify({'ok': False, 'error': msg}), 500
        if wb is None:
            wb = Workbook()
        try:
            sheet, sheet_name, orphan_mappings_repaired = _resolve_openpyxl_main_session_sheet(
                wb,
                sheet_session_id,
            )
        except _InvalidMainExcelSessionError:
            return jsonify({
                'ok': False,
                'error': 'INVALID_EXCEL_SESSION',
                'message': 'Invalid Excel session.',
            }), 400
        except _MainExcelSessionManifestConflictError:
            return jsonify({
                'ok': False,
                'error': 'SESSION_MANIFEST_CONFLICT',
                'message': 'Excel quote-session data is inconsistent. Please use another workbook or restore a valid backup.',
            }), 409

        # sanitize existing header row
        if sheet.max_row >= 1:
            r1 = sheet[1]
            for c in r1:
                if c.value == "Sandblast Note":
                    c.value = "Condition Note"
        sheet_is_empty = (
            sheet.max_row == 1
            and sheet.max_column == 1
            and all(cell.value is None for cell in sheet._cells.values())
        )
        image_headers = {'image', 'รูป', 'workpiece image', 'รูปชิ้นงาน'}
        image_column = None
        if not sheet_is_empty:
            for column_number in range(1, sheet.max_column + 1):
                value = sheet.cell(row=1, column=column_number).value
                if str(value or '').strip().lower() in image_headers:
                    image_column = column_number
                    break

        include_image_column = thumbnail_provided or image_column is not None
        if sheet_is_empty:
            output_headers = list(headers)
            if include_image_column:
                image_column = 2
                output_headers.insert(image_column - 1, thumbnail_header)
            for index, header in enumerate(output_headers, start=1):
                sheet.cell(row=1, column=index).value = header
        else:
            if include_image_column and image_column is None:
                # Match the PDF/JPG export layout by placing the image in column
                # B and shifting the complete legacy columns together.
                image_column = 2
                _prepare_openpyxl_formulas_for_insert(wb, sheet, image_column)
                sheet.insert_cols(image_column, 1)
                sheet.cell(row=1, column=image_column).value = thumbnail_header
            mapped_headers = list(headers)
            if image_column is not None:
                while len(mapped_headers) < image_column - 1:
                    mapped_headers.append('')
                if image_column <= len(mapped_headers):
                    mapped_headers.insert(image_column - 1, thumbnail_header)
                else:
                    mapped_headers.append(thumbnail_header)
            for index, header in enumerate(mapped_headers, start=1):
                cell = sheet.cell(row=1, column=index)
                if (cell.value is None or str(cell.value).strip() == '') and header != '':
                    cell.value = header

        output_row = [None if isinstance(value, str) and value.strip() == '' else value for value in row]
        if image_column is not None:
            while len(output_row) < image_column - 1:
                output_row.append(None)
            if image_column <= len(output_row):
                output_row.insert(image_column - 1, None)
            else:
                output_row.append(None)
        sheet.append(output_row)
        _style_openpyxl_main_compact_sheet(sheet, sheet.max_row)

        if image_column is not None:
            sheet.column_dimensions[get_column_letter(image_column)].width = max(
                sheet.column_dimensions[get_column_letter(image_column)].width or 0,
                _MAIN_EXCEL_IMAGE_COLUMN_WIDTH
            )
            try:
                import re
                data_url = str(thumbnail.get('dataUrl') or '') if isinstance(thumbnail, dict) else ''
                match = re.fullmatch(r'data:image/(png|jpe?g);base64,([A-Za-z0-9+/=]+)', data_url, re.IGNORECASE)
                if match and len(match.group(2)) <= ((512 * 1024 * 4 + 2) // 3) + 4:
                    image_bytes = base64.b64decode(match.group(2), validate=True)
                    is_png = match.group(1).lower() == 'png'
                    valid_signature = (
                        image_bytes.startswith(b'\x89PNG\r\n\x1a\n') if is_png
                        else image_bytes.startswith(b'\xff\xd8')
                    )
                    if image_bytes and len(image_bytes) <= 512 * 1024 and valid_signature:
                        excel_image = OpenpyxlImage(io.BytesIO(image_bytes))
                        source_width = max(1, float(thumbnail.get('width') or excel_image.width or 1))
                        source_height = max(1, float(thumbnail.get('height') or excel_image.height or 1))
                        image_scale = min(_MAIN_EXCEL_IMAGE_MAX_DISPLAY_PX / source_width, _MAIN_EXCEL_IMAGE_MAX_DISPLAY_PX / source_height)
                        excel_image.width = max(1, source_width * image_scale)
                        excel_image.height = max(1, source_height * image_scale)
                        sheet.row_dimensions[sheet.max_row].height = max(sheet.row_dimensions[sheet.max_row].height or 15, _MAIN_EXCEL_IMAGE_ROW_HEIGHT)
                        sheet.add_image(excel_image, f'{get_column_letter(image_column)}{sheet.max_row}')
            except Exception as image_error:
                app.logger.warning('Main Excel 3D thumbnail was skipped: %s', image_error)

        try:
            _save_openpyxl_workbook_safely(
                wb,
                file_path,
                create_recovery_snapshot=orphan_mappings_repaired > 0,
            )
        except Exception as e:
            msg = str(e)
            if 'in use' in msg or 'Permission denied' in msg or 'Access is denied' in msg:
                return jsonify({'ok': False, 'error': 'FILE_BUSY', 'message': 'Excel file is open. Please close it and try again.'}), 423
            return jsonify({'ok': False, 'error': msg}), 500
        return jsonify({'ok': True, 'sheetName': sheet_name})
    except Exception as e:
        app.logger.exception('api_save_excel failed')
        return jsonify({'ok': False, 'error': str(e)}), 500
    finally:
        if path_lock is not None and path_lock_acquired:
            path_lock.release()


@app.route('/api/open-file', methods=['POST', 'OPTIONS'])
def api_open_file():
    """Open the specified file if it exists; otherwise open its directory.
    Matches browser fallback behavior used when Electron APIs are unavailable.
    """
    try:
        payload = request.get_json(silent=True, force=True) or {}
        file_path = payload.get('filePath')
        if not file_path or not isinstance(file_path, str):
            return jsonify({'ok': False, 'error': 'Invalid filePath'}), 400

        exists = os.path.exists(file_path)
        if exists:
            try:
                if os.name == 'nt':
                    os.startfile(file_path)  # type: ignore[attr-defined]
                else:
                    subprocess.Popen(['xdg-open', file_path], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                return jsonify({'ok': True})
            except Exception as e:
                app.logger.exception('open-file failed')
                return jsonify({'ok': False, 'error': str(e)}), 500
        else:
            dir_path = os.path.dirname(file_path) or '.'
            try:
                if os.name == 'nt':
                    subprocess.Popen(['explorer.exe', dir_path], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                else:
                    subprocess.Popen(['xdg-open', dir_path], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                return jsonify({'ok': False, 'error': 'File not found. Opened directory instead.'})
            except Exception as e:
                app.logger.exception('open-file directory fallback failed')
                return jsonify({'ok': False, 'error': str(e)}), 500
    except Exception as e:
        app.logger.exception('api_open_file failed')
        return jsonify({'ok': False, 'error': str(e)}), 500


@app.route('/api/calibration/reference', methods=['GET'])
def api_calibration_reference():
    """Return the saved calibration reference marker with method and result."""
    try:
        if not os.path.exists(CALIBRATION_PATH):
            return jsonify({'ok': False, 'error': 'calibration_reference.json not found'}), 404
        with open(CALIBRATION_PATH, 'r', encoding='utf-8') as f:
            import json as _json
            data = _json.load(f)
        return jsonify({'ok': True, 'data': data})
    except Exception as e:
        app.logger.exception('api_calibration_reference failed')
        return jsonify({'ok': False, 'error': str(e)}), 500

# Fallback for GET under /api/* to guarantee /api/health responds 200
@app.route('/api/<path:subpath>', methods=['GET', 'HEAD'])
def api_get_fallback(subpath):
    try:
        sp = str(subpath).rstrip('/')
    except Exception:
        sp = subpath
    if sp == 'health':
        try:
            app.logger.info("FALLBACK /api/<subpath> matched 'health' -> 200")
        except Exception:
            pass
        return jsonify({
            'ok': True,
            'status': 'running',
            'occ_available': bool(OCC_AVAILABLE),
            'time': time.time()
        })
    return jsonify({'ok': False, 'error': 'Unknown endpoint'}), 404

_PUBLIC_STATIC_FILES = frozenset({
    'CNC_Costify_AI_V6.html',
    'PDF_JPG_Costify.html',
    'Assembly_File.html',
    'Part_Library.html',
    'STLLoader.js',
    'step-converter.js',
    'favicon.ico',
})
_PUBLIC_STATIC_PREFIXES = ('vendor/', 'assets/')

# Static catch-all must be declared AFTER API routes to avoid shadowing them
@app.route('/<path:path>')
def serve_file(path):
    try:
        app.logger.debug(f"serve_file route called path='{path}'")
    except Exception:
        pass
    # Special-case: ensure /api/health always returns 200 even if catch-all matched
    try:
        p = str(path).rstrip('/')
    except Exception:
        p = path
    if p == 'api/health':
        if not _is_trusted_desktop_request():
            return jsonify({'ok': False, 'error': 'LOCAL_ONLY'}), 403
        return jsonify({
            'ok': True,
            'status': 'running',
            'occ_available': bool(OCC_AVAILABLE),
            'time': time.time()
        })
    normalized = p.replace('\\', '/').lstrip('/')
    parts = normalized.split('/')
    if '..' in parts or any(part.startswith('.') for part in parts):
        return jsonify({'ok': False, 'error': 'FORBIDDEN'}), 403
    if normalized not in _PUBLIC_STATIC_FILES and not normalized.startswith(_PUBLIC_STATIC_PREFIXES):
        return jsonify({'ok': False, 'error': 'FORBIDDEN'}), 403
    return send_from_directory(BASE_DIR, normalized)

if __name__ == '__main__':
    # Determine port:
    # - Packaged (frozen) EXE uses 5001 for production
    # - Dev uses FLASK_PORT (default 5002) to avoid collisions with packaged EXE
    try:
        _is_frozen = getattr(sys, 'frozen', False)
    except Exception:
        _is_frozen = False
    # Allow an explicit port in both source and packaged builds. Production
    # still defaults to 5001, while release smoke tests can run side-by-side
    # with the installed application without stopping it.
    _default_port = '5001' if _is_frozen else '5002'
    try:
        _port = int(os.environ.get('FLASK_PORT', _default_port))
    except Exception:
        _port = int(_default_port)
    app.logger.info(f"Starting CNC Costify AI Flask API on port {_port} | log_dir={LOG_DIR}")
    try:
        app.logger.info(f"URL Map: {app.url_map}")
    except Exception:
        pass
    try:
        funcs = app.before_request_funcs.get(None, [])
        app.logger.info(f"Before request funcs: {len(funcs)} -> {[getattr(f, '__name__', str(f)) for f in funcs]}")
        app.logger.info(f"View functions: {list(app.view_functions.keys())}")
    except Exception:
        pass
    # Explicitly prevent opening external browser on start in all modes
    # The Electron app is responsible for presenting the UI.
    app.run(debug=False, port=_port)
