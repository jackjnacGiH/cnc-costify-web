'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const snapshots = require('../vendor/cnc-quote-snapshot');
const customerExport = require('../vendor/cnc-assembly-export');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const pdf = read('PDF_JPG_Costify.html');
function clipboard(row) {
    const context = vm.createContext({ window: { CncQuoteSnapshot: snapshots },
        normalizePdfRowType: value => value || 'manufacture',
        parseStockInfo: size => ({ valid: !!size, dims: String(size || '').split('x').map(Number) }),
    });
    const start = pdf.indexOf('function normalizeWireProcess(value)');
    vm.runInContext(pdf.slice(start, pdf.indexOf('function shortPricingHash(value)', start)), context);
    return context.buildPdfQuoteClipboardText(row, 'en');
}
const row = { type: 'manufacture', pricingValid: true, partName: 'PART-A', partNo: 'DWG-A', qty: 12,
    material: 'A5083', sizeMat: '120x120x210', unitMaterial: 1860, unitCnc: 4320,
    unitCoating: 710, coating: 'Anodize', unitSurface: 510, surface: 'sandblasting',
    unitWireCut: 500, wireCut: 'wireCut_drawing', unitSetup: 25, setupTotal: 300, includeSetupCost: true,
    priceEa: 7925, totalCost: 95100, total: 95100,
    pricingFingerprint: 'settings-v1', sourceFingerprint: 'source-v1',
    manualCnc: 4600, coatingCalcDetail: { areaSqIn: 200.88 }, notes: 'Engineer checked',
};
function homeRow(source) {
    return { ...source, quantity: source.qty, materialCost: source.unitMaterial, includedMaterialCost: source.unitMaterial,
        coatingCost: source.unitCoating, grindingCost: source.unitSurface, wireCutCost: source.unitWireCut,
        machiningPrice: source.unitCnc, cncSetupCost: source.unitSetup, unitPrice: source.priceEa, totalPrice: source.total };
}

test('three workflows capture the same canonical numbers without changing engine policy or metadata', () => {
    const quotes = [snapshots.fromHome(homeRow(row)), snapshots.fromPdf(row), snapshots.fromAssembly(row)];
    const keys = ['quantity', 'materialCost', 'includedMaterialCost', 'coatingCost', 'grindingCost', 'wireCutCost',
        'machiningPrice', 'cncSetupCost', 'unitPrice', 'totalPrice'];
    const numbers = quote => Object.fromEntries(keys.map(key => [key, quote[key]]));
    assert.deepEqual(numbers(quotes[0]), numbers(quotes[1]));
    assert.deepEqual(numbers(quotes[1]), numbers(quotes[2]));
    quotes.forEach(quote => {
        assert.equal(quote.manualCnc, 4600);
        assert.equal(quote.sourceFingerprint, 'source-v1');
        assert.equal(quote.pricingFingerprint, 'settings-v1');
        assert.ok(Object.isFrozen(quote));
        assert.ok(Object.isFrozen(quote.coatingCalcDetail));
    });
});

test('snapshot isolates async export from later source row or nested metadata edits', () => {
    const source = { ...row, coatingCalcDetail: { areaSqIn: 200.88 }, pricingIssues: [] };
    const quote = snapshots.fromPdf(source);
    source.qty = 999;
    source.priceEa = 1;
    source.coatingCalcDetail.areaSqIn = 999;
    source.pricingIssues.push('changed');
    assert.equal(quote.quantity, 12);
    assert.equal(quote.unitPrice, 7925);
    assert.equal(quote.coatingCalcDetail.areaSqIn, 200.88);
    assert.deepEqual(quote.pricingIssues, []);
});

test('PDF Copy and both customer Excel layouts use identical amount and setup totals', () => {
    const quote = snapshots.fromPdf(row), text = clipboard(quote);
    assert.match(text, /Net CNC after discount: 4,320\.00 THB/);
    assert.match(text, /CNC Setup Cost : 25\.00 THB/);
    assert.match(text, /Unit price: 7,925\.00 THB\/Ea\./);
    assert.match(text, /Quantity: 12 Ea\./);
    assert.match(text, /Total: 95,100\.00 THB/);
    for (const table of [customerExport.buildPdfTable([quote], { language: 'en' }),
        customerExport.buildTable([snapshots.fromAssembly(row)], { language: 'en' })]) {
        const cell = key => table.rows[0][table.keys.indexOf(key)];
        assert.equal(cell('qty'), 12);
        assert.equal(cell('unitMaterial'), 1860);
        assert.equal(cell('cncProcessEa'), 6065);
        assert.equal(cell('priceEa'), 7925);
        assert.equal(cell('total'), 95100);
        assert.match(cell('notes'), /Setup Cost ฿300 included/);
        assert.equal(table.rows.at(-1)[table.keys.indexOf('total')], 95100);
    }
});

test('purchase rows retain exact supplier prices and cents, without manufacturing charges', () => {
    const purchase = { type: 'purchase', pricingValid: true, partName: 'SCREW', qty: 7,
        priceEa: 12.34, purchasePrice: 12.34, totalCost: 86.38, total: 86.38, supplier: 'MISUMI', supplierPartNo: 'X-1' };
    const quote = snapshots.fromPdf(purchase);
    assert.match(clipboard(quote), /Total: 86\.38 THB/);
    assert.doesNotMatch(clipboard(quote), /Material Cost|Net CNC|CNC Setup/);
    for (const table of [customerExport.buildPdfTable([quote]), customerExport.buildTable([snapshots.fromAssembly(purchase)])]) {
        assert.equal(table.rows[0][table.keys.indexOf('total')], 86.38);
        assert.equal(table.rows[0][table.keys.indexOf('cncProcessEa')], '');
    }
});

test('adapters preserve authoritative unit rounding, fractional setup amortization and excluded material', () => {
    const source = { ...homeRow(row), quantity: 3, cncSetupCost: 100 / 3, unitPrice: 8050,
        totalPrice: 24150, includedMaterialCost: 0 };
    const quote = snapshots.fromHome(source);
    assert.equal(quote.unitPrice, 8050);
    assert.equal(quote.totalPrice, 24150);
    assert.equal(quote.cncSetupCost, 100 / 3);
    assert.equal(quote.materialCost, 1860);
    assert.equal(quote.includedMaterialCost, 0);
});

test('adapters fail closed on invalid quantities or non-finite canonical amounts', () => {
    for (const qty of ['', null, 0, 1.5, Infinity, 9007199254740992]) {
        assert.throws(() => snapshots.fromPdf({ ...row, qty }), /Invalid quote/);
    }
    for (const priceEa of ['', null, -1, NaN, Infinity]) {
        assert.throws(() => snapshots.fromAssembly({ ...row, priceEa }), /Invalid quote/);
    }
});

test('all workflow output boundaries load and use the shared adapter without replacing calculation engines', () => {
    const main = read('CNC_Costify_AI_V6.html'), assembly = read('Assembly_File.html');
    for (const source of [main, pdf, assembly]) assert.match(source, /src="\/vendor\/cnc-quote-snapshot\.js"/);
    assert.match(main, /CncQuoteSnapshot\.fromHome\(/);
    assert.match(pdf, /row = window\.CncQuoteSnapshot\.fromPdf\(row\)/);
    assert.match(pdf, /exportPlan\.exportRows\.map\(row => window\.CncQuoteSnapshot\.fromPdf\(row\)\)/);
    assert.match(assembly, /selected\.map\(row=>window\.CncQuoteSnapshot\.fromAssembly\(row\)\)/);
});
