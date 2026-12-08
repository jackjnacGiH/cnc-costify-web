'use strict';

const path = require('path');
const {
  PartLibraryDb,
  BACKUP_EXTENSION,
  getDefaultDatabasePath,
} = require('../lib/partLibraryDb');

const PART_LIBRARY_CHANNELS = Object.freeze({
  list: 'part-library:list',
  get: 'part-library:get',
  save: 'part-library:save',
  archive: 'part-library:archive',
  restore: 'part-library:restore',
  backup: 'part-library:backup',
  restoreBackup: 'part-library:restore-backup',
  getImage: 'part-library:get-image',
  matchRows: 'part-library:match-rows',
  stats: 'part-library:stats',
  history: 'part-library:history',
});

function timestampForFile(date = new Date()) {
  const pad = (value) => String(value).padStart(2, '0');
  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
    '-',
    pad(date.getHours()),
    pad(date.getMinutes()),
    pad(date.getSeconds()),
  ].join('');
}

function unwrapId(payload) {
  if (typeof payload === 'string' || typeof payload === 'number') return String(payload);
  if (payload && typeof payload === 'object') return payload.partId || payload.id || '';
  return '';
}

function errorCode(error) {
  const text = `${String(error && error.code || '')} ${String(error && error.message || '')}`;
  if (/UNTRUSTED_RENDERER/i.test(text)) return 'UNTRUSTED_RENDERER';
  if (/normalized_part_code|UNIQUE constraint failed: parts/i.test(text)) return 'DUPLICATE_PART_CODE';
  if (/not found/i.test(text)) return 'NOT_FOUND';
  if (/append-only/i.test(text)) return 'APPEND_ONLY_HISTORY';
  if (/backup|integrity|schema|SQLite|database/i.test(text)) return 'INVALID_BACKUP';
  if (/image|thumbnail/i.test(text)) return 'INVALID_IMAGE';
  if (/required|invalid|must|exceed|at most/i.test(text)) return 'VALIDATION_ERROR';
  return 'PART_LIBRARY_ERROR';
}

function toPublicError(error) {
  const code = errorCode(error);
  const message = String(error && error.message || 'Part library operation failed');
  return {
    ok: false,
    code,
    message,
    error: message,
    errorDetail: { code, message },
  };
}

