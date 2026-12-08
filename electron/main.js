const { app, BrowserWindow, nativeImage, ipcMain: rawIpcMain, shell, dialog, Tray, Menu, session, clipboard } = require('electron');
const { prepareRichClipboard } = require('../lib/richClipboard');
const fs = require('fs');
const net = require('net');
const { spawn, spawnSync } = require('child_process');
const path = require('path');
const licenseManager = require('./licenseManager');
const webAuth = require('./webAuth');
const webSession = require('./webSession');
const { isTrustedRenderer } = require('./rendererTrust');
const applicationUrl = () => (!app.isPackaged && process.env.APP_URL) || `http://localhost:${process.env.PORT || 5000}/`;
const ipcMain = {
  removeHandler: channel => rawIpcMain.removeHandler(channel),
  handle(channel, handler) {
    rawIpcMain.handle(channel, (event, ...args) => {
      if (!isTrustedRenderer(event, { main: mainWin?.webContents, activation: activationWin?.webContents,
        origin: applicationUrl(), activationPath: path.join(__dirname, 'activation.html') })) {
        throw new Error('UNTRUSTED_RENDERER');
      }
      if (event.sender === activationWin?.webContents && !/^(web-auth:|compute-hardware-id$|validate-license$|get-license-path$|import-license$|launch-main-window$|copy-to-clipboard$)/.test(channel)) {
        throw new Error('ACTIVATION_OPERATION_NOT_ALLOWED');
      }
      return handler(event, ...args);
    });
  }
};
const { registerPartLibraryIpc } = require('./partLibraryService');
const {
  appendMainExcelRow,
  resolveMainExcelSessionSheet,
  serializeExcelFileWrite,
  writeExcelWorkbookSafely
} = require('../lib/mainExcelExport');

// Safety net — suppress the native JavaScript error dialog for known-benign
// conditions like EADDRINUSE (port 5000 already in use from a prior instance
// or another app). We log to stderr for diagnostics but never crash.
process.on('uncaughtException', (err) => {
    const code = err && err.code;
    if (code === 'EADDRINUSE' || code === 'EACCES') {
        console.warn('[main] Suppressed non-fatal error:', code, '-', err.message);
        return;
    }
    // Any other unexpected error: just log, don't show dialog
    console.error('[main] uncaughtException:', err && err.stack ? err.stack : err);
});
process.on('unhandledRejection', (reason) => {
    console.error('[main] unhandledRejection:', reason);
});

let mainWin = null;
let webSessionMonitorTimer = null;
let partLibraryRegistration = null;
let sessionCheckInFlight = null;
let sessionSuspended = false;
let activationDismissedWhileSuspended = false;

function currentSessionIdentity() {
  try {
    const session = webSession.loadSession();
    return session?.token ? `${session.token}\n${session.hardware_id || ''}` : '';
  } catch (_) { return ''; }
}

async function enforceWebsiteBackedSession() {
  if (sessionCheckInFlight) return sessionCheckInFlight;
  const pending = checkWebsiteBackedSession().finally(() => {
    if (sessionCheckInFlight === pending) sessionCheckInFlight = null;
  });
  sessionCheckInFlight = pending;
  return sessionCheckInFlight;
}

async function checkWebsiteBackedSession() {
  // A valid offline license is intentionally independent from the website.
  const offline = (() => { try { return licenseManager.validateLicense(); } catch { return null; } })();
  if (offline && offline.ok) { resumePreservedWindow(); return true; }

  const identity = currentSessionIdentity();
  let me = await webAuth.me().catch(() => ({ ok: false, transient: true, error: 'website_unreachable' }));
  if (currentSessionIdentity() !== identity) return false;
  if (me?.transient) {
    // Retry read-only validation once; never retry mutations or trust a cached token.
    me = await webAuth.me().catch(() => ({ ok: false, transient: true, error: 'website_unreachable' }));
    if (currentSessionIdentity() !== identity) return false;
  }
  if (me && me.ok) { resumePreservedWindow(); return true; }
  if (me && me.revoked) {
    try { webSession.clearSession(); } catch {}
  }

  // Suspend access without destroying the renderer and its unsaved drawings.
  // Online plans remain locked until the server (or an offline license) validates.
  const firstFailure = !sessionSuspended;
  sessionSuspended = true;
  if (!activationDismissedWhileSuspended) createActivationWindow();
  if (mainWin && !mainWin.isDestroyed()) mainWin.hide();
  if (firstFailure) dialog.showMessageBox({
    type: 'warning',
    title: 'ต้องเชื่อมต่อบัญชีเว็บไซต์',
    message: 'แพ็กเกจ Free และ Monthly ต้องตรวจสอบสถานะกับเว็บไซต์ตลอดการใช้งาน\n\nงานที่เปิดอยู่ยังเก็บไว้ กรุณาเชื่อมต่ออินเทอร์เน็ตหรือเข้าสู่ระบบอีกครั้ง โปรแกรมจะกลับสู่งานเดิมหลังตรวจสอบสำเร็จ',
  }).catch(() => {});
  return false;
}

function resumePreservedWindow() {
  if (!sessionSuspended) return;
  sessionSuspended = false;
  activationDismissedWhileSuspended = false;
  if (mainWin && !mainWin.isDestroyed()) {
    if (activationWin && !activationWin.isDestroyed()) activationWin.close();
    mainWin.show();
  }
}

function restrictWindowNavigation(win, allowedUrl) {
  win.webContents.on('will-navigate', (event, url) => {
    try { if (new URL(url).origin === new URL(allowedUrl).origin && !url.startsWith('file:')) return; } catch (_) {}
    if (url !== allowedUrl) event.preventDefault();
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//i.test(url)) shell.openExternal(url).catch(() => {});
    return { action: 'deny' };
  });
}

function startWebSessionMonitor(win) {
  if (webSessionMonitorTimer) clearInterval(webSessionMonitorTimer);
  webSessionMonitorTimer = setInterval(() => {
    enforceWebsiteBackedSession().catch(() => {});
  }, 30 * 1000);
  webSessionMonitorTimer.unref?.();
  win.on('focus', () => { enforceWebsiteBackedSession().catch(() => {}); });
}

