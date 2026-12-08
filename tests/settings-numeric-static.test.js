const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const main = fs.readFileSync(path.join(root, 'CNC_Costify_AI_V6.html'), 'utf8');

test('shared settings reject non-finite multipliers, densities, and prices', () => {
    assert.match(main, /function readFiniteSetting\(id, minimum = 0, allowEqual = true\)/);
    assert.match(main, /readFiniteSetting\('manageMaterialDensity', 0, false\)/);
    assert.match(main, /readFiniteSetting\('manageMaterialPrice', 0, true\)/);
    assert.match(main, /nextMultipliers\.some\(\(\[, value\]\) => value === null\)/);
});

test('minimum and process settings reject unsafe numeric values', () => {
    assert.match(main, /startValues\.some\(value => value === null\)/);
    assert.match(main, /\[grindingPrice, sandblastPrice, wireCutPrice\]\.some\(value => value === null\)/);
    assert.match(main, /settingsNumericError/);
});

test('main quote calculation blocks non-finite material and process costs', () => {
    assert.match(main, /error_invalidCostInput/);
    assert.match(
        main,
        /\[materialCost, coatingCost, grindingCost, wireCutCost\]\.some\(value => !Number\.isFinite\(value\) \|\| value < 0\)/,
    );
});

test('Settings explains which starting costs are automatic and which require opt-in', () => {
    assert.match(main, /Material Cost ขั้นต่ำ — ใช้เมื่อกด Mat\.\/ชิ้น/);
    assert.match(main, /CNC ขั้นต่ำ — ใช้อัตโนมัติในสูตร CNC/);
    assert.match(main, /Setup Cost ต่อ Part — เพิ่มเมื่อกด Add Setup Cost และกระจายตาม QTY/);
    assert.match(main, /The system calculates actual material cost first and applies this minimum only when the user opts in\./);
    assert.match(main, /Setup is excluded initially and divided by the Part quantity only after the user adds it\./);
});

