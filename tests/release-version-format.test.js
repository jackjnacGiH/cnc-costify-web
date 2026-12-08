'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

function priorLabel(version) {
  const [major, minor] = version.split('.');
  return `V${major}.${Number(major) >= 6 ? minor.padStart(2, '0') : minor}`;
}

// Run the complete updater against in-memory fixtures. This validates writes
// without ever changing repository metadata, installed files or user settings.
function runUpdater(previous, next) {
  const label = priorLabel(previous);
  const [major, minor] = previous.split('.');
  const tag = Number(major) >= 6 ? `v${major}${minor.padStart(2, '0')}` : `v${minor}`;
  const fixture = new Map();
  const put = (file, value) => fixture.set(path.join(root, file), value);
  put('package.json', JSON.stringify({
    name: 'cnc-costify-ai-v5', version: previous, description: `CNC Costify AI ${label} — quoting application`,
    scripts: {
      [`build:${tag}`]: `npm run verify:${tag}`,
      [`verify:${tag}`]: `node scripts/verify.js "release_v5/CNC Costify AI ${label} Setup.exe"`,
      'verify:release': `npm run verify:${tag}`
    },
    build: {
      appId: 'com.cnc.costify.ai.v5', productName: `CNC Costify AI ${label}`,
      artifactName: `CNC Costify AI ${label} Setup.exe`, directories: { output: 'release_v5' },
      protocols: [{ name: 'CNC Costify AI Protocol', schemes: ['cnc-costify'] }],
      nsis: { shortcutName: `CNC Costify AI ${label}`, uninstallDisplayName: 'Stable identity fixture' }
    }
  }));
  put('package-lock.json', JSON.stringify({ name: 'cnc-costify-ai-v5', version: previous, packages: { '': { version: previous, name: 'cnc-costify-ai-v5' } } }));
  const oldKill = `  nsExec::ExecToStack 'taskkill /IM "CNC Costify AI ${label}.exe" /F /T'\n  Pop $0\n`;
  put('build/installer.nsh', ['customInit', 'customUnInstall'].map(name => `!macro ${name}\n  DetailPrint "Stopping CNC Costify AI if running..."\n${oldKill}!macroend\n`).join('\n'));
  put('CNC_Costify_AI_V6.html', `<title>CNC Costify AI ${label}</title>`);
  put('Assembly_File.html', `<title>Multi-Assembly — CNC Costify AI ${label}</title><span class="badge ai">${label}</span>const draft={version:'${major}.${minor}'};`);
  put('PDF_JPG_Costify.html', `<h1 className="text-base font-black tracking-tight">PDF/JPG <span className="badge">${label}</span></h1>`);
  put('server.py', `# Server Script Version: ${previous}`);
  put('electron/main.js', `title: 'CNC Costify AI ${label}'\ntitle: 'Activation – CNC Costify AI ${label}'\napp.setAsDefaultProtocolClient('cnc-costify');`);
  put('electron/activation.html', `<title>Activation – CNC Costify AI ${label}</title>`);
  put('lib/licenseSigner.js', `// Desktop ${label}+ verifies\nconst licenseKeyId='admin-key-2026';`);
  for (const locale of ['th', 'en']) put(`website/messages/${locale}.json`, JSON.stringify({ Brand: { version: label }, Hero: { badge: `${label} Release` }, Preview: { subtitle: `Application ${label}` } }));
  for (const name of ['layout.tsx', 'page.tsx', 'download/page.tsx', 'docs/page.tsx', 'features/page.tsx']) put(`website/src/app/[locale]/${name}`, `Current ${label} — guide /downloads/CNC-Costify-${label}-User-Guide-TH.html`);
  const writes = new Map();
  let exitCode;
  const stop = new Error('Updater stopped');
  const context = {
    __dirname: path.join(root, 'scripts'),
    process: { argv: ['node', 'update-version.js', next], exit(code) { exitCode = code; throw stop; } },
    console: { log() {}, error() {} },
    require(name) {
      if (name === 'path') return path;
      if (name === 'fs') return {
        readFileSync(file) { if (!fixture.has(file)) throw new Error(`Unexpected fixture read ${file}`); return fixture.get(file); },
        existsSync(file) { return fixture.has(file); },
        writeFileSync(file, value) { assert.ok(fixture.has(file), `write only existing metadata fixture: ${file}`); fixture.set(file, String(value)); writes.set(file, String(value)); }
      };
      throw new Error(`Unexpected updater dependency ${name}`);
    }
  };
  try { vm.runInNewContext(read('scripts/update-version.js'), context); }
  catch (error) { if (error !== stop) throw error; }
  return { writes, exitCode, get: file => fixture.get(path.join(root, file)) };
}

