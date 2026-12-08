'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const main = fs.readFileSync(path.join(root, 'CNC_Costify_AI_V6.html'), 'utf8');
const pdf = fs.readFileSync(path.join(root, 'PDF_JPG_Costify.html'), 'utf8');
const assembly = fs.readFileSync(path.join(root, 'Assembly_File.html'), 'utf8');
const excel = fs.readFileSync(path.join(root, 'vendor/cnc-assembly-export.js'), 'utf8');
const server = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
const preload = fs.readFileSync(path.join(root, 'electron', 'preload.js'), 'utf8');
const pythonServer = fs.readFileSync(path.join(root, 'server.py'), 'utf8');

function createManualTimeReader(hoursValue = '', minutesValue = '') {
    const elements = {
        mainManualMachiningHours: { value: String(hoursValue) },
        mainManualMachiningMinutes: { value: String(minutesValue) }
    };
    const context = {
        document: { getElementById: id => elements[id] || null }
    };
    const helperSource = main.slice(
        main.indexOf('function readMainManualMachiningHours'),
        main.indexOf('function syncMainMachiningModeControl')
    );
    vm.runInNewContext(helperSource, context);
    return { elements, read: context.readMainManualMachiningHours };
}

test('Main, PDF/JPG, and Multi-Assembly use the shared machining estimate', () => {
    assert.match(main, /calculateSharedMachiningPrice[\s\S]*calculateMachiningEstimate/);
    assert.match(pdf, /calcCNCCostEa[\s\S]*calculateMachiningEstimate/);
    assert.match(assembly, /calculateMachiningEstimate/);
});

