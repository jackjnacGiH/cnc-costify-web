'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const CncPricing = require('../vendor/cnc-pricing-engine.js');

test('shared machining estimate uses default x1 plus the approved five precision levels', () => {
    assert.deepEqual(Array.from(CncPricing.PRECISION_LEVELS), [1, 1.5, 2, 2.5, 3, 3.5]);
    assert.equal(CncPricing.normalizePrecisionLevel('not-a-level'), 1);
    assert.equal(CncPricing.calculateMachiningEstimate({removedVolumeMm3:100000,materialMultiplier:1,precision:1.5,cncMinimum:200}).baseCnc,200);
    assert.equal(CncPricing.calculateMachiningEstimate({removedVolumeMm3:200000,materialMultiplier:1,precision:2,cncMinimum:200}).baseCnc,400);
});

test('machining settings normalize new parameter settings without losing legacy direct-rate settings', () => {
    const fresh = CncPricing.normalizeMachiningSettings({});
    assert.equal(fresh.schemaVersion, 3);
    assert.equal(fresh.hourlyRate, 450);
    assert.equal(fresh.rateBasis, 'cutting_parameters');
    assert.equal(fresh.finishLevel, 'standard');
    assert.deepEqual(fresh.cuttingParameters, CncPricing.DEFAULT_CUTTING_PARAMETERS);

    const legacy = CncPricing.normalizeMachiningSettings({
        mode: 'hourly', rateMode: 'auto', defaultRoughRate: 64000,
        defaultFinishRate: 18000, finishPasses: 0.22,
        materialRates: {S45C: {rough: 61000, finish: 17000}}
    });
    assert.equal(legacy.rateBasis, 'legacy_rates');
    assert.equal(legacy.defaultRoughRate, 64000);
    assert.equal(legacy.defaultFinishRate, 18000);
    assert.equal(legacy.finishPasses, 0.22);
    assert.deepEqual(legacy.materialRates.S45C, {rough: 61000, finish: 17000});
    const legacyRates = CncPricing.resolveMachiningRates({
        ...legacy, materialMultiplier: 4.2,
        materialRoughRate: legacy.materialRates.S45C.rough,
        materialFinishRate: legacy.materialRates.S45C.finish
    });
    assert.equal(legacyRates.rateBasis, 'legacy_rates');
    assert.equal(legacyRates.roughRate, 61000);
    assert.equal(legacyRates.finishRate, 17000);

    const current = CncPricing.normalizeMachiningSettings({
        schemaVersion: 3, finishLevel: 'fine', cuttingParameters: {roughFeedMmPerMin: 3000}
    });
    assert.equal(current.rateBasis, 'cutting_parameters');
    assert.equal(current.finishLevel, 'fine');
    assert.equal(current.cuttingParameters.roughFeedMmPerMin, 3000);
    assert.equal(current.cuttingParameters.finishFeedMmPerMin, 1000);

    const migratedV578 = CncPricing.normalizeMachiningSettings({
        schemaVersion: 2,
        hourlyRate: 400,
        cuttingParameters: {roughEfficiency: 1 / 3, finishEfficiency: 1 / 3}
    });
    assert.equal(migratedV578.schemaVersion, 3);
    assert.equal(migratedV578.hourlyRate, 450);
    assert.equal(migratedV578.cuttingParameters.roughEfficiency, 0.75);
    assert.equal(migratedV578.cuttingParameters.finishEfficiency, 0.75);

    const customizedV579 = CncPricing.normalizeMachiningSettings({
        schemaVersion: 3,
        hourlyRate: 525,
        cuttingParameters: {roughEfficiency: 0.6, finishEfficiency: 0.55}
    });
    assert.equal(customizedV579.hourlyRate, 525);
    assert.equal(customizedV579.cuttingParameters.roughEfficiency, 0.6);
    assert.equal(customizedV579.cuttingParameters.finishEfficiency, 0.55);
});

test('parameter-derived rates reproduce reference defaults and expose dimensional audit values', () => {
    const result = CncPricing.deriveMachiningRates({
        cuttingParameters: CncPricing.DEFAULT_CUTTING_PARAMETERS,
        finishLevel: 'standard',
        materialMultiplier: CncPricing.AUTO_REFERENCE_MATERIAL_MULTIPLIER
    });
    assert.equal(result.nominalRoughRate, 112500);
    assert.equal(result.nominalFinishRate, 45000);
    assert.equal(result.roughRate, 112500);
    assert.equal(result.finishRate, 45000);
    assert.equal(result.roughWidthOfCutMm, 2);
    assert.equal(result.finishStepoverMm, 1);
    assert.equal(result.materialScale, 1);
});

