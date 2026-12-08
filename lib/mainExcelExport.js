'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const MAX_MAIN_THUMBNAIL_BYTES = 512 * 1024;
const MAIN_IMAGE_COLUMN_NUMBER = 2;
const MAIN_IMAGE_HEADER_PATTERN = /^(?:Image|รูป|Workpiece Image|รูปชิ้นงาน)$/i;
const MAIN_SESSION_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAIN_SESSION_MANIFEST_MARKER = 'CNC_COSTIFY_MAIN_EXCEL_SESSIONS_V1';
const MAIN_SESSION_MANIFEST_BASE_NAME = '__CNC_MAIN_SESSIONS';
const MAIN_SESSION_MANIFEST_HEADERS = ['Session ID', 'Worksheet Name', 'Worksheet ID'];
const XLSX_LOCAL_FILE_HEADER = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
const excelWriteQueues = new Map();
const MAIN_COMPACT_EXCEL_HEADER_FILL_ARGB = 'FF227ACB';
// Home Excel display footprint only: 70% of V5.98. Keep the source PNG sharp.
const MAIN_EXCEL_IMAGE_MAX_DISPLAY_PX = 81.9;
const MAIN_EXCEL_IMAGE_ROW_HEIGHT = 68.25;
const MAIN_EXCEL_IMAGE_COLUMN_WIDTH = 13.65;
const MAIN_COMPACT_EXCEL_HEADERS = Object.freeze([
  'Date', 'Image', 'Workpiece Name', 'Material', 'Stock Mat Size (mm)',
  'Material Cost (THB)', 'CNC+Process/ชิ้น (THB)', 'Quantity',
  'Total Price (THB)', 'Price Note', 'Condition Note'
]);
const MAIN_COMPACT_EXCEL_COLUMN_WIDTHS = Object.freeze([20, MAIN_EXCEL_IMAGE_COLUMN_WIDTH, 22, 13, 22, 18, 23, 10, 18, 42, 30]);

function mainExcelSessionHash(sessionId) {
  return crypto.createHash('sha256').update(String(sessionId || '').trim().toLocaleLowerCase('en-US'))
    .digest('hex').slice(0, 6).toUpperCase();
}

function formatMainExcelSessionSheetName(value = new Date(), sessionId = '', collisionIndex = 1) {
  const date = value instanceof Date && Number.isFinite(value.getTime()) ? value : new Date();
  const pad = number => String(number).padStart(2, '0');
  const normalizedSessionId = String(sessionId || '').trim().toLocaleLowerCase('en-US');
  const sessionSuffix = MAIN_SESSION_ID_PATTERN.test(normalizedSessionId)
    ? ` ${mainExcelSessionHash(normalizedSessionId)}`
    : '';
  const collisionSuffix = Number.isSafeInteger(collisionIndex) && collisionIndex >= 2
    ? `~${collisionIndex.toString(36).toUpperCase()}`
    : '';
  return `STEP ${pad(date.getDate())}-${pad(date.getMonth() + 1)}-${String(date.getFullYear()).slice(-2)} ` +
    `${pad(date.getHours())}.${pad(date.getMinutes())}${collisionSuffix}${sessionSuffix}`;
}

function makeUniqueMainExcelSessionSheetName(workbook, value, sessionId) {
  let collisionIndex = 1;
  let sheetName = formatMainExcelSessionSheetName(value, sessionId, collisionIndex);
  const existingNames = new Set(workbook.worksheets.map(sheet => String(sheet.name || '').toLocaleLowerCase('en-US')));
  while (existingNames.has(sheetName.toLocaleLowerCase('en-US'))) {
    collisionIndex += 1;
    sheetName = formatMainExcelSessionSheetName(value, sessionId, collisionIndex);
    if (sheetName.length > 31) {
      throw createMainExcelSessionError('Main Excel session worksheet collision limit exceeded');
    }
  }
  return sheetName;
}

function makeUniqueMainExcelSheetName(workbook, baseName) {
  let sheetName = String(baseName || '').slice(0, 31);
  let counter = 2;
  const existingNames = new Set(workbook.worksheets.map(sheet => String(sheet.name || '').toLocaleLowerCase('en-US')));
  while (existingNames.has(sheetName.toLocaleLowerCase('en-US'))) {
    const suffix = ` (${counter++})`;
    sheetName = `${String(baseName || '').slice(0, 31 - suffix.length)}${suffix}`;
  }
  return sheetName;
}

function findMainExcelSessionManifests(workbook) {
  return workbook.worksheets.filter(sheet => {
    const firstRow = typeof sheet.findRow === 'function' ? sheet.findRow(1) : null;
    return firstRow?.values?.[1] === MAIN_SESSION_MANIFEST_MARKER;
  });
}

