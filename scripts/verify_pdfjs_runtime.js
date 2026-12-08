'use strict';

// Isolated Electron integration check: local fixture/assets only, hidden window,
// fresh disposable profile, no app backend, user files, clipboard or AI calls.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const projectRoot = path.resolve(__dirname, '..');

if (!process.versions.electron) {
    const { spawn } = require('node:child_process');
    const temporaryProfile = fs.mkdtempSync(path.join(os.tmpdir(), 'cnc-pdfjs-runtime-'));
    const env = { ...process.env, CNC_PDFJS_RUNTIME_PROFILE: temporaryProfile };
    delete env.ELECTRON_RUN_AS_NODE;
    const child = spawn(require('electron'), [__filename], { cwd: projectRoot, env, stdio: 'inherit', windowsHide: true });
    const timeout = setTimeout(() => child.kill(), 45000);
    child.once('error', error => { console.error(error); process.exitCode = 1; });
    child.once('close', code => {
        clearTimeout(timeout);
        const target = path.resolve(temporaryProfile);
        if (path.dirname(target) === path.resolve(os.tmpdir()) && path.basename(target).startsWith('cnc-pdfjs-runtime-')) {
            try { fs.rmSync(target, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
            catch (error) { console.warn('Temporary test profile remains:', target, error.message); process.exitCode = 1; }
        }
        if (code !== 0) process.exitCode = 1;
    });
} else {
    const { app, BrowserWindow } = require('electron');
    const http = require('node:http');
    const temporaryProfile = path.resolve(process.env.CNC_PDFJS_RUNTIME_PROFILE || '');
    assert.equal(path.dirname(temporaryProfile), path.resolve(os.tmpdir()));
    assert.ok(path.basename(temporaryProfile).startsWith('cnc-pdfjs-runtime-'));
    app.setPath('userData', temporaryProfile);
    app.setPath('sessionData', path.join(temporaryProfile, 'session'));
    app.disableHardwareAcceleration();
    let server, window;
    const remoteRequests = [];
    const timeout = setTimeout(() => { console.error('PDF.js runtime check timed out'); finish(1); }, 35000);

    function section(source, from, to) {
        const start = source.indexOf(from), end = source.indexOf(to, start + from.length);
        assert.ok(start >= 0 && end > start, `Missing source section ${from}`);
        return source.slice(start, end);
    }
    function fixturePdf() {
        const content = 'BT /F1 18 Tf 40 750 Td (CNC PDFJS RUNTIME TEST) Tj ET\n0 0 0 rg 40 600 120 40 re f';
        const objects = [
            '<< /Type /Catalog /Pages 2 0 R >>',
            '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
            '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
            '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
            `<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`,
        ];
        let output = '%PDF-1.4\n'; const offsets = [];
        objects.forEach((object, index) => { offsets.push(Buffer.byteLength(output)); output += `${index + 1} 0 obj\n${object}\nendobj\n`; });
        const xref = Buffer.byteLength(output);
        output += `xref\n0 6\n0000000000 65535 f \n`;
        offsets.forEach(offset => { output += `${String(offset).padStart(10, '0')} 00000 n \n`; });
        output += `trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
        return Buffer.from(output);
    }
    async function run() {
        await app.whenReady();
        const fixture = fixturePdf(), vendorRoot = path.join(projectRoot, 'vendor');
        server = http.createServer((req, res) => {
            const pathname = new URL(req.url, 'http://localhost').pathname;
            if (pathname === '/fixture.pdf') { res.setHeader('Content-Type', 'application/pdf'); res.end(fixture); return; }
            if (pathname.startsWith('/vendor/')) {
                const file = path.resolve(projectRoot, `.${decodeURIComponent(pathname)}`);
                if (!file.startsWith(vendorRoot + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
                    res.writeHead(404); res.end(); return;
                }
                const extension = path.extname(file);
                res.setHeader('Content-Type', ['.mjs', '.js'].includes(extension) ? 'text/javascript' : extension === '.wasm' ? 'application/wasm' : 'application/octet-stream');
                fs.createReadStream(file).pipe(res); return;
            }
            res.setHeader('Content-Type', 'text/html; charset=utf-8');
            if (pathname === '/frame') res.end('<!doctype html><title>PDF iframe</title><script src="/vendor/cnc-pdfjs-loader.js"></script><script src="/vendor/cnc-preview-queue.js"></script><script src="/vendor/cnc-quote-snapshot.js"></script>');
            else if (pathname === '/') res.end('<!doctype html><title>PDF runtime host</title><iframe src="/frame"></iframe>');
            else { res.writeHead(404); res.end(); }
        });
        await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
        const origin = `http://127.0.0.1:${server.address().port}`;
        window = new BrowserWindow({ show: false, webPreferences: {
            contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false,
        } });
        window.webContents.session.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (details, callback) => {
            const allowed = new URL(details.url).origin === origin;
            if (!allowed) remoteRequests.push(details.url);
            callback({ cancel: !allowed });
        });
        await window.loadURL(origin);
        const frame = window.webContents.mainFrame.frames.find(item => item.url === `${origin}/frame`);
        assert.ok(frame, 'same-origin PDF iframe must load');
        const source = fs.readFileSync(path.join(projectRoot, 'PDF_JPG_Costify.html'), 'utf8');
        const previewHelper = section(source, 'async function _pdfFileToDisplayPreview(', '/** Pre-warm');
        const excelHelper = section(source, 'async function _pdfFileToExcelThumbnail(', 'async function _buildPdfExcelThumbnails(');
        const assemblySource = fs.readFileSync(path.join(projectRoot, 'Assembly_File.html'), 'utf8');
        const assemblyLifecycle = section(assemblySource, 'const assemblyPdfTasks=new Set();', 'function visualLines(page)');
        const assemblyRendering = section(assemblySource, 'async function renderPageJpeg(row)', 'const BOM_ROW_ITEM_SCHEMA=');
        const result = await frame.executeJavaScript(`(async () => {
            const DRAWING_PREVIEW_MAX_PX = 760, EXCEL_THUMBNAIL_SOURCE_MAX_PX = 360;
            ${previewHelper}
            ${excelHelper}
            if (!window.CncPdfReady || typeof window.CncPdfReady.then !== 'function') throw new Error('Iframe loader missing');
            const library = await window.CncPdfReady;
            const bytes = await (await fetch('/fixture.pdf')).arrayBuffer();
            const loading = library.getDocument({ data: new Uint8Array(bytes.slice(0)), isEvalSupported: false });
            let darkPixels = 0, text = '';
            try {
                const doc = await loading.promise, page = await doc.getPage(1);
                text = (await page.getTextContent()).items.map(item => item.str).join(' ');
                const viewport = page.getViewport({ scale: 1 });
                const canvas = document.createElement('canvas');
                canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
                const context = canvas.getContext('2d');
                await page.render({ canvasContext: context, viewport }).promise;
                const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
                for (let i = 0; i < pixels.length; i += 4) if (pixels[i + 3] && pixels[i] < 200 && pixels[i + 1] < 200 && pixels[i + 2] < 200) darkPixels++;
                page.cleanup(); canvas.width = 0; canvas.height = 0;
            } finally { await loading.destroy(); }
            const file = { name: 'synthetic.pdf', arrayBuffer: async () => bytes.slice(0) };
            const queue = window.CncPreviewQueue.createQueue({ concurrency: 2 });
            let active = 0, peak = 0;
            const jobs = Array.from({ length: 6 }, (_, id) => queue.enqueue(id, async signal => {
                active++; peak = Math.max(peak, active);
                try { return await _pdfFileToDisplayPreview(file, 1, { signal }); } finally { active--; }
            }));
            const removed = queue.enqueue('removed', signal => _pdfFileToDisplayPreview(file, 1, { signal }));
            queue.cancel('removed');
            const previews = await Promise.all(jobs), removedResult = await removed;
            queue.dispose();
            const thumbnail = await _pdfFileToExcelThumbnail(file);
            const quote = window.CncQuoteSnapshot.fromPdf({ qty: 2, priceEa: 123.45, totalCost: 246.9, pricingValid: true });
            const state = { pdfDocs: [], pdfFiles: [file] }, aiPageImageCache = new Map();
            const AI_PIPELINE_VERSION = 'runtime-test', AI_PAGE_CACHE_LIMIT = 8;
            const setStatus = () => {}, parseBomRows = () => [];
            ${assemblyLifecycle}
            ${assemblyRendering}
            const parsed = await parsePdfs([file]);
            await replaceAssemblyPdfDocuments(parsed.docs);
            const assemblyText = parsed.pages[0].text;
            const assemblyImage = await renderPageJpeg({ pdfFileIndex: 0, page: 1, partNo: 'TEST-PART' });
            const retainedTasks = assemblyPdfTasks.size;
            await closeAssemblyPdfResources();
            return { version: library.version, iframeReady: window.pdfjsLib === library, text, darkPixels,
                peak, successfulPreviews: previews.filter(item => item.status === 'fulfilled' && /^data:image\\/jpeg;base64,/.test(item.value)).length,
                removedStatus: removedResult.status, thumbnailReady: !!thumbnail?.dataUrl,
                quoteTotal: quote.totalPrice, frozenSnapshot: Object.isFrozen(quote),
                assemblyText, assemblyImageReady: assemblyImage.length > 1000, retainedTasks,
                disposedTasks: assemblyPdfTasks.size, disposedDocuments: state.pdfDocs.length };
        })()`);
        assert.equal(result.version, require('pdfjs-dist/package.json').version);
        assert.equal(result.iframeReady, true);
        assert.match(result.text, /CNC PDFJS RUNTIME TEST/);
        assert.ok(result.darkPixels > 1000, 'actual rendered canvas must not be blank');
        assert.equal(result.peak, 2);
        assert.equal(result.successfulPreviews, 6);
        assert.equal(result.removedStatus, 'cancelled');
        assert.equal(result.thumbnailReady, true);
        assert.equal(result.quoteTotal, 246.9);
        assert.equal(result.frozenSnapshot, true);
        assert.match(result.assemblyText, /CNC PDFJS RUNTIME TEST/);
        assert.equal(result.assemblyImageReady, true);
        assert.equal(result.retainedTasks, 1);
        assert.equal(result.disposedTasks, 0);
        assert.equal(result.disposedDocuments, 0);
        assert.deepEqual(remoteRequests, []);
        console.log(JSON.stringify({ ok: true, electron: process.versions.electron, ...result, remoteRequests: 0, userProfile: 'untouched' }, null, 2));
    }
    function finish(code) {
        clearTimeout(timeout);
        if (window && !window.isDestroyed()) window.destroy();
        if (server) { server.closeAllConnections(); server.close(); }
        app.exit(code);
    }
    run().then(() => finish(0), error => { console.error(error); finish(1); });
}
