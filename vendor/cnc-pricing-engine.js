(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.CncPricing = factory();
    }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    // V2 keeps the discount tiers unchanged while hardening quantity validation,
    // realized-discount evidence, rounding, and approval invalidation semantics.
    var POLICY_VERSION = '2026-08-v2';
    var DEFAULT_BREAK_QUANTITIES = [1, 5, 10, 25, 50];
    var PRECISION_LEVELS = Object.freeze([1, 1.5, 2, 2.5, 3, 3.5]);
    var AUTO_REFERENCE_MATERIAL_MULTIPLIER = 4.2;
    var FINISH_LEVELS = Object.freeze(['light', 'standard', 'fine']);
    var FINISH_LEVEL_PRESETS = Object.freeze({
        light: Object.freeze({ level: 'light', areaRatio: 0.10, finishStepoverPct: 15 }),
        standard: Object.freeze({ level: 'standard', areaRatio: 0.15, finishStepoverPct: 10 }),
        fine: Object.freeze({ level: 'fine', areaRatio: 0.25, finishStepoverPct: 5 })
    });
    // Calibrated against five real STEP parts at 450 THB/hour. These familiar
    // shop-floor inputs keep Hourly pricing close to the legacy Removal price.
    var DEFAULT_CUTTING_PARAMETERS = Object.freeze({
        roughFeedMmPerMin: 2500,
        roughToolDiameterMm: 10,
        roughStepdownMm: 0.5,
        roughStepoverPct: 20,
        roughEfficiency: 0.75,
        finishFeedMmPerMin: 1000,
        finishToolDiameterMm: 10,
        finishEfficiency: 0.75
    });
    var DEFAULT_MACHINING_SETTINGS = Object.freeze({
        schemaVersion: 3,
        rateBasis: 'cutting_parameters',
        mode: 'removal',
        rateMode: 'auto',
        hourlyRate: 450,
        extraMinutes: 0,
        finishLevel: 'standard',
        cuttingParameters: DEFAULT_CUTTING_PARAMETERS,
        // Retained so settings saved by earlier releases remain readable.
        defaultRoughRate: 50000,
        defaultFinishRate: 20000,
        finishPasses: 0.15,
        materialRates: Object.freeze({})
    });

    function finiteNumber(value, fallback) {
        var numberValue = Number(value);
        return Number.isFinite(numberValue) ? numberValue : fallback;
    }

    function nonNegativeNumber(value, fallback) {
        return Math.max(0, finiteNumber(value, fallback === undefined ? 0 : fallback));
    }

    function normalizePrecisionLevel(value) {
        var requested = Number(value);
        return PRECISION_LEVELS.indexOf(requested) >= 0 ? requested : PRECISION_LEVELS[0];
    }

    function hasOwn(object, key) {
        return Object.prototype.hasOwnProperty.call(object || {}, key);
    }

    function positiveNumberOr(value, fallback) {
        var numberValue = Number(value);
        return Number.isFinite(numberValue) && numberValue > 0 ? numberValue : fallback;
    }

    function requirePositiveNumber(value, label) {
        var numberValue = Number(value);
        if (!Number.isFinite(numberValue) || numberValue <= 0) {
            throw new RangeError(label + ' must be a finite positive number.');
        }
        return numberValue;
    }

    function requirePercent(value, label) {
        var numberValue = requirePositiveNumber(value, label);
        if (numberValue > 100) throw new RangeError(label + ' must not exceed 100.');
        return numberValue;
    }

    function requireEfficiency(value, label) {
        var numberValue = requirePositiveNumber(value, label);
        if (numberValue > 1) throw new RangeError(label + ' must be between 0 and 1.');
        return numberValue;
    }

    function firstDefined(object, keys) {
        for (var index = 0; index < keys.length; index += 1) {
            if (hasOwn(object, keys[index]) && object[keys[index]] !== undefined && object[keys[index]] !== null) {
                return object[keys[index]];
            }
        }
        return undefined;
    }

    function normalizeFinishLevel(value) {
        var requested = String(value || '').trim().toLowerCase();
        return FINISH_LEVELS.indexOf(requested) >= 0 ? requested : 'standard';
    }

    function normalizedCuttingParameters(raw) {
        var source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
        var normalized = {
            roughFeedMmPerMin: positiveNumberOr(source.roughFeedMmPerMin, DEFAULT_CUTTING_PARAMETERS.roughFeedMmPerMin),
            roughToolDiameterMm: positiveNumberOr(
                firstDefined(source, ['roughToolDiameterMm', 'toolDiameterMm']),
                DEFAULT_CUTTING_PARAMETERS.roughToolDiameterMm
            ),
            roughStepdownMm: positiveNumberOr(
                firstDefined(source, ['roughStepdownMm', 'stepdownMm']),
                DEFAULT_CUTTING_PARAMETERS.roughStepdownMm
            ),
            roughStepoverPct: positiveNumberOr(source.roughStepoverPct, DEFAULT_CUTTING_PARAMETERS.roughStepoverPct),
            roughEfficiency: positiveNumberOr(
                firstDefined(source, ['roughEfficiency', 'efficiency']),
                DEFAULT_CUTTING_PARAMETERS.roughEfficiency
            ),
            finishFeedMmPerMin: positiveNumberOr(source.finishFeedMmPerMin, DEFAULT_CUTTING_PARAMETERS.finishFeedMmPerMin),
            finishToolDiameterMm: positiveNumberOr(
                firstDefined(source, ['finishToolDiameterMm', 'toolDiameterMm']),
                DEFAULT_CUTTING_PARAMETERS.finishToolDiameterMm
            ),
            finishEfficiency: positiveNumberOr(
                firstDefined(source, ['finishEfficiency', 'efficiency']),
                DEFAULT_CUTTING_PARAMETERS.finishEfficiency
            )
        };
        ['roughWidthOfCutMm', 'finishStepoverMm', 'finishStepoverPct'].forEach(function (key) {
            var value = Number(source[key]);
            if (Number.isFinite(value) && value > 0) normalized[key] = value;
        });
        return normalized;
    }

    function normalizeMachiningSettings(raw) {
        var source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
        var needsV579Calibration = Number(source.schemaVersion) < 3;
        var hasCuttingParameters = source.cuttingParameters
            && typeof source.cuttingParameters === 'object'
            && !Array.isArray(source.cuttingParameters);
        var hasLegacySettings = ['defaultRoughRate', 'defaultFinishRate', 'finishPasses', 'materialRates', 'rateMode']
            .some(function (key) { return hasOwn(source, key); });
        var rateBasis;
        if (source.rateBasis === 'cutting_parameters' || source.rateBasis === 'parameters') rateBasis = 'cutting_parameters';
        else if (source.rateBasis === 'legacy_rates') rateBasis = 'legacy_rates';
        else if (hasCuttingParameters || Number(source.schemaVersion) >= 2) rateBasis = 'cutting_parameters';
        else if (hasLegacySettings) rateBasis = 'legacy_rates';
        else rateBasis = DEFAULT_MACHINING_SETTINGS.rateBasis;

        var materialRates = {};
        if (source.materialRates && typeof source.materialRates === 'object' && !Array.isArray(source.materialRates)) {
            Object.keys(source.materialRates).forEach(function (name) {
                var saved = source.materialRates[name] || {};
                var rough = Number(saved.rough);
                var finish = Number(saved.finish);
                var normalized = {};
                if (Number.isFinite(rough) && rough > 0) normalized.rough = rough;
                if (Number.isFinite(finish) && finish > 0) normalized.finish = finish;
                if (Object.keys(normalized).length) materialRates[name] = normalized;
            });
        }

        var sourceParameters = hasCuttingParameters ? Object.assign({}, source.cuttingParameters) : {};
        if (needsV579Calibration) {
            sourceParameters.roughEfficiency = DEFAULT_CUTTING_PARAMETERS.roughEfficiency;
            sourceParameters.finishEfficiency = DEFAULT_CUTTING_PARAMETERS.finishEfficiency;
        }

        return {
            schemaVersion: 3,
            rateBasis: rateBasis,
            mode: source.mode === 'hourly' ? 'hourly' : 'removal',
            rateMode: source.rateMode === 'manual' ? 'manual' : 'auto',
            hourlyRate: needsV579Calibration
                ? DEFAULT_MACHINING_SETTINGS.hourlyRate
                : nonNegativeNumber(source.hourlyRate, DEFAULT_MACHINING_SETTINGS.hourlyRate),
            extraMinutes: nonNegativeNumber(source.extraMinutes, DEFAULT_MACHINING_SETTINGS.extraMinutes),
            finishLevel: normalizeFinishLevel(source.finishLevel),
            cuttingParameters: normalizedCuttingParameters(sourceParameters),
            defaultRoughRate: positiveNumberOr(source.defaultRoughRate, DEFAULT_MACHINING_SETTINGS.defaultRoughRate),
            defaultFinishRate: positiveNumberOr(source.defaultFinishRate, DEFAULT_MACHINING_SETTINGS.defaultFinishRate),
            finishPasses: Math.max(0, finiteNumber(source.finishPasses, DEFAULT_MACHINING_SETTINGS.finishPasses)),
            materialRates: materialRates
        };
    }

    function resolveFinishPlan(options) {
        var input = options || {};
        var parameters = input.cuttingParameters && typeof input.cuttingParameters === 'object'
            ? input.cuttingParameters : {};
        var level = normalizeFinishLevel(input.finishLevel);
        var preset = FINISH_LEVEL_PRESETS[level];
        var ratioValue = firstDefined(input, ['finishAreaRatio', 'finishPasses']);
        var areaRatio = ratioValue === undefined ? preset.areaRatio : Number(ratioValue);
        if (!Number.isFinite(areaRatio) || areaRatio < 0) {
            throw new RangeError('Finish area ratio must be a finite non-negative number.');
        }

        var explicitStepoverMm = firstDefined(input, ['finishStepoverMm']);
        if (explicitStepoverMm === undefined) explicitStepoverMm = firstDefined(parameters, ['finishStepoverMm']);
        var explicitStepoverPct = firstDefined(input, ['finishStepoverPct']);
        if (explicitStepoverPct === undefined) explicitStepoverPct = firstDefined(parameters, ['finishStepoverPct']);
        var stepoverPct = explicitStepoverPct === undefined
            ? preset.finishStepoverPct
            : requirePercent(explicitStepoverPct, 'Finish stepover percent');
        var finishToolDiameter = firstDefined(input, ['finishToolDiameterMm', 'toolDiameterMm']);
        if (finishToolDiameter === undefined) {
            finishToolDiameter = firstDefined(parameters, ['finishToolDiameterMm', 'toolDiameterMm']);
        }
        var finishStepoverMm = null;
        var stepoverSource = 'preset';
        if (explicitStepoverMm !== undefined) {
            finishStepoverMm = requirePositiveNumber(explicitStepoverMm, 'Finish stepover');
            stepoverSource = 'explicit_mm';
        } else if (finishToolDiameter !== undefined) {
            finishToolDiameter = requirePositiveNumber(finishToolDiameter, 'Finish tool diameter');
            finishStepoverMm = finishToolDiameter * stepoverPct / 100;
            stepoverSource = explicitStepoverPct === undefined ? 'preset' : 'explicit_percent';
        }

        var partSurfaceArea = positiveNumberOr(input.partSurfaceAreaMm2, 0);
        var stockSurfaceArea = positiveNumberOr(input.stockSurfaceAreaMm2, 0);
        var providedSurfaceArea = nonNegativeNumber(input.surfaceAreaMm2, 0);
        var surfaceArea = 0;
        var surfaceAreaSource = 'none';
        var surfaceAreaEstimated = false;
        if (partSurfaceArea > 0) {
            surfaceArea = partSurfaceArea;
            surfaceAreaSource = 'step_part';
        } else if (stockSurfaceArea > 0) {
            surfaceArea = stockSurfaceArea;
            surfaceAreaSource = 'stock_estimate';
            surfaceAreaEstimated = true;
        } else if (providedSurfaceArea > 0 || (hasOwn(input, 'surfaceAreaMm2')
            && input.surfaceAreaMm2 !== undefined && input.surfaceAreaMm2 !== null)) {
            surfaceArea = providedSurfaceArea;
            surfaceAreaSource = String(input.surfaceAreaSource || 'provided');
            surfaceAreaEstimated = input.surfaceAreaEstimated === true;
        }

        return Object.freeze({
            finishLevel: level,
            finishAreaRatio: areaRatio,
            finishPasses: areaRatio,
            finishStepoverPct: stepoverPct,
            finishStepoverMm: finishStepoverMm,
            finishStepoverSource: stepoverSource,
            surfaceAreaMm2: surfaceArea,
            surfaceAreaSource: surfaceAreaSource,
            surfaceAreaEstimated: surfaceAreaEstimated,
            finishAreaMm2: surfaceArea * areaRatio
        });
    }

    function deriveMachiningRates(options) {
        var input = options || {};
        var parameters = input.cuttingParameters && typeof input.cuttingParameters === 'object'
            ? input.cuttingParameters : input;
        var roughFeed = requirePositiveNumber(parameters.roughFeedMmPerMin, 'Rough feed');
        var roughToolDiameter = requirePositiveNumber(
            firstDefined(parameters, ['roughToolDiameterMm', 'toolDiameterMm']),
            'Rough tool diameter'
        );
        var roughStepdown = requirePositiveNumber(
            firstDefined(parameters, ['roughStepdownMm', 'stepdownMm']),
            'Rough stepdown'
        );
        var explicitRoughWidth = firstDefined(parameters, ['roughWidthOfCutMm']);
        var roughStepoverPct;
        var roughWidthOfCut;
        if (explicitRoughWidth !== undefined) {
            roughWidthOfCut = requirePositiveNumber(explicitRoughWidth, 'Rough width of cut');
            roughStepoverPct = roughWidthOfCut / roughToolDiameter * 100;
        } else {
            roughStepoverPct = requirePercent(parameters.roughStepoverPct, 'Rough stepover percent');
            roughWidthOfCut = roughToolDiameter * roughStepoverPct / 100;
        }
        var roughEfficiency = requireEfficiency(
            firstDefined(parameters, ['roughEfficiency', 'efficiency']),
            'Rough efficiency'
        );
        var finishFeed = requirePositiveNumber(parameters.finishFeedMmPerMin, 'Finish feed');
        var finishToolDiameter = requirePositiveNumber(
            firstDefined(parameters, ['finishToolDiameterMm', 'toolDiameterMm']),
            'Finish tool diameter'
        );
        var finishEfficiency = requireEfficiency(
            firstDefined(parameters, ['finishEfficiency', 'efficiency']),
            'Finish efficiency'
        );
        var finishPlan = resolveFinishPlan({
            finishLevel: input.finishLevel,
            cuttingParameters: parameters,
            finishToolDiameterMm: finishToolDiameter,
            finishStepoverPct: firstDefined(input, ['finishStepoverPct']),
            finishStepoverMm: firstDefined(input, ['finishStepoverMm'])
        });
        var finishStepover = requirePositiveNumber(finishPlan.finishStepoverMm, 'Finish stepover');
        var referenceMultiplier = input.referenceMaterialMultiplier === undefined
            ? AUTO_REFERENCE_MATERIAL_MULTIPLIER
            : requirePositiveNumber(input.referenceMaterialMultiplier, 'Reference material multiplier');
        var materialMultiplier = input.materialMultiplier === undefined
            ? referenceMultiplier
            : requirePositiveNumber(input.materialMultiplier, 'Material multiplier');
        var materialScale = Number((referenceMultiplier / materialMultiplier).toPrecision(15));
        var nominalRoughRate = Number((roughFeed * roughWidthOfCut * roughStepdown * roughEfficiency * 60).toPrecision(15));
        var nominalFinishRate = Number((finishFeed * finishStepover * finishEfficiency * 60).toPrecision(15));
        return Object.freeze({
            rateBasis: 'cutting_parameters',
            finishLevel: finishPlan.finishLevel,
            materialMultiplier: materialMultiplier,
            referenceMaterialMultiplier: referenceMultiplier,
            materialScale: materialScale,
            nominalRoughRate: nominalRoughRate,
            nominalFinishRate: nominalFinishRate,
            roughRate: nominalRoughRate * materialScale,
            finishRate: nominalFinishRate * materialScale,
            roughWidthOfCutMm: roughWidthOfCut,
            roughStepoverPct: roughStepoverPct,
            finishStepoverMm: finishStepover,
            finishStepoverPct: finishPlan.finishStepoverPct
        });
    }

    function resolveMachiningRates(options) {
        var input = options || {};
        var rateMode = input.rateMode === 'manual' ? 'manual' : 'auto';
        var hasParameterObject = input.cuttingParameters
            && typeof input.cuttingParameters === 'object'
            && !Array.isArray(input.cuttingParameters);
        var parameterBasis = input.rateBasis === 'cutting_parameters'
            || input.rateBasis === 'parameters'
            || ((input.rateBasis === undefined || input.rateBasis === null) && hasParameterObject);
        var rowRoughRate = positiveNumberOr(input.rowRoughRate, 0);
        var rowFinishRate = positiveNumberOr(input.rowFinishRate, 0);
        if (parameterBasis) {
            var derived = deriveMachiningRates({
                cuttingParameters: input.cuttingParameters || DEFAULT_CUTTING_PARAMETERS,
                finishLevel: input.finishLevel,
                finishStepoverPct: input.finishStepoverPct,
                finishStepoverMm: input.finishStepoverMm,
                materialMultiplier: input.materialMultiplier,
                referenceMaterialMultiplier: input.referenceMaterialMultiplier
            });
            return Object.freeze({
                rateMode: rateMode,
                rateBasis: 'cutting_parameters',
                roughRate: rowRoughRate || derived.roughRate,
                finishRate: rowFinishRate || derived.finishRate,
                roughSource: rowRoughRate ? 'row' : 'cutting_parameters',
                finishSource: rowFinishRate ? 'row' : 'cutting_parameters',
                materialScale: derived.materialScale,
                nominalRoughRate: derived.nominalRoughRate,
                nominalFinishRate: derived.nominalFinishRate,
                roughWidthOfCutMm: derived.roughWidthOfCutMm,
                finishStepoverMm: derived.finishStepoverMm,
                finishLevel: derived.finishLevel
            });
        }
        var defaultRoughRate = positiveNumberOr(input.defaultRoughRate, 50000);
        var defaultFinishRate = positiveNumberOr(input.defaultFinishRate, 20000);
        var multiplier = positiveNumberOr(input.materialMultiplier, AUTO_REFERENCE_MATERIAL_MULTIPLIER);
        var groupScale = rateMode === 'auto' ? AUTO_REFERENCE_MATERIAL_MULTIPLIER / multiplier : 1;
        var materialRoughRate = positiveNumberOr(input.materialRoughRate, 0);
        var materialFinishRate = positiveNumberOr(input.materialFinishRate, 0);
        var automaticRoughRate = materialRoughRate || defaultRoughRate * groupScale;
        var automaticFinishRate = materialFinishRate || defaultFinishRate * groupScale;
        return Object.freeze({
            rateMode: rateMode,
            rateBasis: 'legacy_rates',
            roughRate: rowRoughRate || (rateMode === 'auto' ? automaticRoughRate : defaultRoughRate),
            finishRate: rowFinishRate || (rateMode === 'auto' ? automaticFinishRate : defaultFinishRate),
            roughSource: rowRoughRate ? 'row' : rateMode === 'manual' ? 'manual_default' : materialRoughRate ? 'material' : 'material_group',
            finishSource: rowFinishRate ? 'row' : rateMode === 'manual' ? 'manual_default' : materialFinishRate ? 'material' : 'material_group',
            materialScale: groupScale,
            nominalRoughRate: defaultRoughRate,
            nominalFinishRate: defaultFinishRate
        });
    }

    function calculateMachiningEstimate(options) {
        var input = options || {};
        var mode = input.mode === 'hourly' ? 'hourly' : 'removal';
        var removedVolume = nonNegativeNumber(input.removedVolumeMm3, 0);
        var precision = normalizePrecisionLevel(input.precision);
        var minimum = nonNegativeNumber(input.cncMinimum, 0);
        var roughRate = nonNegativeNumber(input.roughRemovalRateMm3PerHour, 0);
        var finishRate = nonNegativeNumber(input.finishAreaRateMm2PerHour, 0);
        var usesNewFinishPlan = hasOwn(input, 'finishLevel')
            || hasOwn(input, 'finishAreaRatio')
            || hasOwn(input, 'partSurfaceAreaMm2')
            || hasOwn(input, 'stockSurfaceAreaMm2');
        var finishPlanOptions = {
            finishLevel: input.finishLevel,
            partSurfaceAreaMm2: input.partSurfaceAreaMm2,
            stockSurfaceAreaMm2: input.stockSurfaceAreaMm2,
            surfaceAreaMm2: input.surfaceAreaMm2,
            surfaceAreaSource: input.surfaceAreaSource,
            surfaceAreaEstimated: input.surfaceAreaEstimated
        };
        if (hasOwn(input, 'finishAreaRatio')) finishPlanOptions.finishAreaRatio = input.finishAreaRatio;
        else if (hasOwn(input, 'finishPasses')) finishPlanOptions.finishPasses = input.finishPasses;
        else if (!usesNewFinishPlan) finishPlanOptions.finishAreaRatio = 0;
        var finishPlan = resolveFinishPlan(finishPlanOptions);
        var surfaceArea = finishPlan.surfaceAreaMm2;
        var finishArea = finishPlan.finishAreaMm2;
        var hourlyRate = nonNegativeNumber(input.hourlyRate, 0);
        // Estimate elapsed machining time in both pricing modes.  Removal mode
        // keeps its legacy price formula, but the operator can still compare it
        // with a Rough + Finish time estimate on screen.
        var roughHours = roughRate > 0 ? removedVolume / roughRate : 0;
        var finishHours = finishRate > 0 ? finishArea / finishRate : 0;
        var extraHours = nonNegativeNumber(input.extraMinutes, 0) / 60;
        var manualHours = Number(input.manualHours);
        var manualHoursUsed = mode === 'hourly' && Number.isFinite(manualHours) && manualHours >= 0;
        var rawCnc = 0;
        if (mode === 'hourly') {
            if (removedVolume > 0 && roughRate <= 0) throw new RangeError('Rough removal rate must be positive.');
            if (finishArea > 0 && finishRate <= 0) throw new RangeError('Finish area rate must be positive.');
            if (manualHoursUsed) {
                roughHours = 0;
                finishHours = 0;
                extraHours = 0;
            }
        }
        // Precision is a pricing factor, not elapsed clock time. Keep both values
        // so UI and exports can show a realistic estimate without changing price.
        var estimatedHours = manualHoursUsed ? manualHours : roughHours + finishHours + extraHours;
        var pricingHours = manualHoursUsed ? manualHours : estimatedHours * precision;
        if (mode === 'hourly') rawCnc = pricingHours * hourlyRate;
        else rawCnc = removedVolume * nonNegativeNumber(input.materialMultiplier, 0) * precision / 1000;
        return Object.freeze({
            mode: mode,
            precision: precision,
            removedVolumeMm3: removedVolume,
            surfaceAreaMm2: surfaceArea,
            surfaceAreaSource: finishPlan.surfaceAreaSource,
            surfaceAreaEstimated: finishPlan.surfaceAreaEstimated,
            finishLevel: finishPlan.finishLevel,
            finishAreaRatio: finishPlan.finishAreaRatio,
            finishAreaMm2: finishArea,
            roughHours: roughHours,
            finishHours: finishHours,
            extraHours: extraHours,
            manualHoursUsed: manualHoursUsed,
            estimatedHours: estimatedHours,
            pricingHours: pricingHours,
            rawCnc: rawCnc,
            baseCnc: roundUp10(Math.max(rawCnc, minimum))
        });
    }

    /**
     * Validate a quantity without silently truncating decimals or accepting values
     * such as Infinity. Numeric strings are accepted because the desktop pages read
     * quantities from HTML inputs. A missing value may default to one for backwards
     * compatibility; callers that validate user input can set allowDefault=false.
     */
    function validateQuantity(value, options) {
        var settings = options || {};
        var allowDefault = settings.allowDefault !== false;
        var missing = value === undefined || value === null
            || (typeof value === 'string' && value.trim() === '');

        if (missing && allowDefault) {
            var defaultValue = settings.defaultValue === undefined ? 1 : Number(settings.defaultValue);
            if (Number.isSafeInteger(defaultValue) && defaultValue > 0) {
                return Object.freeze({ valid: true, value: defaultValue, error: null, defaulted: true });
            }
            return Object.freeze({ valid: false, value: null, error: 'INVALID_DEFAULT_QUANTITY', defaulted: false });
        }
        if (missing) {
            return Object.freeze({ valid: false, value: null, error: 'QUANTITY_REQUIRED', defaulted: false });
        }
        if (typeof value === 'boolean' || (typeof value !== 'number' && typeof value !== 'string')) {
            return Object.freeze({ valid: false, value: null, error: 'QUANTITY_NOT_NUMERIC', defaulted: false });
        }

        var parsed = Number(value);
        if (!Number.isFinite(parsed)) {
            return Object.freeze({ valid: false, value: null, error: 'QUANTITY_NOT_FINITE', defaulted: false });
        }
        if (!Number.isSafeInteger(parsed)) {
            return Object.freeze({ valid: false, value: null, error: 'QUANTITY_NOT_INTEGER', defaulted: false });
        }
        if (parsed <= 0) {
            return Object.freeze({ valid: false, value: null, error: 'QUANTITY_NOT_POSITIVE', defaulted: false });
        }
        return Object.freeze({ valid: true, value: parsed, error: null, defaulted: false });
    }

    function normalizeQuantity(qty) {
        var validation = validateQuantity(qty, { allowDefault: true, defaultValue: 1 });
        // Legacy callers expect a number. Invalid input fails safe to a one-piece
        // price instead of being truncated; validateQuantity exposes the reason.
        return validation.valid ? validation.value : 1;
    }

    function decimalPlaces(value) {
        var parts = String(value).toLowerCase().split('e');
        var fractionLength = (parts[0].split('.')[1] || '').length;
        var exponent = parts.length > 1 ? Number(parts[1]) : 0;
        return Math.max(0, fractionLength - exponent);
    }

    /**
     * Round a non-negative value upward to an explicit increment. The nearest
     * integer quotient is used only within a tightly capped floating-point
     * tolerance, so exact boundaries stay exact without swallowing real fractions
     * at very large values.
     */
    function roundUpToIncrement(value, increment) {
        var amount = Number(value);
        var step = Number(increment);
        if (!Number.isFinite(amount) || amount < 0) {
            throw new RangeError('Price must be a finite non-negative number.');
        }
        if (!Number.isFinite(step) || step <= 0) {
            throw new RangeError('Rounding increment must be a finite positive number.');
        }

        var quotient = amount / step;
        if (!Number.isFinite(quotient)) {
            throw new RangeError('Rounded price exceeds the supported numeric range.');
        }
        var nearestInteger = Math.round(quotient);
        var tolerance = Math.min(
            1e-9,
            Math.max(1e-12, Number.EPSILON * Math.max(1, Math.abs(quotient)) * 4)
        );
        var atBoundary = amount === 0
            || (nearestInteger !== 0 && Math.abs(quotient - nearestInteger) <= tolerance);
        var steps = atBoundary
            ? nearestInteger
            : Math.ceil(quotient);
        var rounded = steps * step;
        if (!Number.isFinite(rounded)) {
            throw new RangeError('Rounded price exceeds the supported numeric range.');
        }

        // Remove ordinary decimal multiplication noise (for example 0.1 * 3)
        // without reducing the significant digits of large integer THB prices.
        var precision = Math.min(12, decimalPlaces(step));
        var normalized = precision > 0 ? Number(rounded.toFixed(precision)) : rounded;
        return Object.is(normalized, -0) ? 0 : normalized;
    }

    /** Round a non-negative price upward to the next 10 THB boundary. */
    function roundUp10(value) {
        return roundUpToIncrement(value, 10);
    }

    function getQuantityDiscountPercent(qty) {
        var quantity = normalizeQuantity(qty);
        if (quantity >= 50) return 10;
        if (quantity >= 25) return 8;
        if (quantity >= 10) return 6;
        if (quantity >= 5) return 4;
        if (quantity >= 2) return 2;
        return 0;
    }

    /**
     * Calculate the discount applied only to the CNC component.
     *
     * Manual net prices and disabled policies are returned untouched. The high-value
     * discount is never automatic: eligibility and explicit approval are separate.
     */
    function calculateCncDiscount(options) {
        var input = options || {};
        var baseCnc = nonNegativeNumber(input.baseCnc, 0);
        var quantityValidation = validateQuantity(input.qty, { allowDefault: true, defaultValue: 1 });
        if (!quantityValidation.valid && input.strictQuantity === true) {
            throw new RangeError('Quantity must be a finite positive integer.');
        }
        var qty = quantityValidation.valid ? quantityValidation.value : 1;
        var manualNet = input.manualNet === true;
        var enabled = input.enabled !== false;
        var maxPercent = Math.min(100, nonNegativeNumber(input.maxPercent, 20));
        var highValueThreshold = nonNegativeNumber(input.highValueThreshold, 5000);
        var configuredHighValuePercent = Math.min(100, nonNegativeNumber(input.highValuePercent, 10));
        var highValueEligible = quantityValidation.valid && enabled && !manualNet
            && baseCnc > 0 && baseCnc >= highValueThreshold;
        var approved = input.highValueApproved === true && highValueEligible;
        var bypassed = manualNet || !enabled;
        var quantityPercent = bypassed ? 0 : getQuantityDiscountPercent(qty);
        var highValuePercentApplied = !bypassed && approved ? configuredHighValuePercent : 0;
        var discountPercent = bypassed
            ? 0
            : Math.min(maxPercent, quantityPercent + highValuePercentApplied);

        var exactFloor = baseCnc * (1 - maxPercent / 100);
        var priceFloor = Math.min(baseCnc, roundUp10(exactFloor));
        var netCnc;

        if (bypassed || discountPercent === 0) {
            netCnc = baseCnc;
        } else {
            var discounted = baseCnc * (1 - discountPercent / 100);
            netCnc = Math.min(baseCnc, roundUp10(Math.max(exactFloor, discounted)));
        }

        // Keep monetary subtraction stable for serialization and repeated rendering.
        var savings = Math.max(0, Number((baseCnc - netCnc).toFixed(10)));
        var effectiveDiscountPercent = baseCnc > 0
            ? Number((savings / baseCnc * 100).toFixed(6))
            : 0;

        return Object.freeze({
            baseCnc: baseCnc,
            qty: qty,
            quantityInputValid: quantityValidation.valid,
            quantityInputError: quantityValidation.error,
            quantityPercent: quantityPercent,
            highValueEligible: highValueEligible,
            highValueApproved: approved,
            highValuePercentApplied: highValuePercentApplied,
            discountPercent: discountPercent,
            maxPercent: maxPercent,
            priceFloor: priceFloor,
            netCnc: netCnc,
            savings: savings,
            effectiveDiscountPercent: effectiveDiscountPercent,
            manualNet: manualNet,
            policyVersion: POLICY_VERSION
        });
    }

    function firstDefined(object, keys, fallback) {
        for (var index = 0; index < keys.length; index += 1) {
            if (object[keys[index]] !== undefined) return object[keys[index]];
        }
        return fallback;
    }

    /**
     * Compose a complete quote. Material and process values are per-piece; setup is
     * the total setup charge for the order and is amortized across the quantity.
     */
    function calculateQuote(options) {
        var input = options || {};
        var quantityValidation = validateQuantity(input.qty, { allowDefault: true, defaultValue: 1 });
        if (!quantityValidation.valid && input.strictQuantity === true) {
            throw new RangeError('Quantity must be a finite positive integer.');
        }
        var qty = quantityValidation.valid ? quantityValidation.value : 1;
        var baseCnc = nonNegativeNumber(firstDefined(input, ['baseCnc', 'cnc', 'unitCnc'], 0), 0);
        var material = nonNegativeNumber(firstDefined(input, ['material', 'unitMaterial'], 0), 0);
        var setup = nonNegativeNumber(firstDefined(input, ['setup', 'setupTotal'], 0), 0);
        var coating = nonNegativeNumber(firstDefined(input, ['coating', 'unitCoating'], 0), 0);
        var surface = nonNegativeNumber(firstDefined(input, ['surface', 'unitSurface'], 0), 0);
        var wire = nonNegativeNumber(firstDefined(input, ['wire', 'wireCut', 'unitWireCut'], 0), 0);
        var inspection = nonNegativeNumber(firstDefined(input, ['inspection', 'unitInspection'], 0), 0);
        var setupPerUnit = setup / qty;

        var cncDiscount = calculateCncDiscount({
            baseCnc: baseCnc,
            qty: input.qty,
            highValueApproved: input.highValueApproved === true,
            manualNet: input.manualNet === true,
            enabled: input.enabled !== false,
            maxPercent: input.maxPercent,
            highValueThreshold: input.highValueThreshold,
            highValuePercent: input.highValuePercent
        });

        var unitSubtotal = cncDiscount.netCnc + material + setupPerUnit + coating + surface + wire + inspection;
        var roundUnit = input.roundUnit !== false;
        var unitPrice = roundUnit ? roundUp10(unitSubtotal) : unitSubtotal;
        var totalPrice = Number((unitPrice * qty).toFixed(10));
        var baseUnitSubtotal = baseCnc + material + setupPerUnit + coating + surface + wire + inspection;
        var baseUnitPrice = roundUnit ? roundUp10(baseUnitSubtotal) : baseUnitSubtotal;
        var baseTotalPrice = Number((baseUnitPrice * qty).toFixed(10));

        return Object.freeze({
            qty: qty,
            quantityInputValid: quantityValidation.valid,
            quantityInputError: quantityValidation.error,
            baseCnc: baseCnc,
            netCnc: cncDiscount.netCnc,
            material: material,
            setup: setup,
            setupPerUnit: setupPerUnit,
            coating: coating,
            surface: surface,
            wire: wire,
            inspection: inspection,
            unitSubtotal: unitSubtotal,
            unitPrice: unitPrice,
            priceEa: unitPrice,
            totalPrice: totalPrice,
            totalCost: totalPrice,
            baseUnitPrice: baseUnitPrice,
            baseTotalPrice: baseTotalPrice,
            savingsTotal: Number((cncDiscount.savings * qty).toFixed(10)),
            roundUnit: roundUnit,
            cncDiscount: cncDiscount,
            policyVersion: POLICY_VERSION
        });
    }

    /**
     * Build quote previews for common order quantities. The returned entries are
     * full calculateQuote results so the UI can show totals and discount evidence.
     */
    function buildQuantityBreaks(options, quantities) {
        var input = options || {};
        var requested = Array.isArray(quantities) && quantities.length
            ? quantities
            : DEFAULT_BREAK_QUANTITIES;
        var seen = Object.create(null);

        return requested.reduce(function (breaks, requestedQty) {
            var validation = validateQuantity(requestedQty, { allowDefault: false });
            if (!validation.valid) return breaks;
            var qty = validation.value;
            if (seen[qty]) return breaks;
            seen[qty] = true;
            var quoteInput = Object.assign({}, input, { qty: qty });
            breaks.push(calculateQuote(quoteInput));
            return breaks;
        }, []);
    }

    function uniqueStrings(values) {
        var seen = Object.create(null);
        return (Array.isArray(values) ? values : []).reduce(function (result, value) {
            if (typeof value !== 'string') return result;
            var trimmed = value.trim();
            if (!trimmed || seen[trimmed]) return result;
            seen[trimmed] = true;
            result.push(trimmed);
            return result;
        }, []);
    }

    function alphaNumeric(value) {
        return String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    }

    function onlyUniqueMatch(matches) {
        return matches.length === 1 ? matches[0] : null;
    }

    /**
     * Resolve only high-confidence material aliases. Ambiguous normalized matches
     * deliberately return null instead of guessing a price group.
     */
    function resolveMaterialName(value, knownNames) {
        if (typeof value !== 'string' || !value.trim()) return null;
        var input = value.trim();
        var known = uniqueStrings(knownNames);
        if (!known.length) return null;

        var exact = onlyUniqueMatch(known.filter(function (name) { return name === input; }));
        if (exact) return exact;

        var lowerInput = input.toLocaleLowerCase('en-US');
        var caseNormalized = onlyUniqueMatch(known.filter(function (name) {
            return name.toLocaleLowerCase('en-US') === lowerInput;
        }));
        if (caseNormalized) return caseNormalized;

        var normalizedInput = alphaNumeric(input);
        var normalized = onlyUniqueMatch(known.filter(function (name) {
            return alphaNumeric(name) === normalizedInput;
        }));
        if (normalized) return normalized;

        var aliases = {
            AL6061: 'A6061',
            SS304: 'SUS304'
        };
        var aliasTarget = aliases[normalizedInput];
        if (!aliasTarget) return null;

        return onlyUniqueMatch(known.filter(function (name) {
            return alphaNumeric(name) === aliasTarget;
        }));
    }

    function normalizeStockShape(shape) {
        var normalized = alphaNumeric(shape);
        if (!normalized || normalized === 'UNKNOWN' || normalized === 'AUTO') return 'unknown';
        if (['ROUND', 'ROUNDSTOCK', 'ROUNDBAR', 'CYLINDER', 'CYLINDRICAL', 'BAR', 'ROD'].indexOf(normalized) >= 0) return 'round';
        if (['BLOCK', 'BLOCKSTOCK', 'RECT', 'RECTANGLE', 'RECTANGULAR', 'RECTANGULARBAR'].indexOf(normalized) >= 0) return 'block';
        if (['PLATE', 'PLATESTOCK', 'FLAT', 'FLATBAR'].indexOf(normalized) >= 0) return 'plate';
        if (['TUBE', 'TUBESTOCK', 'PIPE', 'HOLLOWROUND', 'HOLLOWBAR'].indexOf(normalized) >= 0) return 'tube';
        return 'unknown';
    }

    var DIMENSION_NUMBER_PATTERN = '[-+]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[Ee][-+]?\\d+)?';

    function extractDimensions(input) {
        if (Array.isArray(input)) {
            return input.map(function (value) { return Number(value); });
        }
        if (typeof input !== 'string' && typeof input !== 'number') return [];
        var normalized = String(input)
            .replace(/,/g, '')
            .replace(/(?:millimet(?:er|re)s?|mm)/gi, ' ')
            .replace(/[×xX*]/g, 'x')
            .replace(/[Ø⌀Φ]/g, ' ');
        var matches = normalized.match(new RegExp(DIMENSION_NUMBER_PATTERN, 'g'));
        return matches ? matches.map(Number) : [];
    }

    /** Extract common CAD dimension labels so order such as L x OD x ID is safe. */
    function extractLabeledDimensions(input) {
        if (typeof input !== 'string') return Object.create(null);
        var text = input
            .replace(/O\.\s*D\./gi, 'OD')
            .replace(/I\.\s*D\./gi, 'ID')
            .replace(/[×xX*]/g, ' ');
        var values = Object.create(null);
        var labelPattern = '(OD|ID|DIAMETER|DIA|D|LENGTH|LEN|L|HEIGHT|H|WIDTH|W|THICKNESS|THK|THICK|T)';
        var matcher = new RegExp('(?:^|[^A-Z0-9])' + labelPattern + '\\s*[:=]?\\s*(' + DIMENSION_NUMBER_PATTERN + ')', 'gi');
        var match;
        while ((match = matcher.exec(text)) !== null) {
            var label = String(match[1]).toUpperCase();
            var value = Number(match[2]);
            if (label === 'DIAMETER' || label === 'DIA') label = 'D';
            else if (label === 'LENGTH' || label === 'LEN') label = 'L';
            else if (label === 'HEIGHT') label = 'H';
            else if (label === 'WIDTH') label = 'W';
            else if (label === 'THICKNESS' || label === 'THK' || label === 'THICK') label = 'T';
            if (values[label] === undefined) values[label] = value;
            else if (values[label] !== value) values._conflict = true;
        }
        var diameterSymbol = new RegExp('[Ø⌀Φ]\\s*(' + DIMENSION_NUMBER_PATTERN + ')', 'i').exec(input);
        if (diameterSymbol) {
            var diameter = Number(diameterSymbol[1]);
            if (values.D === undefined) values.D = diameter;
            else if (values.D !== diameter) values._conflict = true;
        }
        return values;
    }

    function canonicalStockDimensions(input, shape, dimensions) {
        var labels = extractLabeledDimensions(input);
        if (labels._conflict) return { dimensions: dimensions, conflict: true };

        if (shape === 'round' && labels.D !== undefined && labels.L !== undefined) {
            return { dimensions: [labels.D, labels.L], conflict: false };
        }
        if (shape === 'tube' && labels.OD !== undefined && labels.L !== undefined) {
            if (labels.ID !== undefined) {
                return { dimensions: [labels.OD, labels.ID, labels.L], conflict: false };
            }
            if (labels.T !== undefined) {
                return { dimensions: [labels.OD, labels.OD - (2 * labels.T), labels.L], conflict: false };
            }
        }
        if ((shape === 'block' || shape === 'plate') && labels.W !== undefined && labels.L !== undefined) {
            var height = labels.H !== undefined ? labels.H : labels.T;
            if (height !== undefined) return { dimensions: [height, labels.W, labels.L], conflict: false };
        }
        return { dimensions: dimensions, conflict: false };
    }

    function invalidStock(shape, dimensions, error, message) {
        return Object.freeze({
            valid: false,
            shape: shape,
            dimensions: Object.freeze(dimensions.slice()),
            values: null,
            warning: null,
            error: error,
            message: message
        });
    }

    /**
     * Parse stock dimensions with an explicit shape contract:
     * round = D x L, block/plate = H x W x L, tube = OD x ID x L.
     * Unknown shapes are inferred only by dimension count and always carry a warning.
     */
    function parseStock(input, shape) {
        var dimensions = extractDimensions(input);
        var requestedShape = normalizeStockShape(shape);
        var labelsForInference = extractLabeledDimensions(input);

        if (!dimensions.length) {
            return invalidStock(requestedShape, dimensions, 'EMPTY_STOCK', 'Stock dimensions are required.');
        }
        if (!dimensions.every(function (dimension) { return Number.isFinite(dimension) && dimension > 0; })) {
            return invalidStock(requestedShape, dimensions, 'INVALID_DIMENSION', 'Stock dimensions must be finite positive numbers.');
        }

        var resolvedShape = requestedShape;
        var warning = null;
        if (requestedShape === 'unknown') {
            if (dimensions.length === 2) {
                resolvedShape = 'round';
                warning = 'INFERRED_ROUND_FROM_2_DIMS';
            } else if (dimensions.length === 3) {
                if (labelsForInference.OD !== undefined
                    && (labelsForInference.ID !== undefined || labelsForInference.T !== undefined)
                    && labelsForInference.L !== undefined) {
                    resolvedShape = 'tube';
                    warning = labelsForInference.ID !== undefined
                        ? 'INFERRED_TUBE_FROM_OD_ID_LABELS'
                        : 'INFERRED_TUBE_FROM_OD_THICKNESS_LABELS';
                } else {
                    resolvedShape = 'block';
                    warning = 'INFERRED_BLOCK_FROM_3_DIMS';
                }
            } else {
                return invalidStock('unknown', dimensions, 'CANNOT_INFER_SHAPE', 'Unknown stock shape requires two or three dimensions.');
            }
        }

        var canonical = canonicalStockDimensions(input, resolvedShape, dimensions);
        if (canonical.conflict) {
            return invalidStock(resolvedShape, dimensions, 'CONFLICTING_DIMENSION_LABELS', 'Repeated dimension labels must have the same value.');
        }
        dimensions = canonical.dimensions;

        // Labeled tube wall thickness can derive a non-positive ID even though all
        // source numbers were positive, so validate canonical dimensions again.
        if (!dimensions.every(function (dimension) { return Number.isFinite(dimension) && dimension > 0; })) {
            return invalidStock(resolvedShape, dimensions, 'INVALID_DIMENSION', 'Stock dimensions must be finite positive numbers.');
        }

        var requiredDimensions = resolvedShape === 'round' ? 2 : 3;
        if (dimensions.length !== requiredDimensions) {
            return invalidStock(
                resolvedShape,
                dimensions,
                'INVALID_DIMENSION_COUNT',
                resolvedShape === 'round'
                    ? 'Round stock requires D x L.'
                    : (resolvedShape === 'tube' ? 'Tube stock requires OD x ID x L.' : 'Block or plate stock requires H x W x L.')
            );
        }

        var values;
        if (resolvedShape === 'round') {
            values = { diameter: dimensions[0], length: dimensions[1] };
        } else if (resolvedShape === 'tube') {
            if (dimensions[0] <= dimensions[1]) {
                return invalidStock(resolvedShape, dimensions, 'INVALID_TUBE_DIAMETERS', 'Tube OD must be greater than ID.');
            }
            values = { outerDiameter: dimensions[0], innerDiameter: dimensions[1], length: dimensions[2] };
        } else {
            values = { height: dimensions[0], width: dimensions[1], length: dimensions[2] };
        }

        return Object.freeze({
            valid: true,
            shape: resolvedShape,
            dimensions: Object.freeze(dimensions.slice()),
            values: Object.freeze(values),
            warning: warning,
            error: null,
            message: null
        });
    }

    function stableSerialize(value, stack) {
        var active = stack || [];
        if (value === null) return 'null';
        if (typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
        if (typeof value === 'number') {
            if (!Number.isFinite(value)) throw new TypeError('Pricing fingerprint cannot contain non-finite numbers.');
            return JSON.stringify(Object.is(value, -0) ? 0 : value);
        }
        if (value === undefined) return undefined;
        if (typeof value !== 'object') throw new TypeError('Pricing fingerprint supports JSON-compatible values only.');
        if (active.indexOf(value) >= 0) throw new TypeError('Pricing fingerprint cannot contain circular references.');

        var nextStack = active.concat([value]);
        if (Array.isArray(value)) {
            return '[' + value.map(function (item) {
                var serialized = stableSerialize(item, nextStack);
                return serialized === undefined ? 'null' : serialized;
            }).join(',') + ']';
        }

        var keys = Object.keys(value).sort();
        var entries = [];
        keys.forEach(function (key) {
            var serialized = stableSerialize(value[key], nextStack);
            if (serialized !== undefined) entries.push(JSON.stringify(key) + ':' + serialized);
        });
        return '{' + entries.join(',') + '}';
    }

    function hex32(value) {
        return (value >>> 0).toString(16).padStart(8, '0');
    }

    function hashFingerprintBasis(text) {
        var fnv = 0x811c9dc5;
        var djb = 5381;
        for (var index = 0; index < text.length; index += 1) {
            var code = text.charCodeAt(index);
            fnv ^= code;
            fnv = Math.imul(fnv, 0x01000193);
            djb = (Math.imul(djb, 33) ^ code) >>> 0;
        }
        return hex32(fnv) + hex32(djb);
    }

    /**
     * Create a deterministic, policy-scoped fingerprint for price-driving fields.
     * This is an invalidation key, not an authentication signature. Callers should
     * pass only stable fields that must invalidate engineering approval when changed.
     */
    function createPricingFingerprint(pricingBasis) {
        var canonical = stableSerialize({
            policyVersion: POLICY_VERSION,
            pricingBasis: pricingBasis || {}
        });
        return POLICY_VERSION + ':' + hashFingerprintBasis(canonical);
    }

    function highValueBasisIsEligible(pricingBasis) {
        var basis = pricingBasis || {};
        var basisQty = firstDefined(basis, ['quoteQty', 'qty'], undefined);
        if (basisQty !== undefined && !validateQuantity(basisQty, { allowDefault: false }).valid) return false;
        var baseCnc = nonNegativeNumber(firstDefined(
            basis,
            ['baseCnc', 'unitCncBeforeDiscount', 'cnc', 'unitCnc'],
            0
        ), 0);
        var threshold = nonNegativeNumber(basis.highValueThreshold, 5000);
        return basis.enabled !== false && basis.manualNet !== true && baseCnc > 0 && baseCnc >= threshold;
    }

    /**
     * Bind explicit engineer approval to one exact pricing basis. A reviewer name
     * is required for auditability; ineligible prices or non-explicit approval
     * return null rather than manufacturing approval evidence.
     */
    function createHighValueApproval(pricingBasis, metadata) {
        var details = metadata || {};
        if (details.approved !== true || !highValueBasisIsEligible(pricingBasis)) return null;
        var approvedBy = typeof details.approvedBy === 'string' ? details.approvedBy.trim() : '';
        if (!approvedBy) throw new TypeError('High-value discount approval requires approvedBy.');
        var approvedAt = details.approvedAt === undefined
            ? new Date().toISOString()
            : String(details.approvedAt);
        if (!Number.isFinite(Date.parse(approvedAt))) {
            throw new TypeError('High-value discount approval requires a valid approvedAt timestamp.');
        }

        return Object.freeze({
            kind: 'CNC_HIGH_VALUE_DISCOUNT',
            approved: true,
            approvedBy: approvedBy,
            approvedAt: approvedAt,
            pricingFingerprint: createPricingFingerprint(pricingBasis),
            policyVersion: POLICY_VERSION
        });
    }

    function isHighValueApprovalValid(approval, pricingBasis) {
        if (!approval || approval.kind !== 'CNC_HIGH_VALUE_DISCOUNT' || approval.approved !== true) return false;
        if (approval.policyVersion !== POLICY_VERSION || typeof approval.approvedBy !== 'string' || !approval.approvedBy.trim()) return false;
        if (!Number.isFinite(Date.parse(approval.approvedAt))) return false;
        if (!highValueBasisIsEligible(pricingBasis)) return false;
        return approval.pricingFingerprint === createPricingFingerprint(pricingBasis);
    }

    /**
     * Confirm every selected, valid quote row immediately before Excel export.
     * Invalid selections block the whole export so no partially valid quotation
     * can be written. The input array and row objects are never mutated.
     */
    function confirmRowsForExport(rows, options) {
        var inputRows = Array.isArray(rows) ? rows : [];
        var selectedRows = inputRows.filter(function (row) {
            return row && row.selected !== false;
        });

        if (!selectedRows.length) {
            return Object.freeze({
                ok: false,
                reason: 'NO_SELECTION',
                selectedCount: 0,
                invalidCount: 0,
                reviewedCount: 0,
                nextRows: inputRows,
                exportRows: []
            });
        }

        var invalidCount = selectedRows.filter(function (row) {
            return row.pricingValid !== true;
        }).length;
        if (invalidCount > 0) {
            return Object.freeze({
                ok: false,
                reason: 'INVALID_ROWS',
                selectedCount: selectedRows.length,
                invalidCount: invalidCount,
                reviewedCount: 0,
                nextRows: inputRows,
                exportRows: []
            });
        }

        var settings = options || {};
        var reviewedAt = settings.reviewedAt || new Date().toISOString();
        var reviewedBy = settings.reviewedBy || 'engineer';
        var reviewedCount = 0;
        var nextRows = inputRows.map(function (row) {
            if (!row || row.selected === false || row.reviewStatus === 'verified') return row;
            reviewedCount += 1;
            return Object.assign({}, row, {
                reviewStatus: 'verified',
                reviewedAt: reviewedAt,
                reviewedBy: reviewedBy
            });
        });
        var exportRows = nextRows.filter(function (row) {
            return row && row.selected !== false;
        });

        return Object.freeze({
            ok: true,
            reason: null,
            selectedCount: exportRows.length,
            invalidCount: 0,
            reviewedCount: reviewedCount,
            nextRows: nextRows,
            exportRows: exportRows
        });
    }

    return Object.freeze({
        POLICY_VERSION: POLICY_VERSION,
        PRECISION_LEVELS: PRECISION_LEVELS,
        AUTO_REFERENCE_MATERIAL_MULTIPLIER: AUTO_REFERENCE_MATERIAL_MULTIPLIER,
        FINISH_LEVELS: FINISH_LEVELS,
        FINISH_LEVEL_PRESETS: FINISH_LEVEL_PRESETS,
        DEFAULT_CUTTING_PARAMETERS: DEFAULT_CUTTING_PARAMETERS,
        DEFAULT_MACHINING_SETTINGS: DEFAULT_MACHINING_SETTINGS,
        normalizePrecisionLevel: normalizePrecisionLevel,
        normalizeFinishLevel: normalizeFinishLevel,
        normalizeMachiningSettings: normalizeMachiningSettings,
        resolveFinishPlan: resolveFinishPlan,
        deriveMachiningRates: deriveMachiningRates,
        resolveMachiningRates: resolveMachiningRates,
        calculateMachiningEstimate: calculateMachiningEstimate,
        validateQuantity: validateQuantity,
        roundUpToIncrement: roundUpToIncrement,
        roundUp10: roundUp10,
        getQuantityDiscountPercent: getQuantityDiscountPercent,
        calculateCncDiscount: calculateCncDiscount,
        calculateQuote: calculateQuote,
        buildQuantityBreaks: buildQuantityBreaks,
        resolveMaterialName: resolveMaterialName,
        parseStock: parseStock,
        createPricingFingerprint: createPricingFingerprint,
        createHighValueApproval: createHighValueApproval,
        isHighValueApprovalValid: isHighValueApprovalValid,
        confirmRowsForExport: confirmRowsForExport
    });
}));