function focusAuthorizedWindow() {
  const target = sessionSuspended ? createActivationWindow()
    : (mainWin && !mainWin.isDestroyed()) ? mainWin : activationWin;
  if (target && !target.isDestroyed()) {
    if (target.isMinimized()) target.restore();
    target.show();
    target.focus();
  }
}

function createWindow() {
  if (mainWin && !mainWin.isDestroyed()) {
    sessionSuspended = false;
    activationDismissedWhileSuspended = false;
    if (mainWin.isMinimized()) mainWin.restore();
    mainWin.show();
    mainWin.focus();
    return mainWin;
  }
  const iconPath = path.join(__dirname, '..', 'assets', 'icons', 'app.ico');
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 1024,        // prevent UI collapse on small monitors / aggressive resize
    minHeight: 640,
    useContentSize: true,  // dimensions refer to web content area, not OS chrome
    icon: nativeImage.createFromPath(iconPath),
    title: 'CNC Costify AI V6.02',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      // Keep STEP/PDF/AI batches and their progress moving when the main
      // window is minimized or covered by another application.
      backgroundThrottling: false
    }
  });

  // Packaged builds only load the Express server owned by this process.
  // APP_URL is an explicit development override and is ignored in production.
  const appUrl = (!app.isPackaged && process.env.APP_URL)
    || `http://localhost:${process.env.PORT || 5000}/`;
  restrictWindowNavigation(win, appUrl);
  win.loadURL(appUrl);
  mainWin = win;
  win.on('closed', () => {
    if (mainWin === win) mainWin = null;
    if (webSessionMonitorTimer) {
      clearInterval(webSessionMonitorTimer);
      webSessionMonitorTimer = null;
    }
  });
  startWebSessionMonitor(win);
  return win;
}

// ── Start bundled Express server (serves all HTML + proxies /api/* to Python) ──
let expressStarted = false;
async function startExpressServer() {
  if (expressStarted) return true;

  // Development may deliberately point at a separately managed local server.
  // Packaged builds never reuse an unknown process on the application port.
  if (!app.isPackaged && process.env.APP_URL) {
    expressStarted = true;
    console.log(`[Express] Development APP_URL override: ${process.env.APP_URL}`);
    return true;
  }

  const port = parseInt(process.env.PORT || '5000', 10);

  // Reusing an arbitrary localhost process would let stale or malicious content
  // become the owner of the privileged desktop window. Fail closed instead.
  if (await isPortOpen(port)) {
    console.error(`[Express] Refusing to reuse occupied application port ${port}`);
    if (!global.hasShownExpressPortErrorDialog) {
      global.hasShownExpressPortErrorDialog = true;
      dialog.showErrorBox('พอร์ตโปรแกรมถูกใช้งาน', `พอร์ต ${port} ถูกใช้งานโดยโปรแกรมอื่น เพื่อความปลอดภัย CNC Costify AI จะไม่เปิดหน้าหลักจากบริการที่ไม่ทราบที่มา\n\nกรุณาปิดโปรแกรมที่ใช้พอร์ตนี้ แล้วลองเปิด CNC Costify AI อีกครั้ง`);
    }
    return false;
  }

  // In packaged mode → Python EXE listens on 5001; tell server.js to proxy there
  if (app.isPackaged) {
    process.env.FLASK_PORT = '5001';
  }

  try {
    require('../server'); // starts Express on PORT (default 5000) within this process
  } catch (e) {
    console.error('[Express] Failed to start server.js:', e);
    return false;
  }

  // Wait up to 10 s for port 5000 to open
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    if (await isPortOpen(port)) {
      expressStarted = true;
      return true;
    }
    await new Promise(r => setTimeout(r, 150));
  }
  console.warn('[Express] Server did not open port in time — main window remains closed');
  return false;
}

// Activation window (license import & hardware ID)
let activationWin = null;
let tray = null;
function createActivationWindow() {
  activationDismissedWhileSuspended = false;
  if (activationWin && !activationWin.isDestroyed()) {
    if (activationWin.isMinimized()) activationWin.restore();
    activationWin.focus();
    return activationWin;
  }
  const iconPath = path.join(__dirname, '..', 'assets', 'icons', 'app.ico');
  activationWin = new BrowserWindow({
    width: 1024,
    height: 768,
    resizable: true,
    alwaysOnTop: false,
    icon: nativeImage.createFromPath(iconPath),
    title: 'Activation – CNC Costify AI V6.02',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js')
    }
  });
  const htmlPath = path.join(__dirname, 'activation.html');
  restrictWindowNavigation(activationWin, require('url').pathToFileURL(htmlPath).href);
  activationWin.loadFile(htmlPath);
  activationWin.on('closed', () => {
    activationWin = null;
    if (sessionSuspended) activationDismissedWhileSuspended = true;
  });
  return activationWin;
}

// Ensure proper taskbar icon on Windows
app.setAppUserModelId('CNC.Costify.AI');

// Register cnc-costify:// custom URL scheme so the website can deep-link the app
// after Web Login. (Web also auto-completes via polling, this is a UX nicety.)
try {
  if (process.defaultApp) {
    if (process.argv.length >= 2) {
      app.setAsDefaultProtocolClient('cnc-costify', process.execPath, [path.resolve(process.argv[1])]);
    }
  } else {
    app.setAsDefaultProtocolClient('cnc-costify');
  }
} catch (e) {
  console.warn('[main] setAsDefaultProtocolClient failed:', e && e.message);
}

function isPortOpen(port, host = '127.0.0.1') {
  return new Promise((resolve) => {
    const socket = net.createConnection({ port, host });
    socket.once('connect', () => { socket.end(); resolve(true); });
    socket.once('error', () => resolve(false));
  });
}

async function checkBackendHealth(port = 5001) {
  try {
    const http = require('http');
    return await new Promise((resolve) => {
      const req = http.get(`http://127.0.0.1:${port}/api/health`, (res) => {
        resolve(res && res.statusCode === 200);
      });
      req.on('error', () => resolve(false));
      // Align timeout with frontend health-check (~2500ms)
      req.setTimeout(2500, () => { try { req.destroy(); } catch {} resolve(false); });
    });
  } catch (e) {
    return false;
  }
}

