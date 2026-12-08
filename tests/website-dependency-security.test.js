'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// Guards the website's 2026-12 dependency repair, not the separate Desktop tree.
const website = path.join(__dirname, '..', 'website');
const manifest = JSON.parse(fs.readFileSync(path.join(website, 'package.json'), 'utf8'));
const lock = JSON.parse(fs.readFileSync(path.join(website, 'package-lock.json'), 'utf8'));
function atLeast(version, minimum) {
  assert.match(version, /^\d+\.\d+\.\d+$/, 'a stable resolved version is required');
  const actual = version.split('.').map(Number), expected = minimum.split('.').map(Number);
  for (let i = 0; i < 3; i++) if (actual[i] !== expected[i]) return actual[i] > expected[i];
  return true;
}
function copies(name) {
  return Object.entries(lock.packages).filter(([location, entry]) =>
    location === `node_modules/${name}` || location.endsWith(`/node_modules/${name}`) || entry.name === name);
}

test('website Next and its lint configuration pin the same patched stable 16.x release', () => {
  const version = manifest.dependencies.next;
  assert.ok(atLeast(version, '16.5.0'));
  assert.equal(version.split('.')[0], '16', 'no unrelated framework major upgrade');
  assert.equal(manifest.devDependencies['eslint-config-next'], version);
  assert.equal(lock.packages[''].dependencies.next, version);
  assert.equal(lock.packages[''].devDependencies['eslint-config-next'], version);
  assert.equal(manifest.dependencies.react, '19.2.4');
  assert.equal(manifest.dependencies['react-dom'], '19.2.4');
});

test('all resolved Next and image-processor copies clear the known RCE affected ranges', () => {
  assert.ok(copies('next').length);
  for (const [location, entry] of copies('next')) assert.ok(atLeast(entry.version, '16.5.0'), location);
  assert.ok(copies('sharp').length, 'Next image-processing dependency is retained');
  for (const [location, entry] of copies('sharp')) assert.ok(atLeast(entry.version, '0.35.5'), location);
});

test('all resolved cross-spawn and Zod copies clear the reported command/memory advisories', () => {
  assert.ok(copies('cross-spawn').length);
  for (const [location, entry] of copies('cross-spawn')) {
    const major = Number(entry.version.split('.')[0]);
    assert.ok(major === 6 || major === 7, 'a dependency-major change needs separate review');
    assert.ok(atLeast(entry.version, major === 6 ? '6.0.7' : '7.1.0'), location);
  }
  assert.ok(copies('zod').length);
  for (const [location, entry] of copies('zod')) assert.ok(atLeast(entry.version, '4.6.6'), location);
});