test('450 THB/hour calibrated defaults stay close to legacy Removal prices on five real STEP parts', () => {
    const parts = [
        {stock: 95805.6, finished: 26726.404282978387, surface: 9725.291244128995},
        {stock: 300354.91199999995, finished: 141369.87233178597, surface: 28283.56},
        {stock: 115104, finished: 38432.683898812415, surface: 10743.37},
        {stock: 77415.1261697597, finished: 19729.83634583324, surface: 7847.9},
        {stock: 248941.80000000005, finished: 96423.48562681788, surface: 20728.68}
    ];
    const materialMultiplier = CncPricing.AUTO_REFERENCE_MATERIAL_MULTIPLIER;
    const rates = CncPricing.deriveMachiningRates({
        cuttingParameters: CncPricing.DEFAULT_CUTTING_PARAMETERS,
        finishLevel: 'standard',
        materialMultiplier
    });
    const deltas = parts.map(part => {
        const removedVolumeMm3 = part.stock - part.finished;
        const legacyPrice = removedVolumeMm3 * materialMultiplier / 1000;
        const hourly = CncPricing.calculateMachiningEstimate({
            mode: 'hourly',
            removedVolumeMm3,
            partSurfaceAreaMm2: part.surface,
            finishLevel: 'standard',
            materialMultiplier,
            precision: 1,
            cncMinimum: 0,
            hourlyRate: 450,
            roughRemovalRateMm3PerHour: rates.roughRate,
            finishAreaRateMm2PerHour: rates.finishRate
        });
        return Math.abs(hourly.rawCnc / legacyPrice - 1);
    });
    assert.ok(Math.max(...deltas) < 0.02);
    assert.ok(deltas.reduce((sum, value) => sum + value, 0) / deltas.length < 0.01);
});

test('Rough MRR and Finish area rate derive independently from their cutting parameters', () => {
    const cuttingParameters = {
        roughFeedMmPerMin: 1000,
        roughToolDiameterMm: 10,
        roughStepdownMm: 2,
        roughStepoverPct: 100,
        roughEfficiency: 0.75,
        finishFeedMmPerMin: 800,
        finishToolDiameterMm: 10,
        finishStepoverPct: 2.5,
        finishEfficiency: 0.75
    };
    const result = CncPricing.deriveMachiningRates({cuttingParameters, materialMultiplier: 4.2});
    assert.equal(result.roughRate, 900000);
    assert.equal(result.finishRate, 9000);

    const deeperRoughCut = CncPricing.deriveMachiningRates({
        cuttingParameters: {...cuttingParameters, roughStepdownMm: 4}, materialMultiplier: 4.2
    });
    assert.equal(deeperRoughCut.roughRate, 1800000);
    assert.equal(deeperRoughCut.finishRate, 9000, 'Finish area rate must not use Rough stepdown');
});

test('parameter-derived rates apply material difficulty inversely', () => {
    const reference = CncPricing.deriveMachiningRates({
        cuttingParameters: CncPricing.DEFAULT_CUTTING_PARAMETERS, finishLevel: 'standard', materialMultiplier: 4.2
    });
    const hard = CncPricing.deriveMachiningRates({
        cuttingParameters: CncPricing.DEFAULT_CUTTING_PARAMETERS, finishLevel: 'standard', materialMultiplier: 6
    });
    const easy = CncPricing.deriveMachiningRates({
        cuttingParameters: CncPricing.DEFAULT_CUTTING_PARAMETERS, finishLevel: 'standard', materialMultiplier: 3.7
    });
    assert.equal(hard.materialScale, 0.7);
    assert.equal(hard.roughRate, reference.roughRate * 0.7);
    assert.equal(hard.finishRate, reference.finishRate * 0.7);
    assert.ok(easy.roughRate > reference.roughRate);
    assert.ok(easy.finishRate > reference.finishRate);
});

test('parameter mode ignores hidden legacy material rates while retaining explicit row overrides', () => {
    const automatic = CncPricing.resolveMachiningRates({
        rateBasis: 'cutting_parameters',
        cuttingParameters: CncPricing.DEFAULT_CUTTING_PARAMETERS,
        finishLevel: 'standard', materialMultiplier: 4.2,
        materialRoughRate: 111, materialFinishRate: 222
    });
    assert.equal(automatic.roughRate, 112500);
    assert.equal(automatic.finishRate, 45000);
    assert.equal(automatic.roughSource, 'cutting_parameters');
    assert.equal(automatic.finishSource, 'cutting_parameters');

    const overridden = CncPricing.resolveMachiningRates({
        rateBasis: 'cutting_parameters',
        cuttingParameters: CncPricing.DEFAULT_CUTTING_PARAMETERS,
        finishLevel: 'standard', materialMultiplier: 4.2,
        rowRoughRate: 81000, rowFinishRate: 31000
    });
    assert.equal(overridden.roughRate, 81000);
    assert.equal(overridden.finishRate, 31000);
    assert.equal(overridden.roughSource, 'row');
    assert.equal(overridden.finishSource, 'row');
});

