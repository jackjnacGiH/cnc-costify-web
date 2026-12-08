const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'Assembly_File.html'), 'utf8');
function section(startMarker, endMarker) {
    const start = html.indexOf(startMarker);
    const end = html.indexOf(endMarker, start + startMarker.length);
    assert.ok(start >= 0 && end > start, `Missing source section: ${startMarker}`);
    return html.slice(start, end);
}

// Text transcribed from the locally supplied one-page drawing. No API calls,
// embedded PDF, user credentials, local storage or installed data are used.
const manifoldPage = (overrides = {}) => ({
    page: 1, pdfFileIndex: 0, pdfFileName: 'Manifold-Type1-R1.pdf',
    text: "SHEET 1 OF 1 DRAWN CHECKED QA MFG APPROVED DWG NO Manifold-Type1 TITLE SIZE C SCALE REV .65 Mat' : Aluminum Q'ty : 1 Pcs. / 12 Pcs.",
    items: ['DWG NO', 'Manifold-Type1', "Mat' : Aluminum", "Q'ty : 1 Pcs. / 12 Pcs."],
    ...overrides,
});
const stepPart = (overrides = {}) => ({
    part_no: 'Manifold-Type1', kind: 'part', quantity: 1, product_id: 'step-part-1',
    stepFileIndex: 0, stepFileName: 'Manifold-Type1.stp', paths: ['Manifold-Type1'],
    ...overrides,
});
function harness({pages = [manifoldPage()], inventory = [stepPart()], rows = []} = {}) {
    let id = 0;
    const context = vm.createContext({
        state: {pdfPages: pages, stepInventory: inventory, rows, pdfFiles: [{name: 'Manifold-Type1-R1.pdf'}], pdfDocs: [{numPages: 1}]},
        crypto: {randomUUID: () => `test-row-${++id}`},
        PURCHASE_RE: /SCREW|NUT|WASHER/i,
        pricingData: () => ({names: ['A5083', 'A6061', 'SUS304'], coatingOptions: ['noOption', 'Anodize']}),
        calculate: row => ({...row}), invalidateRow: row => ({...row}), resetReviewForPricingChange: row => ({...row}),
        positiveInteger: (value, fallback = 1) => Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : fallback,
        naturalPart: (a, b) => a.partNo.localeCompare(b.partNo),
        currentLang: 'th',
        setStatus() {},
    });
    const helpers = [
        section("function normalizePart(s='')", 'function prepareStepInventory('),
        section("function systemMaterial(s='')", 'function readJson('),
        section('function positiveQty(value,fallback=1)', 'function inventoryCandidateId('),
        section('function hasBomTableEvidence(page={})', 'function estimatePdfStock('),
        section('function detailItemNo(page)', 'function parseBomRows(pages)'),
        section('function drawingPageCandidates(r)', 'function pdfReferenceControl(r)'),
        section('function rowsFromInventory(pages=[])', 'const assemblyPdfTasks='),
    ];
    vm.runInContext(helpers.join('\n'), context);
    return context;
}

test('generic DWG NO links Manifold-Type1 STEP to its R1 drawing without changing STEP quantity', () => {
    const h = harness();
    assert.equal(h.pageTitle(manifoldPage()), 'Manifold-Type1');
    const rows = h.rowsFromInventory(h.state.pdfPages);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].page, 1);
    assert.equal(rows[0].pdfFileName, 'Manifold-Type1-R1.pdf');
    assert.equal(rows[0].stepProductId, 'step-part-1');
    assert.equal(rows[0].qtyPerAssembly, 1, 'the drawing quantity note must not replace the STEP quantity');
    assert.equal(rows[0].quantitySource, 'step');
    assert.equal(h.pageMaterial(manifoldPage()), 'Aluminum');
    assert.equal(h.systemMaterial('Aluminum'), '', 'unspecified Aluminum is not A5083 or A6061');
});

