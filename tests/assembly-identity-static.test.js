'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const assembly = fs.readFileSync(path.join(ROOT, 'Assembly_File.html'), 'utf8');
const backend = ['server.py', 'step_geometry.py'].map(file => fs.readFileSync(path.join(ROOT, file), 'utf8')).join('\n');

function section(source, startMarker, endMarker) {
    const start = source.indexOf(startMarker);
    assert.notEqual(start, -1, `missing start marker: ${startMarker}`);
    const end = source.indexOf(endMarker, start + startMarker.length);
    assert.notEqual(end, -1, `missing end marker: ${endMarker}`);
    return source.slice(start, end);
}

test('XCAF geometry requests and response matching are product_id first', () => {
    const request = section(
        assembly,
        'async function requestXcafGeometry',
        'async function applyXcafGeometry'
    );
    const apply = section(
        assembly,
        'async function applyXcafGeometry',
        'async function sha256'
    );

    assert.match(request, /form\.append\('part_ids',JSON\.stringify\(requestedIds\)\)/);
    assert.match(
        apply,
        /targetRows\.filter\(\s*(?:r|row)\s*=>\s*!(?:r|row)\.stepProductId\s*\)/,
        'legacy part-number requests must exclude rows that already have immutable IDs'
    );
    assert.match(apply, /const byId=new Map\(/);
    assert.match(
        apply,
        /row\.stepProductId\?byId\.get\(String\(row\.stepProductId\)\):\(named\.length===1\?named\[0\]:null\)/,
        'an ID-bearing row must never fall back to a display-name match'
    );
});

test('duplicate display names never select arbitrary geometry', () => {
    const apply = section(
        assembly,
        'async function applyXcafGeometry',
        'async function sha256'
    );
    const finder = section(
        assembly,
        'function findInventoryProduct',
        'function rebindRowsToCurrentInventory'
    );

    assert.match(backend, /'name_collisions': name_collisions/);
    assert.match(backend, /'has_name_collisions': bool\(name_collisions\)/);
    assert.match(apply, /if\(!byPart\.has\(key\)\) byPart\.set\(key,\[\]\)/);
    assert.match(apply, /byPart\.get\([^;]+\)\|\|\[\]/);
    assert.match(apply, /named\.length===1\?named\[0\]:null/);
    assert.match(apply, /DUPLICATE_STEP_NAME/);
    assert.doesNotMatch(apply, /if\(!g\)\s*return row/);
    assert.match(finder, /return byName\.length===1\?byName\[0\]:null/);
});

test('inventory and geometry verify source fingerprint and XCAF identity version', () => {
    const loadInventory = section(
        assembly,
        'async function loadStepInventory',
        'async function loadStepInventories'
    );
    const apply = section(
        assembly,
        'async function applyXcafGeometry',
        'async function sha256'
    );
    const saveDraft = section(
        assembly,
        'function saveDraft',
        'function updateRow'
    );

    assert.match(loadInventory, /stepSourceFingerprint:out\.source_fingerprint\|\|''/);
    assert.match(loadInventory, /xcafIdentityVersion:out\.identity_version\|\|''/);
    assert.match(apply, /out\.source_fingerprint!==inventoryMeta\.source_fingerprint/);
    assert.match(apply, /out\.identity_version!==inventoryMeta\.identity_version/);
    assert.match(apply, /stepSourceFingerprint:out\.source_fingerprint\|\|g\.source_fingerprint\|\|''/);
    assert.match(apply, /xcafIdentityVersion:out\.identity_version\|\|''/);
    assert.match(saveDraft, /sourceFingerprint:state\.sourceFingerprint\|\|state\.verifiedSourceFingerprint\|\|''/);
    assert.match(saveDraft, /sourceIdentity:state\.sourceIdentity\|\|state\.verifiedSourceIdentity\|\|null/);
    assert.match(saveDraft, /xcafIdentityVersions:/);
    assert.match(saveDraft, /rows:state\.rows/);
    assert.match(saveDraft, /if\(sourceIsReady\(\)\)[\s\S]*lastVerifiedJob/);
});

test('relink blocks a changed STEP manifest from inheriting verified rows', () => {
    const relink = section(
        assembly,
        'async function relinkPdf',
        'async function renderPageJpeg'
    );
    const sourceInvalidation = section(
        assembly,
        'function markSourceFilesChanged',
        "$('stepInput').addEventListener"
    );

    assert.match(assembly, /verifiedSourceIdentity:null/);
    assert.match(sourceInvalidation, /state\.sourceFingerprint=''/);
    assert.doesNotMatch(
        sourceInvalidation,
        /verifiedSourceIdentity\s*=\s*null/,
        'dirtying the current source must retain the last verified manifest for comparison'
    );
    assert.match(
        relink,
        /state\.verifiedSourceIdentity\?\.step\?\.length[\s\S]{0,180}!sameSourceManifest\(identity\.step,state\.verifiedSourceIdentity\.step\)/
    );
    assert.match(relink, /STEP files changed[\s\S]{0,100}run a new STEP \+ PDF analysis/);
});

test('changing a STEP candidate clears geometry and recalculates both identity controls', () => {
    const update = section(
        assembly,
        'function updateRow',
        'async function analyze'
    );
    const handlers = section(
        assembly,
        "$('rowsBody').addEventListener('change'",
        "window.addEventListener('storage'"
    );
    const apply = section(
        assembly,
        'async function applyXcafGeometry',
        'async function sha256'
    );

    assert.match(update, /field==='stepPartNo'\|\|field==='stepCandidateId'/);
    assert.match(update, /next\.sizeMat=''/);
    assert.match(update, /next\.removal=0/);
    assert.match(update, /next\.geometrySource='pending'/);
    assert.match(update, /next\.finishedVolume=null/);
    assert.match(update, /next\.stockVolume=null/);
    assert.match(handlers, /\['stepPartNo','stepCandidateId'\]\.includes\(f\)/);
    assert.match(handlers, /await applyXcafGeometry\(\)/);
    assert.match(apply, /geometrySource:'pending'/);
    assert.match(apply, /geometrySource:named\.length>1\?'ambiguous':'geometry_error'/);
});

test('a restored STEP-only job can verify and relink without a PDF', () => {
    const readiness = section(
        assembly,
        'function updateReady',
        'function normalizePart'
    );
    const relink = section(
        assembly,
        'async function relinkPdf',
        'async function renderPageJpeg'
    );
    const restore = section(
        assembly,
        'function restore',
        'function clearProject'
    );

    assert.match(readiness, /\(hasStep\|\|hasPdf\)&&state\.rows\.length/);
    assert.doesNotMatch(relink, /!state\.pdfFiles\.length\|\|!state\.rows\.length/);
    assert.match(relink, /!state\.rows\.length\|\|\(!state\.stepFiles\.length&&!state\.pdfFiles\.length\)/);
    assert.match(restore, /state\.sourceStatus='restored_unverified'/);
    assert.match(relink, /if\(!state\.pdfFiles\.length\)/);

    const stepOnly = relink.slice(relink.indexOf('if(!state.pdfFiles.length)'));
    const geometryIndex = stepOnly.indexOf('await applyXcafGeometry()');
    const activateIndex = stepOnly.indexOf('activateLinkedSource(identity)');
    assert.ok(geometryIndex >= 0, 'STEP-only relink must rebuild exact geometry');
    assert.ok(activateIndex > geometryIndex, 'source becomes ready only after geometry is rebuilt');
});