async function waitForBackendReady(port = 5001, timeoutMs = 45000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    // Prefer health endpoint; if not, at least check port
    const healthy = await checkBackendHealth(port);
    if (healthy) return true;
    const open = await isPortOpen(port);
    if (open) {
      // If some service is on the port but not our health, keep waiting a bit
      await new Promise((r) => setTimeout(r, 500));
      continue;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

let lastBackendLaunchAt = 0;
const BACKEND_LAUNCH_COOLDOWN_MS = 30000;
let ownedBackendChild = null;
let ownedBackendPid = null;
let licenseReportDelayTimer = null;
let licenseReportIntervalTimer = null;

function stopOwnedBackendProcess() {
  const pid = ownedBackendPid || (ownedBackendChild && ownedBackendChild.pid) || null;
  ownedBackendChild = null;
  ownedBackendPid = null;
  if (!pid) return;
  try {
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], {
        windowsHide: true,
        stdio: 'ignore',
        timeout: 4000,
      });
    } else {
      process.kill(pid, 'SIGTERM');
    }
  } catch (_) {}
}

async function startBackendIfNeeded() {
  const port = 5001;
  // If health OK, nothing to do
  if (await checkBackendHealth(port)) return true;
  // A large XCAF/STEP request can temporarily delay the Flask health route
  // while the backend still owns the port and is doing valid work. Never
  // launch another PyInstaller backend into an occupied port.
  if (await isPortOpen(port)) return true;

  // PyInstaller OneFile can spend 10–20 seconds extracting before health is
  // available. Do not spawn another copy while the first launch is still in
  // that startup window.
  const now = Date.now();
  if (now - lastBackendLaunchAt < BACKEND_LAUNCH_COOLDOWN_MS) return false;
  lastBackendLaunchAt = now;

  // In packaged mode, ensure embedded Python runtime exists before spawning EXE
  try {
    // await verifyBackendRuntime(); // Disabled for OneFile build as it blocks startup
  } catch (_) {}

  const exePath = app.isPackaged
    ? path.join(process.resourcesPath, 'CNC-Costify-AI.exe')
    : path.join(__dirname, '..', 'dist', 'CNC-Costify-AI', 'CNC-Costify-AI.exe');
  const projectRoot = path.join(__dirname, '..');
  const serverPy = path.join(projectRoot, 'server.py');

  try {
    let child = null;
    if (fs.existsSync(exePath)) {
      child = spawn(exePath, [], {
        detached: false,
        stdio: 'ignore',
        windowsHide: true,
        cwd: app.isPackaged ? process.resourcesPath : projectRoot
      });
    } else if (!app.isPackaged && fs.existsSync(serverPy)) {
      // Dev fallback: start Python Flask directly
      child = spawn(process.platform === 'win32' ? 'python' : 'python3', [serverPy], {
        cwd: projectRoot,
        detached: false,
        stdio: 'ignore',
        windowsHide: true
      });
    } else {
      console.error('Backend not found: missing EXE in resources and server.py');
    }
    if (child && child.pid) {
      ownedBackendChild = child;
      ownedBackendPid = child.pid;
      child.once('exit', () => {
        if (ownedBackendChild === child) {
          ownedBackendChild = null;
          ownedBackendPid = null;
        }
      });
      child.once('error', () => {
        if (ownedBackendChild === child) {
          ownedBackendChild = null;
          ownedBackendPid = null;
        }
      });
    }
  } catch (e) {
    lastBackendLaunchAt = 0;
    console.error('Failed to start backend:', e);
  }

  // Wait until backend is ready; if not, warn user about port conflict
  const ready = await waitForBackendReady(port, 45000);
  if (!ready) {
    const open = await isPortOpen(port);
    if (open) {
      if (!global.hasShownBackendErrorDialog) {
        global.hasShownBackendErrorDialog = true;
        dialog.showErrorBox('พอร์ต 5001 ถูกใช้งาน', 'มีบริการอื่นใช้พอร์ต 5001 อยู่ ทำให้แบ็กเอนด์เริ่มไม่ได้ กรุณาปิดบริการนั้นแล้วเปิดโปรแกรมใหม่');
      }
    } else {
      if (!global.hasShownBackendErrorDialog) {
        global.hasShownBackendErrorDialog = true;
        dialog.showErrorBox('เริ่มแบ็กเอนด์ไม่สำเร็จ', 'ไม่สามารถเริ่ม CNC Costify AI Backend ได้ โปรดตรวจสอบสิทธิ์การใช้งานไฟล์และโปรแกรมป้องกันไวรัส/Firewall');
      }
    }
  }
  return ready;
}

// Helper for logging retries
function logRetry(message) {
  try {
    const logPath = path.join(app.getPath('userData'), 'CNC_Costify_AI_Log.txt');
    const timestamp = new Date().toISOString();
    fs.appendFileSync(logPath, `[${timestamp}] ${message}\n`);
  } catch (_) {}
}

