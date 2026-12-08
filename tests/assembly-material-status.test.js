'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'Assembly_File.html'), 'utf8');
function section(from, to) {
    const start = html.indexOf(from), end = html.indexOf(to, start + from.length);
    assert.ok(start >= 0 && end > start, `Missing production source section: ${from}`);
    return html.slice(start, end);
}

// Minimal title-block text/coordinates transcribed from the user-supplied
// one-page Base Table drawing. No private PDF bytes, AI calls or keys are used.
const partName = 'Base Table FCT 900x800xt12 mm';
function basePage(overrides = {}) {
    const tokens = [
        {text: 'Base Table FCT 900x800xt12 mm', x: 357.21, y: 61.68, width: 99.86, height: 8},
        {text: 'PROJECT NAME :', x: 447.53, y: 24.69, width: 55.03, height: 8},
        {text: 'CUSTOMER :', x: 289.25, y: 24.59, width: 41.18, height: 8},
        {text: 'SURFACE FINISH :', x: 289.25, y: 36.83, width: 56.89, height: 8},
        {text: 'HARDNESS :', x: 426.76, y: 37.00, width: 39.27, height: 8},
        {text: 'PART NAME :', x: 289.25, y: 61.22, width: 41.24, height: 8},
        {text: 'DRAWING NO :', x: 288.86, y: 49.24, width: 46.07, height: 8},
        {text: 'AL5083', x: 574.00, y: 62.24, width: 19.78, height: 7},
        {text: '20.41', x: 578.39, y: 47.15, width: 14.35, height: 7},
        {text: 'QTY :', x: 531.28, y: 36.45, width: 17.13, height: 8},
        {text: 'WEIGHT (Kg.) :', x: 531.11, y: 47.58, width: 45.92, height: 8},
        {text: 'MATERIAL :', x: 531.47, y: 61.96, width: 36.45, height: 8},
        {text: '1', x: 549.86, y: 36.01, width: 3.19, height: 7},
    ];
    const page = {
        page: 1, pdfFileIndex: 0, pdfFileName: `${partName}.pdf`,
        pageWidth: 841.89, pageHeight: 595.276,
        tokens, items: tokens.map(token => token.text), text: tokens.map(token => token.text).join(' '),
        ...overrides,
    };
    if (overrides.tokens) {
        if (!Object.hasOwn(overrides, 'items')) page.items = overrides.tokens.map(token => token.text);
        if (!Object.hasOwn(overrides, 'text')) page.text = page.items.join(' ');
    }
    return page;
}
function part(overrides = {}) {
    return {part_no: partName, kind: 'part', quantity: 1, product_id: 'base-table-product',
        paths: [partName], stepFileIndex: 0, stepFileName: `${partName}.stp`, ...overrides};
}
function harness({pages = [basePage()], inventory = [part()], names = ['A5083', 'A6061', 'SUS304'], language = 'th'} = {}) {
    let counter = 0;
    const context = vm.createContext({
        state: {pdfPages: pages, stepInventory: inventory, rows: [], pdfFiles: pages.map(page => ({name: page.pdfFileName}))},
        crypto: {randomUUID: () => `row-${++counter}`},
        pricingData: () => ({names, coatingOptions: ['noOption']}),
        calculate: row => ({...row}), invalidateRow: row => ({...row}), resetReviewForPricingChange: row => ({...row}),
        PURCHASE_RE: /SCREW|NUT|WASHER/i,
        naturalPart: (a, b) => a.partNo.localeCompare(b.partNo),
        positiveInteger: (value, fallback = 1) => Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : fallback,
        currentLang: language,
    });
    vm.runInContext([
        section("function normalizePart(s='')", 'function prepareStepInventory('),
        section("function systemMaterial(s='')", 'function readJson('),
        section('function positiveQty(value,fallback=1)', 'function inventoryCandidateId('),
        section('function visualLines(page)', 'function splitCell(value)'),
        section('function hasBomTableEvidence(page={})', 'function estimatePdfStock('),
        section('function rowsFromInventory(pages=[])', 'const assemblyPdfTasks='),
    ].join('\n'), context);
    return context;
}

