'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '..', 'Assembly_File.html'), 'utf8');

function section(from, to) {
    const start = source.indexOf(from), end = source.indexOf(to, start + from.length);
    assert.ok(start >= 0 && end > start, `Source section not found: ${from}`);
    return source.slice(start, end);
}
function deferred() {
    let resolve, reject;
    const promise = new Promise((a, b) => { resolve = a; reject = b; });
    return { promise, resolve, reject };
}
const file = name => ({ name, arrayBuffer: async () => new ArrayBuffer(1) });
function documentFixture({ loadingError, textError, renderError, loadingGate } = {}) {
    const counts = { destroyed: 0, cleaned: 0, renders: 0 };
    const page = {
        getViewport: () => ({ width: 600, height: 800 }),
        getTextContent: async () => {
            if (textError) throw textError;
            return { items: [{ str: 'PART-001', transform: [1, 0, 0, 1, 20, 30], width: 60, height: 12 }] };
        },
        cleanup: () => { counts.cleaned++; },
        render: () => { counts.renders++; return { promise: renderError ? Promise.reject(renderError) : Promise.resolve() }; },
    };
    const doc = { numPages: 1, getPage: async () => page };
    const task = {
        promise: loadingGate ? loadingGate.promise : loadingError ? Promise.reject(loadingError) : Promise.resolve(doc),
        destroy: async () => { counts.destroyed++; if (loadingGate) loadingGate.reject(new Error('Loading task destroyed')); },
    };
    return { counts, page, doc, task };
}
function harness(fixtures, extra = {}) {
    const options = [];
    const library = { getDocument: value => { options.push(value); return fixtures[options.length - 1].task; } };
    const context = vm.createContext({
        window: { CncPdfReady: Promise.resolve(library) },
        state: { pdfDocs: [], pdfFiles: [] }, aiPageImageCache: new Map(),
        setStatus() {}, parseBomRows: pages => pages.map(page => ({ partNo: page.items[0] })),
        console: { warn() {} }, ...extra,
    });
    vm.runInContext(section('const assemblyPdfTasks=new Set();', 'function visualLines(page)'), context);
    return { context, options };
}

test('successful Assembly parse releases page scratch state but retains its document for later AI rendering', async () => {
    const fixture = documentFixture(), { context, options } = harness([fixture]);
    const parsed = await context.parsePdfs([file('first.pdf')]);
    await context.replaceAssemblyPdfDocuments(parsed.docs);
    assert.equal(parsed.pages[0].text, 'PART-001');
    assert.equal(parsed.pages[0].pdfFileName, 'first.pdf');
    assert.equal(context.state.pdfDocs[0], fixture.doc);
    assert.equal(fixture.counts.cleaned, 1);
    assert.equal(fixture.counts.destroyed, 0);
    assert.equal(options[0].isEvalSupported, false);
    await context.replaceAssemblyPdfDocuments([]);
    assert.equal(fixture.counts.destroyed, 1);
});

test('Assembly parse excludes off-CropBox material options while retaining visible below-label values', async () => {
    const fixture = documentFixture();
    fixture.page.view = [10, 20, 610, 820];
    fixture.page.getTextContent = async () => ({items: [
        {str: 'Material', transform: [1, 0, 0, 1, 100, 45], width: 35, height: 8},
        {str: 'Aluminium', transform: [1, 0, 0, 1, 100, 32], width: 35, height: 8},
        {str: 'A5083', transform: [1, 0, 0, 1, 100, 0], width: 35, height: 8},
        {str: 'SUS304', transform: [1, 0, 0, 1, 620, 32], width: 35, height: 8},
    ]});
    const {context} = harness([fixture]);
    const parsed = await context.parsePdf(file('cropped.pdf'));
    assert.deepEqual(Array.from(parsed.pages[0].items), ['Material', 'Aluminium']);
    assert.deepEqual(Array.from(parsed.pages[0].pageBounds), [10, 20, 610, 820]);
    await context.releaseAssemblyPdfDocuments([parsed.doc]);
});

test('document replacement disposes only replaced documents, once per loading task', async () => {
    const a = documentFixture(), b = documentFixture(), { context } = harness([a, b]);
    const first = await context.parsePdf(file('a.pdf')), second = await context.parsePdf(file('b.pdf'));
    await context.replaceAssemblyPdfDocuments([first.doc]);
    await context.replaceAssemblyPdfDocuments([first.doc, second.doc]);
    assert.equal(a.counts.destroyed, 0);
    await context.replaceAssemblyPdfDocuments([second.doc]);
    assert.equal(a.counts.destroyed, 1);
    assert.equal(b.counts.destroyed, 0);
    await context.releaseAssemblyPdfDocuments([first.doc]);
    await context.replaceAssemblyPdfDocuments([]);
    await context.closeAssemblyPdfResources();
    assert.equal(a.counts.destroyed, 1);
    assert.equal(b.counts.destroyed, 1);
});

test('partial batch extraction failure releases new tasks without destroying the previous valid documents', async () => {
    const old = documentFixture(), good = documentFixture(), bad = documentFixture({ textError: new Error('broken text stream') });
    const { context } = harness([old, good, bad]);
    await context.replaceAssemblyPdfDocuments([(await context.parsePdf(file('old.pdf'))).doc]);
    await assert.rejects(context.parsePdfs([file('good.pdf'), file('bad.pdf')]), /broken text stream/);
    assert.equal(context.state.pdfDocs[0], old.doc);
    assert.equal(old.counts.destroyed, 0);
    assert.equal(good.counts.destroyed, 1);
    assert.equal(bad.counts.destroyed, 1);
    assert.equal(bad.counts.cleaned, 1);
    await context.closeAssemblyPdfResources();
});

