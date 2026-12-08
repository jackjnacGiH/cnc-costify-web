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