test('blank Drawing No never adopts the material field; spatial Part Name pairs the actual Base Table filename', () => {
    const page = basePage(), h = harness();
    assert.equal(h.hasBomTableEvidence(page), false);
    assert.notEqual(h.pageTitle(page), 'AL5083', 'PDF object order is not title-block field order');
    assert.equal(h.pageTitle(page), partName);
    assert.equal(h.pageMaterial(page), 'A5083');
    const row = h.rowsFromInventory([page])[0];
    assert.equal(row.page, 1);
    assert.equal(row.pdfFileName, `${partName}.pdf`);
    assert.equal(row.qtyPerAssembly, 1);
    assert.equal(row.quantitySource, 'step');
    assert.equal(row.stepProductId, 'base-table-product');
});

test('a blank drawing identity with positioned tokens safely falls back to its exact filename', () => {
    const page = basePage({tokens: basePage().tokens.filter(token => !['PART NAME :', partName].includes(token.text))});
    const h = harness({pages: [page]});
    assert.equal(h.pageTitle(page), '');
    assert.equal(h.rowsFromInventory([page])[0].page, 1);
});

test('grade-preserving aluminium aliases resolve only to a material configured in the pricing database', () => {
    const h = harness();
    for (const text of ['AL5083', 'AL 5083', 'ALUMINIUM5083', 'ALUMINUM5083', 'Aluminium 5083', 'Aluminum 5083']) {
        assert.equal(h.systemMaterial(text), 'A5083', text);
    }
    for (const text of ['Aluminum', 'Aluminium', 'AL5052', 'Aluminium5052', 'Aluminum 5052']) {
        assert.equal(h.systemMaterial(text), '', `${text} cannot authorize an invented or different alloy grade`);
    }
    const missing = harness({names: ['A6061', 'SUS304']});
    assert.equal(missing.systemMaterial('Aluminium5083'), '', 'do not substitute A6061 for unavailable A5083');
});

test('a valid positioned Drawing No outranks a conflicting filename and unrelated Part Name', () => {
    const page = basePage({tokens: [...basePage().tokens, {text: 'Other-Part', x: 357.2, y: 49.3, width: 70, height: 8}]});
    const h = harness({pages: [page], inventory: [part(), part({part_no: 'Other-Part', product_id: 'other-product'})]});
    assert.equal(h.pageTitle(page), 'Other-Part');
    const rows = h.rowsFromInventory([page]);
    assert.equal(rows.find(row => row.partNo === 'Other-Part').page, 1);
    assert.equal(rows.find(row => row.partNo === partName).page, null);
});

test('revisions and duplicated STEP names retain ambiguity instead of picking an arbitrary drawing', () => {
    const pages = [basePage({pdfFileName: `${partName}-R1.pdf`}), basePage({pdfFileIndex: 1, pdfFileName: `${partName}-R2.pdf`})];
    const h = harness({pages});
    const row = h.rowsFromInventory(pages)[0];
    assert.equal(row.page, null);
    assert.equal(row.pdfMatchAmbiguous, true);
    const repeated = harness({inventory: [part(), part({product_id: 'duplicate-name', stepFileIndex: 1})]});
    assert.ok(repeated.rowsFromInventory(repeated.state.pdfPages).every(item => item.page === null && item.pdfMatchAmbiguous));
});

test('legacy drawings without coordinates preserve the existing labeled Manifold pairing', () => {
    const page = basePage({pdfFileName: 'Manifold-Type1-R1.pdf', tokens: [], items: ['DWG NO', 'Manifold-Type1', 'TITLE'], text: 'DWG NO Manifold-Type1 TITLE'});
    const h = harness({pages: [page], inventory: [part({part_no: 'Manifold-Type1'})]});
    assert.equal(h.pageTitle(page), 'Manifold-Type1');
    assert.equal(h.rowsFromInventory([page])[0].page, 1);
});

