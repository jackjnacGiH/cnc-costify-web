const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const read = (name) => fs.readFileSync(path.join(ROOT, name), 'utf8');

const pages = {
    main: read('CNC_Costify_AI_V6.html'),
    pdf: read('PDF_JPG_Costify.html'),
    assembly: read('Assembly_File.html'),
};
const electronMain = read('electron/main.js');
const server = read('server.js');
const pythonServer = ['server.py', 'step_geometry.py'].map(read).join('\n');
const mainExcelExport = read('lib/mainExcelExport.js');
const assemblyExport = read('vendor/cnc-assembly-export.js');
const assemblyExportStart = pages.assembly.indexOf('async function exportExcel()');
const assemblyExportEnd = pages.assembly.indexOf('function restore()', assemblyExportStart);
const assemblyExportHandler = pages.assembly.slice(assemblyExportStart, assemblyExportEnd);
const pdfExportStart = pages.pdf.indexOf('const exportToExcel = async () => {');
const pdfExportEnd = pages.pdf.indexOf('// ── totals row', pdfExportStart);
const pdfExportHandler = pages.pdf.slice(pdfExportStart, pdfExportEnd);
const mainExcelSaveStart = pages.main.indexOf("document.getElementById('saveResultsBtn').addEventListener");
const mainExcelSaveEnd = pages.main.indexOf('// Open file button', mainExcelSaveStart);
const mainExcelSaveHandler = pages.main.slice(mainExcelSaveStart, mainExcelSaveEnd);

test('every quoting page loads the shared pricing engine before application code', () => {
    for (const [name, html] of Object.entries(pages)) {
        const engineIndex = html.indexOf('/vendor/cnc-pricing-engine.js');
        assert.notEqual(engineIndex, -1, `${name} must load the shared engine`);

        const nextInlineScript = html.indexOf('<script', engineIndex + 1);
        assert.ok(engineIndex < nextInlineScript, `${name} must load the engine before its pricing script`);
    }
});

test('Main retains explicit high-value approval while PDF/JPG and Multi-Assembly apply it automatically', () => {
    assert.match(pages.main, /highValue(?:Discount)?Approved|highValueDiscountApproval/,
        'Main must retain explicit high-value approval');
    assert.match(pages.pdf, /highValueApproved:\s*!hasManualCnc/,
        'PDF/JPG formula pricing must automatically apply an eligible high-value discount');
    assert.match(pages.pdf, /manualNet:\s*hasManualCnc/,
        'PDF/JPG manual CNC must remain an already-net price');
    assert.doesNotMatch(pages.pdf, /highValueDiscountApproved|approveHighValue/,
        'PDF/JPG must not expose or read a per-row high-value approval control');
    for (const [name, html] of Object.entries(pages)) {
        assert.match(html, /policyVersion|pricingPolicyVersion/,
            `${name} must expose the pricing policy version`);
    }
    assert.match(pages.assembly, /highValueApproved:!manualCncActive/,
        'Multi-Assembly formula pricing must automatically apply an eligible high-value discount');
    assert.doesNotMatch(pages.assembly, /isHighValueApprovalValid|createHighValueApproval/,
        'Multi-Assembly must not restore the separate high-value approval contract');
});