test('legacy machining rates keep material-group, exact-material, manual, and row precedence', () => {
    const easy = CncPricing.resolveMachiningRates({
        rateMode:'auto', materialMultiplier:3.7, defaultRoughRate:50000, defaultFinishRate:20000,
    });
    const hard = CncPricing.resolveMachiningRates({
        rateMode:'auto', materialMultiplier:5.2, defaultRoughRate:50000, defaultFinishRate:20000,
    });
    assert.ok(easy.roughRate > 50000);
    assert.ok(hard.roughRate < 50000);
    assert.equal(easy.rateBasis, 'legacy_rates');
    assert.equal(easy.roughSource, 'material_group');
    assert.equal(CncPricing.resolveMachiningRates({rateMode:'auto', materialMultiplier:5.2, materialRoughRate:70000}).roughRate, 70000);
    assert.equal(CncPricing.resolveMachiningRates({rateMode:'auto', materialMultiplier:5.2, materialRoughRate:70000, rowRoughRate:80000}).roughRate, 80000);
    assert.equal(CncPricing.resolveMachiningRates({rateMode:'manual', materialMultiplier:5.2, materialRoughRate:70000, defaultRoughRate:50000}).roughRate, 50000);
});

test('finish levels control both covered area and Finish stepover with exact STEP priority', () => {
    const standard = CncPricing.resolveFinishPlan({
        finishLevel: 'standard', partSurfaceAreaMm2: 12000, stockSurfaceAreaMm2: 20000,
        finishToolDiameterMm: 10
    });
    assert.equal(standard.surfaceAreaMm2, 12000);
    assert.equal(standard.surfaceAreaSource, 'step_part');
    assert.equal(standard.surfaceAreaEstimated, false);
    assert.equal(standard.finishAreaMm2, 1800);
    assert.equal(standard.finishStepoverPct, 10);
    assert.equal(standard.finishStepoverMm, 1);

    const lightFallback = CncPricing.resolveFinishPlan({
        finishLevel: 'light', stockSurfaceAreaMm2: 20000, finishToolDiameterMm: 10
    });
    assert.equal(lightFallback.finishAreaMm2, 2000);
    assert.equal(lightFallback.finishStepoverMm, 1.5);
    assert.equal(lightFallback.surfaceAreaSource, 'stock_estimate');
    assert.equal(lightFallback.surfaceAreaEstimated, true);

    const fine = CncPricing.resolveFinishPlan({
        finishLevel: 'fine', partSurfaceAreaMm2: 12000, finishToolDiameterMm: 10
    });
    assert.equal(fine.finishAreaMm2, 3000);
    assert.equal(fine.finishStepoverMm, 0.5);
    assert.equal(CncPricing.normalizeFinishLevel('unknown'), 'standard');
});

test('explicit Finish settings override the selected level preset', () => {
    const percentOverride = CncPricing.resolveFinishPlan({
        finishLevel: 'fine', finishAreaRatio: 0.4, finishStepoverPct: 20,
        finishToolDiameterMm: 10, surfaceAreaMm2: 10000
    });
    assert.equal(percentOverride.finishAreaMm2, 4000);
    assert.equal(percentOverride.finishStepoverMm, 2);
    assert.equal(percentOverride.finishStepoverSource, 'explicit_percent');

    const absoluteOverride = CncPricing.resolveFinishPlan({
        finishLevel: 'light', finishStepoverPct: 20, finishStepoverMm: 0.3,
        finishToolDiameterMm: 10
    });
    assert.equal(absoluteOverride.finishStepoverMm, 0.3);
    assert.equal(absoluteOverride.finishStepoverSource, 'explicit_mm');
});

test('invalid cutting parameters fail visibly instead of producing a misleading rate', () => {
    const defaults = CncPricing.DEFAULT_CUTTING_PARAMETERS;
    assert.throws(
        () => CncPricing.deriveMachiningRates({cuttingParameters: {...defaults, roughFeedMmPerMin: 0}}),
        /Rough feed/
    );
    assert.throws(
        () => CncPricing.deriveMachiningRates({cuttingParameters: {...defaults, roughStepoverPct: 101}}),
        /Rough stepover percent/
    );
    assert.throws(
        () => CncPricing.deriveMachiningRates({cuttingParameters: {...defaults, finishEfficiency: 1.01}}),
        /Finish efficiency/
    );
    assert.throws(
        () => CncPricing.resolveFinishPlan({finishAreaRatio: -0.1}),
        /Finish area ratio/
    );
});

test('hourly estimate separates elapsed time from precision-adjusted pricing hours', () => {
    const result=CncPricing.calculateMachiningEstimate({mode:'hourly',removedVolumeMm3:100000,roughRemovalRateMm3PerHour:50000,surfaceAreaMm2:20000,finishAreaRateMm2PerHour:10000,finishPasses:.5,extraMinutes:30,hourlyRate:500,precision:2});
    assert.equal(result.roughHours,2); assert.equal(result.finishHours,1);
    assert.equal(result.estimatedHours,3.5);
    assert.equal(result.pricingHours,7);
    assert.equal(result.rawCnc,3500);
    assert.equal(result.baseCnc,3500);
});

test('removal pricing keeps its legacy price while also estimating Rough and Finish time', () => {
    const result=CncPricing.calculateMachiningEstimate({mode:'removal',removedVolumeMm3:100000,materialMultiplier:4,roughRemovalRateMm3PerHour:50000,surfaceAreaMm2:20000,finishAreaRateMm2PerHour:10000,finishPasses:.5,extraMinutes:30,hourlyRate:500,precision:2,cncMinimum:200});
    assert.equal(result.rawCnc,800);
    assert.equal(result.baseCnc,800);
    assert.equal(result.roughHours,2);
    assert.equal(result.finishHours,1);
    assert.equal(result.estimatedHours,3.5);
    assert.equal(result.pricingHours,7);
});

