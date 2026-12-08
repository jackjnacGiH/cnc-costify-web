'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ExcelJS = require('exceljs');
const JSZip = require('jszip');
const MainExport = require('../lib/mainExcelExport');
const CustomerExport = require('../vendor/cnc-assembly-export');

const FIRST_SESSION = '11111111-1111-4111-8111-111111111111';
const SECOND_SESSION = '22222222-2222-4222-8222-222222222222';
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6ic8AAAAASUVORK5CYII=';

function historicalWorkbook() {
    const workbook = new ExcelJS.Workbook();
    const first = workbook.addWorksheet('OLD STEP');
    first.getCell('A1').value = 123;
    first.getCell('B1').value = { formula: 'A1*2', result: 246 };
    first.getCell('A1').numFmt = '#,##0.00';
    first.views = [{ state: 'frozen', ySplit: 1, zoomScale: 90, tabSelected: true }];
    first.pageSetup.printArea = 'A1:C6';
    first.pageSetup.printTitlesRow = '1:1';
    workbook.definedNames.add("'OLD STEP'!$A$1", 'OldAmount');
    const imageId = workbook.addImage({ base64: PNG, extension: 'png' });
    first.addImage(imageId, { tl: { col: 1, row: 1 }, ext: { width: 30, height: 20 } });
    const hidden = workbook.addWorksheet('CUSTOMER HIDDEN', { state: 'veryHidden' });
    hidden.getCell('A1').value = 'KEEP HIDDEN';
    const hole = workbook.addWorksheet('REMOVED');
    const last = workbook.addWorksheet('OLD PDF');
    workbook.removeWorksheet(hole.id);
    last.getCell('A1').value = { formula: "'OLD STEP'!A1+1", result: 124 };
    workbook.views = [{ x: 14, y: 25, width: 12000, height: 8000, firstSheet: 1, activeTab: 2 }];
    return workbook;
}

async function reopened(workbook) {
    const result = new ExcelJS.Workbook();
    await result.xlsx.load(await workbook.xlsx.writeBuffer());
    return result;
}

function assertHistoryPreserved(workbook) {
    const first = workbook.getWorksheet('OLD STEP');
    assert.equal(first.getCell('A1').value, 123);
    assert.equal(first.getCell('A1').numFmt, '#,##0.00');
    assert.deepEqual(first.getCell('B1').value, { formula: 'A1*2', result: 246 });
    assert.deepEqual(workbook.getWorksheet('OLD PDF').getCell('A1').value, { formula: "'OLD STEP'!A1+1", result: 124 });
    assert.equal(first.views[0].state, 'frozen');
    assert.equal(first.views[0].ySplit, 1);
    assert.equal(first.views[0].zoomScale, 90);
    assert.equal(Boolean(first.views[0].tabSelected), false);
    assert.equal(first.pageSetup.printArea, 'A1:C6');
    assert.equal(first.pageSetup.printTitlesRow, '1:1');
    assert.deepEqual(workbook.definedNames.getRanges('OldAmount').ranges, ["'OLD STEP'!$A$1"]);
    assert.equal(first.getImages().length, 1);
    assert.equal(first.getImages()[0].range.ext.width, 30);
    assert.equal(workbook.getWorksheet('CUSTOMER HIDDEN').state, 'veryHidden');
    assert.equal(workbook.getWorksheet('CUSTOMER HIDDEN').getCell('A1').value, 'KEEP HIDDEN');
}