function workflowHarness({language = 'th', apiFails = false} = {}) {
    const ungradedTokens = basePage().tokens.map(token => token.text === 'AL5083' ? {...token, text: 'Aluminium'} : token);
    const h = harness({pages: [basePage({tokens: ungradedTokens})], language});
    const classes = new Set(), statusClasses = new Set();
    const toggle = set => (name, enabled) => enabled ? set.add(name) : set.delete(name);
    const stepBadge = {classList: {toggle: toggle(classes)}};
    const stepButton = {disabled: false, classList: {toggle: toggle(classes)}};
    const status = {textContent: '', classList: {toggle: toggle(statusClasses)}};
    const progress = {style: {width: ''}};
    const messages = [];
    const row = {
        id: 'workflow-row', partNo: partName, stepPartNo: partName, stepProductId: 'base-table-product',
        selected: true, type: 'manufacture', page: 1, pdfFileIndex: 0, pdfFileName: `${partName}.pdf`,
        qtyPerAssembly: 1, stepQty: 1, quantitySource: 'step', geometrySource: 'step_exact',
        sizeMat: '800x900x12', stockVolume: 8640000, finishedVolume: 7670881, removal: 11.21665,
        material: '', precision: 1, notes: 'Existing STEP evidence',
    };
    Object.assign(h.state, {rows: [row], pdfDocs: [{numPages: 1}], pdfBomRows: [], stepFiles: [{name: `${partName}.stp`}],
        sourceStatus: 'ready', sourceFingerprint: 'sha256-current-source', busy: false, workflowDone: new Set(), aiUsage: {calls: 0}});
    Object.assign(h, {
        console: {error() {}, warn() {}},
        document: {querySelectorAll: selector => selector.startsWith('.step-no') ? [stepBadge] : [stepButton]},
        $: id => id === 'aiBtn' ? stepButton : id === 'statusText' ? status : progress,
        sourceIsReady: () => true,
        exactGeometryCache: () => new Map(),
        aiExtractBomPages: async () => [],
        aiMatchUncertainRows: async () => ({suggested: 0, failed: 0}),
        autoSelectSinglePdfCandidates: rows => ({rows, selectedCount: 0}),
        aiResolveDrawingPageCandidates: async () => ({resolved: 0, failed: 0}),
        drawingPageCandidates: () => [],
        restoreCachedExactGeometry: rows => rows,
        consolidateRowsByStepProduct: rows => rows,
        stampRowsWithActiveSource: rows => rows,
        needsXcafGeometryRefresh: () => false,
        applyXcafGeometry: async () => ({exact: 0, errors: 0}),
        AI_DRAWING_BATCH_SIZE: 4, AI_DRAWING_CONCURRENCY: 2,
        chunked: (items, size) => Array.from({length: Math.ceil(items.length / size)}, (_, index) => items.slice(index * size, (index + 1) * size)),
        aiPrecision: value => Number(value) || 1,
        aiCoating: () => 'noOption', aiSurface: () => 'noOption', aiWireCut: () => 'noOption',
        drawingStockDecision: old => ({accepted: false, sizeMat: old.sizeMat}),
        validatedDrawingAnalysis: analysis => analysis,
        runWorkerPool: async (items, concurrency, worker) => Promise.all(items.map(async (item, index) => {
            try { return {ok: true, value: await worker(item, index)}; }
            catch (error) { return {ok: false, error}; }
        })),
        aiDrawingBatch: async batch => {
            if (apiFails) throw new Error('Provider timed out');
            h.state.aiUsage.calls++;
            return {accepted: batch.map(item => ({rowId: item.id, material: 'Aluminium', sizeMat: '', removalRatio: 0.2, precision: 1,
                coating: 'noOption', surface: 'noOption', wireCut: 'noOption', precisionReasonTH: 'Read drawing', technicalNotesTH: ''})), fallback: []};
        },
        aiOne: async () => { throw new Error('Provider timed out'); },
        render() {}, saveDraft() {}, updateReady() {},
    });
    vm.runInContext([
        section("function setStatus(text,pct=0,tone='info')", 'function resetWorkflow()'),
        section('function notesWithAiDrawing(row,analysis)', 'function drawingBatches(rows)'),
        section('function drawingBatches(rows)', 'function csvCell(value)'),
    ].join('\n'), h);
    const realSetStatus = h.setStatus;
    h.setStatus = (...args) => { messages.push(args[0]); return realSetStatus(...args); };
    return {h, classes, statusClasses, status, progress, messages, row};
}

