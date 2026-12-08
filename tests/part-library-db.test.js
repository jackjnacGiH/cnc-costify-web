'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const {
  PartLibraryDb,
  getDefaultDatabasePath,
  normalizeExact,
} = require('../lib/partLibraryDb');
const {
  PartLibraryService,
  PART_LIBRARY_CHANNELS,
  registerPartLibraryIpc,
} = require('../electron/partLibraryService');

const ONE_PIXEL_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
);

test('default library path stays under LOCALAPPDATA/CNC Costify AI/part-library', () => {
  const localAppData = path.join('C:', 'Users', 'Example', 'AppData', 'Local');
  assert.equal(
    getDefaultDatabasePath({ LOCALAPPDATA: localAppData }),
    path.join(localAppData, 'CNC Costify AI', 'part-library', 'part-library.db'),
  );
});

function makeTempDir(name) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `cnc-part-library-${name}-`));
}

function removeTempDir(directory) {
  const resolved = path.resolve(directory);
  const tempRoot = `${path.resolve(os.tmpdir())}${path.sep}`;
  assert.ok(resolved.startsWith(tempRoot), `Refusing to delete outside the temp directory: ${resolved}`);
  fs.rmSync(resolved, { recursive: true, force: true });
}

function imagePayload(name = 'part.png') {
  return {
    originalName: name,
    mimeType: 'image/png',
    data: ONE_PIXEL_PNG,
  };
}

test('seeds PKWS2 exactly once with 77.35 THB and the bundled image', (t) => {
  const directory = makeTempDir('seed');
  const databasePath = path.join(directory, 'part-library.db');
  const seedImagePath = path.join(directory, 'pkws2.png');
  fs.writeFileSync(seedImagePath, ONE_PIXEL_PNG);
  const library = new PartLibraryDb({ databasePath, seedImagePath });
  t.after(() => {
    library.close();
    removeTempDir(directory);
  });

  const page = library.listParts();
  assert.equal(page.total, 1);
  assert.equal(page.items[0].partCode, 'PKWS2');
  assert.equal(page.items[0].partName, 'PKWS2');
  assert.equal(page.items[0].priceSatang, 7735);
  assert.equal(page.items[0].price, 77.35);
  assert.equal(page.items[0].supplier, '');
  assert.equal(page.items[0].imageCount, 1);
  assert.match(page.items[0].thumbnailDataUrl, /^data:image\/png;base64,/);

  library.close();
  library._open();
  assert.equal(library.listParts().total, 1);
  assert.equal(library.db.prepare("SELECT value FROM part_library_meta WHERE key = 'seed_pkws2_v1'").get().value, 'seeded');
});

