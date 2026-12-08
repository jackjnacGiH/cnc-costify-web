(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.CncQuoteClipboard = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';
    const MAX_TEXT = 100000;
    const MAX_IMAGE_URL = 16 * 1024 * 1024;
    function escapeHtml(value) {
        return String(value).replace(/[&<>"']/g, char => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[char]);
    }
    function validateText(text) {
        if (typeof text !== 'string' || !text.trim() || text.length > MAX_TEXT) throw new Error('Invalid quote text');
        return text;
    }
    function loadImage(source) {
        let localBlob = false;
        try { localBlob = source.startsWith('blob:') && new URL(source).origin === location.origin; } catch (_) {}
        if (typeof source !== 'string' || source.length > MAX_IMAGE_URL
            || (!localBlob && !/^data:image\/(?:png|jpeg|webp|gif|bmp);base64,[A-Za-z0-9+/]+={0,2}$/.test(source))) throw new Error('Invalid quote preview');
        return new Promise((resolve, reject) => {
            const image = new Image();
            const timer = setTimeout(() => { image.src = ''; reject(new Error('Quote preview timed out')); }, 10000);
            image.onload = () => {
                clearTimeout(timer);
                if (!image.naturalWidth || !image.naturalHeight || image.naturalWidth * image.naturalHeight > 24000000) reject(new Error('Quote preview is too large'));
                else resolve(image);
            };
            image.onerror = () => { clearTimeout(timer); reject(new Error('Unable to read quote preview')); };
            image.src = source;
        });
    }
    async function buildPayload(text, previewSource) {
        validateText(text);
        const image = await loadImage(previewSource);
        const available = 936;
        const scale = Math.min(available / image.naturalWidth, 650 / image.naturalHeight);
        const imageWidth = Math.max(1, Math.round(image.naturalWidth * scale)), imageHeight = Math.max(1, Math.round(image.naturalHeight * scale));
        const drawing = document.createElement('canvas'); drawing.width = imageWidth; drawing.height = imageHeight;
        const drawingContext = drawing.getContext('2d');
        if (!drawingContext) throw new Error('Unable to create drawing image');
        drawingContext.imageSmoothingEnabled = true; drawingContext.imageSmoothingQuality = 'high';
        drawingContext.drawImage(image, 0, 0, imageWidth, imageHeight);
        // Keep the PNG drawing-only, like Home. Quote text must remain editable.
        const imageDataUrl = drawing.toDataURL('image/png');
        // External paste targets cannot resolve the app's temporary blob URLs.
        const html = `<div><img src="${imageDataUrl}" alt="Drawing" style="max-width:1000px;height:auto"><pre style="white-space:pre-wrap;font-family:Arial,sans-serif">${escapeHtml(text)}</pre></div>`;
        return { text, html, imageDataUrl };
    }
    return { buildPayload, escapeHtml, validateText };
});