for (const language of ['th', 'en']) {
    test(`successful AI drawing with unresolved material completes Step 4 gray and explains manual material choice (${language})`, async () => {
        const {h, classes, status, row} = workflowHarness({language});
        await h.runAi();
        assert.equal(h.state.aiUsage.calls, 1, 'the mocked chosen provider completed once');
        assert.equal(h.state.workflowDone.has(4), true);
        assert.equal(classes.has('done'), true, 'the step number receives its existing gray completion class');
        assert.equal(classes.has('step-done'), true, 'the existing step action button receives its gray completion class');
        assert.match(status.textContent, language === 'th'
            ? /(?:เลือกวัสดุเอง|เลือกวัสดุด้วยตนเอง|กรุณาเลือกวัสดุ)/
            : /(?:select|choose).*material.*(?:manually|yourself)/i);
        assert.equal(h.state.rows[0].qtyPerAssembly, row.qtyPerAssembly);
        assert.equal(h.state.rows[0].sizeMat, row.sizeMat);
        assert.equal(h.state.rows[0].finishedVolume, row.finishedVolume);
        assert.equal(h.state.rows[0].removal, row.removal);
        assert.equal(h.state.busy, false);
    });

    test(`material warning is scoped to successfully read manufacture rows and clears after choosing a valid grade (${language})`, () => {
        const h = harness({language});
        const unknown = {id: 'unknown', selected: true, type: 'manufacture', material: 'Aluminium'};
        const selected = h.markAiMaterialReview([{...unknown, aiDrawingReadStatus: 'success'}])[0];
        assert.equal(selected.aiMaterialChecked, true);
        assert.match(h.materialMatchWarning(selected), language === 'th' ? /เลือกวัสดุเอง/ : /select the material manually/i);
        assert.equal(h.materialMatchWarning({...selected, material: 'A5083'}), '');
        assert.equal(h.materialMatchWarning({...selected, type: 'purchase'}), '');
        assert.equal(h.materialMatchWarning(unknown), '', 'do not show an AI-attempt warning before the action was attempted');
        assert.equal(h.markAiMaterialReview([unknown])[0].aiMaterialChecked, undefined, 'an attempt without a successful drawing read is not material evidence');
        assert.equal(h.markAiMaterialReview([{...unknown, selected: false}])[0].aiMaterialChecked, undefined);
        assert.equal(h.markAiMaterialReview([{...unknown, type: 'purchase'}])[0].aiMaterialChecked, undefined);
    });
}

test('total provider failure must not mark Step 4 complete or invent a usable material', async () => {
    const {h, classes, statusClasses, status, progress} = workflowHarness({apiFails: true});
    await h.runAi();
    assert.equal(h.state.aiUsage.calls, 0);
    assert.equal(h.state.workflowDone.has(4), false);
    assert.equal(classes.has('done'), false);
    assert.equal(classes.has('step-done'), false);
    assert.equal(h.systemMaterial(h.state.rows[0].material), '');
    assert.equal(statusClasses.has('error'), true, 'provider failure must be shown as an error, not completed progress');
    assert.equal(progress.style.width, '0%');
    assert.doesNotMatch(status.textContent, /AI เสร็จแล้ว|AI completed/i);
    assert.equal(h.state.busy, false);
});

test('printed AL5083 fills the material even if AI returns generic Aluminium, without changing authoritative STEP data', async () => {
    const {h, row} = workflowHarness();
    h.state.pdfPages = [basePage()];
    await h.runAi();
    assert.equal(h.state.rows[0].material, 'A5083');
    assert.equal(h.materialMatchWarning(h.state.rows[0]), '');
    for (const field of ['id', 'qtyPerAssembly', 'stepQty', 'quantitySource', 'sizeMat', 'stockVolume', 'finishedVolume', 'removal', 'stepProductId']) {
        assert.equal(h.state.rows[0][field], row[field], `drawing enrichment must preserve ${field}`);
    }
    assert.equal(h.state.workflowDone.has(4), true);
});

test('explicit engineer material is preserved even when a drawing supplies a different known grade', async () => {
    const {h} = workflowHarness();
    h.state.pdfPages = [basePage()];
    h.state.rows = [{...h.state.rows[0], material: 'A6061', manual: true}];
    await h.runAi();
    assert.equal(h.state.rows[0].material, 'A6061', 'an explicit engineer choice must not be overwritten');
    assert.equal(h.materialMatchWarning(h.state.rows[0]), '');
});

test('successful AI attempt with no resolved drawing completes Step 4 but asks for the PDF page, not a false material mismatch', async () => {
    const {h, classes, status} = workflowHarness();
    h.state.rows = [{...h.state.rows[0], page: null, pdfFileName: ''}];
    h.recoverDrawingLinks = rows => rows;
    h.aiMatchUncertainRows = async () => { h.state.aiUsage.calls++; return {suggested: 0, failed: 0}; };
    await h.runAi();
    assert.equal(h.state.workflowDone.has(4), true);
    assert.equal(classes.has('step-done'), true);
    assert.match(status.textContent, /ไม่สามารถจับคู่หน้า PDF/);
    assert.doesNotMatch(status.textContent, /เลือกวัสดุเอง|ไม่สามารถจับคู่วัสดุ/);
    assert.equal(h.state.rows[0].aiDrawingReadStatus, 'unmatched_page');
    assert.match(h.materialMatchWarning(h.state.rows[0]), /เลือกหน้า PDF/);
    assert.equal(h.state.rows[0].page, null);
    assert.equal(h.systemMaterial(h.state.rows[0].material), '');
});