function createMainExcelSessionError(message) {
  const error = new Error(message);
  error.code = 'SESSION_MANIFEST_CONFLICT';
  return error;
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isOwnedMainExcelSessionSheetName(sheetName, sessionId) {
  const expectedHash = escapeRegExp(mainExcelSessionHash(sessionId));
  const ownershipPattern = new RegExp(
    `^STEP \\d{2}-\\d{2}-\\d{2} \\d{2}\\.\\d{2}(?:~[0-9A-Z]+)? ${expectedHash}(?: \\(\\d+\\))?$`,
    'i'
  );
  return ownershipPattern.test(String(sheetName || ''));
}

function validateMainExcelSessionManifest(workbook) {
  const manifests = findMainExcelSessionManifests(workbook);
  if (manifests.length > 1) {
    throw createMainExcelSessionError('Multiple main Excel session manifests found');
  }
  if (manifests.length === 0) {
    return {
      manifest: null,
      mappings: new Map(),
      orphanMappingsRepaired: 0
    };
  }

  const manifest = manifests[0];
  const headerValues = manifest.findRow(2)?.values || [];
  if (!MAIN_SESSION_MANIFEST_HEADERS.every((header, index) => headerValues[index + 1] === header)) {
    throw createMainExcelSessionError('Invalid main Excel session manifest schema');
  }

  const mappings = new Map();
  const sessionIds = new Set();
  const targetNames = new Set();
  const orphanRows = [];
  for (let rowNumber = 3; rowNumber <= manifest.rowCount; rowNumber += 1) {
    const row = manifest.findRow(rowNumber);
    if (!row) continue;
    const rawSessionId = row.values?.[1];
    const rawSheetName = row.values?.[2];
    const rawWorksheetId = row.values?.[3];
    if ([rawSessionId, rawSheetName, rawWorksheetId].every(value => value === null || value === undefined || String(value).trim() === '')) {
      continue;
    }

    const sessionId = typeof rawSessionId === 'string'
      ? rawSessionId.trim().toLocaleLowerCase('en-US')
      : '';
    const sheetName = typeof rawSheetName === 'string' ? rawSheetName.trim() : '';
    if (!MAIN_SESSION_ID_PATTERN.test(sessionId) || !sheetName || sheetName.length > 31 || /[\\/?*\[\]:]/.test(sheetName)) {
      throw createMainExcelSessionError(`Invalid main Excel session mapping at row ${rowNumber}`);
    }
    if (!isOwnedMainExcelSessionSheetName(sheetName, sessionId)) {
      throw createMainExcelSessionError(`Main Excel session mapping ownership mismatch at row ${rowNumber}`);
    }

    const targetKey = sheetName.toLocaleLowerCase('en-US');
    // Keep duplicate metadata fail-closed even when one of the referenced
    // worksheets is missing. Only a unique, otherwise-valid orphan mapping is
    // safe to discard automatically.
    if (sessionIds.has(sessionId) || targetNames.has(targetKey)) {
      throw createMainExcelSessionError(`Duplicate main Excel session mapping at row ${rowNumber}`);
    }
    sessionIds.add(sessionId);
    targetNames.add(targetKey);
    const sheet = findWorksheetCaseInsensitive(workbook, sheetName);
    if (!sheet) {
      // A user may intentionally delete an old STEP quote sheet. The hidden
      // manifest is app-owned metadata, so a valid UUID/hash mapping whose
      // target no longer exists is stale rather than workbook corruption.
      // Delay cleanup until every row has passed validation so a different
      // malformed row still fails before any mutation.
      orphanRows.push(row);
      continue;
    }
    if (sheet === manifest) {
      throw createMainExcelSessionError(`Missing main Excel session worksheet at row ${rowNumber}`);
    }
    mappings.set(sessionId, { row, sheet, sheetName: sheet.name });
  }

  for (const row of orphanRows) {
    row.getCell(1).value = null;
    row.getCell(2).value = null;
    row.getCell(3).value = null;
  }
  // Worksheet numeric IDs can be renumbered by Excel/OpenPyXL. They are kept
  // only as diagnostic metadata; session ownership is the validated UUID hash
  // plus the unique manifest mapping above.
  manifest.state = 'veryHidden';
  for (const mapping of mappings.values()) {
    mapping.row.getCell(2).value = mapping.sheet.name;
    mapping.row.getCell(3).value = mapping.sheet.id;
  }
  return {
    manifest,
    mappings,
    orphanMappingsRepaired: orphanRows.length
  };
}

function ensureMainExcelSessionManifest(workbook) {
  const manifestName = makeUniqueMainExcelSheetName(workbook, MAIN_SESSION_MANIFEST_BASE_NAME);
  const manifest = workbook.addWorksheet(manifestName, { state: 'veryHidden' });
  manifest.state = 'veryHidden';
  manifest.getCell('A1').value = MAIN_SESSION_MANIFEST_MARKER;
  manifest.getRow(2).values = MAIN_SESSION_MANIFEST_HEADERS;
  return manifest;
}

function findWorksheetCaseInsensitive(workbook, sheetName) {
  const key = String(sheetName || '').toLocaleLowerCase('en-US');
  return workbook.worksheets.find(sheet => String(sheet.name || '').toLocaleLowerCase('en-US') === key) || null;
}

function placeNewExcelWorksheetFirst(workbook, sheet) {
  const sheets = workbook.worksheets;
  if (!sheets.includes(sheet) || sheet.state !== 'visible') {
    throw new TypeError('A new visible Excel worksheet is required');
  }
  // ExcelJS orders worksheet tabs by orderNo, not by their stable numeric IDs.
  // Preserve IDs, references, hidden metadata and the relative order of history.
  const ordered = [sheet, ...sheets.filter(existing => existing !== sheet)];
  ordered.forEach((current, index) => {
    current.orderNo = index;
    if (Array.isArray(current.views) && current.views.length) {
      current.views = current.views.map(view => ({ ...view, tabSelected: current === sheet }));
    }
  });
  const views = Array.isArray(workbook.views) && workbook.views.length ? workbook.views : [{}];
  workbook.views = views.map(view => ({ ...view, firstSheet: 0, activeTab: 0 }));
  // Leave a fresh sheet's empty views alone: Home adds its frozen header later.
}

function resolveMainExcelSessionSheet(workbook, sessionId, now = new Date()) {
  if (!workbook || typeof workbook.getWorksheet !== 'function' || typeof workbook.addWorksheet !== 'function') {
    throw new TypeError('Invalid Excel workbook');
  }

  // Older renderers did not send a quote-session id. Preserve their original
  // append-to-Data behavior instead of creating a fresh worksheet per click.
  if (sessionId === undefined) {
    let legacySheet = findWorksheetCaseInsensitive(workbook, 'Data');
    if (!legacySheet) {
      legacySheet = workbook.addWorksheet('Data');
      placeNewExcelWorksheetFirst(workbook, legacySheet);
    }
    return {
      sheet: legacySheet,
      sheetName: legacySheet.name,
      created: false,
      legacy: true,
      orphanMappingsRepaired: 0
    };
  }

  const normalizedSessionId = typeof sessionId === 'string' ? sessionId.trim().toLocaleLowerCase('en-US') : '';
  if (!MAIN_SESSION_ID_PATTERN.test(normalizedSessionId)) {
    const error = new TypeError('Invalid main Excel session id');
    error.code = 'INVALID_EXCEL_SESSION';
    throw error;
  }

  const {
    manifest,
    mappings,
    orphanMappingsRepaired
  } = validateMainExcelSessionManifest(workbook);
  const mapping = mappings.get(normalizedSessionId);
  if (mapping) {
    return {
      sheet: mapping.sheet,
      sheetName: mapping.sheet.name,
      created: false,
      legacy: false,
      orphanMappingsRepaired
    };
  }

  const sheetName = makeUniqueMainExcelSessionSheetName(workbook, now, normalizedSessionId);
  const sheet = workbook.addWorksheet(sheetName);
  const sessionManifest = manifest || ensureMainExcelSessionManifest(workbook);
  const row = sessionManifest.addRow([]);
  row.getCell(1).value = normalizedSessionId;
  row.getCell(2).value = sheet.name;
  row.getCell(3).value = sheet.id;
  placeNewExcelWorksheetFirst(workbook, sheet);
  return {
    sheet,
    sheetName: sheet.name,
    created: true,
    legacy: false,
    orphanMappingsRepaired
  };
}

function normalizeMainExcelHeaders(headers) {
  return headers.map(header => String(header) === 'Sandblast Note' ? 'Condition Note' : header);
}

function normalizeMainExcelCellValue(value) {
  return typeof value === 'string' && value.trim() === '' ? null : value;
}

function isMainCompactExcelHeaderRow(headerRow) {
  if (!headerRow || headerRow.actualCellCount !== MAIN_COMPACT_EXCEL_HEADERS.length) return false;
  return MAIN_COMPACT_EXCEL_HEADERS.every((expected, index) => {
    const actual = String(headerRow.getCell(index + 1).value || '').trim();
    return index === MAIN_IMAGE_COLUMN_NUMBER - 1
      ? MAIN_IMAGE_HEADER_PATTERN.test(actual)
      : actual === expected;
  });
}

function styleMainCompactExcelSheet(sheet, dataRow = null) {
  const headerRow = sheet?.getRow?.(1);
  if (!isMainCompactExcelHeaderRow(headerRow)) return false;

  headerRow.height = 24;
  MAIN_COMPACT_EXCEL_COLUMN_WIDTHS.forEach((width, index) => {
    // Older images retain their saved size; do not narrow their shared column
    // underneath them when appending a new, smaller Home thumbnail.
    if (index === MAIN_IMAGE_COLUMN_NUMBER - 1 && sheet.getImages().length) {
      width = Math.max(width, Number(sheet.getColumn(index + 1).width) || 0);
    }
    sheet.getColumn(index + 1).width = width;
  });
  for (let columnNumber = 1; columnNumber <= MAIN_COMPACT_EXCEL_HEADERS.length; columnNumber += 1) {
    const cell = headerRow.getCell(columnNumber);
    cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: MAIN_COMPACT_EXCEL_HEADER_FILL_ARGB } };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  }

  if (Array.isArray(sheet.views) && sheet.views.length === 0) {
    sheet.views = [{ state: 'frozen', ySplit: 1 }];
  }
  if (!dataRow) return true;

  dataRow.height = Math.max(Number(dataRow.height) || 15, MAIN_EXCEL_IMAGE_ROW_HEIGHT);
  for (let columnNumber = 1; columnNumber <= MAIN_COMPACT_EXCEL_HEADERS.length; columnNumber += 1) {
    dataRow.getCell(columnNumber).alignment = {
      vertical: 'middle',
      horizontal: [2, 4, 5, 8].includes(columnNumber) ? 'center' : undefined,
      wrapText: columnNumber >= 10
    };
  }
  for (const columnNumber of [6, 7, 9]) {
    // General matches the customer sample: integers stay clean (550, not
    // 550.00) while a real decimal value remains visible as a number.
    dataRow.getCell(columnNumber).numFmt = 'General';
    dataRow.getCell(columnNumber).alignment = { horizontal: 'right', vertical: 'middle' };
  }
  dataRow.getCell(8).numFmt = '0';
  return true;
}