test('Precision changes automatic price but never inflates the displayed elapsed time', () => {
    const base = {
        mode:'hourly', removedVolumeMm3:100000, roughRemovalRateMm3PerHour:50000,
        surfaceAreaMm2:20000, finishAreaRateMm2PerHour:10000, finishPasses:.5,
        extraMinutes:30, hourlyRate:500
    };
    const normal = CncPricing.calculateMachiningEstimate({...base, precision:1});
    const precise = CncPricing.calculateMachiningEstimate({...base, precision:3.5});
    assert.equal(normal.estimatedHours, 3.5);
    assert.equal(precise.estimatedHours, 3.5);
    assert.equal(precise.roughHours, normal.roughHours);
    assert.equal(precise.finishHours, normal.finishHours);
    assert.equal(precise.pricingHours, normal.pricingHours * 3.5);
    assert.equal(precise.rawCnc, normal.rawCnc * 3.5);
});

test('hourly estimate accepts explicit manual time without applying precision twice', () => {
    const result=CncPricing.calculateMachiningEstimate({
        mode:'hourly', removedVolumeMm3:999999, surfaceAreaMm2:999999,
        roughRemovalRateMm3PerHour:1, finishAreaRateMm2PerHour:1, finishPasses:2,
        manualHours:1.5, hourlyRate:500, precision:3.5, cncMinimum:200,
    });
    assert.equal(result.manualHoursUsed, true);
    assert.equal(result.estimatedHours, 1.5);
    assert.equal(result.pricingHours, 1.5);
    assert.equal(result.rawCnc, 750);
    assert.equal(result.baseCnc, 750);
});

test('exports the shared policy contract', () => {
    assert.equal(CncPricing.POLICY_VERSION, '2026-08-v2');
    assert.deepEqual(Array.from(CncPricing.FINISH_LEVELS), ['light', 'standard', 'fine']);
    assert.equal(typeof CncPricing.normalizeMachiningSettings, 'function');
    assert.equal(typeof CncPricing.resolveFinishPlan, 'function');
    assert.equal(typeof CncPricing.deriveMachiningRates, 'function');
    assert.equal(typeof CncPricing.resolveMachiningRates, 'function');
    assert.equal(typeof CncPricing.calculateMachiningEstimate, 'function');
    assert.equal(typeof CncPricing.validateQuantity, 'function');
    assert.equal(typeof CncPricing.roundUpToIncrement, 'function');
    assert.equal(typeof CncPricing.createPricingFingerprint, 'function');
    assert.equal(typeof CncPricing.createHighValueApproval, 'function');
    assert.equal(typeof CncPricing.isHighValueApprovalValid, 'function');
    assert.equal(CncPricing.roundUp10(100.00000000000001), 100);
    assert.equal(CncPricing.roundUp10(101), 110);
});

test('quantity validation accepts only finite positive safe integers', () => {
    assert.deepEqual(CncPricing.validateQuantity(6), {
        valid: true, value: 6, error: null, defaulted: false
    });
    assert.deepEqual(CncPricing.validateQuantity(' 12 '), {
        valid: true, value: 12, error: null, defaulted: false
    });
    assert.deepEqual(CncPricing.validateQuantity(undefined), {
        valid: true, value: 1, error: null, defaulted: true
    });
    assert.equal(CncPricing.validateQuantity('', { allowDefault: false }).error, 'QUANTITY_REQUIRED');
    assert.equal(CncPricing.validateQuantity(0).error, 'QUANTITY_NOT_POSITIVE');
    assert.equal(CncPricing.validateQuantity(-2).error, 'QUANTITY_NOT_POSITIVE');
    assert.equal(CncPricing.validateQuantity(1.5).error, 'QUANTITY_NOT_INTEGER');
    assert.equal(CncPricing.validateQuantity(Number.MAX_SAFE_INTEGER + 1).error, 'QUANTITY_NOT_INTEGER');
    assert.equal(CncPricing.validateQuantity(Infinity).error, 'QUANTITY_NOT_FINITE');
    assert.equal(CncPricing.validateQuantity('not-a-number').error, 'QUANTITY_NOT_FINITE');
    assert.equal(CncPricing.validateQuantity(true).error, 'QUANTITY_NOT_NUMERIC');
});

test('invalid quantity is visible in legacy-safe mode and rejected in strict mode', () => {
    const safe = CncPricing.calculateCncDiscount({
        baseCnc: 6000, qty: 2.5, highValueApproved: true
    });
    assert.equal(safe.qty, 1);
    assert.equal(safe.quantityInputValid, false);
    assert.equal(safe.quantityInputError, 'QUANTITY_NOT_INTEGER');
    assert.equal(safe.discountPercent, 0, 'invalid quantity must not unlock a discount tier');
    assert.equal(safe.highValueEligible, false, 'invalid quantity must also invalidate high-value approval');
    assert.equal(safe.netCnc, 6000);

    assert.throws(
        () => CncPricing.calculateCncDiscount({ baseCnc: 1000, qty: 2.5, strictQuantity: true }),
        /finite positive integer/
    );
    assert.throws(
        () => CncPricing.calculateQuote({ baseCnc: 1000, qty: 0, strictQuantity: true }),
        /finite positive integer/
    );
    const safeQuote = CncPricing.calculateQuote({ baseCnc: 1000, qty: 0 });
    assert.equal(safeQuote.quantityInputValid, false);
    assert.equal(safeQuote.quantityInputError, 'QUANTITY_NOT_POSITIVE');
    assert.equal(safeQuote.cncDiscount.quantityInputValid, false);
});