test('PDF/JPG export confirms valid selected rows through the shared review contract', () => {
    assert.ok(pdfExportStart >= 0 && pdfExportEnd > pdfExportStart,
        'the PDF/JPG export handler must be discoverable');
    assert.match(pdfExportHandler, /confirmRowsForExport\(results/);
    assert.match(pdfExportHandler, /\.nextRows/);
    assert.match(pdfExportHandler, /\.exportRows/);
    assert.match(pdfExportHandler, /NO_SELECTION/);
    assert.match(pdfExportHandler, /INVALID_ROWS/);
    assert.match(pages.pdf, /r\.selected !== false/);
    assert.doesNotMatch(pdfExportHandler, /exportResults\.filter\(r => r\.reviewStatus !== 'verified'\)/);
    assert.match(pages.pdf, /cnc-assembly-export\.js/);
    assert.match(pdfExportHandler, /CncAssemblyExport\.buildPdfTable\(exportResults/);
    assert.doesNotMatch(pdfExportHandler,
        /Pricing Snapshot|Pricing Issues|CNC Setup\/Ea|CNC ก่อนลด|ส่วนลด CNC|Coating\/Ea|Surface\/Ea|Wire Cut \/ EDM\/Ea/,
        'internal pricing evidence and per-process columns must stay out of the customer workbook');
});

test('PDF/JPG pending-review control is worded as an action rather than completed state', () => {
    const labels = [...pages.pdf.matchAll(/markReviewed:\s*'([^']+)'/g)].map(match => match[1]);
    assert.equal(labels.length, 2, 'Thai and English review actions must both be present');
    assert.match(labels[0], /ยืนยัน|กด|คลิก/, 'Thai pending action must explicitly ask the user to confirm');
    assert.notEqual(labels[0].trim(), 'ตรวจแล้ว', 'Thai action must not look like an already-completed status');
    assert.match(labels[1], /confirm/i, 'English pending action must explicitly ask the user to confirm');
    assert.doesNotMatch(pages.pdf, />✓ \{t\.markReviewed\}<\/button>/, 'a pending action must not carry a completed-state checkmark');
    assert.doesNotMatch(pages.pdf, /กรุณากด “ตรวจแล้ว” ก่อน Export/, 'export must not instruct users to click an ambiguous completed-state label');
});

test('PDF/JPG export holds a transaction guard while all working controls are disabled', () => {
    assert.match(pages.pdf, /const exportLockRef = useRef\(false\)/);
    assert.match(pages.pdf, /if \(exportLockRef\.current\) return;\s*exportLockRef\.current = true;/);
    assert.match(pages.pdf, /finally \{\s*exportLockRef\.current = false;\s*setExporting\(false\)/);
    assert.match(pages.pdf, /<fieldset disabled=\{exporting\} aria-busy=\{exporting\}/);
    assert.doesNotMatch(pages.pdf, /clearAll[\s\S]{0,350}setExporting\(false\)/, 'Clear All must not release an in-flight export');
});

test('Multi-Assembly recalculates edited prices immediately and exports without confirmation/review gates', () => {
    assert.ok(assemblyExportStart >= 0 && assemblyExportEnd > assemblyExportStart,
        'the Multi-Assembly export handler must be discoverable');
    assert.match(pages.assembly, /function rowIsQuoteReady\(row=\{\}\) \{ return row\.selected&&row\.type!=='ignore'&&row\.pricingValid===true&&sourceIsReady\(\)&&row\.sourceFingerprint===state\.sourceFingerprint&&row\.pricingFingerprint===currentPricingFingerprint\(\); \}/);
    assert.match(pages.assembly, /state\.rows\[i\]=calculate\(next\); saveDraft\(\); render\(\);/,
        'an edited row must recalculate, persist, and render in one action');
    assert.match(pages.assembly, /const selectedTotal=selected\.filter\(row=>row\.pricingValid===true\)\.reduce\(\(sum,row\)=>sum\+\(Number\(row\.total\)\|\|0\),0\)/,
        'the selected total must be derived directly from current calculated rows');
    assert.match(assemblyExportHandler, /if\(!sourceIsReady\(\)\)\{[\s\S]{0,250}return;/);
    assert.match(assemblyExportHandler, /selected\.filter\(r=>r\.pricingValid!==true\)/);
    assert.match(assemblyExportHandler, /selected\.filter\(r=>r\.sourceFingerprint!==state\.sourceFingerprint\)/);
    assert.match(assemblyExportHandler, /selected\.filter\(r=>r\.pricingFingerprint!==currentPricingFingerprint\(\)\)/);
    assert.match(assemblyExportHandler, /state\.rows=state\.rows\.map\(row=>staleIds\.has\(row\.id\)\?calculate\(row\):row\)/);
    assert.doesNotMatch(assemblyExportHandler, /typeConfirmed|reviewIsValid|reviewStatus|quantityMismatchAcknowledged|status!=='verified'/,
        'export must not ask for a second type, row-review, or quantity confirmation');
    assert.doesNotMatch(assemblyExportHandler, /readyOnly/,
        'export must not silently omit selected rows under a legacy ready-only mode');
});

test('Multi-Assembly pricing changes recalculate immediately and unpriceable coating is invalid', () => {
    assert.match(pages.assembly, /aiPricingUpdate=resetReviewForPricingChange/);
    assert.match(pages.assembly, /state\.rows=state\.rows\.map\(row=>calculate\(invalidateRow\(row\)\)\)/);
    assert.match(pages.assembly, /id="bulkTypeSelect"/,
        'one compact menu must support immediate type changes for checked rows');
    assert.match(pages.assembly, /function applyBulkType\s*\(/);
    assert.doesNotMatch(pages.assembly, /applyBulkTypeBtn|id="[^\"]*(?:confirm|approve)[^\"]*"/i,
        'bulk type changes must not reintroduce a redundant apply or confirmation button');
    assert.match(pages.assembly, /state\.rows\[i\]=calculate\(next\); saveDraft\(\); render\(\);/,
        'row-level type and pricing changes must calculate immediately');
    assert.match(pages.assembly, /coating_rate_missing/);
    assert.match(pages.assembly, /coating_unit_unsupported/);
    assert.match(pages.assembly, /coating_density_missing/);
});

test('Multi-Assembly validates and prices the effective production quantity', () => {
    assert.match(pages.assembly, /validateQuantity\(value,\{allowDefault:false\}\)/);
    assert.match(pages.assembly, /const requestedQuoteQty=perAssembly\*orderQty/);
    assert.match(pages.assembly, /const quantity=quantityBasis\(row\), qty=quantity\.quoteQty/);
    assert.match(pages.assembly, /row=\{\.\.\.row,\.\.\.quantity,qty\}/);
    assert.match(assemblyExport, /key: 'qty'[\s\S]{0,180}Effective Qty/);
    assert.doesNotMatch(assemblyExport, /key: 'qtyPerAssembly'|key: 'assemblyOrderQty'/,
        'the customer workbook must show only the effective production quantity');
    assert.match(pages.assembly, /clearImportedPurchasePrice\(row,'qty_changed'\)/,
        'changing assembly order quantity must invalidate an imported supplier price');
});

test('Multi-Assembly MISUMI prices are fingerprinted and CSV/import are strict', () => {
    assert.match(pages.assembly, /function selectedPurchaseRows\(\) \{ return state\.rows\.filter\(row=>row\.selected&&isMisumiRow\(row\)\); \}/);
    assert.match(pages.assembly, /function misumiPriceFingerprint\(row=\{\}\) \{[\s\S]{0,500}quoteQty:quantityBasis\(row\)\.quoteQty[\s\S]{0,500}sourceFile:String\(row\.priceSourceFile\|\|''\)[\s\S]{0,500}sourceRow:String\(row\.priceSourceRow\|\|''\)/);
    assert.match(pages.assembly, /\['misumi_wos','misumi_web'\]\.includes\(row\.priceSource\)&&row\.purchasePriceFingerprint!==misumiPriceFingerprint\(row\)\) pricingIssues\.push\('purchase_price_stale'\)/);
    assert.match(pages.assembly, /const invalid=candidates\.filter\(row=>!exactMisumiPartNo\(row\)\|\|!quantityBasis\(row\)\.quantityValid\);/);
    assert.match(pages.assembly, /if\(invalid\.length\) \{[\s\S]{0,500}return; \}\s*const valid=candidates\.map\(row=>\(\{partNo:exactMisumiPartNo\(row\),qty:quantityBasis\(row\)\.quoteQty\}\)\);/,
        'one invalid selected MISUMI row must block the entire CSV export');
    assert.match(pages.assembly, /const pending=candidates\.filter\(row=>!exactMisumiPartNo\(row\)\|\|!quantityBasis\(row\)\.quantityValid\);/);
    assert.match(pages.assembly, /if\(pending\.length\) \{[\s\S]{0,500}return; \}\s*state\.busy=true/,
        'one invalid selected MISUMI row must block the entire quote import');
    assert.match(pages.assembly, /next\.purchasePriceFingerprint=misumiPriceFingerprint\(next\)/);
    assert.match(pages.assembly, /purchaseBasisChanged&&\['misumi_wos','misumi_web'\]\.includes\(state\.rows\[i\]\.priceSource\)\) next=clearImportedPurchasePrice\(next,'stale'\)/);
});

test('Multi-Assembly stock calculations use the shared round, tube, block, and plate parser result', () => {
    assert.match(pages.assembly, /window\.CncPricing\.parseStock\(row\.sizeMat,requestedShape\)/);
    assert.match(pages.assembly, /if\(parsed\.shape==='round'\)/);
    assert.match(pages.assembly, /if\(parsed\.shape==='tube'\)/);
    assert.match(pages.assembly, /Math\.PI\*\(outer\*\*2-inner\*\*2\)\*length\/4/);
    assert.match(pages.assembly, /shape:parsed\.shape\|\|'block'/,
        'the shared parser shape must survive for block and plate stock');
    assert.match(pages.assembly, /const pd=pricingData\(\), stock=stockMetrics\(row\), d=stock\.dimensions, vol=stock\.volume/);
});

test('Multi-Assembly automatically applies eligible formula discounts while manual CNC remains net', () => {
    assert.match(pages.assembly, /window\.CncPricing\.calculateCncDiscount\(options\)/);
    assert.match(pages.assembly, /highValueApproved:!manualCncActive/);
    assert.match(pages.assembly, /manualNet:manualCncActive/);
    assert.match(pages.assembly, /const cnc=cncDiscount\.netCnc/);
    assert.match(pages.assembly, /cncEffectiveDiscountPercent:Number\(cncDiscount\.effectiveDiscountPercent\)\|\|0/);
    assert.doesNotMatch(pages.assembly, /isHighValueApprovalValid|createHighValueApproval/);
    assert.doesNotMatch(assemblyExport, /key: 'effectiveDiscount'|Effective CNC Discount/,
        'discount audit columns must stay out of the simplified customer workbook');
});

test('Multi-Assembly source identity uses SHA-256 plus XCAF product IDs end to end', () => {
    assert.match(pages.assembly, /crypto\.subtle\.digest\('SHA-256'/);
    assert.match(pages.assembly, /form\.append\('part_ids',JSON\.stringify\(requestedIds\)\)/);
    assert.match(pages.assembly, /inventoryMeta\?\.source_fingerprint&&out\.source_fingerprint!==inventoryMeta\.source_fingerprint/);
    assert.match(pages.assembly, /stepProductId:g\.product_id/);
    assert.match(pages.assembly, /stepSourceFingerprint:out\.source_fingerprint\|\|g\.source_fingerprint/);
    assert.match(pythonServer, /def _xcaf_source_fingerprint\(filepath\):/);
    assert.match(pythonServer, /def _xcaf_product_id\(kind, label_entry, source_fingerprint\):/);
    assert.match(pythonServer, /'product_id': product_id/);
    assert.match(pythonServer, /'source_fingerprint': source_fingerprint/);
    assert.match(pythonServer, /request\.form\.get\('part_ids', ''\)/);
});

test('Multi-Assembly Excel export is the exact 11-column customer layout', () => {
    const columnBlock = assemblyExport.match(/var columns = \[([\s\S]*?)\n        \];/);
    assert.ok(columnBlock, 'the fixed export column definition must be discoverable');
    const keys = [...columnBlock[1].matchAll(/key: '([^']+)'/g)].map(match => match[1]);
    assert.deepEqual(keys, [
        'no', 'partNo', 'jobType', 'material', 'stockSize', 'qty',
        'unitMaterial', 'cncProcessEa', 'priceEa', 'total', 'notes'
    ]);
    assert.match(assemblyExport, /key: 'jobType'[\s\S]{0,180}Job Type/);
    assert.match(assemblyExport, /key: 'cncProcessEa'[\s\S]{0,180}CNC\+Process\/ชิ้น \(บาท\)/);
    assert.match(assemblyExport, /var residualCents = priceCents - materialCents/,
        'CNC+Process must reconcile to the final post-discount price less material');
    assert.match(assemblyExport, /PROCESS_COST_KEYS = \['unitCnc', 'unitSetup', 'unitCoating', 'unitSurface', 'unitWireCut'\]/,
        'the fallback must include net CNC, setup, and every priced process');
    assert.match(assemblyExport, /moneyCents\(row\.unitCoating\)[\s\S]{0,500}moneyCents\(row\.unitSurface\)[\s\S]{0,500}moneyCents\(row\.unitWireCut\)/,
        'priced processes must be summarized in engineering notes');
    assert.match(assemblyExport, /includedProcessText/);
    assert.doesNotMatch(columnBlock[1], /key: 'unitCnc'|key: 'unitSetup'|key: 'unitCoating'|key: 'unitSurface'|key: 'unitWireCut'|key: 'effectiveDiscount'/,
        'setup, per-process, and discount columns must not be exported separately');
    assert.doesNotMatch(assemblyExport, /STEP Product ID|STEP Label Entry|Source Fingerprint|Pricing Fingerprint|Review Fingerprint|XCAF Identity Version/);
    assert.match(pages.assembly, /window\.CncAssemblyExport\.buildTable\(selected/);
});

test('Multi-Assembly drafts checkpoint only verified sources and preserve one-step undo', () => {
    const saveDraftIndex = pages.assembly.indexOf('function saveDraft()');
    const workingDraftIndex = pages.assembly.indexOf("localStorage.setItem('assemblyFile:workingDraft',payload)", saveDraftIndex);
    const sourceGateIndex = pages.assembly.indexOf('if(sourceIsReady())', workingDraftIndex);
    const verifiedCheckpointIndex = pages.assembly.indexOf("localStorage.setItem('assemblyFile:lastVerifiedJob',payload)", sourceGateIndex);
    assert.ok(saveDraftIndex >= 0 && saveDraftIndex < workingDraftIndex,
        'saveDraft must always write a working draft');
    assert.ok(workingDraftIndex < sourceGateIndex && sourceGateIndex < verifiedCheckpointIndex,
        'lastVerifiedJob must only be written after the source-ready gate');
    assert.match(pages.assembly, /readJson\('assemblyFile:lastVerifiedJob',null\)\|\|readJson\('assemblyFile:lastJob',null\)\|\|readJson\('assemblyFile:undoJob',null\)/);
    assert.match(pages.assembly, /const checkpoint=localStorage\.getItem\('assemblyFile:lastVerifiedJob'\)\|\|localStorage\.getItem\('assemblyFile:lastJob'\)\|\|localStorage\.getItem\('assemblyFile:workingDraft'\)/);
    assert.match(pages.assembly, /if\(checkpoint\) localStorage\.setItem\('assemblyFile:undoJob',checkpoint\)/);
    assert.match(pages.assembly, /Assembly undo snapshot failed[\s\S]{0,400}return;/,
        'clear must abort if the undo snapshot cannot be written');
});

test('Main-page high-value approval is cleared before a newly calculated quote', () => {
    const resetIndex = pages.main.indexOf('resetCncDiscountApproval();', pages.main.indexOf('const machiningPrice ='));
    const assignIndex = pages.main.indexOf('originalMachiningPrice =', pages.main.indexOf('const machiningPrice ='));
    assert.ok(resetIndex > 0 && resetIndex < assignIndex);
    assert.match(
        pages.main,
        /if \(resetManualMachiningHours\) resetCncDiscountApproval\(\);/,
        'automatic repricing must preserve the current approval and percentage',
    );
});

test('Main-page high-value approval exposes a safe per-quote percentage input', () => {
    assert.match(pages.main, /id="highValueDiscountPercent"[^>]+value="10"[^>]+min="0"[^>]+max="20"[^>]+step="0\.5"/);
    assert.match(pages.main, /highValuePercent:\s*readMainHighValueDiscountPercent\(\)/);
    assert.match(pages.main, /Math\.min\(MAX_MAIN_HIGH_VALUE_DISCOUNT_PERCENT, Math\.max\(0, parsed\)\)/);
    assert.match(pages.main, /highValueDiscountPercent\.addEventListener\('input',[\s\S]{0,180}updateTotalPriceDisplay\(\)/);
    assert.match(pages.main, /highValueDiscountPercent\.value = String\(DEFAULT_MAIN_HIGH_VALUE_DISCOUNT_PERCENT\)/,
        'a new part calculation must restore the approved 10% default');
    assert.match(pages.main, /highValueDiscountPercentLabel:\s*"ส่วนลด"/);
    assert.match(pages.main, /highValueDiscountPercentLabel:\s*"Discount"/);
});

test('Main-page final-price rounding is reapplied to the latest calculated unit price', () => {
    assert.match(pages.main, /Math\.ceil\(unitPrice \/ 50\) \* 50/);
    assert.doesNotMatch(pages.main, /unitPrice = currentFinalUnitPrice;/);
});

test('tube pricing contract uses OD x ID x length and wall thickness', () => {
    assert.match(pages.pdf, /tube \"ODxIDxL\"/);
    assert.match(pages.pdf, /\(dims\[0\] - dims\[1\]\) \/ 2/);
    assert.match(pages.pdf, /stockShape: resolvedStockShape/);
});

test('PDF/JPG and Multi-Assembly both fold setup and priced processes into CNC+Process', () => {
    assert.match(pdfExportHandler, /CncAssemblyExport\.buildPdfTable\(exportResults/);
    assert.doesNotMatch(pdfExportHandler, /CNC Setup\/Ea|unitSetup[\s\S]{0,120}headers|ค่า Coating\/Ea|ค่า Surface\/Ea/);
    assert.match(assemblyExport, /PROCESS_COST_KEYS = \['unitCnc', 'unitSetup', 'unitCoating', 'unitSurface', 'unitWireCut'\]/);
    assert.match(assemblyExport, /key: 'cncProcessEa'/);
    assert.doesNotMatch(assemblyExport, /key: 'unitSetup'/);
    assert.match(assemblyExport, /function buildPdfTable\(records, options\)/);
});

test('Main Excel uses the same compact customer pricing principle as PDF/JPG and Multi-Assembly', () => {
    assert.ok(mainExcelSaveStart >= 0 && mainExcelSaveEnd > mainExcelSaveStart,
        'the Main Excel save handler must be discoverable');
    assert.match(pages.main, /function calculateMainExcelCncProcessPerPiece\(finalUnitPrice, includedMaterialPerPiece\)/);
    assert.match(pages.main, /Math\.max\(0, finalPriceCents - includedMaterialCents\) \/ 100/,
        'Main CNC+Process must reconcile from the authoritative final price in cents');
    const calculatorSource = pages.main.match(
        /function calculateMainExcelCncProcessPerPiece\(finalUnitPrice, includedMaterialPerPiece\) \{[\s\S]*?\n\s*\}/
    );
    assert.ok(calculatorSource, 'the Main compact-price calculator must be extractable for contract checks');
    const calculateMainExcelCncProcessPerPiece = Function(`return (${calculatorSource[0]})`)();
    assert.equal(calculateMainExcelCncProcessPerPiece(550, 0), 550,
        'Exclude Mat keeps the complete quoted Make price in CNC+Process');
    assert.equal(calculateMainExcelCncProcessPerPiece(650, 100), 550,
        'Include Mat subtracts only the material included in the quoted Make price');
    assert.equal(calculateMainExcelCncProcessPerPiece(949.41, 250), 699.41,
        'the residual remains cent-accurate after final-price rounding');
    assert.match(mainExcelSaveHandler, /const includedMaterialCost = quote\.includedMaterialCost/,
        'excluded material must remain visible but must not be subtracted from the final Make price');
    assert.match(mainExcelSaveHandler, /'Date', 'Workpiece Name', 'Material', 'Stock Mat Size \(mm\)'[\s\S]{0,180}'Material Cost \(THB\)', 'CNC\+Process\/ชิ้น \(THB\)', 'Quantity'[\s\S]{0,120}'Total Price \(THB\)', 'Price Note', 'Condition Note'/);
    assert.doesNotMatch(mainExcelSaveHandler,
        /Material Weight|Coating Cost|Grinding Cost|Wire Cut \/ EDM Cost|CNC Setup Cost|Workpiece Price|CNC Base Before Discount|CNC Pricing Policy Version/,
        'component costs and internal pricing evidence must stay out of the customer workbook');
    assert.doesNotMatch(mainExcelSaveHandler, /getSelectedResultFields\(\)/,
        'Main Excel must always emit the fixed customer schema; result checkboxes are copy-only');
    assert.match(mainExcelExport, /MAIN_COMPACT_EXCEL_HEADER_FILL_ARGB = 'FF227ACB'/);
    assert.match(pythonServer, /_MAIN_COMPACT_EXCEL_HEADER_FILL = 'FF227ACB'/);
    assert.match(pages.main, /resultSelectionHint: "เลือกข้อมูลที่ต้องการคัดลอก"/);
    assert.match(pages.main, /resultSelectionHint: "Choose which results to copy"/);
});

test('both Main Excel writers backfill appended headers in existing workbooks', () => {
    assert.match(electronMain, /appendMainExcelRow\(\{/);
    assert.match(server, /appendMainExcelRow\(\{/);
    assert.match(mainExcelExport, /mappedHeaders\.forEach\(\(header, index\)/);
});

test('PDF Excel grand-total styling cannot select a CNC discount audit column', () => {
    assert.match(server, /const isNumericHeader = h => \/THB\|บาท\|จำนวน\|QTY\|Total\|รวม\|ราคา\|ค่า\|%\|Discount\|ส่วนลด\/i/);
    assert.match(server, /const grandTotalHeaders = new Set\(\[/);
    assert.match(server, /'total\(thb\)'/);
    assert.match(server, /'รวม\(total thb\)'/);
    assert.match(server, /'รวม\(บาท\)'/);
    assert.match(server, /grandTotalHeaders\.has\(normalizeGrandTotalHeader\(h\)\)/);
    assert.doesNotMatch(server, /findIndex\(h => \/\^\(รวม\|Total\)/);
    assert.match(server, /const normalizeExcelCellValue = value => \([\s\S]{0,160}value\.trim\(\) === '' \? null : value/,
        'blank export values must become truly empty Excel cells instead of empty shared strings');
    assert.match(server, /sheet\.addRow\(normalizeExcelRow\(row\)\)/);
    assert.match(server, /sheet\.addRow\(normalizeExcelRow\(totalRow\)\)/);
});

test('manual CNC entries are treated as net prices in PDF/JPG and Multi-Assembly', () => {
    assert.match(pages.pdf, /manualNet:\s*hasManualCnc/);
    assert.match(pages.assembly, /manualNet:\s*manualCncActive/);
    assert.match(assemblyExport, /var residualCents = priceCents - materialCents/);
    assert.doesNotMatch(assemblyExport, /key: 'unitCnc'/,
        'net CNC must be rolled into CNC+Process instead of exported as a separate column');
});

test('desktop quote pages carry the current package release label', () => {
    const [releaseMajor, releaseMinor] = require('../package.json').version.split('.');
    const releaseLabel = `V${releaseMajor}.${Number(releaseMajor) >= 6 ? releaseMinor.padStart(2, '0') : releaseMinor}`;
    for (const [name, html] of Object.entries(pages)) {
        assert.ok(html.includes(releaseLabel), `${name} must show the ${releaseLabel} release label`);
    }
    assert.ok(pages.assembly.includes(`version:'${releaseMajor}.${releaseMinor}'`), 'Multi-Assembly draft schema must match the canonical release version, not the padded display label');
});

test('all workbook mutations share the per-file write queue', () => {
    assert.match(server, /function serializeExcelWrite\(handler\)/);
    assert.match(server, /serializeExcelFileWrite\(filePath/);
    assert.match(electronMain, /serializeExcelFileWrite\(filePath/);
    for (const route of ['save-excel', 'save-excel-pdf', 'remove-functions']) {
        assert.match(server, new RegExp(`app\\.post\\('/api/${route}', _requireLoopbackRequest, serializeExcelWrite\\(`));
    }
    assert.equal((server.match(/writeExcelWorkbookSafely\(workbook, filePath(?:,|\))/g) || []).length, 3);
});

test('local filesystem endpoints reject non-loopback HTTP clients', () => {
    assert.match(server, /function _requireLoopbackRequest\(req, res, next\)/);
    for (const route of ['save-excel', 'save-excel-pdf', 'open-in-explorer', 'open-file', 'remove-functions']) {
        assert.match(
            server,
            new RegExp(`app\\.post\\('/api/${route}', _requireLoopbackRequest,`),
            `${route} must be guarded before it can touch the local filesystem`,
        );
    }

    const start = server.indexOf('function _isLoopbackRequest(req)');
    const end = server.indexOf('// Local-only connector:', start);
    assert.ok(start >= 0 && end > start, 'loopback guard source must be extractable');
    const context = { isTrustedLocalRequest: require('../lib/localRequestSecurity').isTrustedLocalRequest, PORT:5000 };
    require('node:vm').runInNewContext(
        `${server.slice(start, end)}; this.guard = _requireLoopbackRequest;`,
        context,
    );

    const invoke = (remoteAddress) => {
        let status = 200;
        let body = null;
        let nextCalls = 0;
        const res = {
            status(value) { status = value; return this; },
            json(value) { body = value; return value; },
        };
        context.guard({ socket: { remoteAddress }, headers:{host:'localhost:5000'} }, res, () => { nextCalls += 1; });
        return {
            status,
            body: body == null ? null : JSON.parse(JSON.stringify(body)),
            nextCalls,
        };
    };

    for (const address of ['127.0.0.1', '::1', '::ffff:127.0.0.1']) {
        assert.deepEqual(invoke(address), { status: 200, body: null, nextCalls: 1 });
    }
    for (const address of ['192.168.1.25', '10.0.0.8', '::ffff:192.168.1.25', '']) {
        assert.deepEqual(invoke(address), {
            status: 403,
            body: { ok: false, error: 'LOCAL_ONLY' },
            nextCalls: 0,
        });
    }
});
