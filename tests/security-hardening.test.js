const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { isTrustedLocalRequest } = require('../lib/localRequestSecurity');
const { isTrustedRenderer } = require('../electron/rendererTrust');
const root = path.join(__dirname, '..');

function request(headers = {}, address = '127.0.0.1') {
  return { socket: { remoteAddress: address }, headers: {host:'localhost:5000', ...headers} };
}
test('local APIs allow desktop and CLI loopback, reject foreign origins, rebinding and reverse proxies', () => {
  assert.equal(isTrustedLocalRequest(request()), true);
  assert.equal(isTrustedLocalRequest(request({origin:'http://localhost:5000',referer:'http://localhost:5000/aey'})), true);
  assert.equal(isTrustedLocalRequest(request({origin:'http://127.0.0.1:5000'}, '::ffff:127.0.0.1')), true);
  for (const headers of [{origin:'https://evil.example'}, {origin:'null'}, {host:'evil.example:5000'},
    {origin:'http://localhost:3000'}, {'x-forwarded-for':'10.0.0.2'}, {'x-forwarded-host':'api.cnccostify.cloud'}, {'x-real-ip':'192.0.2.1'}, {'x-forwarded-proto':'https'},
    {'sec-fetch-site':'cross-site'}, {referer:'https://evil.example/path'}]) {
    assert.equal(isTrustedLocalRequest(request(headers)), false, JSON.stringify(headers));
  }
  assert.equal(isTrustedLocalRequest(request({}, '192.168.1.2')), false);
  assert.equal(isTrustedLocalRequest(request({host:'127.0.0.1:6123'}, '::1'), 6123), true);
});

test('IPC trusts only its own desktop/activation window and same-origin frames', () => {
  const main = {}, activation = {};
  const activationPath = path.join(root,'electron','activation.html');
  const options = { main, activation, activationPath, origin:'http://localhost:5000/' };
  const event = (sender,url) => ({sender,senderFrame:{url}});
  assert.equal(isTrustedRenderer(event(main,'http://localhost:5000/aey'),options),true);
  assert.equal(isTrustedRenderer(event(main,'https://evil.example/'),options),false);
  assert.equal(isTrustedRenderer(event({},'http://localhost:5000/'),options),false);
  assert.equal(isTrustedRenderer(event(activation,require('url').pathToFileURL(activationPath).href),options),true);
  assert.equal(isTrustedRenderer(event(activation,require('url').pathToFileURL(path.join(root,'server.js')).href),options),false);
});

test('server never serves repository root and local endpoints precede parsers', () => {
  const source = fs.readFileSync(path.join(root,'server.js'),'utf8');
  assert.doesNotMatch(source,/express\.static\(__dirname\)/);
  assert.match(source,/app\.listen\(PORT, '127\.0\.0\.1'/);
  assert.ok(source.indexOf('LOCAL_API_PREFIXES') < source.indexOf('app.use(express.json'));
  assert.match(source,/app\.all\('\/api\/\*', _requireLoopbackRequest/);
});

test('clipboard stays behind trusted IPC without opening browser permissions', () => {
  const source = fs.readFileSync(path.join(root,'electron/main.js'),'utf8');
  assert.match(source,/isTrustedRenderer\(event/);
  assert.match(source,/INVALID_CLIPBOARD_TEXT/);
  assert.match(source,/clipboard\.writeText\(text\);\s*return \{ ok: true \}/);
  assert.doesNotMatch(source,/permission === 'clipboard[^\n]+callback\(true\)/);
});

test('binary website proxy preserves response bytes and empty responses', () => {
  const source = fs.readFileSync(path.join(root,'website/src/lib/backendProxy.ts'),'utf8');
  assert.match(source,/await upstream\.arrayBuffer\(\)/);
  assert.doesNotMatch(source,/await upstream\.text\(\)/);
  assert.match(source,/status === 204 \|\| status === 304/);
});
