const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const expected = {
  'tailwindcss-browser.js': '176E894661AA9CDC9A5CBA6C720044CBBF7B8BD80D1C9A142A7C24B1B6C50D15',
  'react-18.2.0.production.min.js': '4B4969FA4EF3594324DA2C6D78CE8766FBBC2FD121FFF395AEDF997DB0A99A06',
  'react-dom-18.2.0.production.min.js': '21758ED084CD0E37E735722EE4F3957EA960628A29DFA6C3CE1A1D47A2D6E4F7',
  'babel-standalone.min.js': '9A4B639C5C1E174EC4702ED5BA6CC897DD8DCBBB6FAF59C3A4B817A896C8AE2F',
  'three-0.158.0.min.js': '3B3A1C97DE3CE65EC5B28C28D9F2805A738E9651622691BA771AA95C79D41D51',
};

const vendorDir = path.join(__dirname, '..', 'vendor');
const pdfManifest = JSON.parse(fs.readFileSync(path.join(vendorDir, 'pdfjs', 'manifest.json'), 'utf8'));
if (pdfManifest.version !== '6.4.299') throw new Error('Unreviewed PDF.js vendor manifest version');
for (const [name, hash] of Object.entries(pdfManifest.files)) expected[`pdfjs/${name}`] = hash;
let failed = false;

for (const [name, expectedHash] of Object.entries(expected)) {
  const filePath = path.join(vendorDir, name);
  if (!fs.existsSync(filePath)) {
    console.error(`Missing vendor asset: ${name}`);
    failed = true;
    continue;
  }

  const actualHash = crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex').toUpperCase();
  if (actualHash !== expectedHash) {
    console.error(`Vendor integrity mismatch: ${name}`);
    console.error(`  expected ${expectedHash}`);
    console.error(`  actual   ${actualHash}`);
    failed = true;
  } else if (!name.startsWith('pdfjs/')) {
    console.log(`Vendor OK: ${name}`);
  }
}

const stlLoaderPath = path.join(__dirname, '..', 'STLLoader.js');
try {
  const sandbox = {
    THREE: {
      Loader: class Loader {
        constructor(manager) { this.manager = manager; }
      },
    },
  };
  vm.runInNewContext(fs.readFileSync(stlLoaderPath, 'utf8'), sandbox, { filename: stlLoaderPath });
  const loader = new sandbox.THREE.STLLoader({ name: 'test-manager' });
  if (!(loader instanceof sandbox.THREE.Loader)) {
    throw new Error('STLLoader does not extend THREE.Loader');
  }
  console.log('STLLoader compatibility OK: Three.js class-based Loader');
} catch (error) {
  console.error(`STLLoader compatibility failed: ${error.message}`);
  failed = true;
}

const pricingEnginePath = path.join(vendorDir, 'cnc-pricing-engine.js');
try {
  const sandbox = {};
  vm.runInNewContext(fs.readFileSync(pricingEnginePath, 'utf8'), sandbox, { filename: pricingEnginePath });
  const pricing = sandbox.CncPricing;
  if (!pricing || typeof pricing.calculateCncDiscount !== 'function' || typeof pricing.parseStock !== 'function') {
    throw new Error('shared pricing API is incomplete');
  }
  const smoke = pricing.calculateCncDiscount({ baseCnc: 1690, qty: 6 });
  if (smoke.netCnc !== 1630 || smoke.discountPercent !== 4 || !pricing.POLICY_VERSION) {
    throw new Error('shared pricing policy smoke test failed');
  }
  console.log(`Pricing engine compatibility OK: ${pricing.POLICY_VERSION}`);
} catch (error) {
  console.error(`Pricing engine compatibility failed: ${error.message}`);
  failed = true;
}

if (failed) process.exit(1);
for (const name of ['cnc-quote-snapshot.js', 'cnc-preview-queue.js', 'cnc-pdfjs-loader.js', 'cnc-quote-clipboard.js']) {
  new vm.Script(fs.readFileSync(path.join(vendorDir, name), 'utf8'), { filename: name });
}
console.log(`Vendor integrity verified: ${Object.keys(expected).length} third-party files + shared pricing engine`);
