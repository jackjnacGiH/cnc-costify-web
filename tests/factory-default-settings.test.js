'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const SOURCE = fs.readFileSync(path.join(ROOT, 'vendor', 'cnc-default-settings.js'), 'utf8');
const ALLOWED_KEYS = [
  'materialGroups', 'materialDensities', 'materialPrices', 'coatingPrices',
  'coatingList', 'processPrices', 'startPrices', 'machiningSettings'
];

function loadDefaults(seed = {}) {
  const values = new Map(Object.entries(seed));
  const storage = {
    getItem: key => values.has(key) ? values.get(key) : null,
    setItem: (key, value) => values.set(key, String(value))
  };
  const window = { localStorage: storage };
  vm.runInNewContext(SOURCE, {
    window,
    atob: value => Buffer.from(value, 'base64').toString('binary'),
    TextDecoder,
    Uint8Array,
    Object,
    JSON
  });
  return { window, values };
}

test('installer factory defaults contain calculation settings only and never AI credentials', () => {
  const { window, values } = loadDefaults();
  assert.deepEqual(Object.keys(window.CncFactoryDefaults).sort(), [...ALLOWED_KEYS].sort());
  assert.equal(values.get('cncFactoryDefaultsVersion'), '5.90');
  for (const key of ALLOWED_KEYS) assert.ok(values.has(key), `${key} must be installed`);
  const forbidden = /api|gemini|openrouter|openai|secret|token|license|password|excel.*path/i;
  assert.deepEqual(Object.keys(window.CncFactoryDefaults).filter(key => forbidden.test(key)), []);
  assert.equal(window.CncFactoryDefaults.startPrices.cnc, 200);
  assert.equal(window.CncFactoryDefaults.machiningSettings.hourlyRate, 450);
});

test('factory defaults never overwrite a setting changed by the user', () => {
  const existing = JSON.stringify({ material: 999, coating: 888, cnc: 777, cncSetup: 666 });
  const { window, values } = loadDefaults({ startPrices: existing });
  assert.equal(values.get('startPrices'), existing);
  assert.equal(window.applyCncFactoryDefaults().includes('startPrices'), false);
});

test('every desktop workflow loads the same factory calculation defaults', () => {
  for (const file of ['CNC_Costify_AI_V6.html', 'PDF_JPG_Costify.html', 'Assembly_File.html']) {
    const page = fs.readFileSync(path.join(ROOT, file), 'utf8');
    assert.match(page, /<script src="\/vendor\/cnc-default-settings\.js"><\/script>/, file);
  }
});