function pageWithMaterialAndNote(material, note) {
    return basePage({tokens: [
        ...basePage().tokens.map(token => token.text === 'AL5083' ? {...token, text: material} : token),
        {text: note, x: 40, y: 160, width: 200, height: 7},
    ]});
}

test('aluminium alias matching does not preempt an existing exact material elsewhere in a whole-page string', () => {
    const h = harness();
    assert.equal(h.systemMaterial('MATERIAL: SUS304 NOTES: BRACKET AL5083'), 'SUS304');
});

test('only the actual Material field may override AI: SUS304 is not replaced by AL5083 referenced in drawing notes', async () => {
    const {h} = workflowHarness();
    const page = pageWithMaterialAndNote('SUS304', 'NOTES: BRACKET AL5083');
    h.state.pdfPages = [page];
    assert.equal(h.pageMaterial(page), 'SUS304');
    const previousBatch = h.aiDrawingBatch;
    h.aiDrawingBatch = async batch => {
        const result = await previousBatch(batch);
        result.accepted.forEach(analysis => { analysis.material = 'SUS304'; });
        return result;
    };
    await h.runAi();
    assert.equal(h.state.rows[0].material, 'SUS304');
    assert.equal(h.materialMatchWarning(h.state.rows[0]), '');
});

test('generic Aluminium in the actual Material field stays unresolved even when a note mentions a known alloy', async () => {
    const {h} = workflowHarness();
    const page = pageWithMaterialAndNote('Aluminium', 'NOTES: OPTIONAL BRACKET AL5083');
    h.state.pdfPages = [page];
    assert.equal(h.pageMaterial(page), 'Aluminum');
    const previousBatch = h.aiDrawingBatch;
    h.aiDrawingBatch = async batch => {
        const result = await previousBatch(batch);
        result.accepted.forEach(analysis => { analysis.material = 'A5083'; });
        return result;
    };
    await h.runAi();
    assert.equal(h.systemMaterial(h.state.rows[0].material), '');
    assert.match(h.materialMatchWarning(h.state.rows[0]), /เลือกวัสดุเอง/);
});

test('an unavailable explicit grade cannot borrow a different available alloy from a drawing note', async () => {
    const {h} = workflowHarness();
    const page = pageWithMaterialAndNote('AL5052', 'NOTES: BRACKET AL5083');
    h.state.pdfPages = [page];
    assert.equal(h.systemMaterial(h.pageMaterial(page)), '');
    const previousBatch = h.aiDrawingBatch;
    h.aiDrawingBatch = async batch => {
        const result = await previousBatch(batch);
        result.accepted.forEach(analysis => { analysis.material = 'AL5052'; });
        return result;
    };
    await h.runAi();
    assert.equal(h.systemMaterial(h.state.rows[0].material), '');
    assert.notEqual(h.state.rows[0].material, 'A5083');
    assert.match(h.materialMatchWarning(h.state.rows[0]), /เลือกวัสดุเอง/);
});

test('an AI guess cannot replace an explicitly printed unavailable alloy grade with a different configured grade', async () => {
    const {h} = workflowHarness();
    h.state.pdfPages = [pageWithMaterialAndNote('AL5052', 'NOTES: BRACKET AL5083')];
    const previousBatch = h.aiDrawingBatch;
    h.aiDrawingBatch = async batch => {
        const result = await previousBatch(batch);
        result.accepted.forEach(analysis => { analysis.material = 'A5083'; });
        return result;
    };
    await h.runAi();
    assert.equal(h.systemMaterial(h.state.rows[0].material), '');
    assert.notEqual(h.state.rows[0].material, 'A5083');
    assert.match(h.materialMatchWarning(h.state.rows[0]), /เลือกวัสดุเอง/);
});

test("Mat' and Mat’ title-block labels retain generic Aluminium without borrowing a grade from notes", async () => {
    for (const label of ["Mat' :", 'Mat’ :']) {
        const {h} = workflowHarness();
        const original = pageWithMaterialAndNote('Aluminium', 'NOTES: OPTIONAL BRACKET AL5083');
        const page = basePage({tokens: original.tokens.map(token => token.text === 'MATERIAL :' ? {...token, text: label} : token)});
        h.state.pdfPages = [page];
        assert.equal(h.pageMaterial(page), 'Aluminum', label);
        await h.runAi();
        assert.equal(h.systemMaterial(h.state.rows[0].material), '', label);
        assert.match(h.materialMatchWarning(h.state.rows[0]), /เลือกวัสดุเอง/);
    }
});

