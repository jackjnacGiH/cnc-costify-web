'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const CustomerExport = require('../vendor/cnc-assembly-export.js');
const vm = require('node:vm');
const ExcelJS = require('exceljs');
const JSZip = require('jszip');

const FIXED_KEYS = [
    'no', 'fileName', 'partName', 'partNo', 'drawingNo', 'material', 'stockSize', 'qty',
    'unitMaterial', 'cncProcessEa', 'priceEa', 'total', 'notes'
];

const TH_HEADERS = [
    'No.', 'ไฟล์', 'ชื่องาน', 'Part No', 'Drawing No', 'วัสดุ', 'ขนาดวัสดุ (Size Mat)', 'จำนวน',
    'ค่าวัสดุ/Ea. (THB)', 'CNC+Process/ชิ้น (THB)', 'ราคา/Ea. (THB)', 'รวม (Total THB)', 'หมายเหตุ'
];

test('PDF/JPG Excel route saves 1.5x drawing extents without changing customer values or grand total', async () => {
    const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
    const start = server.indexOf("app.post('/api/save-excel-pdf'");
    const end = server.indexOf('// Fresh installs must never', start);
    assert.ok(start >= 0 && end > start);
    let route;
    let writtenWorkbook;
    const context = vm.createContext({
        app: { post(_url, ...handlers) { route = handlers.at(-1); } },
        _requireLoopbackRequest() {},
        serializeExcelWrite: callback => callback,
        fs: { existsSync: () => false, mkdirSync() {} },
        path, Buffer, ExcelJS, console,
        ...require('../lib/mainExcelExport'),
        async writeExcelWorkbookSafely(workbook) { writtenWorkbook = workbook; }
    });
    vm.runInContext(server.slice(start, end), context);
    const table = CustomerExport.buildPdfTable([
        {fileName: 'wide.jpg', partName: 'Wide', qty: 2, material: 'S45C', sizeMat: '15x70x30', unitMaterial: 20, priceEa: 260, totalCost: 520},
        {fileName: 'square.pdf', partName: 'Square', qty: 3, material: 'SUS304', sizeMat: '45x60x120', unitMaterial: 100, priceEa: 350, totalCost: 1050},
        {fileName: 'tall.jpg', partName: 'Tall', qty: 1, material: 'A5083', sizeMat: '19x220x410', unitMaterial: 200, priceEa: 500, totalCost: 500}
    ], {language: 'th'});
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6ic8AAAAASUVORK5CYII=';
    const fixtures = [
        {width: 120, height: 60, displayWidth: 117, displayHeight: 58.5},
        {width: 60, height: 60, displayWidth: 117, displayHeight: 117},
        {width: 60, height: 120, displayWidth: 58.5, displayHeight: 117}
    ];
    let result;
    let status = 200;
    await route({body: {
        filePath: 'C:/Temporary/size-regression.xlsx', headers: table.headers, rows: table.rows,
        thumbnailHeader: 'รูป', thumbnails: fixtures.map(fixture => ({dataUrl: png, width: fixture.width, height: fixture.height}))
    }}, {
        status(value) { status = value; return this; },
        json(value) { result = value; return value; }
    });
    assert.equal(status, 200);
    assert.equal(result.ok, true);
    assert.ok(writtenWorkbook);
    const sheet = writtenWorkbook.getWorksheet(result.sheetName);
    assert.equal(sheet.columnCount, 14);
    assert.equal(sheet.getColumn(2).width, 19.5);
    table.rows.forEach((row, index) => {
        const originalValues = Array.from({length: 13}, (_, column) =>
            sheet.getCell(index + 2, column + 1 + (column >= 1 ? 1 : 0)).value);
        assert.deepEqual(originalValues, row.map(value => value === '' ? null : value));
    });
    assert.equal(sheet.getCell('M5').value, 2070);
    assert.equal(sheet.getCell('M5').fill.fgColor.argb, 'FFFFFF00');
    const saved = await writtenWorkbook.xlsx.writeBuffer();
    const zip = await JSZip.loadAsync(saved);
    const drawing = await zip.file('xl/drawings/drawing1.xml').async('string');
    const anchors = [...drawing.matchAll(/<xdr:oneCellAnchor[^>]*>([\s\S]*?)<\/xdr:oneCellAnchor>/g)];
    assert.equal(anchors.length, 3);
    anchors.forEach((match, index) => {
        const anchor = match[1];
        const fixture = fixtures[index];
        assert.match(anchor, /<xdr:col>1<\/xdr:col>/);
        assert.match(anchor, new RegExp(`<xdr:row>${index + 1}<\\/xdr:row>`));
        const ext = anchor.match(/<xdr:ext cx="(\d+)" cy="(\d+)"/);
        assert.ok(ext);
        assert.ok(Math.abs(Number(ext[1]) - fixture.displayWidth * 9525) < 1);
        assert.ok(Math.abs(Number(ext[2]) - fixture.displayHeight * 9525) < 1);
        const columnOffset = Number(anchor.match(/<xdr:colOff>(\d+)<\/xdr:colOff>/)[1]);
        const rowOffset = Number(anchor.match(/<xdr:rowOff>(\d+)<\/xdr:rowOff>/)[1]);
        assert.ok(columnOffset >= 0 && columnOffset + Number(ext[1]) < 19.5 * 7 * 9525);
        assert.ok(rowOffset >= 0 && rowOffset + Number(ext[2]) < 97.5 * 96 / 72 * 9525);
    });
    const reopened = new ExcelJS.Workbook();
    await reopened.xlsx.load(saved);
    const verified = reopened.getWorksheet(result.sheetName);
    assert.equal(verified.getImages().length, 3);
    assert.equal(verified.getCell('M5').value, 2070);
    fixtures.forEach((_, index) => assert.equal(verified.getRow(index + 2).height, 97.5));
});