test('Settings persists Removal or Hourly mode plus finish presets and familiar cutting parameters', () => {
    assert.match(main, /id="machiningModeSelect" type="hidden"/);
    assert.match(main, /id="machiningModeButtons"[\s\S]*data-machining-mode="removal"[\s\S]*data-machining-mode="hourly"/);
    assert.match(main, /ประเมินจากปริมาณที่ถูกตัดออก/);
    assert.match(main, /id="machiningFinishLevelSelect" type="hidden"/);
    assert.match(main, /id="machiningFinishLevelButtons"[\s\S]*data-machining-finish-level="light"[\s\S]*data-machining-finish-level="standard"[\s\S]*data-machining-finish-level="fine"/);
    assert.match(main, /เก็บผิวน้อย[\s\S]*มาตรฐาน[\s\S]*เก็บผิวละเอียด/);
    assert.match(main, /id="toggleMachiningAdvancedBtn"/);
    assert.match(main, /id="machiningAdvancedFields" class="hidden/);
    assert.match(main, /id="machiningHourlyRate"/);
    assert.match(main, /id="machiningRoughFeedMmPerMin"/);
    assert.match(main, /id="machiningRoughToolDiameterMm"/);
    assert.match(main, /id="machiningRoughStepdownMm"/);
    assert.match(main, /id="machiningRoughStepoverPct"/);
    assert.match(main, /id="machiningRoughEfficiencyPct"/);
    assert.match(main, /id="machiningFinishFeedMmPerMin"/);
    assert.match(main, /id="machiningFinishToolDiameterMm"/);
    assert.match(main, /id="machiningFinishStepoverPct"/);
    assert.match(main, /id="machiningFinishEfficiencyPct"/);
    assert.match(main, /rateBasis:\s*'cutting_parameters'/);
    assert.match(main, /cuttingParameters:\s*\{/);
    assert.match(main, /const efficiencyRatio = percent =>/);
    assert.match(main, /roughEfficiency:\s*efficiencyRatio\(roughEfficiencyPct\)/);
    assert.match(main, /finishEfficiency:\s*efficiencyRatio\(finishEfficiencyPct\)/);
    assert.match(main, /id="mainCncModeOverride" type="hidden"/);
    assert.match(main, /id="mainCncModeButtons"[\s\S]*data-main-cnc-mode="removal"[\s\S]*data-main-cnc-mode="hourly"/);
    assert.match(main, /id="mainManualMachiningHours"/);
    assert.match(main, /id="mainManualMachiningMinutes"/);
    assert.match(main, /data-legacy-machining-rates class="hidden[\s\S]{0,1000}id="manageMaterialRoughRate"[\s\S]{0,1000}id="manageMaterialFinishRate"/);
    assert.match(main, /localStorage\.setItem\('machiningSettings'/);
    assert.match(main, /machiningSettings:\s*machiningSettings/);
    assert.match(main, /delete cuttingParameters\.finishStepoverMm;[\s\S]{0,100}delete cuttingParameters\.finishStepoverPct;/);
    assert.match(main, /machiningFinishLevelButtons'[\s\S]*localStorage\.setItem\('machiningSettings'[\s\S]*requestAutomaticMainRecalculation/);
    assert.match(main, /resolveMachiningRates/);
    assert.match(pdf, /resolveMachiningRates/);
    assert.match(assembly, /resolveMachiningRates/);
    const advanced = main.slice(main.indexOf('id="machiningAdvancedFields"'), main.indexOf('id="saveMachiningSettingsBtn"'));
    assert.doesNotMatch(advanced, /machiningDefaultRoughRate|machiningDefaultFinishRate|machiningFinishPasses|MRR|mm³\/ชม\.|mm²\/ชม\./);
    assert.match(advanced, /Feed × Tool Ø × Stepover × Stepdown × Efficiency/);
});

test('all quote pages expose default x1 plus the approved five precision levels', () => {
    assert.match(main, /value="1\.0"[\s\S]*value="1\.5"[\s\S]*value="2\.0"[\s\S]*value="2\.5"[\s\S]*value="3\.0"[\s\S]*value="3\.5"/);
    assert.match(pdf, /\[1,1\.5,2,2\.5,3,3\.5\]/);
    assert.match(assembly, /\[1,1\.5,2,2\.5,3,3\.5\]/);
    assert.doesNotMatch(pdf, /<option value="1\.2">2 \(×1\.2\)<\/option>/);
});

test('hourly rows may use estimated or manually entered CAM hours without changing Setup opt-in', () => {
    assert.match(pdf, /manualMachiningHours/);
    assert.match(assembly, /manualMachiningHours/);
    assert.match(main, /estimatedHours/);
    assert.match(main, /เวลาประมาณการ/);
    assert.match(pdf, /estimatedMachiningHours/);
    assert.match(pdf, /estimatedMachiningTimeText/);
    assert.match(pdf, /title=\{estimatedMachiningTimeTitle\}>\{estimatedMachiningTimeText\}/);
    assert.match(assembly, /estimatedMachiningHours/);
    assert.match(assembly, /function cncTimeControl\(r\)/);
    assert.match(main, /currentCncSetupCost = 0;[\s\S]*roundUpCncSetupClickCount = 0/);
    assert.doesNotMatch(main.slice(main.indexOf('function updateTotalPriceDisplay'), main.indexOf('function resetForm')), /currentCncSetupCost\s*=\s*\(startPrices/);
});

test('PDF/JPG and Multi-Assembly keep a dedicated CNC time per piece column', () => {
    assert.match(pdf, /colCncTime:\s*'เวลา CNC\/ชิ้น'/);
    assert.match(pdf, /<th[^>]*>\{t\.colCncTime\}<\/th>/);
    assert.match(pdf, /\{isMake && isValid[\s\S]{0,500}\{estimatedMachiningTimeText\}[\s\S]{0,200}: <span className="text-slate-300">—<\/span>\}/);
    assert.match(assembly, /data-col="cncTime">เวลา CNC\/ชิ้น<\/th>/);
    assert.match(assembly, /function cncTimeControl\(r\)\s*\{[\s\S]{0,180}r\.type!==['"]manufacture['"][\s\S]{0,80}return ['"]—['"]/);
    assert.match(assembly, /<td class="col-cnc-time">\$\{cncTimeControl\(r\)\}<\/td>/);
});

test('calculation modes are one-click buttons that immediately reprice loaded work', () => {
    assert.doesNotMatch(main, /<select id="machiningModeSelect"/);
    assert.doesNotMatch(main, /<select id="mainCncModeOverride"/);
    const mainModeControl = main.slice(
        main.indexOf('id="mainCncModeOverride"'),
        main.indexOf('id="mainManualMachiningHoursWrap"'),
    );
    const mainModes = [...mainModeControl.matchAll(/data-main-cnc-mode="([^"]*)"/g)].map(match => match[1]);
    assert.deepEqual(mainModes, ['removal', 'hourly']);
    assert.match(mainModeControl, /grid-cols-2/);
    assert.doesNotMatch(mainModeControl, /ตาม Settings|Use Settings|machiningModeUseSettings/);
    assert.match(main, /requestAutomaticMainRecalculation/);
    assert.match(main, /machiningModeButtons'[\s\S]*localStorage\.setItem\('machiningSettings'[\s\S]*requestAutomaticMainRecalculation/);
});

test('PDF/JPG and Multi-Assembly hide mode selectors and always follow the saved Settings mode', () => {
    assert.doesNotMatch(pdf, /aria-label="cnc-calculation-mode"|data-cnc-pricing-mode|ตามตั้งค่า/);
    assert.doesNotMatch(assembly, /data-cnc-pricing-mode|modeChoices=|ตามตั้งค่า/);

    const pdfCalculator = pdf.slice(pdf.indexOf('function calcCNCCostEa'), pdf.indexOf('function resolvePdfPartLibraryApi'));
    assert.match(pdfCalculator, /mode:\s*settings\.mode/);
    assert.doesNotMatch(pdfCalculator, /mode:\s*record\.cncPricingModeOverride|cncCalc\?\.mode \|\| res\.cncPricingModeOverride/);
    assert.match(pdf, /cncPricingModeOverride:\s*res\.cncPricingModeOverride \|\| ''/);
    assert.match(pdf, /Recompute every row when any pricing setting or precision input changes\.[\s\S]{0,500}\[precisionBase, matData\]/);

    const assemblyCalculator = assembly.slice(assembly.indexOf('function calculate('), assembly.indexOf('function setupCostToggle'));
    assert.match(assemblyCalculator, /machiningEstimateOptions=\{mode:pd\.machining\.mode\|\|'removal'/);
    assert.doesNotMatch(assemblyCalculator, /mode:row\.cncPricingModeOverride/);
    assert.match(assemblyCalculator, /cncPricingModeOverride:row\.cncPricingModeOverride\|\|''/);
    assert.match(assembly, /if\(\['materialGroups'[\s\S]{0,300}'machiningSettings'\]\.includes\(e\.key\)\) \{ state\.rows=state\.rows\.map\(row=>calculate\(invalidateRow\(row\)\)\)/);
});

test('Main selects the saved Settings default while keeping one-click mode as a quote-only override', () => {
    const loader = main.slice(main.indexOf('function loadMachiningSettings'), main.indexOf('function syncSegmentedModeButtons'));
    assert.match(loader, /mainModeInput\.value = machiningSettings\.mode/);

    const sync = main.slice(main.indexOf('function syncMainMachiningModeControl'), main.indexOf('function requestAutomaticMainRecalculation'));
    assert.match(sync, /requestedMode === 'hourly' \|\| requestedMode === 'removal'/);
    assert.match(sync, /syncSegmentedModeButtons\('mainCncModeButtons', 'mainCncMode', mode\)/);

    const settingsModeHandler = main.slice(
        main.indexOf("document.getElementById('machiningModeButtons')?.addEventListener"),
        main.indexOf("document.getElementById('machiningFinishLevelButtons')?.addEventListener"),
    );
    assert.match(settingsModeHandler, /mainModeInput\.value = mode/);

    const mainModeHandler = main.slice(
        main.indexOf("document.getElementById('mainCncModeButtons')?.addEventListener"),
        main.indexOf("document.getElementById('toggleMachiningAdvancedBtn')?.addEventListener"),
    );
    assert.match(mainModeHandler, /button\.dataset\.mainCncMode === 'hourly' \? 'hourly' : 'removal'/);
    assert.match(mainModeHandler, /requestAutomaticMainRecalculation\(\)/);
    assert.doesNotMatch(mainModeHandler, /localStorage\.setItem\('machiningSettings'|machiningSettings\s*=/);
});

test('removed-volume audit is red while hourly audit names the estimated time', () => {
    assert.match(main, /`Removal \$\{Number\(currentMachiningEstimate\.removedVolumeMm3/);
    assert.match(main, /classList\.toggle\('text-red-600'/);
    assert.match(main, /เวลาประมาณการ \$\{hours\.toFixed\(2\)\} ชม\./);
});

test('main 3D summary keeps a prominent CNC time card visible in both pricing modes', () => {
    assert.match(main, /id="step3DEstimatedTimeMetric" class="step-viewer-metric is-time"/);
    assert.doesNotMatch(main, /id="step3DEstimatedTimeMetric" class="[^"]*hidden/);
    assert.match(main, /id="step3DEstimatedTime"/);
    assert.match(main, /stepEstimatedTimeLabel: "เวลาประมาณการ CNC"/);
    assert.match(main, /\.step-viewer-metrics\s*\{[\s\S]{0,160}grid-template-rows:\s*repeat\(4,/);
    assert.match(main, /function renderStep3DEstimatedTime\(\)/);
    assert.match(main, /renderMachiningEstimateAudit\(\)[\s\S]*renderStep3DEstimatedTime\(\)/);
    assert.match(main, /currentMachiningEstimate = machiningEstimate;[\s\S]{0,1400}updateTotalPriceDisplay\(\);\s*renderMachiningEstimateAudit\(\);/);
    assert.doesNotMatch(main, /estimate\.mode\s*===\s*['"]hourly['"][\s\S]{0,120}step3DEstimatedTimeMetric/);
    const renderer = main.slice(main.indexOf('function renderStep3DEstimatedTime'), main.indexOf('function renderMachiningEstimateAudit'));
    assert.doesNotMatch(renderer, /classList\.toggle\('hidden'/);
});

test('desktop STEP viewport and four metrics share one fixed stage height without growing mobile layout', () => {
    assert.match(main, /\.step-viewer-content\s*\{\s*--step-viewer-stage-height:\s*clamp\(215px, 26vh, 250px\);/);
    assert.match(main, /\.step-viewer-shell\s*\{[\s\S]{0,140}height:\s*var\(--step-viewer-stage-height\);\s*min-height:\s*0;/);
    assert.match(main, /\.step-viewer-metrics\s*\{[\s\S]{0,180}height:\s*var\(--step-viewer-stage-height\);\s*min-height:\s*0;[\s\S]{0,100}grid-template-rows:\s*repeat\(4, minmax\(0, 1fr\)\);/);
    assert.match(main, /\.step-viewer-metric\s*\{[\s\S]{0,220}min-width:\s*0;\s*min-height:\s*0;/);
    assert.match(main, /@media \(max-width: 720px\)[\s\S]{0,300}\.step-viewer-metrics\s*\{\s*height:\s*auto;[\s\S]{0,180}grid-template-rows:\s*repeat\(2, minmax\(68px, auto\)\);/);
});

test('main keeps separate hours and minutes inline and only enables them for Hourly mode', () => {
    assert.match(main, /class="flex flex-col gap-1 sm:flex-row sm:items-stretch"[\s\S]{0,1800}id="mainCncModeButtons"[\s\S]{0,1800}id="mainManualMachiningHoursWrap"[\s\S]{0,1000}id="mainManualMachiningHours"[\s\S]{0,1000}id="mainManualMachiningMinutes"/);
    assert.match(main, /id="mainManualMachiningMinutes" type="number" min="0" max="59" step="1"/);
    assert.match(main, /id="mainManualMachiningHours"[\s\S]{0,500}data-lang-key="manualMachiningHoursUnit">ชม\.<\/span>/);
    assert.match(main, /id="mainManualMachiningMinutes"[\s\S]{0,500}data-lang-key="manualMachiningMinutesUnit">นาที<\/span>/);
    assert.match(main, /manualMachiningHoursUnit: "ชม\."/);
    assert.match(main, /manualMachiningMinutesUnit: "นาที"/);
    assert.match(main, /manualMachiningHoursUnit: "hr"/);
    assert.match(main, /manualMachiningMinutesUnit: "min"/);
    assert.match(main, /mainManualMachiningHoursWrap[\s\S]{0,900}wrapper\.classList\.toggle\('hidden', !isHourly\)/);
    assert.match(main, /inputs\.forEach\(input => \{ if \(input\) input\.disabled = !isHourly; \}\)/);
    assert.match(main, /\['mainManualMachiningHours', 'mainManualMachiningMinutes'\][\s\S]{0,160}addEventListener\('change', requestAutomaticMainRecalculation\)/);
});

test('manual hours and minutes combine into decimal hours with minute bounds', () => {
    const helper = main.slice(main.indexOf('function readMainManualMachiningHours'), main.indexOf('function syncMainMachiningModeControl'));
    assert.match(helper, /hoursText === '' && minutesText === ''/);
    assert.match(helper, /Number\.isInteger\(hours\)[\s\S]*Number\.isInteger\(minutes\)[\s\S]*minutes > 59/);
    assert.match(helper, /return hours \+ \(minutes \/ 60\)/);
    assert.match(main, /manualMachiningTimeInvalid: "กรุณากรอกชั่วโมงเป็นจำนวนเต็มตั้งแต่ 0 ขึ้นไป และนาทีเป็น 0–59/);
    assert.match(main, /manualMachiningTimeInvalid: "Enter whole hours from 0 upward and minutes from 0–59/);
});

test('manual time reader executes hours-only, minutes-only, combined, blank, invalid, and reset cases', () => {
    assert.equal(createManualTimeReader('2', '').read(), 2);
    assert.equal(createManualTimeReader('', '40').read(), 2 / 3);
    assert.equal(createManualTimeReader('1', '20').read(), 4 / 3);
    assert.equal(createManualTimeReader('', '').read(), undefined);
    assert.equal(createManualTimeReader('0', '0').read(), 0);
    assert.ok(Number.isNaN(createManualTimeReader('1', '60').read()));
    assert.ok(Number.isNaN(createManualTimeReader('-1', '20').read()));
    assert.ok(Number.isNaN(createManualTimeReader('1.5', '20').read()));

    const preserved = createManualTimeReader('1', '20');
    assert.equal(preserved.read({ reset: false }), 4 / 3);
    assert.equal(preserved.elements.mainManualMachiningHours.value, '1');
    assert.equal(preserved.elements.mainManualMachiningMinutes.value, '20');

    const reset = createManualTimeReader('1', '20');
    assert.equal(reset.read({ reset: true }), undefined);
    assert.equal(reset.elements.mainManualMachiningHours.value, '');
    assert.equal(reset.elements.mainManualMachiningMinutes.value, '');
});

test('direct Calculate clears one-off manual time while automatic repricing preserves it', () => {
    assert.match(main, /requestAutomaticMainRecalculation\(\)[\s\S]{0,500}calculateButton\.dataset\.automaticRecalculation = 'true'[\s\S]{0,240}calculateButton\.click\(\)[\s\S]{0,240}delete calculateButton\.dataset\.automaticRecalculation/);
    assert.match(main, /calculateBtn'\)\.addEventListener\('click', async event =>[\s\S]{0,500}const resetManualMachiningHours = event\.currentTarget\?\.dataset\.automaticRecalculation !== 'true'/);
    assert.match(main, /readMainManualMachiningHours\(\{ reset: resetManualMachiningHours \}\)/);
    assert.match(main, /if \(reset\) \{[\s\S]{0,180}hoursInput\.value = ''[\s\S]{0,180}minutesInput\.value = ''/);
    assert.match(main, /'mainManualMachiningHours','mainManualMachiningMinutes'/);
});

test('main uses exact STEP finished surface when available and audits a stock fallback', () => {
    assert.match(main, /currentFinishedSurfaceAreaMm2/);
    assert.match(main, /analyzedStockData\?\.surface_area_mm2/);
    assert.match(main, /function resolveMainMachiningSurfaceArea/);
    assert.match(main, /source:\s*'step_part'/);
    assert.match(main, /source:\s*'stock_estimate'/);
    assert.match(main, /partSurfaceAreaMm2:\s*machiningSurface\.partSurfaceAreaMm2/);
    assert.match(main, /stockSurfaceAreaMm2:\s*machiningSurface\.stockSurfaceAreaMm2/);
    assert.match(main, /machiningSurfaceStepSource/);
    assert.match(main, /machiningSurfaceStockSource/);
});

test('customer Excel remains customer-facing and omits internal machining audit notes', () => {
    assert.doesNotMatch(excel, /function machiningAuditNote/);
    const engineeringNotes = excel.slice(excel.indexOf('function engineeringNotes'), excel.indexOf('function ', excel.indexOf('function engineeringNotes') + 10));
    assert.doesNotMatch(engineeringNotes, /machiningAuditNote/);
    assert.doesNotMatch(excel, /CNC คิดตามชั่วโมง|CNC ประเมินจากปริมาณที่ถูกตัดออก/);
});

test('fresh installs resolve Excel output under the current Windows user', () => {
    assert.doesNotMatch(main, /C:\\\\Users\\\\HP/);
    assert.doesNotMatch(pdf, /C:\\\\Users\\\\HP/);
    assert.match(main, /resolveExcelFilePath/);
    assert.match(pdf, /resolveExcelFilePath/);
    assert.match(server, /api\/default-excel-path/);
    assert.match(server, /os\.homedir\(\).*Documents.*CNC Costify AI.*Costify Data\.xlsx/s);
    assert.match(preload, /getDefaultExcelPath/);
});

test('windowed packaged backend never attaches logging to an invalid stdout handle', () => {
    assert.match(
        pythonServer,
        /if not getattr\(sys, 'frozen', False\) and sys\.stdout is not None:[\s\S]{0,240}logging\.StreamHandler\(sys\.stdout\)/,
    );
});
