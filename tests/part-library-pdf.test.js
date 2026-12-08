'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const helper = require('../vendor/cnc-part-library.js');
const source = fs.readFileSync(path.join(__dirname, '..', 'PDF_JPG_Costify.html'), 'utf8');

function section(startMarker, endMarker) {
    const start = source.indexOf(startMarker);
    assert.notEqual(start, -1, `missing start marker: ${startMarker}`);
    const end = source.indexOf(endMarker, start + startMarker.length);
    assert.notEqual(end, -1, `missing end marker: ${endMarker}`);
    return source.slice(start, end);
}

function loadApply() {
    const body = section('function pdfPartLibraryPrice(', 'function safePdfPartLibraryImageUrl(');
    const context = vm.createContext({
        window: { CncPartLibrary: helper },
        PDF_PART_LIBRARY_AUTO_SWITCH_MATCHES: new Set(['supplier_part_no', 'part_code', 'alias']),
        normalizePdfRowType: value => ['manufacture', 'purchase', 'ignore'].includes(value) ? value : 'manufacture',
        purchaseMoney: value => Number.isFinite(Number(value)) && Number(value) > 0 ? Math.round(Number(value) * 100) / 100 : 0,
        Date,
        Number,
        String,
        Math,
    });
    vm.runInContext(`${body}\nthis.apply = applyPdfPartLibraryResult; this.markFailure = markPdfPartLibraryLookupFailure;`, context);
    return { apply: context.apply, markFailure: context.markFailure };
}

function loadRecompute() {
    const body = section('function recompute(', 'function resolvePdfPartLibraryApi(');
    const context = vm.createContext({
        normalizePdfRowType: value => ['manufacture', 'purchase', 'ignore'].includes(value) ? value : 'manufacture',
        positiveQuoteQuantity: value => Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : 1,
        purchaseMoney: value => Number.isFinite(Number(value)) && Number(value) > 0 ? Math.round(Number(value) * 100) / 100 : 0,
        purchaseTotal: (price, qty) => Math.round(Number(price) * 100) * Number(qty) / 100,
        pdfPartLibrarySnapshotIsCurrent: (row = {}, purchasePrice = 0) => {
            if (row.priceSource !== 'part_library') return true;
            const snapshot = row.partLibrarySnapshot || {};
            const cents = Math.round((Number(purchasePrice) || 0) * 100);
            return row.partLibraryMatchStatus === 'matched'
                && Boolean(row.partLibraryId) && String(snapshot.partId || '') === String(row.partLibraryId || '')
                && Boolean(row.partLibraryVersion) && String(snapshot.version || '') === String(row.partLibraryVersion || '')
                && Boolean(row.partLibraryPriceHistoryId) && String(snapshot.priceHistoryId || '') === String(row.partLibraryPriceHistoryId || '')
                && Number(snapshot.priceSatang) === cents
                && String(row.priceCurrency || snapshot.currency || 'THB').toUpperCase() === 'THB';
        },
        Number,
        String,
        Math,
    });
    vm.runInContext(`${body}\nthis.recompute = recompute;`, context);
    return context.recompute;
}

const exactPkws2 = {
    status: 'matched',
    matchType: 'part_code',
    matches: [{
        partId: 'part-pkws2', partCode: 'PKWS2', partName: 'PKWS2', supplier: '', supplierPartNo: 'PKWS2',
        priceSatang: 7735, currency: 'THB', version: 4, latestPriceHistoryId: 'price-4',
        primaryImageId: 'image-1', imageCount: 1,
    }],
};

test('PDF/JPG exposes compact Make, Purchase and Ignore controls with a Part Library bridge and gallery', () => {
    assert.match(source, /<script src="\/vendor\/cnc-part-library\.js"><\/script>/);
    assert.match(source, /<option value="manufacture">\{t\.typeManufacture\}<\/option>/);
    assert.match(source, /<option value="purchase">\{t\.typePurchase\}<\/option>/);
    assert.match(source, /<option value="ignore">\{t\.typeIgnore\}<\/option>/);
    assert.match(source, /window\.partLibraryAPI/);
    assert.match(source, /window\.parent\.partLibraryAPI/);
    assert.match(source, /role="dialog" aria-modal="true"/);
    assert.match(source, /onViewPartLibrary\(res\.partLibraryId\)/);
    assert.match(source, /aria-label="supplier"/);
    assert.match(source, /aria-label="supplier-part-number"/);
    assert.match(source, /aria-label="purchase-price"/);
});