test('PDF/JPG prepares export-only thumbnails while keeping the shared 13 customer fields unchanged', () => {
    const page = fs.readFileSync(path.join(__dirname, '..', 'PDF_JPG_Costify.html'), 'utf8');
    const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

    assert.match(page, /cnc-pdfjs-loader\.js/);
    assert.match(page, /async function _buildPdfExcelThumbnails\(exportRows, uploadedFiles\)/);
    assert.match(page, /const pageNumber = row\.pdfPage \?\? row\.page \?\? row\.drawingPage \?\? 1/);
    assert.match(page, /const safePageNumber = requestedPage <= documentProxy\.numPages \? requestedPage : 1/);
    assert.match(page, /thumbnailHeader: t\.exportImageHeader/);
    assert.match(page, /thumbnails\s*\n\s*\}\)/);
    assert.match(server, /const includeThumbnailColumn = Array\.isArray\(thumbnails\)/);
    assert.match(server, /const thumbnailDisplayPx = mainThumbnailLayout \? MAIN_EXCEL_IMAGE_MAX_DISPLAY_PX : 117/);
    assert.match(server, /editAs: 'oneCell'/);
    assert.match(server, /MAX_THUMBNAIL_TOTAL_BYTES = 12 \* 1024 \* 1024/);
    assert.match(page, /const EXCEL_THUMBNAIL_SOURCE_MAX_PX = 360/);
    assert.match(page, /const DRAWING_PREVIEW_MAX_PX = 760/);
    assert.doesNotMatch(page, /activePreviewFile/);
    assert.match(page, /previewSrc=\{files\.find\(file => file\.id === res\.fileId\)\?\.preview \|\| pdfPreviews\[res\.fileId\] \|\| ''\}/);
    assert.match(page, /alt=\{res\.fileName\} className="mt-2 h-24 w-full/);
    assert.match(page, /onCopy=\{copyQuoteText\}/);
});

