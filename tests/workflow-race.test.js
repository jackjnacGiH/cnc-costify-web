'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const pdf = read('PDF_JPG_Costify.html');
const assembly = read('Assembly_File.html');
const library = read('Part_Library.html');
function section(source, from, to) {
    const start = source.indexOf(from), end = source.indexOf(to, start + from.length);
    assert.ok(start >= 0 && end > start, from);
    return source.slice(start, end);
}
function deferred() { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; }
const settle = () => new Promise(resolve => setImmediate(resolve));

function batchHarness({initialFiles, initialResults = [], analyze} = {}) {
    let files = initialFiles || [{ id:'A', file:{name:'A.pdf', size:10, type:'application/pdf'}, status:'pending' }];
    let results = initialResults, calls = 0, analyzing = false;
    const callIds = [];
    const response = deferred(), batchRunRef = {current:null};
    const context = vm.createContext({
        files, batchRunRef, exportLockRef:{current:false}, lang:'en',
        previewFileIdsRef:{current:new Set(['A'])}, previewQueueRef:{current:{cancel(){}}},
        URL:{revokeObjectURL(){}}, console,
        setFiles: update => { files = typeof update === 'function' ? update(files) : update; context.files = files; },
        setResults: update => { results = typeof update === 'function' ? update(results) : update; },
        setPdfPreviews(){}, setAnalyzing:value => {analyzing = value;}, setEtaSec(){}, setWorkflowDone(){}, setExportMsg(){},
        window:{api:{validateLicense:async()=>({ok:true,status:'active'})}},
        analyzeFile:async item => { calls++; callIds.push(item.id); if (analyze) return analyze(item, calls); await response.promise; return {fileId:item.id,queueIndex:0}; },
    });
    vm.runInContext(section(pdf,'const startBatchAnalysis = async (mode = \'pending\') => {','// ── export — write')
        + section(pdf,'const removeFile = (id) => {','// ── analyze')
        + ';this.start=startBatchAnalysis;this.remove=removeFile;', context);
    return {context, response, state:()=>({files,results,calls,callIds,analyzing,batchRunRef})};
}
test('PDF batch acquires ownership before asynchronous licensing and does not double charge/analyze', async () => {
    const h = batchHarness();
    const first = h.context.start(), second = h.context.start();
    await settle();
    assert.equal(h.state().calls,1);
    h.response.resolve(); await Promise.all([first, second]);
    assert.equal(h.state().results.length,1);
    assert.equal(h.state().analyzing,false);
    assert.equal(h.state().batchRunRef.current,null);
});
test('removing an in-flight PDF prevents its result from returning to the quote', async () => {
    const h = batchHarness(), run = h.context.start();
    await settle(); h.context.remove('A'); h.response.resolve(); await run;
    assert.equal(h.state().files.length,0);
    assert.equal(h.state().results.length,0);
});
test('failed license/session lookup releases PDF batch ownership for a retry', async () => {
    const h = batchHarness();
    h.context.window.api.validateLicense = async () => ({ok:false});
    h.context.window.webAuth = {getSession:async()=>{throw new Error('session unavailable');}};
    await h.context.start();
    assert.equal(h.state().batchRunRef.current,null);
    assert.equal(h.state().analyzing,false);
});
test('deleting a paid in-flight result still logs the completed usage exactly once', async () => {
    const h = batchHarness(), logs=[];
    h.context.window.api.validateLicense = async () => ({ok:false});
    h.context.window.webAuth = {
        getSession:async()=>({ok:true,session:{token:'TEST-ONLY'}}),
        quotaCheck:async()=>({ok:true,limit:30,allowedCount:1}),
        quotaLog:async payload=>{logs.push(payload);},
    };
    const run=h.context.start();await settle();h.context.remove('A');h.response.resolve();await run;
    assert.equal(logs.length,1);assert.equal(logs[0].fileName,'A.pdf');
    assert.equal(h.state().results.length,0);
});