// Verify that packaged Python runtime exists (PyInstaller / embedded Python)
// Implements infinite retry with logging and delay
async function verifyBackendRuntime() {
  try {
    if (!app.isPackaged) return true; // In dev, skip strict check

    const dirs = [
      path.join(process.resourcesPath, 'internal'),
      path.join(process.resourcesPath, '_internal'),
      path.join(process.resourcesPath, 'lib'),
      path.join(process.resourcesPath, 'lib', 'python3.11'),
      path.join(process.resourcesPath, 'lib', 'python3.10')
    ];
    
    // Cross-platform DLL/Shared Lib patterns
    const dllPatterns = [
      /^python3\d+\.dll$/i,       // Windows
      /^libpython3\.\d+\.so$/i,   // Linux
      /^libpython3\.\d+\.dylib$/i // Mac
    ];

    const specificDlls = [
      'python311.dll', 'python310.dll', 'python3.dll',
      'libpython3.11.so', 'libpython3.10.so', 'libpython3.so',
      'libpython3.11.dylib', 'libpython3.10.dylib', 'libpython3.dylib'
    ];

    let attempt = 0;

    while (true) {
      attempt++;
      let found = false;

      for (const dir of dirs) {
        if (found) break;
        try {
          if (!fs.existsSync(dir)) continue;

          // 1. Check specific names
          for (const name of specificDlls) {
            const p = path.join(dir, name);
            try {
              if (fs.existsSync(p)) {
                // Integrity check
                const stats = fs.statSync(p);
                if (stats.size > 0) {
                  found = true;
                  break;
                } else {
                  logRetry(`Integrity check failed: ${name} size is 0`);
                }
              }
            } catch {}
          }
          if (found) break;

          // 2. Generic scan
          try {
            const entries = fs.readdirSync(dir);
            for (const entry of entries) {
              if (dllPatterns.some(regex => regex.test(entry))) {
                const p = path.join(dir, entry);
                const stats = fs.statSync(p);
                if (stats.size > 0) {
                  found = true;
                  break;
                }
              }
            }
          } catch {}
        } catch {}
      }

      if (found) {
        if (attempt > 1) {
          logRetry(`Python runtime DLL found after ${attempt} attempts.`);
        }
        return true;
      }

      // Not found - log and retry
      logRetry(`Attempt ${attempt}: Python runtime DLL not found. Retrying in 1000ms...`);
      await new Promise(resolve => setTimeout(resolve, 1000));
    }
  } catch (_) {
    return true; // Should not happen in infinite loop, but safe fallback
  }
}

// --- Backend auto-restart & backoff monitor ---
const backendMonitor = {
  state: 'starting', // 'starting' | 'online' | 'busy' | 'offline' | 'restarting' | 'backoff'
  attempt: 0,
  maxAttempts: 6,
  nextDelayMs: 0,
  pollTimer: null,
  backoffTimer: null,
  pollInFlight: false,
};

function broadcastBackendState() {
  const payload = {
    state: backendMonitor.state,
    port: 5001,
    attempt: backendMonitor.attempt,
    maxAttempts: backendMonitor.maxAttempts,
    nextDelayMs: backendMonitor.nextDelayMs,
    ts: Date.now(),
  };
  try {
    const wins = BrowserWindow.getAllWindows();
    wins.forEach((w) => {
      try { w.webContents.send('backend-state', payload); } catch {}
    });
  } catch {}
}

function scheduleBackendRestart() {
  // Do not schedule if already waiting or restarting
  if (backendMonitor.state === 'backoff' || backendMonitor.state === 'restarting') return;
  backendMonitor.attempt += 1;
  if (backendMonitor.attempt > backendMonitor.maxAttempts) {
    backendMonitor.state = 'offline';
    backendMonitor.nextDelayMs = 0;
    broadcastBackendState();
    return;
  }
  const base = 2000; // 2s
  const max = 30000; // cap at 30s
  const jitter = Math.floor(Math.random() * 500);
  const delay = Math.min(max, base * Math.pow(2, backendMonitor.attempt - 1)) + jitter;
  backendMonitor.nextDelayMs = delay;
  backendMonitor.state = 'backoff';
  broadcastBackendState();
  if (backendMonitor.backoffTimer) { try { clearTimeout(backendMonitor.backoffTimer); } catch {} }
  backendMonitor.backoffTimer = setTimeout(async () => {
    backendMonitor.backoffTimer = null;
    backendMonitor.state = 'restarting';
    broadcastBackendState();
    let started = false;
    try {
      // The packaged backend is a PyInstaller OneFile EXE. Its Python DLLs are
      // extracted to a temporary _MEI directory only after spawn, so checking
      // for unpacked DLLs under resources before restart can never succeed.
      // Retry the same safe launcher used at startup and let the health poll
      // detect readiness.
      started = !!(await startBackendIfNeeded());
    } catch {}
    if (!started && backendMonitor.state === 'restarting') {
      backendMonitor.state = 'offline';
      broadcastBackendState();
      scheduleBackendRestart();
    }
  }, delay);
}

function initBackendMonitor() {
  // Reset state and start polling loop
  backendMonitor.state = 'starting';
  backendMonitor.attempt = 0;
  backendMonitor.nextDelayMs = 0;
  broadcastBackendState();
  if (backendMonitor.pollTimer) { try { clearInterval(backendMonitor.pollTimer); } catch {} }
  backendMonitor.pollTimer = setInterval(async () => {
    if (backendMonitor.pollInFlight) return;
    backendMonitor.pollInFlight = true;
    try {
      await runBackendMonitorTick();
    } finally {
      backendMonitor.pollInFlight = false;
    }
  }, 3000);
}

async function runBackendMonitorTick() {
    let healthy = false;
    try { healthy = await checkBackendHealth(5001); } catch {}
    if (healthy) {
      if (backendMonitor.state !== 'online') {
        backendMonitor.state = 'online';
        backendMonitor.attempt = 0;
        backendMonitor.nextDelayMs = 0;
        broadcastBackendState();
      }
      return;
    }
    // Port open + health delayed means the existing backend is occupied by a
    // CPU-heavy STEP/XCAF request. Report busy and do not spawn duplicates.
    let portOpen = false;
    try { portOpen = await isPortOpen(5001); } catch {}
    if (portOpen) {
      if (backendMonitor.state !== 'busy') {
        backendMonitor.state = 'busy';
        backendMonitor.nextDelayMs = 0;
        broadcastBackendState();
      }
      return;
    }
    // unhealthy
    if (backendMonitor.state === 'online' || backendMonitor.state === 'busy') {
      // Transition from online -> offline
      backendMonitor.state = 'offline';
      broadcastBackendState();
      scheduleBackendRestart();
      return;
    }
    if (backendMonitor.state === 'starting') {
      // initial start failing, schedule restart
      scheduleBackendRestart();
      return;
    }
    // If stuck offline, keep scheduling as needed
    if (backendMonitor.state === 'offline') {
      scheduleBackendRestart();
    }
}

