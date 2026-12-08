'use strict';

const assert = require('assert');
const ExcelJS = require('exceljs');
const {
    headerField,
    normalizePartNo,
    parseMoney,
    parseMisumiPdfPageItems,
    parseMisumiQuoteBuffer
} = require('../lib/misumiQuoteConnector');

async function main() {
    assert.strictEqual(headerField('Unit Price (THB)'), 'unitPrice');
    assert.strictEqual(headerField('รหัสสินค้า'), 'partNo');
    assert.strictEqual(normalizePartNo(' c-sxpan12l-203 '), 'C-SXPAN12L-203');
    assert.strictEqual(parseMoney('฿1,250.50'), 1250.5);

    const pdfItems = [
        { str: '1', x: 319.3, y: 686.2 }, { str: 'EA', x: 323.5, y: 686.2 },
        { str: '58.00', x: 372.1, y: 686.2 }, { str: '58.00', x: 432.4, y: 686.2 },
        { str: 'WY13-20', x: 42.3, y: 674.0 },
        { str: '2', x: 319.3, y: 650.2 }, { str: 'EA', x: 323.5, y: 650.2 },
        { str: '254.14', x: 367.6, y: 650.2 }, { str: '508.28', x: 427.9, y: 650.2 },
        { str: 'MPBP8-12', x: 42.3, y: 638.0 }
    ];
    const pdfRows = parseMisumiPdfPageItems(pdfItems, 1);
    assert.deepStrictEqual(pdfRows.map(row => [row.normalizedPartNo, row.qty, row.unitPrice, row.total]), [
        ['WY13-20', 1, 58, 58],
        ['MPBP8-12', 2, 254.14, 508.28]
    ]);

    const csv = Buffer.from('\uFEFFPart Number,Quantity,Unit Price (THB),Total,Currency\r\nSSTB10-20,4,80,320,THB\r\n', 'utf8');
    const csvResult = await parseMisumiQuoteBuffer(csv, 'quote.csv');
    assert.strictEqual(csvResult.rows.length, 1);
    assert.deepStrictEqual(
        { partNo: csvResult.rows[0].normalizedPartNo, qty: csvResult.rows[0].qty, price: csvResult.rows[0].unitPrice },
        { partNo: 'SSTB10-20', qty: 4, price: 80 }
    );

    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Quotation');
    sheet.addRows([
        ['Part Number', 'Quantity', 'Unit Price (THB)', 'Total', 'Currency'],
        ['C-SXPAN12L-203', 2, 125.5, 251, 'THB'],
        ['SSTB10-20', 4, 80, 320, 'THB'],
        ['QTY-MISMATCH-1', 3, 99, 297, 'THB']
    ]);
    const xlsxResult = await parseMisumiQuoteBuffer(Buffer.from(await workbook.xlsx.writeBuffer()), 'misumi-quote.xlsx');
    assert.strictEqual(xlsxResult.rows.length, 3);
    assert.strictEqual(xlsxResult.rows[0].normalizedPartNo, 'C-SXPAN12L-203');
    assert.strictEqual(xlsxResult.rows[0].qty, 2);
    assert.strictEqual(xlsxResult.rows[0].unitPrice, 125.5);

    const netCsv = Buffer.from(
        'Part Number,Quantity,Unit Price (THB),Net Unit Price,Total,Currency\nSSTB10-20,2,100,80,160,THB\n',
    );
    const netResult = await parseMisumiQuoteBuffer(netCsv, 'net-price.csv');
    assert.strictEqual(netResult.rows[0].unitPrice, 80, 'Use the explicit net price, not the first/gross price');
    assert.strictEqual(netResult.rows[0].unitPrice * netResult.rows[0].qty, netResult.rows[0].total);

    const thaiNetWorkbook = new ExcelJS.Workbook();
    thaiNetWorkbook.addWorksheet('Net').addRows([
        ['Part Number', 'Quantity', 'ราคาสุทธิต่อหน่วย', 'Unit Price (THB)', 'Total'],
        ['SSTB10-20', 2, 80, 100, 160],
    ]);
    const thaiNet = await parseMisumiQuoteBuffer(Buffer.from(await thaiNetWorkbook.xlsx.writeBuffer()), 'net-price.xlsx');
    assert.strictEqual(thaiNet.rows[0].unitPrice, 80, 'Net price wins regardless of column order/language');

    const conflictingCsv = Buffer.from(
        'Part Number,Quantity,Unit Price (THB),Total,Currency\nSSTB10-20,2,100,160,THB\n',
    );
    await assert.rejects(parseMisumiQuoteBuffer(conflictingCsv, 'conflict.csv'), /SSTB10-20/);
    const duplicatePrices = Buffer.from(
        'Part Number,Quantity,Net Unit Price,Net Unit Price (THB),Total\nSSTB10-20,2,80,90,160\n',
    );
    await assert.rejects(parseMisumiQuoteBuffer(duplicatePrices, 'ambiguous.csv'), /หลายคอลัมน์/);

    const roundedCsv = Buffer.from(
        'Part Number,Quantity,Unit Price (THB),Total\nSSTB10-20,3,33.3333,100\n',
    );
    assert.strictEqual((await parseMisumiQuoteBuffer(roundedCsv, 'rounding.csv')).rows[0].unitPrice, 33.3333);
    const totalOnly = Buffer.from('Part Number,Quantity,Total\nSSTB10-20,2,160\n');
    assert.strictEqual((await parseMisumiQuoteBuffer(totalOnly, 'total-only.csv')).rows[0].unitPrice, 80);
    const missingTotal = Buffer.from('Part Number,Quantity,Unit Price (THB),Total\nSSTB10-20,2,80,\n');
    assert.strictEqual((await parseMisumiQuoteBuffer(missingTotal, 'no-total.csv')).rows[0].total, 160);
    const zeroTotal = Buffer.from('Part Number,Quantity,Unit Price (THB),Total\nSSTB10-20,2,80,0\n');
    await assert.rejects(parseMisumiQuoteBuffer(zeroTotal, 'zero-total.csv'), /ยอดรวม/);

    console.log('MISUMI quote connector tests passed');
}

main().catch(error => {
    console.error(error);
    process.exit(1);
});
