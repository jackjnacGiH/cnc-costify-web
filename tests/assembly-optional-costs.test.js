const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const CncPricing = require('../vendor/cnc-pricing-engine.js');

const assembly = fs.readFileSync(
    path.join(__dirname, '..', 'Assembly_File.html'),
    'utf8',
);

function section(startMarker, endMarker) {
    const start = assembly.indexOf(startMarker);
    assert.notEqual(start, -1, `missing start marker: ${startMarker}`);
    const end = assembly.indexOf(endMarker, start + startMarker.length);
    assert.notEqual(end, -1, `missing end marker: ${endMarker}`);
    return assembly.slice(start, end);
}

function optionalCostWorkflow() {
    const calls = { calculate: 0, invalidate: 0, render: 0, save: 0, workflow: 0, statuses: [] };
    const context = vm.createContext({
        state: { busy: false, rows: [] },
        currentLang: 'th',
        calculate(row) { calls.calculate += 1; return { ...row, calculated: true }; },
        invalidateRow(row) { calls.invalidate += 1; return { ...row, invalidated: true }; },
        t(key) {
            return {
                materialMinimumActive: 'ใช้ขั้นต่ำแล้ว', useMaterialMinimum: 'ใช้ขั้นต่ำ Material',
                setupCostActive: 'รวม Setup แล้ว', addSetupCost: 'เพิ่ม Setup Cost',
                optionalCostNoSelection: 'กรุณาเช็กรายการผลิตก่อน',
            }[key] || key;
        },
        setWorkflowDone() { calls.workflow += 1; },
        saveDraft() { calls.save += 1; return true; },
        render() { calls.render += 1; },
        setStatus(message, progress) { calls.statuses.push({ message, progress }); },
    });
    vm.runInContext(`
        const OPTIONAL_COST_FLAGS=['useMaterialMinimum','includeSetupCost'];
        ${section('function optionalCostFlagLabel(flag,enabled)', 'function updateRow(id,field,value)')}
    `, context);
    return { context, calls };
}

test('actual material is rounded up to 10 and the configured minimum is opt-in', () => {
    const context = vm.createContext({
        round10(value) { return Math.ceil(Number(value) / 10) * 10; },
        Number,
    });
    vm.runInContext(section('function materialCostBreakdown(rawCost,materialStart,useMaterialMinimum=false)', 'function volume(d)'), context);

    assert.deepEqual(
        JSON.parse(JSON.stringify(context.materialCostBreakdown(121, 250, false))),
        { actual: 130, effective: 130 },
    );
    assert.deepEqual(
        JSON.parse(JSON.stringify(context.materialCostBreakdown(121, 250, true))),
        { actual: 130, effective: 250 },
    );
    assert.deepEqual(
        JSON.parse(JSON.stringify(context.materialCostBreakdown(321, 250, true))),
        { actual: 330, effective: 330 },
    );
    assert.equal(context.setupCostPerUnit(350, 2, false), 0);
    assert.equal(context.setupCostPerUnit(350, 2, true), 175);
});

