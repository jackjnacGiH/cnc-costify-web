const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const helper = require('../vendor/cnc-part-library.js');
const assembly = fs.readFileSync(path.join(__dirname, '..', 'Assembly_File.html'), 'utf8');

function section(startMarker, endMarker) {
    const start = assembly.indexOf(startMarker);
    assert.notEqual(start, -1, `missing start marker: ${startMarker}`);
    const end = assembly.indexOf(endMarker, start + startMarker.length);
    assert.notEqual(end, -1, `missing end marker: ${endMarker}`);
    return assembly.slice(start, end);
}

function loadApplyPartLibraryResult() {
    const source = section('function partLibraryPrice(match={})', 'async function refreshPartLibraryPrices');
    const context = vm.createContext({
        window: {CncPartLibrary: helper},
        isPartLibraryEligible: row => row.type === 'purchase'
            && row.partLibraryAutoFillDisabled !== true
            && !['manual', 'misumi_wos', 'misumi_web'].includes(String(row.priceSource || ''))
            && (!(Number(row.purchasePrice) > 0) || row.priceSource === 'part_library'),
        calculate: row => ({...row, qty: Number(row.qty) || 1, priceEa: Number(row.purchasePrice) || 0, total: (Number(row.purchasePrice) || 0) * (Number(row.qty) || 1)}),
        Date,
        Math,
        Number,
        String,
    });
    vm.runInContext(`${source}\nthis.apply=applyPartLibraryResult;`, context);
    return context.apply;
}

test('Part Library exact identity normalization preserves meaningful punctuation', () => {
    assert.equal(helper.normalizeExact('  pkws2  '), 'PKWS2');
    assert.equal(helper.normalizeExact('ab-1 / x_2 + (l).'), 'AB-1 / X_2 + (L).');
    assert.equal(helper.normalizeExact('ＡＢ－１２'), 'AB-12');
});

test('only a recognized supplier prefix is removed from a Part code', () => {
    assert.equal(helper.stripKnownSupplierPrefix('MISUMI   PKWS2'), 'PKWS2');
    assert.equal(helper.stripKnownSupplierPrefix('misumi:pkws2'), 'PKWS2');
    assert.equal(helper.stripKnownSupplierPrefix('UNKNOWN PKWS2'), 'UNKNOWN PKWS2');
    assert.equal(helper.stripKnownSupplierPrefix('PKWS2'), 'PKWS2');
});

test('lookup input is deterministic and does not fuzzy-match', () => {
    assert.deepEqual(helper.lookupInput({partNo: 'MISUMI PKWS2', name: ' Toggle  Latch ', supplier: 'misumi'}), {
        partCode: 'PKWS2',
        partName: 'TOGGLE LATCH',
        supplier: 'MISUMI',
        supplierPartNo: '',
    });
});

test('purchase prices retain satang and PKWS2 quantity two displays 154.70', () => {
    const start = assembly.indexOf('function fmtPurchaseMoney');
    const end = assembly.indexOf('function purchaseInputValue', start);
    assert.ok(start >= 0 && end > start);
    const context = vm.createContext({Intl, currentLang: 'th'});
    vm.runInContext(`${assembly.slice(start, end)}\nthis.format=fmtPurchaseMoney;`, context);
    assert.equal(context.format(77.35), '77.35');
    assert.equal(context.format(77.35 * 2), '154.70');
    assert.match(assembly, /total:purchasePrice\*qty/);
    assert.match(assembly, /r\.type==='purchase'\?fmtPurchaseMoney\(r\.total\):fmt\(r\.total\)/);
});

test('Multi-Assembly enforces price-source precedence and explicit re-enable after manual clear', () => {
    assert.match(assembly, /\['manual','misumi_wos','misumi_web'\]\.includes\(String\(row\.priceSource\|\|''\)\)/);
    assert.match(assembly, /partLibraryAutoFillDisabled===true/);
    assert.match(assembly, /next\.partLibraryAutoFillDisabled=true/);
    assert.match(assembly, /data-part-library-enable/);
    assert.match(assembly, /function enablePartLibraryForRow/);
    assert.match(assembly, /result\.status==='ambiguous'\|\|result\.matches\.length>1/);
});

