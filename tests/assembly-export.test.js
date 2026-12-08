'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const AssemblyExport = require('../vendor/cnc-assembly-export.js');

const FIXED_KEYS = [
    'no', 'partNo', 'jobType', 'material', 'stockSize', 'qty',
    'unitMaterial', 'cncProcessEa', 'priceEa', 'total', 'notes'
];

const TH_HEADERS = [
    'ลำดับ', 'Part No.', 'ประเภทงาน', 'วัสดุ', 'Stock Size (mm)', 'จำนวนจริง',
    'ค่าวัสดุ/ชิ้น (บาท)', 'CNC+Process/ชิ้น (บาท)', 'ราคา/ชิ้น (บาท)', 'รวม (บาท)', 'หมายเหตุวิศวกรรม'
];

const EN_HEADERS = [
    'No.', 'Part No.', 'Job Type', 'Material', 'Stock Size (mm)', 'Effective Qty',
    'Material/Ea. (THB)', 'CNC+Process/Ea. (THB)', 'Price/Ea. (THB)', 'Total (THB)', 'Engineering Notes'
];

test('Thai and English exports always use the exact fixed 11-column customer table', () => {
    const row = {
        partNo: 'BUY-001', type: 'purchase', qty: 2, purchasePrice: 250,
        priceEa: 250, total: 500, sourceFingerprint: 'internal-source',
        pricingFingerprint: 'internal-price', supplier: 'SHOULD-NOT-EXPORT'
    };
    const th = AssemblyExport.buildTable([row], { language: 'th' });
    const en = AssemblyExport.buildTable([row], { language: 'en' });

    assert.deepEqual(th.keys, FIXED_KEYS);
    assert.deepEqual(en.keys, FIXED_KEYS);
    assert.deepEqual(th.headers, TH_HEADERS);
    assert.deepEqual(en.headers, EN_HEADERS);
    assert.equal(th.columnCount, 11);
    assert.equal(en.columnCount, 11);
    assert.ok(th.rows.every(outputRow => outputRow.length === 11));
    assert.ok(en.rows.every(outputRow => outputRow.length === 11));
    assert.equal(JSON.stringify(th).includes('internal-source'), false);
    assert.equal(JSON.stringify(th).includes('SHOULD-NOT-EXPORT'), false);
});

test('Buy rows keep purchase price while material and CNC+Process remain blank', () => {
    const input = [{
        partNo: 'HEX-M4', type: 'purchase', material: '', sizeMat: '', qty: 4,
        unitMaterial: 99, unitCnc: 100, unitSetup: 200, unitCoating: 300,
        unitSurface: 400, unitWireCut: 500, priceEa: 20, total: 80, notes: ''
    }];
    const snapshot = JSON.stringify(input);
    const table = AssemblyExport.buildTable(input, { language: 'th' });

    assert.deepEqual(table.rows[0], [1, 'HEX-M4', 'ซื้อ (Buy)', '', '', 4, '', '', 20, 80, '']);
    assert.deepEqual(table.rows[1], ['', '', '', '', '', '', '', '', 'ยอดรวมทั้งหมด', 80, '']);
    assert.equal(JSON.stringify(input), snapshot, 'export must not mutate quote rows');
});

test('Make CNC+Process reconciles to final unit price after material and ignores pre-discount CNC', () => {
    const table = AssemblyExport.buildTable([{
        partNo: 'BASE-JIG', type: 'manufacture', material: 'A6061', sizeMat: '160x200x10', qty: 1,
        unitMaterial: 250, unitCncBeforeDiscount: 500, unitCnc: 410,
        unitSetup: 350, unitCoating: 0, unitSurface: 0, unitWireCut: 0,
        priceEa: 1010, total: 1010, notes: 'Tolerance checked'
    }], { language: 'en' });
    const row = table.rows[0];

    assert.equal(row[FIXED_KEYS.indexOf('unitMaterial')], 250);
    assert.equal(row[FIXED_KEYS.indexOf('cncProcessEa')], 760);
    assert.equal(row[FIXED_KEYS.indexOf('priceEa')], 1010);
    assert.equal(row[FIXED_KEYS.indexOf('cncProcessEa')] + row[FIXED_KEYS.indexOf('unitMaterial')], row[FIXED_KEYS.indexOf('priceEa')]);
    assert.equal(table.keys.includes('unitCncBeforeDiscount'), false);
    assert.equal(table.keys.includes('unitSetup'), false);
});

test('CNC+Process residual includes all priced processes and future process amounts without extra columns', () => {
    const table = AssemblyExport.buildTable([{
        partNo: 'PROCESS-ALL', type: 'manufacture', material: 'S45C', sizeMat: '100x80x20', qty: 2,
        unitMaterial: 200, unitCncBeforeDiscount: 500, unitCnc: 450, unitSetup: 100,
        unitCoating: 75, unitSurface: 40, unitWireCut: 35,
        // The remaining 50 baht represents another/future process already included by priceEa.
        priceEa: 950, total: 1900
    }], { language: 'en' });

    assert.equal(table.rows[0][FIXED_KEYS.indexOf('cncProcessEa')], 750);
    for (const forbidden of ['unitCnc', 'unitSetup', 'unitCoating', 'unitSurface', 'unitWireCut']) {
        assert.equal(table.keys.includes(forbidden), false);
    }
});