// Minimal title-block coordinates obtained with the bundled PDF.js parser from
// the supplied TT0102026-SRK70-01-001.pdf (002/003 use the same title block).
// No customer PDF bytes, drawing geometry, credentials or AI calls are included.
function stackedMaterialPage(material = 'Aluminium', extraTokens = []) {
    return basePage({pdfFileName: 'TT0102026-SRK70-01-001.pdf', tokens: [
        {text: 'Drawing No.', x: 279.09998, y: 40.41019, width: 40.5750019311, height: 9},
        {text: 'TT0102026-SRK70-01-001', x: 333.2948, y: 40.40538, width: 79.455568896, height: 8},
        {text: 'Sheet No.', x: 324.11386, y: 27.39935, width: 29.1555651296, height: 8},
        {text: 'Material', x: 372.41238, y: 27.39935, width: 23.3222193216, height: 8},
        {text: 'Heat Teatment', x: 421.97314, y: 27.39935, width: 43.3666677504, height: 8},
        {text: material, x: 372.37081, y: 18.4726, width: 33.9000031176, height: 8},
        {text: 'Anodize', x: 420.94489, y: 18.4726, width: 25.511119836, height: 8},
        ...extraTokens,
    ]});
}

test('stacked title-block Material reads Aluminium below its label without borrowing Heat Teatment or Anodize', () => {
    const h = harness();
    for (const page of [stackedMaterialPage(), stackedMaterialPage('Aluminium', [
        {text: 'MATERIAL: A5083', x: 372, y: -35, width: 60, height: 8},
        {text: 'SUS304', x: 900, y: 18, width: 30, height: 8},
    ])]) {
        assert.equal(h.drawingMaterialField(page), 'Aluminium');
        assert.equal(h.pageMaterial(page), 'Aluminum');
        assert.equal(h.pageTitle(page), 'TT0102026-SRK70-01-001');
    }
    assert.equal(h.drawingMaterialField(stackedMaterialPage('Aluminium5083')), 'Aluminium5083');
    assert.equal(h.pageMaterial(stackedMaterialPage('Aluminium5083')), 'A5083');
    assert.equal(h.drawingMaterialField(stackedMaterialPage('')), '', 'a blank material cell must not adopt adjacent Anodize');
});

test('only visible page evidence is considered when Material text is absent from the cropped page', () => {
    const h = harness();
    const page = basePage({tokens: [{text: 'MATERIAL: A5083', x: 40, y: -20, width: 70, height: 8}]});
    assert.equal(h.visibleDrawingText(page), '');
    assert.equal(h.pageMaterial(page), '');
});

test('successful AI cannot invent a grade for the stacked generic Material cell and still enriches other drawing controls', async () => {
    const {h, row} = workflowHarness();
    h.state.pdfPages = [stackedMaterialPage()];
    h.aiDrawingBatch = async batch => {
        h.state.aiUsage.calls++;
        return {accepted: batch.map(item => ({rowId: item.id, material: 'A5083', sizeMat: '', precision: 1,
            removalRatio: 0.25, coating: 'Anodize', surface: 'noOption', wireCut: 'noOption'})), fallback: []};
    };
    h.aiCoating = value => value;
    await h.runAi();
    const result = h.state.rows[0];
    assert.equal(h.systemMaterial(result.material), '');
    assert.equal(result.aiDrawingReadStatus, 'success');
    assert.equal(result.aiMaterialStatus, 'grade_unspecified');
    assert.match(h.materialMatchWarning(result), /แบบไม่ระบุเกรดวัสดุ/);
    assert.equal(result.coating, 'Anodize');
    for (const field of ['stepQty', 'qtyPerAssembly', 'finishedVolume', 'sizeMat', 'removal']) assert.equal(result[field], row[field]);
});

test('an unavailable explicit Aluminium grade is distinguished from an unspecified grade', async () => {
    const {h} = workflowHarness();
    h.state.pdfPages = [stackedMaterialPage('Aluminium5052')];
    await h.runAi();
    assert.equal(h.state.rows[0].material, 'Aluminium5052');
    assert.equal(h.state.rows[0].aiMaterialStatus, 'unmatched_grade');
    assert.match(h.materialMatchWarning(h.state.rows[0]), /เกรดวัสดุในแบบไม่ตรง/);
    assert.doesNotMatch(h.materialMatchWarning(h.state.rows[0]), /แบบไม่ระบุเกรด/);
});

