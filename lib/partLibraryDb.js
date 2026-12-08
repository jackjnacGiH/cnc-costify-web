'use strict';

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const SCHEMA_VERSION = 1;
const BACKUP_EXTENSION = '.cncparts';
const DEFAULT_SEED_IMAGE_PATH = path.join(__dirname, '..', 'assets', 'part-library', 'pkws2.png');
const MAX_IMAGES_PER_PART = 5;
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_THUMBNAIL_BYTES = 2 * 1024 * 1024;
const MAX_BACKUP_BYTES = 2 * 1024 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);

function nowIso() {
  return new Date().toISOString();
}

function normalizeExact(value) {
  return String(value ?? '')
    .normalize('NFKC')
    .trim()
    .replace(/\s+/g, ' ')
    .toLocaleUpperCase('en-US');
}

function cleanText(value, maxLength = 500) {
  const result = String(value ?? '').normalize('NFKC').trim();
  if (result.length > maxLength) throw new Error(`Text exceeds ${maxLength} characters`);
  return result;
}

function cleanCurrency(value) {
  const currency = cleanText(value || 'THB', 3).toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) throw new Error('Currency must be a 3-letter code');
  if (currency !== 'THB') {
    const error = new Error('Part Library V1 supports THB currency only');
    error.code = 'UNSUPPORTED_CURRENCY';
    throw error;
  }
  return currency;
}

