const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(ROOT, 'PDF_JPG_Costify.html'), 'utf8');

function helperApi() {
    const start = source.indexOf('function resolveMaterialUnitPrice');
    const end = source.indexOf('const TRANSLATIONS =', start);
    assert.ok(start >= 0 && end > start, 'PDF optional-price helpers must be discoverable');
    const context = {};
    vm.createContext(context);
    vm.runInContext(`
        const roundUp10 = n => Math.ceil(n / 10) * 10;
        ${source.slice(start, end)}
        this.api = { resolveMaterialUnitPrice, resolveSetupUnitPrice, positiveQuoteQuantity, isMakePricingResult, planBulkPricingToggle };
    `, context);
    return context.api;
}

test('PDF material starts at the actual rounded price and applies the configured minimum only on demand', () => {
    const { resolveMaterialUnitPrice } = helperApi();

    assert.deepEqual(
        { ...resolveMaterialUnitPrice({ cost: 121.01 }, 250, false) },
        { actual: 130, unit: 130, minimumApplied: false }
    );
    assert.deepEqual(
        { ...resolveMaterialUnitPrice({ cost: 121.01 }, 250, true) },
        { actual: 130, unit: 250, minimumApplied: true }
    );
    assert.deepEqual(
        { ...resolveMaterialUnitPrice({ cost: 301 }, 250, true) },
        { actual: 310, unit: 310, minimumApplied: false },
        'a starting minimum must never lower a higher actual material price'
    );
    assert.deepEqual(
        { ...resolveMaterialUnitPrice({ cost: 121.01 }, 250.25, true) },
        { actual: 130, unit: 260, minimumApplied: true },
        'a decimal starting minimum must still be rounded upward to the next 10 THB'
    );
    assert.deepEqual(
        { ...resolveMaterialUnitPrice(null, 250, true) },
        { actual: 0, unit: 0, minimumApplied: false },
        'the optional minimum must not hide an unavailable material calculation'
    );
});

test('PDF setup is opt-in, amortized by row quantity, and never accumulates', () => {
    const { resolveSetupUnitPrice } = helperApi();

    assert.deepEqual(
        { ...resolveSetupUnitPrice(2, 350, false) },
        { total: 0, unit: 0 }
    );
    assert.deepEqual(
        { ...resolveSetupUnitPrice(2, 350, true) },
        { total: 350, unit: 175 }
    );
    assert.deepEqual(
        { ...resolveSetupUnitPrice(1, 350, true) },
        { total: 350, unit: 350 }
    );
});

test('PDF quantity stays a positive whole number before amortizing Setup', () => {
    const { positiveQuoteQuantity } = helperApi();

    assert.equal(positiveQuoteQuantity(8, 1), 8);
    assert.equal(positiveQuoteQuantity('3', 1), 3);
    assert.equal(positiveQuoteQuantity(1.5, 8), 8);
    assert.equal(positiveQuoteQuantity(0, 8), 8);
    assert.equal(positiveQuoteQuantity('invalid', 8), 8);
});

test('PDF bulk option planning toggles every checked Make row and skips other rows', () => {
    const { planBulkPricingToggle } = helperApi();
    const rows = [
        { fileId: 'visible', selected: true, type: 'manufacture', includeSetupCost: false },
        { fileId: 'hidden', selected: true, type: 'make', includeSetupCost: false },
        { fileId: 'buy', selected: true, type: 'purchase', includeSetupCost: false },
        { fileId: 'unchecked', selected: false, type: 'manufacture', includeSetupCost: false },
    ];

    const add = planBulkPricingToggle(rows, 'includeSetupCost');
    assert.equal(add.changed, true);
    assert.equal(add.nextValue, true);
    assert.deepEqual(Array.from(add.targetIds), ['visible', 'hidden']);

    const applied = rows.map(row => add.targetIds.includes(row.fileId)
        ? { ...row, includeSetupCost: add.nextValue }
        : row);
    const remove = planBulkPricingToggle(applied, 'includeSetupCost');
    assert.equal(remove.changed, true);
    assert.equal(remove.nextValue, false, 'the second bulk click removes setup instead of adding it again');
    assert.deepEqual(Array.from(remove.targetIds), ['visible', 'hidden']);

    const mixed = planBulkPricingToggle([
        { ...rows[0], includeSetupCost: true },
        { ...rows[1], includeSetupCost: false },
    ], 'includeSetupCost');
    assert.equal(mixed.nextValue, true, 'a mixed selection enables the option for every checked Make row');
});

