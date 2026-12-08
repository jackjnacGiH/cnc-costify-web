'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { createRequire } = require('node:module');
const express = require('express');
const multer = require('multer');
const nodemailer = require('nodemailer');
const ExcelJS = require('exceljs');
const JSZip = require('jszip');
const { parseMisumiQuoteBuffer } = require('../lib/misumiQuoteConnector');

// A complete, synthetic PDF with positioned text. No customer file or network
// resource is used: Helvetica is one of PDF's standard built-in fonts.
function generatedPdf(items) {
    const escape = value => String(value).replace(/([\\()])/g, '\\$1');
    const stream = items.map(({ text, x, y }) => `BT /F1 10 Tf 1 0 0 1 ${x} ${y} Tm (${escape(text)}) Tj ET`).join('\n');
    const objects = [
        '<< /Type /Catalog /Pages 2 0 R >>',
        '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
        '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
        '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
        `<< /Length ${Buffer.byteLength(stream, 'ascii')} >>\nstream\n${stream}\nendstream`,
    ];
    let output = '%PDF-1.4\n';
    const offsets = [0];
    objects.forEach((object, index) => {
        offsets.push(Buffer.byteLength(output, 'ascii'));
        output += `${index + 1} 0 obj\n${object}\nendobj\n`;
    });
    const xref = Buffer.byteLength(output, 'ascii');
    output += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    offsets.slice(1).forEach(offset => { output += `${String(offset).padStart(10, '0')} 00000 n \n`; });
    output += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    return Buffer.from(output, 'ascii');
}
function quoteItems(brand = 'MISUMI TEST QUOTATION') {
    return [
        { text: brand, x: 40, y: 780 },
        { text: '2 EA', x: 315, y: 690 }, { text: '58.00', x: 373, y: 690 }, { text: '116.00', x: 435, y: 690 },
        { text: 'WY13-20', x: 42, y: 676 },
        { text: '3 EA', x: 315, y: 650 }, { text: '254.14', x: 373, y: 650 }, { text: '762.42', x: 435, y: 650 },
        { text: 'MPBP8-12', x: 42, y: 636 },
    ];
}

test('Express routes and Multer multipart retain body, file limits and safe filename handling', async t => {
    const app = express();
    app.disable('x-powered-by');
    app.use(express.json({ limit: '1kb' }));
    app.post('/api/quote/:id', (req, res) => res.json({ id: req.params.id, quantity: req.body.quantity }));
    const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 16, files: 1 } });
    app.post('/api/upload', upload.single('file'), (req, res) => res.json({
        filename: req.file.originalname, text: req.file.buffer.toString('utf8'), label: req.body.label,
    }));
    app.use((error, req, res, next) => res.status(error instanceof multer.MulterError ? 400 : error.status || 500)
        .json({ error: error.code || error.type }));
    const server = await new Promise(resolve => { const listener = app.listen(0, '127.0.0.1', () => resolve(listener)); });
    t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
    const base = `http://127.0.0.1:${server.address().port}`;
    const response = await fetch(`${base}/api/quote/TEST-A`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ quantity: 12 }),
    });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { id: 'TEST-A', quantity: 12 });
    const form = new FormData();
    form.append('label', 'fixture'); form.append('file', new Blob(['TEST-PDF']), '..\\quote.pdf');
    const uploaded = await fetch(`${base}/api/upload`, { method: 'POST', body: form });
    assert.equal(uploaded.status, 200);
    assert.deepEqual(await uploaded.json(), { filename: 'quote.pdf', text: 'TEST-PDF', label: 'fixture' });
    const large = new FormData(); large.append('file', new Blob(['x'.repeat(17)]), 'large.pdf');
    const denied = await fetch(`${base}/api/upload`, { method: 'POST', body: large });
    assert.equal(denied.status, 400);
    assert.equal((await denied.json()).error, 'LIMIT_FILE_SIZE');
    const malformed = await fetch(`${base}/api/quote/TEST-A`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: '{ invalid',
    });
    assert.equal(malformed.status, 400);
});