function parseMainExcelThumbnail(value) {
  if (!value || typeof value !== 'object') return null;
  const match = String(value.dataUrl || '').match(/^data:image\/(png|jpe?g);base64,([A-Za-z0-9+/=]+)$/i);
  if (!match || match[2].length > Math.ceil(MAX_MAIN_THUMBNAIL_BYTES * 4 / 3) + 4) return null;
  const buffer = Buffer.from(match[2], 'base64');
  if (!buffer.length || buffer.length > MAX_MAIN_THUMBNAIL_BYTES) return null;

  const extension = /^png$/i.test(match[1]) ? 'png' : 'jpeg';
  const validSignature = extension === 'png'
    ? buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    : buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xd8;
  if (!validSignature) return null;

  const width = Math.min(4096, Math.max(1, Number(value.width) || 1));
  const height = Math.min(4096, Math.max(1, Number(value.height) || 1));
  return { buffer, extension, width, height };
}

function findMainImageColumn(headerRow) {
  let result = -1;
  headerRow.eachCell({ includeEmpty: false }, (cell, columnNumber) => {
    if (result < 0 && MAIN_IMAGE_HEADER_PATTERN.test(String(cell.value || '').trim())) {
      result = columnNumber;
    }
  });
  return result;
}

function columnLettersToNumber(letters) {
  let result = 0;
  for (const character of String(letters || '').toUpperCase()) {
    result = result * 26 + character.charCodeAt(0) - 64;
  }
  return result;
}