test('selected Setup Cost is reconstructed from Multi-Assembly unitSetup and audited in notes', () => {
    const table = AssemblyExport.buildTable([{
        partNo: 'SETUP-MULTI', type: 'manufacture', material: 'A6061', sizeMat: '20x50x100', qty: 7,
        unitMaterial: 100, unitCnc: 200, includeSetupCost: true, unitSetup: 50,
        priceEa: 350, total: 2450, notes: 'Engineer checked'
    }], { language: 'th' });
    const row = table.rows[0];

    assert.equal(row[FIXED_KEYS.indexOf('cncProcessEa')], 250);
    assert.equal(row[FIXED_KEYS.indexOf('unitMaterial')] + row[FIXED_KEYS.indexOf('cncProcessEa')], row[FIXED_KEYS.indexOf('priceEa')]);
    assert.equal(row[FIXED_KEYS.indexOf('notes')], 'Engineer checked · รวม Setup Cost ฿350 แล้ว');
    assert.equal(table.keys.includes('includeSetupCost'), false);
    assert.equal(table.keys.includes('unitSetup'), false);
});

test('priced coating, surface and Wire Cut/EDM names are appended to Thai engineering notes', () => {
    const table = AssemblyExport.buildTable([{
        partNo: 'TH-PROCESS', type: 'manufacture', qty: 1,
        unitMaterial: 100, unitCnc: 200, unitSetup: 50,
        coating: 'Hard Anodize', unitCoating: 80,
        surface: 'sandblasting', unitSurface: 40,
        wireCut: 'wireCut_edm_drawing', unitWireCut: 30,
        priceEa: 500, total: 500, notes: 'ตรวจ Tolerance แล้ว'
    }], { language: 'th' });
    const notes = table.rows[0][FIXED_KEYS.indexOf('notes')];

    assert.equal(notes, 'ตรวจ Tolerance แล้ว · รวมอโนไดซ์แล้ว · รวมยิงทรายแล้ว · รวม Wire Cut/EDM แล้ว');
    assert.equal(table.headers.includes('Coating'), false);
    assert.equal(table.headers.includes('Surface'), false);
    assert.equal(table.headers.includes('Wire Cut / EDM'), false);
});

test('stale not-included process status is replaced by the current included-price note', () => {
    const table = AssemblyExport.buildTable([{
        partNo: 'TH-STALE-PROCESS', type: 'manufacture', qty: 1,
        unitMaterial: 100, unitCnc: 200,
        coating: 'Hard Anodize', unitCoating: 80,
        priceEa: 380, total: 380,
        notes: 'ยังไม่รวมอโนไดซ์แล้ว · ตรวจ Tolerance แล้ว'
    }], { language: 'th' });
    const notes = table.rows[0][FIXED_KEYS.indexOf('notes')];

    assert.equal(notes, 'ตรวจ Tolerance แล้ว · รวมอโนไดซ์แล้ว');
    assert.doesNotMatch(notes, /ยังไม่รวมอโนไดซ์/);
});

test('English notes use friendly included labels, skip zero-cost selections and avoid duplicates', () => {
    const table = AssemblyExport.buildTable([{
        partNo: 'EN-PROCESS', type: 'manufacture', qty: 1,
        unitMaterial: 100, unitCnc: 200, unitSetup: 50,
        coating: 'Black Anodizing', unitCoating: 80,
        surface: 'grinding_surface', unitSurface: 40,
        wireCut: 'wireCut_drawing', unitWireCut: 0,
        priceEa: 470, total: 470,
        notes: 'Engineer checked · Anodizing included'
    }], { language: 'en' });
    const notes = table.rows[0][FIXED_KEYS.indexOf('notes')];

    assert.equal(notes, 'Engineer checked · Anodizing included · Grinding included');
    assert.equal((notes.match(/Anodizing included/g) || []).length, 1);
    assert.doesNotMatch(notes, /Wire Cut included/);
    assert.doesNotMatch(notes, /grinding_surface/);
});

test('grand total is cent-accurate and can fall back to Price/Ea times quantity', () => {
    const table = AssemblyExport.buildTable([
        { partNo: 'A', type: 'manufacture', qty: 1, unitMaterial: 0.02, priceEa: 0.1, total: 0.1 },
        { partNo: 'B', type: 'purchase', qty: 1, priceEa: 0.2, total: 0.2 },
        { partNo: 'C', type: 'purchase', qty: 3, priceEa: 0.1, total: '' }
    ], { language: 'en' });
    const totalRow = table.rows.at(-1);

    assert.equal(totalRow[FIXED_KEYS.indexOf('priceEa')], 'Grand total');
    assert.equal(totalRow[FIXED_KEYS.indexOf('total')], 0.6);
});