test('new STEP quote sheets are leftmost and active, preserving history, stable ids and Home frozen headers', async () => {
    const workbook = historicalWorkbook();
    const originalOrder = workbook.worksheets.map(sheet => sheet.name);
    const originalIds = workbook.worksheets.map(sheet => [sheet.name, sheet.id]);
    const created = MainExport.resolveMainExcelSessionSheet(workbook, FIRST_SESSION, new Date(2026, 11, 3, 10, 0));
    const createdId = created.sheet.id;
    assert.equal(created.created, true);
    assert.equal(created.sheet.views.length, 0, 'do not preempt Home header styling');
    MainExport.appendMainExcelRow({ workbook, sheet: created.sheet, headers: MainExport.MAIN_COMPACT_EXCEL_HEADERS.slice(), row: ['now', 'PART-1', 'A5083', '10x20x30', 50, 100, 2, 300, 'Material included', ''] });
    const manifest = workbook.worksheets.find(sheet => sheet.getCell('A1').value === MainExport.MAIN_SESSION_MANIFEST_MARKER);
    assert.deepEqual(workbook.worksheets.map(sheet => sheet.name), [created.sheetName, ...originalOrder, manifest.name]);
    originalIds.forEach(([name, id]) => assert.equal(workbook.getWorksheet(name).id, id));
    assert.equal(created.sheet.id, createdId);
    assert.equal(created.sheet.views[0].state, 'frozen');
    assert.equal(created.sheet.views[0].ySplit, 1);
    assert.equal(manifest.state, 'veryHidden');
    assert.equal(manifest.getCell('C3').value, createdId);
    const saved = await reopened(workbook);
    assert.deepEqual(saved.worksheets.map(sheet => sheet.name), workbook.worksheets.map(sheet => sheet.name));
    assert.equal(saved.views[0].firstSheet, 0);
    assert.equal(saved.views[0].activeTab, 0);
    assert.equal(saved.views[0].x, 14);
    assert.equal(saved.views[0].width, 12000);
    assert.equal(saved.getWorksheet(created.sheetName).id, createdId);
    assert.equal(saved.getWorksheet(created.sheetName).views[0].ySplit, 1);
    assertHistoryPreserved(saved);
});

test('saving an existing STEP session never moves an older sheet or changes the chosen workbook view', async () => {
    const workbook = historicalWorkbook();
    const first = MainExport.resolveMainExcelSessionSheet(workbook, FIRST_SESSION);
    const second = MainExport.resolveMainExcelSessionSheet(workbook, SECOND_SESSION);
    const before = workbook.worksheets.map(sheet => sheet.name);
    workbook.views = [{ firstSheet: 1, activeTab: 1, x: 18 }];
    const reused = MainExport.resolveMainExcelSessionSheet(workbook, FIRST_SESSION);
    assert.equal(reused.created, false);
    assert.equal(reused.sheet, first.sheet);
    assert.deepEqual(workbook.worksheets.map(sheet => sheet.name), before);
    assert.equal(workbook.worksheets[0], second.sheet);
    assert.deepEqual(workbook.views, [{ firstSheet: 1, activeTab: 1, x: 18 }]);
    const saved = await reopened(workbook);
    const mapped = MainExport.resolveMainExcelSessionSheet(saved, FIRST_SESSION);
    assert.equal(mapped.created, false);
    assert.equal(saved.worksheets[0].name, second.sheetName);
});

test('legacy Data creation is leftmost, but appending to existing Data keeps its position', () => {
    const workbook = historicalWorkbook();
    const original = workbook.worksheets.map(sheet => sheet.name);
    const created = MainExport.resolveMainExcelSessionSheet(workbook, undefined);
    assert.equal(created.legacy, true);
    assert.deepEqual(workbook.worksheets.map(sheet => sheet.name), ['Data', ...original]);
    assert.equal(workbook.views[0].activeTab, 0);
    const newer = workbook.addWorksheet('NEWER');
    MainExport.placeNewExcelWorksheetFirst(workbook, newer);
    const order = workbook.worksheets.map(sheet => sheet.name);
    MainExport.resolveMainExcelSessionSheet(workbook, undefined);
    assert.deepEqual(workbook.worksheets.map(sheet => sheet.name), order);
    assert.equal(workbook.worksheets[0], newer);
});

