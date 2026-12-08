const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const assembly = fs.readFileSync(path.join(__dirname, '..', 'Assembly_File.html'), 'utf8');
const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

function section(startMarker, endMarker) {
    const start = assembly.indexOf(startMarker);
    assert.notEqual(start, -1, `missing start marker: ${startMarker}`);
    const end = assembly.indexOf(endMarker, start + startMarker.length);
    assert.notEqual(end, -1, `missing end marker: ${endMarker}`);
    return assembly.slice(start, end);
}

function serverSection(startMarker, endMarker) {
    const start = server.indexOf(startMarker);
    assert.notEqual(start, -1, `missing server start marker: ${startMarker}`);
    const end = server.indexOf(endMarker, start + startMarker.length);
    assert.notEqual(end, -1, `missing server end marker: ${endMarker}`);
    return server.slice(start, end);
}

test('Multi-Assembly inline JavaScript remains syntactically valid', () => {
    const scripts = [...assembly.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)]
        .map(match => match[1].trim())
        .filter(Boolean);
    assert.ok(scripts.length > 0);
    scripts.forEach((source, index) => assert.doesNotThrow(
        () => new vm.Script(source, {filename: `Assembly_File.inline.${index}.js`}),
    ));
});

test('a single PDF candidate is selected automatically while ambiguous candidates remain for review', () => {
    const helperSource = section('function pdfReferenceControl(r)', 'function selectOptions(');
    const context = vm.createContext({
        state: {pdfFiles: [{name: 'drawing.pdf'}]},
        mergeBomReferences: (...groups) => groups.flat().filter(Boolean),
        bomReference: () => null,
        calculate: row => row,
    });
    vm.runInContext(`${helperSource}\nthis.autoSelectSinglePdfCandidates=autoSelectSinglePdfCandidates;`, context);
    const result = context.autoSelectSinglePdfCandidates([
        {id: 'unique', type: 'manufacture', page: null, notes: '', bomReferences: [{page: 2, pdfFileIndex: 0, pdfFileName: 'drawing.pdf'}]},
        {id: 'ambiguous', type: 'manufacture', page: null, notes: '', bomReferences: [{page: 1, pdfFileIndex: 0}, {page: 2, pdfFileIndex: 0}]},
    ]);
    assert.equal(result.selectedCount, 1);
    assert.equal(result.rows[0].page, 2);
    assert.equal(result.rows[0].pdfMatchAmbiguous, false);
    assert.equal(result.rows[1].page, null);
});

test('AI resolves ambiguous drawing pages with immutable candidate IDs before drawing analysis', () => {
    const resolver = section('async function aiResolveDrawingPageCandidates()', 'const DRAWING_ANALYSIS_PROPERTIES=');
    const runAi = section('async function runAi()', 'function csvCell(value)');

    assert.match(resolver, /candidateId:`\$\{candidate\.pdfFileIndex\}:\$\{candidate\.page\}`/);
    assert.match(resolver, /answer\?\.evidenceVisible!==true\|\|confidence<\.72/);
    assert.match(resolver, /candidates\.find\(candidate=>`\$\{candidate\.pdfFileIndex\}:\$\{candidate\.page\}`===selectedId\)/);
    assert.match(runAi, /pageResult=await aiResolveDrawingPageCandidates\(\)/);
    assert.ok(runAi.indexOf('await aiResolveDrawingPageCandidates()') < runAi.indexOf('const targets='));
    assert.match(runAi, /AI ยังเลือก Drawing ไม่ได้/);
});

