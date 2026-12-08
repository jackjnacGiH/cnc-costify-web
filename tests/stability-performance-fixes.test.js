'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const THREE = require('three');

const root = path.resolve(__dirname, '..');
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');

test('licenseManager fixes ProgramData typo, date validation, registry regex, and Hardware ID caching', () => {
  const lm = require('../electron/licenseManager');
  const src = read('electron/licenseManager.js');

  assert.doesNotMatch(src, /'C\\\\ProgramData'/);
  assert.match(src, /'C:\\\\ProgramData'/);
  assert.doesNotMatch(src, /\/\\s\$\{valueName\}/);
  assert.match(src, /new RegExp\(/);

  // Invalid date strings must be rejected as Invalid time fields (not truthy Invalid Date)
  const badTime = lm.validateTime({ not_before: 'not-a-date', expires_at: 'also-bad' });
  assert.equal(badTime.ok, false);
  assert.equal(badTime.error, 'Invalid time fields');

  // Cached Hardware ID should return stable result without repeated blocking probes
  lm._resetHardwareIdCache();
  const id1 = lm.computeHardwareId();
  const id2 = lm.computeHardwareId();
  assert.equal(id1, id2);
  if (id1 !== null) {
    assert.match(id1, /^sha256:[0-9a-f]{64}$/);
    // Never the SHA-256 of an empty string
    assert.notEqual(id1, 'sha256:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  }
});

test('electron/main.js owns backend lifecycle, fixes restarting deadlock, and removes dead elevated mic IPC', () => {
  const src = read('electron/main.js');
  assert.match(src, /function stopOwnedBackendProcess\(\)/);
  assert.match(src, /before-quit[\s\S]*stopOwnedBackendProcess\(\)/);
  assert.match(src, /pollInFlight/);
  assert.match(src, /if \(!started && backendMonitor\.state === 'restarting'\)/);
  assert.doesNotMatch(src, /scan-and-update-mic-drivers/);
  assert.doesNotMatch(src, /function execPowerShell/);
});

test('CNC_Costify_AI_V6.html uses on-demand 3D rendering, escapes license table HTML, and avoids timer/polling leaks', () => {
  const main = read('CNC_Costify_AI_V6.html');
  assert.doesNotMatch(main, /requestAnimationFrame\(animate\)/);
  assert.match(main, /state\.requestRender = requestRender/);
  assert.match(main, /const escHtml = \(v\) =>/);
  assert.match(main, /function startStartupProgress[\s\S]{0,120}if \(progressTimer\) \{ clearInterval\(progressTimer\)/);
  assert.match(main, /if \(!\(window\.api && typeof window\.api\.onBackendState === 'function'\)\)/);
});

test('loadStep3DPreview ignores stale out-of-order responses when a newer STEP file is uploaded', async () => {
  const main = read('CNC_Costify_AI_V6.html');
  const extractFunction = name => {
    let start = main.indexOf(`function ${name}(`);
    assert.notEqual(start, -1, `${name} must exist`);
    if (main.slice(start - 6, start) === 'async ') start -= 6;
    let depth = 0;
    for (let i = main.indexOf('{', start); i < main.length; i++) {
      if (main[i] === '{') depth++;
      if (main[i] === '}' && --depth === 0) return main.slice(start, i + 1);
    }
    throw new Error(`Unable to extract ${name}`);
  };

  let resolveFirst, resolveSecond;
  let fetchCount = 0;
  let abortedSignals = 0;
  const geomSmall = new THREE.BoxGeometry(10, 10, 10);
  const geomLarge = new THREE.BoxGeometry(100, 100, 100);
  const state = {
    scene: new THREE.Scene(),
    camera: new THREE.PerspectiveCamera(38, 1, 0.1, 1000),
    target: new THREE.Vector3(),
    homeTarget: new THREE.Vector3(),
    modelCorners: [], modelGroup: null, pivotMarker: null,
    dragMode: null, modelRadius: 1, radius: 1, phi: 1, theta: 1, cameraRoll: 0, isoViewIndex: 0,
  };
  let parsedTag = null;
  class STLLoader {
    parse(buf) {
      const tag = new Uint8Array(buf)[0];
      parsedTag = tag;
      return tag === 1 ? geomLarge.clone() : geomSmall.clone();
    }
  }
  const context = vm.createContext({
    THREE: { ...THREE, STLLoader },
    AbortController,
    stepViewerState: state,
    document: { getElementById: () => null, querySelector: () => null },
    FormData: class { append() {} },
    fetch: (_url, opts) => {
      fetchCount++;
      const current = fetchCount;
      opts?.signal?.addEventListener('abort', () => { abortedSignals++; });
      return new Promise(resolve => {
        const makeRes = tag => ({ ok: true, arrayBuffer: async () => new Uint8Array([tag]).buffer });
        if (current === 1) resolveFirst = () => resolve(makeRes(1));
        else resolveSecond = () => resolve(makeRes(2));
      });
    },
    getBackendBaseUrl: () => 'http://localhost:5001',
    updateStep3DMetrics() {}, setStep3DOverlay() {},
    initStep3DViewer: () => state, alignStep3DLongestAxisHorizontally() {},
    currentLang: 'en', console, Math, Number,
  });
  for (const name of ['applyStep3DCamera', 'setStep3DPivot', 'setStep3DView', 'clearStep3DModel', 'loadStep3DPreview']) {
    vm.runInContext(extractFunction(name), context);
  }

  const p1 = context.loadStep3DPreview({ name: 'slow-part.step' }, {});
  const p2 = context.loadStep3DPreview({ name: 'fast-part.step' }, {});
  assert.equal(abortedSignals, 1, 'starting second preview must abort the first fetch');

  // Second (fast) finishes first, then first (slow) resolves late
  resolveSecond();
  await p2;
  assert.equal(parsedTag, 2);

  resolveFirst();
  await p1;
  assert.equal(parsedTag, 2, 'stale first preview must never overwrite the newer second preview');
});

test('PDF_JPG_Costify.html skips webAuth.me() in own-key mode and safely handles non-JSON / empty AI responses', () => {
  const pdf = read('PDF_JPG_Costify.html');
  assert.match(pdf, /if \(_aiMode === 'proxy' && typeof window\.webAuth\?\.aiProxyAnalyze === 'function'\)/);
  assert.match(pdf, /await response\.json\(\)\.catch\(\(\) => \(\{\}\)\)/);
  assert.match(pdf, /No analyzable AI response/);
});

test('Part_Library.html bounds and revokes created Blob object URLs', () => {
  const lib = read('Part_Library.html');
  assert.match(lib, /while \(state\.objectUrls\.size > 200\)/);
  assert.match(lib, /window\.addEventListener\('pagehide', revokeAllObjectUrls\)/);
  assert.match(lib, /window\.addEventListener\('beforeunload', revokeAllObjectUrls\)/);
});

test('server.js hardens open-file, Flask proxy, rate limiters, slip cleanup, feedback token, and Gemini model listing', () => {
  const srv = read('server.js');
  assert.doesNotMatch(srv, /spawn\('cmd\.exe', \['\/c', 'start'/);
  assert.doesNotMatch(srv, /app\.get\('\/original'/);
  assert.match(srv, /'gpt-4o-mini':/);
  assert.match(srv, /'x-goog-api-key': apiKey/);
  assert.match(srv, /function _getTrustedClientIp\(req\)/);
  assert.match(srv, /if \(_feedbackBuckets\.size > 500\)/);
  assert.match(srv, /if \(_authBuckets\.size > 500\)/);
  assert.match(srv, /cleanupUploadedSlip\(\)/);
  assert.match(srv, /timingSafeEqual/);
  assert.match(srv, /if \(!res\.headersSent\)/);
  assert.match(srv, /req\.on\('aborted'/);
});

test('server.py uses RotatingFileHandler, debug health logs, OpenAI config discovery, and static allowlist', () => {
  const py = read('server.py');
  assert.match(py, /RotatingFileHandler\(log_file, maxBytes=5 \* 1024 \* 1024, backupCount=3/);
  assert.match(py, /app\.logger\.debug\('ROUTE api_health invoked'\)/);
  assert.match(py, /_oa = \(_data\.get\('openai'\) or \{\}\)/);
  assert.match(py, /_PUBLIC_STATIC_FILES = frozenset/);
  assert.match(py, /if normalized not in _PUBLIC_STATIC_FILES and not normalized\.startswith\(_PUBLIC_STATIC_PREFIXES\):/);
});

test('SQLite busy_timeout, production JWT fail-closed, and website proxy/terms/metadata fixes are in place', () => {
  assert.match(read('lib/feedbackDb.js'), /busy_timeout = 5000/);

  // Verify authDb fails closed in production when JWT_SECRET is missing
  const authSrc = read('lib/authDb.js');
  assert.match(authSrc, /if \(process\.env\.NODE_ENV === 'production'\)/);

  const proxyTs = read('website/src/lib/backendProxy.ts');
  assert.match(proxyTs, /AbortSignal\.timeout\(30000\)/);

  const layoutTsx = read('website/src/app/[locale]/layout.tsx');
  assert.match(layoutTsx, /export async function generateMetadata/);
  assert.match(layoutTsx, /CNC Costify AI V\d+\.\d+ — AI CNC Cost Estimation/);

  assert.equal(fs.existsSync(path.join(root, 'website/src/app/[locale]/terms/page.tsx')), true);
});

test('Electron cold-start backend state updates port 5001 and getBackendBaseUrl never falls back to 5002 in Electron', () => {
  const mainJs = read('electron/main.js');
  assert.match(mainJs, /function broadcastBackendState\(\)[\s\S]*?port:\s*5001/);

  const html = read('CNC_Costify_AI_V6.html');
  const start = html.indexOf('function getBackendBaseUrl()');
  const end = html.indexOf('// Initialize and poll every 3 seconds', start);
  assert.ok(start > 0 && end > start);
  const fnSrc = html.slice(start, end);

  const ctx = {
    window: {
      location: { protocol: 'http:', port: '5000' },
      api: { onBackendState: () => {} },
    },
  };
  vm.runInNewContext(`${fnSrc}; globalThis.__res = getBackendBaseUrl();`, ctx);
  assert.equal(ctx.__res, 'http://127.0.0.1:5001', 'Electron renderer on port 5000 must default to OCCT port 5001 even before health check succeeds');
  assert.match(html, /if \(st\.state === 'online'\)[\s\S]{0,250}window\.__backendBaseUrl = `http:\/\/127\.0\.0\.1:\$\{reportedPort\}`/);
});