test('labeled PDF text items retain spaces in identifiers and preserve legacy P-number forms', () => {
    const h = harness({inventory: [stepPart({part_no: 'JIG RT-0059'}), stepPart({part_no: '10004', product_id: 'numeric'})]});
    assert.equal(h.pageTitle(manifoldPage({text: 'DWG NO JIG RT-0059 TITLE', items: ['DWG NO', 'JIG RT-0059', 'TITLE']})), 'JIG RT-0059');
    assert.equal(h.pageTitle(manifoldPage({text: 'DWG NO 10004 TITLE', items: ['DWG', 'NO', '10004', 'TITLE']})), '10004');
    assert.equal(h.pageTitle(manifoldPage({text: 'PART NO P 123 .ipt', items: ['PART NO', 'P 123 .ipt']})), 'P123');
    assert.equal(h.pageTitle(manifoldPage({text: 'DWG NO TITLE SIZE C', items: ['DWG NO', 'TITLE', 'SIZE', 'C']})), '');
});

test('the previous V5.93 one-page BOM-shaped row recovers its Drawing reference and exact STEP values', () => {
    const h = harness();
    const old = {
        id: 'existing-row', partNo: 'Manifold-Type1', stepPartNo: 'Manifold-Type1', stepProductId: 'step-part-1',
        type: 'manufacture', selected: true, page: null, pdfFileIndex: 0, pdfFileName: 'Manifold-Type1-R1.pdf',
        bomPage: 1, bomItemNo: '1', bomQty: 12, detailPageMissing: true, detailPageAmbiguous: false,
        bomReferences: [{page: null, pdfFileIndex: 0, pdfFileName: 'Manifold-Type1-R1.pdf'}],
        geometrySource: 'step_exact', sizeMat: '100x100x200', finishedVolume: 1710892.39,
        stockVolume: 2000000, removal: 14.4553805, stepQty: 1, qtyPerAssembly: 1, quantitySource: 'step',
        material: '', notes: 'XCAF STEP Exact',
    };
    const repaired = h.recoverDrawingLinks([old])[0];
    assert.equal(repaired.id, old.id);
    assert.equal(repaired.page, 1);
    assert.equal(repaired.detailPageMissing, false);
    assert.equal(h.drawingPageCandidates(repaired).length, 1);
    for (const key of ['geometrySource', 'sizeMat', 'finishedVolume', 'stockVolume', 'removal', 'stepQty', 'qtyPerAssembly', 'quantitySource', 'bomQty']) {
        assert.equal(repaired[key], old[key], `Drawing recovery must preserve ${key}`);
    }
    const attached = h.attachBomDetailPages([{partNo: 'Manifold-Type1', itemNo: '1', page: 1, pdfFileIndex: 0}], h.state.pdfPages)[0];
    assert.equal(attached.page, 1, 'the drawing and quantity note may share the same physical page');
    assert.equal(attached.detailPageMatched, true);
});

test('standalone drawing quantity notes never enter whole-PDF or page-level BOM extraction', async () => {
    const h = harness();
    let calls = 0;
    h.runWorkerPool = async (items, concurrency, worker) => Promise.all(items.map(async (item, index) => ({ok: true, value: await worker(item, index)})));
    h.aiExtractBomFile = async () => { calls++; return [{partNo: 'incorrect-BOM-row'}]; };
    h.aiExtractBomPage = async () => { calls++; return []; };
    vm.runInContext(section('function locallyDetectedBomPages(pdfFileIndex)', 'async function aiExtractBomFile(file,pdfFileIndex)') + section('function bomPageIdentity(row={})', 'async function aiMatchUncertainRows()'), h);
    const extracted = await h.aiExtractBomPages();
    assert.equal(extracted.length, 0);
    assert.equal(calls, 0, 'no paid AI BOM request is needed for this recognized one-part drawing');
});

