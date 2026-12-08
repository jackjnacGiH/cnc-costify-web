'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const mainHtml = fs.readFileSync(path.join(root, 'CNC_Costify_AI_V6.html'), 'utf8');
const preload = fs.readFileSync(path.join(root, 'electron', 'preload.js'), 'utf8');
const electronMain = fs.readFileSync(path.join(root, 'electron', 'main.js'), 'utf8');
const partLibraryService = fs.readFileSync(path.join(root, 'electron', 'partLibraryService.js'), 'utf8');
const server = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

test('desktop shell exposes the Part Library as a bilingual Settings workspace panel', () => {
  assert.match(mainHtml, /id="partLibraryTab"[^>]+class="hidden [^"]*"[^>]+aria-hidden="true"/);
  assert.match(mainHtml, /id="settingsNavPartLibrary"[^>]+aria-controls="partLibraryPage"[^>]+data-settings-section="part-library"/);
  assert.match(mainHtml, /id="partLibraryPage"[\s\S]{0,360}<iframe id="partLibraryFrame" src="\/part-library"/);
  assert.match(mainHtml, /partLibraryTab:\s*"คลังราคา Part"/);
  assert.match(mainHtml, /partLibraryTab:\s*"Part Library"/);
  assert.match(mainHtml, /workspace\.appendChild\(partLibraryPage\)/);
  assert.match(mainHtml, /\[mainTab, licenseTab, chatTab, aeyTab, assemblyFileTab, toleranceTab\]\.forEach\(t => \{/,
    'legacy Part Library cleanup must not hide the active Settings panel when returning through settingTab');
  assert.doesNotMatch(mainHtml, /\[mainTab, settingTab, licenseTab, chatTab, aeyTab, assemblyFileTab, toleranceTab\]\.forEach\(t => \{[\s\S]{0,260}partLibraryPage\.classList\.add\('hidden'\)/,
    'settingTab must be excluded from the legacy Part Library hide list');
  assert.equal((mainHtml.match(/id="partLibraryFrame"/g) || []).length, 1);
  assert.doesNotMatch(mainHtml, /partLibraryFrame[^\n;]*(?:\.src\s*=|setAttribute\(['"]src)/);
  assert.match(mainHtml, /type:\s*'cnc-costify-language',[\s\S]{0,120}language:\s*currentLang/);
  assert.match(mainHtml, /document\.getElementById\('partLibraryFrame'\)\?\.addEventListener\('load', syncPartLibraryLanguage\)/);
  assert.match(mainHtml, /#settingPage #partLibraryPage\.settings-panel[\s\S]{0,300}height:\s*100%/);
});

test('Part Library data stays behind an allowlisted Electron IPC bridge', () => {
  assert.match(preload, /exposeInMainWorld\('partLibraryAPI'/);
  for (const channel of [
    'part-library:list', 'part-library:get', 'part-library:save',
    'part-library:archive', 'part-library:restore', 'part-library:backup',
    'part-library:restore-backup', 'part-library:get-image',
    'part-library:match-rows', 'part-library:stats',
  ]) assert.match(preload, new RegExp(channel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));

  assert.match(server, /app\.get\('\/part-library'/);
  assert.doesNotMatch(server, /app\.(?:get|post|put|patch|delete)\('\/api\/part-library/);
  assert.match(electronMain, /getTrustedWebContents:\s*\(\) => \(mainWin[^\n]+mainWin\.webContents/);
  assert.match(electronMain, /getTrustedOrigin:/);
  assert.match(partLibraryService, /event\.sender !== trustedOwner/);
  assert.match(partLibraryService, /parsed\.origin === expected\.origin/);
});

test('packaged shell fails closed instead of reusing an occupied application port', () => {
  assert.match(electronMain, /!app\.isPackaged && process\.env\.APP_URL/);
  assert.match(electronMain, /Refusing to reuse occupied application port/);
  assert.doesNotMatch(electronMain, /Port \$\{port\} already in use — reusing existing server/);
  assert.match(electronMain, /if \(await startExpressServer\(\)\) \{[\s\S]{0,120}createWindow\(\)/);
  assert.match(electronMain, /if \(!\(await startExpressServer\(\)\)\) \{[\s\S]{0,120}desktop_server_port_unavailable/);
});

test('installer includes the Part Library UI and bundled PKWS2 reference image', () => {
  assert.ok(pkg.build.files.includes('Part_Library.html'));
  assert.ok(pkg.build.files.includes('assets/**'));
  const seedImage = path.join(root, 'assets', 'part-library', 'pkws2.png');
  assert.ok(fs.existsSync(seedImage));
  assert.equal(fs.statSync(seedImage).size, 66357);
});