test('round-up is stable at floating boundaries and rejects unsafe inputs', () => {
    assert.equal(CncPricing.roundUp10(0), 0);
    assert.equal(CncPricing.roundUp10(1e-12), 10, 'any real positive THB amount must not round down to zero');
    assert.equal(CncPricing.roundUp10(99.99999999999999), 100);
    assert.equal(CncPricing.roundUp10(100.00000000000001), 100);
    assert.equal(CncPricing.roundUp10(100.000001), 110);
    assert.equal(CncPricing.roundUpToIncrement(0.1 + 0.2, 0.1), 0.3);
    assert.equal(CncPricing.roundUpToIncrement(1.001, 0.05), 1.05);
    assert.throws(() => CncPricing.roundUp10(-0.01), /finite non-negative/);
    assert.throws(() => CncPricing.roundUp10(Infinity), /finite non-negative/);
    assert.throws(() => CncPricing.roundUpToIncrement(100, 0), /finite positive/);
});

test('export confirmation leaves no-selection and invalid selections untouched', () => {
    const unselectedRows = [
        { id: 'hidden', selected: false, pricingValid: true, reviewStatus: 'review' }
    ];
    const noSelection = CncPricing.confirmRowsForExport(unselectedRows, {
        reviewedAt: '2026-08-29T01:02:03.000Z',
        reviewedBy: 'engineer'
    });

    assert.equal(noSelection.ok, false);
    assert.equal(noSelection.reason, 'NO_SELECTION');
    assert.equal(noSelection.selectedCount, 0);
    assert.equal(noSelection.invalidCount, 0);
    assert.equal(noSelection.reviewedCount, 0);
    assert.strictEqual(noSelection.nextRows, unselectedRows);
    assert.deepEqual(noSelection.exportRows, []);

    const invalidRows = [
        { id: 'valid', selected: true, pricingValid: true, reviewStatus: 'review' },
        { id: 'invalid', selected: true, pricingValid: false, reviewStatus: 'review' },
        { id: 'hidden', selected: false, pricingValid: true, reviewStatus: 'review' }
    ];
    const snapshot = JSON.stringify(invalidRows);
    const invalid = CncPricing.confirmRowsForExport(invalidRows, {
        reviewedAt: '2026-08-29T01:02:03.000Z',
        reviewedBy: 'engineer'
    });

    assert.equal(invalid.ok, false);
    assert.equal(invalid.reason, 'INVALID_ROWS');
    assert.equal(invalid.selectedCount, 2);
    assert.equal(invalid.invalidCount, 1);
    assert.equal(invalid.reviewedCount, 0);
    assert.strictEqual(invalid.nextRows, invalidRows);
    assert.deepEqual(invalid.exportRows, [], 'failed confirmation must never expose rows as export-ready');
    assert.equal(JSON.stringify(invalidRows), snapshot);
    assert.equal(invalidRows[0].reviewStatus, 'review', 'a valid row must not be partly confirmed when another selected row is invalid');
});

test('export confirmation verifies pending selected rows without mutating existing review evidence', () => {
    const pending = { id: 'pending', pricingValid: true, reviewStatus: 'review' };
    const verified = {
        id: 'verified', selected: true, pricingValid: true, reviewStatus: 'verified',
        reviewedAt: '2026-08-28T09:00:00.000Z', reviewedBy: 'senior-engineer'
    };
    const unselected = { id: 'hidden', selected: false, pricingValid: true, reviewStatus: 'review' };
    const rows = [pending, verified, unselected];
    const snapshot = JSON.stringify(rows);

    const confirmation = CncPricing.confirmRowsForExport(rows, {
        reviewedAt: '2026-08-29T01:02:03.000Z',
        reviewedBy: 'engineer'
    });

    assert.equal(confirmation.ok, true);
    assert.equal(confirmation.reason, null);
    assert.equal(confirmation.selectedCount, 2);
    assert.equal(confirmation.invalidCount, 0);
    assert.equal(confirmation.reviewedCount, 1);
    assert.equal(Object.isFrozen(confirmation), true);
    assert.notStrictEqual(confirmation.nextRows, rows);
    assert.notStrictEqual(confirmation.nextRows[0], pending);
    assert.deepEqual(confirmation.nextRows[0], {
        ...pending,
        reviewStatus: 'verified',
        reviewedAt: '2026-08-29T01:02:03.000Z',
        reviewedBy: 'engineer'
    });
    assert.strictEqual(confirmation.nextRows[1], verified, 'existing verification metadata must be preserved');
    assert.strictEqual(confirmation.nextRows[2], unselected, 'unselected rows must remain untouched');
    assert.deepEqual(confirmation.exportRows, confirmation.nextRows.slice(0, 2));
    assert.ok(confirmation.exportRows.every(row => row.reviewStatus === 'verified'));
    assert.equal(JSON.stringify(rows), snapshot, 'input rows must not be mutated');
});

