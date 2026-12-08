'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ExcelJS = require('exceljs');
const JSZip = require('jszip');
const CustomerExport = require('../vendor/cnc-assembly-export');
const MainExport = require('../lib/mainExcelExport');

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6ic8AAAAASUVORK5CYII=';

// Exercise the real route in isolation: no process startup, customer profile,
// installed app, original workbook or AI credentials are read by this suite.
async function exportFixture(payload) {
    const source = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
    const start = source.indexOf("app.post('/api/save-excel-pdf'");
    const end = source.indexOf('// Fresh installs must never', start);
    assert.ok(start >= 0 && end > start);
    let handler;
    let workbook;
    let directoryWrites = 0;
    const context = vm.createContext({
        app: { post(_url, ...handlers) { handler = handlers.at(-1); } },
        _requireLoopbackRequest() {},
        serializeExcelWrite: callback => callback,
        ...MainExport,
        fs: { existsSync: () => false, mkdirSync() { directoryWrites += 1; } },
        path, Buffer, ExcelJS, console,
        async writeExcelWorkbookSafely(value) { workbook = value; }
    });
    vm.runInContext(source.slice(start, end), context);
    let status = 200;
    let result;
    await handler({ body: { filePath: 'C:/Temporary/assembly-image-regression.xlsx', ...payload } }, {
        status(value) { status = value; return this; },
        json(value) { result = value; return value; }
    });
    return { status, result, workbook, directoryWrites };
}

function makeTable(language = 'th') {
    return CustomerExport.buildTable([
        { partNo: 'STEP-WIDE', type: 'manufacture', material: 'A5083', sizeMat: '12x35x120', qty: 2, unitMaterial: 150, priceEa: 450, totalCost: 900 },
        { partNo: 'PURCHASE-NO-STEP', type: 'purchase', qty: 3, purchasePrice: 200, priceEa: 200, totalCost: 600 },
        { partNo: 'STEP-SQUARE', type: 'manufacture', material: 'SUS304', sizeMat: '25x25x12', qty: 1, unitMaterial: 50, priceEa: 500, totalCost: 500 },
        { partNo: 'STEP-TALL', type: 'manufacture', material: 'A5083', sizeMat: '10x105x120', qty: 2, unitMaterial: 150, priceEa: 450, totalCost: 900 }
    ], { language });
}

function assertCustomerTable(sheet, table, imageColumnIndex) {
    const expectedHeaders = table.headers.slice();
    if (imageColumnIndex >= 0) expectedHeaders.splice(imageColumnIndex, 0, 'รูป');
    assert.deepEqual(Array.from(sheet.getRow(1).values.slice(1)), expectedHeaders);
    table.rows.forEach((row, index) => {
        const values = Array.from({ length: row.length }, (_, column) => {
            const shift = imageColumnIndex >= 0 && column >= imageColumnIndex ? 1 : 0;
            return sheet.getCell(index + 2, column + 1 + shift).value;
        });
        assert.deepEqual(values, row.map(value => value === '' ? null : value));
    });
}

test('Multi-Assembly Excel uses exactly the Home image footprint and preserves selected row identity, numeric values and total', async () => {
    const table = makeTable();
    const originalTable = JSON.stringify(table);
    const fixtures = [
        { dataUrl: PNG, width: 120, height: 60 },
        null,
        { dataUrl: PNG, width: 60, height: 60 },
        { dataUrl: PNG, width: 60, height: 120 }
    ];
    const output = await exportFixture({ ...table, thumbnailLayout: 'main', thumbnailHeader: 'รูป', thumbnails: fixtures });
    assert.equal(output.status, 200);
    assert.equal(output.result.ok, true);
    assert.equal(JSON.stringify(table), originalTable, 'export must not modify the quote table');
    const sheet = output.workbook.getWorksheet(output.result.sheetName);
    assertCustomerTable(sheet, table, 1);
    assert.equal(sheet.getColumn(2).width, MainExport.MAIN_EXCEL_IMAGE_COLUMN_WIDTH);
    [2, 4, 5].forEach(row => assert.equal(sheet.getRow(row).height, MainExport.MAIN_EXCEL_IMAGE_ROW_HEIGHT));
    assert.equal(sheet.getRow(3).height, undefined, 'a purchase row without an image keeps its compact height');

    const bytes = await output.workbook.xlsx.writeBuffer();
    const zip = await JSZip.loadAsync(bytes);
    const drawing = await zip.file('xl/drawings/drawing1.xml').async('string');
    const anchors = [...drawing.matchAll(/<xdr:oneCellAnchor[^>]*>([\s\S]*?)<\/xdr:oneCellAnchor>/g)];
    assert.equal(anchors.length, 3);
    const maxPx = MainExport.MAIN_EXCEL_IMAGE_MAX_DISPLAY_PX;
    const sizes = [[maxPx, maxPx / 2], [maxPx, maxPx], [maxPx / 2, maxPx]];
    const rowNumbers = [1, 3, 4];
    anchors.forEach((match, index) => {
        const anchor = match[1];
        assert.match(anchor, /<xdr:col>1<\/xdr:col>/);
        assert.match(anchor, new RegExp(`<xdr:row>${rowNumbers[index]}<\\/xdr:row>`));
        const ext = anchor.match(/<xdr:ext cx="(\d+)" cy="(\d+)"/);
        assert.ok(ext);
        assert.ok(Math.abs(Number(ext[1]) - sizes[index][0] * 9525) < 1);
        assert.ok(Math.abs(Number(ext[2]) - sizes[index][1] * 9525) < 1);
        const colOffset = Number(anchor.match(/<xdr:colOff>(\d+)<\/xdr:colOff>/)[1]);
        const rowOffset = Number(anchor.match(/<xdr:rowOff>(\d+)<\/xdr:rowOff>/)[1]);
        assert.ok(colOffset >= 0 && colOffset + Number(ext[1]) < MainExport.MAIN_EXCEL_IMAGE_COLUMN_WIDTH * 7 * 9525);
        assert.ok(rowOffset >= 0 && rowOffset + Number(ext[2]) < MainExport.MAIN_EXCEL_IMAGE_ROW_HEIGHT * 96 / 72 * 9525);
    });
    const reopened = new ExcelJS.Workbook();
    await reopened.xlsx.load(bytes);
    const verified = reopened.getWorksheet(output.result.sheetName);
    assertCustomerTable(verified, table, 1);
    assert.equal(verified.getImages().length, 3);
    const totalColumn = table.keys.indexOf('total') + 2;
    const totalRow = table.rows.length + 1;
    assert.equal(verified.getCell(totalRow, totalColumn).value, 2900);
    assert.equal(verified.getCell(totalRow, totalColumn).fill.fgColor.argb, 'FFFFFF00');
    assert.equal(verified.getCell(totalRow, totalColumn).border.bottom.style, 'double');
});

