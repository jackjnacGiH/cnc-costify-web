'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const pricing = require('../vendor/cnc-pricing-engine');
const source = fs.readFileSync(path.join(__dirname, '../CNC_Costify_AI_V6.html'), 'utf8');
const noop = () => {};

function section(start, end) {
    const from = source.indexOf(start);
    const to = source.indexOf(end, from);
    assert.ok(from >= 0 && to > from, `Source section exists: ${start}`);
    return source.slice(from, to);
}

function harness(extra = {}) {
    const elements = new Map();
    const events = new Map();
    const element = id => {
        if (!elements.has(id)) elements.set(id, {
            value: '', textContent: '', checked: false,
            classList: { add: noop, remove: noop, toggle: noop },
            setCustomValidity(message) { this.validationMessage = message; },
            addEventListener(name, handler) { events.set(`${id}:${name}`, handler); },
        });
        return elements.get(id);
    };
    const context = vm.createContext({
        console, document: { getElementById: element }, window: { CncPricing: pricing, CncQuoteSnapshot: require('../vendor/cnc-quote-snapshot') },
        currentLang: 'en', showMessageBox: noop, ...extra,
    });
    return { context, element, events };
}

function storage(initial = {}) {
    const values = new Map(Object.entries(initial));
    return {
        values,
        getItem: key => values.has(key) ? values.get(key) : null,
        setItem: (key, value) => values.set(key, String(value)),
        removeItem: key => values.delete(key),
    };
}

const group = id => ({ id, label: { th: id, en: id }, multiplier: 4.2, materials: [], processPrice: 0 });
const defaults = ['easy', 'medium', 'hard', 'veryHard', 'extremelyHard'].map(group);
function backup() {
    return {
        materialGroups: defaults.map(item => ({ ...item, materials: [] })),
        materialDensities: { A6061: 2.7 }, materialPrices: { A6061: { price: 100, unit: 'kg' } },
        coatingPrices: { Anodize: { price: 3.5, unit: 'sq.inch' } },
        startPrices: { material: 120, coating: 200, cnc: 300 },
    };
}

test('Main inline JavaScript remains syntactically valid', () => {
    for (const match of source.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)) {
        if (match[1].trim()) assert.doesNotThrow(() => new vm.Script(match[1]));
    }
});

test('previously deleted standard groups recover empty definitions without resurrecting removed materials', () => {
    const local = storage({ materialGroups: JSON.stringify([group('medium'), group('custom')]) });
    const { context } = harness({ localStorage: local, defaultMaterialGroups: defaults,
        defaultMaterialDensities: {}, defaultMaterialPrices: {} });
    vm.runInContext(section('function loadMasterData()', 'function loadCoatingPrices()'), context);
    context.loadMasterData();
    assert.doesNotThrow(() => context.loadSettings());
    assert.equal(context.materialGroups.length, 6);
    assert.deepEqual(Array.from(context.materialGroups.find(item => item.id === 'easy').materials), []);
});

test('standard group deletion and deleting a populated custom group leave stored data unchanged', () => {
    for (const selected of [group('easy'), { ...group('custom'), materials: ['PART MATERIAL'] }]) {
        const local = storage();
        let handler;
        const { context } = harness({ localStorage: local, materialGroups: [selected],
            selectedCuttingGroupId: selected.id, defaultMaterialGroups: defaults,
            deleteCuttingGroupBtn: { addEventListener: (_, callback) => { handler = callback; } } });
        vm.runInContext(section('if (deleteCuttingGroupBtn) {', 'function createSafeCncPricingFallback'), context);
        handler();
        assert.equal(context.materialGroups.length, 1);
        assert.equal(local.values.size, 0);
    }
});

