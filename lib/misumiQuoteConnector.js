'use strict';

const ExcelJS = require('exceljs');
const { Readable } = require('stream');
const path = require('path');
const { pathToFileURL } = require('url');

const HEADER_ALIASES = {
    partNo: [
        'part no', 'part number', 'part no.', 'misumi part no', 'misumi part number',
        'model', 'model number', 'product code', 'item code',
        'รหัสสินค้า', 'รหัสผลิตภัณฑ์', 'หมายเลขชิ้นส่วน', 'รหัสรุ่น', 'รุ่นสินค้า'
    ],
    qty: [
        'qty', 'quantity', 'order qty', 'order quantity', 'จำนวน', 'จำนวนสั่งซื้อ',
        'จำนวนที่สั่ง', 'จำนวนสินค้า'
    ],
    unitPrice: [
        'unit price', 'unit price thb', 'net unit price', 'unit net price', 'net price per unit', 'price ea', 'price/ea',
        'price per unit', 'ราคาต่อหน่วย', 'ราคาต่อชิ้น', 'ราคาสินค้าต่อหน่วย', 'ราคาสุทธิต่อหน่วย', 'ราคาต่อหน่วยสุทธิ'
    ],
    total: [
        'amount', 'total', 'line total', 'net amount', 'subtotal',
        'ยอดรวม', 'ราคารวม', 'จำนวนเงิน', 'มูลค่ารวม'
    ],
    currency: ['currency', 'currency code', 'สกุลเงิน']
};

function normalizeHeader(value = '') {
    return String(value).normalize('NFKC').replace(/[\r\n]+/g, ' ').trim().toLowerCase()
        .replace(/[()\[\]]/g, ' ').replace(/[._:/\\-]+/g, ' ').replace(/\s+/g, ' ');
}

function headerField(value) {
    const normalized = normalizeHeader(value);
    if (!normalized) return '';
    for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
        const exact = aliases.some(alias => normalizeHeader(alias) === normalized);
        if (exact) return field;
    }
    for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
        const contained = aliases.some(alias => {
            const token = normalizeHeader(alias);
            return token.length >= 5 && normalized.includes(token);
        });
        if (contained) return field;
    }
    return '';
}

function cellValue(cell) {
    if (!cell) return '';
    const value = cell.value;
    if (value && typeof value === 'object') {
        if (value.result !== undefined && value.result !== null) return value.result;
        if (Array.isArray(value.richText)) return value.richText.map(item => item.text || '').join('');
        if (value.text !== undefined) return value.text;
    }
    return value ?? '';
}

function parseMoney(value) {
    if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
    const normalized = String(value ?? '').normalize('NFKC').replace(/\s/g, '')
        .replace(/฿|THB|บาท/gi, '').replace(/,/g, '').replace(/[^0-9.()-]/g, '');
    if (!normalized) return 0;
    const negative = /^\(.*\)$/.test(normalized);
    const parsed = Number(normalized.replace(/[()]/g, ''));
    return Number.isFinite(parsed) ? (negative ? -parsed : parsed) : 0;
}

function parseQty(value) {
    const qty = parseMoney(value);
    return Number.isFinite(qty) && qty > 0 ? qty : 0;
}

function normalizePartNo(value = '') {
    return String(value).normalize('NFKC').trim().toUpperCase().replace(/\s+/g, '');
}

function groupPdfTextLines(items = [], tolerance = 1.5) {
    const lines = [];
    for (const item of items.filter(item => String(item?.str || '').trim()).sort((a, b) => b.y - a.y || a.x - b.x)) {
        let line = lines.find(candidate => Math.abs(candidate.y - item.y) <= tolerance);
        if (!line) {
            line = { y: item.y, items: [] };
            lines.push(line);
        }
        line.items.push(item);
    }
    return lines.map(line => ({ ...line, items: line.items.sort((a, b) => a.x - b.x) }))
        .sort((a, b) => b.y - a.y);
}

function looksLikeMisumiPartNo(value = '') {
    const part = String(value).normalize('NFKC').trim();
    return part.length >= 3 && part.length <= 100 && /[A-Z]/i.test(part) && /\d/.test(part) &&
        !/\s/.test(part) && /^[A-Z0-9_.+()\/-]+$/i.test(part) &&
        !/^\d+(?:\.\d+)?$/.test(part) && !/^\d{1,2}\/\d{1,2}\/\d{2,4}/.test(part);
}

