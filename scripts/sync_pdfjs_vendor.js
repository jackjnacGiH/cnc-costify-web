'use strict';

// Regenerate offline PDF assets only from the exact package-lock dependency.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const root = path.resolve(__dirname, '..');
const source = path.join(root, 'node_modules', 'pdfjs-dist');
const destination = path.join(root, 'vendor', 'pdfjs');
const version = require(path.join(source, 'package.json')).version;
if (version !== '6.4.299') throw new Error(`Unreviewed PDF.js version: ${version}`);
const files = ['legacy/build/pdf.mjs', 'legacy/build/pdf.worker.mjs', 'LICENSE'];
for (const folder of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
  for (const name of fs.readdirSync(path.join(source, folder))) {
    if (fs.statSync(path.join(source, folder, name)).isFile()) files.push(`${folder}/${name}`);
  }
}
const hashes = {};
for (const relative of files) {
  const target = relative.replace('legacy/build/', '');
  const bytes = fs.readFileSync(path.join(source, relative));
  fs.mkdirSync(path.dirname(path.join(destination, target)), { recursive: true });
  fs.writeFileSync(path.join(destination, target), bytes);
  hashes[target] = crypto.createHash('sha256').update(bytes).digest('hex').toUpperCase();
}
fs.writeFileSync(path.join(destination, 'manifest.json'), JSON.stringify({ version, files: hashes }, null, 2) + '\n');
console.log(`PDF.js ${version}: ${files.length} verified-package assets copied for offline use`);