test('Restore rejects malformed structures and unsafe numbers before any storage write', () => {
    const { context } = harness();
    vm.runInContext(section('function validateRestoredSettings(', 'function reloadRestoredSettings()'), context);
    const invalid = [
        { ...backup(), materialGroups: {} },
        { ...backup(), materialGroups: [{ ...group('easy'), materials: {} }] },
        { ...backup(), materialPrices: { A6061: { price: -10, unit: 'kg' } } },
        { ...backup(), materialDensities: { A6061: null } },
        { ...backup(), startPrices: { material: 120, coating: 200, cnc: Infinity } },
        { ...backup(), machiningSettings: { cuttingParameters: { roughEfficiency: 2 } } },
    ];
    const local = storage({ materialGroups: 'original' });
    for (const payload of invalid) {
        assert.throws(() => context.commitRestoredSettings(context.validateRestoredSettings(payload), local, noop));
        assert.equal(local.getItem('materialGroups'), 'original');
    }
});

test('Restore accepts current and older backups but never restores secrets or arbitrary keys', () => {
    const { context } = harness();
    vm.runInContext(section('function validateRestoredSettings(', 'function reloadRestoredSettings()'), context);
    const old = backup();
    assert.equal(Object.keys(context.validateRestoredSettings(old)).length, 5);
    const current = { ...old, machiningSettings: JSON.parse(JSON.stringify(pricing.DEFAULT_MACHINING_SETTINGS)),
        coatingList: [{ key: 'Anodize', value: 'Anodize' }], processPrices: { grinding: 1, sandblast: 0, wireCut: 2 },
        api_config: 'never-copy-this', excelFilePath: 'untrusted.xlsx' };
    const validated = context.validateRestoredSettings(current);
    assert.equal(Object.keys(validated).length, 8);
    assert.equal(validated.api_config, undefined);
    assert.equal(validated.excelFilePath, undefined);
});

test('the complete bundled factory settings remain restorable', () => {
    const factorySource = fs.readFileSync(path.join(__dirname, '../vendor/cnc-default-settings.js'), 'utf8');
    const encoded = factorySource.match(/const encoded = '([^']+)'/)[1];
    const factory = JSON.parse(Buffer.from(encoded, 'base64').toString('utf8'));
    const { context } = harness();
    vm.runInContext(section('function validateRestoredSettings(', 'function commitRestoredSettings('), context);
    assert.equal(Object.keys(context.validateRestoredSettings(factory)).length, 8);
});

test('Restore rolls back all settings after a partial write or UI reload failure', () => {
    const { context } = harness();
    vm.runInContext(section('function validateRestoredSettings(', 'function reloadRestoredSettings()'), context);
    const validated = context.validateRestoredSettings(backup());
    const local = storage({ materialGroups: 'original-groups', materialPrices: 'original-prices', apiKey: 'retained' });
    const originalSet = local.setItem;
    let writes = 0;
    local.setItem = (key, value) => { if (++writes === 2) throw new Error('Simulated quota'); originalSet(key, value); };
    assert.throws(() => context.commitRestoredSettings(validated, local, noop), /Simulated quota/);
    assert.equal(local.getItem('materialGroups'), 'original-groups');
    assert.equal(local.getItem('materialPrices'), 'original-prices');
    assert.equal(local.getItem('materialDensities'), null);
    assert.equal(local.getItem('apiKey'), 'retained');
    local.setItem = originalSet;
    let reloads = 0;
    assert.throws(() => context.commitRestoredSettings(validated, local, () => {
        if (++reloads === 1) { local.setItem('machiningSettings', 'new-normalized'); throw new Error('Reload failed'); }
    }), /Reload failed/);
    assert.equal(local.getItem('materialGroups'), 'original-groups');
    assert.equal(local.getItem('machiningSettings'), null);
    assert.equal(reloads, 2);
});

function quoteHarness() {
    const h = harness({ shapeCylinderRadio: { checked: false }, currentMainQuoteIdentity: null, currentMainQuoteTotals: null,
        currentMaterialCost: 100, currentMachiningPrice: 1000, currentCoatingCost: 0, currentCncSetupCost: 0,
        roundUpUnitPriceClickCount: 0, roundUpBtn: { disabled: false },
        calculateMainCncDiscount: (baseCnc, qty) => pricing.calculateCncDiscount({ baseCnc, qty }),
        renderCncDiscountAudit: noop, formatNumberWithCommas: n => n.toFixed(2),
        getSelectedOptionKey: id => h.element(id).value,
    });
    vm.runInContext(section('function readMainQuantity(', 'function clearAllFields()'), h.context);
    h.element('quantityInput').value = '1';
    h.element('workpieceName').value = 'PART-A';
    h.element('materialSelectName').value = 'A6061';
    h.element('materialCost').value = '100.00';
    h.element('coatingCost').value = '0';
    h.element('grindingCost').value = '0';
    h.element('wireCutCost').value = '0';
    h.element('coatingSelect').value = 'noOption';
    h.context.markMainQuoteCurrent();
    return h;
}