function parseMisumiPdfPageItems(items = [], pageNumber = 1) {
    const normalizedItems = items.map(item => ({
        str: String(item?.str || '').normalize('NFKC').trim(),
        x: Number(item?.x ?? item?.transform?.[4] ?? 0),
        y: Number(item?.y ?? item?.transform?.[5] ?? 0)
    })).filter(item => item.str);
    const lines = groupPdfTextLines(normalizedItems);
    const rows = [];

    for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
        const line = lines[lineIndex];
        let qty = 0;
        let eaX = -1;
        for (let index = 0; index < line.items.length; index += 1) {
            const token = line.items[index].str.replace(/\s+/g, '').toUpperCase();
            const combined = token.match(/^(\d+(?:\.\d+)?)EA$/);
            if (combined) {
                qty = parseQty(combined[1]);
                eaX = line.items[index].x;
                break;
            }
            if (token === 'EA') {
                const previous = line.items.slice(0, index).reverse().find(item => /^\d+(?:\.\d+)?$/.test(item.str.replace(/,/g, '')));
                qty = previous ? parseQty(previous.str) : 0;
                eaX = line.items[index].x;
                break;
            }
        }
        if (!(qty > 0) || eaX < 0) continue;

        const amounts = line.items.filter(item => item.x > eaX + 10)
            .map(item => parseMoney(item.str)).filter(value => value > 0);
        if (amounts.length < 2) continue;
        const unitPrice = amounts[0];
        const total = amounts[1];
        const expectedTotal = unitPrice * qty;
        if (Math.abs(total - expectedTotal) > Math.max(0.1, expectedTotal * 0.005)) continue;

        let partItem = null;
        for (let nextIndex = lineIndex + 1; nextIndex < lines.length; nextIndex += 1) {
            const candidateLine = lines[nextIndex];
            const deltaY = line.y - candidateLine.y;
            if (deltaY > 32) break;
            partItem = candidateLine.items.find(item => item.x >= 30 && item.x < 310 && looksLikeMisumiPartNo(item.str));
            if (partItem) break;
        }
        if (!partItem) continue;
        const partNo = partItem.str;
        rows.push({
            partNo,
            normalizedPartNo: normalizePartNo(partNo),
            qty,
            unitPrice: Number(unitPrice.toFixed(4)),
            total: Number(total.toFixed(4)),
            currency: 'THB',
            sheetName: `PDF Page ${pageNumber}`,
            rowNumber: rows.length + 1
        });
    }
    return rows;
}

async function parseMisumiPdfBuffer(buffer) {
    const pdfDirectory = path.join(__dirname, '..', 'vendor', 'pdfjs');
    // PDF.js validates resource directories as URLs even with Node filesystem
    // factories. Keep native drive paths, but always use a forward trailing slash.
    const resourceDirectory = name => path.join(pdfDirectory, name).replace(/\\/g, '/') + '/';
    const pdfjs = await import(pathToFileURL(path.join(pdfDirectory, 'pdf.mjs')).href);
    pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(path.join(pdfDirectory, 'pdf.worker.mjs')).href;
    const loadingTask = pdfjs.getDocument({
        data: new Uint8Array(buffer), isEvalSupported: false,
        cMapUrl: resourceDirectory('cmaps'), cMapPacked: true,
        standardFontDataUrl: resourceDirectory('standard_fonts'),
        wasmUrl: resourceDirectory('wasm'),
        iccUrl: resourceDirectory('iccs')
    });
    try {
    const document = await loadingTask.promise;
    const rows = [];
    const documentText = [];
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
        const page = await document.getPage(pageNumber);
        const content = await page.getTextContent();
        const items = content.items.map(item => ({
            str: item.str,
            x: Number(item.transform?.[4] || 0),
            y: Number(item.transform?.[5] || 0)
        }));
        documentText.push(items.map(item => item.str).join(' '));
        rows.push(...parseMisumiPdfPageItems(items, pageNumber));
    }
    if (!/MISUMI/i.test(documentText.join(' '))) {
        throw new Error('ไฟล์ PDF นี้ไม่ใช่ใบเสนอราคา MISUMI ที่ระบบรู้จัก');
    }
    if (!rows.length) {
        throw new Error('ไม่พบ Part Number, QTY และราคาต่อหน่วยใน MISUMI PDF หรือไฟล์อาจเป็นภาพสแกน');
    }
    return { rows, detectedSheets: [...new Set(rows.map(row => row.sheetName))] };
    } finally {
        await loadingTask.destroy();
    }
}

function unitPriceHeaderPriority(value) {
    const normalized = normalizeHeader(value);
    return /\bnet\b|สุทธิ|after discount|หลังส่วนลด/.test(normalized) ? 2 : 1;
}

function findHeader(sheet) {
    let best = null;
    const maxRows = Math.min(sheet.rowCount || 0, 40);
    for (let rowNumber = 1; rowNumber <= maxRows; rowNumber += 1) {
        const row = sheet.getRow(rowNumber);
        const fields = {};
        let pricePriority = 0;
        let priceColumns = [];
        row.eachCell({ includeEmpty: false }, (cell, columnNumber) => {
            const value = cellValue(cell);
            const field = headerField(value);
            if (field === 'unitPrice') {
                const priority = unitPriceHeaderPriority(value);
                if (priority > pricePriority) {
                    fields.unitPrice = columnNumber;
                    pricePriority = priority;
                    priceColumns = [columnNumber];
                } else if (priority === pricePriority) {
                    priceColumns.push(columnNumber);
                }
            } else if (field && !fields[field]) fields[field] = columnNumber;
        });
        const score = (fields.partNo ? 5 : 0) + (fields.unitPrice ? 4 : 0) +
            (fields.total ? 2 : 0) + (fields.qty ? 2 : 0) + (fields.currency ? 1 : 0);
        if (fields.partNo && (fields.unitPrice || fields.total) && (!best || score > best.score)) {
            best = { rowNumber, fields, score, priceColumns, pricePriority };
        }
    }
    return best;
}