for (const language of ['th', 'en']) {
    test(`provider failures show the concrete safe AI error, never a fabricated material mismatch (${language})`, async () => {
        const {h, status} = workflowHarness({language, apiFails: true});
        h.aiOne = async () => { throw new Error('gemini: HTTP 429 quota; key=AIzaPrivateTestValue sk-private-test-secret'); };
        await h.runAi();
        const result = h.state.rows[0], warning = h.materialMatchWarning(result);
        assert.equal(result.aiDrawingReadStatus, 'failed');
        assert.equal(result.aiMaterialChecked, false);
        assert.match(warning, language === 'th' ? /AI อ่านแบบไม่สำเร็จ/ : /AI drawing read failed/);
        assert.match(warning, /HTTP 429 quota/);
        assert.doesNotMatch(warning + status.textContent, /AIzaPrivate|sk-private|ไม่สามารถจับคู่วัสดุ|แบบไม่ระบุเกรด/);
        assert.equal(h.state.workflowDone.has(4), false);
        assert.equal(h.aiMaterialReviewSummary(h.state.rows), '');
    });
}

test('retry clears only AI warning state and preserves manual grade and exact STEP data', async () => {
    const {h, row} = workflowHarness({apiFails: true});
    h.state.rows = [{...row, material: 'A6061', manual: true}];
    await h.runAi();
    assert.equal(h.state.rows[0].material, 'A6061');
    assert.equal(h.state.rows[0].aiDrawingReadStatus, 'failed');
    h.aiDrawingBatch = async batch => {
        h.state.aiUsage.calls++;
        return {accepted: batch.map(item => ({rowId: item.id, material: 'Aluminium', sizeMat: '', removalRatio: .25, precision: 1,
            coating: 'noOption', surface: 'noOption', wireCut: 'noOption'})), fallback: []};
    };
    await h.runAi();
    assert.equal(h.state.rows[0].material, 'A6061');
    assert.equal(h.state.rows[0].aiDrawingReadStatus, 'success');
    assert.equal(h.state.rows[0].aiDrawingError, '');
    assert.equal(h.materialMatchWarning(h.state.rows[0]), '');
    assert.equal(h.state.rows[0].stepQty, row.stepQty);
    assert.equal(h.state.rows[0].finishedVolume, row.finishedVolume);
});

test('a partial batch keeps successful drawing values and isolates the failed row warning', async () => {
    const {h} = workflowHarness();
    h.state.rows.push({...h.state.rows[0], id: 'second-row'});
    h.aiDrawingBatch = async batch => {
        h.state.aiUsage.calls++;
        return {accepted: [{rowId: batch[0].id, material: 'Aluminium', sizeMat: '', removalRatio: .2, precision: 1,
            coating: 'noOption', surface: 'noOption', wireCut: 'noOption'}], fallback: [batch[1]]};
    };
    await h.runAi();
    assert.equal(h.state.rows[0].aiDrawingReadStatus, 'success');
    assert.equal(h.state.rows[1].aiDrawingReadStatus, 'failed');
    assert.match(h.materialMatchWarning(h.state.rows[0]), /แบบไม่ระบุเกรดวัสดุ/);
    assert.match(h.materialMatchWarning(h.state.rows[1]), /Provider timed out/);
    assert.equal(h.state.workflowDone.has(4), true);
});