test('quantity discount tiers are correct at every boundary', () => {
    const cases = [
        [1, 0], [2, 2], [4, 2], [5, 4], [9, 4],
        [10, 6], [24, 6], [25, 8], [49, 8], [50, 10], [500, 10]
    ];
    for (const [qty, expected] of cases) {
        assert.equal(CncPricing.getQuantityDiscountPercent(qty), expected, `qty=${qty}`);
    }
});

test('high-value discount is eligible at 5000 but requires explicit approval', () => {
    const below = CncPricing.calculateCncDiscount({ baseCnc: 4990, qty: 1, highValueApproved: true });
    assert.equal(below.highValueEligible, false);
    assert.equal(below.highValueApproved, false);
    assert.equal(below.discountPercent, 0);
    assert.equal(below.netCnc, 4990);

    const pending = CncPricing.calculateCncDiscount({ baseCnc: 5000, qty: 1 });
    assert.equal(pending.highValueEligible, true);
    assert.equal(pending.highValueApproved, false);
    assert.equal(pending.highValuePercentApplied, 0);
    assert.equal(pending.netCnc, 5000);

    const approved = CncPricing.calculateCncDiscount({ baseCnc: 5000, qty: 1, highValueApproved: true });
    assert.equal(approved.highValueApproved, true);
    assert.equal(approved.highValuePercentApplied, 10);
    assert.equal(approved.discountPercent, 10);
    assert.equal(approved.netCnc, 4500);
    assert.equal(approved.savings, 500);
});

test('PDF/JPG policy auto-applies formula discounts while manual CNC remains net', () => {
    const calculatePdfDiscount = ({ baseCnc, qty, hasManualCnc }) => CncPricing.calculateCncDiscount({
        baseCnc,
        qty,
        highValueApproved: !hasManualCnc,
        manualNet: hasManualCnc
    });

    const formula = calculatePdfDiscount({ baseCnc: 6000, qty: 5, hasManualCnc: false });
    assert.equal(formula.quantityPercent, 4);
    assert.equal(formula.highValuePercentApplied, 10);
    assert.equal(formula.discountPercent, 14);
    assert.equal(formula.netCnc, 5160);

    const manual = calculatePdfDiscount({ baseCnc: 6000, qty: 50, hasManualCnc: true });
    assert.equal(manual.quantityPercent, 0);
    assert.equal(manual.highValuePercentApplied, 0);
    assert.equal(manual.discountPercent, 0);
    assert.equal(manual.netCnc, 6000);
});

test('combined discount respects the configured cap and price floor', () => {
    const result = CncPricing.calculateCncDiscount({
        baseCnc: 10000,
        qty: 50,
        highValueApproved: true,
        highValuePercent: 40,
        maxPercent: 20
    });
    assert.equal(result.quantityPercent, 10);
    assert.equal(result.highValuePercentApplied, 40);
    assert.equal(result.discountPercent, 20);
    assert.equal(result.maxPercent, 20);
    assert.equal(result.priceFloor, 8000);
    assert.equal(result.netCnc, 8000);
    assert.equal(result.savings, 2000);
});

test('manual net price bypasses discounts and cannot be discounted twice', () => {
    const result = CncPricing.calculateCncDiscount({
        baseCnc: 4500,
        qty: 50,
        highValueApproved: true,
        manualNet: true
    });
    assert.equal(result.manualNet, true);
    assert.equal(result.quantityPercent, 0);
    assert.equal(result.highValuePercentApplied, 0);
    assert.equal(result.discountPercent, 0);
    assert.equal(result.netCnc, 4500);
    assert.equal(result.savings, 0);
    assert.equal(result.highValueEligible, false);
});

test('nominal discount reports the actual effective discount after THB rounding', () => {
    const roundedAway = CncPricing.calculateCncDiscount({ baseCnc: 200, qty: 4 });
    assert.equal(roundedAway.quantityPercent, 2);
    assert.equal(roundedAway.discountPercent, 2);
    assert.equal(roundedAway.netCnc, 200);
    assert.equal(roundedAway.savings, 0);
    assert.equal(roundedAway.effectiveDiscountPercent, 0);

    const realized = CncPricing.calculateCncDiscount({ baseCnc: 1000, qty: 4 });
    assert.equal(realized.netCnc, 980);
    assert.equal(realized.savings, 20);
    assert.equal(realized.effectiveDiscountPercent, 2);
});

test('zero price and disabled policy never create high-value eligibility', () => {
    assert.equal(CncPricing.calculateCncDiscount({
        baseCnc: 0, qty: 1, highValueThreshold: 0, highValueApproved: true
    }).highValueEligible, false);
    assert.equal(CncPricing.calculateCncDiscount({
        baseCnc: 6000, qty: 1, enabled: false, highValueApproved: true
    }).highValueEligible, false);
});