const queuedFile = (id, status) => ({id, file:{name:`${id}.pdf`,size:10,type:'application/pdf'},status,queueIndex:id.charCodeAt(0)});

test('PDF failed-file retry starts on one explicit click and preserves completed and pending files', async () => {
    const completed = {fileId:'B',queueIndex:66,priceEa:1250,technicalNotesTH:'Engineer approved'};
    const h = batchHarness({
        initialFiles:[queuedFile('A','error'),queuedFile('B','completed'),queuedFile('C','pending'),queuedFile('D','error')],
        initialResults:[completed],
        analyze:async item=>({fileId:item.id,queueIndex:item.queueIndex,priceEa:250}),
    });
    await h.context.start('errors');
    assert.deepEqual(h.state().callIds,['A','D']);
    assert.strictEqual(h.state().results.find(row=>row.fileId==='B'),completed);
    assert.equal(h.state().files.find(file=>file.id==='C').status,'pending');
    assert.equal(h.state().results.length,3);
    assert.equal(h.state().files.find(file=>file.id==='A').errorMessage,'');
});

test('PDF analysis errors do not automatically retry but can be retried without re-uploading', async () => {
    const h = batchHarness({analyze:async(item,count)=>{
        if(count===1) throw new Error('Provider request timed out');
        return {fileId:item.id,queueIndex:item.queueIndex};
    }});
    await h.context.start();
    assert.equal(h.state().calls,1);
    assert.equal(h.state().files[0].status,'error');
    assert.match(h.state().files[0].errorMessage,/timed out/);
    await h.context.start('errors');
    assert.equal(h.state().calls,2);
    assert.equal(h.state().files[0].status,'completed');
    assert.equal(h.state().files[0].errorMessage,'');
    assert.equal(h.state().results.length,1);
});

test('PDF error retry remains single-owner and export-lock protected', async () => {
    const h = batchHarness({initialFiles:[queuedFile('A','error')]});
    h.context.exportLockRef.current=true;
    await h.context.start('errors');
    assert.equal(h.state().calls,0);
    h.context.exportLockRef.current=false;
    const first=h.context.start('errors'),second=h.context.start('errors');
    await settle();assert.equal(h.state().calls,1);
    h.response.resolve();await Promise.all([first,second]);
    assert.equal(h.state().results.length,1);
});

test('deleting an in-flight failed-file retry discards its completed result', async () => {
    const h=batchHarness({initialFiles:[queuedFile('A','error')]});
    const run=h.context.start('errors');await settle();h.context.remove('A');h.response.resolve();await run;
    assert.equal(h.state().files.length,0);assert.equal(h.state().results.length,0);
});

test('PDF failed-file retry checks quota only for failed files and logs completed retry usage once', async () => {
    const h=batchHarness({initialFiles:[queuedFile('A','error'),queuedFile('B','completed'),queuedFile('C','pending'),queuedFile('D','error')]});
    const checks=[],logs=[];
    h.context.window.api.validateLicense=async()=>({ok:false});
    h.context.window.webAuth={
        getSession:async()=>({ok:true,session:{token:'TEST-ONLY'}}),
        quotaCheck:async(count,type)=>{checks.push({count,type});return {ok:true,limit:30,allowedCount:1};},
        quotaLog:async payload=>logs.push(payload),
    };
    const run=h.context.start('errors');await settle();h.response.resolve();await run;
    assert.deepEqual(checks,[{count:2,type:'pdf'}]);
    assert.deepEqual(h.state().callIds,['A']);
    assert.equal(logs.length,1);assert.equal(logs[0].fileName,'A.pdf');
    assert.equal(h.state().files.find(file=>file.id==='C').status,'pending');
    assert.equal(h.state().files.find(file=>file.id==='D').status,'error');
});

test('PDF failed-file retry fails closed when quota cannot be verified', async () => {
    const h=batchHarness({initialFiles:[queuedFile('A','error')]});
    h.context.window.api.validateLicense=async()=>({ok:false});
    h.context.window.webAuth={getSession:async()=>({ok:true,session:{token:'TEST-ONLY'}}),quotaCheck:async()=>({ok:false})};
    await h.context.start('errors');
    assert.equal(h.state().calls,0);assert.equal(h.state().files[0].status,'error');
    assert.equal(h.state().batchRunRef.current,null);assert.equal(h.state().analyzing,false);
});

