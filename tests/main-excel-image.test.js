'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');
const ExcelJS = require('exceljs');
const JSZip = require('jszip');
const {
  appendMainExcelRow,
  formatMainExcelSessionSheetName,
  isValidXlsxWorkbook,
  MAIN_COMPACT_EXCEL_COLUMN_WIDTHS,
  MAIN_COMPACT_EXCEL_HEADER_FILL_ARGB,
  MAIN_COMPACT_EXCEL_HEADERS,
  MAIN_SESSION_ID_PATTERN,
  MAIN_SESSION_MANIFEST_MARKER,
  parseMainExcelThumbnail,
  resolveMainExcelSessionSheet,
  serializeExcelFileWrite,
  shiftFormulaForInsertedColumn,
  writeExcelWorkbookSafely
} = require('../lib/mainExcelExport');

const ONE_PIXEL_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6ic8AAAAASUVORK5CYII=';
const SESSION_ONE = '11111111-1111-4111-8111-111111111111';
const SESSION_TWO = '22222222-2222-4222-8222-222222222222';

function findPythonWithOpenpyxl() {
  const candidates = [
    process.env.OCC_PYTHON,
    path.join(os.homedir(), 'miniconda3', 'envs', 'cnc', 'python.exe'),
    path.join(os.homedir(), 'Miniconda3-occt', 'envs', 'occ', 'python.exe'),
    'python'
  ].filter(Boolean);
  for (const candidate of [...new Set(candidates)]) {
    const probe = spawnSync(candidate, ['-c', 'import openpyxl'], {
      encoding: 'utf8',
      windowsHide: true
    });
    if (!probe.error && probe.status === 0) return candidate;
  }
  return null;
}

function findPythonBackendRuntime() {
  const candidates = [
    process.env.OCC_PYTHON,
    path.join(os.homedir(), 'miniconda3', 'envs', 'cnc', 'python.exe'),
    path.join(os.homedir(), 'Miniconda3-occt', 'envs', 'occ', 'python.exe'),
    'python'
  ].filter(Boolean);
  for (const candidate of [...new Set(candidates)]) {
    const probe = spawnSync(candidate, ['-c', 'import flask, openpyxl'], {
      encoding: 'utf8',
      windowsHide: true
    });
    if (!probe.error && probe.status === 0) return candidate;
  }
  return null;
}

function addSessionManifest(workbook, {
  name = '__CNC_MAIN_SESSIONS',
  headers = ['Session ID', 'Worksheet Name', 'Worksheet ID'],
  rows = [],
  marker = MAIN_SESSION_MANIFEST_MARKER
} = {}) {
  const manifest = workbook.addWorksheet(name, { state: 'veryHidden' });
  manifest.state = 'veryHidden';
  if (marker !== undefined) manifest.getCell('A1').value = marker;
  if (headers !== undefined) manifest.getRow(2).values = headers;
  for (const row of rows) manifest.addRow(row);
  return manifest;
}

function snapshotWorkbookStructure(workbook) {
  return workbook.worksheets.map(sheet => ({
    id: sheet.id,
    name: sheet.name,
    state: sheet.state,
    rowCount: sheet.rowCount,
    columnCount: sheet.columnCount,
    rows: Array.from({ length: sheet.rowCount }, (_, index) => sheet.getRow(index + 1).values.slice(1))
  }));
}