test('new-sheet focus preserves multi-window layout and clears grouped selections without activating hidden sheets', () => {
    const workbook = historicalWorkbook();
    workbook.views.push({ firstSheet: 2, activeTab: 1, x: 27, visibility: 'hidden' });
    const created = workbook.addWorksheet('NEW');
    created.views = [{ state: 'frozen', xSplit: 1, zoomScale: 85 }];
    MainExport.placeNewExcelWorksheetFirst(workbook, created);
    assert.deepEqual(workbook.views.map(view => [view.firstSheet, view.activeTab]), [[0, 0], [0, 0]]);
    assert.equal(workbook.views[1].visibility, 'hidden');
    assert.equal(workbook.views[1].x, 27);
    assert.equal(created.views[0].tabSelected, true);
    assert.equal(created.views[0].xSplit, 1);
    assert.equal(created.views[0].zoomScale, 85);
    assert.throws(() => MainExport.placeNewExcelWorksheetFirst(workbook, workbook.getWorksheet('CUSTOMER HIDDEN')), /visible/);
    assert.equal(workbook.getWorksheet('CUSTOMER HIDDEN').state, 'veryHidden');
});

async function runBatchExport(workbook, payload) {
    const source = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
    const start = source.indexOf("app.post('/api/save-excel-pdf'");
    const end = source.indexOf('// Fresh installs must never', start);
    let route;
    class WorkbookFixture extends ExcelJS.Workbook { constructor() { super(); return workbook; } }
    const context = vm.createContext({
        app: { post(_url, ...handlers) { route = handlers.at(-1); } },
        _requireLoopbackRequest() {}, serializeExcelWrite: callback => callback,
        ...MainExport, fs: { existsSync: () => false, mkdirSync() {} }, path, Buffer,
        ExcelJS: { Workbook: WorkbookFixture }, console,
        async writeExcelWorkbookSafely() {}
    });
    vm.runInContext(source.slice(start, end), context);
    let status = 200, result;
    await route({ body: { filePath: 'C:/Temporary/never-written.xlsx', ...payload } }, { status(value) { status = value; return this; }, json(value) { result = value; return value; } });
    assert.equal(status, 200);
    assert.equal(result.ok, true);
    return result;
}

for (const layout of ['pdf', 'main']) {
    test(`${layout === 'pdf' ? 'PDF/JPG' : 'Multi-Assembly'} exports create the leftmost active sheet and preserve data, images and history`, async () => {
        const workbook = historicalWorkbook();
        const original = workbook.worksheets.map(sheet => sheet.name);
        const table = CustomerExport.buildTable([{ partNo: 'NEW-PART', type: 'manufacture', material: 'A5083', sizeMat: '10x20x30', qty: 2, unitMaterial: 50, priceEa: 200, total: 400 }], { language: 'en' });
        const result = await runBatchExport(workbook, { ...table, thumbnailLayout: layout, thumbnails: [{ dataUrl: `data:image/png;base64,${PNG}`, width: 100, height: 50 }, null] });
        assert.deepEqual(workbook.worksheets.map(sheet => sheet.name), [result.sheetName, ...original]);
        const saved = await reopened(workbook), sheet = saved.getWorksheet(result.sheetName);
        assert.equal(saved.views[0].activeTab, 0);
        assert.equal(saved.views[0].firstSheet, 0);
        assert.equal(sheet.getCell('C2').value, 'NEW-PART');
        assert.equal(sheet.getCell('G2').value, 2);
        assert.equal(sheet.getCell('K3').value, 400);
        assert.equal(sheet.getImages().length, 1);
        assert.ok(Math.abs(sheet.getImages()[0].range.ext.width - (layout === 'main' ? 81.9 : 117)) < 1 / 9525);
        assertHistoryPreserved(saved);
        const bytes = await saved.xlsx.writeBuffer(), zip = await JSZip.loadAsync(bytes);
        const xml = await zip.file('xl/workbook.xml').async('string');
        assert.match(xml, /<workbookView[^>]*firstSheet="0"[^>]*activeTab="0"/);
        assert.ok(xml.indexOf(`name="${result.sheetName}"`) < xml.indexOf('name="OLD STEP"'));
    });
}
