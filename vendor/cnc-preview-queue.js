'use strict';
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.CncPreviewQueue = factory();
}(typeof self !== 'undefined' ? self : this, function () {
    // Cancelled running work retains its slot until its cleanup finishes. Releasing
    // it immediately would allow rapid remove/re-add actions to exceed the limit.
    function createQueue(options) {
        const concurrency = Math.max(1, Math.min(3, Math.trunc(Number(options?.concurrency) || 2)));
        const jobs = new Map();
        const waiting = [];
        let active = 0, disposed = false;
        function settle(job, result) {
            if (job.settled) return;
            job.settled = true;
            job.resolve(result);
        }
        function pump() {
            while (!disposed && active < concurrency && waiting.length) {
                const job = waiting.shift();
                if (job.controller.signal.aborted || jobs.get(job.key) !== job) continue;
                active++;
                job.started = true;
                Promise.resolve().then(() => {
                    if (job.controller.signal.aborted) return;
                    return job.run(job.controller.signal);
                }).then(value => {
                    if (!job.controller.signal.aborted && jobs.get(job.key) === job) settle(job, { status: 'fulfilled', value });
                }, error => {
                    if (!job.controller.signal.aborted && jobs.get(job.key) === job) settle(job, { status: 'rejected', error });
                }).finally(() => {
                    active--;
                    if (jobs.get(job.key) === job) jobs.delete(job.key);
                    settle(job, { status: 'cancelled' });
                    pump();
                });
            }
        }
        function cancel(key) {
            const job = jobs.get(key);
            if (!job) return;
            jobs.delete(key);
            job.controller.abort();
            settle(job, { status: 'cancelled' });
            if (!job.started) {
                const index = waiting.indexOf(job);
                if (index !== -1) waiting.splice(index, 1);
            }
        }
        function clear() { Array.from(jobs.keys()).forEach(cancel); }
        return Object.freeze({
            enqueue(key, run) {
                if (disposed) return Promise.resolve({ status: 'cancelled' });
                if (jobs.has(key)) return jobs.get(key).promise;
                const job = { key, run, controller: new AbortController(), started: false, settled: false };
                job.promise = new Promise(resolve => { job.resolve = resolve; });
                jobs.set(key, job);
                waiting.push(job);
                pump();
                return job.promise;
            },
            cancel, clear,
            retain(keys) { Array.from(jobs.keys()).filter(key => !keys.has(key)).forEach(cancel); },
            dispose() { disposed = true; clear(); },
            stats() { return { active, pending: waiting.length, concurrency, disposed }; },
        });
    }
    return Object.freeze({ createQueue });
}));
