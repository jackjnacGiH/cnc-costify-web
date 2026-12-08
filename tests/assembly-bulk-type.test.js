const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const assembly = fs.readFileSync(
    path.join(__dirname, '..', 'Assembly_File.html'),
    'utf8',
);

function section(startMarker, endMarker) {
    const start = assembly.indexOf(startMarker);
    assert.notEqual(start, -1, `missing start marker: ${startMarker}`);
    const end = assembly.indexOf(endMarker, start + startMarker.length);
    assert.notEqual(end, -1, `missing end marker: ${endMarker}`);
    return assembly.slice(start, end);
}

function workflow(overrides = {}) {
    const bulkSelect = { value: '' };
    const calls = { calculate: 0, invalidate: 0, render: 0, save: 0, workflow: 0, statuses: [] };
    const context = vm.createContext({
        state: { busy: false, rows: [] },
        currentLang: 'th',
        calculate(row) { calls.calculate += 1; return { ...row, calculated: true }; },
        invalidateRow(row) { calls.invalidate += 1; return { ...row, invalidated: true }; },
        $(id) { assert.equal(id, 'bulkTypeSelect'); return bulkSelect; },
        setStatus(message, progress) { calls.statuses.push({ message, progress }); },
        t(key) { return { manufacture: 'ผลิต', purchase: 'จัดซื้อ', ignore: 'ไม่นำมาคำนวณ', bulkTypeNoSelection: 'กรุณาเลือกรายการก่อนเปลี่ยนประเภท' }[key] || key; },
        setWorkflowDone() { calls.workflow += 1; },
        saveDraft() { calls.save += 1; return true; },
        render() { calls.render += 1; },
        ...overrides,
    });
    vm.runInContext(`
        const ROW_TYPES=['manufacture','purchase','ignore'];
        ${section("function applyTypeRules(row={},type='')", 'function applyBulkType(type)')}
        ${section('function applyBulkType(type)', 'function updateRow(id,field,value)')}
    `, context);
    return { context, calls, bulkSelect };
}

test('bulk type menu uses the approved concise name everywhere', () => {
    assert.match(assembly, /aria-label="เปลี่ยนประเภท"/);
    assert.doesNotMatch(assembly, /เปลี่ยนประเภทที่เลือก/);
});

test('row type rules match manufacture, purchase, ignore, and reject unknown types', () => {
    const { context } = workflow();
    const row = { id: 'A', type: 'manufacture', selected: true, manualCnc: 425, typeConfirmed: false, manual: false };

    const manufacture = context.applyTypeRules(row, 'manufacture');
    assert.equal(manufacture.type, 'manufacture');
    assert.equal(manufacture.manualCnc, 425);
    assert.equal(manufacture.selected, true);
    assert.equal(manufacture.typeConfirmed, true);
    assert.equal(manufacture.manual, true);

    const purchase = context.applyTypeRules(row, 'purchase');
    assert.equal(purchase.type, 'purchase');
    assert.equal(purchase.manualCnc, '');
    assert.equal(purchase.useMaterialMinimum, false);
    assert.equal(purchase.includeSetupCost, false);
    assert.equal(purchase.selected, true);

    const ignore = context.applyTypeRules(row, 'ignore');
    assert.equal(ignore.type, 'ignore');
    assert.equal(ignore.manualCnc, '');
    assert.equal(ignore.selected, false);

    assert.strictEqual(context.applyTypeRules(row, 'unknown'), row);
});

test('bulk type changes every checked row, including checked rows hidden by filters, only once', () => {
    const { context, calls, bulkSelect } = workflow();
    const visibleChecked = { id: 'visible', type: 'manufacture', selected: true, manualCnc: 200 };
    const hiddenChecked = { id: 'hidden-by-filter', type: 'ignore', selected: true, manualCnc: '' };
    const unselected = { id: 'not-selected', type: 'manufacture', selected: false, manualCnc: 300 };
    context.state.rows = [visibleChecked, hiddenChecked, unselected];
    bulkSelect.value = 'purchase';

    context.applyBulkType('purchase');

    assert.equal(context.state.rows[0].type, 'purchase');
    assert.equal(context.state.rows[1].type, 'purchase');
    assert.equal(context.state.rows[0].manualCnc, '');
    assert.equal(context.state.rows[1].selected, true);
    assert.strictEqual(context.state.rows[2], unselected);
    assert.equal(calls.invalidate, 2);
    assert.equal(calls.calculate, 2);
    assert.equal(calls.save, 1);
    assert.equal(calls.render, 1);
    assert.equal(calls.workflow, 1);
    assert.equal(calls.statuses.length, 1);
    assert.match(calls.statuses[0].message, /เปลี่ยน 2 รายการเป็น “จัดซื้อ”/);
    assert.equal(bulkSelect.value, '');
});

test('bulk ignore removes checked rows from the selected total contract', () => {
    const { context } = workflow();
    context.state.rows = [
        { id: 'A', type: 'manufacture', selected: true, manualCnc: 200 },
        { id: 'B', type: 'purchase', selected: true, manualCnc: '' },
    ];

    context.applyBulkType('ignore');

    assert.deepEqual(context.state.rows.map(row => row.type), ['ignore', 'ignore']);
    assert.deepEqual(context.state.rows.map(row => row.selected), [false, false]);
});

test('bulk type does not report success when draft persistence fails', () => {
    const calls = { save: 0, render: 0, statuses: [] };
    const { context } = workflow({
        saveDraft() { calls.save += 1; return false; },
        render() { calls.render += 1; },
        setStatus(message, progress) { calls.statuses.push({ message, progress }); },
    });
    context.state.rows = [{ id: 'A', type: 'manufacture', selected: true, manualCnc: 200 }];

    context.applyBulkType('purchase');

    assert.equal(calls.save, 1);
    assert.equal(calls.render, 1);
    assert.equal(calls.statuses.length, 0);
});