test('Settings uses a focused two-column workspace with CNC as the default section', () => {
    assert.match(main, /class="settings-workspace-layout"/);
    assert.match(main, /grid-template-columns:\s*clamp\(210px, 20vw, 270px\) minmax\(0, 1fr\)/);
    assert.match(main, /\.settings-workspace-layout \{[\s\S]*?width:\s*100%;[\s\S]*?min-width:\s*0;/);
    assert.match(main, /\.settings-section-nav \{[\s\S]*?width:\s*100%;[\s\S]*?min-width:\s*0;/);
    assert.match(main, /@media \(max-width: 768px\)[\s\S]*?\.settings-section-tabs \{[\s\S]*?flex-direction: row;[\s\S]*?overflow-x: auto;/);
    assert.match(main, /@media \(max-width: 768px\)[\s\S]*?\.settings-section-tabs \{[\s\S]*?max-width:\s*100%;/,
        'mobile Settings navigation must scroll inside its own strip instead of pushing the workspace off-screen');
    assert.match(main, /id="settingsNavMachining"[^>]*aria-selected="true"[^>]*tabindex="0"[^>]*is-active/);
    assert.match(main, /applySettingsSection\('machining', \{ force: true \}\)/);

    const expectedOrder = [
        'settingsNavProcess', 'settingsNavMaterials', 'settingsNavPartLibrary', 'settingsNavCoating',
        'settingsNavProcesses', 'settingsNavMachining', 'settingsNavStarting', 'settingsNavExcel',
        'settingsNavCuttingGroups', 'settingsNavBackup', 'settingsNavLicense', 'settingsNavApi',
    ];
    let previousIndex = -1;
    expectedOrder.forEach(id => {
        const index = main.indexOf(`id="${id}"`);
        assert.ok(index > previousIndex, `${id} should appear in the approved navigation order`);
        previousIndex = index;
    });
});

test('Settings section navigation exposes accessible tab state and keyboard control', () => {
    assert.match(main, /id="settingsSectionNav"[^>]*data-lang-key-aria-label="settingsNavigationAriaLabel"/);
    assert.match(main, /id="settingsSectionTabs"[^>]*role="tablist"/);
    assert.match(main, /id="settingsNavMaterials"[^>]*role="tab"[^>]*aria-controls="settingsPanelMaterials"/);
    assert.match(main, /id="settingsPanelMaterials"[^>]*role="tabpanel"[^>]*aria-labelledby="settingsNavMaterials"/);
    assert.match(main, /button\.setAttribute\('aria-selected', String\(selected\)\)/);
    assert.match(main, /button\.tabIndex = selected \? 0 : -1/);
    assert.match(main, /\['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'\]/);
    assert.match(main, /document\.documentElement\.lang = lang/);
});

test('Settings prevents accidental section changes while edits are unsaved in Thai and English', () => {
    assert.match(main, /data-settings-track-dirty="true"/);
    assert.match(main, /currentPanel\?\.dataset\.settingsDirty === 'true'/);
    assert.match(main, /showSettingsUnsavedWarning\(section\)/);
    assert.match(main, /id="settingsUnsavedWarning"[^>]*role="alert"[^>]*aria-live="assertive"/);
    assert.match(main, /settingsUnsavedWarning:\s*"ยังไม่ได้บันทึก/);
    assert.match(main, /settingsUnsavedStay:\s*"อยู่หน้านี้"/);
    assert.match(main, /settingsUnsavedContinue:\s*"เปลี่ยนต่อ"/);
    assert.match(main, /settingsUnsavedWarning:\s*"You have unsaved changes\./);
    assert.match(main, /settingsUnsavedStay:\s*"Stay here"/);
    assert.match(main, /settingsUnsavedContinue:\s*"Continue"/);
});

test('Part Library and License are embedded once in Settings and translated immediately', () => {
    assert.match(main, /id="partLibraryTab"[^>]*class="hidden [^"]*"[^>]*aria-hidden="true"/);
    assert.match(main, /id="licenseTab"[^>]*class="hidden [^"]*"[^>]*aria-hidden="true"/);
    assert.match(main, /id="settingsNavPartLibrary"[^>]*aria-controls="partLibraryPage"/);
    assert.match(main, /id="settingsNavLicense"[^>]*aria-controls="licensePage"/);
    assert.match(main, /workspace\.appendChild\(partLibraryPage\)/);
    assert.match(main, /workspace\.appendChild\(licensePage\)/);
    assert.equal((main.match(/id="partLibraryFrame"/g) || []).length, 1);
    assert.match(main, /type:\s*'cnc-costify-language',[\s\S]*?language:\s*currentLang/);
    assert.match(main, /data-lang-key-title="partLibraryFrameTitle"/);
    assert.match(main, /partLibraryFrameTitle:\s*"คลังราคา Part"/);
    assert.match(main, /partLibraryFrameTitle:\s*"Part Price Library"/);
    assert.match(main, /async function prepareLicensePanel\(\{ fitStandalone = false \} = \{\}\)/);
    assert.match(main, /if \(section === 'license'\) void prepareLicensePanel\(\)/);
    assert.match(main, /licensePageEl\.closest\('#settingsWorkspace'\)/);
    assert.match(main, /!settings\.classList\.contains\('hidden'\) && !lp\.hidden && !lp\.classList\.contains\('hidden'\)/);
    assert.match(main, /#settingPage #licensePage\.settings-panel[\s\S]*?transform: none !important/);
});

test('material search placeholders are bilingual', () => {
    assert.match(main, /selectMaterialPlaceholder:\s*"พิมพ์ชื่อวัสดุเพื่อค้นหา\.\.\."/);
    assert.match(main, /searchMaterialPlaceholder:\s*"พิมพ์ชื่อเพื่อค้นหา หรือเพิ่มใหม่\.\.\."/);
    assert.match(main, /selectMaterialPlaceholder:\s*"Type a material name to search\.\.\."/);
    assert.match(main, /searchMaterialPlaceholder:\s*"Type a name to search or add a new material\.\.\."/);
});

test('Settings shows saved Process Pricing, Material, and Coating tables under their editors', () => {
    const processPanel = main.slice(main.indexOf('id="settingsPanelProcess"'), main.indexOf('id="settingsPanelExcel"'));
    const materialsPanel = main.slice(main.indexOf('id="settingsPanelMaterials"'), main.indexOf('id="settingsPanelCoating"'));
    const coatingPanel = main.slice(main.indexOf('id="settingsPanelCoating"'), main.indexOf('id="settingsPanelApi"'));
    assert.match(processPanel, /id="processPricingSummaryBody"/);
    assert.match(processPanel, /settings-summary-table is-process/);
    assert.match(materialsPanel, /id="materialsSummaryBody"/);
    assert.match(materialsPanel, /settings-summary-table is-materials/);
    assert.match(coatingPanel, /id="coatingSummaryBody"/);
    assert.match(coatingPanel, /settings-summary-table is-coating/);
});

test('saved Settings tables use live saved collections without changing quote schemas', () => {
    assert.match(main, /const PROCESS_PRICING_SUMMARY_ROWS = Object\.freeze\(\[[\s\S]*?groupId: 'easy'[\s\S]*?groupId: 'extremelyHard'/);
    assert.match(main, /renderProcessPricingSummaryTable\(\)[\s\S]*?materialGroups\.find\(item => item\.id === groupId\)/);
    assert.match(main, /renderMaterialsSummaryTable\(\)[\s\S]*?materialGroups\.forEach\(group =>/);
    assert.match(main, /renderCoatingSummaryTable\(\)[\s\S]*?coatingList\.forEach\(item =>/);
    assert.match(main, /const setting = coatingPrices\[item\.key\]/);
    assert.match(main, /body\.replaceChildren\(\)/);
    assert.match(main, /cell\.textContent = text/);
});

test('saved Settings rows are keyboard accessible, load the matching editor, and refresh after saves', () => {
    assert.match(main, /row\.tabIndex = 0/);
    assert.match(main, /event\.key !== 'Enter' && event\.key !== ' '/);
    assert.match(main, /input\.focus\(\);\s*input\.select\(\);/);
    assert.match(main, /updateMaterialManageForm\(name\);[\s\S]{0,120}renderMaterialsSummaryTable\(\)/);
    assert.match(main, /syncCoatingPriceEditorWithSelection\(\);[\s\S]{0,120}renderCoatingSummaryTable\(\)/);
    assert.match(main, /populateAll\(\)[\s\S]*?renderProcessPricingSummaryTable\(\);[\s\S]*?renderMaterialsSummaryTable\(\);[\s\S]*?renderCoatingSummaryTable\(\);/);
    assert.match(main, /localStorage\.setItem\('coatingPrices'[\s\S]{0,160}renderCoatingSummaryTable\(\)/);
});

test('saved Settings tables distinguish zero from unset values and translate their UI', () => {
    assert.match(main, /function hasSettingsSummaryNumber\(value\)[\s\S]*?value !== null[\s\S]*?String\(value\)\.trim\(\) !== ''[\s\S]*?Number\.isFinite\(Number\(value\)\)/);
    assert.match(main, /const hasPrice = hasSettingsSummaryNumber\(setting\?\.price\)/);
    assert.match(main, /hasPrice \? formatSettingsSummaryNumber\(setting\.price\) : notSetLabel/);
    assert.match(main, /settingsSummaryNotSet: "ยังไม่ได้ตั้งค่า"/);
    assert.match(main, /settingsSummaryNotSet: "Not set"/);
    assert.match(main, /savedMaterialsTitle: "รายการวัสดุที่บันทึกไว้"/);
    assert.match(main, /savedMaterialsTitle: "Saved materials"/);
    assert.match(main, /bahtPerSqInch: "บาท \/ in²"/);
    assert.match(main, /bahtPerSqInch: "THB \/ in²"/);
});

test('Material price editor and summary preserve six visible decimal places', () => {
    assert.match(main, /id="manageMaterialPrice"[^>]*placeholder="0\.000000"[^>]*step="0\.000001"/);
    assert.match(main, /function formatMaterialPriceDisplay\(value\) \{\s*return formatSettingsSummaryNumber\(value, 6, 6\);\s*\}/);
    assert.match(main, /function formatMaterialPriceInput\(value\)[\s\S]{0,180}number\.toFixed\(6\)/);
    assert.match(main, /inputPrice\.value = formatMaterialPriceInput\(priceData\.price\)/);
    assert.equal((main.match(/formatMaterialPriceDisplay\(price\.price\)/g) || []).length, 2,
        'both the visible material price cell and its accessible row label must use six decimals');
    assert.match(main, /readFiniteSetting\('manageMaterialPrice', 0, true\)/,
        'six-decimal formatting must not replace numeric validation or stored numeric values');
});

test('every regular Settings panel ends with a bilingual setup guide', () => {
    const eligiblePanels = [
        'process', 'materials', 'coating', 'processes', 'machining',
        'starting', 'excel', 'cutting-groups', 'backup', 'api',
    ];
    for (const panelName of eligiblePanels) {
        const panelPattern = new RegExp(
            `<section[^>]+data-settings-panel="${panelName}"[\\s\\S]*?<aside class="settings-guide" data-settings-guide="${panelName}">[\\s\\S]*?<\\/section>`,
        );
        assert.match(main, panelPattern, `${panelName} must include its setup guide inside the panel`);
    }
    assert.equal((main.match(/data-settings-guide="/g) || []).length, eligiblePanels.length);
    assert.doesNotMatch(main, /data-settings-guide="(?:license|part-library)"/);
    assert.match(main, /\.settings-guide \{[\s\S]{0,500}border:[\s\S]{0,500}background:/);

    const guideStepKeys = [
        'Process', 'Excel', 'CuttingGroups', 'Materials', 'Coating',
        'Api', 'Processes', 'Machining', 'Starting', 'Backup',
    ];
    for (const prefix of guideStepKeys) {
        for (let step = 1; step <= 3; step += 1) {
            const key = `settingsGuide${prefix}Step${step}`;
            assert.equal((main.match(new RegExp(`${key}:|data-lang-key="${key}"`, 'g')) || []).length, 3,
                `${key} must exist in HTML plus Thai and English translations`);
        }
    }
    assert.match(main, /settingsGuideTitle: "วิธีตั้งค่า"/);
    assert.match(main, /settingsGuideTitle: "How to set up"/);
});

test('Process Pricing summary lists the actual materials in each cutting group', () => {
    assert.match(main, /summaryMaterialsInGroupColumn: "วัสดุในกลุ่ม"/);
    assert.match(main, /summaryMaterialsInGroupColumn: "Materials in group"/);
    assert.match(main, /const materials = Array\.isArray\(group\.materials\) \? group\.materials\.filter\(Boolean\) : \[\]/);
    assert.match(main, /materials\.join\(' · '\)/);
    assert.match(main, /className: 'settings-summary-materials-list'/);
    assert.match(main, /selectedProcessPricingGroupId = groupId;[\s\S]{0,120}renderProcessPricingSummaryTable\(\)/);
});

test('saved Settings tables remain compact and keep the active mobile section visible', () => {
    assert.match(main, /\.settings-summary-scroll \{[\s\S]{0,120}max-height:[\s\S]{0,120}overflow: auto/);
    assert.match(main, /\.settings-summary-table\.is-materials \{\s*min-width: 680px;/);
    assert.match(main, /\.settings-summary-table\.is-process,[\s\S]{0,120}min-width: 0;/);
    assert.match(main, /window\.matchMedia\?\.\('\(max-width: 768px\)'\)\.matches[\s\S]{0,220}scrollIntoView\(\{ block: 'nearest', inline: 'nearest' \}\)/);
});