function columnNumberToLetters(columnNumber) {
  let value = Number(columnNumber);
  let result = '';
  while (value > 0) {
    value -= 1;
    result = String.fromCharCode(65 + (value % 26)) + result;
    value = Math.floor(value / 26);
  }
  return result;
}

function normalizeFormulaSheetName(sheetPrefix) {
  if (!sheetPrefix) return '';
  let value = String(sheetPrefix).slice(0, -1);
  if (value.startsWith("'") && value.endsWith("'")) {
    value = value.slice(1, -1).replace(/''/g, "'");
  }
  return value.toLocaleLowerCase('en-US');
}

function shiftFormulaChunkForInsertedColumn(chunk, {
  formulaSheetName,
  targetSheetName,
  insertedColumnNumber
}) {
  const targetKey = String(targetSheetName || '').toLocaleLowerCase('en-US');
  const formulaSheetKey = String(formulaSheetName || '').toLocaleLowerCase('en-US');
  const cellRangePattern = /(?<![A-Za-z0-9_.\]!])((?:'(?:[^']|'')+'|[A-Za-z_\\][A-Za-z0-9_.]*)!)?(\$?)([A-Za-z]{1,3})(\$?)([1-9][0-9]*):((?:'(?:[^']|'')+'|[A-Za-z_\\][A-Za-z0-9_.]*)!)?(\$?)([A-Za-z]{1,3})(\$?)([1-9][0-9]*)(?![A-Za-z0-9_(])/g;
  const wholeColumnPattern = /(?<![A-Za-z0-9_.\]!])((?:'(?:[^']|'')+'|[A-Za-z_\\][A-Za-z0-9_.]*)!)?(\$?)([A-Za-z]{1,3}):(\$?)([A-Za-z]{1,3})(?![A-Za-z0-9_(])/g;
  const cellReferencePattern = /(?<![A-Za-z0-9_.\]!])((?:'(?:[^']|'')+'|[A-Za-z_\\][A-Za-z0-9_.]*)!)?(\$?)([A-Za-z]{1,3})(\$?)([1-9][0-9]*)(?![A-Za-z0-9_(])/g;

  const shiftColumn = (sheetPrefix, absoluteColumn, columnLetters) => {
    const referencedSheetKey = normalizeFormulaSheetName(sheetPrefix);
    const belongsToTargetSheet = sheetPrefix
      ? referencedSheetKey === targetKey
      : formulaSheetKey === targetKey;
    const columnNumber = columnLettersToNumber(columnLetters);
    if (!belongsToTargetSheet || columnNumber < insertedColumnNumber || columnNumber > 16384) {
      return `${absoluteColumn || ''}${columnLetters}`;
    }
    const shiftedColumn = columnNumberToLetters(columnNumber + 1);
    return `${absoluteColumn || ''}${shiftedColumn}`;
  };

  // Protect compound references after translating them so the later, more
  // general cell-reference pass cannot translate either endpoint twice.
  const protectedReferences = [];
  let protectedPrefix = '\uE000';
  while (chunk.includes(protectedPrefix)) protectedPrefix += '\uE000';
  const protectReference = value => {
    const token = `${protectedPrefix}${protectedReferences.length}\uE001`;
    protectedReferences.push(value);
    return token;
  };

  const withCellRanges = chunk.replace(
    cellRangePattern,
    (match, firstSheetPrefix, firstAbsoluteColumn, firstColumnLetters, firstAbsoluteRow, firstRowNumber,
      secondSheetPrefix, secondAbsoluteColumn, secondColumnLetters, secondAbsoluteRow, secondRowNumber) => {
      const first = shiftColumn(firstSheetPrefix, firstAbsoluteColumn, firstColumnLetters);
      const secondContext = secondSheetPrefix || firstSheetPrefix;
      const second = shiftColumn(secondContext, secondAbsoluteColumn, secondColumnLetters);
      return protectReference(
        `${firstSheetPrefix || ''}${first}${firstAbsoluteRow || ''}${firstRowNumber}:` +
        `${secondSheetPrefix || ''}${second}${secondAbsoluteRow || ''}${secondRowNumber}`
      );
    }
  );

  const withWholeColumns = withCellRanges.replace(
    wholeColumnPattern,
    (match, sheetPrefix, firstAbsolute, firstLetters, lastAbsolute, lastLetters) => {
      const first = shiftColumn(sheetPrefix, firstAbsolute, firstLetters);
      const last = shiftColumn(sheetPrefix, lastAbsolute, lastLetters);
      return protectReference(`${sheetPrefix || ''}${first}:${last}`);
    }
  );

  const withCells = withWholeColumns.replace(cellReferencePattern, (match, sheetPrefix, absoluteColumn, columnLetters, absoluteRow, rowNumber) => {
    const shiftedColumn = shiftColumn(sheetPrefix, absoluteColumn, columnLetters);
    if (shiftedColumn === `${absoluteColumn || ''}${columnLetters}`) return match;
    return `${sheetPrefix || ''}${shiftedColumn}${absoluteRow || ''}${rowNumber}`;
  });
  return withCells.replace(
    new RegExp(`${protectedPrefix}(\\d+)\\uE001`, 'g'),
    (match, index) => protectedReferences[Number(index)] ?? match
  );
}