test('PDF/JPG clipboard quote includes priced processes and omits zero-price options', () => {
    const page = fs.readFileSync(path.join(__dirname, '..', 'PDF_JPG_Costify.html'), 'utf8');
    const start = page.indexOf('function normalizeWireProcess(value)');
    const end = page.indexOf('function shortPricingHash(value)', start);
    assert.ok(start >= 0 && end > start);
    const context = vm.createContext({
        window: { CncQuoteSnapshot: require('../vendor/cnc-quote-snapshot') },
        normalizePdfRowType: value => value || 'manufacture',
        parseStockInfo: value => ({valid: true, dims: String(value).split(/[x×*]/i).map(Number)}),
        Number,
        String,
        Math,
    });
    vm.runInContext(`${page.slice(start, end)}\nthis.buildPdfQuoteClipboardText=buildPdfQuoteClipboardText;`, context);
    const text = context.buildPdfQuoteClipboardText({
        pricingValid: true, type: 'manufacture', partName: 'Manifold-Type1',
        material: 'A5083', weightKg: 8.04, sizeMat: '120x120x210', qty: 12,
        unitMaterial: 1860, unitCoating: 710, coating: 'Anodize', coatingCalcDetail: {areaSqIn: 200.88},
        unitSurface: 510, surface: 'sandblasting', unitWireCut: 500, wireCut: 'wireCut_drawing',
        unitCnc: 4320, unitSetup: 0, priceEa: 7900, totalCost: 94800
    }, 'th');
    assert.match(text, /ชื่อชิ้นงาน: Manifold-Type1/);
    assert.match(text, /วัสดุ \(Material\): A5083 \(8\.04kg\.\)/);
    assert.match(text, /ขนาด Stock Mat: 120\.00 x 120\.00 x 210\.00 mm/);
    assert.match(text, /Coating: Anodize \(200\.88 in²\) : 710\.00 บาท/);
    assert.match(text, /Surface : ยิงทราย \(510\.00 บาท\)/);
    assert.match(text, /Wire Cut \/ EDM: W\/C ตามแบบ \(500\.00 บาท\)/);
    assert.doesNotMatch(text, /CNC Setup Cost/);
    assert.match(text, /ราคาชิ้นงาน: 7,900\.00 บาท\/Ea\./);
    assert.match(text, /ราคารวม: 94,800\.00 บาท/);
    assert.match(text, /Note\. รวมงาน Anodize \| ยิงทราย \| W\/C ตามแบบ/);
});

test('PDF/JPG keeps its 13 identifiers while using the same customer pricing principles as Multi-Assembly', () => {
    const table = CustomerExport.buildPdfTable([{
        fileName: 'drawing.jpg', partName: 'SHAFT TAKE', partNo: '26389-9202-002',
        drawingNo: 'DWG-001', revision: 'DO-NOT-EXPORT-REV', material: 'S45C', sizeMat: '30x65', qty: 8,
        unitMaterial: 250, unitCnc: 200, priceEa: 500, totalCost: 4000,
        pricingPolicyVersion: 'DO-NOT-EXPORT-POLICY', pricingIssues: ['DO-NOT-EXPORT-ISSUE'],
        technicalNotesTH: 'ตรวจ Tolerance แล้ว', technicalNotesEN: 'Tolerance checked'
    }], { language: 'th' });

    assert.deepEqual(table.keys, FIXED_KEYS);
    assert.deepEqual(table.headers, TH_HEADERS);
    assert.equal(table.columnCount, 13);
    assert.ok(table.rows.every(row => row.length === 13));
    assert.deepEqual(table.rows[0], [
        1, 'drawing.jpg', 'SHAFT TAKE', '26389-9202-002', 'DWG-001', 'S45C', '30x65', 8,
        250, 250, 500, 4000, 'ตรวจ Tolerance แล้ว'
    ]);
    const serialized = JSON.stringify(table);
    for (const internalValue of ['DO-NOT-EXPORT-REV', 'DO-NOT-EXPORT-POLICY', 'DO-NOT-EXPORT-ISSUE']) {
        assert.equal(serialized.includes(internalValue), false);
    }
});

