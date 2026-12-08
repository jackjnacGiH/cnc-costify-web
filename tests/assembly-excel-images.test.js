'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const QuoteSnapshot = require('../vendor/cnc-quote-snapshot');
const CustomerExport = require('../vendor/cnc-assembly-export');

const page = fs.readFileSync(path.join(__dirname, '..', 'Assembly_File.html'), 'utf8');
function sourceFunction(startText, endText) {
    const start = page.indexOf(startText);
    const end = page.indexOf(endText, start);
    assert.ok(start >= 0 && end > start, `actual function ${startText} must be present`);
    return page.slice(start, end);
}
const descriptorSource = sourceFunction('        function stepPreviewDescriptor(', '        function paintStepPreviewSlots(');
const exportSource = sourceFunction('        async function exportExcel()', '        function restore()');

function deferred() {
    let resolve;
    let reject;
    const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
    return { promise, resolve, reject };
}

function row(id, options = {}) {
    return {
        id, selected: true, type: 'manufacture', partNo: `PART-${id}`,
        sourceFingerprint: 'source-original', pricingFingerprint: 'pricing-original', pricingValid: true,
        stepProductId: `product-${id}`, stepLabelEntry: `0:1:${id}`, stepFileIndex: 0,
        stepFileName: 'fixture.step', stepSourceFingerprint: 'step-fingerprint',
        material: 'A5083', sizeMat: '12x35x120', qty: 2, qtyPerAssembly: 1, assemblyOrderQty: 2,
        unitMaterial: 150, unitCnc: 300, priceEa: 450, total: 900,
        ...options
    };
}

function setup(options = {}) {
    const rows = options.rows || [
        row('C'),
        row('UNSELECTED', { selected: false }),
        row('PURCHASE', { type: 'purchase', stepProductId: '', qty: 3, purchasePrice: 200, priceEa: 200, total: 600 }),
        row('OFFSCREEN', { qty: 7, priceEa: 120.5, total: 843.5 }),
        row('IGNORE', { type: 'ignore' })
    ];
    const posts = [];
    const statuses = [];
    const errors = [];
    const renders = [];
    const collectors = [];
    const cache = { cacheMarker: 'the-current-display-cache' };
    const gate = deferred();
    const context = {
        state: {
            busy: false, exporting: false, sourceFingerprint: 'source-original', rows,
            stepFiles: [{ name: 'fixture.step' }],
            stepInventoryMetas: [{ stepFileIndex: 0, source_fingerprint: 'step-fingerprint' }]
        },
        sourceReady: true,
        pricingFingerprint: 'pricing-original',
        currentLang: options.language || 'th',
        localStorage: { getItem(key) { return key === 'excelFilePath' ? 'C:/Temporary/never-written.xlsx' : null; } },
        AbortController, WeakMap, Set, Map, console,
        stepPreviewFileIds: new WeakMap(), nextStepPreviewFileId: 0,
        stepPreviewManager: cache, stepExportController: null,
        wireProcessLabel: value => value,
        surfaceProcessLabel: value => value,
        sourceIsReady() { return context.sourceReady; },
        currentPricingFingerprint() { return context.pricingFingerprint; },
        setErrorStatus(text) { errors.push(String(text)); },
        setStatus(text, progress, kind) { statuses.push({ text: String(text), progress, kind }); },
        render() { renders.push({ busy: context.state.busy, exporting: context.state.exporting }); },
        updateReady() {}, saveDraft() {},
        calculate(value) { throw new Error(`Unexpected repricing of current fixture ${value.id}`); },
        visibleRows() { throw new Error('Export must not depend on visible/onscreen rows'); },
        async fetch(url, request) {
            posts.push({ url, request, payload: JSON.parse(request.body) });
            return options.response || { ok: true, async json() { return { ok: true, sheetName: 'Isolated test sheet' }; } };
        },
        window: {
            CncQuoteSnapshot: QuoteSnapshot,
            CncAssemblyExport: CustomerExport,
            CncStepThumbnail: {
                collectExportThumbnails(descriptors, collectorOptions) {
                    collectors.push({ descriptors: Array.from(descriptors), options: collectorOptions });
                    collectorOptions.onProgress({ completed: 1, total: descriptors.length });
                    return gate.promise;
                }
            }
        }
    };
    vm.createContext(context);
    vm.runInContext(descriptorSource + '\n' + exportSource, context);
    return { context, rows, posts, statuses, errors, renders, collectors, cache, gate };
}

function images() {
    return [
        { dataUrl: 'data:image/png;base64,first-fixture', width: 120, height: 60 },
        null,
        { dataUrl: 'data:image/png;base64,offscreen-fixture', width: 60, height: 120 }
    ];
}

