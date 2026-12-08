const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const asar = require('@electron/asar');

const root = path.resolve(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const [releaseMajor, releaseMinor] = String(pkg.version).split('.');
const versionLabel = `V${releaseMajor}.${Number(releaseMajor) >= 6 ? releaseMinor.padStart(2, '0') : releaseMinor}`;
const releaseDir = path.join(root, 'release_v5');
const unpackedDir = path.join(releaseDir, 'win-unpacked');
const resourcesDir = path.join(unpackedDir, 'resources');
const installerPath = path.join(releaseDir, `CNC Costify AI ${versionLabel} Setup.exe`);
const executablePath = path.join(unpackedDir, `CNC Costify AI ${versionLabel}.exe`);
const asarPath = path.join(resourcesDir, 'app.asar');
const packagedBackendPath = path.join(resourcesDir, 'CNC-Costify-AI.exe');
const builtBackendPath = path.join(root, 'dist', 'CNC-Costify-AI.exe');
const nativeBindingPath = path.join(
  resourcesDir,
  'app.asar.unpacked',
  'node_modules',
  'better-sqlite3',
  'prebuilds',
  'win32-x64.node',
);

function assertFile(filePath, label) {
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    throw new Error(`${label} is missing: ${filePath}`);
  }
}

function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex').toUpperCase();
}

[
  [installerPath, 'installer'],
  [executablePath, 'packaged executable'],
  [asarPath, 'app.asar'],
  [packagedBackendPath, 'packaged Python backend'],
  [builtBackendPath, 'built Python backend'],
  [nativeBindingPath, 'packaged better-sqlite3 native binding'],
].forEach(([filePath, label]) => assertFile(filePath, label));

const requiredAsarFiles = [
  'CNC_Costify_AI_V6.html',
  'PDF_JPG_Costify.html',
  'Assembly_File.html',
  'Part_Library.html',
  'assets/part-library/pkws2.png',
  'electron/main.js',
  'electron/preload.js',
  'electron/rendererTrust.js',
  'electron/webAuth.js',
  'electron/partLibraryService.js',
  'electron/misumiChromeBridge.js',
  'electron/misumiLookup.js',
  'electron/misumiExtensionId.json',
  'lib/mainExcelExport.js',
  'lib/richClipboard.js',
  'vendor/cnc-quote-clipboard.js',
  'vendor/cnc-image-hover.js',
  'vendor/cnc-step-thumbnail.js',
  'lib/partLibraryDb.js',
  'lib/localRequestSecurity.js',
  'lib/aiProviderRouting.js',
  'lib/misumiQuoteConnector.js',
  'lib/orderManager.js',
  'server.js',
  'vendor/cnc-pricing-engine.js',
  'vendor/cnc-assembly-export.js',
  'vendor/cnc-default-settings.js',
  'vendor/cnc-part-library.js',
  'vendor/cnc-quote-snapshot.js',
  'vendor/cnc-preview-queue.js',
  'vendor/cnc-pdfjs-loader.js',
  'vendor/pdfjs/manifest.json',
];
const pdfManifest = JSON.parse(fs.readFileSync(path.join(root, 'vendor', 'pdfjs', 'manifest.json'), 'utf8'));
for (const relativePath of Object.keys(pdfManifest.files)) requiredAsarFiles.push(`vendor/pdfjs/${relativePath}`);
for (const relativePath of requiredAsarFiles) {
  const asarRelativePath = relativePath.split('/').join(path.sep);
  const buffer = asar.extractFile(asarPath, asarRelativePath);
  if (!buffer || buffer.length === 0) throw new Error(`Packaged file is empty: ${relativePath}`);
  const source = fs.readFileSync(path.join(root, relativePath));
  if (sha256(buffer) !== sha256(source)) {
    throw new Error(`Packaged source is stale: ${relativePath}`);
  }
}

const packagedEntries = new Set(asar.listPackage(asarPath).map(entry => entry.replace(/^\\/, '').replace(/\\/g, '/')));
if (packagedEntries.has('api_config.json')) {
  throw new Error('Private api_config.json must never be included in the installer');
}
for (const entry of packagedEntries) {
  if (/(^|\/)(?:\.env(?:\.[^/]*)?|web-session\.json|license\.dat)$/.test(entry)) {
    throw new Error(`Private configuration must not be packaged: ${entry}`);
  }
}
if ([...packagedEntries].some(entry => /pdf-3\.11\.174/.test(entry))) {
  throw new Error('Obsolete PDF.js assets must not be packaged');
}
if (!packagedEntries.has('api_config.example.json')) {
  throw new Error('Safe API configuration example is missing from the installer');
}

const packagedSeed = asar.extractFile(asarPath, path.join('assets', 'part-library', 'pkws2.png'));
const expectedSeedHash = 'E6B8249C86662CCE381FD7E29F018E280585C5B4320E2D9A14A26E47B8BD4D32';
if (sha256(packagedSeed) !== expectedSeedHash) {
  throw new Error('The packaged PKWS2 reference image does not match the approved seed image');
}

