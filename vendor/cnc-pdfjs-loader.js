(function (root) {
    'use strict';
    // Start loading early; every caller awaits this promise before opening a PDF.
    root.CncPdfReady = import('/vendor/pdfjs/pdf.mjs').then(function (library) {
        library.GlobalWorkerOptions.workerSrc = '/vendor/pdfjs/pdf.worker.mjs';
        var configured = Object.assign({}, library, {
            getDocument: function (options) {
                return library.getDocument(Object.assign({
                    cMapUrl: '/vendor/pdfjs/cmaps/', cMapPacked: true,
                    standardFontDataUrl: '/vendor/pdfjs/standard_fonts/',
                    wasmUrl: '/vendor/pdfjs/wasm/', iccUrl: '/vendor/pdfjs/iccs/'
                }, options, { isEvalSupported: false }));
            }
        });
        root.pdfjsLib = configured;
        return configured;
    });
    // Callers surface the original rejection. Avoid an unhandled early-load error.
    root.CncPdfReady.catch(function () {});
})(window);
