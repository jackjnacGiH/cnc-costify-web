(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root) root.CncPartLibrary = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const KNOWN_SUPPLIERS = Object.freeze(['MISUMI']);

    function normalizeExact(value = '') {
        return String(value == null ? '' : value)
            .normalize('NFKC')
            .trim()
            .toUpperCase()
            .replace(/\s+/g, ' ');
    }

    function stripKnownSupplierPrefix(value = '', supplier = '') {
        const normalized = normalizeExact(value);
        const normalizedSupplier = normalizeExact(supplier);
        const candidates = normalizedSupplier && KNOWN_SUPPLIERS.includes(normalizedSupplier)
            ? [normalizedSupplier]
            : KNOWN_SUPPLIERS;
        for (const known of candidates) {
            if (normalized === known) return normalized;
            const escaped = known.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            const match = normalized.match(new RegExp(`^${escaped}(?:\\s+|[：:])(.+)$`));
            if (match && match[1]) return normalizeExact(match[1]);
        }
        return normalized;
    }

    function lookupInput(row = {}) {
        const supplier = normalizeExact(row.supplier);
        const supplierPartNo = stripKnownSupplierPrefix(row.supplierPartNo, supplier);
        const rawPartCode = row.partNo || row.stepPartNo || row.partCode || '';
        return {
            partCode: stripKnownSupplierPrefix(rawPartCode, supplier),
            partName: normalizeExact(row.name || row.partName || row.description || ''),
            supplier,
            supplierPartNo,
        };
    }

    function resolveApi(target = typeof window !== 'undefined' ? window : null) {
        if (!target) return null;
        try {
            if (target.partLibraryAPI) return target.partLibraryAPI;
        } catch (_) {}
        try {
            if (target.parent && target.parent !== target && target.parent.partLibraryAPI) return target.parent.partLibraryAPI;
        } catch (_) {}
        return null;
    }

    function resultList(payload) {
        if (Array.isArray(payload)) return payload;
        if (Array.isArray(payload?.results)) return payload.results;
        if (Array.isArray(payload?.matches) && payload.matches.some(item => item && ('rowId' in item || 'inputIndex' in item || 'status' in item))) return payload.matches;
        return [];
    }

    function priceFromMatch(match = {}) {
        if (Number.isSafeInteger(Number(match.priceSatang)) && Number(match.priceSatang) >= 0) {
            return Number(match.priceSatang) / 100;
        }
        const price = Number(match.price);
        return Number.isFinite(price) && price >= 0 ? price : 0;
    }

    function cents(value) {
        const number = Number(value);
        return Number.isFinite(number) ? Math.round(number * 100) : 0;
    }

    return Object.freeze({
        KNOWN_SUPPLIERS,
        normalizeExact,
        stripKnownSupplierPrefix,
        lookupInput,
        resolveApi,
        resultList,
        priceFromMatch,
        cents,
    });
}));