test('PDF/JPG CNC+Process reconciles to the final post-discount price and includes all processes', () => {
    const table = CustomerExport.buildPdfTable([{
        partNo: 'PROCESS-ALL', material: 'A6061', sizeMat: '160x200x10', qty: 2,
        unitMaterial: 200, unitCncBeforeDiscount: 500, unitCnc: 410, unitSetup: 100,
        coating: 'Hard Anodize', unitCoating: 75,
        surface: 'sandblasting', unitSurface: 40,
        wireCut: 'wireCut_edm_drawing', unitWireCut: 35,
        // The remaining 90 baht represents another/future process already included in priceEa.
        priceEa: 950, totalCost: 1900,
        technicalNotesTH: 'ตรวจแบบแล้ว'
    }], { language: 'th' });
    const row = table.rows[0];

    assert.equal(row[FIXED_KEYS.indexOf('unitMaterial')], 200);
    assert.equal(row[FIXED_KEYS.indexOf('cncProcessEa')], 750);
    assert.equal(row[FIXED_KEYS.indexOf('priceEa')], 950);
    assert.equal(row[FIXED_KEYS.indexOf('total')], 1900);
    assert.equal(row[FIXED_KEYS.indexOf('unitMaterial')] + row[FIXED_KEYS.indexOf('cncProcessEa')], row[FIXED_KEYS.indexOf('priceEa')]);
    assert.equal(row[FIXED_KEYS.indexOf('notes')], 'ตรวจแบบแล้ว · รวมอโนไดซ์แล้ว · รวมยิงทรายแล้ว · รวม Wire Cut/EDM แล้ว');
});

test('PDF/JPG exports selected Setup Cost in notes without adding a Setup column', () => {
    const table = CustomerExport.buildPdfTable([{
        partNo: 'SETUP-PDF', material: 'S45C', sizeMat: '30x65', qty: 7,
        unitMaterial: 100, unitCnc: 200, includeSetupCost: true,
        setupTotal: 350, unitSetup: 50,
        priceEa: 350, totalCost: 2450,
        technicalNotesTH: 'ตรวจราคาแล้ว'
    }], { language: 'th' });
    const row = table.rows[0];

    assert.equal(row[FIXED_KEYS.indexOf('cncProcessEa')], 250);
    assert.equal(row[FIXED_KEYS.indexOf('unitMaterial')] + row[FIXED_KEYS.indexOf('cncProcessEa')], row[FIXED_KEYS.indexOf('priceEa')]);
    assert.equal(row[FIXED_KEYS.indexOf('notes')], 'ตรวจราคาแล้ว · รวม Setup Cost ฿350 แล้ว');
    assert.equal(table.keys.includes('setupTotal'), false);
    assert.equal(table.keys.includes('unitSetup'), false);
});

test('PDF/JPG replaces a stale pending Setup note with the included amount', () => {
    const table = CustomerExport.buildPdfTable([{
        partNo: 'SETUP-NOTE', qty: 2, unitMaterial: 100, priceEa: 300, totalCost: 600,
        includeSetupCost: true, setupTotal: 350, unitSetup: 175,
        technicalNotesTH: 'Setup Cost ยังไม่รวม รอตรวจสอบ'
    }], { language: 'th' });
    const notes = table.rows[0][FIXED_KEYS.indexOf('notes')];

    assert.equal(notes, 'รวม Setup Cost ฿350 แล้ว');
    assert.doesNotMatch(notes, /ยังไม่รวม/);
});

test('PDF/JPG selects localized notes and does not expose zero-cost process selections', () => {
    const table = CustomerExport.buildPdfTable([{
        partNo: 'ZERO-PROCESS', qty: 1,
        coating: 'Hard Anodize', unitCoating: 0,
        surface: 'sandblasting', unitSurface: 0,
        wireCut: 'wireCut_edm_drawing', unitWireCut: 0,
        priceEa: 0, totalCost: 0,
        technicalNotesTH: 'หมายเหตุภาษาไทย', technicalNotesEN: 'English note'
    }], { language: 'en' });
    const row = table.rows[0];

    assert.equal(row[FIXED_KEYS.indexOf('unitMaterial')], '');
    assert.equal(row[FIXED_KEYS.indexOf('cncProcessEa')], '');
    assert.equal(row[FIXED_KEYS.indexOf('priceEa')], '');
    assert.equal(row[FIXED_KEYS.indexOf('total')], '');
    assert.equal(row[FIXED_KEYS.indexOf('notes')], 'English note');
    assert.doesNotMatch(row[FIXED_KEYS.indexOf('notes')], /Anodiz|Sandblast|Wire Cut/);
});