test('AI worker pool preserves item order and never exceeds its concurrency cap', async () => {
    const helperSource = section('function chunked(items,size)', 'function formatAiCost');
    const context = vm.createContext({});
    vm.runInContext(`${helperSource}\nthis.chunked=chunked;this.runWorkerPool=runWorkerPool;`, context);

    let active = 0;
    let peak = 0;
    const results = await context.runWorkerPool([1, 2, 3, 4, 5, 6], 2, async value => {
        active += 1;
        peak = Math.max(peak, active);
        await new Promise(resolve => setTimeout(resolve, value % 2 ? 8 : 2));
        active -= 1;
        return value * 10;
    });

    assert.equal(peak, 2);
    assert.deepEqual(JSON.parse(JSON.stringify(results.map(result => ({ok: result.ok, value: result.value})))), [
        {ok: true, value: 10},
        {ok: true, value: 20},
        {ok: true, value: 30},
        {ok: true, value: 40},
        {ok: true, value: 50},
        {ok: true, value: 60},
    ]);
});

test('drawing batches never mix PDF pages and stay at four parts or fewer', () => {
    const batchSource = section('function drawingBatches(rows)', 'async function runAi()');
    const context = vm.createContext({});
    vm.runInContext(`
        const AI_DRAWING_BATCH_SIZE=4;
        function chunked(items,size){const chunks=[];for(let index=0;index<items.length;index+=size)chunks.push(items.slice(index,index+size));return chunks;}
        ${batchSource}
        this.drawingBatches=drawingBatches;
    `, context);

    const rows = [
        ...Array.from({length: 9}, (_, index) => ({id: `a${index}`, pdfFileIndex: 0, page: 2})),
        ...Array.from({length: 3}, (_, index) => ({id: `b${index}`, pdfFileIndex: 1, page: 2})),
        {id: 'c0', pdfFileIndex: 0, page: 3},
    ];
    const batches = context.drawingBatches(rows);

    assert.deepEqual(Array.from(batches, batch => batch.length), [4, 4, 1, 3, 1]);
    for (const batch of batches) {
        assert.ok(batch.length <= 4);
        assert.equal(new Set(batch.map(row => `${row.pdfFileIndex}:${row.page}`)).size, 1);
    }
});