test('two drawing revisions stay ambiguous and a literal STEP R1 part is never collapsed to its base', () => {
    const pages = [
        manifoldPage({text: '', items: []}),
        manifoldPage({pdfFileIndex: 1, pdfFileName: 'Manifold-Type1-R2.pdf', text: '', items: []}),
    ];
    const ambiguous = harness({pages});
    const row = ambiguous.rowsFromInventory(pages)[0];
    assert.equal(row.page, null);
    assert.equal(row.pdfMatchAmbiguous, true);
    assert.equal(ambiguous.drawingPageCandidates(row).length, 2);
    const literal = harness({pages: [pages[0]], inventory: [stepPart(), stepPart({part_no: 'Manifold-Type1-R1', product_id: 'different-part'})]});
    const literalRows = literal.rowsFromInventory([pages[0]]);
    assert.equal(literalRows.find(item => item.partNo === 'Manifold-Type1').page, null);
    assert.equal(literalRows.find(item => item.partNo === 'Manifold-Type1-R1').page, 1);
    assert.equal(literal.drawingRevisionBase('Manifold-Type10.pdf'), 'Manifold-Type10');
    assert.equal(literal.drawingRevisionBase('PART-R1-LEFT.pdf'), 'PART-R1-LEFT');
});

test('title-block identity outranks a conflicting filename and repeated STEP names remain ambiguous', () => {
    const conflicting = manifoldPage({pdfFileName: 'Unrelated-Part-R1.pdf'});
    const h = harness({pages: [conflicting], inventory: [stepPart(), stepPart({part_no: 'Unrelated-Part', product_id: 'other'})]});
    const rows = h.rowsFromInventory([conflicting]);
    assert.equal(rows.find(row => row.partNo === 'Manifold-Type1').page, 1);
    assert.equal(rows.find(row => row.partNo === 'Unrelated-Part').page, null);
    const repeated = harness({inventory: [stepPart(), stepPart({product_id: 'duplicate-name', stepFileIndex: 1})]});
    assert.ok(repeated.rowsFromInventory(repeated.state.pdfPages).every(row => row.page === null && row.pdfMatchAmbiguous));
});

test('real BOM pages keep the separate Item detail page and never auto-match the BOM-only sheet', () => {
    const pages = [
        manifoldPage({text: 'BOM TABLE ITEM PART NUMBER DESCRIPTION MATERIAL QTY Manifold-Type1', items: []}),
        manifoldPage({page: 2, text: 'ITEM 1 QTY 1 PCS DWG NO Manifold-Type1', items: ['Manifold-Type1']}),
    ];
    const h = harness({pages});
    const attached = h.attachBomDetailPages([{itemNo: '1', partNo: 'Manifold-Type1', page: 1, pdfFileIndex: 0}], pages)[0];
    assert.equal(attached.page, 2);
    assert.equal(attached.bomPage, 1);
    assert.equal(h.rowsFromInventory(pages)[0].page, 2);
    const bomOnly = harness({pages: [pages[0]]});
    const missing = bomOnly.attachBomDetailPages([{itemNo: '1', partNo: 'Manifold-Type1', page: 1, pdfFileIndex: 0}], [pages[0]])[0];
    assert.equal(missing.page, null);
    assert.equal(bomOnly.drawingPageCandidates({...missing, bomReferences: []}).length, 0, 'a genuine missing drawing must stay missing');
});