test('PDF/JPG keeps internal machining method and time out of the customer Excel', () => {
    const table = CustomerExport.buildPdfTable([
        { partNo: 'HOUR', type: 'manufacture', qty: 1, unitMaterial: 100, priceEa: 600, totalCost: 600,
            cncPricingMode: 'hourly', precisionBase: 2, estimatedMachiningHours: 1.25, roughHours: 0.8, finishHours: 0.2 },
        { partNo: 'REMOVE', type: 'manufacture', qty: 1, unitMaterial: 100, priceEa: 500, totalCost: 500,
            cncPricingMode: 'removal', precision: 1.5, removedVolumeMm3: 123456 },
    ], { language: 'th' });

    assert.equal(table.columnCount, 13);
    assert.equal(table.rows[0][FIXED_KEYS.indexOf('notes')], '');
    assert.equal(table.rows[1][FIXED_KEYS.indexOf('notes')], '');
    assert.doesNotMatch(JSON.stringify(table), /Rough|Finish|1\.25h|123,456 mm³/);
});

test('PDF/JPG grand total is cent-accurate and falls back to Price/Ea times quantity', () => {
    const table = CustomerExport.buildPdfTable([
        { partNo: 'A', qty: 1, priceEa: 0.1, totalCost: 0.1 },
        { partNo: 'B', qty: 1, priceEa: 0.2, totalCost: 0.2 },
        { partNo: 'C', qty: 3, priceEa: 0.1 }
    ], { language: 'en' });
    const totalRow = table.rows.at(-1);

    assert.equal(totalRow[FIXED_KEYS.indexOf('priceEa')], 'Grand total');
    assert.equal(totalRow[FIXED_KEYS.indexOf('total')], 0.6);
});

test('PDF/JPG Purchase keeps the 13 customer columns and exports only purchase price, total and useful source notes', () => {
    const table = CustomerExport.buildPdfTable([{
        type: 'purchase', fileName: 'pkws2.jpg', partName: 'Toggle latch', partNo: 'PKWS2', drawingNo: '',
        supplier: 'ACME', supplierPartNo: 'PKWS2-S', purchasePrice: 77.35, priceEa: 77.35, qty: 2, totalCost: 154.7,
        material: 'DO-NOT-EXPORT', sizeMat: 'DO-NOT-EXPORT', unitMaterial: 999, unitCnc: 888,
        priceSource: 'part_library', partLibraryId: 'DO-NOT-EXPORT-ID', partLibraryPriceHistoryId: 'DO-NOT-EXPORT-HISTORY',
        technicalNotesTH: 'ตรวจรายการจัดซื้อแล้ว'
    }], { language: 'th' });
    const row = table.rows[0];

    assert.deepEqual(table.keys, FIXED_KEYS);
    assert.equal(table.columnCount, 13);
    assert.equal(row[FIXED_KEYS.indexOf('material')], '');
    assert.equal(row[FIXED_KEYS.indexOf('stockSize')], '');
    assert.equal(row[FIXED_KEYS.indexOf('unitMaterial')], '');
    assert.equal(row[FIXED_KEYS.indexOf('cncProcessEa')], '');
    assert.equal(row[FIXED_KEYS.indexOf('priceEa')], 77.35);
    assert.equal(row[FIXED_KEYS.indexOf('total')], 154.7);
    assert.equal(row[FIXED_KEYS.indexOf('notes')], 'ตรวจรายการจัดซื้อแล้ว · ผู้จำหน่าย: ACME · รหัสผู้จำหน่าย: PKWS2-S · ราคาจากคลังราคา Part');
    const serialized = JSON.stringify(table);
    assert.equal(serialized.includes('DO-NOT-EXPORT-ID'), false);
    assert.equal(serialized.includes('DO-NOT-EXPORT-HISTORY'), false);
    assert.equal(serialized.includes('DO-NOT-EXPORT'), false);
});