test('discount calculation is stable across repeated calls', () => {
    const input = { baseCnc: 1690, qty: 6, highValueApproved: false };
    const first = CncPricing.calculateCncDiscount(input);
    const second = CncPricing.calculateCncDiscount(input);
    assert.deepEqual(second, first);
    assert.equal(first.quantityPercent, 4);
    assert.equal(first.netCnc, 1630);
    assert.equal(first.savings, 60);
    assert.equal(Object.isFrozen(first), true);
});

test('quote composes CNC discount with per-piece costs and amortized setup', () => {
    const quote = CncPricing.calculateQuote({
        baseCnc: 1690,
        qty: 6,
        material: 500,
        setup: 360,
        coating: 100,
        surface: 20,
        wire: 30,
        inspection: 60
    });
    assert.equal(quote.cncDiscount.discountPercent, 4);
    assert.equal(quote.netCnc, 1630);
    assert.equal(quote.setupPerUnit, 60);
    assert.equal(quote.unitSubtotal, 2400);
    assert.equal(quote.unitPrice, 2400);
    assert.equal(quote.totalPrice, 14400);
    assert.equal(quote.savingsTotal, 360);
    assert.equal(quote.policyVersion, CncPricing.POLICY_VERSION);
});

test('quantity breaks use the shared calculator without mutating input', () => {
    const input = { baseCnc: 1000, material: 200, setup: 500 };
    const snapshot = JSON.stringify(input);
    const breaks = CncPricing.buildQuantityBreaks(input);
    assert.deepEqual(breaks.map(item => item.qty), [1, 5, 10, 25, 50]);
    assert.deepEqual(breaks.map(item => item.cncDiscount.discountPercent), [0, 4, 6, 8, 10]);
    assert.equal(breaks[0].setupPerUnit, 500);
    assert.equal(breaks[4].setupPerUnit, 10);
    assert.equal(JSON.stringify(input), snapshot);
});

test('quantity breaks skip invalid and duplicate requested quantities', () => {
    const breaks = CncPricing.buildQuantityBreaks(
        { baseCnc: 1000 },
        [1, '5', 5, 2.5, 0, Infinity, 10]
    );
    assert.deepEqual(breaks.map(item => item.qty), [1, 5, 10]);
});

test('material resolution supports conservative normalization and approved aliases', () => {
    const known = ['A6061', 'SUS304', 'S45C'];
    assert.equal(CncPricing.resolveMaterialName('s45c', known), 'S45C');
    assert.equal(CncPricing.resolveMaterialName('S-45 C', known), 'S45C');
    assert.equal(CncPricing.resolveMaterialName('AL6061', known), 'A6061');
    assert.equal(CncPricing.resolveMaterialName('SS304', known), 'SUS304');
    assert.equal(CncPricing.resolveMaterialName('AL7075', known), null);
});

test('material resolution refuses ambiguous normalized matches', () => {
    assert.equal(CncPricing.resolveMaterialName('A 6061', ['A6061', 'A-6061']), null);
    assert.equal(CncPricing.resolveMaterialName('AL6061', ['A6061', 'A-6061']), null);
});

test('stock parser handles explicit round, block, plate, and tube shapes', () => {
    const round = CncPricing.parseStock('Ø120 x 85 mm', 'round');
    assert.deepEqual(round, {
        valid: true,
        shape: 'round',
        dimensions: [120, 85],
        values: { diameter: 120, length: 85 },
        warning: null,
        error: null,
        message: null
    });

    const block = CncPricing.parseStock('20×50×100', 'block');
    assert.equal(block.valid, true);
    assert.deepEqual(block.values, { height: 20, width: 50, length: 100 });

    const plate = CncPricing.parseStock([12, 148, 230], 'plate');
    assert.equal(plate.shape, 'plate');
    assert.deepEqual(plate.values, { height: 12, width: 148, length: 230 });

    const tube = CncPricing.parseStock('OD 60 x ID 40 x L 200', 'tube');
    assert.equal(tube.valid, true);
    assert.deepEqual(tube.values, { outerDiameter: 60, innerDiameter: 40, length: 200 });
});

test('stock parser honors dimension labels regardless of order and common shape aliases', () => {
    const round = CncPricing.parseStock('L 85 x D 120', 'round stock');
    assert.equal(round.shape, 'round');
    assert.deepEqual(round.values, { diameter: 120, length: 85 });

    const block = CncPricing.parseStock('L100 W50 H20', 'rectangular bar');
    assert.equal(block.shape, 'block');
    assert.deepEqual(block.values, { height: 20, width: 50, length: 100 });

    const plate = CncPricing.parseStock('W148 x L230 x T12', 'flat bar');
    assert.equal(plate.shape, 'plate');
    assert.deepEqual(plate.values, { height: 12, width: 148, length: 230 });

    const tube = CncPricing.parseStock('L200 x ID40 x OD60', 'hollow bar');
    assert.equal(tube.shape, 'tube');
    assert.deepEqual(tube.values, { outerDiameter: 60, innerDiameter: 40, length: 200 });
});