test('balanced AI pipeline uses whole-PDF BOM extraction with safe page fallback', () => {
    const extraction = section('const WHOLE_BOM_SCHEMA=', 'async function aiMatchUncertainRows()');

    assert.match(extraction, /mimeType:'application\/pdf'/);
    assert.match(extraction, /thinkingBudget:0,maxOutputTokens:8192/);
    assert.match(extraction, /Number\(file\.size\)>32\*1024\*1024/);
    assert.match(extraction, /scanComplete/);
    assert.match(extraction, /scannedPageCount/);
    assert.match(extraction, /omittedRowCount/);
    assert.match(extraction, /hasCompleteAiBomCoverage\(rows,parsed,pageCount\)\?rows:null/);
    assert.match(extraction, /locallyDetectedBomPages\(pdfFileIndex\)/);
    assert.match(extraction, /wholeAcceptedFileIndexes\.flatMap/);
    assert.match(extraction, /return detected\.length\?detected:allPdfPagesForFile\(pdfFileIndex\)/);
    assert.match(extraction, /fallbackFileIndexes\.flatMap\(allPdfPagesForFile\)/);
    assert.match(extraction, /fallbackFileIndexes\.push\(pdfFileIndex\)/);
    assert.match(extraction, /runWorkerPool\(fallbackPages,AI_BOM_CONCURRENCY/);
    assert.match(extraction, /authoritativePageResults\.push\(\{page:fallbackPages\[index\],rows:result\.value\}\)/);
    assert.match(extraction, /reconcileAuthoritativeBomPages\(wholeRows,authoritativePageResults\)/);
    assert.match(extraction, /AI อ่าน BOM ไม่ครบ/);
    assert.match(extraction, /return attachBomDetailPages\(\[\.\.\.unique\.values\(\)\],state\.pdfPages\)/);
    assert.match(assembly, /page:null,detailPageAmbiguous:candidates\.length>1,detailPageMissing:candidates\.length===0/);
    assert.match(assembly, /const AI_BOM_CONCURRENCY=2;/);
    assert.match(assembly, /try \{ parsed=parseAiJson\(out\); \}/);
    assert.match(assembly, /if\(finishReason&&finishReason!=='STOP'\) throw new Error/);
});

test('whole-PDF BOM coverage rejects partial, truncated, and unverified results', () => {
    const source = section('function locallyDetectedBomPages(pdfFileIndex)', 'async function aiExtractBomFile(file,pdfFileIndex)');
    const context = vm.createContext({
        state: {
            pdfPages: [{pdfFileIndex: 0, page: 1, text: 'ITEM NO PART NUMBER DESCRIPTION QTY'}],
            stepInventory: Array.from({length: 10}, (_, index) => ({kind: 'part', part_no: `P${index + 1}`})),
        },
        canonicalName: value => String(value || '').trim().toUpperCase(),
    });
    vm.runInContext(`${section('function hasBomTableEvidence(page={})', 'function pageTitle(page)')}\n${source}\nthis.hasCompleteAiBomCoverage=hasCompleteAiBomCoverage;`, context);
    const completeRows = Array.from({length: 8}, (_, index) => ({partNo: `P${index + 1}`, page: 1, pdfFileIndex: 0}));

    assert.equal(context.hasCompleteAiBomCoverage(completeRows, {scanComplete: true, scannedPageCount: 3, omittedRowCount: 0}, 3), true);
    assert.equal(context.hasCompleteAiBomCoverage(completeRows.slice(0, 7), {scanComplete: true, scannedPageCount: 3, omittedRowCount: 0}, 3), false);
    assert.equal(context.hasCompleteAiBomCoverage(completeRows, {scanComplete: false, scannedPageCount: 3, omittedRowCount: 0}, 3), false);
    assert.equal(context.hasCompleteAiBomCoverage(completeRows, {scanComplete: true, scannedPageCount: 2, omittedRowCount: 0}, 3), false);
    assert.equal(context.hasCompleteAiBomCoverage(completeRows, {scanComplete: true, scannedPageCount: 3, omittedRowCount: 1}, 3), false);
});

test('scanned PDFs require complete local page coverage before all-page AI verification', () => {
    const source = section('function allPdfPagesForFile(pdfFileIndex)', 'function hasCompleteAiBomCoverage(rows,scan,pageCount)');
    const context = vm.createContext({
        state: {
            pdfFiles: [{name: 'scan.pdf'}],
            pdfDocs: [{numPages: 3}],
            pdfPages: [
                {pdfFileIndex: 0, page: 1},
                {pdfFileIndex: 0, page: 2},
                {pdfFileIndex: 0, page: 3},
            ],
        },
    });
    vm.runInContext(`${source}\nthis.allPdfPagesForFile=allPdfPagesForFile;`, context);

    assert.equal(context.allPdfPagesForFile(0).length, 3);
    context.state.pdfPages = context.state.pdfPages.filter(page => page.page !== 2);
    assert.throws(() => context.allPdfPagesForFile(0), /2\/3/);
});

test('page-level BOM evidence replaces whole-PDF rows and removes hallucinations on every verified page', () => {
    const source = section('function bomPageIdentity(row={})', 'async function aiExtractBomPages()');
    const context = vm.createContext({});
    vm.runInContext(`${source}\nthis.reconcileAuthoritativeBomPages=reconcileAuthoritativeBomPages;`, context);

    const wholeRows = [
        {pdfFileIndex: 0, page: 1, itemNo: '1', partNo: 'REAL-PART', qty: 1},
        {pdfFileIndex: 0, page: 1, itemNo: '99', partNo: 'HALLUCINATED', qty: 1},
        {pdfFileIndex: 0, page: 2, itemNo: '2', partNo: 'WHOLE-UNVERIFIED', qty: 1},
        {pdfFileIndex: 1, page: 2, itemNo: '77', partNo: 'SCANNED-HALLUCINATION', qty: 1},
    ];
    const pageResults = [
        {
            page: {pdfFileIndex: 0, page: 1},
            rows: [
                {pdfFileIndex: 0, page: 1, itemNo: '1', partNo: 'REAL-PART', qty: 7},
                {pdfFileIndex: 0, page: 1, itemNo: '3', partNo: 'PAGE-ONLY', qty: 2},
            ],
        },
        {page: {pdfFileIndex: 1, page: 2}, rows: []},
    ];

    const reconciled = JSON.parse(JSON.stringify(
        context.reconcileAuthoritativeBomPages(wholeRows, pageResults),
    )).sort((left, right) => left.partNo.localeCompare(right.partNo));

    assert.deepEqual(reconciled.map(row => ({partNo: row.partNo, qty: row.qty})), [
        {partNo: 'PAGE-ONLY', qty: 2},
        {partNo: 'REAL-PART', qty: 7},
        {partNo: 'WHOLE-UNVERIFIED', qty: 1},
    ]);
    assert.equal(reconciled.some(row => row.partNo === 'HALLUCINATED'), false);
    assert.equal(reconciled.some(row => row.partNo === 'SCANNED-HALLUCINATION'), false);
});

test('AI STEP suggestions accept only unique requested rows and immutable candidate IDs', () => {
    const matching = section('async function aiMatchUncertainRows()', 'async function aiOne(row)');

    assert.match(matching, /candidateById=new Map/);
    assert.match(matching, /requestedIds=new Set/);
    assert.match(matching, /seen\.has\(rowId\)/);
    assert.match(matching, /candidateById\.get\(String\(match\.selectedProductId\|\|''\)\)/);
    assert.match(matching, /confidence<\.72/);
    assert.doesNotMatch(matching, /canonicalName\(match\.selectedStepPartNo\)/);
});

test('drawing batch keeps immutable row identity and falls back below the accuracy threshold', () => {
    const batch = section('function validatedDrawingAnalysis(analysis)', 'function aiPrecision(value)');
    const runAi = section('async function runAi()', 'function csvCell(value)');

    assert.match(assembly, /const AI_DRAWING_BATCH_SIZE=4;/);
    assert.match(batch, /rowId:row\.id/);
    assert.match(batch, /requestedIds\.has\(rowId\)/);
    assert.match(batch, /seen\.has\(rowId\)/);
    assert.match(batch, /analysis\?\.evidenceVisible!==true\|\|confidence<\.72/);
    assert.match(batch, /\[1,1\.5,2,2\.5,3,3\.5\]\.includes\(precision\)/);
    assert.match(batch, /precision>1&&!precisionReasonTH/);
    assert.match(batch, /fallback:rows\.filter\(row=>!seen\.has\(row\.id\)\)/);
    assert.match(batch, /thinkingBudget:512,maxOutputTokens:4096/);
    assert.match(runAi, /uniqueFallback/);
    assert.match(runAi, /return \{row,analysis:await aiOne\(row\)\}/);
    assert.match(runAi, /validatedDrawingAnalysis\(result\.value\.analysis\)/);
    assert.match(runAi, /Balanced Accuracy/);
    assert.match(runAi, /finally \{ state\.busy=false; \$\('aiBtn'\)\.disabled=false;/);
});

test('AI drawing enrichment keeps STEP geometry and quantity while filling drawing pricing fields', () => {
    const source = section('function stockContainsStepEnvelope(row,candidate)', 'function normalizeSupplierPartNo') + section('function aiPrecision(value)', 'function drawingBatches(rows)');
    const original = {
        id: 'paired-row', type: 'manufacture', geometrySource: 'step_exact',
        stepQty: 12, qtyPerAssembly: 12, quantitySource: 'step',
        material: '', sizeMat: '100x100x200', stepStockSize: '100x100x200',
        finishedVolume: 1710892.39, finishedSurfaceAreaMm2: 1000,
        coating: 'noOption', surface: 'noOption', wireCut: 'noOption',
        removal: 14.46, precision: 1, notes: 'STEP exact'
    };
    const state = {rows: [{...original}]};
    const context = vm.createContext({
        state,
        pricingData: () => ({ coatingOptions: ['noOption', 'Anodize'] }),
        stockMetrics: row => {
            const dims = String(row.sizeMat || '').split(/[x×*]/i).map(Number);
            return {valid: dims.length === 3 && dims.every(value => value > 0), shape:'block', dimensions:dims, volume: dims.reduce((total, value) => total * value, 1)};
        },
        systemMaterial: value => value === 'A5083' ? 'A5083' : '',
        resetReviewForPricingChange: row => ({...row, pricingInvalidated: true}),
        calculate: row => ({...row, calculated: true}),
        Number,
        String,
        Math,
    });
    vm.runInContext(`${source}\nthis.applyAiDrawingAnalysis=applyAiDrawingAnalysis;`, context);

    assert.equal(context.applyAiDrawingAnalysis(original, {
        material: 'A5083', sizeMat: '120x120x210', removalRatio: 0.3,
        precision: 2, precisionReasonTH: 'Tolerance ±0.01',
        coating: 'Anodize', surface: 'sandblasting', wireCut: 'wireCut_drawing',
        technicalNotesTH: 'คุมผิวตามแบบ'
    }), true);

    const enriched = state.rows[0];
    assert.equal(enriched.material, 'A5083');
    assert.equal(enriched.sizeMat, '120x120x210');
    assert.equal(enriched.stockSource, 'pdf_drawing');
    assert.equal(enriched.precision, 2);
    assert.equal(enriched.coating, 'Anodize');
    assert.equal(enriched.surface, 'sandblasting');
    assert.equal(enriched.wireCut, 'wireCut_drawing');
    assert.equal(enriched.geometrySource, 'step_exact');
    assert.equal(enriched.finishedVolume, original.finishedVolume);
    assert.equal(enriched.finishedSurfaceAreaMm2, original.finishedSurfaceAreaMm2);
    assert.equal(enriched.stepQty, 12);
    assert.equal(enriched.qtyPerAssembly, 12);
    assert.equal(enriched.quantitySource, 'step');
    assert.equal(enriched.removal, original.removal, 'AI removal must not override exact STEP geometry');
});

test('drawing page rendering is promise-cached and XCAF refresh runs once after AI matching', () => {
    const render = section('async function renderPageJpeg(row)', 'const BOM_ROW_ITEM_SCHEMA=');
    const runAi = section('async function runAi()', 'function csvCell(value)');

    assert.match(render, /aiPageImageCache\.get\(key\)/);
    assert.match(render, /aiPageImageCache\.set\(key,pending\)/);
    assert.match(render, /AI_PAGE_CACHE_LIMIT/);
    assert.match(assembly, /aiPageImageCache\.clear\(\)/);
    assert.equal((runAi.match(/await applyXcafGeometry\(\)/g) || []).length, 1);
    assert.match(assembly, /function exactGeometryCache\(rows=state\.rows\)/);
    assert.match(assembly, /function restoreCachedExactGeometry\(rows,cache\)/);
    assert.match(runAi, /restoreCachedExactGeometry\(preserveRowsDuringBomRead\(state\.rows,extracted\),geometryCache\)/);
    assert.match(runAi, /&&state\.stepFiles\.length&&needsXcafGeometryRefresh\(\)/);
});

test('exact geometry cache restores immutable STEP results and suppresses redundant XCAF refresh', () => {
    const source = section('function exactGeometryCache(rows=state.rows)', 'async function sha256(file)');
    const context = vm.createContext({
        state: {rows: []},
        calculate: row => ({...row, pricingRecalculated: true}),
        invalidateRow: row => ({...row, invalidated: true}),
        positiveQty: (value, fallback) => {
            const numeric = Number(value);
            return Number.isFinite(numeric) && numeric > 0 ? numeric : Number(fallback) || 1;
        },
        fmt: value => String(value),
    });
    vm.runInContext(`${source}\nthis.exactGeometryCache=exactGeometryCache;this.restoreCachedExactGeometry=restoreCachedExactGeometry;this.needsXcafGeometryRefresh=needsXcafGeometryRefresh;`, context);

    const cache = context.exactGeometryCache([{
        type: 'manufacture', geometrySource: 'step_exact', stepProductId: 'PRODUCT-A', stepFileIndex: 1,
        stepQty: 2, qtyPerAssembly: 2, quantitySource: 'step', sizeMat: '10x20x30', removal: 45,
        shapeType: 'box', stockShape: 'box', finishedVolume: 1000, stockVolume: 2000,
        stepLabelEntry: '0:1:2', stepSourceFingerprint: 'source-a', xcafIdentityVersion: 'xcaf-v1',
    }]);
    const restored = context.restoreCachedExactGeometry([{
        id: 'rebuilt-row', type: 'manufacture', geometrySource: 'pending', stepProductId: 'PRODUCT-A', stepFileIndex: 1,
        stepQty: 1, qtyPerAssembly: 9, quantitySource: 'engineer', notes: 'AI Drawing verified',
    }], cache);

    assert.equal(cache.size, 1);
    assert.equal(restored[0].geometrySource, 'step_exact');
    assert.equal(restored[0].qtyPerAssembly, 9);
    assert.equal(restored[0].stepQty, 2);
    assert.equal(restored[0].sizeMat, '10x20x30');
    assert.equal(restored[0].finishedVolume, 1000);
    assert.equal(restored[0].pricingRecalculated, true);
    assert.equal(context.needsXcafGeometryRefresh(restored), false);
    assert.equal(context.needsXcafGeometryRefresh([{type: 'manufacture', stepProductId: 'PRODUCT-B', geometrySource: 'pending'}]), true);
});

test('AI BOM rebuild keeps the freshly analyzed STEP/PDF source identity export-ready', async () => {
    const sourceIdentityHelpers = section('function sourceIsReady()', '// Quote readiness follows');
    const runAiSource = section('async function runAi()', 'function csvCell(value)');
    const aiButton = {disabled: false};
    const context = vm.createContext({
        state: {
            pdfDocs: [{}],
            pdfBomRows: [],
            stepFiles: [{name: 'new-part.step'}],
            sourceStatus: 'ready',
            sourceFingerprint: 'sha256-current-step-pdf',
            rows: [{
                id: 'pre-ai-row',
                selected: true,
                type: 'manufacture',
                page: null,
                pdfFileName: '',
                stepPartNo: '',
                sourceFingerprint: 'sha256-current-step-pdf',
            }],
            busy: false,
        },
        console: {error() {}, warn() {}},
        $: id => {
            assert.equal(id, 'aiBtn');
            return aiButton;
        },
        setWorkflowDone() {},
        exactGeometryCache: () => new Map(),
        recoverDrawingLinks: rows => rows,
        aiExtractBomPages: async () => [{partNo: 'NEW-BOM-PART', page: 1}],
        preserveRowsDuringBomRead: () => [{
            id: 'new-bom-row',
            selected: true,
            type: 'manufacture',
            page: null,
            pdfFileName: 'new-drawing.pdf',
            stepPartNo: 'NEW-STEP-PART',
            sourceFingerprint: '',
        }],
        restoreCachedExactGeometry: rows => rows,
        aiMatchUncertainRows: async () => ({suggested: 0, failed: 0}),
        autoSelectSinglePdfCandidates: rows => ({rows, selectedCount: 0}),
        aiResolveDrawingPageCandidates: async () => ({resolved: 0, failed: 0}),
        drawingPageCandidates: () => [],
        consolidateRowsByStepProduct: rows => rows,
        needsXcafGeometryRefresh: () => false,
        applyXcafGeometry: async () => ({exact: 0, errors: 0}),
        drawingBatches: () => [],
        runWorkerPool: async () => [],
        render() {},
        saveDraft() {},
        setStatus() {},
        setErrorStatus() {},
        updateReady() {},
        calculate: row => ({...row, pricingRecalculated: true}),
        invalidateRow: row => ({...row, reviewInvalidated: true}),
    });
    vm.runInContext(`${sourceIdentityHelpers}\n${runAiSource}\nthis.runAi=runAi;`, context);

    await context.runAi();

    const selectedForExport = context.state.rows.filter(row => row.selected && row.type !== 'ignore');
    const staleSource = selectedForExport.filter(
        row => row.sourceFingerprint !== context.state.sourceFingerprint,
    );
    assert.equal(selectedForExport.length, 1, 'the newly extracted BOM row must remain selected for export');
    assert.equal(
        staleSource.length,
        0,
        'AI must stamp every rebuilt row with the current STEP/PDF fingerprint so Excel export is not blocked',
    );
});

test('Excel export errors render red and the next normal status clears the error tone', () => {
    const statusSource = section('function setStatus(text,pct=0,tone=', 'function setWorkflowDone');
    const exportSource = section('async function exportExcel()', 'function restore()');
    const classes = new Set();
    const statusElement = {
        textContent: '',
        classList: {toggle(name, enabled) { enabled ? classes.add(name) : classes.delete(name); }},
    };
    const progressElement = {style: {width: ''}};
    const context = vm.createContext({
        $: id => id === 'statusText' ? statusElement : progressElement,
    });
    vm.runInContext(`${statusSource}\nthis.setStatus=setStatus;this.setErrorStatus=setErrorStatus;`, context);

    context.setErrorStatus('ส่งออกไม่ได้');
    assert.equal(classes.has('error'), true);
    assert.equal(statusElement.textContent, 'ส่งออกไม่ได้');
    assert.equal(progressElement.style.width, '0%');

    context.setStatus('พร้อมใช้งาน', 100);
    assert.equal(classes.has('error'), false);
    assert.equal(progressElement.style.width, '100%');
    assert.match(assembly, /\.status-text\.error\s*\{[^}]*color:#dc2626;[^}]*font-weight:800;/);
    assert.match(exportSource, /const staleSource=[\s\S]*?setErrorStatus\(currentLang==='th'/);
});

test('thinking controls remain compatible with older Gemini models and requests have a hard timeout', () => {
    const gemini = server.slice(
        server.indexOf('async function callGeminiWithRotation'),
        server.indexOf('/** Convert Gemini-format payload'),
    );

    assert.match(gemini, /supportsThinkingConfig/);
    assert.match(gemini, /delete generationConfig\.thinkingConfig/);
    assert.match(gemini, /modelPayload/);
    assert.match(gemini, /const startIndex = _geminiKeyIndex % keys\.length/);
    assert.match(gemini, /const idx = \(startIndex \+ attempt\) % keys\.length/);
    assert.match(gemini, /timeoutMs = 180000/);
    assert.match(gemini, /timeout: timeoutMs/);
    assert.match(gemini, /invalidApiKey400/);
    assert.match(gemini, /Do not rotate a malformed/);
    assert.match(server, /selected = createProviderSnapshot\(AI_CONFIG/);
});

test('Gemini key rotation tries every key exactly once after a retryable failure', async () => {
    const source = serverSection('let _geminiKeyIndex = 0;', '/** Convert Gemini-format payload');
    const calls = [];
    const context = vm.createContext({
        configuredKeys: require('../lib/aiProviderRouting').configuredKeys,
        AI_CONFIG: {gemini: {api_keys: ['key-one', 'key-two']}},
        process: {env: {}},
        maskKey: value => value,
        console: {log() {}, warn() {}},
        axios: {post: async url => {
            calls.push(url);
            if (url.includes('key=key-one')) {
                const error = new Error('quota');
                error.response = {status: 429, data: {error: {message: 'quota'}}};
                throw error;
            }
            return {data: {candidates: []}};
        }},
    });
    vm.runInContext(`${source}\nthis.callGeminiWithRotation=callGeminiWithRotation;`, context);

    const result = await context.callGeminiWithRotation({generationConfig: {thinkingConfig: {thinkingBudget: 0}}}, 'gemini-2.5-flash');

    assert.equal(result._keyIndex, 2);
    assert.equal(calls.length, 2);
    assert.match(calls[0], /key=key-one/);
    assert.match(calls[1], /key=key-two/);
});