test('PDF/JPG Copy text reflects exclusive material include/exclude selection', () => {
    const page = fs.readFileSync(path.join(__dirname, '..', 'PDF_JPG_Costify.html'), 'utf8');
    const start = page.indexOf('function normalizeWireProcess(value)');
    const end = page.indexOf('function shortPricingHash(value)', start);
    assert.ok(start >= 0 && end > start);
    const context = vm.createContext({
        window: { CncQuoteSnapshot: require('../vendor/cnc-quote-snapshot') },
        normalizePdfRowType: value => value || 'manufacture',
        parseStockInfo: value => ({ valid: true, dims: String(value).split(/[x×*]/i).map(Number) }),
        Number,
        String,
        Math,
    });
    vm.runInContext(`${page.slice(start, end)}\nthis.buildPdfQuoteClipboardText=buildPdfQuoteClipboardText;`, context);

    const includedTh = context.buildPdfQuoteClipboardText({
        pricingValid: true, type: 'manufacture', partName: 'ROLLER CONVEYOR',
        material: 'S45C', weightKg: 83.21, sizeMat: '100x1350', qty: 1,
        unitMaterial: 5420, unitCnc: 25730, priceEa: 31150, totalCost: 31150,
        excludeMaterial: false,
    }, 'th');
    assert.match(includedTh, /Material Cost: 5,420\.00 บาท/);
    assert.match(includedTh, /ราคาที่เสนอรวม Mat' แล้ว/);
    assert.doesNotMatch(includedTh, /เฉพาะค่า CNC\+Process ไม่รวม Mat'/);

    const excludedTh = context.buildPdfQuoteClipboardText({
        pricingValid: true, type: 'manufacture', partName: 'ROLLER CONVEYOR',
        material: 'S45C', weightKg: 83.21, sizeMat: '100x1350', qty: 1,
        unitMaterial: 0, unitCnc: 25730, priceEa: 25730, totalCost: 25730,
        excludeMaterial: true,
    }, 'th');
    assert.doesNotMatch(excludedTh, /Material Cost:/);
    assert.match(excludedTh, /ราคาชิ้นงาน: 25,730\.00 บาท\/Ea\./);
    assert.match(excludedTh, /ราคาที่เสนอ เฉพาะค่า CNC\+Process ไม่รวม Mat'/);

    const excludedEn = context.buildPdfQuoteClipboardText({
        pricingValid: true, type: 'manufacture', partName: 'ROLLER CONVEYOR',
        material: 'S45C', weightKg: 83.21, sizeMat: '100x1350', qty: 1,
        unitMaterial: 0, unitCnc: 25730, priceEa: 25730, totalCost: 25730,
        excludeMaterial: true,
    }, 'en');
    assert.match(excludedEn, /Price for CNC\+Process only, excludes Mat'/);
});

test('PDF/JPG Excel export records excluded-material status in notes while keeping unitMaterial blank', () => {
    const thTable = CustomerExport.buildPdfTable([{
        fileName: 'RI-1010-001-A.pdf', partName: 'ROLLER CONVEYOR', partNo: 'RI-1010-001-A',
        material: 'S45C', sizeMat: '100x1350', qty: 1,
        unitMaterial: 0, unitCnc: 25730, priceEa: 25730, totalCost: 25730,
        excludeMaterial: true,
        technicalNotesTH: 'ตรวจ tolerance ผิวแล้ว',
    }], { language: 'th' });
    const thRow = thTable.rows[0];
    assert.equal(thRow[FIXED_KEYS.indexOf('unitMaterial')], '');
    assert.equal(thRow[FIXED_KEYS.indexOf('cncProcessEa')], 25730);
    assert.equal(thRow[FIXED_KEYS.indexOf('priceEa')], 25730);
    assert.match(thRow[FIXED_KEYS.indexOf('notes')], /ราคาที่เสนอ เฉพาะค่า CNC\+Process ไม่รวม Mat'/);

    const enTable = CustomerExport.buildPdfTable([{
        fileName: 'RI-1010-001-A.pdf', partName: 'ROLLER CONVEYOR', partNo: 'RI-1010-001-A',
        material: 'S45C', sizeMat: '100x1350', qty: 1,
        unitMaterial: 0, unitCnc: 25730, priceEa: 25730, totalCost: 25730,
        excludeMaterial: true,
    }], { language: 'en' });
    assert.match(enTable.rows[0][FIXED_KEYS.indexOf('notes')], /Price for CNC\+Process only, excludes Mat'/);
});