test('release verifiers use padded V6 minor labels while preserving historical V5 formatting', () => {
  const packageSource = read('scripts/verify_part_library_package.js');
  const websiteSource = read('scripts/verify_website_release.js');
  const excelSource = read('scripts/verify_pdf_export_api.js');
  const packageFormatter = packageSource.match(/const \[releaseMajor, releaseMinor\][^\n]*\nconst versionLabel[^\n]*/)?.[0];
  const websiteFormatter = websiteSource.match(/const \[releaseMajor, releaseMinor\][^\n]*\nconst version[^\n]*/)?.[0];
  const excelFormatter = excelSource.match(/const versionParts[^\n]*\nconst displayVersion[^\n]*/)?.[0];
  assert.ok(packageFormatter && websiteFormatter && excelFormatter);
  for (const [version, expected] of [
    ['5.0.0', 'V5.0'], ['5.101.0', 'V5.101'], ['6.0.0', 'V6.00'],
    ['6.1.2', 'V6.01'], ['6.10.0', 'V6.10'], ['6.100.4', 'V6.100'], ['7.0.0', 'V7.00']
  ]) {
    assert.equal(vm.runInNewContext(`${packageFormatter}\nversionLabel`, { pkg: { version } }), expected);
    assert.equal(vm.runInNewContext(`${websiteFormatter}\nversion`, { pkg: { version } }), expected);
    assert.equal(vm.runInNewContext(`${excelFormatter}\ndisplayVersion`, { packageVersion: version }), expected);
  }
});

test('version updater retains canonical SemVer, stable identity and old NSIS cleanup while updating V6 display metadata', () => {
  for (const [previous, next, expected, tag] of [
    ['5.101.0', '5.102.0', 'V5.102', 'v102'],
    ['5.101.0', '6.0.0', 'V6.00', 'v600'],
    ['6.0.0', '6.1.7', 'V6.01', 'v601'],
    ['6.1.0', '6.1.2', 'V6.01', 'v601'],
    ['6.10.0', '6.100.0', 'V6.100', 'v6100']
  ]) {
    const result = runUpdater(previous, next);
    assert.equal(result.exitCode, undefined);
    const pkg = JSON.parse(result.get('package.json'));
    const lock = JSON.parse(result.get('package-lock.json'));
    assert.equal(pkg.version, next);
    assert.equal(lock.version, next);
    assert.equal(lock.packages[''].version, next);
    assert.equal(pkg.name, 'cnc-costify-ai-v5');
    assert.equal(pkg.build.appId, 'com.cnc.costify.ai.v5');
    assert.equal(pkg.build.directories.output, 'release_v5');
    assert.deepEqual(pkg.build.protocols, [{ name: 'CNC Costify AI Protocol', schemes: ['cnc-costify'] }]);
    assert.equal(pkg.build.nsis.uninstallDisplayName, 'Stable identity fixture');
    assert.equal(pkg.build.productName, `CNC Costify AI ${expected}`);
    assert.equal(pkg.build.artifactName, `CNC Costify AI ${expected} Setup.exe`);
    assert.equal(pkg.build.nsis.shortcutName, `CNC Costify AI ${expected}`);
    assert.ok(pkg.scripts[`verify:${tag}`]);
    assert.equal(pkg.scripts[`build:${tag}`], `npm run verify:${tag}`);
    assert.equal(pkg.scripts['verify:release'], `npm run verify:${tag}`);
    assert.ok(pkg.scripts[`verify:${tag}`].includes(`CNC Costify AI ${expected} Setup.exe`));
    assert.ok(result.get('build/installer.nsh').includes(`CNC Costify AI ${priorLabel(previous)}.exe`));
    assert.ok(result.get('build/installer.nsh').includes(`CNC Costify AI ${expected}.exe`));
    for (const file of ['CNC_Costify_AI_V6.html', 'Assembly_File.html', 'PDF_JPG_Costify.html', 'electron/main.js', 'electron/activation.html']) assert.ok(result.get(file).includes(expected), file);
    assert.ok(result.get('Assembly_File.html').includes(`version:'${next.split('.').slice(0, 2).join('.')}'`));
    assert.ok(result.get('server.py').includes(`Server Script Version: ${next}`));
    assert.ok(result.get('lib/licenseSigner.js').includes(`Desktop ${expected}+ verifies`));
    assert.ok(result.get('lib/licenseSigner.js').includes("licenseKeyId='admin-key-2026'"));
    for (const locale of ['th', 'en']) {
      const messages = JSON.parse(result.get(`website/messages/${locale}.json`));
      assert.equal(messages.Brand.version, expected);
      assert.ok(messages.Hero.badge.includes(expected));
      assert.ok(messages.Preview.subtitle.includes(expected));
    }
    for (const name of ['layout.tsx', 'page.tsx', 'download/page.tsx', 'docs/page.tsx', 'features/page.tsx']) assert.ok(result.get(`website/src/app/[locale]/${name}`).includes(expected), name);
  }
});

test('version updater rejects padded or malformed SemVer before any metadata write', () => {
  for (const version of ['6.00.0', '06.0.0', '6.0.00', '6.0', 'V6.00', '6.0.0-preview', '6.0.0 extra', undefined]) {
    const result = runUpdater('5.101.0', version);
    assert.equal(result.exitCode, 1, String(version));
    assert.equal(result.writes.size, 0, String(version));
  }
});
