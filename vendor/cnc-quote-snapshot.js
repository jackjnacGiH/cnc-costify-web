'use strict';
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.CncQuoteSnapshot = factory();
}(typeof self !== 'undefined' ? self : this, function () {
    // Output adapters only: the workflow engines remain authoritative for every
    // formula, discount, manual override and round-up. Never reprice a snapshot.
    function clone(value, seen = new Map()) {
        if (!value || typeof value !== 'object') return value;
        if (seen.has(value)) return seen.get(value);
        const result = Array.isArray(value) ? [] : {};
        seen.set(value, result);
        Object.keys(value).forEach(key => {
            if (key !== '__proto__' && key !== 'constructor' && key !== 'prototype') result[key] = clone(value[key], seen);
        });
        return Object.freeze(result);
    }
    function number(value, field, optional = false) {
        if (optional && (value === undefined || value === null || value === '')) return 0;
        const result = typeof value === 'number' ? value : Number(value);
        if (value === null || value === '' || !Number.isFinite(result) || result < 0) throw new Error(`Invalid quote ${field}`);
        return result;
    }
    function snapshot(source, workflow) {
        const home = workflow === 'home';
        const quantity = number(home ? source.quantity : source.qty, 'quantity');
        if (!Number.isSafeInteger(quantity) || quantity < 1) throw new Error('Invalid quote quantity');
        const type = home ? 'manufacture' : (source.type === 'purchase' || source.type === 'ignore' ? source.type : 'manufacture');
        const unitPrice = number(home ? source.unitPrice : source.priceEa, 'unit price');
        const totalPrice = number(home ? source.totalPrice : workflow === 'pdf' ? source.totalCost : source.total, 'total price');
        const materialCost = number(home ? source.materialCost : source.unitMaterial, 'material', true);
        const includedMaterialCost = home ? number(source.includedMaterialCost, 'included material') : type === 'manufacture' ? materialCost : 0;
        const coatingCost = number(home ? source.coatingCost : source.unitCoating, 'coating', true);
        const grindingCost = number(home ? source.grindingCost : source.unitSurface, 'surface', true);
        const wireCutCost = number(home ? source.wireCutCost : source.unitWireCut, 'wire/EDM', true);
        const machiningPrice = number(home ? source.machiningPrice : source.unitCnc, 'CNC', true);
        const cncSetupCost = number(home ? source.cncSetupCost : source.unitSetup, 'setup', true);
        return Object.freeze({ ...clone(source), snapshotVersion: 1, workflow, type,
            quantity, qty: quantity, materialCost, includedMaterialCost,
            coatingCost, grindingCost, wireCutCost, machiningPrice, cncSetupCost,
            unitPrice, priceEa: unitPrice, totalPrice, total: totalPrice, totalCost: totalPrice,
            unitMaterial: includedMaterialCost, unitCoating: coatingCost, unitSurface: grindingCost,
            unitWireCut: wireCutCost, unitCnc: machiningPrice, unitSetup: cncSetupCost,
        });
    }
    return Object.freeze({
        fromHome: source => snapshot(source, 'home'),
        fromPdf: source => snapshot(source, 'pdf'),
        fromAssembly: source => snapshot(source, 'assembly'),
    });
}));