test('PDF bulk planning leaves state untouched when no Make row is checked', () => {
    const { planBulkPricingToggle } = helperApi();
    const rows = [
        { fileId: 'unchecked', selected: false, type: 'manufacture', useMaterialMinimum: false },
        { fileId: 'buy', selected: true, type: 'purchase', useMaterialMinimum: false },
    ];
    const snapshot = JSON.stringify(rows);
    const plan = planBulkPricingToggle(rows, 'useMaterialMinimum');

    assert.equal(plan.changed, false);
    assert.deepEqual(Array.from(plan.targetIds), []);
    assert.equal(JSON.stringify(rows), snapshot);
});

test('PDF analysis, recompute, row controls, and header controls keep the optional-cost contract', () => {
    const recomputeStart = source.indexOf('function recompute(');
    const recomputeEnd = source.indexOf('// ═══ V5.62:', recomputeStart);
    const recompute = source.slice(recomputeStart, recomputeEnd);

    assert.match(source, /useMaterialMinimum: false, includeSetupCost: false/);
    assert.match(recompute, /positiveQuoteQuantity\(res\.qty, 1\)/);
    assert.match(recompute, /if \(!matCalc\) issues\.push\('material_cost_unavailable'\)/);
    assert.match(recompute, /resolveMaterialUnitPrice\(matCalc, minMaterial, useMaterialMinimum\)/);
    assert.match(recompute, /resolveSetupUnitPrice\(qty, configuredSetupTotal, includeSetupCost\)/);
    assert.match(recompute, /roundUp10\(unitMaterial \+ unitCnc \+ unitSetup/);
    assert.match(recompute, /useMaterialMinimum, includeSetupCost/);
    assert.match(source, /onClick=\{\(\) => onUpdate\(res\.fileId, 'useMaterialMinimum', !useMaterialMinimum\)\}/);
    assert.match(source, /onClick=\{\(\) => onUpdate\(res\.fileId, 'includeSetupCost', !includeSetupCost\)\}/);
    assert.match(source, /toggleSelectedPriceOption\('useMaterialMinimum'\)/);
    assert.match(source, /toggleSelectedPriceOption\('includeSetupCost'\)/);
    assert.match(source, /reviewStatus: 'review',[\s\S]{0,100}reviewedAt: null,[\s\S]{0,100}reviewedBy: null/);
});

function recomputeApi() {
    const start = source.indexOf('function parseStockDims(input)');
    const end = source.indexOf('const TRANSLATIONS =', start);
    assert.ok(start >= 0 && end > start, 'PDF recompute dependencies before TRANSLATIONS must be discoverable');
    const recomputeStart = source.indexOf('function shortPricingHash(value)');
    const recomputeEnd = source.indexOf('function resolvePdfPartLibraryApi()', recomputeStart);
    assert.ok(recomputeStart > end && recomputeEnd > recomputeStart, 'PDF recompute block must be discoverable');

    const pricing = require('../vendor/cnc-pricing-engine');
    const context = {
        window: { CncPricing: pricing },
        globalThis: { CncPricing: pricing },
        localStorage: { getItem: () => null },
        Number,
        String,
        Math,
        Array,
        Set,
        Map,
        Object,
        JSON,
    };
    context.globalThis = context;
    context.normalizeMachiningSettings = v => v || { mode: 'removal', hourlyRate: 400 };
    context.normalizeWireProcess = v => (v && v !== 'noOption' ? v : 'noOption');
    vm.createContext(context);
    vm.runInContext(`
        ${source.slice(start, end)}
        ${source.slice(recomputeStart, recomputeEnd)}
        this.recompute = recompute;
    `, context);
    return context.recompute;
}

test('PDF excludeMaterial defaults to false, deducts material cleanly when true, and restores when unchecked', () => {
    const recompute = recomputeApi();
    const densities = { S45C: 7.85 };
    const prices = { S45C: { price: 85, unit: 'kg' } };
    const groups = [{ id: 'steel', name: 'Carbon Steel', materials: ['S45C'], multiplier: 0.015 }];
    const startPrices = { material: 0, cnc: 300, cncSetup: 0 };
    const coatingPrices = {};
    const processPrices = { grinding: 0, sandblast: 0, wireCut: 0 };
    const machiningSettings = { mode: 'removal', hourlyRate: 400 };
    const baseRow = {
        fileId: 'row-1',
        fileName: 'RI-1010-001-A.pdf',
        type: 'manufacture',
        material: 'S45C',
        sizeMat: '100x1350',
        stockShape: 'round',
        qty: 1,
        removalRatio: 0.65,
        precisionBase: 1.0,
        coating: 'noOption',
        surface: 'noOption',
        wireCut: 'noOption',
        manualCnc: '',
        useMaterialMinimum: false,
        includeSetupCost: false,
    };

    const included = recompute(baseRow, densities, prices, groups, 1.0, startPrices, coatingPrices, processPrices, machiningSettings);
    assert.equal(included.excludeMaterial, false);
    assert.ok(included.unitMaterial > 0);
    assert.equal(included.unitMaterial, included.unitMaterialCalculated);
    assert.equal(included.priceEa, included.quantityBreaks[0].priceEa);

    const excluded = recompute({ ...included, excludeMaterial: true }, densities, prices, groups, 1.0, startPrices, coatingPrices, processPrices, machiningSettings);
    assert.equal(excluded.excludeMaterial, true);
    assert.equal(excluded.unitMaterial, 0);
    assert.equal(excluded.unitMaterialActual, included.unitMaterialActual);
    assert.equal(excluded.unitMaterialCalculated, included.unitMaterialCalculated);
    assert.equal(excluded.priceEa, Math.ceil((excluded.unitCnc + excluded.unitSetup + excluded.unitCoating + excluded.unitSurface + excluded.unitWireCut) / 10) * 10);
    assert.ok(excluded.priceEa < included.priceEa);
    assert.equal(excluded.totalCost, excluded.priceEa * excluded.qty);
    assert.equal(excluded.quantityBreaks[0].priceEa, excluded.priceEa);

    const restored = recompute({ ...excluded, excludeMaterial: false }, densities, prices, groups, 1.0, startPrices, coatingPrices, processPrices, machiningSettings);
    assert.equal(restored.excludeMaterial, false);
    assert.equal(restored.unitMaterial, included.unitMaterial);
    assert.equal(restored.priceEa, included.priceEa);
    assert.equal(restored.totalCost, included.totalCost);
});

test('PDF WorkingResultRow renders mutually exclusive material quote checkboxes below Copy', () => {
    assert.match(source, /role="group"\s+aria-label=\{`material-quote-mode-\$\{res\.fileName\}`\}/);
    assert.match(source, /aria-label=\{`exclude-material-\$\{res\.fileName\}`\}[\s\S]{0,180}checked=\{excludeMaterial\}[\s\S]{0,120}onChange=\{\(\) => \{ if \(!excludeMaterial\) onUpdate\(res\.fileId, 'excludeMaterial', true\); \}\}/);
    assert.match(source, /aria-label=\{`include-material-\$\{res\.fileName\}`\}[\s\S]{0,180}checked=\{!excludeMaterial\}[\s\S]{0,120}onChange=\{\(\) => \{ if \(excludeMaterial\) onUpdate\(res\.fileId, 'excludeMaterial', false\); \}\}/);
    const copyIndex = source.indexOf('onClick={() => onCopy(res)}');
    const groupIndex = source.indexOf('material-quote-mode-${res.fileName}');
    assert.ok(copyIndex > 0 && groupIndex > copyIndex, 'material checkboxes must appear below the Copy button');
});