const freshnessInputs = [
  'package.json',
  'CNC_Costify_AI_V6.html',
  'Part_Library.html',
  'PDF_JPG_Costify.html',
  'Assembly_File.html',
  'electron/main.js',
  'electron/preload.js',
  'electron/partLibraryService.js',
  'electron/misumiChromeBridge.js',
  'electron/misumiLookup.js',
  'electron/misumiExtensionId.json',
  'lib/mainExcelExport.js',
  'lib/partLibraryDb.js',
  'server.js',
  'server.py',
  'rthook_occ.py',
  'vendor/cnc-part-library.js',
  'vendor/cnc-pricing-engine.js',
  'vendor/cnc-assembly-export.js',
  'vendor/cnc-default-settings.js',
].map((relativePath) => path.join(root, relativePath));
const newestSourceMtime = Math.max(...freshnessInputs.map((filePath) => fs.statSync(filePath).mtimeMs));
if (fs.statSync(installerPath).mtimeMs + 1000 < newestSourceMtime) {
  throw new Error(`Installer is stale: rebuild ${path.basename(installerPath)} after the latest source changes`);
}

const backendSourceMtime = Math.max(
  ...['server.py', 'step_worker.py', 'step_geometry.py', 'rthook_occ.py', 'CNC-Costify-AI.onefile.spec']
    .map((relativePath) => fs.statSync(path.join(root, relativePath)).mtimeMs),
);
if (fs.statSync(builtBackendPath).mtimeMs + 1000 < backendSourceMtime) {
  throw new Error('Built Python backend is stale: run backend:build:onefile before packaging');
}
if (sha256(fs.readFileSync(packagedBackendPath)) !== sha256(fs.readFileSync(builtBackendPath))) {
  throw new Error('Packaged Python backend does not match the freshly built backend');
}

const packagedModulePath = path.join(asarPath, 'lib', 'partLibraryDb.js');
const packagedSeedPath = path.join(asarPath, 'assets', 'part-library', 'pkws2.png');
const smokeCode = String.raw`
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const { PartLibraryDb } = require(process.argv[1]);
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'cnc-part-library-package-'));
  const library = new PartLibraryDb({
    databasePath: path.join(directory, 'part-library.db'),
    seedImagePath: process.argv[2],
  });
  try {
    const page = library.listParts({ query: 'PKWS2' });
    const part = page.items && page.items[0];
    if (!part || part.partCode !== 'PKWS2' || part.priceSatang !== 7735 || part.imageCount !== 1) {
      throw new Error('Packaged Part Library seed smoke test failed');
    }
    const match = library.lookupOne({ partCode: 'PKWS2' });
    if (!match || match.status !== 'matched' || match.matches[0].priceSatang !== 7735) {
      throw new Error('Packaged Part Library exact-match smoke test failed');
    }
    console.log('PACKAGED_PART_LIBRARY_OK');
  } finally {
    library.close();
    fs.rmSync(directory, { recursive: true, force: true });
  }
`;

const pdfSmokeCode = String.raw`
  const assert = require('assert/strict');
  const { parseMisumiQuoteBuffer } = require(process.argv[1]);
  (async () => {
    const items = [['MISUMI TEST QUOTATION',40,780],['2 EA',315,690],['58.00',373,690],['116.00',435,690],['WY13-20',42,676],['3 EA',315,650],['254.14',373,650],['762.42',435,650],['MPBP8-12',42,636]];
    const stream = items.map(([text,x,y]) => 'BT /F1 10 Tf 1 0 0 1 '+x+' '+y+' Tm ('+text+') Tj ET').join('\n');
    const objects = ['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>','<< /Length '+Buffer.byteLength(stream)+' >>\nstream\n'+stream+'\nendstream'];
    let pdf = '%PDF-1.4\n'; const offsets = [];
    objects.forEach((object,index) => { offsets.push(Buffer.byteLength(pdf)); pdf += (index+1)+' 0 obj\n'+object+'\nendobj\n'; });
    const xref = Buffer.byteLength(pdf);
    pdf += 'xref\n0 6\n0000000000 65535 f \n'+offsets.map(offset => String(offset).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n';
    const quote = await parseMisumiQuoteBuffer(Buffer.from(pdf), 'synthetic-misumi.pdf');
    assert.equal(quote.rows.length, 2);
    assert.equal(quote.rows[0].qty, 2);
    assert.equal(quote.rows[0].unitPrice, 58);
    assert.equal(quote.rows[0].total, 116);
    console.log('PACKAGED_PDFJS_OK');
  })().catch(error => { console.error(error.message); process.exitCode = 1; });
`;

const smokeOutput = execFileSync(
  executablePath,
  ['-e', smokeCode, packagedModulePath, packagedSeedPath],
  {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    windowsHide: true,
  },
);
if (!smokeOutput.includes('PACKAGED_PART_LIBRARY_OK')) {
  throw new Error(`Packaged runtime smoke test did not complete: ${smokeOutput.trim()}`);
}

const pdfSmokeOutput = execFileSync(executablePath,
  ['-e', pdfSmokeCode, path.join(asarPath, 'lib', 'misumiQuoteConnector.js')],
  { cwd: root, encoding: 'utf8', env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, windowsHide: true, timeout: 45000 });
if (!pdfSmokeOutput.includes('PACKAGED_PDFJS_OK')) throw new Error('Packaged MISUMI PDF runtime did not complete');

execFileSync(
  process.execPath,
  [path.join(root, 'scripts', 'verify_pdf_export_api.js'), '--app-exe', executablePath],
  {
    cwd: root,
    env: process.env,
    stdio: 'inherit',
    windowsHide: true,
  },
);

console.log(`Part Library package verified: ${path.basename(installerPath)}`);
console.log(`Seed SHA-256: ${expectedSeedHash}`);
console.log('Packaged better-sqlite3 runtime: OK');
console.log('Packaged PDF/JPG Excel runtime: OK');
console.log('Packaged MISUMI PDF.js runtime: OK');
console.log('Packaged API key safety: private api_config.json excluded');