function isTrustedPartLibraryEvent(event, trustedOwner, trustedOrigin = 'http://localhost:5000') {
  if (!event || !trustedOwner || event.sender !== trustedOwner) return false;
  if (typeof trustedOwner.isDestroyed === 'function' && trustedOwner.isDestroyed()) return false;
  const rawUrl = event.senderFrame && event.senderFrame.url
    ? event.senderFrame.url
    : (event.sender && typeof event.sender.getURL === 'function' ? event.sender.getURL() : '');
  if (!rawUrl) return false;
  try {
    const parsed = new URL(rawUrl);
    const expected = new URL(trustedOrigin);
    return parsed.origin === expected.origin
      && parsed.protocol === 'http:'
      && (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
      && expected.protocol === 'http:'
      && (expected.hostname === 'localhost' || expected.hostname === '127.0.0.1');
  } catch (_) {
    return false;
  }
}

class PartLibraryService {
  constructor(options = {}) {
    this.dialog = options.dialog || null;
    this.app = options.app || null;
    this.projectRoot = path.resolve(options.projectRoot || path.join(__dirname, '..'));
    this.nativeImage = options.nativeImage || (() => {
      try {
        const electron = require('electron');
        return electron && electron.nativeImage ? electron.nativeImage : null;
      } catch (_) {
        return null;
      }
    })();
    const seedImagePath = options.seedImagePath === undefined
      ? path.join(this.projectRoot, 'assets', 'part-library', 'pkws2.png')
      : options.seedImagePath;
    this.library = options.library || new PartLibraryDb({
      databasePath: options.databasePath || getDefaultDatabasePath(options.env),
      seedImagePath,
      seedEnabled: options.seedEnabled,
      Database: options.Database,
    });
  }

  close() {
    if (this.library) this.library.close();
  }

  _runLibrary(operation) {
    if (this.library && typeof this.library.runSerialized === 'function') {
      return this.library.runSerialized(operation);
    }
    return Promise.resolve().then(operation);
  }

  async listParts(payload = {}) {
    const query = payload && payload.query && typeof payload.query === 'object' ? payload.query : payload;
    const data = await this._runLibrary(() => this.library.listParts(query || {}));
    return { ok: true, ...data, data };
  }

  async getPart(payload) {
    const partId = unwrapId(payload);
    const includeArchived = !(payload && typeof payload === 'object' && payload.includeArchived === false);
    const part = await this._runLibrary(() => this.library.getPart(partId, { includeArchived }));
    return { ok: true, part, item: part, data: part };
  }

  async savePart(payload = {}) {
    const rawPartPayload = payload && payload.part && typeof payload.part === 'object'
      ? payload.part
      : payload;
    const partPayload = this._withGeneratedThumbnails(rawPartPayload);
    const partId = unwrapId(partPayload);
    const existingId = partId && !partPayload.create ? partId : '';
    const part = await this._runLibrary(() => (existingId
      ? this.library.updatePart(existingId, partPayload)
      : this.library.createPart(partPayload)));
    return { ok: true, created: !existingId, part, item: part, data: part };
  }

  _withGeneratedThumbnails(payload) {
    if (!payload || !Array.isArray(payload.images) || !this.nativeImage) return payload;
    return {
      ...payload,
      images: payload.images.map((image) => {
        if (!image || !image.dataUrl || image.thumbnailDataUrl) return image;
        try {
          const source = this.nativeImage.createFromDataURL(image.dataUrl);
          if (!source || source.isEmpty()) return image;
          const size = source.getSize();
          const thumbnail = Math.max(size.width, size.height) > 320
            ? source.resize(size.width >= size.height ? { width: 320, quality: 'good' } : { height: 320, quality: 'good' })
            : source;
          return { ...image, thumbnailDataUrl: thumbnail.toDataURL() };
        } catch (_) {
          return image; // The database validator will still validate the original image.
        }
      }),
    };
  }

  async archivePart(payload) {
    const part = await this._runLibrary(() => this.library.archivePart(unwrapId(payload)));
    return { ok: true, part, item: part };
  }

  async restorePart(payload) {
    const part = await this._runLibrary(() => this.library.restorePart(unwrapId(payload)));
    return { ok: true, part, item: part };
  }

  async getImage(payload = {}) {
    const image = await this._runLibrary(() => this.library.getImage({
      ...payload,
      thumbnail: payload.thumbnail === true || payload.size === 'thumbnail',
    }));
    return { ok: true, image, data: image };
  }

  async getPriceHistory(payload = {}) {
    const partId = unwrapId(payload);
    const data = await this._runLibrary(() => this.library.getPriceHistory(partId, payload || {}));
    return { ok: true, ...data, data };
  }

  async matchRows(payload = []) {
    const rows = Array.isArray(payload)
      ? payload
      : (Array.isArray(payload.rows) ? payload.rows : (Array.isArray(payload.items) ? payload.items : []));
    const data = await this._runLibrary(() => this.library.lookupBatch(rows));
    return { ok: true, ...data, data };
  }

  async getStats() {
    const { databasePath: _databasePath, ...stats } = await this._runLibrary(() => this.library.getStats());
    return { ok: true, stats, ...stats };
  }

  _defaultBackupPath() {
    const fileName = `CNC-Part-Library-${timestampForFile()}${BACKUP_EXTENSION}`;
    if (this.app && typeof this.app.getPath === 'function') {
      return path.join(this.app.getPath('documents'), fileName);
    }
    return path.join(this.library.rootDir, 'backups', fileName);
  }

  async backup(payload = {}) {
    let destinationPath = payload && typeof payload === 'object'
      ? (payload.destinationPath || payload.filePath || '')
      : (typeof payload === 'string' ? payload : '');
    if (!destinationPath) {
      if (!this.dialog || typeof this.dialog.showSaveDialog !== 'function') {
        throw new Error('A destination path is required for backup');
      }
      const result = await this.dialog.showSaveDialog({
        title: 'Backup คลังราคา Part',
        defaultPath: this._defaultBackupPath(),
        filters: [
          { name: 'CNC Costify Part Library', extensions: ['cncparts'] },
        ],
        properties: ['createDirectory', 'showOverwriteConfirmation'],
      });
      if (result.canceled || !result.filePath) return { ok: true, canceled: true };
      destinationPath = result.filePath;
    }
    const { path: _backupPath, ...backup } = await this.library.backupTo(destinationPath);
    return { ok: true, canceled: false, backup, ...backup };
  }

  async restoreBackup(payload = {}) {
    let sourcePath = payload && typeof payload === 'object'
      ? (payload.sourcePath || payload.filePath || payload.path || '')
      : (typeof payload === 'string' ? payload : '');
    if (!sourcePath) {
      if (!this.dialog || typeof this.dialog.showOpenDialog !== 'function') {
        throw new Error('A source path is required to restore a backup');
      }
      const result = await this.dialog.showOpenDialog({
        title: 'Restore คลังราคา Part',
        defaultPath: this.app && typeof this.app.getPath === 'function'
          ? this.app.getPath('documents')
          : this.library.rootDir,
        filters: [
          { name: 'CNC Costify Part Library', extensions: ['cncparts'] },
        ],
        properties: ['openFile'],
      });
      if (result.canceled || !result.filePaths || !result.filePaths[0]) {
        return { ok: true, canceled: true };
      }
      sourcePath = result.filePaths[0];
    }
    const {
      path: _sourcePath,
      preRestoreBackupPath: _preRestoreBackupPath,
      stats: rawStats,
      ...restoreMetadata
    } = await this.library.restoreFrom(sourcePath);
    const { databasePath: _databasePath, ...stats } = rawStats || {};
    const restore = { ...restoreMetadata, stats };
    return { ok: true, canceled: false, restore, ...restoreMetadata, stats };
  }
}

function registerPartLibraryIpc(options = {}) {
  const ipcMain = options.ipcMain;
  if (!ipcMain || typeof ipcMain.handle !== 'function') {
    throw new Error('registerPartLibraryIpc requires Electron ipcMain');
  }
  const service = options.service || new PartLibraryService(options);
  const getTrustedWebContents = typeof options.getTrustedWebContents === 'function'
    ? options.getTrustedWebContents
    : () => options.trustedWebContents || null;
  const getTrustedOrigin = typeof options.getTrustedOrigin === 'function'
    ? options.getTrustedOrigin
    : () => options.trustedOrigin || 'http://localhost:5000';
  const handlers = {
    [PART_LIBRARY_CHANNELS.list]: (payload) => service.listParts(payload),
    [PART_LIBRARY_CHANNELS.get]: (payload) => service.getPart(payload),
    [PART_LIBRARY_CHANNELS.save]: (payload) => service.savePart(payload),
    [PART_LIBRARY_CHANNELS.archive]: (payload) => service.archivePart(payload),
    [PART_LIBRARY_CHANNELS.restore]: (payload) => service.restorePart(payload),
    [PART_LIBRARY_CHANNELS.backup]: (payload) => service.backup(payload),
    [PART_LIBRARY_CHANNELS.restoreBackup]: (payload) => service.restoreBackup(payload),
    [PART_LIBRARY_CHANNELS.getImage]: (payload) => service.getImage(payload),
    [PART_LIBRARY_CHANNELS.matchRows]: (payload) => service.matchRows(payload),
    [PART_LIBRARY_CHANNELS.stats]: () => service.getStats(),
    [PART_LIBRARY_CHANNELS.history]: (payload) => service.getPriceHistory(payload),
  };
  const registered = [];
  for (const [channel, handler] of Object.entries(handlers)) {
    if (typeof ipcMain.removeHandler === 'function') ipcMain.removeHandler(channel);
    ipcMain.handle(channel, async (event, payload) => {
      try {
        if (!isTrustedPartLibraryEvent(event, getTrustedWebContents(), getTrustedOrigin())) {
          const error = new Error('Part library access is limited to the local CNC Costify application');
          error.code = 'UNTRUSTED_RENDERER';
          throw error;
        }
        return await handler(payload);
      } catch (error) {
        return toPublicError(error);
      }
    });
    registered.push(channel);
  }
  return {
    service,
    channels: PART_LIBRARY_CHANNELS,
    unregister() {
      if (typeof ipcMain.removeHandler === 'function') {
        registered.forEach((channel) => ipcMain.removeHandler(channel));
      }
      service.close();
    },
  };
}

module.exports = {
  PartLibraryService,
  PART_LIBRARY_CHANNELS,
  registerPartLibraryIpc,
  timestampForFile,
  toPublicError,
  isTrustedPartLibraryEvent,
};
