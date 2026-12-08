'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const ExcelJS = require('exceljs');
const { writeExcelWorkbookSafely, isValidXlsxWorkbook } = require('../lib/mainExcelExport');

function workspace(t) {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'cnc-excel-validation-'));
    t.after(() => {
        assert.equal(path.dirname(path.resolve(directory)), path.resolve(os.tmpdir()));
        assert.ok(path.basename(directory).startsWith('cnc-excel-validation-'));
        fs.rmSync(directory, { recursive: true, force: true });
    });
    return { directory, target: path.join(directory, 'quote.xlsx') };
}
function workbook(label) {
    const result = new ExcelJS.Workbook();
    result.addWorksheet('Data').addRow([label]);
    return result;
}
function countParses(t) {
    const prototype = Object.getPrototypeOf(new ExcelJS.Workbook().xlsx);
    const original = prototype.load;
    let count = 0;
    t.mock.method(prototype, 'load', function (...args) {
        count++;
        return original.apply(this, args);
    });
    return () => count;
}
const corruptZip = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00, 0x00, 0x01]);

test('normal write parses generated and original bytes once each, not their identical backup copy', async t => {
    const { target, directory } = workspace(t);
    await workbook('ORIGINAL').xlsx.writeFile(target);
    const original = fs.readFileSync(target), parses = countParses(t);
    await writeExcelWorkbookSafely(workbook('NEXT'), target);
    assert.equal(parses(), 2, 'previous implementation parsed three complete workbooks');
    assert.deepEqual(fs.readFileSync(`${target}.bak`), original);
    assert.deepEqual(fs.readdirSync(directory).sort(), ['quote.xlsx', 'quote.xlsx.bak']);
});

test('recovery with three distinct workbooks parses three times, not five', async t => {
    const { target } = workspace(t);
    await workbook('CURRENT').xlsx.writeFile(target);
    await workbook('OLDER-GOOD-BACKUP').xlsx.writeFile(`${target}.bak`);
    const previous = fs.readFileSync(target), older = fs.readFileSync(`${target}.bak`);
    const parses = countParses(t);
    const out = await writeExcelWorkbookSafely(workbook('REPAIRED'), target, { createRecoverySnapshot: true });
    assert.equal(parses(), 3);
    assert.deepEqual(fs.readFileSync(out.recoverySnapshotPath), older);
    assert.deepEqual(fs.readFileSync(`${target}.bak`), previous);
});

test('fallback recovery reuses identical validated original content across rechecks and both copies', async t => {
    const { target } = workspace(t);
    await workbook('ORIGINAL').xlsx.writeFile(target);
    const original = fs.readFileSync(target), parses = countParses(t);
    const out = await writeExcelWorkbookSafely(workbook('NEXT'), target, { createRecoverySnapshot: true });
    assert.equal(parses(), 2, 'generated and original must each be parsed fresh');
    assert.deepEqual(fs.readFileSync(out.recoverySnapshotPath), original);
    assert.deepEqual(fs.readFileSync(`${target}.bak`), original);
});

test('digest cache cannot authorize changed bytes at a previously checked path', async t => {
    const { target } = workspace(t);
    await workbook('ORIGINAL').xlsx.writeFile(target);
    const original = fs.readFileSync(target);
    const replacement = Buffer.from(await workbook('EXTERNAL-CHANGE').xlsx.writeBuffer());
    const copy = fs.copyFileSync;
    let changed = false;
    t.mock.method(fs, 'copyFileSync', function (source, destination, ...options) {
        copy(source, destination, ...options);
        if (!changed && source === target && String(destination).includes('session-recovery')) {
            changed = true;
            fs.writeFileSync(target, replacement);
        }
    });
    const parses = countParses(t);
    const out = await writeExcelWorkbookSafely(workbook('NEXT'), target, { createRecoverySnapshot: true });
    assert.ok(changed);
    assert.equal(parses(), 3, 'changed original content requires a new parse even in the same write');
    assert.deepEqual(fs.readFileSync(out.recoverySnapshotPath), original);
    assert.deepEqual(fs.readFileSync(`${target}.bak`), replacement);
});

