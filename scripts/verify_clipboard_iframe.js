'use strict';

// Real isolated Electron renderer/preload/IPC iframe smoke. Only the native clipboard
// transport is substituted, preserving every existing user clipboard format.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const projectRoot = path.resolve(__dirname, '..');

if (!process.versions.electron) {
    const { spawn } = require('node:child_process');
    const temporaryProfile = fs.mkdtempSync(path.join(os.tmpdir(), 'cnc-clipboard-smoke-'));
    const env = { ...process.env, CNC_CLIPBOARD_SMOKE_DATA: temporaryProfile };
    delete env.ELECTRON_RUN_AS_NODE;
    const child = spawn(require('electron'), [__filename], { cwd: projectRoot, env, stdio: 'inherit', windowsHide: true });
    const timeout = setTimeout(() => child.kill(), 45000);
    child.once('error', error => { console.error(error.message); process.exitCode = 1; });
    child.once('exit', code => {
        clearTimeout(timeout);
        // The generated target must be a direct child of the OS temporary folder.
        const target = path.resolve(temporaryProfile);
        if (path.dirname(target) === path.resolve(os.tmpdir()) && path.basename(target).startsWith('cnc-clipboard-smoke-')) {
            try { fs.rmSync(target, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
            catch (_) { console.warn('Temporary smoke profile remains:', target); }
        }
        process.exitCode = code === 0 ? 0 : 1;
    });
} else {
    const { app, BrowserWindow, ipcMain: rawIpcMain, nativeImage } = require('electron');
    const http = require('node:http');
    const vm = require('node:vm');
    const { isTrustedRenderer } = require('../electron/rendererTrust');
    const temporaryProfile = process.env.CNC_CLIPBOARD_SMOKE_DATA;
    assert.ok(temporaryProfile && path.basename(temporaryProfile).startsWith('cnc-clipboard-smoke-'));
    app.setPath('userData', temporaryProfile);
    app.setPath('sessionData', path.join(temporaryProfile, 'session'));
    app.commandLine.appendSwitch('disable-gpu');

    function section(source, from, to) {
        const start = source.indexOf(from), end = source.indexOf(to, start + from.length);
        assert.ok(start >= 0 && end > start, `Missing source markers: ${from}`);
        return source.slice(start, end);
    }
    const serve = () => new Promise(resolve => {
        const server = http.createServer((req, res) => {
            res.setHeader('Content-Type', 'text/html; charset=utf-8');
            res.setHeader('Permissions-Policy', 'clipboard-write=(), clipboard-read=()');
            res.end(req.url === '/frame' ? '<!doctype html><title>Clipboard iframe smoke</title><button>Copy</button>'
                : '<!doctype html><title>Clipboard smoke host</title><iframe src="/frame"></iframe>');
        });
        server.listen(0, '127.0.0.1', () => resolve(server));
    });
    const originOf = server => `http://127.0.0.1:${server.address().port}`;
    const servers = [], windows = [];
    async function run() {
        await app.whenReady();
        const trusted = await serve(), untrusted = await serve();
        servers.push(trusted, untrusted);
        const origin = originOf(trusted);
        const mainWin = new BrowserWindow({ show:false, webPreferences:{
            preload:path.join(projectRoot, 'electron', 'preload.js'),
            backgroundThrottling:false,
        }});
        windows.push(mainWin);
        const writes = [];
        const richWrites = [];
        const mainSource = fs.readFileSync(path.join(projectRoot, 'electron', 'main.js'), 'utf8');
        const context = vm.createContext({
            rawIpcMain, isTrustedRenderer, mainWin, activationWin:null,
            applicationUrl:()=>origin, path, __dirname:path.join(projectRoot, 'electron'),
            nativeImage, prepareRichClipboard:require('../lib/richClipboard').prepareRichClipboard,
            clipboard:{writeText:text=>writes.push(text),write:value=>richWrites.push(value),availableFormats:()=>['image/png','text/plain','text/html']},
        });
        vm.runInContext(section(mainSource, 'const ipcMain = {', "const { registerPartLibraryIpc }")
            + section(mainSource, "ipcMain.handle('copy-to-clipboard'", '// ─── Web Login'), context);
        await mainWin.loadURL(origin);
        const frame = mainWin.webContents.mainFrame.frames.find(item => item.url === `${origin}/frame`);
        assert.ok(frame, 'same-origin result iframe should exist');
        const pdfSource = fs.readFileSync(path.join(projectRoot, 'PDF_JPG_Costify.html'), 'utf8');
        const clipboardHelper = section(pdfSource, 'async function writePdfQuoteClipboard(text)', '// ─── App');
        const quote = 'ชื่อชิ้นงาน: TEST-CLIPBOARD\n\nCNC สุทธิหลังส่วนลด: 4,320.00 บาท';
        const result = await frame.executeJavaScript(`(async()=>{
            ${clipboardHelper}
            let browserError='';
            try { await navigator.clipboard.writeText('SHOULD-NOT-REACH-SYSTEM-CLIPBOARD'); }
            catch(error) { browserError=String(error.name)+': '+error.message; }
            if(!browserError) throw new Error('Browser clipboard policy was not denied');
            await writePdfQuoteClipboard(${JSON.stringify(quote)});
            return {browserError,iframeApi:typeof window.api,parentApi:typeof window.parent.api?.copyToClipboard};
        })()`, true);
        assert.match(result.browserError,/NotAllowedError|permission|denied/i);
        assert.equal(result.iframeApi,'undefined','production-style iframe should use the parent bridge');
        assert.equal(result.parentApi,'function');
        assert.deepEqual(writes,[quote]);
        const quoteHelper = fs.readFileSync(path.join(projectRoot,'vendor','cnc-quote-clipboard.js'),'utf8');
        const richResult = await frame.executeJavaScript(`(async()=>{
            ${clipboardHelper}
            ${quoteHelper}
            const drawing = document.createElement('canvas'); drawing.width=900; drawing.height=450;
            const pen=drawing.getContext('2d'); pen.fillStyle='#fff'; pen.fillRect(0,0,900,450);
            pen.strokeStyle='#334155'; pen.lineWidth=4; pen.strokeRect(150,100,600,250);
            for(const x of [220,680]) {pen.beginPath();pen.arc(x,225,28,0,Math.PI*2);pen.stroke();}
            pen.fillStyle='#0f172a';pen.font='28px Arial';pen.fillText('TEST PART - clipboard verification',180,405);
            const localBlob = URL.createObjectURL(await new Promise(resolve => drawing.toBlob(resolve,'image/png')));
            const payload = await window.CncQuoteClipboard.buildPayload(${JSON.stringify(quote)},localBlob);
            const changed = await window.CncQuoteClipboard.buildPayload('แก้ไขข้อความแล้ว <ราคา> & \\"รายละเอียด\\"\\n'.repeat(300),localBlob);
            if(changed.imageDataUrl !== payload.imageDataUrl) throw new Error('Quote text changed the drawing PNG');
            URL.revokeObjectURL(localBlob);
            const editor = document.createElement('div'); editor.contentEditable = 'true'; editor.innerHTML = payload.html;
            document.body.appendChild(editor);
            if(editor.querySelectorAll('img').length !== 1 || editor.querySelector('pre').textContent !== payload.text) throw new Error('Image and editable quote text were not separate');
            const edited = 'ข้อความเสนอราคาที่แก้ไขได้'; editor.querySelector('pre').textContent = edited;
            if(editor.querySelector('pre').textContent !== edited || editor.querySelector('img').src !== payload.imageDataUrl) throw new Error('Editing quote text changed the image');
            await writePdfQuoteRichClipboard(payload);
            return {hasImage:payload.imageDataUrl.startsWith('data:image/png;base64,'),text:payload.text,html:payload.html,imageIndependentOfQuote:true,quoteEditable:true};
        })()`,true);
        assert.equal(richResult.hasImage,true); assert.equal(richResult.text,quote);
        assert.equal(richWrites.length,1); assert.equal(richWrites[0].text,quote);
        assert.ok(richWrites[0].html.includes('Drawing'));
        assert.ok(!richWrites[0].html.includes('src="blob:'),'clipboard HTML must embed portable image data');
        assert.equal(richWrites[0].image.getSize().width,936);
        assert.equal(richWrites[0].image.getSize().height,468,'PNG contains only the original drawing aspect ratio');
        assert.equal(richResult.imageIndependentOfQuote,true);
        assert.equal(richResult.quoteEditable,true);
        fs.mkdirSync(path.join(projectRoot,'output','playwright'),{recursive:true});
        fs.writeFileSync(path.join(projectRoot,'output','playwright','v597-copy-drawing-only.png'),richWrites[0].image.toPNG());
        const invalid = await mainWin.webContents.executeJavaScript('window.api.copyToClipboard({not:"text"})');
        assert.equal(invalid.ok,false); assert.equal(invalid.error,'INVALID_CLIPBOARD_TEXT');
        await mainWin.loadURL(originOf(untrusted));
        const denied = await mainWin.webContents.executeJavaScript('(async()=>{try{await window.api.copyToClipboard("blocked");return "ALLOWED";}catch(error){return error.message;}})()');
        assert.match(denied,/UNTRUSTED_RENDERER/); assert.equal(writes.length,1);
        console.log(JSON.stringify({ok:true,realElectron:process.versions.electron,
            browserPermissionDenied:true,sameOriginIframeParentIpc:true,invalidPayloadRejected:true,
            unknownOriginRejected:true,richImageAndText:true,imageIndependentOfQuote:true,quoteEditable:true,pngSize:richWrites[0].image.getSize(),
            clipboardTransport:'in-memory; system clipboard unchanged'},null,2));
    }
    run().then(()=>finish(0),error=>{console.error(error);finish(1);});
    function finish(code) {
        rawIpcMain.removeHandler('copy-to-clipboard');
        rawIpcMain.removeHandler('copy-rich-to-clipboard');
        windows.forEach(win=>{if(!win.isDestroyed())win.destroy();});
        servers.forEach(server=>server.close());
        app.exit(code);
    }
}