test('PDF retry control is bilingual and explicitly error-only rather than a layout replacement', () => {
    assert.match(pdf,/retryErrors: \(n\) => `ลองใหม่/);
    assert.match(pdf,/retryErrors: \(n\) => `Retry/);
    assert.match(pdf,/onClick=\{\(\) => startBatchAnalysis\('errors'\)\} disabled=\{analyzing \|\| exporting\}/);
});

function clipboardHarness({native, parentNative, browser, legacy=false}={}) {
    let legacyCalls=0, removed=0;
    const window = {location:{origin:'http://localhost:5000'}, api:native?{copyToClipboard:native}:undefined};
    window.parent = parentNative ? {location:window.location,api:{copyToClipboard:parentNative}} : window;
    const context = vm.createContext({
        window, navigator:{clipboard:browser?{writeText:browser}:undefined},
        document:{activeElement:{focus(){}},body:{appendChild(){}},
            createElement:()=>({style:{},focus(){},select(){},remove(){removed++;}}),
            execCommand:()=>{legacyCalls++;return legacy;}},
    });
    vm.runInContext(section(pdf,'async function writePdfQuoteClipboard(text)','// ─── App'),context);
    return {copy:context.writePdfQuoteClipboard,state:()=>({legacyCalls,removed})};
}
test('PDF clipboard uses native parent bridge when iframe browser permission is denied', async () => {
    const copied=[];
    const h = clipboardHarness({parentNative:async text=>{copied.push(text);return {ok:true};},browser:async()=>{throw new Error('denied');}});
    await h.copy('ชื่อชิ้นงาน: A\nราคา: 1,200 บาท');
    assert.deepEqual(copied,['ชื่อชิ้นงาน: A\nราคา: 1,200 บาท']);
    assert.equal(h.state().legacyCalls,0);
});
test('clipboard rejection falls back and failed legacy copy never reports success', async () => {
    const h = clipboardHarness({native:async()=>({ok:false,error:'native denied'}),browser:async()=>{throw new Error('browser denied');},legacy:true});
    await h.copy('quote'); assert.equal(h.state().legacyCalls,1); assert.equal(h.state().removed,1);
    const failed = clipboardHarness({browser:async()=>{throw new Error('permission denied');}});
    await assert.rejects(failed.copy('quote'),/permission denied/);
    assert.equal(failed.state().removed,1);
});