// Ensure single instance to avoid duplicate windows and dialogs
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', focusAuthorizedWindow);

  // Guard to prevent repeated error dialogs per session
  global.hasShownBackendErrorDialog = false;

  app.whenReady().then(async () => {
    const { createMisumiChromeBridge } = require('./misumiChromeBridge');
    const { extensionId } = require('./misumiExtensionId.json');
    const misumiBridge = createMisumiChromeBridge({extensionId, openChrome: async url => {
      const candidates = [process.env.PROGRAMFILES,process.env['PROGRAMFILES(X86)'],process.env.LOCALAPPDATA].filter(Boolean).map(base=>path.join(base,'Google','Chrome','Application','chrome.exe'));
      const chrome = candidates.find(file=>require('fs').existsSync(file));
      if (!chrome) throw new Error('Chrome not installed');
      const child = require('child_process').spawn(chrome,[url],{detached:true,stdio:'ignore',windowsHide:true});
      child.on('error',()=>{});child.unref();
    }});
    app.once('before-quit',()=>{misumiBridge.close();});
    ipcMain.handle('misumi:lookup', async (event, payload) => {
      const origin = (!app.isPackaged && process.env.APP_URL) || `http://localhost:${process.env.PORT || 5000}/`;
      const { isTrustedPartLibraryEvent } = require('./partLibraryService');
      if (!isTrustedPartLibraryEvent(event, mainWin?.webContents, new URL(origin).origin)) return {status:'unavailable'};
      return misumiBridge.lookup(payload);
    });

    // Register the local-only Part Library before any renderer is created.
    // All database and backup paths stay inside the main process.
    try {
      partLibraryRegistration = registerPartLibraryIpc({
        ipcMain,
        dialog,
        app,
        projectRoot: path.join(__dirname, '..'),
        getTrustedWebContents: () => (mainWin && !mainWin.isDestroyed() ? mainWin.webContents : null),
        getTrustedOrigin: () => {
          const raw = (!app.isPackaged && process.env.APP_URL)
            || `http://localhost:${process.env.PORT || 5000}/`;
          try { return new URL(raw).origin; } catch (_) { return 'http://localhost:5000'; }
        },
      });
    } catch (error) {
      console.error('[part-library] Initialization failed:', error && error.stack ? error.stack : error);
    }

    // Allow microphone access for the renderer (Electron packaged app)
    try {
      session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
        try {
          if (permission === 'media' || permission === 'audioCapture' || permission === 'microphone') {
            return callback(false);
          }
        } catch {}
        return callback(false);
      });
    } catch (_) {}

    // Detect first run for this installed version and force Activation popup
    const userDataDir = app.getPath('userData');
    const prefsPath = path.join(userDataDir, 'prefs.json');
    let postInstall = false;
    try {
      let prefs = {};
      if (fs.existsSync(prefsPath)) {
        try { prefs = JSON.parse(fs.readFileSync(prefsPath, 'utf8')); } catch {}
      }
      const currentVersion = app.getVersion();
      if (!prefs.lastRunVersion || prefs.lastRunVersion !== currentVersion) {
        postInstall = true;
        prefs.lastRunVersion = currentVersion;
        try {
          fs.writeFileSync(prefsPath, JSON.stringify(prefs, null, 2), 'utf8');
        } catch {}
      }
    } catch {}
    // Validate offline license. If invalid, show Activation window instead of quitting.
    let licenseOk = false;
    try {
      const result = licenseManager.validateLicense();
      licenseOk = !!(result && result.ok);
      if (licenseOk && result.status === 'grace') {
        dialog.showMessageBox({
          type: 'warning',
          title: 'สิทธิ์การใช้งานใกล้หมดอายุ',
          message: 'สิทธิ์การใช้งานหมดอายุแล้วและอยู่ในช่วงผ่อนผัน กรุณาต่ออายุเพื่อหลีกเลี่ยงการหยุดใช้งาน',
        }).catch(() => {});
      }
    } catch (e) {
      licenseOk = false;
    }

    // Phase B fallback: if no offline license, try web session (signed in via website).
    // Free user (web session, NO license.dat) → REQUIRES INTERNET. We make a quick
    // /me ping; if it fails we still let the activation window open so user can sign in
    // again or check connection, but main UI won't open.
    let webAuthMode = false; // becomes true only when web session is the auth source
    if (!licenseOk) {
      try {
        const session = webSession.loadSession();
        if (session && session.token) {
          const localHw = (() => { try { return licenseManager.computeHardwareId(); } catch { return null; } })();
          const hwOk = !session.hardware_id || (localHw && session.hardware_id.toLowerCase() === String(localHw).toLowerCase());
          if (hwOk) {
            // Try to verify online — Free user with no internet must be blocked.
            try {
              const me = await webAuth.me();
              if (me && me.ok) {
                licenseOk = true;
                webAuthMode = true;
              } else if (me && me.revoked) {
                console.warn('[main] Web session revoked → clearing.');
                webSession.clearSession();
              } else {
                // Network error / server down — block so Free user knows they need internet.
                console.warn('[main] Web session ping failed (likely offline). Free plan needs internet.');
                dialog.showMessageBox({
                  type: 'warning',
                  title: 'ต้องเชื่อมต่ออินเทอร์เน็ต',
                  message: 'แพ็กเกจ Free ต้องเชื่อมต่ออินเทอร์เน็ตเพื่อตรวจสอบสิทธิ์การใช้งาน\n\nกรุณาตรวจสอบการเชื่อมต่อแล้วเปิดโปรแกรมใหม่',
                }).catch(() => {});
              }
            } catch (e) {
              console.warn('[main] webAuth.me() threw:', e && e.message);
            }
          } else {
            console.warn('[main] Web session HW mismatch — clearing.');
            webSession.clearSession();
          }
        }
      } catch (e) {
        console.warn('[main] web session check failed:', e && e.message);
      }
    }

    // Phase B.5.fix + B.6: report license.dat status to backend so /account
    // reflects the actual access level. Runs at startup (3s delay) and every 5 minutes
    // afterwards while the app is open — keeps web /account in sync if license expires
    // or is added/removed at runtime.
    function _reportLicenseNow() {
      try {
        const lic = licenseManager.validateLicense();
        const sess = webSession.loadSession();
        if (sess && sess.token) {
          webAuth.reportLocalLicense({
            status: (lic && lic.ok) ? lic.status : null,
            expires_at: (lic && lic.ok) ? (lic.expires_at || lic.until || null) : null,
            days_left: (lic && lic.ok && typeof lic.days_left === 'number') ? lic.days_left : null,
          }).catch(() => {});
        }
      } catch (_) {}
    }
    licenseReportDelayTimer = setTimeout(_reportLicenseNow, 3000);
    licenseReportDelayTimer.unref?.();
    licenseReportIntervalTimer = setInterval(_reportLicenseNow, 5 * 60 * 1000);
    licenseReportIntervalTimer.unref?.();

    if (postInstall && !licenseOk) {
      // A fresh Free/Monthly user signs in with the website.  license.dat is
      // only the offline path for Yearly/Lifetime customers.
      dialog.showMessageBox({
        type: 'info',
        title: 'ติดตั้งเสร็จ — เชื่อมบัญชีเพื่อเริ่มใช้งาน',
        message: 'แพ็กเกจ Free ให้สมัครหรือเข้าสู่ระบบด้วยบัญชีเว็บไซต์ได้ทันที ไม่ต้องขอรหัสหรือไฟล์ license.dat\n\nไฟล์ license.dat ใช้เฉพาะแพ็กเกจ Yearly/Lifetime ที่ต้องการใช้งานออฟไลน์',
      }).catch(() => {});
      // Start Express so activation page can still call API if needed
      startExpressServer().catch(() => {});
      createActivationWindow();
    } else if (!licenseOk) {
      // Inform user explicitly to register/activate before use
      dialog.showMessageBox({
        type: 'info',
        title: 'ต้องลงทะเบียนก่อนใช้งาน',
        message: 'แพ็กเกจ Free ให้เข้าสู่ระบบด้วยบัญชีเว็บไซต์ได้ทันที ไม่ต้องขอรหัสหรือไฟล์ license.dat\n\nกรุณาเชื่อมต่ออินเทอร์เน็ตแล้วเข้าสู่ระบบ',
      }).catch(() => {});
      startExpressServer().catch(() => {});
      createActivationWindow();
    } else {
      // Start Python backend (non-blocking — app shows loading state while it starts)
      startBackendIfNeeded().catch(() => {});
      // Start Express server and wait until ready, then open window
      if (await startExpressServer()) {
        createWindow();
        initBackendMonitor();
      }
    }

    // สร้างไอคอนถาดระบบเพื่อให้ผู้ใช้เปิดโปรแกรมเอง
    try {
      const trayIcon = path.join(__dirname, '..', 'assets', 'icons', 'taskbar.ico');
      tray = new Tray(nativeImage.createFromPath(trayIcon));
      tray.setToolTip('CNC Costify AI');
      const menu = Menu.buildFromTemplate([
        { label: 'Open App', click: focusAuthorizedWindow },
        { type: 'separator' },
        { label: 'Quit', click: () => app.quit() }
      ]);
      tray.setContextMenu(menu);
      tray.on('click', focusAuthorizedWindow);
    } catch (_) {}

    // ไม่เปิดหน้าต่างอัตโนมัติเมื่อแอปถูก activate (เช่น คลิก Dock/Taskbar)
    app.on('activate', function () {
      // intentionally no-op to avoid auto-opening
    });
  });
}