function shiftFormulaForInsertedColumn(formula, options) {
  const source = String(formula || '');
  let output = '';
  let chunkStart = 0;
  let inString = false;
  let bracketDepth = 0;

  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];
    if (inString && character === '"' && source[index + 1] === '"') {
      index += 1;
      continue;
    }
    if (character === '"' && bracketDepth === 0) {
      const chunk = source.slice(chunkStart, index);
      output += inString ? chunk : shiftFormulaChunkForInsertedColumn(chunk, options);
      output += '"';
      inString = !inString;
      chunkStart = index + 1;
      continue;
    }
    if (inString) continue;
    if (character === '[') {
      if (bracketDepth === 0) {
        output += shiftFormulaChunkForInsertedColumn(source.slice(chunkStart, index), options);
        chunkStart = index;
      }
      bracketDepth += 1;
      continue;
    }
    if (character === ']' && bracketDepth > 0) {
      bracketDepth -= 1;
      if (bracketDepth === 0) {
        const externalTailMatch = source.slice(index + 1).match(
          /^[^!+\-*/^&=<>(),;:{}\[\]]+!(?:\$?[A-Za-z]{1,3}(?:\$?[1-9][0-9]*)?)(?::(?:\$?[A-Za-z]{1,3}(?:\$?[1-9][0-9]*)?))?/
        );
        if (externalTailMatch) {
          const protectedEnd = index + 1 + externalTailMatch[0].length;
          output += source.slice(chunkStart, protectedEnd);
          chunkStart = protectedEnd;
          index = protectedEnd - 1;
          continue;
        }
        // Keep the closing bracket in the next normal chunk. This preserves
        // context for external references such as [Book.xlsx]Data!B2, whose
        // sheet/cell token must not be rewritten as a local Data reference.
        output += source.slice(chunkStart, index);
        chunkStart = index;
      }
    }
  }

  const finalChunk = source.slice(chunkStart);
  output += (inString || bracketDepth > 0)
    ? finalChunk
    : shiftFormulaChunkForInsertedColumn(finalChunk, options);
  return output;
}

