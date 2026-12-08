'use strict';

// Read-only release checks. No AI, authenticated account actions or payments.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const [releaseMajor, releaseMinor] = pkg.version.split('.');
const version = `V${releaseMajor}.${Number(releaseMajor) >= 6 ? releaseMinor.padStart(2, '0') : releaseMinor}`;
const deployment = process.argv[2];
const guide = `/downloads/CNC-Costify-${version}-User-Guide-TH.html`;
const installer = `https://api.cnccostify.cloud/downloads/CNC-Costify-AI-${version}-Setup.exe`;
const localInstaller = path.join(root, 'release_v5', `CNC Costify AI ${version} Setup.exe`);

async function fileSha256(file) {
  const hash = crypto.createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  return hash.digest('hex').toUpperCase();
}

function vercelCommand(args) {
  if (process.platform !== 'win32') return { executable: 'vercel', args };
  const cliEntry = (process.env.PATH || '').split(path.delimiter)
    .map(directory => path.join(directory, 'node_modules', 'vercel', 'dist', 'vc.js'))
    .find(entry => fs.existsSync(entry));
  assert.ok(cliEntry, 'installed Vercel CLI entrypoint');
  return { executable: process.execPath, args: [cliEntry, ...args] };
}

async function readPage(route) {
  if (deployment) {
    // The CLI retains deployment protection; do not print its credential headers.
    const command = vercelCommand([
      'curl', route, '--deployment', deployment, '--non-interactive', '--',
      '--silent', '--show-error', '--fail', '--max-time', '60',
    ]);
    const output = execFileSync(command.executable, command.args,
      { cwd: root, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'] });
    return output;
  }
  const response = await fetch(`https://www.cnccostify.cloud${route}`, {
    signal: AbortSignal.timeout(60000),
  });
  assert.equal(response.status, 200, route);
  return response.text();
}

async function main() {
  if (deployment) {
    assert.match(deployment, /^https:\/\/[a-z0-9-]+\.vercel\.app\/?$/i,
      'expected a plain Vercel deployment URL');
    const target = new URL(deployment);
    assert.equal(target.protocol, 'https:');
    assert.ok(target.hostname.endsWith('.vercel.app'));
    assert.equal(target.pathname, '/');
    assert.ok(!target.search && !target.hash && !target.username && !target.password);
  }
  const installerHash = await fileSha256(localInstaller);
  const installerSize = fs.statSync(localInstaller).size;
  for (const locale of ['th', 'en']) {
    for (const page of ['', '/features', '/docs', '/download', '/about', '/privacy', '/contact']) {
      const route = `/${locale}${page}`;
      const html = await readPage(route);
      const title = html.match(/<title>(.*?)<\/title>/s)?.[1];
      assert.ok(title?.includes(version), `${route}: current title`);
      if (page === '/docs' || page === '/download') {
        assert.ok(html.includes(guide), `${route}: current guide`);
      }
      if (page === '/download') {
        assert.ok(html.includes(installer), `${route}: current installer`);
        assert.ok(html.includes(installerHash), `${route}: exact current installer SHA-256`);
        assert.ok(html.includes(installerSize.toLocaleString('en-US')), `${route}: exact current installer byte count`);
        assert.ok(html.includes('NotSigned'), `${route}: unsigned status disclosed`);
        assert.ok(!html.includes('source is being prepared for release'), `${route}: no stale pre-build claim`);
      }
      if (page === '/docs') {
        assert.ok(html.includes(locale === 'th' ? 'ซ้ายสุด' : 'active tab'), `${route}: new worksheet order documented`);
      }
      if (page === '/contact') {
        assert.ok(html.includes('tel:0811442000'), `${route}: existing phone retained`);
        assert.ok(html.includes('mailto:info@cnccostify.cloud'), `${route}: existing email retained`);
        assert.ok(html.includes('https://www.facebook.com/profile.php?id=61595187775391'), `${route}: existing Facebook retained`);
      }
      console.log(`PASS ${route}: ${version}`);
    }
  }
  const guideBody = await readPage(guide);
  assert.ok(guideBody.includes(`<title>คู่มือ CNC Costify AI ${version}`));
  assert.ok(guideBody.includes('ซ้ายสุด'), 'current manual: new worksheets first');
  assert.equal((guideBody.match(/<section id=/g) || []).length, 11, 'current manual retains eleven chapters');
  const images = [...new Set([...guideBody.matchAll(/<img[^>]+src="([^"]+)"/g)]
    .map(match => match[1]).filter(source => source.startsWith('/')))];
  for (const source of images) {
    assert.ok(fs.existsSync(path.join(root, 'website', 'public', source)), source);
    if (!deployment) {
      const response = await fetch(`https://www.cnccostify.cloud${source}`, {
        method: 'HEAD', signal: AbortSignal.timeout(30000),
      });
      assert.equal(response.status, 200, source);
      assert.match(response.headers.get('content-type') || '', /^image\//, source);
    }
  }
  console.log(`PASS ${guide}: ${images.length} illustrations`);
  if (!deployment) {
    const local = localInstaller;
    const response = await fetch(installer, { method: 'HEAD', signal: AbortSignal.timeout(30000) });
    assert.equal(response.status, 200, 'installer');
    const size = installerSize;
    assert.equal(Number(response.headers.get('content-length')), size);
    console.log(`PASS installer: ${response.headers.get('content-length')} bytes`);
    const descriptor = fs.openSync(local, 'r');
    try {
      for (const offset of [0, Math.floor(size / 2), size - 1024]) {
        const range = await fetch(installer, {
          headers: { Range: `bytes=${offset}-${offset + 1023}` },
          signal: AbortSignal.timeout(30000),
        });
        assert.equal(range.status, 206, `installer range ${offset}`);
        const expected = Buffer.alloc(1024);
        assert.equal(fs.readSync(descriptor, expected, 0, 1024, offset), 1024);
        const downloaded = Buffer.from(await range.arrayBuffer());
        assert.ok(downloaded.equals(expected), `installer range ${offset}: byte match`);
        console.log(`PASS installer range ${offset}: byte match`);
      }
    } finally { fs.closeSync(descriptor); }
  }
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