app.on('window-all-closed', function () {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  if (backendMonitor.pollTimer) { try { clearInterval(backendMonitor.pollTimer); } catch (_) {} backendMonitor.pollTimer = null; }
  if (backendMonitor.backoffTimer) { try { clearTimeout(backendMonitor.backoffTimer); } catch (_) {} backendMonitor.backoffTimer = null; }
  if (webSessionMonitorTimer) { try { clearInterval(webSessionMonitorTimer); } catch (_) {} webSessionMonitorTimer = null; }
  if (licenseReportDelayTimer) { try { clearTimeout(licenseReportDelayTimer); } catch (_) {} licenseReportDelayTimer = null; }
  if (licenseReportIntervalTimer) { try { clearInterval(licenseReportIntervalTimer); } catch (_) {} licenseReportIntervalTimer = null; }
  stopOwnedBackendProcess();
  if (partLibraryRegistration) {
    try { partLibraryRegistration.unregister(); } catch (_) {}
    partLibraryRegistration = null;
  }
});

// IPC: Save to Excel
try {
  const ExcelJS = require('exceljs');
  ipcMain.handle('save-to-excel', async (event, payload = {}) => {
    const { filePath, headers, row, thumbnailHeader, thumbnail, sheetSessionId } = payload;
    if (!filePath || !Array.isArray(headers) || !Array.isArray(row)) {
      return { ok: false, error: 'Invalid payload' };
    }
    return serializeExcelFileWrite(filePath, async () => {
      try {
      // Ensure directory exists
      const dir = path.dirname(filePath);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

      const workbook = new ExcelJS.Workbook();
      if (fs.existsSync(filePath)) {
        await workbook.xlsx.readFile(filePath);
      }
      const { sheet, sheetName, orphanMappingsRepaired } = resolveMainExcelSessionSheet(workbook, sheetSessionId);

      appendMainExcelRow({
        workbook,
        sheet,
        headers,
        row,
        thumbnailHeader,
        thumbnail,
        thumbnailProvided: Object.prototype.hasOwnProperty.call(payload, 'thumbnail')
      });

      await writeExcelWorkbookSafely(workbook, filePath, {
        createRecoverySnapshot: orphanMappingsRepaired > 0
      });
      return { ok: true, sheetName };
      } catch (err) {
        console.error('Failed to save to Excel:', err);
        if (err && err.code === 'INVALID_EXCEL_SESSION') {
          return {
            ok: false,
            error: 'INVALID_EXCEL_SESSION',
            message: 'Invalid Excel session.'
          };
        }
        if (err && err.code === 'SESSION_MANIFEST_CONFLICT') {
          return {
            ok: false,
            error: 'SESSION_MANIFEST_CONFLICT',
            message: 'Excel quote-session data is inconsistent. Please use another workbook or restore a valid backup.'
          };
        }
        const message = String(err && err.message ? err.message : err);
        if (['EBUSY', 'EPERM', 'EACCES'].includes(err && err.code)
            || /EBUSY|EPERM|EACCES|resource busy|locked|permission denied/i.test(message)) {
          return {
            ok: false,
            error: 'FILE_BUSY',
            message: 'Excel file is open. Please close it and try again.'
          };
        }
        return { ok: false, error: String(err) };
      }
    });
  });
} catch (e) {
  console.error('exceljs not available:', e);
}