test('STEP stock validation rejects volume-only false positives and accepts valid axis permutations', () => {
    const context = vm.createContext({window:{CncPricing:require('../vendor/cnc-pricing-engine.js')}});
    vm.runInContext(section(assembly,'function stockMetrics(row={})','function normalizeSupplierPartNo')
        + section(assembly,'function drawingStockDecision(row,sizeMat)','function notesWithAiDrawing'),context);
    const cube = {geometrySource:'step_exact',finishedVolume:1000000,sizeMat:'100x100x100',stepStockSize:'100x100x100',shapeType:'box',stockShape:'block'};
    assert.equal(context.drawingStockDecision(cube,'1x1000x1000').accepted,false);
    assert.equal(context.drawingStockDecision(cube,'101x100x100').accepted,true);
    const plate = {...cube,finishedVolume:10000,stepStockSize:'10x20x100'};
    assert.equal(context.drawingStockDecision(plate,'101x11x21').accepted,true);
    const cylinder = {...cube,shapeType:'cylinder',stockShape:'round',stepStockSize:'20x100',finishedVolume:20000};
    assert.equal(context.drawingStockDecision(cylinder,'10x1000').accepted,false);
    assert.equal(context.drawingStockDecision(cylinder,'21x101').accepted,true);
    const missing = {...cube,stepStockSize:''};
    assert.equal(context.drawingStockDecision(missing,'110x110x110').accepted,false);
});
test('Assembly AI locks other workflow controls before awaiting and rejects re-entry', async () => {
    const wait = deferred(), controls = new Map(), state={busy:false,rows:[{page:1,pdfFileName:'A.pdf',stepPartNo:'A'}],pdfDocs:[{}],pdfBomRows:[{}],aiUsage:{calls:0},stepFiles:[]};
    let calls=0, locked=false;
    const context = vm.createContext({state,currentLang:'en',console,
        $:id=>{if(!controls.has(id))controls.set(id,{disabled:false});return controls.get(id);},
        sourceIsReady:()=>true,setErrorStatus(){},setWorkflowDone(){},exactGeometryCache:()=>new Map(),recoverDrawingLinks:rows=>rows,
        updateReady:()=>{locked=state.busy;},render(){},
        aiMatchUncertainRows:async()=>{calls++;await wait.promise;return{suggested:0};},
        autoSelectSinglePdfCandidates:rows=>({rows}),aiResolveDrawingPageCandidates:async()=>({resolved:0}),
        stampRowsWithActiveSource:rows=>rows,saveDraft(){},setStatus(){},drawingPageCandidates:()=>[],
        markAiMaterialReview:rows=>rows,aiMaterialReviewSummary:()=>'',
    });
    vm.runInContext(section(assembly,'async function runAi()','function csvCell(value)'),context);
    const run=context.runAi(); assert.equal(locked,true); await context.runAi(); assert.equal(calls,1);
    wait.resolve(); await run; assert.equal(state.busy,false);
    for(const name of ['analyze','relinkPdf']) assert.match(assembly,new RegExp(`async function ${name}\\(\\) \\{\\s*if\\(state\\.busy\\) return;`));
});

function libraryHarness() {
    const pending=[],state={editorOpen:true,editorLoadId:1,editorPart:{id:'A'},editorImages:[],editorPendingImages:0};
    const context=vm.createContext({state,crypto:{randomUUID:()=>String(Math.random())},t:x=>x,
        showFieldError(){},showToast(){},updateEditorControlState(){},markEditorDirty(){},
        fileToDataUrl:()=>{const item=deferred();pending.push(item);return item.promise;},
        createImageThumbnail:async()=> 'thumb',$:()=>({value:''}),renderEditorImages(){},clearImageErrorIfValid(){},
    });
    vm.runInContext(section(library,'async function addFiles(fileList)','function fileToDataUrl(file)'),context);
    return{context,state,pending};
}
const image=name=>({name,type:'image/png',size:1});
test('Part image import discards responses belonging to a closed or replaced editor',async()=>{
    const h=libraryHarness(),run=h.context.addFiles([image('A.png')]);
    h.state.editorLoadId++;h.state.editorPart={id:'B'};h.state.editorImages=[];h.state.editorPendingImages=0;
    h.pending[0].resolve('A pixels');await run;
    assert.equal(h.state.editorImages.length,0);assert.equal(h.state.editorPendingImages,0);
});
test('Part image imports reserve pending slots and never exceed five images',async()=>{
    const h=libraryHarness();h.state.editorImages=[{},{},{},{}];
    const first=h.context.addFiles([image('A.png')]),second=h.context.addFiles([image('B.png')]);
    assert.equal(h.pending.length,1);assert.equal(h.state.editorPendingImages,1);
    h.pending[0].resolve('pixels');await Promise.all([first,second]);
    assert.equal(h.state.editorImages.length,5);assert.equal(h.state.editorPendingImages,0);
});
test('all desktop PDF.js document loads explicitly disable evaluator compilation',()=>{
    for(const source of [pdf,assembly]) {
        const loads=[...source.matchAll(/(?:pdfjsLib|pdfLibrary)\.getDocument\(([^;]+?)\)(?:\.promise|;)/g)];
        assert.ok(loads.length);for(const match of loads)assert.match(match[1],/isEvalSupported\s*:\s*false/);
    }
});