function cleanEffectiveDate(value, fallback = nowIso()) {
  const raw = cleanText(value || fallback, 50);
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw);
  if (!match) throw new Error('Effective date must use YYYY-MM-DD');
  const canonical = `${match[1]}-${match[2]}-${match[3]}`;
  const parsed = new Date(`${canonical}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== canonical) {
    throw new Error('Effective date is invalid');
  }
  return canonical;
}

function toPriceSatang(payload, fallback = null) {
  if (payload && Object.prototype.hasOwnProperty.call(payload, 'priceSatang')) {
    const value = Number(payload.priceSatang);
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new Error('priceSatang must be a non-negative integer');
    }
    return value;
  }
  if (payload && (Object.prototype.hasOwnProperty.call(payload, 'priceMinor')
    || Object.prototype.hasOwnProperty.call(payload, 'currentPriceMinor'))) {
    const value = Number(Object.prototype.hasOwnProperty.call(payload, 'priceMinor')
      ? payload.priceMinor
      : payload.currentPriceMinor);
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new Error('priceMinor must be a non-negative integer');
    }
    return value;
  }
  if (payload && Object.prototype.hasOwnProperty.call(payload, 'price')) {
    const value = Number(payload.price);
    if (!Number.isFinite(value) || value < 0) throw new Error('price must be non-negative');
    const satang = Math.round(value * 100);
    if (!Number.isSafeInteger(satang)) throw new Error('price is too large');
    return satang;
  }
  return fallback;
}

function priceFromSatang(priceSatang) {
  return Number.isSafeInteger(priceSatang) ? priceSatang / 100 : null;
}

function getDefaultPartLibraryRoot(env = process.env) {
  const localAppData = env.LOCALAPPDATA
    || path.join(os.homedir(), 'AppData', 'Local');
  return path.join(localAppData, 'CNC Costify AI', 'part-library');
}

function getDefaultDatabasePath(env = process.env) {
  return path.join(getDefaultPartLibraryRoot(env), 'part-library.db');
}

function ensureBackupExtension(filePath) {
  const rawPath = String(filePath || '').trim();
  if (!rawPath) throw new Error('A backup file path is required');
  const resolved = path.resolve(rawPath);
  if (!resolved || resolved === path.parse(resolved).root) throw new Error('A backup file path is required');
  return resolved.toLowerCase().endsWith(BACKUP_EXTENSION)
    ? resolved
    : `${resolved}${BACKUP_EXTENSION}`;
}

function parseImageDataUrl(dataUrl, maxBytes, label = 'image') {
  if (typeof dataUrl !== 'string') throw new Error(`${label} must be a data URL`);
  const match = /^data:(image\/(?:png|jpeg|webp|gif));base64,([a-z0-9+/=\r\n]+)$/i.exec(dataUrl.trim());
  if (!match) throw new Error(`${label} must be a PNG, JPEG, WebP, or GIF data URL`);
  const mimeType = match[1].toLowerCase();
  const base64 = match[2].replace(/\s/g, '');
  const buffer = Buffer.from(base64, 'base64');
  if (!buffer.length) throw new Error(`${label} is empty`);
  if (buffer.length > maxBytes) throw new Error(`${label} exceeds ${Math.floor(maxBytes / 1024 / 1024)} MB`);
  validateImageMagic(buffer, mimeType, label);
  return { mimeType, buffer };
}

function validateImageMagic(buffer, mimeType, label = 'image') {
  let valid = false;
  if (mimeType === 'image/png') {
    valid = buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  } else if (mimeType === 'image/jpeg') {
    valid = buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  } else if (mimeType === 'image/gif') {
    const header = buffer.subarray(0, 6).toString('ascii');
    valid = header === 'GIF87a' || header === 'GIF89a';
  } else if (mimeType === 'image/webp') {
    valid = buffer.length >= 12
      && buffer.subarray(0, 4).toString('ascii') === 'RIFF'
      && buffer.subarray(8, 12).toString('ascii') === 'WEBP';
  }
  if (!valid) throw new Error(`${label} content does not match ${mimeType}`);
}

function normalizeImageInput(image, index) {
  if (!image || typeof image !== 'object') throw new Error(`Image ${index + 1} is invalid`);
  let mimeType = cleanText(image.mimeType || '', 50).toLowerCase();
  let imageBuffer;
  if (Buffer.isBuffer(image.data)) {
    if (!ALLOWED_IMAGE_TYPES.has(mimeType)) throw new Error(`Image ${index + 1} has an unsupported type`);
    if (!image.data.length || image.data.length > MAX_IMAGE_BYTES) throw new Error(`Image ${index + 1} has an invalid size`);
    imageBuffer = Buffer.from(image.data);
    validateImageMagic(imageBuffer, mimeType, `Image ${index + 1}`);
  } else {
    const parsed = parseImageDataUrl(image.dataUrl, MAX_IMAGE_BYTES, `Image ${index + 1}`);
    mimeType = parsed.mimeType;
    imageBuffer = parsed.buffer;
  }

  let thumbnailBuffer = imageBuffer;
  let thumbnailMimeType = mimeType;
  if (Buffer.isBuffer(image.thumbnailData)) {
    thumbnailMimeType = cleanText(image.thumbnailMimeType || mimeType, 50).toLowerCase();
    if (!ALLOWED_IMAGE_TYPES.has(thumbnailMimeType) || !image.thumbnailData.length || image.thumbnailData.length > MAX_IMAGE_BYTES) {
      throw new Error(`Thumbnail ${index + 1} has an invalid type or size`);
    }
    thumbnailBuffer = Buffer.from(image.thumbnailData);
    validateImageMagic(thumbnailBuffer, thumbnailMimeType, `Thumbnail ${index + 1}`);
  } else if (image.thumbnailDataUrl) {
    const parsed = parseImageDataUrl(image.thumbnailDataUrl, MAX_THUMBNAIL_BYTES, `Thumbnail ${index + 1}`);
    thumbnailMimeType = parsed.mimeType;
    thumbnailBuffer = parsed.buffer;
  }

  return {
    id: cleanText(image.imageId || image.id || crypto.randomUUID(), 100),
    originalName: cleanText(image.originalName || image.name || `part-image-${index + 1}`, 255),
    mimeType,
    imageBuffer,
    thumbnailMimeType,
    thumbnailBuffer,
    sha256: crypto.createHash('sha256').update(imageBuffer).digest('hex'),
    sortOrder: index + 1,
  };
}

function normalizeImages(images) {
  if (images == null) return [];
  if (!Array.isArray(images)) throw new Error('images must be an array');
  if (images.length > MAX_IMAGES_PER_PART) throw new Error(`A part can have at most ${MAX_IMAGES_PER_PART} images`);
  return images.map(normalizeImageInput);
}

function bufferToDataUrl(buffer, mimeType) {
  if (!Buffer.isBuffer(buffer) || !buffer.length) return null;
  return `data:${mimeType};base64,${buffer.toString('base64')}`;
}

function sqliteRowsChanged(result) {
  return Number(result && result.changes) || 0;
}

class PartLibraryDb {
  constructor(options = {}) {
    this.Database = options.Database || require('better-sqlite3');
    this.databasePath = path.resolve(options.databasePath || getDefaultDatabasePath(options.env));
    this.rootDir = path.dirname(this.databasePath);
    this.seedImagePath = options.seedImagePath === undefined ? DEFAULT_SEED_IMAGE_PATH : options.seedImagePath;
    this.seedEnabled = options.seedEnabled !== false;
    this.db = null;
    this._backupBusy = false;
    this._operationTail = Promise.resolve();
    this._maintenancePending = 0;
    this._serializedCallbackActive = false;
    this._open();
  }

  _open({ seed = this.seedEnabled } = {}) {
    fs.mkdirSync(this.rootDir, { recursive: true });
    this.db = new this.Database(this.databasePath);
    this.db.pragma('foreign_keys = ON');
    this.db.pragma('busy_timeout = 5000');
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('synchronous = NORMAL');
    this._migrate();
    if (seed) this._seedIfEmpty();
  }

  _migrate() {
    const currentVersion = Number(this.db.pragma('user_version', { simple: true })) || 0;
    if (currentVersion > SCHEMA_VERSION) {
      throw new Error(`Part library schema ${currentVersion} is newer than this application supports`);
    }
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS part_library_meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS suppliers (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        normalized_name TEXT NOT NULL UNIQUE,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        archived_at TEXT
      );

      CREATE TABLE IF NOT EXISTS parts (
        id TEXT PRIMARY KEY,
        part_code TEXT NOT NULL,
        normalized_part_code TEXT NOT NULL UNIQUE,
        part_name TEXT NOT NULL,
        normalized_part_name TEXT NOT NULL,
        notes TEXT NOT NULL DEFAULT '',
        revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        archived_at TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_parts_name ON parts(normalized_part_name);
      CREATE INDEX IF NOT EXISTS idx_parts_archived ON parts(archived_at);

      CREATE TABLE IF NOT EXISTS part_aliases (
        id TEXT PRIMARY KEY,
        part_id TEXT NOT NULL REFERENCES parts(id) ON DELETE CASCADE,
        alias TEXT NOT NULL,
        normalized_alias TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE(part_id, normalized_alias)
      );

      CREATE INDEX IF NOT EXISTS idx_part_alias_exact ON part_aliases(normalized_alias);

      CREATE TABLE IF NOT EXISTS part_offers (
        id TEXT PRIMARY KEY,
        part_id TEXT NOT NULL REFERENCES parts(id) ON DELETE CASCADE,
        supplier_id TEXT REFERENCES suppliers(id),
        supplier_part_no TEXT NOT NULL DEFAULT '',
        normalized_supplier_part_no TEXT NOT NULL DEFAULT '',
        current_price_satang INTEGER CHECK (current_price_satang IS NULL OR current_price_satang >= 0),
        currency TEXT NOT NULL DEFAULT 'THB',
        is_preferred INTEGER NOT NULL DEFAULT 0 CHECK (is_preferred IN (0, 1)),
        source TEXT NOT NULL DEFAULT 'manual',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        archived_at TEXT
      );

      CREATE UNIQUE INDEX IF NOT EXISTS idx_part_one_preferred_offer
        ON part_offers(part_id) WHERE is_preferred = 1 AND archived_at IS NULL;
      CREATE INDEX IF NOT EXISTS idx_offer_supplier_part
        ON part_offers(supplier_id, normalized_supplier_part_no);

      CREATE TABLE IF NOT EXISTS part_price_history (
        id TEXT PRIMARY KEY,
        part_id TEXT NOT NULL REFERENCES parts(id) ON DELETE RESTRICT,
        offer_id TEXT REFERENCES part_offers(id) ON DELETE SET NULL,
        supplier_id TEXT REFERENCES suppliers(id) ON DELETE SET NULL,
        supplier_name_snapshot TEXT NOT NULL DEFAULT '',
        supplier_part_no_snapshot TEXT NOT NULL DEFAULT '',
        price_satang INTEGER NOT NULL CHECK (price_satang >= 0),
        currency TEXT NOT NULL DEFAULT 'THB',
        source TEXT NOT NULL DEFAULT 'manual',
        note TEXT NOT NULL DEFAULT '',
        effective_at TEXT NOT NULL,
        recorded_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_price_history_part_time
        ON part_price_history(part_id, recorded_at DESC);

      CREATE TRIGGER IF NOT EXISTS trg_part_price_history_no_update
      BEFORE UPDATE ON part_price_history
      BEGIN
        SELECT RAISE(ABORT, 'part_price_history is append-only');
      END;

      CREATE TRIGGER IF NOT EXISTS trg_part_price_history_no_delete
      BEFORE DELETE ON part_price_history
      BEGIN
        SELECT RAISE(ABORT, 'part_price_history is append-only');
      END;

      CREATE TABLE IF NOT EXISTS part_images (
        id TEXT PRIMARY KEY,
        part_id TEXT NOT NULL REFERENCES parts(id) ON DELETE CASCADE,
        sort_order INTEGER NOT NULL CHECK (sort_order BETWEEN 1 AND 5),
        original_name TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        image_blob BLOB NOT NULL,
        thumbnail_mime_type TEXT NOT NULL,
        thumbnail_blob BLOB NOT NULL,
        sha256 TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE(part_id, sort_order)
      );

      CREATE TRIGGER IF NOT EXISTS trg_part_images_max_five
      BEFORE INSERT ON part_images
      WHEN (SELECT COUNT(*) FROM part_images WHERE part_id = NEW.part_id) >= 5
      BEGIN
        SELECT RAISE(ABORT, 'a part can have at most 5 images');
      END;
    `);
    const historyColumns = new Set(this.db.pragma('table_info(part_price_history)').map((column) => column.name));
    if (!historyColumns.has('effective_at')) {
      this.db.exec("ALTER TABLE part_price_history ADD COLUMN effective_at TEXT NOT NULL DEFAULT ''");
    }
    this.db.prepare(`
      INSERT INTO part_library_meta(key, value) VALUES ('schema_version', ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value
    `).run(String(SCHEMA_VERSION));
    this.db.pragma(`user_version = ${SCHEMA_VERSION}`);
  }

  _seedIfEmpty() {
    const count = this.db.prepare('SELECT COUNT(*) AS count FROM parts').get().count;
    const seedMarker = this.db.prepare("SELECT value FROM part_library_meta WHERE key = 'seed_pkws2_v1'").get();
    if (seedMarker) return;
    if (count !== 0) {
      this.db.prepare("INSERT INTO part_library_meta(key, value) VALUES ('seed_pkws2_v1', 'skipped_nonempty')").run();
      return;
    }
    const images = [];
    if (this.seedImagePath && fs.existsSync(this.seedImagePath)) {
      const data = fs.readFileSync(this.seedImagePath);
      images.push({
        originalName: path.basename(this.seedImagePath),
        mimeType: 'image/png',
        data,
      });
    }
    this.createPart({
      partCode: 'PKWS2',
      partName: 'PKWS2',
      priceSatang: 7735,
      supplier: '',
      supplierPartNo: 'PKWS2',
      currency: 'THB',
      source: 'seed',
      images,
    });
    this.db.prepare("INSERT INTO part_library_meta(key, value) VALUES ('seed_pkws2_v1', 'seeded')").run();
  }

  _ensureOpen() {
    if (!this.db || !this.db.open) throw new Error('Part library is closed');
  }

  _assertMutationAllowed() {
    if (this._maintenancePending > 0 && !this._serializedCallbackActive) {
      const error = new Error('Part Library backup or restore is in progress');
      error.code = 'PART_LIBRARY_MAINTENANCE';
      throw error;
    }
  }

  runSerialized(operation, { maintenance = false } = {}) {
    if (typeof operation !== 'function') return Promise.reject(new TypeError('operation must be a function'));
    if (maintenance) this._maintenancePending += 1;
    const execute = async () => {
      try {
        let value;
        this._serializedCallbackActive = true;
        try {
          value = operation();
        } finally {
          this._serializedCallbackActive = false;
        }
        return await value;
      } finally {
        if (maintenance) this._maintenancePending = Math.max(0, this._maintenancePending - 1);
      }
    };
    const result = this._operationTail.then(execute, execute);
    this._operationTail = result.then(() => undefined, () => undefined);
    return result;
  }

  close() {
    if (this.db && this.db.open) {
      try { this.db.pragma('wal_checkpoint(TRUNCATE)'); } catch (_) { /* best effort */ }
      this.db.close();
    }
    this.db = null;
  }

  _ensureSupplier(name) {
    const supplierName = cleanText(name || '', 250);
    if (!supplierName) return null;
    const normalized = normalizeExact(supplierName);
    let supplier = this.db.prepare('SELECT * FROM suppliers WHERE normalized_name = ?').get(normalized);
    if (supplier) {
      if (supplier.archived_at) {
        this.db.prepare('UPDATE suppliers SET archived_at = NULL, updated_at = ? WHERE id = ?').run(nowIso(), supplier.id);
      }
      return supplier.id;
    }
    const id = crypto.randomUUID();
    const timestamp = nowIso();
    this.db.prepare(`
      INSERT INTO suppliers(id, name, normalized_name, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(id, supplierName, normalized, timestamp, timestamp);
    return id;
  }

  _replaceAliases(partId, aliases) {
    if (!Array.isArray(aliases)) throw new Error('aliases must be an array');
    if (aliases.length > 50) throw new Error('A part can have at most 50 aliases');
    this.db.prepare('DELETE FROM part_aliases WHERE part_id = ?').run(partId);
    const insert = this.db.prepare(`
      INSERT OR IGNORE INTO part_aliases(id, part_id, alias, normalized_alias, created_at)
      VALUES (?, ?, ?, ?, ?)
    `);
    for (const value of aliases) {
      const alias = cleanText(value, 250);
      const normalized = normalizeExact(alias);
      if (!normalized) continue;
      insert.run(crypto.randomUUID(), partId, alias, normalized, nowIso());
    }
  }

  _replaceImages(partId, images) {
    const normalizedImages = normalizeImages(images);
    this.db.prepare('DELETE FROM part_images WHERE part_id = ?').run(partId);
    const insert = this.db.prepare(`
      INSERT INTO part_images(
        id, part_id, sort_order, original_name, mime_type, image_blob,
        thumbnail_mime_type, thumbnail_blob, sha256, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    normalizedImages.forEach((image) => {
      insert.run(
        image.id,
        partId,
        image.sortOrder,
        image.originalName,
        image.mimeType,
        image.imageBuffer,
        image.thumbnailMimeType,
        image.thumbnailBuffer,
        image.sha256,
        nowIso(),
      );
    });
  }

  _resolveImagesForUpdate(partId, images, removedImageIds = []) {
    if (!Array.isArray(images)) throw new Error('images must be an array');
    if (images.length > MAX_IMAGES_PER_PART) throw new Error(`A part can have at most ${MAX_IMAGES_PER_PART} images`);
    if (!Array.isArray(removedImageIds)) throw new Error('removedImageIds must be an array');
    const removed = new Set(removedImageIds.map((id) => cleanText(id, 100)).filter(Boolean));
    for (const imageId of removed) {
      const referenced = this.db.prepare('SELECT part_id FROM part_images WHERE id = ?').get(imageId);
      if (referenced && referenced.part_id !== partId) {
        throw new Error('An image reference belongs to another Part');
      }
    }
    const seen = new Set();
    return images.flatMap((image, index) => {
      if (!image || typeof image !== 'object') throw new Error(`Image ${index + 1} is invalid`);
      if (image.dataUrl || Buffer.isBuffer(image.data)) {
        return [{ ...image, originalName: image.originalName || image.name }];
      }
      const imageId = cleanText(image.imageId || image.id || '', 100);
      if (!imageId) throw new Error(`Image ${index + 1} requires data or an existing image ID`);
      if (removed.has(imageId)) return [];
      if (seen.has(imageId)) throw new Error('The same image cannot be used twice');
      seen.add(imageId);
      const row = this.db.prepare(`
        SELECT id, original_name, mime_type, image_blob, thumbnail_mime_type, thumbnail_blob
        FROM part_images WHERE id = ? AND part_id = ?
      `).get(imageId, partId);
      if (!row) throw new Error('Image reference was not found for this Part');
      return [{
        imageId: row.id,
        originalName: row.original_name,
        mimeType: row.mime_type,
        data: row.image_blob,
        thumbnailMimeType: row.thumbnail_mime_type,
        thumbnailData: row.thumbnail_blob,
      }];
    });
  }

  _insertPreferredOffer(partId, payload, timestamp) {
    const hasPrice = Object.prototype.hasOwnProperty.call(payload, 'price')
      || Object.prototype.hasOwnProperty.call(payload, 'priceSatang')
      || Object.prototype.hasOwnProperty.call(payload, 'priceMinor')
      || Object.prototype.hasOwnProperty.call(payload, 'currentPriceMinor');
    const supplier = cleanText(payload.supplier || '', 250);
    const supplierPartNo = cleanText(payload.supplierPartNo || '', 250);
    if (!hasPrice && !supplier && !supplierPartNo) return null;
    const priceSatang = toPriceSatang(payload, null);
    const currency = cleanCurrency(payload.currency || 'THB');
    const source = cleanText(payload.source || 'manual', 50) || 'manual';
    const supplierId = this._ensureSupplier(supplier);
    const offerId = crypto.randomUUID();
    this.db.prepare(`
      INSERT INTO part_offers(
        id, part_id, supplier_id, supplier_part_no, normalized_supplier_part_no,
        current_price_satang, currency, is_preferred, source, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
    `).run(
      offerId,
      partId,
      supplierId,
      supplierPartNo,
      normalizeExact(supplierPartNo),
      priceSatang,
      currency,
      source,
      timestamp,
      timestamp,
    );
    if (priceSatang != null) {
      this._appendPriceHistory({
        partId,
        offerId,
        supplierId,
        supplierName: supplier,
        supplierPartNo,
        priceSatang,
        currency,
        source,
        note: payload.priceNote,
        effectiveAt: payload.effectiveAt || payload.effectiveDate,
        timestamp,
      });
    }
    return offerId;
  }

  _appendPriceHistory(entry) {
    const id = crypto.randomUUID();
    this.db.prepare(`
      INSERT INTO part_price_history(
        id, part_id, offer_id, supplier_id, supplier_name_snapshot,
        supplier_part_no_snapshot, price_satang, currency, source, note, effective_at, recorded_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      entry.partId,
      entry.offerId || null,
      entry.supplierId || null,
      cleanText(entry.supplierName || '', 250),
      cleanText(entry.supplierPartNo || '', 250),
      entry.priceSatang,
      cleanCurrency(entry.currency),
      cleanText(entry.source || 'manual', 50) || 'manual',
      cleanText(entry.note || '', 1000),
      cleanEffectiveDate(entry.effectiveAt || entry.effectiveDate, entry.timestamp || nowIso()),
      entry.timestamp || nowIso(),
    );
    return id;
  }

  createPart(payload = {}) {
    this._ensureOpen();
    this._assertMutationAllowed();
    if (Object.prototype.hasOwnProperty.call(payload, 'currency')) cleanCurrency(payload.currency);
    const partCode = cleanText(payload.partCode || payload.code, 250);
    if (!partCode) throw new Error('Part Code is required');
    const partName = cleanText(payload.partName || payload.name || partCode, 500) || partCode;
    const normalizedImages = normalizeImages(payload.images || []);
    const aliases = payload.aliases || [];
    const transaction = this.db.transaction(() => {
      const id = cleanText(payload.partId || payload.id || crypto.randomUUID(), 100);
      const timestamp = nowIso();
      this.db.prepare(`
        INSERT INTO parts(
          id, part_code, normalized_part_code, part_name, normalized_part_name,
          notes, revision, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)
      `).run(
        id,
        partCode,
        normalizeExact(partCode),
        partName,
        normalizeExact(partName),
        cleanText(payload.notes || '', 5000),
        timestamp,
        timestamp,
      );
      this._replaceAliases(id, aliases);
      this._replaceImages(id, normalizedImages.map((image) => ({
        imageId: image.id,
        originalName: image.originalName,
        mimeType: image.mimeType,
        data: image.imageBuffer,
        thumbnailMimeType: image.thumbnailMimeType,
        thumbnailData: image.thumbnailBuffer,
      })));
      this._insertPreferredOffer(id, payload, timestamp);
      return id;
    });
    const id = transaction();
    return this.getPart(id);
  }

  _getPreferredOfferRow(partId) {
    return this.db.prepare(`
      SELECT o.*, COALESCE(s.name, '') AS supplier, COALESCE(s.normalized_name, '') AS normalized_supplier,
             (SELECT h.effective_at FROM part_price_history h
              WHERE h.part_id = o.part_id ORDER BY h.recorded_at DESC, h.rowid DESC LIMIT 1) AS latest_effective_at
      FROM part_offers o
      LEFT JOIN suppliers s ON s.id = o.supplier_id
      WHERE o.part_id = ? AND o.is_preferred = 1 AND o.archived_at IS NULL
      LIMIT 1
    `).get(partId) || null;
  }

  updatePart(partId, payload = {}) {
    this._ensureOpen();
    this._assertMutationAllowed();
    if (Object.prototype.hasOwnProperty.call(payload, 'currency')) cleanCurrency(payload.currency);
    const id = cleanText(partId, 100);
    const existing = this.db.prepare('SELECT * FROM parts WHERE id = ?').get(id);
    if (!existing) throw new Error('Part not found');
    const resolvedImages = Object.prototype.hasOwnProperty.call(payload, 'images')
      ? this._resolveImagesForUpdate(id, payload.images, payload.removedImageIds || [])
      : null;

    const transaction = this.db.transaction(() => {
      const timestamp = nowIso();
      const partCode = Object.prototype.hasOwnProperty.call(payload, 'partCode')
        ? cleanText(payload.partCode, 250)
        : existing.part_code;
      if (!partCode) throw new Error('Part Code is required');
      const partName = Object.prototype.hasOwnProperty.call(payload, 'partName')
        ? (cleanText(payload.partName, 500) || partCode)
        : existing.part_name;
      const notes = Object.prototype.hasOwnProperty.call(payload, 'notes')
        ? cleanText(payload.notes || '', 5000)
        : existing.notes;
      this.db.prepare(`
        UPDATE parts
        SET part_code = ?, normalized_part_code = ?, part_name = ?, normalized_part_name = ?,
            notes = ?, revision = revision + 1, updated_at = ?
        WHERE id = ?
      `).run(partCode, normalizeExact(partCode), partName, normalizeExact(partName), notes, timestamp, id);

      if (Object.prototype.hasOwnProperty.call(payload, 'aliases')) this._replaceAliases(id, payload.aliases);
      if (resolvedImages) this._replaceImages(id, resolvedImages);

      const offerFieldsPresent = [
        'price', 'priceSatang', 'priceMinor', 'currentPriceMinor', 'supplier', 'supplierPartNo',
        'currency', 'source', 'priceNote', 'effectiveAt', 'effectiveDate',
      ].some((key) => Object.prototype.hasOwnProperty.call(payload, key));
      if (offerFieldsPresent) {
        const existingOffer = this._getPreferredOfferRow(id);
        if (!existingOffer) {
          this._insertPreferredOffer(id, payload, timestamp);
        } else {
          const supplier = Object.prototype.hasOwnProperty.call(payload, 'supplier')
            ? cleanText(payload.supplier || '', 250)
            : existingOffer.supplier;
          const supplierPartNo = Object.prototype.hasOwnProperty.call(payload, 'supplierPartNo')
            ? cleanText(payload.supplierPartNo || '', 250)
            : existingOffer.supplier_part_no;
          const priceSatang = toPriceSatang(payload, existingOffer.current_price_satang);
          const currency = Object.prototype.hasOwnProperty.call(payload, 'currency')
            ? cleanCurrency(payload.currency)
            : cleanCurrency(existingOffer.currency);
          const source = Object.prototype.hasOwnProperty.call(payload, 'source')
            ? (cleanText(payload.source || 'manual', 50) || 'manual')
            : existingOffer.source;
          const supplierId = this._ensureSupplier(supplier);
          this.db.prepare(`
            UPDATE part_offers
            SET supplier_id = ?, supplier_part_no = ?, normalized_supplier_part_no = ?,
                current_price_satang = ?, currency = ?, source = ?, updated_at = ?
            WHERE id = ?
          `).run(
            supplierId,
            supplierPartNo,
            normalizeExact(supplierPartNo),
            priceSatang,
            currency,
            source,
            timestamp,
            existingOffer.id,
          );
          const changedSnapshot = priceSatang != null && (
            priceSatang !== existingOffer.current_price_satang
            || supplier !== existingOffer.supplier
            || supplierPartNo !== existingOffer.supplier_part_no
            || currency !== existingOffer.currency
            || ((Object.prototype.hasOwnProperty.call(payload, 'effectiveAt')
              || Object.prototype.hasOwnProperty.call(payload, 'effectiveDate'))
              && cleanEffectiveDate(payload.effectiveAt || payload.effectiveDate, timestamp) !== existingOffer.latest_effective_at)
          );
          if (changedSnapshot) {
            this._appendPriceHistory({
              partId: id,
              offerId: existingOffer.id,
              supplierId,
              supplierName: supplier,
              supplierPartNo,
              priceSatang,
              currency,
              source,
              note: payload.priceNote,
              effectiveAt: payload.effectiveAt || payload.effectiveDate,
              timestamp,
            });
          }
        }
      }
    });
    transaction();
    return this.getPart(id);
  }

  archivePart(partId) {
    this._ensureOpen();
    this._assertMutationAllowed();
    const timestamp = nowIso();
    const result = this.db.prepare(`
      UPDATE parts SET archived_at = ?, updated_at = ?, revision = revision + 1
      WHERE id = ? AND archived_at IS NULL
    `).run(timestamp, timestamp, cleanText(partId, 100));
    if (!sqliteRowsChanged(result)) throw new Error('Active part not found');
    return this.getPart(partId, { includeArchived: true });
  }

  restorePart(partId) {
    this._ensureOpen();
    this._assertMutationAllowed();
    const timestamp = nowIso();
    const result = this.db.prepare(`
      UPDATE parts SET archived_at = NULL, updated_at = ?, revision = revision + 1
      WHERE id = ? AND archived_at IS NOT NULL
    `).run(timestamp, cleanText(partId, 100));
    if (!sqliteRowsChanged(result)) throw new Error('Archived part not found');
    return this.getPart(partId, { includeArchived: true });
  }

  _summaryRows(whereSql, params, orderLimitSql = '') {
    return this.db.prepare(`
      SELECT
        p.id, p.part_code, p.part_name, p.notes, p.revision, p.created_at,
        p.updated_at, p.archived_at,
        o.id AS offer_id, o.current_price_satang, o.currency, o.supplier_part_no,
        o.updated_at AS offer_updated_at,
        COALESCE(s.name, '') AS supplier,
        (SELECT h.id FROM part_price_history h WHERE h.part_id = p.id ORDER BY h.recorded_at DESC, h.rowid DESC LIMIT 1) AS latest_price_history_id,
        (SELECT h.effective_at FROM part_price_history h WHERE h.part_id = p.id ORDER BY h.recorded_at DESC, h.rowid DESC LIMIT 1) AS latest_price_effective_at,
        (SELECT i.id FROM part_images i WHERE i.part_id = p.id ORDER BY i.sort_order LIMIT 1) AS primary_image_id,
        (SELECT COUNT(*) FROM part_images i WHERE i.part_id = p.id) AS image_count
      FROM parts p
      LEFT JOIN part_offers o
        ON o.part_id = p.id AND o.is_preferred = 1 AND o.archived_at IS NULL
      LEFT JOIN suppliers s ON s.id = o.supplier_id
      ${whereSql}
      ${orderLimitSql}
    `).all(...params);
  }

  _getThumbnail(imageId) {
    if (!imageId) return null;
    const row = this.db.prepare(`
      SELECT thumbnail_mime_type, thumbnail_blob FROM part_images WHERE id = ?
    `).get(imageId);
    return row ? bufferToDataUrl(row.thumbnail_blob, row.thumbnail_mime_type) : null;
  }

  _mapSummary(row, { withThumbnail = true } = {}) {
    const thumbnailDataUrl = withThumbnail ? this._getThumbnail(row.primary_image_id) : undefined;
    return {
      partId: row.id,
      partCode: row.part_code,
      partName: row.part_name,
      notes: row.notes,
      version: row.revision,
      supplier: row.supplier || '',
      supplierPartNo: row.supplier_part_no || '',
      priceSatang: Number.isSafeInteger(row.current_price_satang) ? row.current_price_satang : null,
      price: priceFromSatang(row.current_price_satang),
      currency: row.currency || 'THB',
      latestPriceHistoryId: row.latest_price_history_id || null,
      primaryImageId: row.primary_image_id || null,
      imageCount: Number(row.image_count) || 0,
      thumbnailDataUrl,
      thumbnailUrl: thumbnailDataUrl,
      effectiveAt: row.latest_price_effective_at || null,
      createdAt: row.created_at,
      updatedAt: row.offer_updated_at || row.updated_at,
      archivedAt: row.archived_at || null,
      archived: Boolean(row.archived_at),
    };
  }

  listParts(options = {}) {
    this._ensureOpen();
    const page = Math.max(1, Number.parseInt(options.page, 10) || 1);
    const pageSize = Math.min(100, Math.max(1, Number.parseInt(options.pageSize, 10) || 25));
    const includeArchived = options.includeArchived === true;
    const q = normalizeExact(options.q || options.query || options.search || '');
    const supplier = normalizeExact(options.supplier || '');
    const status = cleanText(options.status || '', 20).toLowerCase();
    const where = [];
    const params = [];
    if (status === 'archived') where.push('p.archived_at IS NOT NULL');
    else if (status !== 'all' && !includeArchived) where.push('p.archived_at IS NULL');
    if (q) {
      where.push(`(
        p.normalized_part_code LIKE ? ESCAPE '\\'
        OR p.normalized_part_name LIKE ? ESCAPE '\\'
        OR EXISTS (
          SELECT 1 FROM part_aliases a
          WHERE a.part_id = p.id AND a.normalized_alias LIKE ? ESCAPE '\\'
        )
        OR o.normalized_supplier_part_no LIKE ? ESCAPE '\\'
      )`);
      const pattern = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
      params.push(pattern, pattern, pattern, pattern);
    }
    if (supplier) {
      where.push(`COALESCE(s.normalized_name, '') LIKE ? ESCAPE '\\'`);
      params.push(`%${supplier.replace(/[\\%_]/g, '\\$&')}%`);
    }
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const countRow = this.db.prepare(`
      SELECT COUNT(DISTINCT p.id) AS count
      FROM parts p
      LEFT JOIN part_offers o ON o.part_id = p.id AND o.is_preferred = 1 AND o.archived_at IS NULL
      LEFT JOIN suppliers s ON s.id = o.supplier_id
      ${whereSql}
    `).get(...params);
    const rows = this._summaryRows(
      whereSql,
      [...params, pageSize, (page - 1) * pageSize],
      'ORDER BY (p.archived_at IS NOT NULL), p.updated_at DESC, p.part_code COLLATE NOCASE LIMIT ? OFFSET ?',
    );
    const total = Number(countRow.count) || 0;
    return {
      items: rows.map((row) => this._mapSummary(row)),
      page,
      pageSize,
      total,
      totalPages: total ? Math.ceil(total / pageSize) : 0,
    };
  }

  getPart(partId, options = {}) {
    this._ensureOpen();
    const id = cleanText(partId, 100);
    const where = options.includeArchived ? 'WHERE p.id = ?' : 'WHERE p.id = ? AND p.archived_at IS NULL';
    const rows = this._summaryRows(where, [id]);
    if (!rows.length) throw new Error('Part not found');
    const part = this._mapSummary(rows[0], { withThumbnail: false });
    part.aliases = this.db.prepare(`
      SELECT id AS aliasId, alias FROM part_aliases WHERE part_id = ? ORDER BY alias COLLATE NOCASE
    `).all(id);
    part.images = this.db.prepare(`
      SELECT id, sort_order, original_name, mime_type, image_blob,
             thumbnail_mime_type, thumbnail_blob, sha256, created_at
      FROM part_images WHERE part_id = ? ORDER BY sort_order
    `).all(id).map((image) => ({
      imageId: image.id,
      sortOrder: image.sort_order,
      originalName: image.original_name,
      mimeType: image.mime_type,
      sha256: image.sha256,
      isPrimary: image.sort_order === 1,
      dataUrl: bufferToDataUrl(image.image_blob, image.mime_type),
      thumbnailDataUrl: bufferToDataUrl(image.thumbnail_blob, image.thumbnail_mime_type),
      createdAt: image.created_at,
    }));
    const history = this.getPriceHistory(id, { page: 1, pageSize: 100 });
    part.history = history.items;
    part.priceHistory = history.items;
    return part;
  }

  getImage({ partId, imageId, thumbnail = false } = {}) {
    this._ensureOpen();
    const row = this.db.prepare(`
      SELECT id, part_id, sort_order, original_name, mime_type, image_blob,
             thumbnail_mime_type, thumbnail_blob, sha256, created_at
      FROM part_images WHERE id = ? AND part_id = ?
    `).get(cleanText(imageId, 100), cleanText(partId, 100));
    if (!row) throw new Error('Image not found');
    const mimeType = thumbnail ? row.thumbnail_mime_type : row.mime_type;
    const buffer = thumbnail ? row.thumbnail_blob : row.image_blob;
    return {
      imageId: row.id,
      partId: row.part_id,
      sortOrder: row.sort_order,
      originalName: row.original_name,
      mimeType,
      sha256: row.sha256,
      dataUrl: bufferToDataUrl(buffer, mimeType),
      thumbnail,
      createdAt: row.created_at,
    };
  }

  getPriceHistory(partId, options = {}) {
    this._ensureOpen();
    const id = cleanText(partId, 100);
    const page = Math.max(1, Number.parseInt(options.page, 10) || 1);
    const pageSize = Math.min(100, Math.max(1, Number.parseInt(options.pageSize, 10) || 25));
    const total = this.db.prepare('SELECT COUNT(*) AS count FROM part_price_history WHERE part_id = ?').get(id).count;
    const rows = this.db.prepare(`
      SELECT id, supplier_name_snapshot, supplier_part_no_snapshot, price_satang,
             currency, source, note, effective_at, recorded_at
      FROM part_price_history WHERE part_id = ?
      ORDER BY recorded_at DESC, rowid DESC LIMIT ? OFFSET ?
    `).all(id, pageSize, (page - 1) * pageSize);
    return {
      items: rows.map((row) => ({
        priceHistoryId: row.id,
        supplier: row.supplier_name_snapshot,
        supplierPartNo: row.supplier_part_no_snapshot,
        priceSatang: row.price_satang,
        price: priceFromSatang(row.price_satang),
        currency: row.currency,
        source: row.source,
        note: row.note,
        effectiveAt: row.effective_at,
        recordedAt: row.recorded_at,
      })),
      page,
      pageSize,
      total,
      totalPages: total ? Math.ceil(total / pageSize) : 0,
    };
  }

  _lookupCandidates(item) {
    const supplier = normalizeExact(item.supplier || '');
    const supplierPartNo = normalizeExact(item.supplierPartNo || '');
    const partCode = normalizeExact(item.partCode || item.code || '');
    const partName = normalizeExact(item.partName || item.name || '');
    let rows = [];
    let matchType = null;

    if (supplier && supplierPartNo) {
      rows = this._summaryRows(`
        WHERE p.archived_at IS NULL
          AND s.normalized_name = ?
          AND o.normalized_supplier_part_no = ?
      `, [supplier, supplierPartNo]);
      matchType = 'supplier_part_no';
      const uniqueRows = [...new Map(rows.map((row) => [row.id, row])).values()];
      return { matchType, rows: uniqueRows, conflict: uniqueRows.length === 0 };
    }
    if (!rows.length && partCode) {
      rows = this._summaryRows('WHERE p.archived_at IS NULL AND p.normalized_part_code = ?', [partCode]);
      if (rows.length) matchType = 'part_code';
    }
    if (!rows.length && partCode) {
      rows = this._summaryRows(`
        WHERE p.archived_at IS NULL
          AND EXISTS (SELECT 1 FROM part_aliases a WHERE a.part_id = p.id AND a.normalized_alias = ?)
      `, [partCode]);
      if (rows.length) matchType = 'alias';
    }
    if (!rows.length && partName) {
      rows = this._summaryRows('WHERE p.archived_at IS NULL AND p.normalized_part_name = ?', [partName]);
      if (rows.length) matchType = 'part_name';
    }
    const uniqueRows = [...new Map(rows.map((row) => [row.id, row])).values()];
    return { matchType, rows: uniqueRows, conflict: false };
  }

  lookupBatch(items) {
    this._ensureOpen();
    if (!Array.isArray(items)) throw new Error('items must be an array');
    if (items.length > 500) throw new Error('A lookup batch can contain at most 500 rows');
    const results = items.map((item, inputIndex) => {
      const safeItem = item && typeof item === 'object' ? item : {};
      const { matchType, rows, conflict } = this._lookupCandidates(safeItem);
      const matches = rows.map((row) => this._mapSummary(row, { withThumbnail: false }));
      return {
        inputIndex,
        status: matches.length === 1 ? 'matched' : (matches.length > 1 ? 'ambiguous' : 'not_found'),
        matchType,
        conflict: conflict === true,
        matches,
      };
    });
    return { results };
  }

  lookupOne(item) {
    return this.lookupBatch([item]).results[0];
  }

  getStats() {
    this._ensureOpen();
    const parts = this.db.prepare(`
      SELECT COUNT(*) AS total,
             SUM(CASE WHEN archived_at IS NULL THEN 1 ELSE 0 END) AS active
      FROM parts
    `).get();
    const images = this.db.prepare('SELECT COUNT(*) AS count FROM part_images').get().count;
    const prices = this.db.prepare('SELECT COUNT(*) AS count FROM part_price_history').get().count;
    const supplierRows = this.db.prepare(`
      SELECT name FROM suppliers WHERE archived_at IS NULL ORDER BY name COLLATE NOCASE
    `).all();
    const latest = this.db.prepare('SELECT MAX(updated_at) AS value FROM parts').get().value;
    return {
      parts: Number(parts.total) || 0,
      activeParts: Number(parts.active) || 0,
      images: Number(images) || 0,
      imageCount: Number(images) || 0,
      supplierCount: supplierRows.length,
      suppliers: supplierRows.map((row) => row.name),
      lastUpdatedAt: latest || null,
      priceHistoryEntries: Number(prices) || 0,
      schemaVersion: SCHEMA_VERSION,
      databasePath: this.databasePath,
    };
  }

  static validateDatabaseFile(filePath, options = {}) {
    const resolved = path.resolve(String(filePath || ''));
    const stat = fs.statSync(resolved);
    if (!stat.isFile()) throw new Error('Backup is not a file');
    if (stat.size <= 0 || stat.size > (options.maxBytes || MAX_BACKUP_BYTES)) throw new Error('Backup file size is invalid');
    const Database = options.Database || require('better-sqlite3');
    const db = new Database(resolved, { readonly: true, fileMustExist: true });
    try {
      db.pragma('foreign_keys = ON');
      const quickCheck = db.pragma('quick_check', { simple: true });
      if (quickCheck !== 'ok') throw new Error(`SQLite integrity check failed: ${quickCheck}`);
      const requiredTables = [
        'part_library_meta', 'parts', 'part_aliases', 'suppliers',
        'part_offers', 'part_price_history', 'part_images',
      ];
      const existing = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((row) => row.name));
      const missing = requiredTables.filter((name) => !existing.has(name));
      if (missing.length) throw new Error(`Backup is missing tables: ${missing.join(', ')}`);
      const schemaRow = db.prepare("SELECT value FROM part_library_meta WHERE key = 'schema_version'").get();
      const schemaVersion = Number(schemaRow && schemaRow.value);
      if (!Number.isInteger(schemaVersion) || schemaVersion < 1 || schemaVersion > SCHEMA_VERSION) {
        throw new Error(`Unsupported part library schema version: ${schemaVersion || 'unknown'}`);
      }
      const foreignKeyErrors = db.pragma('foreign_key_check');
      if (foreignKeyErrors.length) throw new Error('Backup contains broken references');
      const tooManyImages = db.prepare(`
        SELECT part_id FROM part_images GROUP BY part_id HAVING COUNT(*) > 5 LIMIT 1
      `).get();
      if (tooManyImages) throw new Error('Backup contains more than 5 images for a part');
      for (const image of db.prepare(`
        SELECT mime_type, image_blob, thumbnail_mime_type, thumbnail_blob FROM part_images
      `).iterate()) {
        if (!ALLOWED_IMAGE_TYPES.has(image.mime_type)
          || !ALLOWED_IMAGE_TYPES.has(image.thumbnail_mime_type)
          || !Buffer.isBuffer(image.image_blob)
          || image.image_blob.length < 1
          || image.image_blob.length > MAX_IMAGE_BYTES
          || !Buffer.isBuffer(image.thumbnail_blob)
          || image.thumbnail_blob.length < 1
          || image.thumbnail_blob.length > MAX_IMAGE_BYTES) {
          throw new Error('Backup contains invalid image data');
        }
        validateImageMagic(image.image_blob, image.mime_type, 'Backup image');
        validateImageMagic(image.thumbnail_blob, image.thumbnail_mime_type, 'Backup thumbnail');
      }
      const invalidPrices = db.prepare(`
        SELECT id FROM part_price_history
        WHERE typeof(price_satang) != 'integer' OR price_satang < 0 LIMIT 1
      `).get();
      if (invalidPrices) throw new Error('Backup contains an invalid price');
      const invalidCurrency = db.prepare(`
        SELECT id FROM part_offers WHERE UPPER(TRIM(currency)) != 'THB'
        UNION ALL
        SELECT id FROM part_price_history WHERE UPPER(TRIM(currency)) != 'THB'
        LIMIT 1
      `).get();
      if (invalidCurrency) throw new Error('Backup contains an unsupported currency; Part Library V1 supports THB only');
      const counts = {
        parts: db.prepare('SELECT COUNT(*) AS count FROM parts').get().count,
        images: db.prepare('SELECT COUNT(*) AS count FROM part_images').get().count,
        priceHistoryEntries: db.prepare('SELECT COUNT(*) AS count FROM part_price_history').get().count,
      };
      return { valid: true, schemaVersion, size: stat.size, counts };
    } finally {
      db.close();
    }
  }

  backupTo(destinationPath) {
    return this.runSerialized(() => this._backupToUnlocked(destinationPath), { maintenance: true });
  }

  async _backupToUnlocked(destinationPath) {
    this._ensureOpen();
    if (this._backupBusy) throw new Error('A part library backup operation is already running');
    const destination = ensureBackupExtension(destinationPath);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    const tempPath = `${destination}.tmp-${crypto.randomUUID()}`;
    let previousPath = null;
    this._backupBusy = true;
    try {
      await this.db.backup(tempPath);
      const validation = PartLibraryDb.validateDatabaseFile(tempPath, { Database: this.Database });
      if (fs.existsSync(destination)) {
        previousPath = `${destination}.previous-${crypto.randomUUID()}`;
        fs.renameSync(destination, previousPath);
      }
      fs.renameSync(tempPath, destination);
      if (previousPath) fs.unlinkSync(previousPath);
      return { path: destination, ...validation };
    } catch (error) {
      if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
      if (previousPath && fs.existsSync(previousPath) && !fs.existsSync(destination)) {
        fs.renameSync(previousPath, destination);
      }
      throw error;
    } finally {
      this._backupBusy = false;
    }
  }

  restoreFrom(sourcePath) {
    return this.runSerialized(() => this._restoreFromUnlocked(sourcePath), { maintenance: true });
  }

  async _restoreFromUnlocked(sourcePath) {
    this._ensureOpen();
    if (this._backupBusy) throw new Error('A part library backup operation is already running');
    const source = path.resolve(String(sourcePath || ''));
    if (source === this.databasePath) throw new Error('Cannot restore the active database onto itself');
    const sourceValidation = PartLibraryDb.validateDatabaseFile(source, { Database: this.Database });
    const timestamp = nowIso().replace(/[:.]/g, '-');
    const backupsDir = path.join(this.rootDir, 'backups');
    fs.mkdirSync(backupsDir, { recursive: true });
    const preRestorePath = path.join(backupsDir, `pre-restore-${timestamp}${BACKUP_EXTENSION}`);
    const stagePath = path.join(this.rootDir, `restore-stage-${crypto.randomUUID()}.db`);
    const rollbackPath = path.join(this.rootDir, `restore-rollback-${crypto.randomUUID()}.db`);
    let closed = false;
    this._backupBusy = true;
    try {
      await this.db.backup(preRestorePath);
      PartLibraryDb.validateDatabaseFile(preRestorePath, { Database: this.Database });

      const sourceDb = new this.Database(source, { readonly: true, fileMustExist: true });
      try {
        await sourceDb.backup(stagePath);
      } finally {
        sourceDb.close();
      }
      PartLibraryDb.validateDatabaseFile(stagePath, { Database: this.Database });

      this.close();
      closed = true;
      if (fs.existsSync(this.databasePath)) fs.renameSync(this.databasePath, rollbackPath);
      fs.renameSync(stagePath, this.databasePath);
      this._open({ seed: false });
      closed = false;
      PartLibraryDb.validateDatabaseFile(this.databasePath, { Database: this.Database });
      if (fs.existsSync(rollbackPath)) fs.unlinkSync(rollbackPath);
      return {
        path: source,
        preRestoreBackupPath: preRestorePath,
        ...sourceValidation,
        stats: this.getStats(),
      };
    } catch (error) {
      if (this.db && this.db.open) this.close();
      closed = true;
      if (fs.existsSync(this.databasePath) && fs.existsSync(rollbackPath)) fs.unlinkSync(this.databasePath);
      if (fs.existsSync(rollbackPath)) fs.renameSync(rollbackPath, this.databasePath);
      if (fs.existsSync(this.databasePath)) {
        this._open({ seed: false });
        closed = false;
      }
      throw error;
    } finally {
      if (fs.existsSync(stagePath)) fs.unlinkSync(stagePath);
      if (fs.existsSync(rollbackPath)) fs.unlinkSync(rollbackPath);
      if (closed && fs.existsSync(this.databasePath)) this._open({ seed: false });
      this._backupBusy = false;
    }
  }
}

module.exports = {
  PartLibraryDb,
  SCHEMA_VERSION,
  BACKUP_EXTENSION,
  DEFAULT_SEED_IMAGE_PATH,
  MAX_IMAGES_PER_PART,
  MAX_IMAGE_BYTES,
  MAX_THUMBNAIL_BYTES,
  getDefaultPartLibraryRoot,
  getDefaultDatabasePath,
  ensureBackupExtension,
  normalizeExact,
  toPriceSatang,
  priceFromSatang,
  parseImageDataUrl,
  bufferToDataUrl,
};