// IPC: Activation helpers
ipcMain.handle('compute-hardware-id', async () => {
  try {
    const id = licenseManager.computeHardwareId();
    return { ok: !!id, hardware_id: id || null };
  } catch (e) {
    return { ok: false, error: String(e) };
  }
});

ipcMain.handle('validate-license', async () => {
  try {
    const res = licenseManager.validateLicense();
    return res;
  } catch (e) {
    return { ok: false, error: String(e) };
  }
});

ipcMain.handle('get-license-path', async () => {
  try {
    const p = licenseManager.getLoadedLicensePath();
    return { ok: true, path: p };
  } catch (e) {
    return { ok: false, error: String(e) };
  }
});

ipcMain.handle('import-license', async (event, { license, target }) => {
  try {
    if (!license || typeof license !== 'object') {
      return { ok: false, error: 'Invalid license JSON' };
    }
    const targets = licenseManager.readLicensePaths();
    let dest = null;
    if (target === 'programData') dest = targets[0];
    else if (target === 'userData') dest = targets[1];
    else if (target === 'cwd') dest = targets[2];
    else dest = targets[1];

    const dir = path.dirname(dest);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(dest, JSON.stringify(license, null, 2), 'utf8');
    return { ok: true, path: dest };
  } catch (e) {
    return { ok: false, error: String(e) };
  }
});

ipcMain.handle('launch-main-window', async () => {
  try {
    // Accept EITHER offline license.dat OR web-session (Phase B)
    let authOk = false;
    let authMethod = null;
    let authError = null;
    let verifiedSessionIdentity = null;

    const res = licenseManager.validateLicense();
    if (res && res.ok) { authOk = true; authMethod = 'license.dat'; }
    else { authError = res && res.error ? res.error : 'unknown'; }

    if (!authOk) {
      try {
        const session = webSession.loadSession();
        if (session && session.token) {
          const localHw = (() => { try { return licenseManager.computeHardwareId(); } catch { return null; } })();
          const hwOk = !session.hardware_id || (localHw && session.hardware_id.toLowerCase() === String(localHw).toLowerCase());
          if (hwOk) {
            // Free/Monthly are website-backed plans, so a cached token alone
            // must never unlock the app while offline or after revocation.
            const checkingIdentity = currentSessionIdentity();
            const me = await webAuth.me();
            if (currentSessionIdentity() !== checkingIdentity) return { ok: false, error: 'session_changed' };
            if (me && me.ok) {
              authOk = true;
              authMethod = 'web-session';
              verifiedSessionIdentity = checkingIdentity;
            } else {
              authError = (me && me.revoked) ? 'web_session_revoked' : 'website_connection_required';
              if (me && me.revoked) webSession.clearSession();
            }
          } else { authError = 'web_session_hw_mismatch'; }
        }
      } catch (_) {}
    }

    if (!authOk) {
      dialog.showErrorBox('ยังไม่สามารถเปิดโปรแกรมได้', `แพ็กเกจ Free ให้เข้าสู่ระบบด้วยบัญชีเว็บไซต์และต้องเชื่อมต่ออินเทอร์เน็ต ไม่ต้องใช้ไฟล์ license.dat\n\nไฟล์ license.dat ใช้เฉพาะแพ็กเกจออฟไลน์ Yearly/Lifetime\n\nเหตุผล: ${authError || 'unknown'}`);
      return { ok: false };
    }

    console.log('[main] Launch authorized via:', authMethod);
    startBackendIfNeeded().catch(() => {});
    if (!(await startExpressServer())) {
      return { ok: false, error: 'desktop_server_port_unavailable' };
    }
    if (authMethod === 'web-session' && currentSessionIdentity() !== verifiedSessionIdentity) {
      return { ok: false, error: 'session_changed' };
    }
    if (activationWin) {
      activationWin.close();
    }
    createWindow();
    initBackendMonitor();
    return { ok: true, auth_method: authMethod };
  } catch (e) {
    dialog.showErrorBox('เปิดโปรแกรมล้มเหลว', String(e));
    return { ok: false, error: String(e) };
  }
});

// IPC: Open in Explorer
ipcMain.handle('open-in-explorer', async (event, { filePath }) => {
  try {
      if (filePath) {
      shell.showItemInFolder(filePath);
      return { ok: true };
    }
    return { ok: false, error: 'No filePath' };
  } catch (err) {
    console.error('Failed to open in explorer:', err);
    return { ok: false, error: String(err) };
  }
});

// IPC: Open file directly
ipcMain.handle('open-file', async (event, { filePath }) => {
  try {
    if (filePath) {
      const result = await shell.openPath(filePath);
      if (result) {
        // shell.openPath returns an error string on failure, empty string on success
        return { ok: false, error: result };
      }
      return { ok: true };
    }
    return { ok: false, error: 'No filePath' };
  } catch (err) {
    console.error('Failed to open file:', err);
    return { ok: false, error: String(err) };
  }
});

// IPC: Choose Excel Path
ipcMain.handle('get-default-excel-path', async () => ({
  ok: true,
  filePath: path.join(app.getPath('documents'), 'CNC Costify AI', 'Costify Data.xlsx')
}));

ipcMain.handle('choose-excel-path', async () => {
  const result = await dialog.showSaveDialog({
    title: 'เลือกไฟล์ Excel',
    defaultPath: path.join(app.getPath('documents'), 'CNC Costify AI', 'Costify Data.xlsx'),
    filters: [{ name: 'Excel', extensions: ['xlsx'] }]
  });
  return { canceled: result.canceled, filePath: result.filePath || null };
});