test('stores integer satang, append-only price history, images, archive state, and exact matches', (t) => {
  const directory = makeTempDir('crud');
  const library = new PartLibraryDb({
    databasePath: path.join(directory, 'part-library.db'),
    seedEnabled: false,
  });
  t.after(() => {
    library.close();
    removeTempDir(directory);
  });

  const created = library.createPart({
    partCode: 'ABC-01',
    partName: 'Clamp Standard',
    aliases: ['CLAMP/A'],
    supplier: 'ACME Thailand',
    supplierPartNo: 'SUP-001',
    price: 12.34,
    images: [imagePayload()],
  });
  assert.equal(created.priceSatang, 1234);
  assert.equal(created.price, 12.34);
  assert.equal(created.images.length, 1);
  assert.match(created.images[0].dataUrl, /^data:image\/png;base64,/);

  const supplierMatch = library.lookupOne({ supplier: ' acme  thailand ', supplierPartNo: 'sup-001' });
  assert.equal(supplierMatch.status, 'matched');
  assert.equal(supplierMatch.matchType, 'supplier_part_no');
  assert.equal(supplierMatch.matches[0].partId, created.partId);

  const codeMatch = library.lookupOne({ partCode: ' abc-01 ' });
  assert.equal(codeMatch.status, 'matched');
  assert.equal(codeMatch.matchType, 'part_code');
  assert.equal(library.lookupOne({ partCode: 'ABC01' }).status, 'not_found', 'punctuation must not be removed');
  assert.equal(library.lookupOne({ partCode: 'clamp/a' }).matchType, 'alias');
  assert.equal(library.lookupOne({ partName: 'clamp standard' }).matchType, 'part_name');
  const supplierConflict = library.lookupOne({
    supplier: 'Different Supplier', supplierPartNo: 'SUP-001', partCode: 'ABC-01', partName: 'Clamp Standard',
  });
  assert.equal(supplierConflict.status, 'not_found', 'an explicit supplier identity mismatch must not fall back');
  assert.equal(supplierConflict.matchType, 'supplier_part_no');
  assert.equal(supplierConflict.conflict, true);

  assert.throws(
    () => library.createPart({ partCode: 'USD-NOT-ALLOWED', price: 1, currency: 'USD' }),
    (error) => error && error.code === 'UNSUPPORTED_CURRENCY',
  );

  const updated = library.updatePart(created.partId, { price: 13.25, priceNote: 'Supplier revision' });
  assert.equal(updated.priceSatang, 1325);
  assert.throws(
    () => library.updatePart(created.partId, { price: 20, currency: 'USD' }),
    (error) => error && error.code === 'UNSUPPORTED_CURRENCY',
  );
  assert.equal(library.getPart(created.partId).priceSatang, 1325);
  const history = library.getPriceHistory(created.partId);
  assert.equal(history.total, 2);
  assert.deepEqual(history.items.map((entry) => entry.priceSatang), [1325, 1234]);
  assert.throws(
    () => library.db.prepare('UPDATE part_price_history SET price_satang = 1 WHERE id = ?').run(history.items[0].priceHistoryId),
    /append-only/,
  );

  const withReorderedImages = library.updatePart(created.partId, {
    images: [
      { name: 'new-primary.png', mimeType: 'image/png', data: ONE_PIXEL_PNG },
      { id: created.images[0].imageId, sortOrder: 1 },
    ],
  });
  assert.equal(withReorderedImages.images.length, 2);
  assert.equal(withReorderedImages.images[1].imageId, created.images[0].imageId);
  assert.equal(withReorderedImages.images[1].originalName, 'part.png');

  const foreign = library.createPart({ partCode: 'FOREIGN-IMAGE', price: 1, images: [imagePayload('foreign.png')] });
  assert.throws(() => library.updatePart(created.partId, {
    images: [{ id: foreign.images[0].imageId }],
  }), /not found for this Part/i);
  assert.throws(
    () => library.db.prepare('DELETE FROM part_price_history WHERE id = ?').run(history.items[0].priceHistoryId),
    /append-only/,
  );

  library.archivePart(created.partId);
  assert.equal(library.lookupOne({ partCode: 'ABC-01' }).status, 'not_found');
  assert.equal(library.listParts().total, 1);
  assert.equal(library.listParts({ includeArchived: true }).total, 2);
  library.restorePart(created.partId);
  assert.equal(library.lookupOne({ partCode: 'ABC-01' }).status, 'matched');

  assert.throws(() => library.createPart({ partCode: 'abc-01', price: 1 }), /UNIQUE constraint/i);
  assert.throws(() => library.createPart({
    partCode: 'TOO-MANY-IMAGES',
    images: Array.from({ length: 6 }, (_, index) => imagePayload(`${index}.png`)),
  }), /at most 5 images/i);
});

test('supports paginated search and returns ambiguous exact-name matches without guessing', (t) => {
  const directory = makeTempDir('search');
  const library = new PartLibraryDb({
    databasePath: path.join(directory, 'part-library.db'),
    seedEnabled: false,
  });
  t.after(() => {
    library.close();
    removeTempDir(directory);
  });

  library.createPart({ partCode: 'P-001', partName: 'Shared Name', supplier: 'One', price: 10 });
  library.createPart({ partCode: 'P-002', partName: 'Shared Name', supplier: 'Two', price: 20 });
  library.createPart({ partCode: 'Q-003', partName: 'Different', supplier: 'One', price: 30 });

  const firstPage = library.listParts({ q: 'P-', page: 1, pageSize: 1 });
  assert.equal(firstPage.total, 2);
  assert.equal(firstPage.items.length, 1);
  assert.equal(firstPage.totalPages, 2);
  assert.equal(library.listParts({ supplier: 'one' }).total, 2);
  assert.equal(library.listParts({ query: 'different' }).total, 1);
  const archivedPart = library.lookupOne({ partCode: 'Q-003' }).matches[0];
  library.archivePart(archivedPart.partId);
  assert.equal(library.listParts({ status: 'archived' }).total, 1);
  assert.equal(library.listParts({ status: 'all' }).total, 3);

  const ambiguous = library.lookupOne({ partName: 'shared name' });
  assert.equal(ambiguous.status, 'ambiguous');
  assert.equal(ambiguous.matchType, 'part_name');
  assert.equal(ambiguous.matches.length, 2);
  assert.equal(normalizeExact('  p-001  '), 'P-001');
});

