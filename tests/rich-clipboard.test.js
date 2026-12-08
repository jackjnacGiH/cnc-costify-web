'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { prepareRichClipboard } = require('../lib/richClipboard');
const helper = require('../vendor/cnc-quote-clipboard');
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a5y0AAAAASUVORK5CYII=', 'base64');
const payload = (image = png) => ({ text:'ชื่อชิ้นงาน: Test\nราคาชิ้นงาน: 520.00 บาท/Ea.', html:'<div>Test</div>', imageDataUrl:`data:image/png;base64,${image.toString('base64')}` });

test('rich clipboard keeps native image, HTML and exact text as one write', () => {
    let imageRead;
    const image = { isEmpty:() => false };
    const native = { createFromBuffer:buffer => { imageRead = buffer; return image; } };
    const result = prepareRichClipboard(payload(), native);
    assert.equal(result.text, payload().text); assert.equal(result.html, payload().html);
    assert.equal(result.image, image); assert.ok(imageRead.equals(png));
});
test('rich clipboard rejects malformed, oversized and empty PNG before writing', () => {
    const native = { createFromBuffer:() => ({ isEmpty:() => false }) };
    for (const value of [null, [], { ...payload(), text:{} }, { ...payload(), html:'x'.repeat(20000001) },
        { ...payload(), imageDataUrl:'https://example.com/image.png' }, payload(Buffer.alloc(24))]) {
        assert.throws(() => prepareRichClipboard(value, native), /INVALID/);
    }
    const oversized = Buffer.from(png); oversized.writeUInt32BE(12000, 16); oversized.writeUInt32BE(12000, 20);
    assert.throws(() => prepareRichClipboard(payload(oversized), native), /TOO_LARGE/);
    assert.throws(() => prepareRichClipboard(payload(), { createFromBuffer:() => ({ isEmpty:() => true }) }), /EMPTY/);
});
test('quote HTML escapes descriptions while text stays intact', () => {
    assert.equal(helper.escapeHtml('<script>"&\''), '&lt;script&gt;&quot;&amp;&#39;');
    assert.throws(() => helper.validateText(''), /Invalid/);
    assert.throws(() => helper.validateText('x'.repeat(100001)), /Invalid/);
});
test('quote PNG is drawing-only and text stays separate even for long Thai quotes', async () => {
    const canvases = [];
    const Image = class {
        naturalWidth = 900; naturalHeight = 450;
        set src(value) { this.source = value; if (value) this.onload(); }
    };
    const document = { createElement:type => {
        assert.equal(type, 'canvas');
        const canvas = { width:0, height:0, drawn:false,
            getContext:() => ({ drawImage:() => { canvas.drawn = true; },
                fillText:() => { throw new Error('Quote text must never be drawn in the PNG'); } }),
            toDataURL:() => { assert.ok(canvas.drawn); return `data:image/png;base64,${png.toString('base64')}`; },
        };
        canvases.push(canvas); return canvas;
    } };
    const sandbox = vm.createContext({ Image, document, setTimeout, clearTimeout });
    vm.runInContext(fs.readFileSync(path.join(__dirname,'../vendor/cnc-quote-clipboard.js'),'utf8'),sandbox);
    const input = 'ชื่อชิ้นงาน: <ตัวอย่าง>\r\n\r\nราคา: 1,000.00 บาท';
    const first = await sandbox.CncQuoteClipboard.buildPayload(input, payload().imageDataUrl);
    const second = await sandbox.CncQuoteClipboard.buildPayload('ข้อความที่แก้ไขแล้ว\n'.repeat(1000), payload().imageDataUrl);
    assert.equal(first.text, input);
    assert.equal(first.imageDataUrl, second.imageDataUrl, 'changing quote text cannot change image pixels');
    assert.match(first.html, /<pre[^>]*>ชื่อชิ้นงาน: &lt;ตัวอย่าง&gt;\r\n\r\nราคา: 1,000.00 บาท<\/pre>/);
    assert.ok(first.html.includes(`src="${first.imageDataUrl}"`));
    assert.equal(canvases.length, 2, 'each payload uses only one drawing canvas');
    assert.deepEqual(canvases.map(item => [item.width,item.height]), [[936,468],[936,468]]);
});
test('PDF rich clipboard uses same-origin parent bridge even with browser permission denied', async () => {
    const html = fs.readFileSync(path.join(__dirname,'../PDF_JPG_Costify.html'),'utf8');
    const start = html.indexOf('async function writePdfQuoteRichClipboard(payload)');
    const end = html.indexOf('// ─── App',start);
    assert.ok(start > 0 && end > start);
    const writes = [];
    const origin = 'http://localhost:5000';
    const window = { location:{origin}, parent:{location:{origin},api:{copyRichToClipboard:async value => { writes.push(value); return {ok:true}; }}} };
    const sandbox = vm.createContext({ window, navigator:{clipboard:{write:()=>{throw new Error('denied');}}} });
    vm.runInContext(html.slice(start,end),sandbox);
    await sandbox.writePdfQuoteRichClipboard(payload());
    assert.equal(writes.length,1); assert.equal(writes[0].text,payload().text);
    assert.equal(writes[0].imageDataUrl,payload().imageDataUrl);
});
test('PDF row Copy adds image payload without recomputing quoted prices', () => {
    const html = fs.readFileSync(path.join(__dirname,'../PDF_JPG_Costify.html'),'utf8');
    assert.match(html,/copyQuote: 'Copy'/);
    assert.match(html,/buildPdfQuoteClipboardText\(row, lang\)/);
    assert.match(html,/CncQuoteClipboard\.buildPayload\(text, preview\)/);
    assert.match(html,/copyRun !== copyRunRef\.current/);
    assert.match(html,/previewFileIdsRef\.current\.has\(row\.fileId\)/);
});