test('AI parsing joins visible JSON text parts, skips thought parts and records only successful reads', async () => {
    const h = harness();
    h.state.aiUsage = {calls: 0};
    h.renderAiUsage = () => {};
    h.recordAiUsage = () => { h.state.aiUsage.calls++; };
    h.fetch = async () => ({ok: true, json: async () => ({candidates: [{finishReason: 'STOP', content: {parts: [
        {thought: true, text: 'Reasoning is not JSON'}, {text: '{"material":'}, {text: '"Aluminium"}'},
    ]}}]})});
    vm.runInContext(section('function parseAiJson(out)', 'function fileToBase64(file)'), h);
    const result = await h.postAiJson({}, 'Drawing');
    assert.equal(result.material, 'Aluminium');
    assert.equal(h.state.aiUsage.attempts, 1);
    assert.equal(h.state.aiUsage.calls, 1);
    for (const [out, pattern] of [
        [{candidates: [{finishReason: 'STOP', content: {parts: [{text: 'not JSON SECRET DRAWING TEXT'}]}}]}, /invalid JSON response/],
        [{candidates: [{finishReason: 'MAX_TOKENS', content: {parts: [{text: '{"material":"Aluminium"}'}]}}]}, /incomplete \(MAX_TOKENS\)/],
        [{candidates: [{finishReason: 'STOP', content: {parts: []}}]}, /empty response/],
        [{promptFeedback: {blockReason: 'SAFETY'}}, /response blocked \(SAFETY\)/],
    ]) {
        h.fetch = async () => ({ok: true, json: async () => out});
        await assert.rejects(h.postAiJson({}, 'Drawing'), pattern);
    }
    assert.equal(h.state.aiUsage.attempts, 5);
    assert.equal(h.state.aiUsage.calls, 1, 'failed parsing cannot mark Step 4 completed or invent billable usage');
    assert.doesNotMatch(html.slice(html.indexOf('function postAiJson'), html.indexOf('function fileToBase64')), /throw error;/, 'do not display raw provider output fragments in JSON syntax errors');
});

test('matching and ambiguous-page worker failures preserve safe diagnostics instead of reducing them to failed counts', async () => {
    const {h} = workflowHarness();
    h.state.rows[0] = {...h.state.rows[0], bomItemNo: '1', stepPartNo: '', matchConfidence: 0, page: null};
    h.inventoryCandidateId = item => item.product_id;
    h.AI_MATCH_CONCURRENCY = 2;
    h.drawingPageCandidates = () => [{page: 1, pdfFileIndex: 0}, {page: 2, pdfFileIndex: 0}];
    h.runWorkerPool = async () => [{ok: false, error: new Error('gemini HTTP 401 key=AIzaPrivateExample')}];
    vm.runInContext(section('async function aiMatchUncertainRows()', 'const DRAWING_ANALYSIS_PROPERTIES='), h);
    const matching = await h.aiMatchUncertainRows(), selection = await h.aiResolveDrawingPageCandidates();
    for (const result of [matching, selection]) {
        assert.equal(result.failed, 1);
        assert.match(result.errors[0], /HTTP 401/);
        assert.doesNotMatch(result.errors[0], /AIzaPrivate/);
    }
});

test('no-target ambiguity reports the failed AI page-selection cause before asking for a page', async () => {
    const {h, status} = workflowHarness();
    h.state.rows[0] = {...h.state.rows[0], page: null, pdfFileName: ''};
    h.recoverDrawingLinks = rows => rows;
    h.drawingPageCandidates = () => [{page: 1}, {page: 2}];
    h.aiResolveDrawingPageCandidates = async () => ({resolved: 0, failed: 1, errors: ['gemini HTTP 503 unavailable']});
    await h.runAi();
    assert.match(status.textContent, /HTTP 503 unavailable/);
    assert.equal(h.state.rows[0].aiDrawingReadStatus, 'failed');
    assert.match(h.materialMatchWarning(h.state.rows[0]), /HTTP 503 unavailable/);
    assert.doesNotMatch(status.textContent, /ไม่สามารถจับคู่วัสดุ|แบบไม่ระบุเกรด/);
    assert.equal(h.state.workflowDone.has(4), false);
});

for (const language of ['th', 'en']) {
    test(`AI usage key caption distinguishes no attempt, failed attempt, successful response without key metadata and masked keys (${language})`, () => {
        const h = harness({language}), elements = new Map();
        h.$ = id => { if (!elements.has(id)) elements.set(id, {textContent: ''}); return elements.get(id); };
        h.formatAiCost = () => '฿0.00';
        vm.runInContext(section('function renderAiUsage()', 'function recordAiUsage(out)'), h);
        for (const [usage, pattern] of [
            [{calls: 0, attempts: 0}, language === 'th' ? /ยังไม่มีการเรียก API/ : /No API call yet/],
            [{calls: 0, attempts: 3}, language === 'th' ? /ยังไม่มีคำตอบ AI สำเร็จ/ : /No successful AI response yet/],
            [{calls: 3, attempts: 3}, language === 'th' ? /ไม่ส่งรายละเอียด Key/ : /did not return key details/],
            [{calls: 3, attempts: 3, keys: ['AIza...test']}, /AIza\.\.\.test/],
        ]) {
            h.state.aiUsage = usage;
            h.renderAiUsage();
            assert.match(elements.get('aiUsageKey').textContent, pattern);
        }
    });
}