function assertUnlocked(harness) {
    assert.equal(harness.context.state.busy, false);
    assert.equal(harness.context.state.exporting, false);
    assert.equal(harness.context.stepExportController, null);
    assert.deepEqual(harness.renders.at(-1), { busy: false, exporting: false });
}

test('Assembly actual Excel export collects every selected STEP row in table order including offscreen rows and reuses the preview cache', async () => {
    const h = setup();
    const original = JSON.stringify(h.rows);
    const pending = h.context.exportExcel();
    assert.equal(h.context.state.busy, true);
    assert.equal(h.context.state.exporting, true);
    assert.equal(h.collectors.length, 1);
    const call = h.collectors[0];
    assert.equal(call.options.cache, h.cache);
    assert.equal(call.options.signal, h.context.stepExportController.signal);
    assert.deepEqual(call.descriptors.map(value => value?.productId || null), ['product-C', null, 'product-OFFSCREEN']);
    assert.equal(call.descriptors[0].file, h.context.state.stepFiles[0]);
    assert.equal(call.descriptors[2].sourceFingerprint, 'step-fingerprint');
    assert.equal(call.descriptors[0].labelEntry, '0:1:C');
    assert.notEqual(call.descriptors[0].key, call.descriptors[2].key);
    assert.equal(h.posts.length, 0, 'images must finish before workbook POST');
    await h.context.exportExcel();
    assert.equal(h.collectors.length, 1, 'the busy guard prevents a second overlapping export');
    const thumbnails = images();
    h.gate.resolve({ thumbnails, failedIndexes: [] });
    await pending;
    assert.equal(h.posts.length, 1);
    assert.equal(h.posts[0].url, '/api/save-excel-pdf');
    const payload = h.posts[0].payload;
    assert.equal(payload.thumbnailLayout, 'main');
    assert.equal(payload.thumbnailHeader, 'รูป');
    assert.equal(payload.filePath, 'C:/Temporary/never-written.xlsx');
    assert.deepEqual(payload.thumbnails, [...thumbnails, null], 'the grand-total row must never borrow a part image');
    const selected = h.rows.filter(item => item.selected && item.type !== 'ignore');
    const expected = CustomerExport.buildTable(selected.map(QuoteSnapshot.fromAssembly), { language: 'th', wireProcessLabel: value => value, surfaceProcessLabel: value => value });
    assert.deepEqual(payload.headers, expected.headers);
    assert.deepEqual(payload.rows, expected.rows);
    assert.deepEqual(payload.rows.slice(0, -1).map(value => value[expected.keys.indexOf('partNo')]), ['PART-C', 'PART-PURCHASE', 'PART-OFFSCREEN']);
    assert.deepEqual(payload.rows.slice(0, -1).map(value => value[expected.keys.indexOf('qty')]), [2, 3, 7]);
    assert.deepEqual(payload.rows.slice(0, -1).map(value => value[expected.keys.indexOf('priceEa')]), [450, 200, 120.5]);
    assert.equal(payload.rows.at(-1)[expected.keys.indexOf('total')], 2343.5);
    assert.equal(JSON.stringify(h.rows), original, 'thumbnail export must not mutate quotations or STEP authority');
    assert.match(h.statuses.at(-1).text, /รูป STEP 2 รูป/);
    assert.equal(h.errors.length, 0);
    assertUnlocked(h);
});

test('Assembly export leaves an unavailable image slot blank and explicitly warns with its Part No. after successful save', async () => {
    const h = setup({ language: 'en' });
    const pending = h.context.exportExcel();
    h.gate.resolve({ thumbnails: [images()[0], null, null], failedIndexes: [2] });
    await pending;
    assert.equal(h.posts.length, 1);
    assert.equal(h.posts[0].payload.thumbnailHeader, 'Image');
    assert.deepEqual(h.posts[0].payload.thumbnails, [images()[0], null, null, null]);
    const final = h.statuses.at(-1);
    assert.equal(final.kind, 'error');
    assert.match(final.text, /Could not attach 1 STEP image\(s\): PART-OFFSCREEN/);
    assert.match(final.text, /image cells left blank/);
    assert.equal(h.errors.length, 0, 'a missing image is a visible partial-export warning, not a false workbook failure');
    assertUnlocked(h);
});

test('source identity, linked readiness or pricing changes during asynchronous image collection block workbook writes', async () => {
    for (const mutate of [
        h => { h.context.state.sourceFingerprint = 'a-different-source'; },
        h => { h.context.sourceReady = false; },
        h => { h.context.pricingFingerprint = 'changed-settings'; }
    ]) {
        const h = setup();
        const pending = h.context.exportExcel();
        mutate(h);
        h.gate.resolve({ thumbnails: images(), failedIndexes: [] });
        await pending;
        assert.equal(h.posts.length, 0);
        assert.equal(h.errors.length, 1);
        assert.match(h.errors[0], /ไฟล์ต้นฉบับหรือ Settings เปลี่ยน/);
        assertUnlocked(h);
    }
});