test('a rejected loading task and a failed BOM conversion are both cleaned up', async () => {
    const broken = documentFixture({ loadingError: new Error('invalid PDF') });
    const first = harness([broken]);
    await assert.rejects(first.context.parsePdf(file('invalid.pdf')), /invalid PDF/);
    assert.equal(broken.counts.destroyed, 1);
    const valid = documentFixture();
    const second = harness([valid], { parseBomRows() { throw new Error('BOM failed'); } });
    await assert.rejects(second.context.parsePdfs([file('valid.pdf')]), /BOM failed/);
    assert.equal(valid.counts.destroyed, 1);
});

test('closing destroys both loaded and still-loading documents and prevents a late replacement load', async () => {
    const old = documentFixture(), gate = deferred(), loading = documentFixture({ loadingGate: gate });
    const { context, options } = harness([old, loading]);
    await context.replaceAssemblyPdfDocuments([(await context.parsePdf(file('old.pdf'))).doc]);
    context.aiPageImageCache.set('retained-image', 'bytes');
    const pending = context.parsePdf(file('pending.pdf'));
    const rejection = assert.rejects(pending, /destroyed/);
    await new Promise(resolve => setImmediate(resolve));
    await context.closeAssemblyPdfResources();
    await rejection;
    await context.closeAssemblyPdfResources();
    assert.equal(old.counts.destroyed, 1);
    assert.equal(loading.counts.destroyed, 1);
    assert.equal(context.state.pdfDocs.length, 0);
    assert.equal(context.aiPageImageCache.size, 0);
    await assert.rejects(context.parsePdf(file('late.pdf')), /PDF view closed/);
    assert.equal(options.length, 2);
});

test('closing while awaiting loader prevents any new loading task', async () => {
    const gate = deferred(); let created = 0;
    const { context } = harness([], { window: { CncPdfReady: gate.promise } });
    const pending = context.parsePdf(file('waiting.pdf'));
    await context.closeAssemblyPdfResources();
    gate.resolve({ getDocument() { created++; throw new Error('must not load'); } });
    await assert.rejects(pending, /PDF view closed/);
    assert.equal(created, 0);
});

test('cleanup errors cannot discard a newly retained valid document', async () => {
    const old = documentFixture(), replacement = documentFixture();
    old.task.destroy = () => { old.counts.destroyed++; throw new Error('already closed'); };
    const { context } = harness([old, replacement]);
    await context.replaceAssemblyPdfDocuments([(await context.parsePdf(file('old.pdf'))).doc]);
    await context.replaceAssemblyPdfDocuments([(await context.parsePdf(file('next.pdf'))).doc]);
    assert.equal(context.state.pdfDocs[0], replacement.doc);
    assert.equal(old.counts.destroyed, 1);
    await context.closeAssemblyPdfResources();
});

test('AI page image success and render failure release page/canvas scratch state, keeping document reusable', async () => {
    for (const fail of [false, true]) {
        const fixture = documentFixture({ renderError: fail ? new Error('render failed') : undefined });
        const canvas = { width: 0, height: 0, getContext: () => ({}), toDataURL: () => 'data:image/jpeg;base64,IMAGE' };
        const { context } = harness([fixture], {
            AI_PIPELINE_VERSION: 'test', AI_PAGE_CACHE_LIMIT: 8,
            document: { createElement: () => canvas },
        });
        await context.replaceAssemblyPdfDocuments([(await context.parsePdf(file('drawing.pdf'))).doc]);
        context.state.pdfFiles = [file('drawing.pdf')];
        vm.runInContext(section('async function renderPageJpeg(row)', 'const BOM_ROW_ITEM_SCHEMA='), context);
        const rendering = context.renderPageJpeg({ pdfFileIndex: 0, page: 1, partNo: 'PART-001' });
        if (fail) await assert.rejects(rendering, /render failed/);
        else assert.equal(await rendering, 'IMAGE');
        assert.equal(canvas.width, 0);
        assert.equal(canvas.height, 0);
        assert.equal(fixture.counts.cleaned, 2);
        assert.equal(fixture.counts.destroyed, 0);
        assert.equal(context.aiPageImageCache.size, fail ? 0 : 1);
        await context.closeAssemblyPdfResources();
    }
});

test('analysis, relink, restore, source replacement and close all use the same document owner', () => {
    assert.match(section('async function analyze()', 'function activateLinkedSource'), /await replaceAssemblyPdfDocuments\(pdf\.docs\)/);
    assert.match(section('async function relinkPdf()', 'function fileToBase64'), /await replaceAssemblyPdfDocuments\(pdf\.docs\)/);
    assert.match(section('function restore()', 'function clearProject()'), /replaceAssemblyPdfDocuments\(\[\]\)/);
    assert.match(section('function clearProject()', "$('stepInput')"), /replaceAssemblyPdfDocuments\(\[\]\)/);
    assert.match(source, /\$\('pdfInput'\)\.addEventListener\('change',[^\n]+replaceAssemblyPdfDocuments\(\[\]\)/);
    assert.match(source, /addEventListener\('pagehide',closeAssemblyPdfResources\)/);
    assert.match(source, /addEventListener\('unload',closeAssemblyPdfResources\)/);
});