function prepareWorkbookFormulasForInsertedColumn(workbook, targetSheet, insertedColumnNumber) {
  const formulas = [];
  workbook.eachSheet(formulaSheet => {
    formulaSheet.eachRow({ includeEmpty: false }, row => {
      row.eachCell({ includeEmpty: false }, cell => {
        if (!cell.formula) return;
        const value = cell.value && typeof cell.value === 'object' ? cell.value : {};
        const shiftedFormula = shiftFormulaForInsertedColumn(cell.formula, {
          formulaSheetName: formulaSheet.name,
          targetSheetName: targetSheet.name,
          insertedColumnNumber
        });
        const formulaCellMoves = formulaSheet === targetSheet && cell.col >= insertedColumnNumber;
        const formulaReferencesMove = shiftedFormula !== cell.formula;
        const arrayRangeMoves = value.shareType === 'array'
          && formulaSheet === targetSheet
          && typeof value.ref === 'string'
          && (() => {
            const rangeMatch = value.ref.match(/^\$?([A-Za-z]{1,3})\$?[1-9][0-9]*:\$?([A-Za-z]{1,3})\$?[1-9][0-9]*$/);
            if (!rangeMatch) return true;
            return Math.max(columnLettersToNumber(rangeMatch[1]), columnLettersToNumber(rangeMatch[2])) >= insertedColumnNumber;
          })();
        if (!formulaCellMoves && !formulaReferencesMove && !arrayRangeMoves) return;
        if (value.shareType === 'array') {
          const error = new Error(`Array formula ${formulaSheet.name}!${cell.address} cannot be moved safely`);
          error.code = 'UNSUPPORTED_ARRAY_FORMULA';
          throw error;
        }
        formulas.push({
          sheet: formulaSheet,
          address: cell.address,
          formula: shiftedFormula,
          result: cell.result
        });
      });
    });
  });

  // ExcelJS cannot safely move shared-formula clones across an inserted column.
  // Materialize every formula before the structural change so each cell owns its
  // translated formula and cached result.
  formulas.forEach(({ sheet, address, formula, result }) => {
    sheet.getCell(address).value = result === undefined
      ? { formula }
      : { formula, result };
  });
  workbook.calcProperties.fullCalcOnLoad = true;
  workbook.calcProperties.forceFullCalc = true;
}

function insertMainImageColumn(workbook, sheet, imageColumnNumber = MAIN_IMAGE_COLUMN_NUMBER) {
  prepareWorkbookFormulasForInsertedColumn(workbook, sheet, imageColumnNumber);
  sheet.spliceColumns(imageColumnNumber, 0, []);
}

function createXlsxValidationScope() {
  // A scope belongs to one atomic write only. Always read/hash each copy: a
  // filename, mtime or prior operation can never authorize changed bytes.
  const validatedDigests = new Set();
  return async filePath => {
    try {
      if (!fs.statSync(filePath).isFile()) return false;
      const bytes = await fs.promises.readFile(filePath);
      if (bytes.length < XLSX_LOCAL_FILE_HEADER.length
          || !bytes.subarray(0, XLSX_LOCAL_FILE_HEADER.length).equals(XLSX_LOCAL_FILE_HEADER)) return false;
      const digest = crypto.createHash('sha256').update(bytes).digest('hex');
      if (validatedDigests.has(digest)) return true;
      const ExcelJS = require('exceljs');
      const validationWorkbook = new ExcelJS.Workbook();
      // Parse the bytes we hashed, not a second read of a possibly changed path.
      await validationWorkbook.xlsx.load(bytes);
      if (validationWorkbook.worksheets.length === 0) return false;
      validatedDigests.add(digest);
      return true;
    } catch (_) {
      return false;
    }
  };
}

async function isValidXlsxWorkbook(filePath) {
  return createXlsxValidationScope()(filePath);
}

function excelTargetKey(filePath) {
  let absolutePath = path.resolve(String(filePath || ''));
  try {
    absolutePath = fs.realpathSync.native(absolutePath);
  } catch (_) {
    try {
      absolutePath = path.join(fs.realpathSync.native(path.dirname(absolutePath)), path.basename(absolutePath));
    } catch (_) {}
  }
  return process.platform === 'win32'
    ? absolutePath.toLocaleLowerCase('en-US')
    : absolutePath;
}

async function serializeExcelFileWrite(filePath, handler) {
  if (typeof handler !== 'function') throw new TypeError('Excel write handler is required');
  const key = excelTargetKey(filePath);
  const previous = excelWriteQueues.get(key) || Promise.resolve();
  const queued = previous.catch(() => {}).then(handler);
  excelWriteQueues.set(key, queued);
  try {
    return await queued;
  } finally {
    if (excelWriteQueues.get(key) === queued) excelWriteQueues.delete(key);
  }
}

function makeSiblingTempPath(filePath, label) {
  const token = crypto.randomBytes(6).toString('hex');
  return path.join(
    path.dirname(filePath),
    `.${path.basename(filePath)}.${process.pid}.${Date.now()}.${token}.${label}`
  );
}