function parseWorksheet(sheet) {
    const header = findHeader(sheet);
    if (!header) return { rows: [], header: null };
    const rows = [];
    const maxRows = Math.min(sheet.rowCount || 0, 10000);
    for (let rowNumber = header.rowNumber + 1; rowNumber <= maxRows; rowNumber += 1) {
        const row = sheet.getRow(rowNumber);
        const partNoRaw = cellValue(row.getCell(header.fields.partNo));
        const partNo = String(partNoRaw ?? '').normalize('NFKC').trim();
        const normalizedPartNo = normalizePartNo(partNo);
        if (!normalizedPartNo) continue;
        const qty = header.fields.qty ? parseQty(cellValue(row.getCell(header.fields.qty))) : 0;
        let unitPrice = header.fields.unitPrice ? parseMoney(cellValue(row.getCell(header.fields.unitPrice))) : 0;
        const totalRaw = header.fields.total ? cellValue(row.getCell(header.fields.total)) : '';
        const hasTotal = String(totalRaw ?? '').trim() !== '';
        const total = hasTotal ? parseMoney(totalRaw) : 0;
        const prices = header.priceColumns.map(column => parseMoney(cellValue(row.getCell(column))));
        if (prices.some(price => price > 0 && Math.abs(price - unitPrice) > 0.00005)) {
            throw new Error(`ราคาต่อหน่วยหลายคอลัมน์ไม่ตรงกัน: ${partNo} (${sheet.name} แถว ${rowNumber})`);
        }
        // A blank/invalid net price must not silently fall back to the gross
        // price column. A usable line total may still supply its net value.
        if (!(unitPrice > 0) && total > 0 && qty > 0) unitPrice = total / qty;
        if (!(unitPrice > 0)) continue;
        const roundedUnitPrice = Number(unitPrice.toFixed(4));
        const roundingTolerance = Math.max(0.01, qty * 0.00005) + 1e-7;
        if (hasTotal && (!(total > 0) || (qty > 0 && Math.abs(roundedUnitPrice * qty - total) > roundingTolerance))) {
            // Fail the import before changing any existing table prices. A
            // conflicting quote must not become a plausible but wrong cost.
            throw new Error(`ราคาต่อหน่วย × จำนวน ไม่ตรงกับยอดรวม: ${partNo} (${sheet.name} แถว ${rowNumber})`);
        }
        const currencyRaw = header.fields.currency ? cellValue(row.getCell(header.fields.currency)) : '';
        rows.push({
            partNo,
            normalizedPartNo,
            qty,
            unitPrice: roundedUnitPrice,
            total: total > 0 ? Number(total.toFixed(4)) : Number((unitPrice * (qty || 1)).toFixed(4)),
            currency: String(currencyRaw || 'THB').trim().toUpperCase(),
            sheetName: sheet.name,
            rowNumber
        });
    }
    return { rows, header };
}

async function parseMisumiQuoteBuffer(buffer, fileName = '') {
    if (!Buffer.isBuffer(buffer) || !buffer.length) throw new Error('Quote file is empty');
    const lowerName = String(fileName).toLowerCase();
    if (lowerName.endsWith('.pdf')) return parseMisumiPdfBuffer(buffer);
    const workbook = new ExcelJS.Workbook();
    if (lowerName.endsWith('.csv')) {
        await workbook.csv.read(Readable.from([buffer]));
    } else if (lowerName.endsWith('.xlsx') || lowerName.endsWith('.xlsm') || lowerName.endsWith('.xls')) {
        try {
            await workbook.xlsx.load(buffer);
        } catch (error) {
            if (lowerName.endsWith('.xls')) throw new Error('ไฟล์ .xls รุ่นเก่าไม่รองรับ กรุณา Save As เป็น .xlsx หรือ .csv');
            throw error;
        }
    } else {
        throw new Error('รองรับเฉพาะไฟล์ .pdf, .xlsx, .xlsm และ .csv');
    }

    const parsedSheets = workbook.worksheets.map(sheet => ({ sheet, parsed: parseWorksheet(sheet) }));
    const rows = parsedSheets.flatMap(item => item.parsed.rows);
    const detectedSheets = parsedSheets.filter(item => item.parsed.header).map(item => item.sheet.name);
    if (!detectedSheets.length) {
        throw new Error('ไม่พบคอลัมน์ Part Number และ Unit Price/Total ในไฟล์ราคา');
    }
    if (!rows.length) {
        throw new Error('พบหัวตารางแล้ว แต่ไม่พบรายการที่มีราคาต่อหน่วยมากกว่า 0');
    }
    return { rows, detectedSheets };
}

module.exports = {
    HEADER_ALIASES,
    normalizeHeader,
    headerField,
    normalizePartNo,
    parseMoney,
    parseMisumiPdfPageItems,
    parseMisumiPdfBuffer,
    parseMisumiQuoteBuffer
};