test('creates a single-file backup, validates it, and restores with an automatic pre-restore backup', async (t) => {
  const directory = makeTempDir('backup');
  const databasePath = path.join(directory, 'part-library.db');
  const library = new PartLibraryDb({ databasePath, seedEnabled: false });
  t.after(() => {
    library.close();
    removeTempDir(directory);
  });

  const original = library.createPart({
    partCode: 'SAFE-001',
    partName: 'Backup Part',
    price: 77.35,
    images: [imagePayload()],
  });
  const backupResult = await library.backupTo(path.join(directory, 'portable-backup'));
  assert.ok(backupResult.path.endsWith('.cncparts'));
  assert.ok(fs.existsSync(backupResult.path));
  assert.equal(PartLibraryDb.validateDatabaseFile(backupResult.path).counts.parts, 1);

  library.updatePart(original.partId, { price: 999 });
  library.createPart({ partCode: 'TEMP-002', price: 1 });
  assert.equal(library.listParts().total, 2);

  const restored = await library.restoreFrom(backupResult.path);
  assert.ok(fs.existsSync(restored.preRestoreBackupPath));
  assert.equal(library.listParts().total, 1);
  assert.equal(library.lookupOne({ partCode: 'SAFE-001' }).matches[0].priceSatang, 7735);
  assert.equal(library.lookupOne({ partCode: 'TEMP-002' }).status, 'not_found');

  const corruptPath = path.join(directory, 'corrupt.cncparts');
  fs.writeFileSync(corruptPath, 'not sqlite');
  await assert.rejects(() => library.restoreFrom(corruptPath));
  assert.equal(library.listParts().total, 1, 'failed restore must leave the active database intact');

  const invalidCurrencyPath = path.join(directory, 'unsupported-currency.cncparts');
  fs.copyFileSync(backupResult.path, invalidCurrencyPath);
  const invalidCurrencyDb = new library.Database(invalidCurrencyPath);
  invalidCurrencyDb.prepare("UPDATE part_offers SET currency = 'USD'").run();
  invalidCurrencyDb.close();
  await assert.rejects(() => library.restoreFrom(invalidCurrencyPath), /THB|unsupported currency/i);
  assert.equal(library.lookupOne({ partCode: 'SAFE-001' }).status, 'matched');
});

test('serializes save behind restore and blocks direct mutations during maintenance', async (t) => {
  const directory = makeTempDir('restore-queue');
  const source = new PartLibraryDb({
    databasePath: path.join(directory, 'source.db'),
    seedEnabled: false,
  });
  const target = new PartLibraryDb({
    databasePath: path.join(directory, 'target.db'),
    seedEnabled: false,
  });
  const service = new PartLibraryService({ library: target, seedEnabled: false });
  t.after(() => {
    source.close();
    service.close();
    removeTempDir(directory);
  });

  source.createPart({ partCode: 'RESTORED-BASE', price: 10 });
  const portable = await source.backupTo(path.join(directory, 'restore-source'));
  target.createPart({ partCode: 'REPLACED-OLD', price: 1 });

  let releaseRestore;
  let markRestoreStarted;
  const restoreGate = new Promise((resolve) => { releaseRestore = resolve; });
  const restoreStarted = new Promise((resolve) => { markRestoreStarted = resolve; });
  const originalRestore = target._restoreFromUnlocked.bind(target);
  target._restoreFromUnlocked = async (sourcePath) => {
    markRestoreStarted();
    await restoreGate;
    return originalRestore(sourcePath);
  };

  const restoring = service.restoreBackup({ sourcePath: portable.path });
  await restoreStarted;
  let saveSettled = false;
  const saving = service.savePart({ partCode: 'POST-RESTORE-WRITE', price: 22.5 });
  saving.then(() => { saveSettled = true; }, () => { saveSettled = true; });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(saveSettled, false, 'save must wait until restore has replaced and reopened the database');
  assert.throws(
    () => target.createPart({ partCode: 'UNSAFE-DIRECT-WRITE', price: 1 }),
    (error) => error && error.code === 'PART_LIBRARY_MAINTENANCE',
  );

  releaseRestore();
  await restoring;
  await saving;
  assert.equal(target.lookupOne({ partCode: 'RESTORED-BASE' }).status, 'matched');
  assert.equal(target.lookupOne({ partCode: 'POST-RESTORE-WRITE' }).status, 'matched');
  assert.equal(target.lookupOne({ partCode: 'REPLACED-OLD' }).status, 'not_found');
});