function makeUniqueRecoverySnapshotPath(filePath) {
  const extension = path.extname(filePath) || '.xlsx';
  const stem = path.extname(filePath) ? filePath.slice(0, -path.extname(filePath).length) : filePath;
  let candidate = `${stem}.session-recovery${extension}`;
  let counter = 2;
  while (fs.existsSync(candidate)) {
    candidate = `${stem}.session-recovery (${counter++})${extension}`;
  }
  return candidate;
}

function replaceFile(tempPath, destinationPath) {
  // Node's rename is atomic on the local Windows volume used by the app. If a
  // destination is locked or the filesystem cannot replace it atomically, fail
  // and leave the original untouched rather than falling back to a truncating
  // copy operation.
  fs.renameSync(tempPath, destinationPath);
}

async function writeExcelWorkbookSafely(workbook, filePath, { createRecoverySnapshot = false } = {}) {
  if (!workbook || !filePath) throw new TypeError('Invalid Excel write input');
  const destinationPath = path.resolve(String(filePath));
  const destinationDirectory = path.dirname(destinationPath);
  fs.mkdirSync(destinationDirectory, { recursive: true });

  const workbookTempPath = makeSiblingTempPath(destinationPath, 'pending.xlsx');
  const backupPath = `${destinationPath}.bak`;
  const backupTempPath = makeSiblingTempPath(backupPath, 'pending.xlsx');
  let recoveryTempPath = null;
  let recoverySnapshotPath = null;
  const validateWorkbook = createXlsxValidationScope();

  try {
    await workbook.xlsx.writeFile(workbookTempPath);
    if (!await validateWorkbook(workbookTempPath)) {
      const error = new Error('Generated Excel workbook is invalid');
      error.code = 'INVALID_XLSX_OUTPUT';
      throw error;
    }

    // Before self-healing stale manifest metadata, preserve the best available
    // pre-repair workbook as a separate durable snapshot. Normal .bak rotation
    // can then continue on later saves instead of freezing an old backup forever.
    if (createRecoverySnapshot) {
      const recoverySource = await validateWorkbook(backupPath)
        ? backupPath
        : (await validateWorkbook(destinationPath) ? destinationPath : null);
      if (recoverySource) {
        recoverySnapshotPath = makeUniqueRecoverySnapshotPath(destinationPath);
        recoveryTempPath = makeSiblingTempPath(recoverySnapshotPath, 'pending.xlsx');
        fs.copyFileSync(recoverySource, recoveryTempPath);
        if (!await validateWorkbook(recoveryTempPath)) {
          const error = new Error('Excel recovery snapshot validation failed');
          error.code = 'INVALID_XLSX_RECOVERY';
          throw error;
        }
        replaceFile(recoveryTempPath, recoverySnapshotPath);
        recoveryTempPath = null;
      }
    }

    // Never overwrite a good backup with a zero-byte or corrupt destination.
    if (await validateWorkbook(destinationPath)) {
      fs.copyFileSync(destinationPath, backupTempPath);
      if (!await validateWorkbook(backupTempPath)) {
        const error = new Error('Excel backup validation failed');
        error.code = 'INVALID_XLSX_BACKUP';
        throw error;
      }
      replaceFile(backupTempPath, backupPath);
    }

    replaceFile(workbookTempPath, destinationPath);
    return { recoverySnapshotPath };
  } finally {
    for (const tempPath of [workbookTempPath, backupTempPath, recoveryTempPath]) {
      try {
        if (tempPath && fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
      } catch (_) {}
    }
  }
}

function addMainExcelThumbnail(workbook, sheet, excelRow, imageColumnNumber, value) {
  const thumbnail = parseMainExcelThumbnail(value);
  const imageCell = excelRow.getCell(imageColumnNumber);
  imageCell.alignment = { vertical: 'middle', horizontal: 'center' };
  sheet.getColumn(imageColumnNumber).width = Math.max(Number(sheet.getColumn(imageColumnNumber).width) || 0, MAIN_EXCEL_IMAGE_COLUMN_WIDTH);
  if (!thumbnail) return false;

  // Reduce only Home's V5.98 display dimensions by 30%, preserving aspect ratio.
  const maxDisplayPx = MAIN_EXCEL_IMAGE_MAX_DISPLAY_PX;
  const displayScale = Math.min(maxDisplayPx / thumbnail.width, maxDisplayPx / thumbnail.height);
  const displayWidth = Math.max(1, thumbnail.width * displayScale);
  const displayHeight = Math.max(1, thumbnail.height * displayScale);
  excelRow.height = Math.max(Number(excelRow.height) || 15, MAIN_EXCEL_IMAGE_ROW_HEIGHT);

  const columnPixelWidth = Number(sheet.getColumn(imageColumnNumber).width) * 7;
  const rowPixelHeight = excelRow.height * 96 / 72;
  const colOffset = Math.max(0, (columnPixelWidth - displayWidth) / 2 / columnPixelWidth);
  const rowOffset = Math.max(0, (rowPixelHeight - displayHeight) / 2 / rowPixelHeight);
  const imageId = workbook.addImage({ buffer: thumbnail.buffer, extension: thumbnail.extension });
  sheet.addImage(imageId, {
    tl: { col: imageColumnNumber - 1 + colOffset, row: excelRow.number - 1 + rowOffset },
    ext: { width: displayWidth, height: displayHeight },
    editAs: 'oneCell'
  });
  return true;
}

function appendMainExcelRow({
  workbook,
  sheet,
  headers,
  row,
  thumbnailHeader = 'Image',
  thumbnail = null,
  thumbnailProvided = false
}) {
  if (!workbook || !sheet || !Array.isArray(headers) || !Array.isArray(row)) {
    throw new TypeError('Invalid main Excel export input');
  }

  const normalizedHeaders = normalizeMainExcelHeaders(headers);
  const sheetIsEmpty = sheet.rowCount === 0 || sheet.getRow(1).cellCount === 0;
  let headerRow = sheet.getRow(1);

  if (!sheetIsEmpty) {
    headerRow.eachCell(cell => {
      if (cell.value === 'Sandblast Note') cell.value = 'Condition Note';
    });
  }

  let imageColumnNumber = sheetIsEmpty ? -1 : findMainImageColumn(headerRow);
  const includeImageColumn = thumbnailProvided || imageColumnNumber > 0;
  const safeImageHeader = String(thumbnailHeader || 'Image').trim().slice(0, 40) || 'Image';

  if (sheetIsEmpty) {
    const outputHeaders = normalizedHeaders.slice();
    if (includeImageColumn) {
      imageColumnNumber = MAIN_IMAGE_COLUMN_NUMBER;
      outputHeaders.splice(imageColumnNumber - 1, 0, safeImageHeader);
    }
    headerRow.values = outputHeaders;
  } else {
    if (includeImageColumn && imageColumnNumber < 1) {
      // Match the PDF/JPG workbook layout: the visual reference is column B.
      // Shift the complete legacy column (header + every existing row) together
      // so commercial values remain under their original headings.
      imageColumnNumber = MAIN_IMAGE_COLUMN_NUMBER;
      insertMainImageColumn(workbook, sheet, imageColumnNumber);
      headerRow = sheet.getRow(1);
      headerRow.getCell(imageColumnNumber).value = safeImageHeader;
    }
    const mappedHeaders = normalizedHeaders.slice();
    if (imageColumnNumber > 0) {
      while (mappedHeaders.length < imageColumnNumber - 1) mappedHeaders.push('');
      if (imageColumnNumber <= mappedHeaders.length) mappedHeaders.splice(imageColumnNumber - 1, 0, safeImageHeader);
      else mappedHeaders[imageColumnNumber - 1] = safeImageHeader;
    }
    mappedHeaders.forEach((header, index) => {
      const cell = headerRow.getCell(index + 1);
      if ((cell.value === null || cell.value === undefined || String(cell.value).trim() === '') && header !== '') {
        cell.value = header;
      }
    });
  }

  const outputRow = row.map(normalizeMainExcelCellValue);
  if (imageColumnNumber > 0) {
    while (outputRow.length < imageColumnNumber - 1) outputRow.push(null);
    if (imageColumnNumber <= outputRow.length) outputRow.splice(imageColumnNumber - 1, 0, null);
    else outputRow[imageColumnNumber - 1] = null;
  }

  const excelRow = sheet.addRow(outputRow);
  styleMainCompactExcelSheet(sheet, excelRow);
  const imageAdded = imageColumnNumber > 0
    ? addMainExcelThumbnail(workbook, sheet, excelRow, imageColumnNumber, thumbnail)
    : false;
  return { excelRow, imageColumnNumber, imageAdded };
}

module.exports = {
  MAX_MAIN_THUMBNAIL_BYTES,
  MAIN_COMPACT_EXCEL_COLUMN_WIDTHS,
  MAIN_COMPACT_EXCEL_HEADER_FILL_ARGB,
  MAIN_COMPACT_EXCEL_HEADERS,
  MAIN_EXCEL_IMAGE_MAX_DISPLAY_PX,
  MAIN_EXCEL_IMAGE_ROW_HEIGHT,
  MAIN_EXCEL_IMAGE_COLUMN_WIDTH,
  MAIN_IMAGE_COLUMN_NUMBER,
  MAIN_SESSION_ID_PATTERN,
  MAIN_SESSION_MANIFEST_MARKER,
  appendMainExcelRow,
  formatMainExcelSessionSheetName,
  insertMainImageColumn,
  isValidXlsxWorkbook,
  parseMainExcelThumbnail,
  placeNewExcelWorksheetFirst,
  resolveMainExcelSessionSheet,
  serializeExcelFileWrite,
  shiftFormulaForInsertedColumn,
  styleMainCompactExcelSheet,
  writeExcelWorkbookSafely
};