test('pricing derives optional charges from flags instead of accumulating them', () => {
    const calculate = section('function calculate(row)', 'function parseStep(text)');

    assert.match(calculate, /const useMaterialMinimum=row\.useMaterialMinimum===true, includeSetupCost=row\.includeSetupCost===true;/);
    assert.match(calculate, /materialCostBreakdown\(rawMaterial,materialStart,useMaterialMinimum\)/);
    assert.match(calculate, /setupCostPerUnit\(setupTotal,qty,includeSetupCost\)/);
    assert.match(calculate, /const machiningEstimateOptions=\{[\s\S]*precision,cncMinimum:cncStart[\s\S]*calculateMachiningEstimate\?\.\(machiningEstimateOptions\)/, 'precision must be applied inside the shared core before the automatic CNC minimum');
    assert.match(calculate, /if\(useMaterialMinimum&&\(!Number\.isFinite\(materialStart\)\|\|materialStart<0\)\)/);
    assert.match(calculate, /if\(includeSetupCost&&\(!Number\.isFinite\(setupTotal\)\|\|setupTotal<0\)\)/);
    assert.doesNotMatch(calculate, /unitSetup\s*\+=|unitMaterial\s*\+=|setupTotal\/qty/);
    assert.match(calculate, /const removedVolume=hasExactStepGeometry\?\(exactStockContainsPart\?Math\.max\(0,vol-exactFinishedVolume\):0\):vol\*ratio/);
    assert.match(calculate, /removal:resolvedRemoval/);
});

test('STEP-only rows with blank material calculate and render while supplied multipliers remain strict', () => {
    const state = { assemblyOrderQty: 1, busy: false, rows: [] };
    const pd = {
        groups: [{ multiplier: 4.2, materials: ['A6061'] }],
        densities: { A6061: 2.7 },
        prices: { A6061: { price: 100, unit: 'kg' } },
        start: { material: 120, cnc: 300, cncSetup: 0 },
        coatingPrices: {},
        processPrices: { grinding: 0, sandblast: 0, wireCut: 0 },
        machining: CncPricing.normalizeMachiningSettings({}),
        coatingOptions: ['noOption'],
        names: ['A6061'],
    };
    const rateCalls = [];
    const elements = new Map();
    const element = id => {
        if (!elements.has(id)) {
            elements.set(id, {
                innerHTML: '', textContent: '', disabled: false,
                classList: { toggle() {} },
                querySelectorAll() { return []; },
                querySelector() { return null; },
                setAttribute() {},
            });
        }
        return elements.get(id);
    };
    const pricing = {
        ...CncPricing,
        resolveMachiningRates(options) {
            rateCalls.push({ ...options });
            return CncPricing.resolveMachiningRates(options);
        },
    };
    const context = vm.createContext({
        window: { CncPricing: pricing },
        state,
        normalizePurchaseMeta: row => row,
        normalizeWireProcess: value => value || 'noOption',
        quantityBasis: () => ({ qtyPerAssembly: 1, assemblyOrderQty: 1, quoteQty: 1, quantityValid: true, quantityError: '' }),
        pricingData: () => pd,
        stockMetrics: () => ({ valid: true, shape: 'block', dimensions: [10, 10, 10], volume: 1000, area: 600, thickness: 10, warning: '', error: '' }),
        materialCostBreakdown: raw => ({ actual: Number(raw) || 0, effective: Number(raw) || 0 }),
        setupCostPerUnit: () => 0,
        finalizeRowState: row => ({ ...row, matchStatus: row.stepPartNo ? 'step_only' : 'unmatched', pricingStatus: row.pricingValid === true ? 'ready' : 'invalid' }),
        hasManualCnc: row => row.manualCnc !== '' && row.manualCnc != null && Number.isFinite(Number(row.manualCnc)) && Number(row.manualCnc) > 0,
        calculateSharedCncDiscount: options => CncPricing.calculateCncDiscount(options),
        round10: value => CncPricing.roundUpToIncrement(value, 10),
        visibleRows: () => state.rows,
        $: element,
        esc: value => String(value ?? ''),
        statusBadge: row => `<span>${row.pricingStatus}</span>`,
        geometryBadge: () => '',
        matchBadge: () => '',
        misumiBadge: () => '',
        pricingErrors: () => '',
        stepMatchControl: () => '',
        purchaseMetaControl: () => '',
        pdfReferenceControl: () => '',
        selectOptions: () => '',
        quantityMeta: () => '',
        t: key => key,
        processCost: () => '',
        materialCostControl: () => '',
        cncCostControl: () => '',
        cncTimeControl: () => '',
        purchaseInputValue: value => value || '',
        purchasePriceSource: () => '',
        fmt: value => String(value ?? ''),
        fmtPurchaseMoney: value => String(value ?? ''),
        selectedPurchaseRows: () => [],
        updateSummary() {},
        updateReady() {},
        schedulePartLibraryMatch() {},
        syncStepThumbnails() {},
        currentLang: 'th',
    });
    vm.runInContext(`
        ${section('function systemMaterial(s=', 'function readJson(')}
        ${section('function materialMatchWarning(row={})', 'function markAiMaterialReview(')}
        ${section('function stockContainsStepEnvelope(row,candidate)', 'function normalizeSupplierPartNo')}
        ${section('function calculate(row)', 'function parseStep(text)')}
        ${section('function render()', 'function updateSummary()')}
        this.calculate = calculate;
        this.render = render;
    `, context);

    const blankMaterialRow = context.calculate({
        id: 'STEP-ONLY-1', type: 'manufacture', selected: true,
        partNo: 'STEP-ONLY-1', stepPartNo: 'STEP-ONLY-1', page: null,
        material: '', sizeMat: '10x10x10', stepStockSize:'10x10x10', geometrySource: 'step_exact',
        stockVolume: 1000, finishedVolume: 500, finishedSurfaceAreaMm2: 400,
        removal: 50, precision: 1, coating: 'noOption', surface: 'noOption', wireCut: 'noOption',
        qtyPerAssembly: 1, qty: 1, notes: '',
    });

    assert.equal(blankMaterialRow.material, '');
    assert.equal(blankMaterialRow.pricingValid, false);
    assert.ok(blankMaterialRow.pricingIssues.includes('material_rate_missing'));
    assert.ok(blankMaterialRow.pricingIssues.includes('cnc_group_missing'));
    assert.equal(rateCalls[0].materialMultiplier, undefined, 'a not-yet-selected material must omit the optional multiplier');

    state.rows = [blankMaterialRow];
    assert.doesNotThrow(() => context.render());
    assert.match(elements.get('rowsBody').innerHTML, /data-field="material"[^>]*value=""/);
    assert.match(elements.get('rowsBody').innerHTML, /<td class="num col-money">—<\/td><td class="num col-money">—<\/td>/, 'invalid pricing must stay blank until material is selected');

    const pricedRow = context.calculate({ ...blankMaterialRow, material: 'A6061' });
    assert.equal(rateCalls[1].materialMultiplier, 4.2, 'a configured positive multiplier must pass through unchanged');
    assert.equal(pricedRow.pricingValid, true);

    for (const invalidMultiplier of [0, -1, Number.NaN]) {
        assert.throws(
            () => CncPricing.resolveMachiningRates({
                rateBasis: 'cutting_parameters',
                cuttingParameters: CncPricing.DEFAULT_CUTTING_PARAMETERS,
                materialMultiplier: invalidMultiplier,
            }),
            /Material multiplier must be a finite positive number\./,
        );
    }
});

test('bulk toggles every checked manufacture row including filtered-out rows and skips other types', () => {
    const { context, calls } = optionalCostWorkflow();
    const visibleMake = { id: 'visible', partNo: 'A', type: 'manufacture', selected: true, useMaterialMinimum: false, includeSetupCost: false };
    const hiddenMake = { id: 'hidden-by-filter', partNo: 'B', type: 'manufacture', selected: true, useMaterialMinimum: true, includeSetupCost: false };
    const purchase = { id: 'purchase', partNo: 'C', type: 'purchase', selected: true, useMaterialMinimum: false, includeSetupCost: false };
    const unselected = { id: 'unselected', partNo: 'D', type: 'manufacture', selected: false, useMaterialMinimum: false, includeSetupCost: false };
    context.state.rows = [visibleMake, hiddenMake, purchase, unselected];

    context.toggleBulkCostFlag('useMaterialMinimum');
    assert.deepEqual(context.state.rows.map(row => row.useMaterialMinimum), [true, true, false, false]);
    assert.strictEqual(context.state.rows[2], purchase);
    assert.strictEqual(context.state.rows[3], unselected);

    context.toggleBulkCostFlag('useMaterialMinimum');
    assert.deepEqual(context.state.rows.map(row => row.useMaterialMinimum), [false, false, false, false]);
    assert.equal(calls.calculate, 4);
    assert.equal(calls.invalidate, 4);
    assert.equal(calls.save, 2);
    assert.equal(calls.render, 2);
    assert.equal(calls.workflow, 2);
});

test('row toggle is reversible and setup remains a separate derived flag', () => {
    const { context, calls } = optionalCostWorkflow();
    context.state.rows = [{ id: 'A', partNo: 'BASE', type: 'manufacture', selected: false, useMaterialMinimum: false, includeSetupCost: false }];

    context.toggleRowCostFlag('A', 'includeSetupCost');
    assert.equal(context.state.rows[0].includeSetupCost, true);
    assert.equal(context.state.rows[0].useMaterialMinimum, false);

    context.toggleRowCostFlag('A', 'includeSetupCost');
    assert.equal(context.state.rows[0].includeSetupCost, false);
    assert.equal(calls.calculate, 2);
    assert.equal(calls.save, 2);
    assert.equal(calls.render, 2);
});

test('bulk action with no checked manufacture rows reports the issue without mutating rows', () => {
    const { context, calls } = optionalCostWorkflow();
    const purchase = { id: 'P', type: 'purchase', selected: true, includeSetupCost: false };
    const make = { id: 'M', type: 'manufacture', selected: false, includeSetupCost: false };
    context.state.rows = [purchase, make];

    context.toggleBulkCostFlag('includeSetupCost');

    assert.strictEqual(context.state.rows[0], purchase);
    assert.strictEqual(context.state.rows[1], make);
    assert.equal(calls.calculate, 0);
    assert.equal(calls.invalidate, 0);
    assert.equal(calls.save, 0);
    assert.equal(calls.render, 0);
    assert.equal(calls.statuses.length, 1);
});

test('clickable row and header controls use the same persisted flags', () => {
    const render = section('function render()', 'function updateSummary()');
    const handlers = section("$('searchInput').addEventListener('input'", "window.addEventListener('storage'");

    assert.match(assembly, /id="bulkMaterialMinimumBtn"/);
    assert.match(assembly, /id="bulkSetupCostBtn"/);
    assert.match(assembly, /data-cost-toggle="useMaterialMinimum"/);
    assert.match(assembly, /data-cost-toggle="includeSetupCost"/);
    assert.match(render, /state\.rows\.filter\(row=>row\.selected&&row\.type==='manufacture'\)/);
    assert.match(handlers, /bulkMaterialMinimumBtn[\s\S]*?toggleBulkCostFlag\('useMaterialMinimum'\)/);
    assert.match(handlers, /bulkSetupCostBtn[\s\S]*?toggleBulkCostFlag\('includeSetupCost'\)/);
    assert.match(handlers, /closest\('\[data-cost-toggle\]'\)[\s\S]*?toggleRowCostFlag/);
});

test('legacy restored manufacture rows infer both old automatic charges while new rows default off', () => {
    const restore = section('function restore()', 'function clearProject()');

    assert.match(restore, /hasOwnProperty\.call\(r,'useMaterialMinimum'\)\?r\.useMaterialMinimum===true:restoredType==='manufacture'/);
    assert.match(restore, /hasOwnProperty\.call\(r,'includeSetupCost'\)\?r\.includeSetupCost===true:restoredType==='manufacture'/);
    assert.match(assembly, /const useMaterialMinimum=row\.useMaterialMinimum===true, includeSetupCost=row\.includeSetupCost===true;/);
});