test('Main rejects fractional/blank quantities and accepts exponent notation as its actual integer value', () => {
    const { context, element } = quoteHarness();
    for (const invalid of ['2.5', '', '0', '-1', 'Infinity', '9007199254740992']) {
        element('quantityInput').value = invalid;
        assert.equal(context.readMainQuantity(), null);
        context.updateTotalPriceDisplay();
        assert.equal(context.currentMainQuoteTotals, null);
    }
    element('quantityInput').value = '1e3';
    assert.equal(context.readMainQuantity(), 1000);
    context.updateTotalPriceDisplay();
    assert.equal(context.currentMainQuoteTotals.quantity, 1000);
    assert.equal(context.currentMainQuoteTotals.totalPrice, 1000000);
});

test('Copy/Save readiness refuses a new coating label paired with the old calculated price', () => {
    const { context, element } = quoteHarness();
    assert.ok(context.getMainQuoteForOutput());
    element('coatingSelect').value = 'Hard Chrome';
    element('coatingCost').value = '68.20';
    assert.equal(context.getMainQuoteForOutput(), null);
    // A legitimate Material round-up must not bless an unrelated pending Coating edit.
    element('materialCost').value = '150.00';
    context.refreshMainQuoteInputFields('materialCost');
    assert.equal(context.getMainQuoteForOutput(), null);
});

test('canonical quote amounts are independent of localized result labels and cosmetic cost formatting', () => {
    const { context, element } = quoteHarness();
    element('materialCost').value = '100';
    element('displayMaterialCost').textContent = '1.234,56';
    element('workpiecePriceResult').textContent = '9.999,00';
    const quote = context.getMainQuoteForOutput();
    assert.ok(quote);
    assert.equal(quote.materialCost, 100);
    assert.equal(quote.unitPrice, 1100);
    assert.equal(quote.totalPrice, 1100);
});

test('canonical quote preserves excluded Material and applies quantity changes without requiring a new calculation', () => {
    const { context, element } = quoteHarness();
    element('excludeMat').checked = true;
    element('quantityInput').value = '3';
    const quote = context.getMainQuoteForOutput();
    assert.equal(quote.materialCost, 100);
    assert.equal(quote.includedMaterialCost, 0);
    assert.equal(quote.quantity, 3);
    assert.equal(quote.unitPrice, 980);
    assert.equal(quote.totalPrice, 2940);
});

test('Stock +1 reprices Material/Coating/Surface using the existing Calculate rounding policy', () => {
    const { context, element } = harness({ shapeCylinderRadio: { checked: false }, readMainQuantity: () => 1,
        parseStockDims: value => value.split('x').map(Number), readMainManualMachiningHours: () => undefined,
        computeRectangleVolume: (...dims) => dims.reduce((a, b) => a * b, 1),
        calculateAndSetMaterialCost: () => { element('materialCost').value = '101.23'; },
        calculateAndSetCoatingCost: () => { element('coatingCost').value = '51.23'; },
        calculateAndSetProcessCost: () => { element('grindingCost').value = '31.23'; },
        resolveMainMachiningSurfaceArea: () => ({ partSurfaceAreaMm2: 0, stockSurfaceAreaMm2: 1 }),
        calculateSharedMachiningPrice: () => ({ baseCnc: 1000 }), roundUp10: pricing.roundUp10,
        updateMaterialWeightDisplayFromVolume: noop, formatNumberWithCommas: n => n.toFixed(2),
        renderMachiningEstimateAudit: noop, getSelectedOptionKey: () => 'noOption', renderInteractiveStockMatSize: noop,
        updateTotalPriceDisplay: noop, updateResultNotes: noop, hideMessageBox: noop, markMainQuoteCurrent: noop,
        coatingPrices: {},
    });
    element('workpieceVolume').value = '100';
    element('materialSelectName').value = 'A6061';
    element('materialSelectMultiplier').value = '4.2';
    element('precisionBaseSelect').value = '1';
    vm.runInContext(section('function applyAdjustedStockDimensions(', 'function incrementStockDimension('), context);
    assert.equal(context.applyAdjustedStockDimensions([21, 30, 40]), true);
    assert.equal(context.currentMaterialCost, 110);
    assert.equal(context.currentCoatingCost, 60);
    assert.equal(element('grindingCost').value, '40.00');
});