// Microphone diagnostics and elevated PowerShell driver-update IPC handlers
// were intentionally removed; preload.js returns disabled stubs.
ipcMain.handle('copy-to-clipboard', (event, text) => {
  if (typeof text !== 'string' || text.length > 2_000_000) return { ok: false, error: 'INVALID_CLIPBOARD_TEXT' };
  clipboard.writeText(text);
  return { ok: true };
});
ipcMain.handle('copy-rich-to-clipboard', (event, payload = {}) => {
  try {
    clipboard.write(prepareRichClipboard(payload, nativeImage));
    const formats = clipboard.availableFormats();
    return { ok: formats.some(format => /png|bitmap|dib/i.test(format)), formats };
  } catch (error) {
    return { ok: false, error: String(error) };
  }
});

// ─── Web Login (Phase B) ────────────────────────────────────────────────
// Optional alternative to license.dat. Existing offline license flow is unchanged.

// Track in-flight sign-in so we can cancel + avoid races.
let _webSignInState = null; // { code, abort: AbortController }

ipcMain.handle('web-auth:get-session', async () => {
  try {
    const s = webSession.loadSession();
    return { ok: true, session: s };
  } catch (e) { return { ok: false, error: String(e) }; }
});

// Start: returns { code, authorizeUrl, expiresIn, hardware_id } and begins polling.
// Renderer receives 'web-auth:status' events for progress.
ipcMain.handle('web-auth:sign-in-start', async (event, { locale } = {}) => {
  try {
    if (_webSignInState) {
      try { _webSignInState.abort.abort(); } catch {}
      _webSignInState = null;
    }
    const start = await webAuth.signInStart(locale || 'th');
    webAuth.openAuthorizeUrl(start.authorizeUrl);

    const ctrl = new AbortController();
    _webSignInState = { code: start.code, abort: ctrl };

    // Fire-and-forget polling; events go back to renderer.
    (async () => {
      const sender = event.sender;
      const send = (payload) => { try { sender.send('web-auth:status', payload); } catch {} };
      send({ status: 'pending', code: start.code });
      const result = await webAuth.signInPollLoop(start.code, { signal: ctrl.signal });
      if (result.status === 'authorized') {
        webSession.saveSession({
          token: result.token,
          user: result.user,
          hardware_id: start.hardware_id,
        });
        send({ status: 'authorized', user: result.user, hardware_id: start.hardware_id });
        // Best-effort: report local license.dat status so /account reflects reality.
        try {
          const lic = licenseManager.validateLicense();
          if (lic && lic.ok) {
            await webAuth.reportLocalLicense({
              status: lic.status,
              expires_at: lic.expires_at || lic.until || null,
              days_left: typeof lic.days_left === 'number' ? lic.days_left : null,
            });
          } else {
            // No valid license.dat — clear any prior reported status
            await webAuth.reportLocalLicense({ status: null });
          }
        } catch (_) {}
      } else {
        send({ status: result.status || 'error', error: result.error || null });
      }
      if (_webSignInState && _webSignInState.code === start.code) _webSignInState = null;
    })().catch((e) => {
      console.error('[web-auth] poll loop crashed:', e);
    });

    return { ok: true, code: start.code, authorize_url: start.authorizeUrl, expires_in: start.expiresIn, hardware_id: start.hardware_id };
  } catch (e) {
    return { ok: false, error: String(e && e.message || e) };
  }
});

ipcMain.handle('web-auth:sign-in-cancel', async () => {
  try {
    if (_webSignInState) {
      try { _webSignInState.abort.abort(); } catch {}
      _webSignInState = null;
    }
    return { ok: true };
  } catch (e) { return { ok: false, error: String(e) }; }
});

ipcMain.handle('web-auth:sign-out', async () => {
  try {
    const ok = webAuth.signOut();
    const offline = (() => { try { return licenseManager.validateLicense(); } catch (_) { return null; } })();
    if (!offline?.ok && mainWin && !mainWin.isDestroyed()) {
      sessionSuspended = true;
      mainWin.hide();
      createActivationWindow();
    }
    return { ok };
  } catch (e) { return { ok: false, error: String(e) }; }
});

// Refresh user info / plan / quota from server.
ipcMain.handle('web-auth:me', async () => {
  try { return await webAuth.me(); } catch (e) { return { ok: false, error: String(e) }; }
});

// Pre-flight quota check (Free uses a calendar-month window; Monthly remains daily).
ipcMain.handle('web-auth:quota-check', async (event, { requested = 1, fileType = null } = {}) => {
  try { return await webAuth.quotaCheck(requested, fileType); } catch (e) { return { ok: false, error: String(e) }; }
});

// Post-success usage log (call once per file successfully processed).
ipcMain.handle('web-auth:quota-log', async (event, payload = {}) => {
  try { return await webAuth.quotaLog(payload); } catch (e) { return { ok: false, error: String(e) }; }
});

// V5.9: AI Proxy — Monthly+ plan users route analysis/chat through company keys.
ipcMain.handle('web-auth:ai-proxy-analyze', async (event, payload = {}) => {
  try { return await webAuth.aiProxyAnalyze(payload); } catch (e) { return { ok: false, error: String(e) }; }
});
ipcMain.handle('web-auth:ai-proxy-chat', async (event, payload = {}) => {
  try { return await webAuth.aiProxyChat(payload); } catch (e) { return { ok: false, error: String(e) }; }
});

// Open URL in user's default browser (used for /upgrade etc.)
ipcMain.handle('web-auth:open-url', async (event, { url } = {}) => {
  try {
    if (!url || typeof url !== 'string') return { ok: false, error: 'missing_url' };
    // Allow only https://(www.)cnccostify.cloud/* or api.cnccostify.cloud/* or cnc-costify://
    const allow = /^(https:\/\/(www\.|api\.)?cnccostify\.cloud\/|cnc-costify:\/\/)/i;
    if (!allow.test(url)) return { ok: false, error: 'url_not_allowed' };
    await shell.openExternal(url);
    return { ok: true };
  } catch (e) { return { ok: false, error: String(e) }; }
});