test('a corrupted backup copy is parsed and rejected before replacing any good workbook', async t => {
    const { target, directory } = workspace(t);
    await workbook('ORIGINAL').xlsx.writeFile(target);
    await workbook('GOOD-BACKUP').xlsx.writeFile(`${target}.bak`);
    const original = fs.readFileSync(target), backup = fs.readFileSync(`${target}.bak`);
    const copy = fs.copyFileSync;
    t.mock.method(fs, 'copyFileSync', function (source, destination, ...options) {
        copy(source, destination, ...options);
        if (String(destination).includes('.bak.')) fs.writeFileSync(destination, corruptZip);
    });
    const parses = countParses(t);
    await assert.rejects(writeExcelWorkbookSafely(workbook('NEXT'), target), { code: 'INVALID_XLSX_BACKUP' });
    assert.equal(parses(), 3);
    assert.deepEqual(fs.readFileSync(target), original);
    assert.deepEqual(fs.readFileSync(`${target}.bak`), backup);
    assert.deepEqual(fs.readdirSync(directory).sort(), ['quote.xlsx', 'quote.xlsx.bak']);
});

test('a corrupted recovery copy is revalidated and cannot become a durable snapshot', async t => {
    const { target, directory } = workspace(t);
    await workbook('ORIGINAL').xlsx.writeFile(target);
    await workbook('GOOD-BACKUP').xlsx.writeFile(`${target}.bak`);
    const original = fs.readFileSync(target), backup = fs.readFileSync(`${target}.bak`);
    const copy = fs.copyFileSync;
    t.mock.method(fs, 'copyFileSync', function (source, destination, ...options) {
        copy(source, destination, ...options);
        if (String(destination).includes('session-recovery')) fs.writeFileSync(destination, corruptZip);
    });
    const parses = countParses(t);
    await assert.rejects(writeExcelWorkbookSafely(workbook('NEXT'), target, { createRecoverySnapshot: true }), { code: 'INVALID_XLSX_RECOVERY' });
    assert.equal(parses(), 3);
    assert.deepEqual(fs.readFileSync(target), original);
    assert.deepEqual(fs.readFileSync(`${target}.bak`), backup);
    assert.deepEqual(fs.readdirSync(directory).sort(), ['quote.xlsx', 'quote.xlsx.bak']);
});

test('validation cache is discarded after every write and standalone validation', async t => {
    const { target } = workspace(t);
    await workbook('ORIGINAL').xlsx.writeFile(target);
    const parses = countParses(t);
    await writeExcelWorkbookSafely(workbook('NEXT-1'), target);
    assert.equal(parses(), 2);
    await writeExcelWorkbookSafely(workbook('NEXT-2'), target);
    assert.equal(parses(), 4);
    assert.equal(await isValidXlsxWorkbook(target), true);
    assert.equal(await isValidXlsxWorkbook(target), true);
    assert.equal(parses(), 6);
    fs.writeFileSync(target, corruptZip);
    assert.equal(await isValidXlsxWorkbook(target), false);
    assert.equal(parses(), 7);
});

test('invalid generated bytes preserve original and backup, with no pending files left behind', async t => {
    const { target, directory } = workspace(t);
    await workbook('ORIGINAL').xlsx.writeFile(target);
    await workbook('GOOD-BACKUP').xlsx.writeFile(`${target}.bak`);
    const original = fs.readFileSync(target), backup = fs.readFileSync(`${target}.bak`);
    await assert.rejects(writeExcelWorkbookSafely({ xlsx: { writeFile: async file => fs.writeFileSync(file, corruptZip) } }, target),
        { code: 'INVALID_XLSX_OUTPUT' });
    assert.deepEqual(fs.readFileSync(target), original);
    assert.deepEqual(fs.readFileSync(`${target}.bak`), backup);
    assert.deepEqual(fs.readdirSync(directory).sort(), ['quote.xlsx', 'quote.xlsx.bak']);
});

test('locked atomic replacement never falls back to a truncating destination copy', async t => {
    const { target, directory } = workspace(t);
    await workbook('ORIGINAL').xlsx.writeFile(target);
    const original = fs.readFileSync(target), rename = fs.renameSync;
    t.mock.method(fs, 'renameSync', function (source, destination) {
        if (destination === target) { const error = new Error('Workbook locked'); error.code = 'EPERM'; throw error; }
        return rename(source, destination);
    });
    await assert.rejects(writeExcelWorkbookSafely(workbook('NEXT'), target), { code: 'EPERM' });
    assert.deepEqual(fs.readFileSync(target), original);
    assert.deepEqual(fs.readFileSync(`${target}.bak`), original);
    assert.deepEqual(fs.readdirSync(directory).sort(), ['quote.xlsx', 'quote.xlsx.bak']);
});
