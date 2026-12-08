'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'Part_Library.html'), 'utf8');

test('Part Library UI parses and exposes only the allowlisted bridge contract', () => {
    const script = source.match(/<script>([\s\S]*?)<\/script>/);
    assert.ok(script, 'inline application script should exist');
    assert.doesNotThrow(() => new Function(script[1]));

    for (const method of [
        'listParts', 'getPart', 'savePart', 'archivePart', 'restorePart',
        'backup', 'restoreBackup', 'getImage', 'matchRows', 'getStats', 'getPriceHistory'
    ]) {
        assert.match(source, new RegExp(`['"]${method}['"]`));
    }
    assert.match(source, /window\.partLibraryAPI/);
    assert.match(source, /window\.parent\.partLibraryAPI/);
    assert.match(source, /window\.parent\.location\.origin === window\.location\.origin/);
});

test('browser fallback is read-only and does not persist fake Part records', () => {
    assert.match(source, /demo:\s*true/);
    assert.match(source, /listParts:\s*async \(\) => \(\{ parts: \[\], total: 0/);
    assert.match(source, /data-mutation-control/);
    assert.match(source, /node\.disabled\s*=\s*bridge\.demo/);
    assert.doesNotMatch(source, /localStorage\.setItem\(['"]parts/i);
    assert.doesNotMatch(source, /localStorage\.setItem\(['"]partLibrary/i);
});

test('table and editor cover the requested library fields and image constraints', () => {
    for (const id of [
        'partsBody', 'partCodeInput', 'partNameInput', 'supplierInput',
        'supplierPartInput', 'priceInput', 'imageInput', 'imageGrid'
    ]) {
        assert.match(source, new RegExp(`id="${id}"`));
    }
    assert.match(source, /position:\s*sticky/);
    assert.match(source, /accept="image\/jpeg,image\/png,image\/webp,image\/gif"/);
    assert.match(source, /5 - state\.editorImages\.length/);
    assert.match(source, /state\.editorImages\.length < 1/);
    assert.match(source, /minimumFractionDigits:\s*2/);
    assert.match(source, /maximumFractionDigits:\s*2/);
    assert.match(source, /priceMinor:\s*Math\.round\(price \* 100\)/);
    assert.match(source, /priceSatang:\s*Math\.round\(price \* 100\)/);
    assert.match(source, /q:\s*state\.query/);
    assert.match(source, /includeArchived:\s*state\.status !== 'active'/);
    assert.match(source, /function createImageThumbnail/);
    assert.match(source, /maxDimension = 240/);
    assert.match(source, /canvas\.toDataURL\('image\/webp', \.82\)/);
    assert.match(source, /thumbnailDataUrl:image\.thumbnailDataUrl/);
    assert.match(source, /'thumbnailDataUrl','thumbnail_data_url','thumbnailUrl','thumbnail_url'/);
    assert.match(source, /img\.onerror = async \(\) =>/);
    assert.match(source, /fetchImageSource\(image, size, partId\)/);
    assert.doesNotMatch(source, /if \(!img\.isConnected \|\| !source\) return/);
    assert.match(source, /data-i18n="colDetails">รายละเอียด<\/th>/);
    assert.match(source, /colDetails:'รายละเอียด'/);
    assert.match(source, /colDetails:'Details'/);
    assert.match(source, /data-i18n="supplierPartNo">รายละเอียด<\/span>/);
    assert.match(source, /supplierPartNo:'รายละเอียด'/);
    assert.match(source, /supplierPartNo:'Details'/);
});

test('editor waits for complete detail and stale async responses cannot overwrite edits', () => {
    assert.match(source, /editorLoading:\s*false/);
    assert.match(source, /editorDetailLoaded:\s*false/);
    assert.match(source, /const loadId = \+\+state\.editorLoadId/);
    assert.match(source, /loadId !== state\.editorLoadId/);
    assert.match(source, /detail\.imageCount > detail\.images\.length/);
    assert.match(source, /state\.editorDirty[\s\S]{0,500}mergeEditorImagesWithDetail/);
    assert.match(source, /\$\('partId'\)\.value && !state\.editorDetailLoaded/);
    assert.match(source, /button\.disabled = bridge\.demo \|\| locked \|\| state\.editorPendingImages > 0 \|\| \(existingPart && !state\.editorDetailLoaded\)/);

    const functionSource = source.match(/function mergeEditorImagesWithDetail\([\s\S]*?\n\s*}\n\n\s*function updateEditorControlState/);
    assert.ok(functionSource, 'image merge helper should be extractable');
    const body = functionSource[0].replace(/\n\n\s*function updateEditorControlState$/, '');
    const merge = new Function(`${body}; return mergeEditorImagesWithDetail;`)();
    const result = merge(
        [{ id: 'image-1', sortOrder: 0 }, { clientId: 'new-1', isNew: true }],
        [{ id: 'image-1', name: 'primary' }, { id: 'image-2', name: 'previously unseen' }],
        [],
    );
    assert.deepEqual(result.map((image) => image.id || image.clientId), ['image-1', 'new-1', 'image-2']);
    assert.equal(result[2].name, 'previously unseen');
    assert.deepEqual(merge(result, result, ['image-1']).map((image) => image.id || image.clientId), ['new-1', 'image-2']);
});

test('gallery and bilingual accessible controls are present', () => {
    assert.match(source, /id="lightbox"[^>]*role="dialog"[^>]*aria-modal="true"/);
    assert.match(source, /ArrowLeft/);
    assert.match(source, /ArrowRight/);
    assert.match(source, /event\.key==='Escape'/);
    assert.match(source, /function trapFocus/);
    assert.match(source, /th:\s*\{/);
    assert.match(source, /en:\s*\{/);
    assert.match(source, /window\.addEventListener\(['"]storage['"]/);
});

test('visible price history supports the service envelope and an optional history API', () => {
    assert.match(source, /id="historyDialog"[^>]*role="dialog"[^>]*aria-modal="true"/);
    assert.match(source, /historyAction:'ประวัติ'/);
    assert.match(source, /typeof api\.getPriceHistory === 'function'/);
    assert.match(source, /value\.stats \|\| value/);
    assert.match(source, /value\.part \|\| value\.item \|\| value/);
    assert.match(source, /if \(value\.image\) return imageResultToSource\(value\.image\)/);
    assert.match(source, /imageId:image\.id/);
    assert.match(source, /'images'/);
});

test('successful mutations broadcast a refresh signal to quote workspaces', () => {
    assert.match(source, /function notifyPartLibraryChanged/);
    assert.match(source, /type: 'part-library-changed'/);
    assert.match(source, /window\.parent\.postMessage\(detail, '\*'\)/);
    assert.match(source, /localStorage\.setItem\('cncPartLibrary:changedAt'/);
    for (const action of ['created', 'updated', 'archived', 'restored', 'backup-restored']) {
        assert.match(source, new RegExp(`['"]${action}['"]`));
    }
});