test('tube stock supports OD, wall thickness, and length labels', () => {
    const tube = CncPricing.parseStock('OD60 x T10 x L200', 'tube');
    assert.equal(tube.valid, true);
    assert.deepEqual(tube.dimensions, [60, 40, 200]);
    assert.deepEqual(tube.values, { outerDiameter: 60, innerDiameter: 40, length: 200 });

    const invalidWall = CncPricing.parseStock('OD60 x T30 x L200', 'tube');
    assert.equal(invalidWall.valid, false);
    assert.equal(invalidWall.error, 'INVALID_DIMENSION');
});

test('unknown stock shape is inferred with a visible warning', () => {
    const round = CncPricing.parseStock('50x120');
    assert.equal(round.shape, 'round');
    assert.equal(round.warning, 'INFERRED_ROUND_FROM_2_DIMS');

    const block = CncPricing.parseStock('20x50x100', 'unknown');
    assert.equal(block.shape, 'block');
    assert.equal(block.warning, 'INFERRED_BLOCK_FROM_3_DIMS');

    const tube = CncPricing.parseStock('OD 60 ID 40 L 200', 'auto');
    assert.equal(tube.shape, 'tube');
    assert.equal(tube.warning, 'INFERRED_TUBE_FROM_OD_ID_LABELS');

    const compactTube = CncPricing.parseStock('OD60xT10xL200', 'auto');
    assert.equal(compactTube.shape, 'tube');
    assert.equal(compactTube.warning, 'INFERRED_TUBE_FROM_OD_THICKNESS_LABELS');
    assert.deepEqual(compactTube.values, { outerDiameter: 60, innerDiameter: 40, length: 200 });
});

test('stock parser rejects invalid counts, values, and tube geometry', () => {
    assert.equal(CncPricing.parseStock('', 'round').error, 'EMPTY_STOCK');
    assert.equal(CncPricing.parseStock('20x50x100', 'round').error, 'INVALID_DIMENSION_COUNT');
    assert.equal(CncPricing.parseStock('20x0x100', 'block').error, 'INVALID_DIMENSION');
    assert.equal(CncPricing.parseStock('OD40xID60xL200', 'tube').error, 'INVALID_TUBE_DIAMETERS');
    assert.equal(CncPricing.parseStock('1x2x3x4', 'unknown').error, 'CANNOT_INFER_SHAPE');
    assert.equal(CncPricing.parseStock('D120 x D125 x L80', 'round').error, 'CONFLICTING_DIMENSION_LABELS');
});

test('pricing fingerprint is deterministic, policy-scoped, and rejects unsafe values', () => {
    const first = CncPricing.createPricingFingerprint({
        material: 'SUS304', qty: 4, processes: { coating: 'none', wire: 'none' }
    });
    const reordered = CncPricing.createPricingFingerprint({
        processes: { wire: 'none', coating: 'none' }, qty: 4, material: 'SUS304'
    });
    const changed = CncPricing.createPricingFingerprint({
        material: 'SUS304', qty: 5, processes: { coating: 'none', wire: 'none' }
    });
    assert.equal(first, reordered);
    assert.notEqual(first, changed);
    assert.match(first, /^2026-08-v2:[0-9a-f]{16}$/);
    assert.throws(() => CncPricing.createPricingFingerprint({ price: Infinity }), /non-finite/);

    const circular = {};
    circular.self = circular;
    assert.throws(() => CncPricing.createPricingFingerprint(circular), /circular/);
});

test('high-value approval is explicit and invalidates on any pricing basis change', () => {
    const basis = {
        partNo: 'P-001', material: 'SUS304', quoteQty: 4,
        unitCncBeforeDiscount: 5000, highValueThreshold: 5000
    };
    const metadata = {
        approved: true,
        approvedBy: 'boss-jack',
        approvedAt: '2026-08-29T02:03:04.000Z'
    };
    const approval = CncPricing.createHighValueApproval(basis, metadata);

    assert.equal(approval.approved, true);
    assert.equal(approval.kind, 'CNC_HIGH_VALUE_DISCOUNT');
    assert.equal(Object.isFrozen(approval), true);
    assert.equal(CncPricing.isHighValueApprovalValid(approval, { ...basis }), true);
    assert.equal(CncPricing.isHighValueApprovalValid(approval, { ...basis, quoteQty: 5 }), false);
    assert.equal(CncPricing.isHighValueApprovalValid(approval, { ...basis, material: 'S45C' }), false);
    assert.equal(CncPricing.createHighValueApproval({ ...basis, unitCncBeforeDiscount: 4990 }, metadata), null);
    assert.equal(CncPricing.createHighValueApproval({ ...basis, quoteQty: 1.5 }, metadata), null);
    assert.equal(CncPricing.createHighValueApproval(basis, { ...metadata, approved: false }), null);
    assert.throws(
        () => CncPricing.createHighValueApproval(basis, { ...metadata, approvedBy: '' }),
        /approvedBy/
    );
    assert.throws(
        () => CncPricing.createHighValueApproval(basis, { ...metadata, approvedAt: 'not-a-date' }),
        /approvedAt/
    );
});
