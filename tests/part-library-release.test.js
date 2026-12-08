'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const verifier = fs.readFileSync(path.join(root, 'scripts', 'verify_part_library_package.js'), 'utf8');

test('release gate runs Part Library database tests under the Electron ABI', () => {
  const command = pkg.scripts['test:part-library'];
  assert.match(command, /ELECTRON_RUN_AS_NODE=1/);
  assert.match(command, /electron --test/);
  assert.match(command, /part-library-db\.test\.js/);
  assert.match(pkg.scripts['verify:release'], /test:part-library/);
});

test('Windows package explicitly unpacks and runtime-checks better-sqlite3', () => {
  assert.ok(pkg.build.asarUnpack.includes('node_modules/better-sqlite3/**'));
  assert.match(verifier, /'prebuilds'/);
  assert.match(verifier, /win32-x64\.node/);
  assert.ok(fs.existsSync(path.join(root, 'node_modules', 'better-sqlite3', 'prebuilds', 'win32-x64.node')));
  assert.match(verifier, /ELECTRON_RUN_AS_NODE/);
  assert.match(verifier, /PACKAGED_PART_LIBRARY_OK/);
  assert.match(verifier, /verify_pdf_export_api\.js/);
  assert.match(verifier, /--app-exe/);
});

test('package verifier rejects stale installers and checks every Part Library asset', () => {
  assert.match(verifier, /Installer is stale/);
  for (const asset of [
    'Part_Library.html',
    'assets/part-library/pkws2.png',
    'electron/partLibraryService.js',
    'lib/partLibraryDb.js',
    'vendor/cnc-part-library.js',
  ]) assert.ok(verifier.includes(asset), `missing release check for ${asset}`);
  assert.match(verifier, /E6B8249C86662CCE381FD7E29F018E280585C5B4320E2D9A14A26E47B8BD4D32/);
});
