'use strict';
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./cnc-preview-queue.js'));
    else root.CncStepThumbnail = factory(root.CncPreviewQueue);
}(typeof globalThis !== 'undefined' ? globalThis : this, function (Queue) {
    const MAX_STL_BYTES = 8 * 1024 * 1024;
    const MAX_EXPORT_PNG_BYTES = 512 * 1024;
    // Keep the JSON/base64 request comfortably below the backend's 12 MiB
    // decoded image allowance. Each row is counted, including repeated parts.
    const MAX_EXPORT_TOTAL_BYTES = 8 * 1024 * 1024;
    function aborted() { return Object.assign(new Error('Preview cancelled'), { name: 'AbortError' }); }
    function checkAbort(signal) { if (signal?.aborted) throw aborted(); }
    function waitFor(value, signal) {
        if (!signal) return Promise.resolve(value);
        return new Promise((resolve, reject) => {
            const cancel = () => { signal.removeEventListener('abort', cancel); reject(aborted()); };
            signal.addEventListener('abort', cancel, { once: true });
            Promise.resolve(value).then(result => {
                signal.removeEventListener('abort', cancel);
                if (signal.aborted) reject(aborted()); else resolve(result);
            }, error => { signal.removeEventListener('abort', cancel); reject(error); });
            if (signal.aborted) cancel();
        });
    }

    async function blobToThumbnail(blob, options = {}) {
        const signal = options.signal;
        checkAbort(signal);
        if (!blob || blob.type !== 'image/png' || !Number.isInteger(blob.size)
            || blob.size < 33 || blob.size > MAX_EXPORT_PNG_BYTES || typeof blob.arrayBuffer !== 'function') throw new Error('STEP_PREVIEW_INVALID_PNG');
        const buffer = await waitFor(blob.arrayBuffer(), signal);
        checkAbort(signal);
        const bytes = new Uint8Array(buffer);
        const signature = [137, 80, 78, 71, 13, 10, 26, 10];
        if (bytes.length !== blob.size || !signature.every((value, index) => bytes[index] === value)) throw new Error('STEP_PREVIEW_INVALID_PNG');
        const view = new DataView(buffer);
        if (view.getUint32(8) !== 13 || bytes[12] !== 73 || bytes[13] !== 72 || bytes[14] !== 68 || bytes[15] !== 82) throw new Error('STEP_PREVIEW_INVALID_PNG');
        const width = view.getUint32(16), height = view.getUint32(20), depth = bytes[24], color = bytes[25];
        const allowedDepths = { 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] };
        if (!width || !height || width > 4096 || height > 4096 || !allowedDepths[color]?.includes(depth)
            || bytes[26] !== 0 || bytes[27] !== 0 || bytes[28] > 1) throw new Error('STEP_PREVIEW_INVALID_PNG');
        // A corrupted IHDR must not supply misleading dimensions to Excel.
        let crc = 0xffffffff;
        for (let i = 12; i < 29; i++) {
            crc ^= bytes[i];
            for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
        }
        if (((crc ^ 0xffffffff) >>> 0) !== view.getUint32(29)) throw new Error('STEP_PREVIEW_INVALID_PNG');
        let offset = 33, hasPixels = false, hasEnd = false;
        while (offset + 12 <= bytes.length) {
            const length = view.getUint32(offset), end = offset + length + 12;
            if (end > bytes.length) throw new Error('STEP_PREVIEW_INVALID_PNG');
            const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
            if (type === 'IHDR') throw new Error('STEP_PREVIEW_INVALID_PNG');
            if (type === 'IDAT' && length > 0) hasPixels = true;
            if (type === 'IEND') { hasEnd = length === 0 && end === bytes.length; break; }
            offset = end;
        }
        if (!hasPixels || !hasEnd) throw new Error('STEP_PREVIEW_INVALID_PNG');
        let binary = '';
        for (let offset = 0; offset < bytes.length; offset += 0x8000) binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
        checkAbort(signal);
        return { dataUrl: `data:image/png;base64,${globalThis.btoa(binary)}`, width, height };
    }

    async function collectExportThumbnails(descriptors, options = {}) {
        if (!Array.isArray(descriptors)) throw new TypeError('STEP preview descriptors must be an array');
        const { cache, signal, onProgress } = options;
        const thumbnails = Array(descriptors.length).fill(null), failedIndexes = [];
        let localManager = null, localDisposed = false, totalBytes = 0;
        const disposeLocal = () => {
            if (localManager && !localDisposed) { localDisposed = true; localManager.dispose(); }
        };
        signal?.addEventListener('abort', disposeLocal, { once: true });
        try {
            checkAbort(signal);
            if (cache?.settlePending) {
                try { await waitFor(cache.settlePending(), signal); }
                catch (error) { if (signal?.aborted || error?.name === 'AbortError') throw aborted(); }
                checkAbort(signal);
            }
            onProgress?.({ completed: 0, total: descriptors.length });
            for (let index = 0; index < descriptors.length; index++) {
                checkAbort(signal);
                const descriptor = descriptors[index];
                if (descriptor) {
                    try {
                        if (totalBytes >= MAX_EXPORT_TOTAL_BYTES) throw new Error('STEP_PREVIEW_EXPORT_LIMIT');
                        let entry = cache?.get?.(descriptor.key);
                        if (entry?.status !== 'ready' || !entry.blob) {
                            if (!localManager) localManager = (options.createManager || createManager)({ maxEntries: 2, maxBytes: 2 * 1024 * 1024 });
                            checkAbort(signal);
                            entry = await waitFor(localManager.request(descriptor), signal);
                        }
                        checkAbort(signal);
                        if (entry?.status !== 'ready' || !entry.blob) throw new Error('STEP_PREVIEW_UNAVAILABLE');
                        if (totalBytes + entry.blob.size > MAX_EXPORT_TOTAL_BYTES) throw new Error('STEP_PREVIEW_EXPORT_LIMIT');
                        const thumbnail = await blobToThumbnail(entry.blob, { signal });
                        checkAbort(signal);
                        totalBytes += entry.blob.size;
                        thumbnails[index] = thumbnail;
                    } catch (error) {
                        if (signal?.aborted || error?.name === 'AbortError') throw aborted();
                        failedIndexes.push(index);
                    }
                }
                onProgress?.({ completed: index + 1, total: descriptors.length });
            }
            checkAbort(signal);
            return { thumbnails, failedIndexes };
        } finally {
            signal?.removeEventListener('abort', disposeLocal);
            disposeLocal();
        }
    }

    function createPngRenderer(options = {}) {
        const THREE = options.THREE || globalThis.THREE, doc = options.document || globalThis.document;
        let renderer = null;
        function dispose() {
            if (!renderer) return;
            renderer.dispose(); renderer.forceContextLoss(); renderer = null;
        }
        async function render(bytes, signal) {
            if (signal?.aborted) throw aborted();
            if (!THREE?.STLLoader || !doc) throw new Error('STEP_PREVIEW_RENDERER_UNAVAILABLE');
            let geometry, material, edges, lines, scene;
            try {
                if (!renderer) {
                    renderer = new THREE.WebGLRenderer({ canvas: doc.createElement('canvas'), alpha: true, antialias: true, preserveDrawingBuffer: true });
                    renderer.setPixelRatio(1); renderer.setSize(720, 540, false);
                    renderer.setClearColor(0x000000, 0);
                    renderer.outputColorSpace = THREE.SRGBColorSpace;
                }
                geometry = new THREE.STLLoader().parse(bytes);
                const positions = geometry.getAttribute('position');
                if (!positions?.count || positions.count > 510000) throw new Error('STEP_PREVIEW_TOO_LARGE');
                geometry.computeBoundingBox();
                const center = geometry.boundingBox.getCenter(new THREE.Vector3());
                geometry.translate(-center.x, -center.y, -center.z); geometry.computeBoundingSphere();
                const radius = geometry.boundingSphere.radius;
                if (!Number.isFinite(radius) || radius <= 0) throw new Error('STEP_PREVIEW_EMPTY');
                scene = new THREE.Scene();
                material = new THREE.MeshStandardMaterial({ color: 0x60758d, metalness: .12, roughness: .58, side: THREE.DoubleSide });
                scene.add(new THREE.Mesh(geometry, material));
                edges = new THREE.EdgesGeometry(geometry, 35);
                lines = new THREE.LineBasicMaterial({ color: 0x22344a, transparent: true, opacity: .55 });
                scene.add(new THREE.LineSegments(edges, lines));
                scene.add(new THREE.AmbientLight(0xffffff, 1.25));
                const key = new THREE.DirectionalLight(0xffffff, 2.3); key.position.set(2, -3, 5); scene.add(key);
                const fill = new THREE.DirectionalLight(0xe7efff, .9); fill.position.set(-3, 2, 1); scene.add(fill);
                const span = radius * 1.12, camera = new THREE.OrthographicCamera(-span * 4 / 3, span * 4 / 3, span, -span, radius * .01, radius * 12);
                camera.up.set(0, 0, 1); camera.position.set(radius * 3, -radius * 3, radius * 2.4); camera.lookAt(0, 0, 0);
                renderer.render(scene, camera);
                const canvas = doc.createElement('canvas'); canvas.width = 720; canvas.height = 540;
                const context = canvas.getContext('2d'); context.drawImage(renderer.domElement, 0, 0);
                const pixels = context.getImageData(0, 0, 720, 540).data;
                let left = 720, top = 540, right = -1, bottom = -1;
                for (let y = 0; y < 540; y++) for (let x = 0; x < 720; x++) {
                    if (pixels[(y * 720 + x) * 4 + 3] > 8) { left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y); }
                }
                if (right < left) throw new Error('STEP_PREVIEW_EMPTY');
                const pad = Math.ceil(Math.max(right - left, bottom - top) * .035) + 2;
                left = Math.max(0, left - pad); top = Math.max(0, top - pad); right = Math.min(719, right + pad); bottom = Math.min(539, bottom + pad);
                const cropped = doc.createElement('canvas'); cropped.width = right - left + 1; cropped.height = bottom - top + 1;
                cropped.getContext('2d').drawImage(canvas, left, top, cropped.width, cropped.height, 0, 0, cropped.width, cropped.height);
                const blob = await new Promise((resolve, reject) => cropped.toBlob(value => value ? resolve(value) : reject(new Error('STEP_PREVIEW_EMPTY')), 'image/png'));
                if (signal?.aborted) throw aborted();
                return blob;
            } finally {
                scene?.clear(); edges?.dispose(); lines?.dispose(); material?.dispose(); geometry?.dispose(); renderer?.renderLists.dispose();
            }
        }
        return Object.freeze({ render, dispose });
    }

    function createManager(options = {}) {
        const queue = Queue.createQueue({ concurrency: 1 }), entries = new Map();
        const fetcher = options.fetch || globalThis.fetch.bind(globalThis), urls = options.urls || globalThis.URL;
        const png = options.renderer || createPngRenderer(options);
        const limit = Math.max(1, options.maxEntries || 80), byteLimit = Math.max(1024, options.maxBytes || 20 * 1024 * 1024);
        let visible = new Set(), disposed = false;
        const notify = () => { if (!disposed) options.onChange?.(); };
        function remove(key) {
            const entry = entries.get(key); entries.delete(key); queue.cancel(key);
            if (entry?.url) urls.revokeObjectURL(entry.url);
        }
        function trim() {
            let bytes = [...entries.values()].reduce((sum, entry) => sum + (entry.bytes || 0), 0);
            for (const [key, entry] of entries) {
                if (entries.size <= limit && bytes <= byteLimit) break;
                if (visible.has(key) || entry.status === 'pending') continue;
                bytes -= entry.bytes || 0; remove(key);
            }
        }
        async function request(descriptor) {
            const { key, file, productId, labelEntry = '', sourceFingerprint = '' } = descriptor;
            if (disposed || !file || !key || !productId) return null;
            if (entries.has(key)) return entries.get(key).promise || entries.get(key);
            trim();
            if (entries.size >= limit) {
                const victim = [...entries].find(([id, entry]) => !visible.has(id) && entry.status !== 'pending');
                if (victim) remove(victim[0]); else return null;
            }
            const entry = { status: 'pending', url: '', bytes: 0 }; entries.set(key, entry); trim(); notify();
            entry.promise = queue.enqueue(key, async signal => {
                const body = new FormData(); body.append('file', file); body.append('product_id', productId);
                if (labelEntry) body.append('label_entry', labelEntry);
                if (sourceFingerprint) body.append('source_fingerprint', sourceFingerprint);
                const response = await fetcher('/api/assembly/part-preview', { method: 'POST', body, signal });
                if (!response.ok) throw new Error(response.status === 409 || response.status === 429 ? 'STEP_PREVIEW_BUSY' : 'STEP_PREVIEW_FAILED');
                if (Number(response.headers?.get('content-length')) > MAX_STL_BYTES) throw new Error('STEP_PREVIEW_TOO_LARGE');
                const bytes = await response.arrayBuffer();
                if (signal.aborted) throw aborted();
                if (!bytes.byteLength || bytes.byteLength > MAX_STL_BYTES) throw new Error('STEP_PREVIEW_TOO_LARGE');
                return png.render(bytes, signal);
            }).then(result => {
                if (disposed || entries.get(key) !== entry) return null;
                delete entry.promise;
                if (result.status === 'cancelled') { entries.delete(key); return null; }
                if (result.status === 'fulfilled' && result.value?.size > 0 && result.value.size <= byteLimit && result.value.type === 'image/png') {
                    let used = [...entries.values()].reduce((sum, item) => sum + (item.bytes || 0), 0);
                    for (const [id, item] of entries) {
                        if (used + result.value.size <= byteLimit) break;
                        if (id === key || visible.has(id) || item.status === 'pending') continue;
                        used -= item.bytes || 0; remove(id);
                    }
                    if (used + result.value.size <= byteLimit) {
                        entry.url = urls.createObjectURL(result.value); entry.blob = result.value; entry.bytes = result.value.size; entry.status = 'ready';
                    } else { entry.status = 'error'; entry.error = 'unavailable'; }
                } else { entry.status = 'error'; entry.error = result.error?.message === 'STEP_PREVIEW_BUSY' ? 'busy' : 'unavailable'; }
                trim(); notify(); return entry;
            });
            return entry.promise;
        }
        return Object.freeze({
            request,
            settlePending() { return Promise.all([...entries.values()].map(entry => entry.promise).filter(Boolean)); },
            get(key) { const entry = entries.get(key); if (entry) { entries.delete(key); entries.set(key, entry); } return entry; },
            retry(key) { if (entries.get(key)?.status === 'error') remove(key); },
            retain(keys) { for (const key of entries.keys()) if (!keys.has(key)) remove(key); },
            setVisible(keys) {
                visible = new Set(keys);
                for (const [key, entry] of entries) if (entry.status === 'pending' && !visible.has(key)) remove(key);
                trim();
            },
            pause() { for (const [key, entry] of entries) if (entry.status === 'pending') remove(key); },
            clear() { queue.clear(); for (const key of entries.keys()) remove(key); visible.clear(); },
            dispose() { disposed = true; queue.dispose(); for (const key of entries.keys()) remove(key); png.dispose(); },
            stats() { return { entries: entries.size, bytes: [...entries.values()].reduce((sum, entry) => sum + (entry.bytes || 0), 0), ...queue.stats() }; }
        });
    }
    return Object.freeze({ MAX_STL_BYTES, MAX_EXPORT_PNG_BYTES, MAX_EXPORT_TOTAL_BYTES, createPngRenderer, createManager, blobToThumbnail, collectExportThumbnails });
}));
