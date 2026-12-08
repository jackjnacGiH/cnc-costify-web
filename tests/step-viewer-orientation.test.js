const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const main = fs.readFileSync(path.join(root, 'CNC_Costify_AI_V6.html'), 'utf8');

function extractFunction(name) {
  const start = main.indexOf(`function ${name}(`);
  assert.notEqual(start, -1, `${name} must exist`);
  let depth = 0;
  let entered = false;
  for (let index = start; index < main.length; index += 1) {
    if (main[index] === '{') {
      depth += 1;
      entered = true;
    } else if (main[index] === '}') {
      depth -= 1;
      if (entered && depth === 0) return main.slice(start, index + 1);
    }
  }
  throw new Error(`Unable to extract ${name}`);
}

test('landscape roll makes the longest projected axis horizontal using the shortest camera roll', () => {
  const context = { Math, Number };
  vm.runInNewContext(extractFunction('step3DLandscapeRoll'), context);
  assert.ok(Math.abs(context.step3DLandscapeRoll(100, 0)) < 1e-12);
  assert.ok(Math.abs(Math.abs(context.step3DLandscapeRoll(0, 100)) - Math.PI / 2) < 1e-9);
  assert.ok(Math.abs(context.step3DLandscapeRoll(-100, -50) + Math.atan(0.5)) < 1e-9);
});

test('orbit deltas stay intuitive after the camera rolls to landscape', () => {
  const context = { Math };
  vm.runInNewContext(extractFunction('step3DOrbitDeltas'), context);

  const unchanged = context.step3DOrbitDeltas(12, -7, 0);
  assert.deepEqual({ ...unchanged }, { x: 12, y: -7 });

  const horizontal = context.step3DOrbitDeltas(10, 0, -Math.PI / 2);
  const vertical = context.step3DOrbitDeltas(0, 10, -Math.PI / 2);
  assert.ok(Math.abs(horizontal.x) < 1e-12);
  assert.ok(Math.abs(horizontal.y - 10) < 1e-12);
  assert.ok(Math.abs(vertical.x + 10) < 1e-12);
  assert.ok(Math.abs(vertical.y) < 1e-12);
});

test('viewer applies landscape alignment only to the initial ISO view and preserves CAD standard views', () => {
  assert.match(main, /cameraRoll:\s*0/);
  assert.match(main, /setStep3DView\('iso'\);\s*alignStep3DLongestAxisHorizontally\(geometry\.boundingBox\);/);
  assert.match(main, /view === 'iso' \|\| view === 'front' \|\| view === 'top' \|\| view === 'right'/);
  assert.match(main, /longest\.length < second\.length \* 1\.12/);
  assert.match(main, /step3DOrbitDeltas\(dx, dy, state\.cameraRoll\)/);
});
