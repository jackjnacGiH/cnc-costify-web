'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createQueue } = require('../vendor/cnc-preview-queue');
const turn = () => new Promise(resolve => setImmediate(resolve));
function deferred() { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; }

test('150 PDF preview jobs never exceed two concurrent resource owners', async () => {
    const queue = createQueue({ concurrency: 2 });
    let active = 0, maximum = 0, completed = 0;
    const work = async () => { active++; maximum = Math.max(maximum, active); await turn(); active--; completed++; return completed; };
    const results = await Promise.all(Array.from({ length: 150 }, (_, id) => queue.enqueue(id, work)));
    await turn();
    assert.equal(maximum, 2);
    assert.equal(completed, 150);
    assert.ok(results.every(result => result.status === 'fulfilled'));
    assert.equal(queue.stats().active, 0);
    assert.equal(queue.stats().pending, 0);
});

test('cancel removes pending work, aborts active work and drops late results without releasing its slot early', async () => {
    const queue = createQueue({ concurrency: 2 });
    const a = deferred(), b = deferred();
    let signalA, thirdRuns = 0;
    const first = queue.enqueue('A', signal => { signalA = signal; return a.promise; });
    const second = queue.enqueue('B', () => b.promise);
    const removed = queue.enqueue('removed', () => { throw new Error('Must not start'); });
    const third = queue.enqueue('C', async () => { thirdRuns++; return 'C'; });
    await turn();
    queue.cancel('A'); queue.cancel('removed');
    assert.equal(signalA.aborted, true);
    assert.equal((await first).status, 'cancelled');
    assert.equal((await removed).status, 'cancelled');
    assert.equal(queue.stats().active, 2);
    assert.equal(thirdRuns, 0);
    a.resolve('STALE');
    assert.deepEqual(await third, { status: 'fulfilled', value: 'C' });
    b.resolve('B'); await second; await turn();
    assert.equal(thirdRuns, 1);
});

test('same-key replacement, clear and unmount cannot resurrect cancelled previews', async () => {
    const queue = createQueue({ concurrency: 2 });
    const old = deferred();
    const first = queue.enqueue('A', () => old.promise);
    await turn(); queue.cancel('A');
    const next = queue.enqueue('A', async () => 'NEW');
    old.resolve('OLD');
    assert.equal((await first).status, 'cancelled');
    assert.deepEqual(await next, { status: 'fulfilled', value: 'NEW' });
    const pending = queue.enqueue('B', async () => { await turn(); return 'removed'; });
    queue.clear(); assert.equal((await pending).status, 'cancelled');
    queue.dispose();
    assert.equal((await queue.enqueue('C', () => { throw new Error('Disposed'); })).status, 'cancelled');
});

test('duplicate effects deduplicate work and a failed PDF releases the slot for remaining jobs', async () => {
    const queue = createQueue({ concurrency: 1 });
    const gate = deferred(); let runs = 0;
    const first = queue.enqueue('A', () => { runs++; return gate.promise; });
    assert.equal(queue.enqueue('A', () => { throw new Error('duplicate'); }), first);
    const next = queue.enqueue('B', async () => 'ok');
    await turn(); gate.reject(new Error('broken PDF'));
    assert.equal((await first).status, 'rejected');
    assert.equal((await next).value, 'ok');
    assert.equal(runs, 1);
});

function previewHarness(renderGate) {
    const source = fs.readFileSync(path.join(__dirname, '..', 'PDF_JPG_Costify.html'), 'utf8');
    const start = source.indexOf('async function _pdfFileToDisplayPreview(');
    let destroyed = 0, cleaned = 0, cancelled = 0;
    const canvas = { width: 0, height: 0, getContext: () => ({ fillRect() {} }), toDataURL: () => 'data:image/jpeg;base64,TEST' };
    const page = { getViewport: ({ scale }) => ({ width: 100 * scale, height: 200 * scale }), cleanup: () => cleaned++,
        render: () => ({ promise: renderGate?.promise || Promise.resolve(), cancel: () => {
            cancelled++; renderGate?.reject(new Error('Rendering cancelled'));
        } }),
    };
    const pdfjsLib = { getDocument: options => {
        assert.equal(options.isEvalSupported, false);
        return { promise: Promise.resolve({ numPages: 1, getPage: async () => page }), destroy: async () => { destroyed++; } };
    } };
    const context = vm.createContext({ window: { pdfjsLib }, pdfjsLib, Uint8Array, DRAWING_PREVIEW_MAX_PX: 760,
        document: { createElement: () => canvas } });
    vm.runInContext(source.slice(start, source.indexOf('/** Pre-warm', start)), context);
    return { context, render: context._pdfFileToDisplayPreview, counts: () => ({ destroyed, cleaned, cancelled }), canvas };
}

test('PDF preview success destroys the document and releases page/canvas resources', async () => {
    const h = previewHarness();
    const result = await h.render({ arrayBuffer: async () => new ArrayBuffer(8) });
    assert.equal(result, 'data:image/jpeg;base64,TEST');
    assert.deepEqual(h.counts(), { destroyed: 1, cleaned: 1, cancelled: 0 });
    assert.equal(h.canvas.width, 0); assert.equal(h.canvas.height, 0);
});

test('removing an actively rendering PDF cancels rendering and destroys worker exactly once', async () => {
    const gate = deferred(), h = previewHarness(gate), controller = new AbortController();
    const pending = h.render({ arrayBuffer: async () => new ArrayBuffer(8) }, 1, { signal: controller.signal });
    await turn(); controller.abort();
    await assert.rejects(pending, /cancelled/);
    assert.deepEqual(h.counts(), { destroyed: 1, cleaned: 1, cancelled: 1 });
    assert.equal(h.canvas.width, 0);
});

test('cancellation during file read avoids opening a PDF document at all', async () => {
    const gate = deferred(), h = previewHarness(), controller = new AbortController();
    const pending = h.render({ arrayBuffer: () => gate.promise }, 1, { signal: controller.signal });
    controller.abort(); gate.resolve(new ArrayBuffer(8));
    await assert.rejects(pending, /cancelled/);
    assert.deepEqual(h.counts(), { destroyed: 0, cleaned: 0, cancelled: 0 });
});

test('preview waits for the ESM library but cancellation during startup never reads or opens the file', async () => {
    const gate = deferred(), h = previewHarness(), controller = new AbortController();
    h.context.window.CncPdfReady = gate.promise;
    let reads = 0;
    const pending = h.render({ arrayBuffer: async () => { reads++; return new ArrayBuffer(8); } }, 1, { signal: controller.signal });
    await turn(); controller.abort(); gate.resolve(h.context.window.pdfjsLib);
    await assert.rejects(pending, /cancelled/);
    assert.equal(reads, 0);
    assert.deepEqual(h.counts(), { destroyed: 0, cleaned: 0, cancelled: 0 });
});