test('omitted and explicit PDF layouts retain the current larger PDF/JPG image sizes', async () => {
    for (const layout of [undefined, 'pdf']) {
        const table = makeTable('en');
        const output = await exportFixture({ ...table, ...(layout === undefined ? {} : { thumbnailLayout: layout }), thumbnailHeader: 'รูป', thumbnails: [{ dataUrl: PNG, width: 120, height: 60 }] });
        const sheet = output.workbook.getWorksheet(output.result.sheetName);
        assertCustomerTable(sheet, table, 1);
        assert.equal(sheet.getColumn(2).width, 19.5);
        assert.equal(sheet.getRow(2).height, 97.5);
        assert.equal(sheet.getImages()[0].range.ext.width, 117);
        assert.equal(sheet.getImages()[0].range.ext.height, 58.5);
    }
});

test('invalid thumbnail layout fails before workbook or directory writes', async () => {
    for (const layout of [null, '', 'assembly', 'MAIN', 81.9, {}, ['main']]) {
        const output = await exportFixture({ ...makeTable(), thumbnailLayout: layout, thumbnails: [] });
        assert.equal(output.status, 400);
        assert.equal(output.result.ok, false);
        assert.match(output.result.error, /thumbnailLayout/);
        assert.equal(output.workbook, undefined);
        assert.equal(output.directoryWrites, 0);
    }
});

test('invalid and absent row images do not shift subsequent images or alter customer data', async () => {
    const table = makeTable();
    const invalid = { dataUrl: 'data:image/png;base64,bm90LWFuLWltYWdl', width: 60, height: 60 };
    const output = await exportFixture({ ...table, thumbnailLayout: 'main', thumbnailHeader: 'รูป', thumbnails: [invalid, 'https://example.invalid/image.png', null, { dataUrl: PNG, width: 60, height: 120 }] });
    const sheet = output.workbook.getWorksheet(output.result.sheetName);
    assertCustomerTable(sheet, table, 1);
    assert.equal(sheet.getImages().length, 1);
    assert.equal(Math.floor(sheet.getImages()[0].range.tl.row), 4, 'the last image belongs to the fourth data row');
    [2, 3, 4].forEach(row => assert.equal(sheet.getRow(row).height, undefined));
    assert.equal(sheet.getRow(5).height, MainExport.MAIN_EXCEL_IMAGE_ROW_HEIGHT);
});

test('text-only exports and empty thumbnail batches remain valid without adding synthetic data or images', async () => {
    const table = makeTable();
    const plain = await exportFixture({ ...table, thumbnailLayout: 'main' });
    const plainSheet = plain.workbook.getWorksheet(plain.result.sheetName);
    assertCustomerTable(plainSheet, table, -1);
    assert.equal(plainSheet.getImages().length, 0);
    const empty = await exportFixture({ headers: table.headers, rows: [], thumbnailLayout: 'main', thumbnailHeader: 'รูป', thumbnails: [] });
    assert.equal(empty.status, 200);
    const sheet = empty.workbook.getWorksheet(empty.result.sheetName);
    assert.equal(sheet.rowCount, 1);
    assert.equal(sheet.columnCount, table.headers.length + 1);
    assert.equal(sheet.getImages().length, 0);
});

test('pruned or reordered customer columns place images after No. while keeping the grand-total target correct', async () => {
    const table = {
        headers: ['Part No.', 'No.', 'QTY', 'Price/Ea. (THB)', 'Total (THB)', 'Technical Notes'],
        rows: [
            ['PART-C', 1, 2, 450, 900, 'Selected first'],
            ['PART-A', 2, 1, 300, 300, 'Selected second'],
            ['', '', '', 'Grand total', 1200, '']
        ]
    };
    const output = await exportFixture({ ...table, thumbnailLayout: 'main', thumbnailHeader: 'รูป', thumbnails: [null, { dataUrl: PNG, width: 50, height: 50 }] });
    const sheet = output.workbook.getWorksheet(output.result.sheetName);
    assertCustomerTable(sheet, table, 2);
    assert.equal(sheet.getColumn(3).width, MainExport.MAIN_EXCEL_IMAGE_COLUMN_WIDTH);
    assert.equal(Math.floor(sheet.getImages()[0].range.tl.col), 2);
    assert.equal(Math.floor(sheet.getImages()[0].range.tl.row), 2);
    assert.equal(sheet.getCell('F4').value, 1200);
    assert.equal(sheet.getCell('F4').fill.fgColor.argb, 'FFFFFF00');
});