test('Excel Save passes canonical quote numbers even when displayed amounts use comma decimals', async () => {
    let payload;
    const quote = { materialName: 'A6061', stockMatSize: '10 x 20 x 30', materialCost: 1234.56,
        unitPrice: 2345.67, includedMaterialCost: 1234.56, quantity: 3, totalPrice: 7037.01 };
    const h = harness({ mainExcelSheetSessionId: 'session', getMainQuoteForOutput: () => quote,
        resolveExcelFilePath: async () => 'memory-only.xlsx', captureStep3DExcelThumbnail: () => null,
        window: { api: { saveToExcel: async value => { payload = value; return { ok: true }; } } },
    });
    h.element('displayWorkpieceName').textContent = 'PART-A';
    h.element('displayMaterialCost').textContent = '1.234,56';
    h.element('workpiecePriceResult').textContent = '2.345,67';
    h.element('totalPriceResult').textContent = '7.037,01';
    vm.runInContext(section('function calculateMainExcelCncProcessPerPiece(', '// Open file button'), h.context);
    await h.events.get('saveResultsBtn:click')();
    assert.equal(payload.row[4], 1234.56);
    assert.equal(payload.row[5], 1111.11);
    assert.equal(payload.row[6], 3);
    assert.equal(payload.row[7], 7037.01);
});

test('Main text Copy prefers the native bridge and reports denied writes as errors, not success', async () => {
    for (const scenario of [
        { native: { ok: true }, legacy: false, success: true, fallback: 0 },
        { native: false, legacy: false, success: false, fallback: 1 },
        { native: { ok: false }, legacy: false, success: false, fallback: 1 },
        { native: { ok: false }, legacy: true, success: true, fallback: 1 },
        { throws: true, legacy: false, success: false, fallback: 1 },
    ]) {
        const messages = [];
        let nativeCalls = 0, fallbackCalls = 0, removed = 0;
        const h = harness({
            console: { warn: noop, error: noop }, navigator: {},
            window: { api: { copyToClipboard: async text => {
                nativeCalls++;
                assert.equal(text, 'Name: PART-A');
                if (scenario.throws) throw new Error('Clipboard permission denied');
                return scenario.native;
            } } },
            showMessageBox: key => messages.push(key),
            getMainQuoteForOutput: () => ({ quantity: 1 }),
            getSelectedResultFields: () => new Set(['workpiece']),
            formatNumberWithCommas: () => '0.00', getSelectedOptionKey: () => 'noOption',
            translations: { en: { noOption: 'None', resWorkpieceName: 'Name:' } },
            captureStep3DClipboardImage: async () => null,
        });
        h.element('displayWorkpieceName').textContent = 'PART-A';
        Object.assign(h.context.document, {
            createElement: () => ({ style: {}, focus: noop, select: noop, remove: () => removed++ }),
            body: { appendChild: noop },
            execCommand: () => { fallbackCalls++; return scenario.legacy; },
        });
        vm.runInContext(section('async function writeMainQuoteClipboard(', '// --- Save Results to Excel ---'), h.context);
        await h.events.get('copyResultsBtn:click')();
        assert.equal(nativeCalls, 1);
        assert.equal(fallbackCalls, scenario.fallback);
        assert.equal(removed, scenario.fallback);
        assert.deepEqual(messages, [scenario.success ? 'copySuccess' : 'error_copyFailed']);
    }
});