test('Nodemailer composes a buffered stream message without SMTP or network delivery', async () => {
    const transport = nodemailer.createTransport({ streamTransport: true, buffer: true, newline: 'unix' });
    const info = await transport.sendMail({
        from: 'CNC Test <sender@example.test>', to: 'receiver@example.test',
        subject: 'CNC quote compatibility', text: 'Quantity 12; total THB 95,100.00',
        attachments: [{ filename: 'test.txt', content: Buffer.from('Synthetic quote fixture') }],
    });
    assert.ok(Buffer.isBuffer(info.message));
    assert.deepEqual(info.envelope.to, ['receiver@example.test']);
    const message = info.message.toString('utf8');
    assert.match(message, /Subject: CNC quote compatibility/);
    assert.match(message, /multipart\/mixed/);
    assert.match(message, /filename=test.txt/);
    assert.match(message, /Quantity 12; total THB 95,100.00/);
    transport.close();
});

test('ExcelJS extended conditional formats still generate valid unique UUIDs with the override', async () => {
    const excelRequire = createRequire(require.resolve('exceljs'));
    const uuid = excelRequire('uuid');
    const id = uuid.v4();
    assert.equal(uuid.validate(id), true);
    const workbook = new ExcelJS.Workbook(), sheet = workbook.addWorksheet('Formatting');
    sheet.addRows([[1], [2], [3]]);
    for (const ref of ['A1:A3', 'B1:B3']) sheet.addConditionalFormatting({ ref, rules: [{
        type: 'iconSet', iconSet: '3Stars', priority: 1,
        cfvo: [{ type: 'percent', value: 0 }, { type: 'percent', value: 33 }, { type: 'percent', value: 67 }],
    }] });
    const buffer = await workbook.xlsx.writeBuffer();
    const archive = await JSZip.loadAsync(buffer);
    const xml = await archive.file('xl/worksheets/sheet1.xml').async('string');
    const ids = [...xml.matchAll(/<x14:cfRule[^>]+id="\{([A-F0-9-]+)\}"/g)].map(match => match[1]);
    assert.equal(ids.length, 2);
    assert.equal(new Set(ids).size, 2);
    assert.ok(ids.every(value => uuid.validate(value)));
    const reopened = new ExcelJS.Workbook();
    await reopened.xlsx.load(buffer);
    assert.equal(reopened.getWorksheet('Formatting').conditionalFormattings.length, 2);
});

test('modern packaged PDF.js ESM extracts text and positions from a generated PDF in Node', async () => {
    const directory = path.join(__dirname, '..', 'vendor', 'pdfjs');
    const pdfjs = await import(pathToFileURL(path.join(directory, 'pdf.mjs')).href);
    pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(path.join(directory, 'pdf.worker.mjs')).href;
    const resourceDirectory = name => path.join(directory, name).replace(/\\/g, '/') + '/';
    const loading = pdfjs.getDocument({ data: new Uint8Array(generatedPdf(quoteItems())), isEvalSupported: false,
        standardFontDataUrl: resourceDirectory('standard_fonts'),
        cMapUrl: resourceDirectory('cmaps'), cMapPacked: true,
        wasmUrl: resourceDirectory('wasm'), iccUrl: resourceDirectory('iccs'),
    });
    try {
        const document = await loading.promise;
        assert.equal(document.numPages, 1);
        const page = await document.getPage(1), text = await page.getTextContent();
        const part = text.items.find(item => item.str === 'WY13-20');
        assert.ok(part);
        assert.equal(part.transform[4], 42);
        assert.equal(part.transform[5], 676);
        assert.ok(text.items.some(item => item.str.includes('MISUMI')));
        page.cleanup();
    } finally { await loading.destroy(); }
});

test('actual MISUMI PDF connector preserves quantity, unit price and totals with modern PDF.js', async () => {
    const result = await parseMisumiQuoteBuffer(generatedPdf(quoteItems()), 'synthetic-misumi.pdf');
    assert.deepEqual(result.rows.map(row => [row.normalizedPartNo, row.qty, row.unitPrice, row.total]), [
        ['WY13-20', 2, 58, 116], ['MPBP8-12', 3, 254.14, 762.42],
    ]);
    assert.deepEqual(result.detectedSheets, ['PDF Page 1']);
});

test('MISUMI connector still rejects non-MISUMI and malformed PDFs after dependency upgrade', async () => {
    await assert.rejects(parseMisumiQuoteBuffer(generatedPdf(quoteItems('OTHER TEST QUOTATION')), 'other.pdf'), /MISUMI/);
    await assert.rejects(parseMisumiQuoteBuffer(Buffer.from('%PDF-1.4\nCORRUPT'), 'corrupt.pdf'));
});