test('live Part Library price updates, quantity edits or changed selections during image collection block stale workbook writes', async () => {
    for (const mutate of [
        // Match an asynchronous library refresh: replace the live row object
        // without changing the global Settings/source fingerprints.
        h => { h.context.state.rows = h.context.state.rows.map(value => value.id === 'C' ? { ...value, priceEa: 888, unitMaterial: 200, total: 1776 } : value); },
        h => { h.context.state.rows.find(value => value.id === 'OFFSCREEN').qty = 8; },
        h => { h.context.state.rows.find(value => value.id === 'C').selected = false; },
        h => { h.context.state.rows.find(value => value.id === 'UNSELECTED').selected = true; }
    ]) {
        const h = setup({ language: 'en' });
        const pending = h.context.exportExcel();
        assert.equal(h.context.state.busy, true);
        mutate(h);
        assert.equal(h.context.state.sourceFingerprint, 'source-original');
        assert.equal(h.context.pricingFingerprint, 'pricing-original');
        h.gate.resolve({ thumbnails: images(), failedIndexes: [] });
        await pending;
        assert.equal(h.posts.length, 0, 'an old quote snapshot must never be written after the live selected rows change');
        assert.equal(h.errors.length, 1);
        assert.match(h.errors[0], /Quote rows or prices changed while preparing images; export again/);
        assertUnlocked(h);
    }
});

test('an unrelated unselected row refresh does not invalidate the unchanged selected quote', async () => {
    const h = setup();
    const pending = h.context.exportExcel();
    h.context.state.rows = h.context.state.rows.map(value => value.id === 'UNSELECTED' ? { ...value, priceEa: 888, total: 1776 } : value);
    h.gate.resolve({ thumbnails: images(), failedIndexes: [] });
    await pending;
    assert.equal(h.posts.length, 1);
    assert.equal(h.errors.length, 0);
    assertUnlocked(h);
});

test('aborting pending image preparation blocks POST even when the collector later resolves, and clears every export lock', async () => {
    const h = setup();
    const pending = h.context.exportExcel();
    const controller = h.context.stepExportController;
    controller.abort();
    assert.equal(h.collectors[0].options.signal.aborted, true);
    h.gate.resolve({ thumbnails: images(), failedIndexes: [] });
    await pending;
    assert.equal(h.posts.length, 0);
    assert.match(h.errors[0], /ยกเลิกการเตรียมรูป Excel แล้ว/);
    assertUnlocked(h);
});

test('collector AbortError and ordinary preparation failures do not write workbooks and always release locks', async () => {
    for (const failure of [Object.assign(new Error('cancelled'), { name: 'AbortError' }), new Error('preview renderer failed')]) {
        const h = setup({ language: 'en' });
        const pending = h.context.exportExcel();
        h.gate.reject(failure);
        await pending;
        assert.equal(h.posts.length, 0);
        assert.equal(h.errors.length, 1);
        assert.match(h.errors[0], failure.name === 'AbortError' ? /Excel image preparation cancelled/ : /Export failed: preview renderer failed/);
        assertUnlocked(h);
    }
});

test('a workbook rejection is reported without stale success status and does not leave export controls locked', async () => {
    const h = setup({ response: { ok: false, async json() { return { ok: false, error: 'FILE_BUSY', message: 'Close workbook first' }; } } });
    const pending = h.context.exportExcel();
    h.gate.resolve({ thumbnails: images(), failedIndexes: [] });
    await pending;
    assert.equal(h.posts.length, 1);
    assert.match(h.errors[0], /Close workbook first/);
    assert.equal(h.statuses.some(status => status.text.includes('บันทึก ')), false);
    assertUnlocked(h);
});

test('existing stale-source, invalid-pricing and missing-image-module guards still block before collection or POST', async () => {
    for (const mutate of [
        h => { h.rows[0].sourceFingerprint = 'old-step'; },
        h => { h.rows[0].pricingValid = false; },
        h => { h.context.window.CncStepThumbnail = {}; }
    ]) {
        const h = setup();
        mutate(h);
        await h.context.exportExcel();
        assert.equal(h.collectors.length, 0);
        assert.equal(h.posts.length, 0);
        assert.equal(h.errors.length, 1);
        assert.equal(h.context.state.busy, false);
        assert.equal(h.context.state.exporting, false);
        assert.equal(h.context.stepExportController, null);
    }
});