test('BOM enrichment preserves an existing STEP row, matched drawing and engineer-entered pricing', () => {
    const previous = {
        id: 'engineer-row', partNo: 'Manifold-Type1', stepPartNo: 'Manifold-Type1', stepProductId: 'step-part-1', stepFileIndex: 0,
        type: 'manufacture', selected: true, page: 1, pdfFileIndex: 0, pdfFileName: 'Manifold-Type1-R1.pdf',
        geometrySource: 'step_exact', finishedVolume: 1710892.39, sizeMat: '120x120x210',
        qtyPerAssembly: 7, stepQty: 1, quantitySource: 'engineer', material: 'A5083', precision: 2,
        manualCnc: 4320, coating: 'Anodize', surface: 'sandblasting', notes: 'Engineer settings',
    };
    const h = harness({rows: [previous]});
    h.rowsFromInventoryBom = () => [{...previous, id: 'new-bom-row', page: null, material: 'Aluminum', bomQty: 12, bomPage: 1, qtyPerAssembly: 12, quantitySource: 'bom', precision: 1, manualCnc: '', coating: 'noOption', notes: 'AI BOM'}];
    vm.runInContext(section('function preserveRowsDuringBomRead(previousRows,bomRows)', 'function hasUsableBomCoverage('), h);
    const result = h.preserveRowsDuringBomRead([previous], [{}]);
    assert.equal(result.length, 1);
    for (const key of ['id', 'page', 'geometrySource', 'finishedVolume', 'sizeMat', 'qtyPerAssembly', 'stepQty', 'quantitySource', 'material', 'precision', 'manualCnc', 'coating', 'surface']) {
        assert.equal(result[0][key], previous[key], `BOM enrichment must preserve ${key}`);
    }
    assert.equal(result[0].bomQty, 12, 'BOM quantity is retained as evidence, not used as the STEP quantity');
});

test('PDF-only BOM reconstruction does not append its old per-page placeholder as a duplicate part', () => {
    const previous = {id: 'pdf-placeholder', partNo: 'drawing-filename', type: 'manufacture', page: 1, pdfFileIndex: 0};
    const h = harness({inventory: [], rows: [previous]});
    h.rowsFromInventoryBom = () => [{id: 'real-bom-row', partNo: 'real-BOM-part', type: 'manufacture', page: 1, pdfFileIndex: 0}];
    vm.runInContext(section('function preserveRowsDuringBomRead(previousRows,bomRows)', 'function hasUsableBomCoverage('), h);
    const rebuilt = h.preserveRowsDuringBomRead([previous], [{}]);
    assert.equal(rebuilt.length, 1);
    assert.equal(rebuilt[0].id, 'real-bom-row');
});

test('generic Aluminum evidence cannot invent a grade or erase a grade chosen by the engineer', () => {
    const h = harness();
    h.drawingStockDecision = () => ({accepted: false});
    vm.runInContext(section('function aiPrecision(value)', 'function drawingStockDecision(') + section('function notesWithAiDrawing(row,analysis)', 'function drawingBatches(rows)'), h);
    const analysis = {material: 'A5083', sizeMat: '', removalRatio: 0.3, precision: 1, coating: 'noOption', surface: 'noOption', wireCut: 'noOption'};
    const row = {id: 'generic-row', type: 'manufacture', page: 1, pdfFileIndex: 0, geometrySource: 'step_exact', finishedVolume: 1710892.39, sizeMat: '100x100x200', qtyPerAssembly: 1, stepQty: 1, removal: 14.4553805, material: '', notes: ''};
    h.state.rows = [row];
    assert.equal(h.applyAiDrawingAnalysis(row, analysis), true);
    assert.equal(h.state.rows[0].material, 'Aluminum', 'an unsupported AI guess must not become A5083');
    assert.equal(h.state.rows[0].qtyPerAssembly, 1);
    assert.equal(h.state.rows[0].removal, row.removal);
    h.state.rows = [{...row, material: 'A5083', manual: true}];
    h.applyAiDrawingAnalysis(h.state.rows[0], {...analysis, material: 'Aluminum'});
    assert.equal(h.state.rows[0].material, 'A5083');
    assert.match(h.state.rows[0].notes, /Engineer/);
    h.state.pdfPages = [manifoldPage({text: 'DWG NO Manifold-Type1'})];
    h.applyAiDrawingAnalysis(h.state.rows[0], {...analysis, material: 'Aluminum'});
    assert.equal(h.state.rows[0].material, 'A5083', 'a generic AI result must preserve the engineer grade even without readable material text');
});