test('PDF/JPG Purchase calculation keeps satang and bypasses every manufacturing cost', () => {
    const recompute = loadRecompute();
    const row = recompute({
        type: 'purchase', qty: 2, purchasePrice: 77.35,
        material: 'S45C', sizeMat: '100x100x100', removalRatio: 0.99,
        coating: 'Hard Anodize', surface: 'sandblasting', wireCut: 'wireCut_edm_drawing',
        manualCnc: 9999, includeSetupCost: true, useMaterialMinimum: true,
    }, {}, {}, {}, 3, { material: 500, cnc: 900, cncSetup: 350 }, {}, { grinding: 100, sandblast: 100, wireCut: 100 });

    assert.equal(row.pricingValid, true);
    assert.equal(row.priceEa, 77.35);
    assert.equal(row.totalCost, 154.7);
    assert.equal(row.unitMaterial, 0);
    assert.equal(row.unitCnc, 0);
    assert.equal(row.unitSetup, 0);
    assert.equal(row.unitCoating, 0);
    assert.equal(row.unitSurface, 0);
    assert.equal(row.unitWireCut, 0);
    assert.equal(row.includeSetupCost, false);
    assert.deepEqual(Array.from(row.pricingIssues), []);
});

test('an exact PKWS2 match can switch only a new unconfirmed row and snapshots 77.35', () => {
    const { apply } = loadApply();
    const calculateRow = row => ({ ...row, priceEa: row.purchasePrice, totalCost: row.purchasePrice * (row.qty || 1) });
    const fresh = apply({ fileId: 'fresh', type: 'manufacture', typeManuallySet: false, reviewStatus: 'review', partNo: 'PKWS2', qty: 2 }, exactPkws2, { allowAutoSwitch: true, calculateRow });
    assert.equal(fresh.changed, true);
    assert.equal(fresh.row.type, 'purchase');
    assert.equal(fresh.row.purchasePrice, 77.35);
    assert.equal(fresh.row.totalCost, 154.7);
    assert.equal(fresh.row.priceSource, 'part_library');
    assert.equal(fresh.row.partLibraryPriceHistoryId, 'price-4');
    assert.equal(fresh.row.partLibrarySnapshot.priceSatang, 7735);
    assert.equal(fresh.row.partLibraryImageCount, 1);

    const manualMake = apply({ fileId: 'manual-make', type: 'manufacture', typeManuallySet: true, reviewStatus: 'review', partNo: 'PKWS2' }, exactPkws2, { allowAutoSwitch: true, calculateRow });
    assert.equal(manualMake.changed, true);
    assert.equal(manualMake.row.type, 'manufacture');
    assert.equal(manualMake.row.purchasePrice, undefined);
    assert.equal(manualMake.row.partLibraryMatchStatus, 'suggestion');
});

test('ambiguity never guesses and Manual or MISUMI price always wins over Part Library', () => {
    const { apply } = loadApply();
    const calculateRow = row => row;
    const ambiguous = apply({ fileId: 'a', type: 'purchase', partNo: 'DUP', purchasePrice: 0, priceSource: '' }, {
        status: 'ambiguous', matchType: 'part_name', matches: [{ partId: '1' }, { partId: '2' }],
    }, { calculateRow });
    assert.equal(ambiguous.row.purchasePrice, 0);
    assert.equal(ambiguous.row.partLibraryMatchStatus, 'ambiguous');

    for (const priceSource of ['manual', 'misumi_wos']) {
        const kept = apply({ fileId: priceSource, type: 'purchase', partNo: 'PKWS2', purchasePrice: 88, priceSource }, exactPkws2, { calculateRow });
        assert.equal(kept.changed, false);
        assert.equal(kept.row.purchasePrice, 88);
        assert.equal(kept.row.priceSource, priceSource);
    }
});

test('part-name exact match is suggestion-only while strong alias may auto-switch', () => {
    const { apply } = loadApply();
    const calculateRow = row => ({ ...row, recalculated: true });
    const make = { fileId: 'name-only', type: 'manufacture', typeManuallySet: false, reviewStatus: 'review',
        partName: 'PKWS2', unitMaterial: 250, unitCnc: 410, priceEa: 660, totalCost: 1320 };
    const weak = apply(make, { ...exactPkws2, matchType: 'part_name' }, { allowAutoSwitch: true, calculateRow });
    assert.equal(weak.changed, true);
    assert.equal(weak.row.type, 'manufacture');
    assert.equal(weak.row.partLibraryMatchStatus, 'suggestion');
    assert.equal(weak.row.unitMaterial, 250);
    assert.equal(weak.row.unitCnc, 410);
    assert.equal(weak.row.totalCost, 1320);
    assert.equal(weak.row.purchasePrice, undefined);

    const alias = apply({ ...make, fileId: 'approved-alias' }, { ...exactPkws2, matchType: 'alias' }, { allowAutoSwitch: true, calculateRow });
    assert.equal(alias.row.type, 'purchase');
    assert.equal(alias.row.purchasePrice, 77.35);
});

