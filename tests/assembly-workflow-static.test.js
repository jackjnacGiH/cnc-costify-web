const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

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

test('effective quote quantity is qty per assembly times the global assembly order quantity', () => {
    const quantity = section('function quantityBasis(row={})', 'function hasQuantityMismatch(row={})');

    assert.match(quantity, /validateQuantity\(value,\{allowDefault:false\}\)/);
    assert.match(quantity, /const perAssembly=.*\.value:1;/);
    assert.match(quantity, /const orderQty=.*\.value:1;/);
    assert.match(quantity, /const requestedQuoteQty=perAssembly\*orderQty;/);
    assert.match(quantity, /const quoteValidation=validate\(requestedQuoteQty\);/);
    assert.match(quantity, /return \{qtyPerAssembly:perAssembly,assemblyOrderQty:orderQty,quoteQty:quoteValidation\.valid\?quoteValidation\.value:1,quantityValid/);

    assert.match(assembly, /const quantity=quantityBasis\(row\), qty=quantity\.quoteQty;\s*row=\{\.\.\.row,\.\.\.quantity,qty\};/);
    assert.match(assembly, /fmt\(r\.qtyPerAssembly\)[\s\S]{0,100}fmt\(state\.assemblyOrderQty\)[\s\S]{0,100}fmt\(r\.qty\)/);
});

test('quote readiness follows live pricing and source state without confirmation gates', () => {
    const readiness = section('function rowIsQuoteReady(row={})', 'function invalidateRow(row={},options={})');
    const exportExcel = section('async function exportExcel()', 'function restore()');

    assert.match(readiness, /row\.selected&&row\.type!=='ignore'&&row\.pricingValid===true&&sourceIsReady\(\)/);
    assert.match(readiness, /row\.sourceFingerprint===state\.sourceFingerprint&&row\.pricingFingerprint===currentPricingFingerprint\(\)/);
    assert.doesNotMatch(readiness, /typeConfirmed|reviewStatus|quantityMismatchAcknowledged/);
    assert.doesNotMatch(exportExcel, /typeConfirmed|reviewStatus|quantityMismatchAcknowledged|typePending|qtyPending|notReady|readyOnly/);

    assert.doesNotMatch(assembly, /function (?:confirmRows|confirmReadyAndExport|markRowReviewed)\s*\(/);
    assert.doesNotMatch(assembly, /id="[^"]*(?:confirm|approve)[^"]*"/i);
    assert.doesNotMatch(assembly, /data-action="[^"]*(?:confirm|approve)[^"]*"/i);
});

test('every row pricing edit recalculates, saves the draft, renders, and updates the live selected total', () => {
    const updateRow = section('function updateRow(id,field,value)', 'async function analyze()');
    const summary = section('function updateSummary()', 'function saveDraft()');
    const handlers = section("$('rowsBody').addEventListener('change'", "window.addEventListener('storage'");

    assert.match(updateRow, /state\.rows\[i\]=calculate\(next\); saveDraft\(\); render\(\);/);
    assert.match(handlers, /updateRow\(tr\.dataset\.id,f,e\.target\.type==='checkbox'\?e\.target\.checked:e\.target\.value\);/);
    assert.match(summary, /const selected=state\.rows\.filter\(r=>r\.selected&&r\.type!=='ignore'\);/);
    assert.match(summary, /const selectedTotal=selected\.filter\(row=>row\.pricingValid===true\)\.reduce\(\(sum,row\)=>sum\+\(Number\(row\.total\)\|\|0\),0\);/);
    assert.match(summary, /\$\('mTotal'\)\.textContent='฿'\+fmtQuoteTotal\(selectedTotal\);/);
    assert.match(summary, /\$\('grandTotal'\)\.textContent='฿'\+fmtQuoteTotal\(selectedTotal\);/);
});

test('direct Excel export blocks stale sources and auto-recalculates stale pricing', () => {
    const exportExcel = section('async function exportExcel()', 'function restore()');

    assert.match(exportExcel, /if\(!sourceIsReady\(\)\)\{[\s\S]*?return;\s*\}/);
    assert.match(exportExcel, /let selected=state\.rows\.filter\(r=>r\.selected&&r\.type!=='ignore'\);/);
    assert.match(exportExcel, /const staleSource=selected\.filter\(r=>r\.sourceFingerprint!==state\.sourceFingerprint\);[\s\S]*?if\(staleSource\.length\)\{[\s\S]*?return;\s*\}/);
    assert.match(exportExcel, /const stalePricing=selected\.filter\(r=>r\.pricingFingerprint!==currentPricingFingerprint\(\)\);/);
    assert.match(exportExcel, /state\.rows=state\.rows\.map\(row=>staleIds\.has\(row\.id\)\?calculate\(row\):row\);/);
    assert.match(exportExcel, /selected=state\.rows\.filter\(r=>r\.selected&&r\.type!=='ignore'\);/);
    assert.match(exportExcel, /const invalid=selected\.filter\(r=>r\.pricingValid!==true\); if\(invalid\.length\)\{[\s\S]*?return;\s*\}/);
    assert.match(exportExcel, /window\.CncAssemblyExport\.buildTable\(selected,/);
    assert.doesNotMatch(exportExcel, /hasQuantityMismatch|quantityMismatchAcknowledged|confirm|approve/i);
});

test('STEP/PDF quantity mismatch remains a warning and never an acknowledgement gate', () => {
    const quantityMeta = section('function quantityMeta(r)', 'function render()');
    const exportExcel = section('async function exportExcel()', 'function restore()');

    assert.match(quantityMeta, /hasQuantityMismatch\(r\)\?[\s\S]{0,300}จำนวนที่แก้ในช่องนี้จะใช้คำนวณทันที/);
    assert.match(quantityMeta, /STEP\/PDF quantity mismatch[\s\S]{0,120}edited quantity is used immediately/);
    assert.doesNotMatch(quantityMeta, /data-field="quantityMismatchAcknowledged"/);
    assert.doesNotMatch(exportExcel, /quantityMismatchAcknowledged|qtyPending/);
});

test('one compact bulk type menu updates every checked row immediately without a confirmation button', () => {
    const typeRules = section("function applyTypeRules(row={},type='')", 'function applyBulkType(type)');
    const bulkType = section('function applyBulkType(type)', 'function updateRow(id,field,value)');
    const updateRow = section('function updateRow(id,field,value)', 'async function analyze()');
    const handlers = section("$('searchInput').addEventListener('input'", "$('rowsBody').addEventListener('input'");

    assert.match(assembly, /id="bulkTypeSelect"/);
    assert.doesNotMatch(assembly, /id="applyBulkTypeBtn"|applyBulkTypeBtn/);
    assert.match(assembly, /bulkTypePlaceholder:'เปลี่ยนประเภท'/);
    assert.match(assembly, /bulkTypePlaceholder:'Change type'/);
    assert.match(typeRules, /ROW_TYPES\.includes\(type\)/);
    assert.match(typeRules, /typeConfirmed:true,manual:true/);
    assert.match(typeRules, /if\(type!=='manufacture'\) \{ next\.manualCnc=''; next\.useMaterialMinimum=false; next\.includeSetupCost=false; \}/);
    assert.match(typeRules, /if\(type==='ignore'\) next\.selected=false;/);
    assert.match(bulkType, /state\.rows\.filter\(row=>row\.selected\)/);
    assert.match(bulkType, /calculate\(invalidateRow\(applyTypeRules\(row,type\)\)\)/);
    assert.match(bulkType, /saveDraft\(\); render\(\);/);
    assert.doesNotMatch(bulkType, /confirm|prompt|approve/i);
    assert.match(handlers, /bulkTypeSelect[\s\S]*?if\(type\)applyBulkType\(type\)/);
    assert.match(assembly, /data-field="type"/);
    assert.match(updateRow, /if\(field==='type'\) next=applyTypeRules\(next,v\);/);
});

test('eligible high-value discount is applied automatically while manual CNC stays net', () => {
    const calculate = section('function calculate(row)', 'function parseStep(text)');

    assert.match(calculate, /const manualCncActive=hasManualCnc\(row\);/);
    assert.match(calculate, /highValueApproved:!manualCncActive,/);
    assert.match(calculate, /manualNet:manualCncActive,/);
    assert.match(calculate, /unitCnc:cnc,/);
    assert.match(calculate, /cncHighValueApproved:Boolean\(cncDiscount\.highValueApproved\)/);
    assert.doesNotMatch(assembly, /data-field="highValueDiscountApproved"|data-action="[^"]*highValue/i);
});

test('draft saves preserve a verified checkpoint and clear-project supports fail-safe undo', () => {
    const saveDraft = section('function saveDraft()', 'function updateRow(id,field,value)');
    const restore = section('function restore()', 'function clearProject()');
    const clearProject = section('function clearProject()', 'function markSourceFilesChanged()');

    assert.match(saveDraft, /localStorage\.setItem\('assemblyFile:workingDraft',payload\);/);
    assert.match(saveDraft, /if\(sourceIsReady\(\)\) \{\s*localStorage\.setItem\('assemblyFile:lastVerifiedJob',payload\);\s*localStorage\.setItem\('assemblyFile:lastJob',payload\);/);
    assert.match(restore, /readJson\('assemblyFile:lastVerifiedJob',null\)\|\|readJson\('assemblyFile:lastJob',null\)\|\|readJson\('assemblyFile:undoJob',null\)/);
    assert.match(restore, /state\.sourceFingerprint='';[\s\S]*?state\.sourceStatus='restored_unverified'/);
    assert.match(restore, /reviewStatus:'auto',status:'review',reviewedAt:'',reviewedBy:'',reviewFingerprint:''/);
    assert.match(restore, /return calculate\(next\);/);

    assert.match(clearProject, /const checkpoint=localStorage\.getItem\('assemblyFile:lastVerifiedJob'\)\|\|localStorage\.getItem\('assemblyFile:lastJob'\)\|\|localStorage\.getItem\('assemblyFile:workingDraft'\);/);
    assert.match(clearProject, /if\(checkpoint\) localStorage\.setItem\('assemblyFile:undoJob',checkpoint\);/);
    const undoIndex = clearProject.indexOf("localStorage.setItem('assemblyFile:undoJob',checkpoint)");
    const clearRowsIndex = clearProject.indexOf('state.rows=[]');
    const removeCheckpointIndex = clearProject.indexOf("localStorage.removeItem('assemblyFile:lastJob')");
    assert.ok(undoIndex > -1 && undoIndex < clearRowsIndex, 'undo checkpoint must be written before in-memory rows are cleared');
    assert.ok(undoIndex < removeCheckpointIndex, 'undo checkpoint must be written before saved checkpoints are removed');
    assert.match(clearProject, /state\.assemblyOrderQty=1/);
    assert.match(clearProject, /localStorage\.setItem\('assemblyFile:orderQty','1'\)/);
});

test('MISUMI prices are fingerprinted by effective quantity and invalidated on quantity changes', () => {
    const fingerprint = section('function misumiPriceFingerprint(row={})', "function clearImportedPurchasePrice(row={},status='')");
    const updateRow = section('function updateRow(id,field,value)', 'async function analyze()');

    assert.match(fingerprint, /quoteQty:quantityBasis\(row\)\.quoteQty/);
    assert.match(assembly, /\['misumi_wos','misumi_web'\]\.includes\(row\.priceSource\)&&row\.purchasePriceFingerprint!==misumiPriceFingerprint\(row\)[\s\S]{0,100}purchase_price_stale/);
    assert.match(updateRow, /const purchaseBasisChanged=\['qtyPerAssembly','supplierPartNo','supplier','stepPartNo','stepCandidateId'\]\.includes\(field\);/);
    assert.match(updateRow, /purchaseBasisChanged&&\['misumi_wos','misumi_web'\]\.includes\(state\.rows\[i\]\.priceSource\)\) next=clearImportedPurchasePrice\(next,'stale'\)/);
    assert.match(assembly, /if\(\['misumi_wos','misumi_web'\]\.includes\(row\.priceSource\)&&quantityBasis\(next\)\.quoteQty!==previousQty\) next=clearImportedPurchasePrice\(next,'qty_changed'\)/);
    assert.match(assembly, /const next=\['misumi_wos','misumi_web'\]\.includes\(row\.priceSource\)\?clearImportedPurchasePrice\(row,'qty_changed'\):row;/);
    assert.match(assembly, /priceQuoteQty:qty,misumiQuoteStatus:'imported'[\s\S]{0,160}purchasePriceFingerprint=misumiPriceFingerprint\(next\)/);
});

test('Excel export delegates to the dedicated table builder without fixed indexes or audit fields', () => {
    const exportExcel = section('async function exportExcel()', 'function restore()');

    assert.match(assembly, /<script src="\/vendor\/cnc-assembly-export\.js"><\/script>/);
    assert.match(exportExcel, /window\.CncAssemblyExport\?\.buildTable/);
    assert.match(exportExcel, /window\.CncAssemblyExport\.buildTable\(selected,\{language:currentLang,wireProcessLabel,surfaceProcessLabel\}\)/);
    assert.match(exportExcel, /const \{headers,rows\}=exportTable;/);
    assert.doesNotMatch(exportExcel, /totalRow\[(?:16|17)\]|new Array\(headers\.length\)/);
    assert.doesNotMatch(exportExcel, /Source Fingerprint|Pricing Fingerprint|STEP Product ID|XCAF Identity Version/);
});

test('every asynchronous busy exit renders the final unlocked state', () => {
    assert.match(assembly, /finally \{ state\.busy=false; updateReady\(\); render\(\); \}/, 'analysis must render after releasing busy');
    assert.match(assembly, /finally \{ state\.busy=false; render\(\); updateReady\(\); \}/, 'relink/geometry must render after releasing busy');
    assert.match(assembly, /if\(!targets\.length\)\{[\s\S]*?setStatus\(message,aiCompleted\?100:0\); return; \}/, 'AI no-target exit must return through the shared finally block');
    assert.match(assembly, /finally \{ state\.busy=false; \$\('aiBtn'\)\.disabled=false; render\(\); updateReady\(\); \}/, 'AI completion must render after releasing busy');
    assert.match(assembly, /finally \{\s*state\.busy=false; \$\('misumiQuoteInput'\)\.value=''; render\(\); updateReady\(\);\s*\}/, 'MISUMI import must render after releasing busy');
    assert.match(assembly, /finally\s*\{(?:if\(stepExportController===controller\)stepExportController=null;)?state\.exporting=false;state\.busy=false;render\(\);\}/, 'Excel export must render after releasing both locks and its own preview controller');
});

test('AI workflow step completes after a successful AI call even when no new values are applied', () => {
    const runAi = section('async function runAi()', 'function csvCell(value)');

    assert.match(runAi, /const aiCallsBefore=Number\(state\.aiUsage\?\.calls\)\|\|0/);
    assert.match(runAi, /const aiCompleted=Number\(state\.aiUsage\?\.calls\|\|0\)>aiCallsBefore\|\|!!\(matchResult\.suggested\|\|pageResult\.resolved\|\|extractedCount\)/);
    assert.match(runAi, /if\(aiCompleted\)setWorkflowDone\(4,true\)/);
    assert.match(runAi, /const aiCompleted=Number\(state\.aiUsage\?\.calls\|\|0\)>aiCallsBefore\|\|!!\(done\|\|extractedCount\|\|matchResult\.suggested\|\|pageResult\.resolved\)/);
});