test('main page wires its current 3D view into every Excel writer', () => {
  const root = path.join(__dirname, '..');
  const page = fs.readFileSync(path.join(root, 'CNC_Costify_AI_V6.html'), 'utf8');
  const electron = fs.readFileSync(path.join(root, 'electron', 'main.js'), 'utf8');
  const server = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
  const python = fs.readFileSync(path.join(root, 'server.py'), 'utf8');

  assert.match(page, /function captureStep3DExcelThumbnail\(\)/);
  assert.match(page, /const maxSourcePx = 720/);
  assert.match(page, /thumbnailHeader: currentLang === 'th' \? 'รูป' : 'Image'/);
  assert.match(page, /window\.api\.saveToExcel\(excelPayload\)/);
  assert.match(page, /body: JSON\.stringify\(excelPayload\)/);
  assert.match(page, /const MAIN_EXCEL_SESSION_STORAGE_KEY = 'cnc\.mainExcelSheetSession\.v2'/);
  assert.match(page, /let mainExcelSheetSessionId = loadMainExcelSheetSessionId\(\)/);
  assert.match(page, /const sheetSessionId = mainExcelSheetSessionId/);
  assert.match(page, /sheetSessionId\s*\n?\s*\}/);
  assert.match(page, /clearResultsBtn'[\s\S]*beginNextMainExcelSheetSession\(\)[\s\S]*clearAllFields\(\)/);
  assert.equal((page.match(/mainExcelSheetSessionId\s*=/g) || []).length, 2,
    'only initialization and the explicit Start New action may rotate the quote-session id');
  assert.match(electron, /appendMainExcelRow\(\{/);
  assert.match(electron, /resolveMainExcelSessionSheet\(workbook, sheetSessionId\)/);
  assert.match(electron, /INVALID_EXCEL_SESSION/);
  assert.match(electron, /SESSION_MANIFEST_CONFLICT/);
  assert.match(electron, /return \{ ok: true, sheetName \}/);
  assert.match(server, /appendMainExcelRow\(\{/);
  assert.match(server, /resolveMainExcelSessionSheet\(workbook, sheetSessionId\)/);
  assert.match(server, /INVALID_EXCEL_SESSION/);
  assert.match(server, /SESSION_MANIFEST_CONFLICT/);
  assert.match(server, /status\(409\)/);
  assert.match(server, /res\.json\(\{ ok: true, sheetName \}\)/);
  assert.match(python, /sheet\.add_image\(excel_image/);
  assert.match(python, /image_column = 2/);
  assert.match(python, /_resolve_openpyxl_main_session_sheet\([\s\S]*?wb,[\s\S]*?sheet_session_id/);
  assert.match(python, /INVALID_EXCEL_SESSION/);
  assert.match(python, /'sheetName': sheet_name/);
  assert.match(page, /function showExcelFileBusyMessage\(\)/);
  assert.match(page, /ไฟล์ Excel กำลังเปิดอยู่ กรุณาปิดไฟล์ก่อนแล้วลองใหม่อีกครั้ง/);
  assert.match(page, /Excel file is open\. Please close it and try again\./);
  assert.match(page, /function showExcelSessionConflictMessage\(\)/);
  assert.match(page, /ข้อมูลรอบงานในไฟล์ Excel ไม่สอดคล้องกัน/);
  assert.equal((page.match(/errCode === 'SESSION_MANIFEST_CONFLICT'/g) || []).length, 2,
    'both Electron IPC and browser fallback must explain session-manifest conflicts');
  assert.match(electron, /error: 'FILE_BUSY'/);
  assert.match(electron, /\['EBUSY', 'EPERM', 'EACCES'\]/);
  assert.match(electron, /writeExcelWorkbookSafely\(workbook, filePath, \{/);
  assert.match(electron, /createRecoverySnapshot: orphanMappingsRepaired > 0/);
  assert.match(server, /writeExcelWorkbookSafely\(workbook, filePath, \{/);
  assert.match(server, /createRecoverySnapshot: orphanMappingsRepaired > 0/);
  assert.match(electron, /serializeExcelFileWrite\(filePath/);
  assert.match(server, /serializeExcelFileWrite\(filePath/);
  assert.match(python, /_save_openpyxl_workbook_safely\([\s\S]*?wb,[\s\S]*?file_path,/);
  assert.match(python, /create_recovery_snapshot=orphan_mappings_repaired > 0/);
});

test('main Excel export keeps one worksheet per quote round and leaves legacy Data untouched', async () => {
  const workbook = new ExcelJS.Workbook();
  const legacy = workbook.addWorksheet('Data');
  legacy.addRow(['LEGACY']);
  const sessionTime = new Date(2026, 8, 4, 21, 30, 15, 123);
  const preferredName = formatMainExcelSessionSheetName(sessionTime, SESSION_ONE);
  assert.match(preferredName, /^STEP 04-09-26 21\.30 [0-9A-F]{6}$/);
  assert.ok(preferredName.length <= 31);

  // A customer sheet that differs only by case must never be adopted as a
  // Costify session sheet. Excel worksheet names are case-insensitive.
  const customerCollision = workbook.addWorksheet(preferredName.replace(/^STEP/, 'step'));
  customerCollision.getCell('A1').value = 'CUSTOMER-SHEET';

  const first = resolveMainExcelSessionSheet(workbook, SESSION_ONE, sessionTime);
  assert.notEqual(first.sheetName.toLocaleLowerCase('en-US'), preferredName.toLocaleLowerCase('en-US'));
  assert.match(first.sheetName, /~2 [0-9A-F]{6}$/);
  assert.equal(first.created, true);
  assert.equal(first.legacy, false);
  assert.notEqual(first.sheet, customerCollision);
  assert.equal(customerCollision.getCell('A1').value, 'CUSTOMER-SHEET');
  appendMainExcelRow({
    workbook,
    sheet: first.sheet,
    headers: ['Date', 'Workpiece Name'],
    row: ['first', 'PART-01'],
    thumbnailProvided: true
  });

  const sameRound = resolveMainExcelSessionSheet(workbook, SESSION_ONE, new Date(sessionTime.getTime() + 1000));
  assert.equal(sameRound.sheet, first.sheet);
  assert.equal(sameRound.created, false);
  appendMainExcelRow({
    workbook,
    sheet: sameRound.sheet,
    headers: ['Date', 'Workpiece Name'],
    row: ['second', 'PART-02'],
    thumbnailProvided: true
  });

  // Start New rotates the UUID. A second round in the same minute must still
  // receive a different sheet.
  const nextRound = resolveMainExcelSessionSheet(workbook, SESSION_TWO, sessionTime);
  assert.notEqual(nextRound.sheetName, first.sheetName);
  assert.equal(nextRound.created, true);
  assert.equal(first.sheet.rowCount, 3);
  assert.equal(nextRound.sheet.rowCount, 0);
  assert.equal(legacy.rowCount, 1);
  assert.equal(legacy.getCell('A1').value, 'LEGACY');

  const manifest = workbook.worksheets.find(sheet => sheet.getCell('A1').value === MAIN_SESSION_MANIFEST_MARKER);
  assert.ok(manifest, 'session ownership must be persisted in a manifest');
  assert.equal(manifest.state, 'veryHidden');
  assert.deepEqual(manifest.getRow(2).values.slice(1), ['Session ID', 'Worksheet Name', 'Worksheet ID']);
  assert.equal(manifest.getCell('A3').value, SESSION_ONE);
  assert.equal(manifest.getCell('B3').value, first.sheetName);
  assert.equal(manifest.getCell('A4').value, SESSION_TWO);
  assert.equal(manifest.getCell('B4').value, nextRound.sheetName);

  const sheetCountBeforeInvalidRequests = workbook.worksheets.length;
  for (const invalidSessionId of [null, '', 'Data', {}, '11111111-1111-1111-8111-111111111111']) {
    assert.throws(
      () => resolveMainExcelSessionSheet(workbook, invalidSessionId, sessionTime),
      error => error?.code === 'INVALID_EXCEL_SESSION'
    );
  }
  assert.equal(workbook.worksheets.length, sheetCountBeforeInvalidRequests,
    'an explicitly invalid session id must fail closed without creating a sheet');

  // Omitting the new field is the compatibility path for older clients.
  const legacyFallback = resolveMainExcelSessionSheet(workbook, undefined, sessionTime);
  assert.equal(legacyFallback.sheet, legacy);
  assert.equal(legacyFallback.sheetName, 'Data');
  assert.equal(legacyFallback.legacy, true);
  assert.match(SESSION_ONE, MAIN_SESSION_ID_PATTERN);

  const saved = await workbook.xlsx.writeBuffer();
  const reopened = new ExcelJS.Workbook();
  await reopened.xlsx.load(saved);
  const reopenedManifest = reopened.worksheets.find(
    sheet => sheet.getCell('A1').value === MAIN_SESSION_MANIFEST_MARKER
  );
  assert.ok(reopenedManifest);
  assert.equal(reopenedManifest.state, 'veryHidden');
  const persistedRound = resolveMainExcelSessionSheet(reopened, SESSION_ONE, sessionTime);
  assert.equal(persistedRound.created, false);
  assert.equal(persistedRound.sheetName, first.sheetName);
  assert.equal(reopened.getWorksheet(first.sheetName).getCell('C2').value, 'PART-01');
  assert.equal(reopened.getWorksheet(first.sheetName).getCell('C3').value, 'PART-02');
  assert.equal(reopened.getWorksheet('Data').getCell('A1').value, 'LEGACY');
  assert.equal(reopened.getWorksheet(customerCollision.name).getCell('A1').value, 'CUSTOMER-SHEET');
});

test('session worksheet collision counters preserve the complete UUID ownership hash', () => {
  const workbook = new ExcelJS.Workbook();
  const sessionTime = new Date(2026, 8, 4, 21, 30, 15, 123);
  const expectedHash = formatMainExcelSessionSheetName(sessionTime, SESSION_ONE).slice(-6);

  for (let collisionIndex = 1; collisionIndex <= 1000; collisionIndex += 1) {
    const occupiedName = formatMainExcelSessionSheetName(sessionTime, SESSION_ONE, collisionIndex);
    assert.ok(occupiedName.length <= 31, `collision ${collisionIndex} must fit Excel's sheet-name limit`);
    assert.equal(occupiedName.slice(-6), expectedHash, `collision ${collisionIndex} must preserve the complete hash`);
    workbook.addWorksheet(occupiedName);
  }

  const created = resolveMainExcelSessionSheet(workbook, SESSION_ONE, sessionTime);
  assert.equal(created.created, true);
  assert.equal(created.sheetName, formatMainExcelSessionSheetName(sessionTime, SESSION_ONE, 1001));
  assert.ok(created.sheetName.length <= 31);
  assert.equal(created.sheetName.slice(-6), expectedHash);
});

test('Node session ownership survives an openpyxl round-trip that renumbers worksheet ids', async () => {
  const python = findPythonWithOpenpyxl();
  assert.ok(python, 'a Python runtime with openpyxl is required for the cross-runtime regression');
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cnc-main-session-openpyxl-'));
  const workbookPath = path.join(tempDir, 'round-trip.xlsx');
  const sessionTime = new Date(2026, 8, 4, 21, 30, 15, 123);

  try {
    const created = new ExcelJS.Workbook();
    created.addWorksheet('Data').addRow(['LEGACY']);
    const first = resolveMainExcelSessionSheet(created, SESSION_ONE, sessionTime);
    appendMainExcelRow({
      workbook: created,
      sheet: first.sheet,
      headers: ['Date', 'Workpiece Name'],
      row: ['first', 'PART-OPENPYXL']
    });
    const createdManifest = created.worksheets.find(
      sheet => sheet.getCell('A1').value === MAIN_SESSION_MANIFEST_MARKER
    );
    const storedWorksheetId = Number(createdManifest.getCell('C3').value);
    assert.equal(storedWorksheetId, first.sheet.id);
    await created.xlsx.writeFile(workbookPath);

    // openpyxl assigns worksheet ids from the saved order. Moving the mapped
    // sheet to the first position makes its current id differ from the
    // advisory id persisted by ExcelJS in manifest column C.
    execFileSync(python, ['-c', [
      'import sys',
      'from openpyxl import load_workbook',
      'book_path, mapped_name = sys.argv[1], sys.argv[2]',
      'wb = load_workbook(book_path)',
      'mapped = wb[mapped_name]',
      'wb._sheets.remove(mapped)',
      'wb._sheets.insert(0, mapped)',
      'wb.active = 0',
      'wb.save(book_path)'
    ].join('\n'), workbookPath, first.sheetName], { windowsHide: true });

    const reopened = new ExcelJS.Workbook();
    await reopened.xlsx.readFile(workbookPath);
    const reopenedManifest = reopened.worksheets.find(
      sheet => sheet.getCell('A1').value === MAIN_SESSION_MANIFEST_MARKER
    );
    const mappedBeforeResolve = reopened.getWorksheet(first.sheetName);
    assert.ok(mappedBeforeResolve);
    assert.notEqual(mappedBeforeResolve.id, Number(reopenedManifest.getCell('C3').value),
      'fixture must reproduce worksheet-id renumbering rather than merely resave the file');
    const sheetCountBeforeResolve = reopened.worksheets.length;

    const reused = resolveMainExcelSessionSheet(reopened, SESSION_ONE, sessionTime);
    assert.equal(reused.created, false);
    assert.equal(reused.sheet, mappedBeforeResolve);
    assert.equal(reused.sheetName, first.sheetName);
    assert.equal(reopened.worksheets.length, sheetCountBeforeResolve);
    assert.equal(reopenedManifest.getCell('C3').value, mappedBeforeResolve.id,
      'a stale advisory worksheet id may be refreshed after ownership is verified by UUID and name hash');
    assert.equal(reused.sheet.getCell('B2').value, 'PART-OPENPYXL');
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('ambiguous or corrupt session manifests fail closed before workbook mutation', () => {
  const sessionTime = new Date(2026, 8, 4, 21, 30, 15, 123);
  const firstName = formatMainExcelSessionSheetName(sessionTime, SESSION_ONE);
  const secondName = formatMainExcelSessionSheetName(sessionTime, SESSION_TWO);
  const laterFirstName = formatMainExcelSessionSheetName(
    new Date(sessionTime.getTime() + 60_000),
    SESSION_ONE
  );
  const makeWorkbook = () => {
    const workbook = new ExcelJS.Workbook();
    workbook.addWorksheet('Data').addRow(['DO-NOT-MUTATE']);
    return workbook;
  };

  const fixtures = [
    {
      name: 'marker-only manifest',
      build() {
        const workbook = makeWorkbook();
        const manifest = workbook.addWorksheet('__CNC_MAIN_SESSIONS', { state: 'veryHidden' });
        manifest.state = 'veryHidden';
        manifest.getCell('A1').value = MAIN_SESSION_MANIFEST_MARKER;
        return workbook;
      }
    },
    {
      name: 'wrong manifest schema',
      build() {
        const workbook = makeWorkbook();
        addSessionManifest(workbook, { headers: ['Session', 'Sheet', 'ID'] });
        return workbook;
      }
    },
    {
      name: 'duplicate marker manifests',
      build() {
        const workbook = makeWorkbook();
        addSessionManifest(workbook, { name: '__CNC_MAIN_SESSIONS' });
        addSessionManifest(workbook, { name: '__CNC_MAIN_SESSIONS_2' });
        return workbook;
      }
    },
    {
      name: 'duplicate UUID mappings',
      build() {
        const workbook = makeWorkbook();
        const firstTarget = workbook.addWorksheet(firstName);
        const secondTarget = workbook.addWorksheet(laterFirstName);
        addSessionManifest(workbook, {
          rows: [
            [SESSION_ONE, firstTarget.name, firstTarget.id],
            [SESSION_ONE.toUpperCase(), secondTarget.name, secondTarget.id]
          ]
        });
        return workbook;
      }
    },
    {
      name: 'duplicate target mappings',
      build() {
        const workbook = makeWorkbook();
        const target = workbook.addWorksheet(firstName);
        addSessionManifest(workbook, {
          rows: [
            [SESSION_ONE, target.name, target.id],
            [SESSION_TWO, target.name.toLowerCase(), target.id]
          ]
        });
        return workbook;
      }
    },
    {
      name: 'mapped target name inconsistent with UUID hash',
      build() {
        const workbook = makeWorkbook();
        const wrongTarget = workbook.addWorksheet(secondName);
        addSessionManifest(workbook, { rows: [[SESSION_ONE, wrongTarget.name, wrongTarget.id]] });
        return workbook;
      }
    },
    {
      name: 'customer worksheet that merely ends with the UUID hash',
      build() {
        const workbook = makeWorkbook();
        const hash = firstName.slice(-6);
        const customerTarget = workbook.addWorksheet(`Customer Ledger ${hash}`);
        customerTarget.getCell('A1').value = 'DO NOT TOUCH';
        addSessionManifest(workbook, { rows: [[SESSION_ONE, customerTarget.name, customerTarget.id]] });
        return workbook;
      }
    }
  ];

  for (const fixture of fixtures) {
    const workbook = fixture.build();
    const before = snapshotWorkbookStructure(workbook);
    assert.throws(
      () => resolveMainExcelSessionSheet(workbook, SESSION_ONE, sessionTime),
      error => error?.code === 'SESSION_MANIFEST_CONFLICT',
      fixture.name
    );
    assert.deepEqual(snapshotWorkbookStructure(workbook), before,
      `${fixture.name} must be rejected before any worksheet or manifest mutation`);
  }
});

test('valid orphan session mappings are cleared and the current quote round is recreated safely', async () => {
  const workbook = new ExcelJS.Workbook();
  const legacy = workbook.addWorksheet('Data');
  legacy.addRow(['LEGACY', 'DO-NOT-MUTATE']);
  const customer = workbook.addWorksheet('PDF 04-09-26 20.10');
  customer.addRow(['CUSTOMER', 'DO-NOT-MUTATE']);
  const sessionTime = new Date(2026, 8, 5, 12, 7, 0, 0);
  const firstName = formatMainExcelSessionSheetName(sessionTime, SESSION_ONE);
  const secondName = formatMainExcelSessionSheetName(sessionTime, SESSION_TWO);
  const manifest = addSessionManifest(workbook, {
    rows: [
      [SESSION_ONE, firstName, 99],
      [SESSION_TWO, secondName, 100]
    ]
  });
  const legacyBefore = snapshotWorkbookStructure(workbook).filter(sheet => sheet.name !== manifest.name);

  const resolved = resolveMainExcelSessionSheet(workbook, SESSION_ONE, sessionTime);
  assert.equal(resolved.created, true);
  assert.equal(resolved.sheetName, firstName,
    'a missing app-owned target name may be reused after its stale mapping is cleared');
  assert.deepEqual(manifest.getRow(3).values.slice(1), [], 'first orphan row must be cleared');
  assert.deepEqual(manifest.getRow(4).values.slice(1), [], 'second orphan row must be cleared');
  assert.equal(manifest.getCell('A5').value, SESSION_ONE);
  assert.equal(manifest.getCell('B5').value, firstName);
  assert.equal(manifest.getCell('C5').value, resolved.sheet.id);
  assert.equal(manifest.state, 'veryHidden');
  assert.deepEqual(
    snapshotWorkbookStructure(workbook)
      .filter(sheet => ['Data', 'PDF 04-09-26 20.10'].includes(sheet.name)),
    legacyBefore,
    'orphan recovery must not change any non-manifest customer worksheet'
  );

  appendMainExcelRow({
    workbook,
    sheet: resolved.sheet,
    headers: ['Date', 'Workpiece Name'],
    row: ['now', 'RECOVERED-PART']
  });
  const saved = await workbook.xlsx.writeBuffer();
  const reopened = new ExcelJS.Workbook();
  await reopened.xlsx.load(saved);
  const reused = resolveMainExcelSessionSheet(reopened, SESSION_ONE, sessionTime);
  assert.equal(reused.created, false);
  assert.equal(reused.orphanMappingsRepaired, 0);
  assert.equal(reused.sheetName, firstName);
  assert.equal(reused.sheet.getCell('B2').value, 'RECOVERED-PART');
});

test('orphan cleanup remains fail-closed when the manifest also contains ambiguous metadata', () => {
  const workbook = new ExcelJS.Workbook();
  workbook.addWorksheet('Data').addRow(['DO-NOT-MUTATE']);
  const sessionTime = new Date(2026, 8, 5, 12, 7, 0, 0);
  const firstName = formatMainExcelSessionSheetName(sessionTime, SESSION_ONE);
  addSessionManifest(workbook, {
    rows: [
      [SESSION_ONE, firstName, 99],
      [SESSION_ONE.toUpperCase(), firstName, 100]
    ]
  });
  const before = snapshotWorkbookStructure(workbook);

  assert.throws(
    () => resolveMainExcelSessionSheet(workbook, SESSION_ONE, sessionTime),
    error => error?.code === 'SESSION_MANIFEST_CONFLICT'
  );
  assert.deepEqual(snapshotWorkbookStructure(workbook), before,
    'no orphan row may be cleared until every manifest row has passed validation');
});

test('openpyxl fallback clears only valid orphan mappings and preserves customer sheets', () => {
  const python = findPythonBackendRuntime();
  assert.ok(python, 'a Python runtime with Flask and openpyxl is required for the fallback regression');
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cnc-main-orphan-openpyxl-'));
  const workbookPath = path.join(tempDir, 'fallback-repair.xlsx');

  try {
    const script = [
      'import os, sys, zipfile',
      'from datetime import datetime',
      'sys.path.insert(0, sys.argv[1])',
      'import server',
      'from openpyxl import Workbook, load_workbook',
      'session_one, session_two = sys.argv[2], sys.argv[3]',
      'target_path = sys.argv[4]',
      'stamp = datetime(2026, 9, 5, 12, 7, 0)',
      'wb = Workbook()',
      'data = wb.active',
      "data.title = 'Data'",
      "data.append(['LEGACY', 'DO-NOT-MUTATE'])",
      "customer = wb.create_sheet('PDF 04-09-26 20.10')",
      "customer.append(['CUSTOMER', 'DO-NOT-MUTATE'])",
      "manifest = wb.create_sheet('__CNC_MAIN_SESSIONS')",
      "manifest.sheet_state = 'veryHidden'",
      'manifest.cell(1, 1).value = server._MAIN_EXCEL_SESSION_MANIFEST_MARKER',
      "manifest.append(['Session ID', 'Worksheet Name', 'Worksheet ID'])",
      'first_name = server._format_main_excel_session_sheet_name(stamp, session_one)',
      'second_name = server._format_main_excel_session_sheet_name(stamp, session_two)',
      'manifest.append([session_one, first_name, 99])',
      'manifest.append([session_two, second_name, 100])',
      'sheet, sheet_name, repaired = server._resolve_openpyxl_main_session_sheet(wb, session_one, stamp)',
      'assert repaired == 2',
      'assert sheet_name == first_name',
      'assert [manifest.cell(3, col).value for col in range(1, 4)] == [None, None, None]',
      'assert [manifest.cell(4, col).value for col in range(1, 4)] == [None, None, None]',
      'assert manifest.cell(5, 1).value == session_one',
      'assert manifest.cell(5, 2).value == first_name',
      "assert data['A1'].value == 'LEGACY' and data['B1'].value == 'DO-NOT-MUTATE'",
      "assert customer['A1'].value == 'CUSTOMER' and customer['B1'].value == 'DO-NOT-MUTATE'",
      "assert manifest.sheet_state == 'veryHidden'",
      'reused, reused_name, repaired_again = server._resolve_openpyxl_main_session_sheet(wb, session_one, stamp)',
      'assert repaired_again == 0',
      'assert reused is sheet and reused_name == first_name',
      'recovery = Workbook()',
      "recovery.active.title = 'Data'",
      "recovery.active['A1'] = 'RECOVERY-DATA'",
      "recovery.create_sheet('STEP PREVIOUS')['A1'] = 'RECOVERY-STEP'",
      "recovery.save(target_path + '.bak')",
      "with open(target_path + '.bak', 'rb') as handle:",
      '    recovery_bytes = handle.read()',
      'degraded = Workbook()',
      "degraded.active.title = 'PDF CURRENT'",
      "degraded.active['A1'] = 'CURRENT-BEFORE-REPAIR'",
      'degraded.save(target_path)',
      "with open(target_path, 'rb') as handle:",
      '    degraded_bytes = handle.read()',
      'recovery_snapshot = server._save_openpyxl_workbook_safely(wb, target_path, create_recovery_snapshot=True)',
      'assert recovery_snapshot is not None',
      "with open(recovery_snapshot, 'rb') as handle:",
      '    assert handle.read() == recovery_bytes',
      "with open(target_path + '.bak', 'rb') as handle:",
      '    assert handle.read() == degraded_bytes',
      'reopened = load_workbook(target_path)',
      "assert reopened['Data']['A1'].value == 'LEGACY'",
      'assert reopened[first_name] is not None',
      'reopened_sheet, reopened_name, repaired_after_save = server._resolve_openpyxl_main_session_sheet(reopened, session_one, stamp)',
      'assert repaired_after_save == 0',
      "reopened_sheet.append(['SECOND-SAVE'])",
      "with open(target_path, 'rb') as handle:",
      '    first_repaired_bytes = handle.read()',
      'server._save_openpyxl_workbook_safely(reopened, target_path)',
      "with open(target_path + '.bak', 'rb') as handle:",
      '    assert handle.read() == first_repaired_bytes',
      "with open(recovery_snapshot, 'rb') as handle:",
      '    assert handle.read() == recovery_bytes',
      "corrupt_path = target_path + '.corrupt.xlsx'",
      "with zipfile.ZipFile(corrupt_path, 'w') as archive:",
      "    archive.writestr('[Content_Types].xml', '<Types>')",
      "    archive.writestr('xl/workbook.xml', '<workbook>')",
      'assert server._is_valid_xlsx_file(corrupt_path) is False',
      "print('PYTHON_ORPHAN_OK')"
    ].join('\n');
    const result = execFileSync(python, [
      '-c', script, path.join(__dirname, '..'), SESSION_ONE, SESSION_TWO, workbookPath
    ], {
      cwd: tempDir,
      encoding: 'utf8',
      windowsHide: true,
      env: {
        ...process.env,
        USERPROFILE: tempDir,
        LOCALAPPDATA: path.join(tempDir, 'LocalAppData'),
        ProgramData: path.join(tempDir, 'ProgramData')
      }
    });
    assert.match(result, /PYTHON_ORPHAN_OK/);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('main Excel export appends one compact 3D image column without changing data order', () => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Data');
  const result = appendMainExcelRow({
    workbook,
    sheet,
    headers: ['Date', 'Workpiece Name', 'Material'],
    row: ['now', 'PART-01', 'A6061'],
    thumbnailHeader: 'รูป',
    thumbnail: { dataUrl: ONE_PIXEL_PNG, width: 120, height: 60 },
    thumbnailProvided: true
  });

  assert.deepEqual(sheet.getRow(1).values.slice(1), ['Date', 'รูป', 'Workpiece Name', 'Material']);
  assert.deepEqual(sheet.getRow(2).values.slice(1), ['now', , 'PART-01', 'A6061']);
  assert.equal(sheet.getCell('B2').value, null);
  assert.equal(result.imageColumnNumber, 2);
  assert.equal(result.imageAdded, true);
  assert.equal(sheet.getColumn(2).width, 13.65);
  assert.equal(sheet.getRow(2).height, 68.25);
  assert.equal(sheet.getImages().length, 1);
  assert.equal(sheet.getImages()[0].range.ext.width, 81.9);
  assert.equal(sheet.getImages()[0].range.ext.height, 40.95);
  assert.equal(sheet.getImages()[0].range.editAs, 'oneCell');
});

test('only Home Excel drawing sizes shrink 30% with wide, square and tall images inside their own rows', async () => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('STEP Images');
  const baseHeaders = MAIN_COMPACT_EXCEL_HEADERS.filter((_, index) => index !== 1);
  const fixtures = [
    { width: 120, height: 60, displayWidth: 81.9, displayHeight: 40.95 },
    { width: 60, height: 60, displayWidth: 81.9, displayHeight: 81.9 },
    { width: 60, height: 120, displayWidth: 40.95, displayHeight: 81.9 }
  ];
  for (const [index, fixture] of fixtures.entries()) {
    appendMainExcelRow({
      workbook, sheet, headers: baseHeaders,
      row: ['now', `PART-${index + 1}`, 'A5083', '19 x 220 x 410', 1050, 2140, 1, 3190, 'Includes material', 'Anodize'],
      thumbnailHeader: 'Image', thumbnailProvided: true,
      thumbnail: { dataUrl: ONE_PIXEL_PNG, width: fixture.width, height: fixture.height }
    });
  }
  const saved = await workbook.xlsx.writeBuffer();
  const zip = await JSZip.loadAsync(saved);
  const drawing = await zip.file('xl/drawings/drawing1.xml').async('string');
  const anchors = [...drawing.matchAll(/<xdr:oneCellAnchor[^>]*>([\s\S]*?)<\/xdr:oneCellAnchor>/g)];
  assert.equal(anchors.length, fixtures.length);
  for (const [index, match] of anchors.entries()) {
    const anchor = match[1];
    const fixture = fixtures[index];
    assert.match(anchor, /<xdr:col>1<\/xdr:col>/);
    assert.match(anchor, new RegExp(`<xdr:row>${index + 1}<\\/xdr:row>`));
    const ext = anchor.match(/<xdr:ext cx="(\d+)" cy="(\d+)"/);
    assert.ok(ext, 'saved DrawingML must contain the actual display dimensions');
    assert.ok(Math.abs(Number(ext[1]) - fixture.displayWidth * 9525) < 1);
    assert.ok(Math.abs(Number(ext[2]) - fixture.displayHeight * 9525) < 1);
    const columnOffset = Number(anchor.match(/<xdr:colOff>(\d+)<\/xdr:colOff>/)[1]);
    const rowOffset = Number(anchor.match(/<xdr:rowOff>(\d+)<\/xdr:rowOff>/)[1]);
    assert.ok(columnOffset >= 0 && columnOffset + Number(ext[1]) < 13.65 * 7 * 9525);
    assert.ok(rowOffset >= 0 && rowOffset + Number(ext[2]) < 68.25 * 96 / 72 * 9525);
  }
  const reopened = new ExcelJS.Workbook();
  await reopened.xlsx.load(saved);
  const verified = reopened.getWorksheet('STEP Images');
  assert.equal(verified.columnCount, 11);
  assert.equal(verified.getColumn(2).width, 13.65);
  assert.deepEqual(Array.from({ length: 11 }, (_, index) => verified.getColumn(index + 1).width),
    [20, 13.65, 22, 13, 22, 18, 23, 10, 18, 42, 30]);
  fixtures.forEach((_, index) => {
    const rowNumber = index + 2;
    assert.equal(verified.getRow(rowNumber).height, 68.25);
    assert.equal(verified.getCell(`F${rowNumber}`).value, 1050);
    assert.equal(verified.getCell(`G${rowNumber}`).value, 2140);
    assert.equal(verified.getCell(`H${rowNumber}`).value, 1);
    assert.equal(verified.getCell(`I${rowNumber}`).value, 3190);
    assert.equal(verified.getCell(`K${rowNumber}`).value, 'Anodize');
  });
});

test('smaller Home saves preserve existing large images, row heights and customer column widths', async () => {
  for (const custom of [false, true]) {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Existing');
    const headers = custom
      ? ['Date', 'Image', 'Workpiece Name', 'Material', 'Customer Field']
      : [...MAIN_COMPACT_EXCEL_HEADERS];
    const oldRow = custom
      ? ['old', null, 'OLD-PART', 'S45C', { formula: 'LEN(C2)' }]
      : ['old', null, 'OLD-PART', 'S45C', '10 x 20 x 30', 100, 200, 2, 600, 'Includes material', 'Anodize'];
    sheet.addRow(headers);
    sheet.addRow(oldRow);
    sheet.getColumn(2).width = custom ? 25 : 19.5;
    sheet.getRow(2).height = custom ? 123 : 97.5;
    const imageId = workbook.addImage({ base64: ONE_PIXEL_PNG, extension: 'png' });
    sheet.addImage(imageId, { tl: { col: 1, row: 1 }, ext: { width: 117, height: 58.5 }, editAs: 'oneCell' });
    const customer = workbook.addWorksheet('Customer PDF');
    customer.addRow(['Keep', 123.45, { formula: 'B1*2' }]);
    customer.getColumn(1).width = 38;
    customer.getRow(1).height = 55;
    const existing = new ExcelJS.Workbook();
    await existing.xlsx.load(await workbook.xlsx.writeBuffer());
    const target = existing.getWorksheet('Existing');
    appendMainExcelRow({
      workbook: existing, sheet: target,
      headers: headers.filter((_, index) => index !== 1),
      row: custom ? ['new', 'NEW-PART', 'A5083', 123.45]
        : ['new', 'NEW-PART', 'A5083', '20 x 30 x 40', 50, 100, 3, 450, 'Includes material', ''],
      thumbnailHeader: 'Image', thumbnailProvided: true,
      thumbnail: { dataUrl: ONE_PIXEL_PNG, width: 60, height: 120 }
    });
    const reopened = new ExcelJS.Workbook();
    await reopened.xlsx.load(await existing.xlsx.writeBuffer());
    const result = reopened.getWorksheet('Existing');
    assert.equal(result.getColumn(2).width, custom ? 25 : 19.5);
    assert.equal(result.getRow(2).height, custom ? 123 : 97.5);
    assert.equal(result.getRow(3).height, 68.25);
    assert.equal(result.getCell('C2').value, 'OLD-PART');
    assert.deepEqual(result.getCell('E2').value, oldRow[4]);
    assert.equal(result.getImages()[0].range.ext.width, 117);
    assert.ok(Math.abs(result.getImages()[0].range.ext.height - 58.5) < 1 / 9525);
    assert.ok(Math.abs(result.getImages()[1].range.ext.width - 40.95) < 1 / 9525);
    assert.ok(Math.abs(result.getImages()[1].range.ext.height - 81.9) < 1 / 9525);
    assert.deepEqual(reopened.getWorksheet('Customer PDF').getRow(1).values.slice(1), ['Keep', 123.45, { formula: 'B1*2' }]);
    assert.equal(reopened.getWorksheet('Customer PDF').getColumn(1).width, 38);
    assert.equal(reopened.getWorksheet('Customer PDF').getRow(1).height, 55);
  }
});

test('main customer Excel uses the fixed 11-column schema and blue header band', async () => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('STEP Quote');
  const baseHeaders = MAIN_COMPACT_EXCEL_HEADERS.filter((_, index) => index !== 1);
  const baseRow = [
    '9/5/2026, 11:48:05 AM', 'Cover_Jig RT-0059', 'A6061', '5.00 x 145.00 x 195.00',
    100, 550, 1, 550, "ราคาที่เสนอ เฉพาะค่า CNC+Process ไม่รวม Mat'", ''
  ];

  appendMainExcelRow({
    workbook,
    sheet,
    headers: baseHeaders,
    row: baseRow,
    thumbnailHeader: 'รูป',
    thumbnail: { dataUrl: ONE_PIXEL_PNG, width: 120, height: 60 },
    thumbnailProvided: true
  });

  assert.deepEqual(sheet.getRow(1).values.slice(1), [
    'Date', 'รูป', 'Workpiece Name', 'Material', 'Stock Mat Size (mm)',
    'Material Cost (THB)', 'CNC+Process/ชิ้น (THB)', 'Quantity',
    'Total Price (THB)', 'Price Note', 'Condition Note'
  ]);
  assert.equal(sheet.columnCount, 11);
  assert.deepEqual(sheet.getRow(2).values.slice(1), [
    '9/5/2026, 11:48:05 AM', , 'Cover_Jig RT-0059', 'A6061', '5.00 x 145.00 x 195.00',
    100, 550, 1, 550, "ราคาที่เสนอ เฉพาะค่า CNC+Process ไม่รวม Mat'"
  ]);
  assert.equal(sheet.getCell('K2').value, null);
  assert.equal(sheet.getCell('A1').fill.fgColor.argb, MAIN_COMPACT_EXCEL_HEADER_FILL_ARGB);
  assert.equal(sheet.getCell('A1').font.color.argb, 'FFFFFFFF');
  assert.equal(sheet.getCell('A1').font.bold, true);
  assert.equal(sheet.getCell('A1').alignment.horizontal, 'center');
  assert.deepEqual(
    Array.from({ length: 11 }, (_, index) => sheet.getColumn(index + 1).width),
    [...MAIN_COMPACT_EXCEL_COLUMN_WIDTHS]
  );
  assert.equal(sheet.getCell('F2').numFmt, 'General');
  assert.equal(sheet.getCell('G2').numFmt, 'General');
  assert.equal(sheet.getCell('H2').numFmt, '0');
  assert.equal(sheet.getCell('I2').numFmt, 'General');
  assert.equal(sheet.views[0].state, 'frozen');
  assert.equal(sheet.views[0].ySplit, 1);
  assert.equal(sheet.getRow(2).height, 68.25);

  const persisted = await workbook.xlsx.writeBuffer();
  const reopened = new ExcelJS.Workbook();
  await reopened.xlsx.load(persisted);
  const reopenedSheet = reopened.getWorksheet('STEP Quote');
  assert.equal(reopenedSheet.getCell('A1').fill.fgColor.argb, MAIN_COMPACT_EXCEL_HEADER_FILL_ARGB);
  assert.equal(reopenedSheet.getCell('G2').value, 550);
  assert.equal(reopenedSheet.getImages().length, 1);
});

test('main Excel export preserves legacy columns and reuses the image column on later saves', async () => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Data');
  sheet.addRow(['Date', 'Workpiece Name', 'Material', 'Customer Field']);
  sheet.addRow(['old', 'LEGACY', 'S45C', { formula: 'LEN(B2)' }]);

  appendMainExcelRow({
    workbook,
    sheet,
    headers: ['Date', 'Workpiece Name', 'Material'],
    row: ['new', 'PART-02', 'A5083'],
    thumbnailHeader: 'Image',
    thumbnail: { dataUrl: ONE_PIXEL_PNG, width: 60, height: 60 },
    thumbnailProvided: true
  });
  appendMainExcelRow({
    workbook,
    sheet,
    headers: ['Date', 'Workpiece Name', 'Material'],
    row: ['next', 'PART-03', 'POM']
  });

  assert.equal(sheet.getCell('B1').value, 'Image');
  assert.equal(sheet.getCell('C1').value, 'Workpiece Name');
  assert.equal(sheet.getCell('D1').value, 'Material');
  assert.equal(sheet.getCell('E1').value, 'Customer Field');
  assert.deepEqual(sheet.getCell('E2').value, { formula: 'LEN(C2)' });
  assert.equal(sheet.getCell('B3').value, null);
  assert.equal(sheet.getCell('B4').value, null);
  assert.equal(sheet.getRow(4).getCell(4).value, 'POM');
  assert.equal(sheet.getImages().length, 1);
  assert.equal(sheet.getRow(1).values.slice(1).filter(value => value === 'Image').length, 1);

  const saved = await workbook.xlsx.writeBuffer();
  const reopened = new ExcelJS.Workbook();
  await reopened.xlsx.load(saved);
  assert.equal(reopened.getWorksheet('Data').getCell('E2').formula, 'LEN(C2)');
});

test('main Excel export translates a persisted shared formula group before adding image column B', async () => {
  const original = new ExcelJS.Workbook();
  const originalSheet = original.addWorksheet('Data');
  originalSheet.getRow(1).values = Array.from({ length: 17 }, (_, index) => `Column ${index + 1}`);
  for (let row = 2; row <= 9; row += 1) {
    originalSheet.getCell(`O${row}`).value = row * 10;
    originalSheet.getCell(`P${row}`).value = row;
  }
  originalSheet.getCell('Q2').value = { formula: 'O2*P2', result: 40 };
  originalSheet.fillFormula('Q3:Q9', 'O3*P3', [90, 160, 250, 360, 490, 640, 810]);
  originalSheet.getCell('Q10').value = { formula: 'SUM(Q2:Q9)', result: 2840 };

  // Save/reopen first so the test exercises ExcelJS sharedFormula followers,
  // matching the customer's existing workbook rather than an in-memory-only case.
  const persisted = await original.xlsx.writeBuffer();
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(persisted);
  const sheet = workbook.getWorksheet('Data');
  assert.equal(sheet.getCell('Q4').value.sharedFormula, 'Q3');

  appendMainExcelRow({
    workbook,
    sheet,
    headers: ['Column 1', 'Workpiece Name'],
    row: ['new', 'PART-SHARED'],
    thumbnailHeader: 'Image',
    thumbnail: { dataUrl: ONE_PIXEL_PNG, width: 60, height: 60 },
    thumbnailProvided: true
  });

  const output = await workbook.xlsx.writeBuffer();
  const reopened = new ExcelJS.Workbook();
  await reopened.xlsx.load(output);
  const resultSheet = reopened.getWorksheet('Data');
  assert.equal(resultSheet.columnCount, 18);
  assert.equal(resultSheet.getCell('R2').formula, 'P2*Q2');
  assert.equal(resultSheet.getCell('R3').formula, 'P3*Q3');
  assert.equal(resultSheet.getCell('R4').formula, 'P4*Q4');
  assert.equal(resultSheet.getCell('R9').formula, 'P9*Q9');
  assert.equal(resultSheet.getCell('R10').formula, 'SUM(R2:R9)');
  assert.equal(resultSheet.getCell('R10').result, 2840);
  assert.equal(resultSheet.getCell('B1').value, 'Image');
  assert.equal(resultSheet.getRow(1).values.slice(1).filter(value => value === 'Image').length, 1);
});

test('formula translation shifts Data references, preserves absolute markers and ignores quoted text', () => {
  const options = {
    formulaSheetName: 'Data',
    targetSheetName: 'Data',
    insertedColumnNumber: 2
  };
  assert.equal(
    shiftFormulaForInsertedColumn('A1+$B2+C$3+$D$4+SUM(Q2:Q9)+"Q2"', options),
    'A1+$C2+D$3+$E$4+SUM(R2:R9)+"Q2"'
  );
  assert.equal(
    shiftFormulaForInsertedColumn("'Other Sheet'!Q2+Data!Q2+'Data'!$Q$2", options),
    "'Other Sheet'!Q2+Data!R2+'Data'!$R$2"
  );
  assert.equal(
    shiftFormulaForInsertedColumn('LOG10(A1)+1E10', options),
    'LOG10(A1)+1E10'
  );
  assert.equal(
    shiftFormulaForInsertedColumn('Data!Q2+Q2', {
      ...options,
      formulaSheetName: 'Summary'
    }),
    'Data!R2+Q2'
  );
  assert.equal(
    shiftFormulaForInsertedColumn('ข้อมูล!Q2+Q2', options),
    'ข้อมูล!Q2+R2'
  );
  assert.equal(
    shiftFormulaForInsertedColumn('SUM(B:B)+SUM($B:$D)+Table1[B2]+Table1[[#Headers],[B2]]', options),
    'SUM(C:C)+SUM($C:$E)+Table1[B2]+Table1[[#Headers],[B2]]'
  );
  assert.equal(
    shiftFormulaForInsertedColumn('SUM(Data!B2:D5)+SUM(Data!A2:B5)', {
      ...options,
      formulaSheetName: 'Summary'
    }),
    'SUM(Data!C2:E5)+SUM(Data!A2:C5)'
  );
  assert.equal(
    shiftFormulaForInsertedColumn('[Book.xlsx]Data!B2:D5+Data!B2', {
      ...options,
      formulaSheetName: 'Summary'
    }),
    '[Book.xlsx]Data!B2:D5+Data!C2'
  );
});

test('image-column migration leaves unrelated array formulas untouched and fails closed for affected arrays', () => {
  const workbook = new ExcelJS.Workbook();
  const data = workbook.addWorksheet('Data');
  data.addRow(['Date', 'Workpiece Name']);
  const summary = workbook.addWorksheet('Summary');
  summary.getCell('C1').value = {
    formula: 'SUM(A1:A2)',
    result: 3,
    shareType: 'array',
    ref: 'C1:C1'
  };
  assert.doesNotThrow(() => appendMainExcelRow({
    workbook,
    sheet: data,
    headers: ['Date', 'Workpiece Name'],
    row: ['now', 'ARRAY-SAFE'],
    thumbnailProvided: true
  }));
  assert.equal(summary.getCell('C1').value.shareType, 'array');

  const affectedWorkbook = new ExcelJS.Workbook();
  const affectedData = affectedWorkbook.addWorksheet('Data');
  affectedData.addRow(['Date', 'Workpiece Name']);
  affectedData.getCell('A2').value = {
    formula: 'SUM(B2:B3)',
    result: 3,
    shareType: 'array',
    ref: 'A2:C2'
  };
  assert.throws(() => appendMainExcelRow({
    workbook: affectedWorkbook,
    sheet: affectedData,
    headers: ['Date', 'Workpiece Name'],
    row: ['now', 'ARRAY-BLOCKED'],
    thumbnailProvided: true
  }), /cannot be moved safely/);
  assert.equal(affectedData.getCell('B1').value, 'Workpiece Name');
});

test('safe Excel writer keeps the original intact when serialization fails', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cnc-main-excel-fail-'));
  const targetPath = path.join(tempDir, 'Costify Data.xlsx');
  const originalWorkbook = new ExcelJS.Workbook();
  originalWorkbook.addWorksheet('Data').addRow(['ORIGINAL']);
  await originalWorkbook.xlsx.writeFile(targetPath);
  const originalBytes = fs.readFileSync(targetPath);

  const failingWorkbook = {
    xlsx: {
      async writeFile(tempPath) {
        fs.writeFileSync(tempPath, 'partial');
        throw new Error('simulated serialization failure');
      }
    }
  };
  await assert.rejects(
    writeExcelWorkbookSafely(failingWorkbook, targetPath),
    /simulated serialization failure/
  );
  assert.deepEqual(fs.readFileSync(targetPath), originalBytes);
  assert.equal(fs.existsSync(`${targetPath}.bak`), false);
  fs.rmSync(tempDir, { recursive: true, force: true });
});

test('safe Excel writer replaces the target only after validation and keeps a valid backup', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cnc-main-excel-safe-'));
  const targetPath = path.join(tempDir, 'Costify Data.xlsx');
  const originalWorkbook = new ExcelJS.Workbook();
  originalWorkbook.addWorksheet('Data').addRow(['BEFORE']);
  await originalWorkbook.xlsx.writeFile(targetPath);
  const originalBytes = fs.readFileSync(targetPath);

  const nextWorkbook = new ExcelJS.Workbook();
  nextWorkbook.addWorksheet('Data').addRow(['AFTER']);
  await writeExcelWorkbookSafely(nextWorkbook, targetPath);

  assert.deepEqual(fs.readFileSync(`${targetPath}.bak`), originalBytes);
  const reopened = new ExcelJS.Workbook();
  await reopened.xlsx.readFile(targetPath);
  assert.equal(reopened.getWorksheet('Data').getCell('A1').value, 'AFTER');
  fs.rmSync(tempDir, { recursive: true, force: true });
});

test('orphan-manifest repair creates a durable snapshot and keeps normal backup rotation', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cnc-main-excel-repair-backup-'));
  const targetPath = path.join(tempDir, 'Costify Data.xlsx');
  const backupPath = `${targetPath}.bak`;

  try {
    const recoveryWorkbook = new ExcelJS.Workbook();
    recoveryWorkbook.addWorksheet('Data').addRow(['RECOVERY-DATA']);
    recoveryWorkbook.addWorksheet('STEP PREVIOUS').addRow(['RECOVERY-STEP']);
    await recoveryWorkbook.xlsx.writeFile(backupPath);
    const recoveryBytes = fs.readFileSync(backupPath);

    const degradedWorkbook = new ExcelJS.Workbook();
    degradedWorkbook.addWorksheet('PDF CURRENT').addRow(['CURRENT-BEFORE-REPAIR']);
    await degradedWorkbook.xlsx.writeFile(targetPath);
    const degradedBytes = fs.readFileSync(targetPath);

    const repairedWorkbook = new ExcelJS.Workbook();
    repairedWorkbook.addWorksheet('PDF CURRENT').addRow(['CURRENT-AFTER-REPAIR']);
    repairedWorkbook.addWorksheet('STEP NEW').addRow(['NEW-QUOTE']);
    const repairWrite = await writeExcelWorkbookSafely(repairedWorkbook, targetPath, {
      createRecoverySnapshot: true
    });

    assert.ok(repairWrite.recoverySnapshotPath);
    assert.deepEqual(fs.readFileSync(repairWrite.recoverySnapshotPath), recoveryBytes,
      'self-healing must preserve the prior valid backup in a durable recovery snapshot');
    assert.deepEqual(fs.readFileSync(backupPath), degradedBytes,
      'the normal .bak file must keep rotating to the pre-save current workbook');
    const reopened = new ExcelJS.Workbook();
    await reopened.xlsx.readFile(targetPath);
    assert.equal(reopened.getWorksheet('PDF CURRENT').getCell('A1').value, 'CURRENT-AFTER-REPAIR');
    assert.equal(reopened.getWorksheet('STEP NEW').getCell('A1').value, 'NEW-QUOTE');

    const firstRepairedBytes = fs.readFileSync(targetPath);
    reopened.getWorksheet('STEP NEW').addRow(['SECOND-SAVE']);
    await writeExcelWorkbookSafely(reopened, targetPath);
    assert.deepEqual(fs.readFileSync(backupPath), firstRepairedBytes,
      'later saves must keep advancing the rolling backup');
    assert.deepEqual(fs.readFileSync(repairWrite.recoverySnapshotPath), recoveryBytes,
      'the dedicated pre-repair snapshot must remain unchanged');
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('strong Excel validation rejects a partial file that only has a ZIP prefix', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cnc-main-excel-invalid-'));
  const fakePath = path.join(tempDir, 'partial.xlsx');
  fs.writeFileSync(fakePath, Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00, 0x00]));
  assert.equal(await isValidXlsxWorkbook(fakePath), false);
  fs.rmSync(tempDir, { recursive: true, force: true });
});

test('shared Excel queue serializes writers that target the same canonical file', async () => {
  const order = [];
  let releaseFirst;
  const firstGate = new Promise(resolve => { releaseFirst = resolve; });
  const first = serializeExcelFileWrite('C:/Temp/Costify Data.xlsx', async () => {
    order.push('first-start');
    await firstGate;
    order.push('first-end');
  });
  const second = serializeExcelFileWrite('c:/temp/COSTIFY DATA.xlsx', async () => {
    order.push('second');
  });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(order, ['first-start']);
  releaseFirst();
  await Promise.all([first, second]);
  assert.deepEqual(order, ['first-start', 'first-end', 'second']);
});

test('main Excel export keeps saving when a thumbnail is absent or invalid', () => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Data');
  const result = appendMainExcelRow({
    workbook,
    sheet,
    headers: ['Date', 'Workpiece Name'],
    row: ['now', 'NO-PREVIEW'],
    thumbnailHeader: 'Image',
    thumbnail: { dataUrl: 'data:image/png;base64,AAAA', width: 180, height: 180 },
    thumbnailProvided: true
  });

  assert.equal(result.imageAdded, false);
  assert.equal(sheet.getCell('B1').value, 'Image');
  assert.equal(sheet.getCell('B2').value, null);
  assert.equal(sheet.getImages().length, 0);
  assert.equal(parseMainExcelThumbnail(null), null);
  assert.equal(parseMainExcelThumbnail({
    dataUrl: `data:image/png;base64,${'A'.repeat(700000)}`,
    width: 1,
    height: 1
  }), null);
});
