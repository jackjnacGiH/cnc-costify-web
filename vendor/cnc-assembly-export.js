'use strict';

(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.CncAssemblyExport = factory();
    }
}(typeof self !== 'undefined' ? self : this, function () {
    var EMPTY_TEXT = new Set(['', 'nooption', 'none', 'ไม่มี', '-', 'n/a']);
    var PROCESS_COST_KEYS = ['unitCnc', 'unitSetup', 'unitCoating', 'unitSurface', 'unitWireCut'];

    function cleanText(value) {
        if (value === null || value === undefined) return '';
        var text = String(value).trim();
        return EMPTY_TEXT.has(text.toLocaleLowerCase('en-US')) ? '' : text;
    }

    function meaningful(value) {
        if (typeof value === 'number') return Number.isFinite(value) && value !== 0;
        if (typeof value === 'boolean') return value === true;
        return cleanText(value) !== '';
    }

    function moneyCents(value) {
        var number = Number(value);
        if (!Number.isFinite(number) || number <= 0) return 0;
        return Math.round((number + Number.EPSILON) * 100);
    }

    function moneyValue(value) {
        var cents = moneyCents(value);
        return cents > 0 ? cents / 100 : '';
    }

    function positiveInteger(value) {
        var number = Number(value);
        return Number.isSafeInteger(number) && number > 0 ? number : '';
    }

    function typeLabel(type, language) {
        if (type === 'manufacture') return language === 'th' ? 'ผลิต (Make)' : 'Make';
        if (type === 'purchase') return language === 'th' ? 'ซื้อ (Buy)' : 'Buy';
        return cleanText(type);
    }

    function defaultWireProcessLabel(value) {
        var normalized = cleanText(value);
        if (!normalized) return '';
        if (normalized === 'wireCut_edm_drawing' || normalized === 'wire_edm_drawing') return 'Wire Cut/EDM';
        if (normalized === 'edm_drawing') return 'EDM';
        if (normalized === 'wireCut_drawing' || normalized === 'wireCut_custom'
            || normalized === 'wireCut_internal' || normalized === 'wireCut_external') return 'Wire Cut';
        return normalized;
    }

    function defaultSurfaceProcessLabel(value, language) {
        var normalized = cleanText(value);
        if (!normalized) return '';
        if (normalized === 'grinding_surface') return language === 'th' ? 'ผิวเจียร' : 'Grinding';
        if (normalized === 'sandblasting') return language === 'th' ? 'ยิงทราย' : 'Sandblasting';
        return normalized;
    }

    function coatingProcessLabel(value, language) {
        var normalized = cleanText(value);
        if (!normalized) return '';
        if (/anodi[sz]/i.test(normalized)) return language === 'th' ? 'อโนไดซ์' : 'Anodizing';
        return normalized;
    }

    function includedProcessText(label, language) {
        var normalized = cleanText(label);
        if (!normalized) return '';
        if (language !== 'th') return normalized + ' included';
        return /[A-Za-z]/.test(normalized) ? 'รวม ' + normalized + ' แล้ว' : 'รวม' + normalized + 'แล้ว';
    }

    function appendUniqueNotes(original, additions) {
        var notes = cleanText(original);
        var originalParts = notes ? notes.split(/\s*·\s*/).map(cleanText).filter(Boolean) : [];
        var additionParts = additions.map(cleanText).filter(Boolean);

        function inclusionSubject(value) {
            return cleanText(value)
                .toLocaleLowerCase('en-US')
                .replace(/^รวม\s*/, '')
                .replace(/\s*แล้ว$/, '')
                .replace(/\s+included$/, '')
                .replace(/฿\s*[\d,.]+/g, '')
                .replace(/\s+/g, ' ')
                .trim();
        }

        function conflictsWithIncludedPrice(existingPart, addition) {
            var existingNormalized = existingPart.toLocaleLowerCase('en-US');
            var subject = inclusionSubject(addition);
            if (!subject || !existingNormalized.includes(subject)) return false;
            return /(?:ยัง)?ไม่รวม|not\s+included|excluded/.test(existingNormalized);
        }

        // A stale AI/engineering status such as "ยังไม่รวมอโนไดซ์" must not
        // survive beside the generated note after that priced process is now
        // included in CNC+Process/ชิ้น.
        originalParts = originalParts.filter(function (part) {
            return !additionParts.some(function (addition) {
                return conflictsWithIncludedPrice(part, addition);
            });
        });
        var existing = originalParts.map(function (part) {
            return part.toLocaleLowerCase('en-US');
        });
        var unique = [];
        additionParts.forEach(function (text) {
            var normalized = text.toLocaleLowerCase('en-US');
            if (existing.includes(normalized)
                || unique.some(function (item) { return item.toLocaleLowerCase('en-US') === normalized; })) return;
            unique.push(text);
        });
        return originalParts.concat(unique).join(' · ');
    }

    function setupTotalCents(row) {
        if (!row || row.includeSetupCost !== true) return 0;

        // PDF/JPG keeps the selected Settings amount as setupTotal. Multi-Assembly
        // keeps the amortized amount as unitSetup, so reconstruct the total from
        // its effective quote quantity when no explicit total is available.
        var explicitTotalKeys = ['setupTotal', 'cncSetupTotal', 'setupCostTotal'];
        for (var index = 0; index < explicitTotalKeys.length; index += 1) {
            var explicitCents = moneyCents(row[explicitTotalKeys[index]]);
            if (explicitCents > 0) return explicitCents;
        }

        var unitSetup = Number(row.unitSetup !== undefined ? row.unitSetup : row.setupPerUnit);
        var qty = positiveInteger(
            row.qty !== undefined ? row.qty
                : (row.quoteQty !== undefined ? row.quoteQty : row.effectiveQty)
        );
        if (!Number.isFinite(unitSetup) || unitSetup <= 0 || qty === '') return 0;
        return moneyCents(unitSetup * qty);
    }

    function setupIncludedNote(row, language) {
        var totalCents = setupTotalCents(row);
        if (totalCents <= 0) return '';
        var total = totalCents / 100;
        var formatted = total.toLocaleString('en-US', {
            minimumFractionDigits: Number.isInteger(total) ? 0 : 2,
            maximumFractionDigits: 2
        });
        return language === 'th'
            ? 'รวม Setup Cost ฿' + formatted + ' แล้ว'
            : 'Setup Cost ฿' + formatted + ' included';
    }

    function engineeringNotes(row, language, wireLabel, surfaceLabel) {
        if (!row) return '';
        if (row.type === 'purchase') {
            if (row.includePurchaseSourceNotes !== true) return cleanText(row.notes);
            var purchaseAdditions = [];
            var supplier = cleanText(row.supplier);
            var supplierPartNo = cleanText(row.supplierPartNo);
            if (supplier) purchaseAdditions.push((language === 'th' ? 'ผู้จำหน่าย: ' : 'Supplier: ') + supplier);
            if (supplierPartNo) purchaseAdditions.push((language === 'th' ? 'รหัสผู้จำหน่าย: ' : 'Supplier Part No.: ') + supplierPartNo);
            if (row.priceSource === 'part_library') purchaseAdditions.push(language === 'th' ? 'ราคาจากคลังราคา Part' : 'Price from Part Library');
            if (row.priceSource === 'misumi_wos') purchaseAdditions.push(language === 'th' ? 'ราคาจาก MISUMI Quote' : 'Price from MISUMI quote');
            return appendUniqueNotes(row.notes, purchaseAdditions);
        }
        if (row.type !== 'manufacture') return cleanText(row.notes);
        var additions = [];
        if (row.excludeMaterial === true) {
            additions.push(language === 'th'
                ? "ราคาที่เสนอ เฉพาะค่า CNC+Process ไม่รวม Mat'"
                : "Price for CNC+Process only, excludes Mat'");
        }
        var setupNote = setupIncludedNote(row, language);
        if (setupNote) additions.push(setupNote);
        if (moneyCents(row.unitCoating) > 0) {
            additions.push(includedProcessText(coatingProcessLabel(row.coating, language)
                || (language === 'th' ? 'เคลือบผิว' : 'Coating'), language));
        }
        if (moneyCents(row.unitSurface) > 0) {
            additions.push(includedProcessText(cleanText(surfaceLabel(row.surface))
                || (language === 'th' ? 'กระบวนการผิว' : 'Surface process'), language));
        }
        if (moneyCents(row.unitWireCut) > 0) {
            additions.push(includedProcessText(cleanText(wireLabel(row.wireCut))
                || 'Wire Cut/EDM', language));
        }
        return appendUniqueNotes(row.notes, additions);
    }

    // priceEa is the pricing engine's authoritative final Make price:
    // material + discounted net CNC + setup + every priced process. Using the
    // residual keeps this column reconciled and includes future process charges.
    function cncProcessValue(row) {
        if (!row || row.type !== 'manufacture') return '';
        var priceCents = moneyCents(row.priceEa);
        var materialCents = moneyCents(row.unitMaterial);
        if (priceCents > 0 && priceCents >= materialCents) {
            var residualCents = priceCents - materialCents;
            return residualCents > 0 ? residualCents / 100 : '';
        }
        var fallbackCents = PROCESS_COST_KEYS.reduce(function (sum, key) {
            return sum + moneyCents(row[key]);
        }, 0);
        return fallbackCents > 0 ? fallbackCents / 100 : '';
    }

    function rowTotalCents(row) {
        var direct = moneyCents(row && row.total);
        if (direct > 0) return direct;
        var qty = positiveInteger(row && row.qty);
        return qty === '' ? 0 : moneyCents(row && row.priceEa) * qty;
    }

    function buildOutputTable(columns, sourceRows, language) {
        var keys = columns.map(function (column) { return column.key; });
        var headers = columns.map(function (column) { return column[language]; });
        var rows = sourceRows.map(function (row, rowIndex) {
            return columns.map(function (column) { return column.value(row || {}, rowIndex); });
        });

        var totalCents = sourceRows.reduce(function (sum, row) { return sum + rowTotalCents(row); }, 0);
        var totalRow = new Array(columns.length).fill('');
        totalRow[keys.indexOf('priceEa')] = language === 'th' ? 'ยอดรวมทั้งหมด' : 'Grand total';
        totalRow[keys.indexOf('total')] = totalCents > 0 ? totalCents / 100 : '';
        rows.push(totalRow);

        return { keys: keys, headers: headers, rows: rows, dataRowCount: sourceRows.length, columnCount: columns.length };
    }

    function buildTable(records, options) {
        var sourceRows = Array.isArray(records) ? records : [];
        var settings = options || {};
        var language = settings.language === 'en' || settings.lang === 'en' ? 'en' : 'th';
        var wireLabel = typeof settings.wireProcessLabel === 'function'
            ? settings.wireProcessLabel
            : defaultWireProcessLabel;
        var surfaceLabel = typeof settings.surfaceProcessLabel === 'function'
            ? settings.surfaceProcessLabel
            : function (value) { return defaultSurfaceProcessLabel(value, language); };

        var columns = [
            { key: 'no', th: 'ลำดับ', en: 'No.', value: function (_, index) { return index + 1; } },
            { key: 'partNo', th: 'Part No.', en: 'Part No.', value: function (row) { return cleanText(row.partNo); } },
            { key: 'jobType', th: 'ประเภทงาน', en: 'Job Type', value: function (row) { return typeLabel(row.type, language); } },
            { key: 'material', th: 'วัสดุ', en: 'Material', value: function (row) { return cleanText(row.material); } },
            { key: 'stockSize', th: 'Stock Size (mm)', en: 'Stock Size (mm)', value: function (row) { return cleanText(row.sizeMat); } },
            { key: 'qty', th: 'จำนวนจริง', en: 'Effective Qty', value: function (row) { return positiveInteger(row.qty); } },
            { key: 'unitMaterial', th: 'ค่าวัสดุ/ชิ้น (บาท)', en: 'Material/Ea. (THB)', value: function (row) { return row.type === 'manufacture' ? moneyValue(row.unitMaterial) : ''; } },
            { key: 'cncProcessEa', th: 'CNC+Process/ชิ้น (บาท)', en: 'CNC+Process/Ea. (THB)', value: function (row) { return cncProcessValue(row); } },
            { key: 'priceEa', th: 'ราคา/ชิ้น (บาท)', en: 'Price/Ea. (THB)', value: function (row) { return moneyValue(row.priceEa); } },
            { key: 'total', th: 'รวม (บาท)', en: 'Total (THB)', value: function (row) { return moneyValue(row.total); } },
            { key: 'notes', th: 'หมายเหตุวิศวกรรม', en: 'Engineering Notes', value: function (row) { return engineeringNotes(row, language, wireLabel, surfaceLabel); } }
        ];

        return buildOutputTable(columns, sourceRows, language);
    }

    function buildPdfTable(records, options) {
        var settings = options || {};
        var language = settings.language === 'en' || settings.lang === 'en' ? 'en' : 'th';
        var sourceRows = Array.isArray(records) ? records : [];
        var normalizedRows = sourceRows.map(function (row) {
            var source = row || {};
            var localizedNotes = language === 'th'
                ? (source.technicalNotesTH || source.technicalNotes || '')
                : (source.technicalNotesEN || source.technicalNotes || '');
            return Object.assign({}, source, {
                type: source.type === 'purchase' || source.type === 'ignore' ? source.type : 'manufacture',
                total: source.totalCost,
                notes: localizedNotes,
                includePurchaseSourceNotes: true
            });
        });
        var wireLabel = typeof settings.wireProcessLabel === 'function'
            ? settings.wireProcessLabel
            : defaultWireProcessLabel;
        var surfaceLabel = typeof settings.surfaceProcessLabel === 'function'
            ? settings.surfaceProcessLabel
            : function (value) { return defaultSurfaceProcessLabel(value, language); };
        var columns = [
            { key: 'no', th: 'No.', en: 'No.', value: function (_, index) { return index + 1; } },
            { key: 'fileName', th: 'ไฟล์', en: 'File', value: function (row) { return cleanText(row.fileName); } },
            { key: 'partName', th: 'ชื่องาน', en: 'Part Name', value: function (row) { return cleanText(row.partName); } },
            { key: 'partNo', th: 'Part No', en: 'Part No', value: function (row) { return cleanText(row.partNo); } },
            { key: 'drawingNo', th: 'Drawing No', en: 'Drawing No', value: function (row) { return cleanText(row.drawingNo); } },
            { key: 'material', th: 'วัสดุ', en: 'Material', value: function (row) { return row.type === 'manufacture' ? cleanText(row.material) : ''; } },
            { key: 'stockSize', th: 'ขนาดวัสดุ (Size Mat)', en: 'Size Mat (mm)', value: function (row) { return row.type === 'manufacture' ? cleanText(row.sizeMat) : ''; } },
            { key: 'qty', th: 'จำนวน', en: 'QTY', value: function (row) { return positiveInteger(row.qty); } },
            { key: 'unitMaterial', th: 'ค่าวัสดุ/Ea. (THB)', en: 'Material/Ea. (THB)', value: function (row) { return row.type === 'manufacture' ? moneyValue(row.unitMaterial) : ''; } },
            { key: 'cncProcessEa', th: 'CNC+Process/ชิ้น (THB)', en: 'CNC+Process/Ea. (THB)', value: function (row) { return cncProcessValue(row); } },
            { key: 'priceEa', th: 'ราคา/Ea. (THB)', en: 'Price/Ea. (THB)', value: function (row) { return moneyValue(row.priceEa); } },
            { key: 'total', th: 'รวม (Total THB)', en: 'Total (THB)', value: function (row) { return moneyValue(row.total); } },
            { key: 'notes', th: 'หมายเหตุ', en: 'Technical Notes', value: function (row) { return engineeringNotes(row, language, wireLabel, surfaceLabel); } }
        ];
        return buildOutputTable(columns, normalizedRows, language);
    }

    return Object.freeze({
        buildTable: buildTable,
        buildPdfTable: buildPdfTable,
        cleanText: cleanText,
        meaningful: meaningful
    });
}));