test('Part Library integration snapshots the exact price history and supports saved images', () => {
    assert.match(assembly, /partLibraryPriceHistoryId/);
    assert.match(assembly, /partLibrarySnapshot:snapshot/);
    assert.match(assembly, /partLibraryPriceChange=\{previousPrice,newPrice:price/);
    assert.match(assembly, /api\.getPart\(partId\)/);
    assert.match(assembly, /api\.getImage\(\{partId,imageId:image\.imageId,thumbnail:false\}\)/);
    assert.match(assembly, /<script src="\/vendor\/cnc-part-library\.js"><\/script>/);
});

test('an exact PKWS2 match auto-fills 77.35 without overriding higher-priority sources', () => {
    const apply = loadApplyPartLibraryResult();
    const exact = {status: 'matched', matchType: 'part_code', matches: [{partId: 'part-1', partCode: 'PKWS2', partName: 'PKWS2', supplier: 'MISUMI', supplierPartNo: 'PKWS2', priceSatang: 7735, currency: 'THB', version: 4, latestPriceHistoryId: 'price-4'}]};
    const filled = apply({id: 'row-1', type: 'purchase', partNo: 'MISUMI PKWS2', qty: 2, purchasePrice: 0, priceSource: ''}, exact);
    assert.equal(filled.changed, true);
    assert.equal(filled.row.purchasePrice, 77.35);
    assert.equal(filled.row.total, 154.7);
    assert.equal(filled.row.priceSource, 'part_library');
    assert.equal(filled.row.partLibrarySnapshot.priceSatang, 7735);
    assert.equal(filled.row.partLibraryPriceHistoryId, 'price-4');

    for (const source of ['manual', 'misumi_wos', 'misumi_web']) {
        const row = {id: source, type: 'purchase', qty: 2, purchasePrice: 88, priceSource: source};
        const kept = apply(row, exact);
        assert.equal(kept.changed, false);
        assert.equal(kept.row.purchasePrice, 88);
        assert.equal(kept.row.priceSource, source);
    }
});

test('ambiguous exact matches never choose a price and a changed library price keeps an audit notification', () => {
    const apply = loadApplyPartLibraryResult();
    const ambiguous = apply({id: 'row-a', type: 'purchase', qty: 1, purchasePrice: 0, priceSource: ''}, {status: 'ambiguous', matches: [{partId: '1'}, {partId: '2'}]});
    assert.equal(ambiguous.row.purchasePrice, 0);
    assert.equal(ambiguous.row.partLibraryMatchStatus, 'ambiguous');

    const updated = apply({id: 'row-u', type: 'purchase', qty: 1, purchasePrice: 77.35, priceSource: 'part_library', partLibraryId: 'part-1', partLibraryVersion: '3', partLibraryPriceHistoryId: 'price-3'}, {status: 'matched', matchType: 'part_code', matches: [{partId: 'part-1', partCode: 'PKWS2', priceSatang: 8000, version: '4', latestPriceHistoryId: 'price-4'}]});
    assert.equal(updated.row.purchasePrice, 80);
    assert.equal(updated.row.partLibraryPriceChange.previousPrice, 77.35);
    assert.equal(updated.row.partLibraryPriceChange.newPrice, 80);
    assert.equal(updated.row.partLibraryPriceChange.previousVersion, '3');
    assert.equal(updated.row.partLibraryPriceChange.newVersion, '4');
});

test('Multi-Assembly rejects non-THB library prices defensively', () => {
    const apply = loadApplyPartLibraryResult();
    const usd = {status: 'matched', matchType: 'part_code', matches: [{partId: 'usd-1', partCode: 'USD-1', priceSatang: 5000, currency: 'USD'}]};
    const empty = apply({id: 'row-usd', type: 'purchase', qty: 2, purchasePrice: 0, priceSource: ''}, usd);
    assert.equal(empty.changed, true);
    assert.equal(empty.row.purchasePrice, 0);
    assert.equal(empty.row.partLibraryMatchStatus, 'currency_mismatch');

    const previouslyFilled = apply({id: 'row-stale-usd', type: 'purchase', qty: 2, purchasePrice: 50, priceSource: 'part_library', partLibraryId: 'usd-1'}, usd);
    assert.equal(previouslyFilled.row.purchasePrice, 0);
    assert.equal(previouslyFilled.row.priceSource, '');
    assert.equal(previouslyFilled.row.partLibraryMatchStatus, 'currency_mismatch');
});

function loadManualSelection() {
    const context = vm.createContext({
        window: {CncPartLibrary: helper}, Date, Math, Number, String,
        calculate: row => ({...row, total: row.purchasePrice * row.qty}),
    });
    vm.runInContext(section('function isPartLibraryEligible(row={})', 'function partLibraryFingerprint') +
        section('function partLibraryPrice(match={})', 'async function refreshPartLibraryPrices') +
        section('function selectedLibraryPurchase(row,part)', 'async function openPartLibraryPicker') +
        '\nthis.select=selectedLibraryPurchase;this.eligible=isPartLibraryEligible;', context);
    return context;
}

test('manual library selection replaces a manual price, preserves STEP and quantity, and pins the selection', () => {
    const api=loadManualSelection();
    const original={id:'r',type:'purchase',qty:3,partNo:'STEP-A',stepProductId:'product-a',purchasePrice:90,priceSource:'manual',partLibraryAutoFillDisabled:true};
    const result=api.select(original,{partId:'p',partCode:'LIB-B',supplier:'Supplier B',priceSatang:7735,currency:'THB'});
    assert.equal(result.purchasePrice,77.35);
    assert.equal(Math.round(result.total*100),23205);
    assert.equal(result.qty,3);
    assert.equal(result.partNo,'STEP-A');
    assert.equal(result.stepProductId,'product-a');
    assert.equal(result.supplierPartNo,'LIB-B');
    assert.equal(result.partLibraryId,'p');
    assert.equal(result.partLibraryManuallySelected,true);
    assert.equal(api.eligible(result),false);
    assert.equal(original.purchasePrice,90);
});

test('manual library selection rejects archived, non-THB and missing prices without changing the row', () => {
    const api=loadManualSelection();
    const row={type:'purchase',qty:2,purchasePrice:45,priceSource:'manual'};
    for(const part of [{priceSatang:100,currency:'USD'},{priceSatang:100,archivedAt:'2026-09-05'},{priceSatang:0}]) {
        assert.throws(()=>api.select(row,part));
        assert.equal(row.purchasePrice,45);
    }
    assert.throws(()=>api.select({...row,type:'manufacture'},{priceSatang:100}));
});
