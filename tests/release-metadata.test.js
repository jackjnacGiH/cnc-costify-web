'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const pkg = JSON.parse(read('package.json'));
const [releaseMajor, releaseMinor] = pkg.version.split('.');
const version = `V${releaseMajor}.${Number(releaseMajor) >= 6 ? releaseMinor.padStart(2, '0') : releaseMinor}`;

test('release labels, lockfile and instructions identify the same current version', () => {
  const lock = JSON.parse(read('package-lock.json'));
  assert.equal(lock.version, pkg.version);
  assert.equal(lock.packages[''].version, pkg.version);
  assert.equal(pkg.build.productName, `CNC Costify AI ${version}`);
  assert.equal(pkg.build.artifactName, `CNC Costify AI ${version} Setup.exe`);
  for (const file of ['AGENTS.md', 'CLAUDE.md']) assert.ok(read(file).includes(`**Current source version:** ${version}`), file);
  for (const locale of ['th', 'en']) assert.equal(JSON.parse(read(`website/messages/${locale}.json`)).Brand.version, version);
  assert.ok(read('server.py').includes(`Server Script Version: ${pkg.version}`));
});

test('display-major changes preserve desktop installation, profile and deep-link identity', () => {
  assert.equal(pkg.name, 'cnc-costify-ai-v5');
  assert.equal(pkg.build.appId, 'com.cnc.costify.ai.v5');
  assert.equal(pkg.build.directories.output, 'release_v5');
  assert.deepEqual(pkg.build.protocols, [{ name: 'CNC Costify AI Protocol', schemes: ['cnc-costify'] }]);
});

test('current website guide links resolve to an existing local illustrated manual', () => {
  const guide = `/downloads/CNC-Costify-${version}-User-Guide-TH.html`;
  const body = read(`website/public${guide}`);
  assert.ok(body.includes(version));
  assert.match(body, /<img\b/);
  for (const file of ['docs', 'download']) assert.ok(read(`website/src/app/[locale]/${file}/page.tsx`).includes(guide), file);
  for (const [, source] of body.matchAll(/<img[^>]+src="([^"]+)"/g)) {
    if (source.startsWith('/')) assert.ok(fs.existsSync(path.join(root, 'website/public', source)), source);
  }
});

test('installer API example has no keys, tokens or configured shared credentials', () => {
  const example = JSON.parse(read('api_config.example.json'));
  for (const provider of ['gemini', 'openai', 'openrouter']) {
    const section = example[provider];
    assert.ok(section);
    assert.ok(!section.api_key);
    assert.ok(!section.api_keys?.length);
    assert.ok(section.model);
  }
  assert.equal(example.provider, 'gemini');
  assert.ok(!pkg.build.files.includes('api_config.json'));
});

test('PDF vendor version, native runtime and dependency locks agree', () => {
  const manifest = JSON.parse(read('vendor/pdfjs/manifest.json'));
  assert.equal(manifest.version, pkg.dependencies['pdfjs-dist']);
  assert.equal(require('pdfjs-dist/package.json').version, manifest.version);
  assert.ok(!fs.existsSync(path.join(root, 'vendor/pdf-3.11.174.min.js')));
  assert.equal(require('better-sqlite3/package.json').version, pkg.dependencies['better-sqlite3']);
  assert.equal(require('electron/package.json').version, pkg.devDependencies.electron);
});