test('prior Part Library price becomes invalid on missing, ambiguous, stale version or IPC failure', () => {
    const { apply, markFailure } = loadApply();
    const recompute = loadRecompute();
    const calculateRow = row => recompute(row, {}, {}, {}, 1, {}, {}, {});
    const current = {
        type: 'purchase', qty: 2, purchasePrice: 77.35, priceSource: 'part_library', priceCurrency: 'THB',
        partLibraryId: 'part-pkws2', partLibraryVersion: '4', partLibraryPriceHistoryId: 'price-4',
        partLibraryMatchStatus: 'matched',
        partLibrarySnapshot: { partId: 'part-pkws2', version: '4', priceHistoryId: 'price-4', priceSatang: 7735, currency: 'THB' },
    };
    assert.equal(calculateRow(current).pricingValid, true);

    const missing = apply(current, { status: 'not_found', matchType: 'part_code', matches: [] }, { calculateRow });
    assert.equal(missing.row.purchasePrice, 77.35);
    assert.equal(missing.row.partLibraryMatchStatus, 'stale');
    assert.equal(missing.row.pricingValid, false);
    assert.ok(missing.row.pricingIssues.includes('part_library_price_stale'));

    const ambiguous = apply(current, { status: 'ambiguous', matchType: 'part_code', matches: [{ partId: 'a' }, { partId: 'b' }] }, { calculateRow });
    assert.equal(ambiguous.row.partLibraryMatchStatus, 'stale');
    assert.equal(ambiguous.row.pricingValid, false);

    const versionStale = calculateRow({ ...current, partLibraryVersion: '5' });
    assert.equal(versionStale.pricingValid, false);
    assert.ok(versionStale.pricingIssues.includes('part_library_price_stale'));

    const failed = markFailure(current, { calculateRow });
    assert.equal(failed.row.partLibraryMatchStatus, 'stale');
    assert.equal(failed.row.partLibraryMatchReason, 'lookup_error');
    assert.equal(failed.row.pricingValid, false);
});

test('non-THB Part Library prices are not filled and cannot be verified/exported', () => {
    const { apply } = loadApply();
    const recompute = loadRecompute();
    const usd = apply({ type: 'purchase', qty: 1, purchasePrice: 0, priceSource: '' }, {
        ...exactPkws2,
        matches: [{ ...exactPkws2.matches[0], currency: 'USD' }],
    }, { calculateRow: row => recompute(row, {}, {}, {}, 1, {}, {}, {}) });
    assert.equal(usd.row.purchasePrice || 0, 0);
    assert.equal(usd.row.partLibraryMatchStatus, 'currency_unsupported');
    assert.equal(usd.row.pricingValid, false);
    assert.ok(usd.row.pricingIssues.includes('purchase_currency_unsupported'));
});

test('IPC ok:false clears the lookup fingerprint, shows stale status and existing guards block verify/export', () => {
    const matching = section('// Exact deterministic matching only.', 'useEffect(() => {\n                    if (!partGallery) return;');
    assert.match(matching, /if \(payload\?\.ok === false\) \{\s*markLookupFailure\(\)/);
    assert.match(matching, /partLibraryFingerprintRef\.current = ''/);
    assert.match(source, /partLibraryMatchStatus === 'stale'/);
    assert.match(source, /issue === 'part_library_price_stale'/);
    assert.match(source, /r\.fileId === fileId && r\.pricingValid/);
    assert.match(source, /confirmRowsForExport\(results\.filter/);
});

test('clearing a manual purchase price disables refill until the explicit library action', () => {
    const update = section('const updateResult = useCallback(', 'const markReviewed = useCallback(');
    assert.match(update, /partLibraryAutoFillDisabled: true/);
    assert.match(update, /partLibraryMatchStatus: hasManualPrice \? '' : 'manual_disabled'/);
    assert.match(source, /const enablePartLibraryForResult = useCallback/);
    assert.match(source, /partLibraryAutoFillDisabled: false/);
    assert.match(source, /onEnablePartLibrary\(res\.fileId\)/);
});