test('registerPartLibraryIpc exposes the agreed safe renderer channels and response shapes', async (t) => {
  const directory = makeTempDir('ipc');
  const handlers = new Map();
  const ipcMain = {
    handle(channel, handler) { handlers.set(channel, handler); },
    removeHandler(channel) { handlers.delete(channel); },
  };
  const service = new PartLibraryService({
    databasePath: path.join(directory, 'part-library.db'),
    seedEnabled: false,
    dialog: null,
  });
  const ownerA = { getURL: () => 'http://localhost:5000/', isDestroyed: () => false };
  const ownerB = { getURL: () => 'http://localhost:5000/', isDestroyed: () => false };
  let currentOwner = ownerA;
  const trustedEvent = (sender = currentOwner, url = 'http://localhost:5000/part-library') => ({
    sender,
    senderFrame: { url },
  });
  const registration = registerPartLibraryIpc({
    ipcMain,
    service,
    getTrustedWebContents: () => currentOwner,
    getTrustedOrigin: () => 'http://localhost:5000',
  });
  t.after(() => {
    registration.unregister();
    removeTempDir(directory);
  });

  for (const channel of [
    PART_LIBRARY_CHANNELS.list,
    PART_LIBRARY_CHANNELS.get,
    PART_LIBRARY_CHANNELS.save,
    PART_LIBRARY_CHANNELS.archive,
    PART_LIBRARY_CHANNELS.restore,
    PART_LIBRARY_CHANNELS.backup,
    PART_LIBRARY_CHANNELS.restoreBackup,
    PART_LIBRARY_CHANNELS.getImage,
    PART_LIBRARY_CHANNELS.matchRows,
    PART_LIBRARY_CHANNELS.stats,
  ]) {
    assert.ok(handlers.has(channel), `missing IPC handler ${channel}`);
  }

  const saved = await handlers.get(PART_LIBRARY_CHANNELS.save)(trustedEvent(), {
    partCode: 'IPC-001',
    partName: 'IPC Part',
    price: 45.67,
  });
  assert.equal(saved.ok, true);
  assert.equal(saved.part.priceSatang, 4567);
  assert.equal(saved.data.partId, saved.part.partId);

  const matched = await handlers.get(PART_LIBRARY_CHANNELS.matchRows)(trustedEvent(), [{ partCode: 'IPC-001' }]);
  assert.equal(matched.ok, true);
  assert.equal(matched.results[0].status, 'matched');
  const stats = await handlers.get(PART_LIBRARY_CHANNELS.stats)(trustedEvent());
  assert.equal(stats.ok, true);
  assert.equal(stats.activeParts, 1);
  assert.equal(Object.prototype.hasOwnProperty.call(stats, 'databasePath'), false);

  const backup = await handlers.get(PART_LIBRARY_CHANNELS.backup)(trustedEvent(), {
    destinationPath: path.join(directory, 'ipc-backup'),
  });
  assert.equal(backup.ok, true);
  assert.equal(Object.prototype.hasOwnProperty.call(backup, 'path'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(backup.backup, 'path'), false);
  const restored = await handlers.get(PART_LIBRARY_CHANNELS.restoreBackup)(trustedEvent(), {
    sourcePath: path.join(directory, 'ipc-backup.cncparts'),
  });
  assert.equal(restored.ok, true);
  assert.equal(Object.prototype.hasOwnProperty.call(restored, 'preRestoreBackupPath'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(restored.stats, 'databasePath'), false);

  const duplicate = await handlers.get(PART_LIBRARY_CHANNELS.save)(trustedEvent(), { partCode: 'ipc-001', price: 1 });
  assert.equal(duplicate.ok, false);
  assert.equal(duplicate.code, 'DUPLICATE_PART_CODE');

  const rejected = await handlers.get(PART_LIBRARY_CHANNELS.list)(trustedEvent(ownerA, 'https://attacker.example/part-library'), {});
  assert.equal(rejected.ok, false);
  assert.equal(rejected.code, 'UNTRUSTED_RENDERER');

  const sameOriginWrongOwner = await handlers.get(PART_LIBRARY_CHANNELS.list)(trustedEvent(ownerB), {});
  assert.equal(sameOriginWrongOwner.ok, false);
  assert.equal(sameOriginWrongOwner.code, 'UNTRUSTED_RENDERER');

  const trusted = await handlers.get(PART_LIBRARY_CHANNELS.list)(trustedEvent(ownerA, 'http://localhost:5000/aey'), {});
  assert.equal(trusted.ok, true);

  currentOwner = ownerB;
  const staleOwner = await handlers.get(PART_LIBRARY_CHANNELS.list)(trustedEvent(ownerA), {});
  assert.equal(staleOwner.ok, false);
  assert.equal(staleOwner.code, 'UNTRUSTED_RENDERER');
  assert.equal((await handlers.get(PART_LIBRARY_CHANNELS.list)(trustedEvent(ownerB), {})).ok, true);
});
