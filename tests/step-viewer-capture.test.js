'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const THREE = require('three');
const main = fs.readFileSync(path.join(__dirname, '..', 'CNC_Costify_AI_V6.html'), 'utf8');

function extractFunction(name) {
  let start = main.indexOf(`function ${name}(`);
  assert.notEqual(start, -1, `${name} must exist`);
  if (main.slice(start - 6, start) === 'async ') start -= 6;
  let depth = 0;
  for (let index = main.indexOf('{', start); index < main.length; index += 1) {
    if (main[index] === '{') depth += 1;
    if (main[index] === '}' && --depth === 0) return main.slice(start, index + 1);
  }
  throw new Error(`Unable to extract ${name}`);
}

function loadFunctions(context, names) {
  vm.createContext(context);
  for (const name of names) vm.runInContext(extractFunction(name), context);
  return context;
}

test('alpha bounds crop only the nontransparent workpiece and keep edge antialias pixels', () => {
  const context = loadFunctions({ Math }, ['step3DImageAlphaBounds']);
  const image = { width: 8, height: 6, data: new Uint8ClampedArray(8 * 6 * 4) };
  assert.equal(context.step3DImageAlphaBounds(image), null);
  image.data[(2 * 8 + 3) * 4 + 3] = 255;
  image.data[(4 * 8 + 6) * 4 + 3] = 1;
  assert.deepEqual({ ...context.step3DImageAlphaBounds(image) }, { x: 3, y: 2, width: 4, height: 3 });
});

function captureHarness({ failRender = false, blank = false } = {}) {
  const state = {
    renderer: { outputColorSpace: THREE.SRGBColorSpace, toneMapping: THREE.NoToneMapping, toneMappingExposure: 1 },
    scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(38, 2, 0.1, 1000),
    modelGroup: new THREE.Group(), modelCenter: new THREE.Vector3(0, 0, 0),
    modelCorners: [new THREE.Vector3(-2, -1, -3), new THREE.Vector3(2, 1, 3)],
    target: new THREE.Vector3(6, 7, 8), homeTarget: new THREE.Vector3(-2, -1, -3),
    cameraRoll: 0.3, theta: 1.2, phi: 2.3
  };
  state.scene.background = new THREE.Color(0x123456);
  state.camera.position.set(12, 20, 18);
  state.camera.up.set(0.2, 0.8, 0.1).normalize();
  state.camera.lookAt(state.target);
  state.camera.updateMatrixWorld(true);
  const marker = new THREE.Object3D();
  marker.visible = true;
  state.pivotMarker = marker;
  state.modelGroup.add(marker);
  const helper = new THREE.Object3D();
  helper.visible = false;
  const visibleHelper = new THREE.Object3D();
  visibleHelper.visible = true;
  const light = new THREE.HemisphereLight();
  state.scene.add(state.modelGroup, helper, visibleHelper, light);

  const image = { width: 8, height: 6, data: new Uint8ClampedArray(8 * 6 * 4) };
  if (!blank) image.data[(2 * 8 + 3) * 4 + 3] = 255;
  const canvasOperations = [];
  const document = {
    createElement(type) {
      assert.equal(type, 'canvas');
      const canvas = {
        width: 0, height: 0,
        getContext() {
          return {
            drawImage(...args) { canvasOperations.push(args); },
            getImageData() { return image; }
          };
        },
        toDataURL(type) {
          assert.equal(type, 'image/png');
          return 'data:image/png;base64,iVBORw0KGgo=';
        }
      };
      return canvas;
    }
  };
  const renderers = [];
  class Renderer {
    constructor(options) { this.options = options; renderers.push(this); }
    setPixelRatio(value) { this.pixelRatio = value; }
    setSize(width, height) { this.size = [width, height]; }
    setClearColor(color, alpha) { this.clear = [color, alpha]; }
    render(scene, camera) {
      this.camera = camera;
      assert.equal(scene.background, null);
      assert.equal(marker.visible, false);
      assert.equal(visibleHelper.visible, false);
      assert.equal(light.visible, true);
      assert.equal(state.modelGroup.visible, true);
      if (failRender) throw new Error('capture context unavailable');
    }
    dispose() { this.disposed = true; }
    forceContextLoss() { this.lost = true; }
  }
  const context = loadFunctions({ THREE: { ...THREE, WebGLRenderer: Renderer }, stepViewerState: state, document, Math }, [
    'step3DImageAlphaBounds', 'step3DEncodeExcelPng', 'captureStep3DExcelThumbnail'
  ]);
  return { context, state, marker, helper, visibleHelper, renderers, canvasOperations };
}

test('Excel capture is transparent PNG with only the workpiece and preserves the entire live view', () => {
  const { context, state, marker, helper, visibleHelper, renderers } = captureHarness();
  const background = state.scene.background;
  const cameraBefore = state.camera.toJSON();
  const targetBefore = state.target.toArray();
  const homeBefore = state.homeTarget.toArray();
  const result = context.captureStep3DExcelThumbnail();
  assert.match(result.dataUrl, /^data:image\/png;base64,/);
  assert.ok(result.width <= 720 && result.height <= 720);
  assert.equal(state.scene.background, background);
  assert.equal(marker.visible, true);
  assert.equal(helper.visible, false);
  assert.equal(visibleHelper.visible, true);
  assert.deepEqual(state.camera.toJSON(), cameraBefore);
  assert.deepEqual(state.target.toArray(), targetBefore);
  assert.deepEqual(state.homeTarget.toArray(), homeBefore);
  assert.equal(state.cameraRoll, 0.3);
  assert.equal(state.theta, 1.2);
  assert.equal(state.phi, 2.3);
  const renderer = renderers[0];
  assert.deepEqual(renderer.camera.quaternion.toArray(), state.camera.quaternion.toArray(),
    'private export camera retains orientation and roll exactly');
  assert.equal(renderer.options.alpha, true);
  assert.equal(renderer.options.antialias, true);
  assert.deepEqual(renderer.clear, [0, 0]);
  assert.equal(renderer.pixelRatio, 1);
  assert.deepEqual(renderer.size, [1200, 1200]);
  assert.equal(renderer.disposed, true);
  assert.equal(renderer.lost, true);
  assert.ok(renderer.camera.getWorldDirection(new THREE.Vector3()).distanceTo(
    state.camera.getWorldDirection(new THREE.Vector3())
  ) < 1e-10, 'private camera must retain current viewing direction');
});

test('render failures restore background/helper visibility and release the private WebGL context', () => {
  const { context, state, marker, helper, visibleHelper, renderers } = captureHarness({ failRender: true });
  const background = state.scene.background;
  assert.throws(() => context.captureStep3DExcelThumbnail(), /capture context unavailable/);
  assert.equal(state.scene.background, background);
  assert.equal(marker.visible, true);
  assert.equal(helper.visible, false);
  assert.equal(visibleHelper.visible, true);
  assert.equal(renderers[0].disposed, true);
  assert.equal(renderers[0].lost, true);
});

test('blank captures return no image rather than exporting a background-only square', () => {
  const { context, renderers, marker } = captureHarness({ blank: true });
  assert.equal(context.captureStep3DExcelThumbnail(), null);
  assert.equal(marker.visible, true);
  assert.equal(renderers[0].disposed, true);
});

test('large detailed PNGs downsample within the existing byte contract without losing transparency', () => {
  let canvasCount = 0;
  const document = {
    createElement() {
      canvasCount += 1;
      return {
        width: 0, height: 0,
        getContext: () => ({ drawImage() {} }),
        toDataURL: () => 'data:image/png;base64,SMALL'
      };
    }
  };
  const context = loadFunctions({ document, Math }, ['step3DEncodeExcelPng']);
  const result = context.step3DEncodeExcelPng({
    width: 720, height: 360, toDataURL: () => `data:image/png;base64,${'A'.repeat(700000)}`
  });
  assert.equal(canvasCount, 1);
  assert.equal(result.width, 540);
  assert.equal(result.height, 270);
  assert.match(result.dataUrl, /^data:image\/png/);
});

test('a freshly loaded part resets any previous pan/custom pivot to its bounding centre', async () => {
  const geometry = new THREE.BoxGeometry(40, 20, 10);
  geometry.translate(80, -15, 40);
  const state = {
    scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(38, 1, 0.1, 1000),
    target: new THREE.Vector3(500, 200, 100), homeTarget: new THREE.Vector3(-100, 200, -300),
    modelCorners: [], modelGroup: null, pivotMarker: null,
    dragMode: 'pan', modelRadius: 999, radius: 1000,
    phi: 1, theta: 1, cameraRoll: 1, isoViewIndex: 6
  };
  class STLLoader { parse() { return geometry; } }
  const context = loadFunctions({
    THREE: { ...THREE, STLLoader }, stepViewerState: state,
    document: { getElementById: () => null, querySelector: () => null },
    FormData: class { append() {} },
    fetch: async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(0) }),
    getBackendBaseUrl: () => 'http://localhost:5001',
    updateStep3DMetrics() {}, setStep3DOverlay() {},
    initStep3DViewer: () => state, alignStep3DLongestAxisHorizontally() {},
    currentLang: 'en', console, Math, Number
  }, ['applyStep3DCamera', 'setStep3DPivot', 'setStep3DView', 'clearStep3DModel', 'loadStep3DPreview']);
  await context.loadStep3DPreview({}, {});
  assert.deepEqual(state.target.toArray(), [0, 0, 0]);
  assert.deepEqual(state.homeTarget.toArray(), [0, 0, 0]);
  assert.deepEqual(state.modelCenter.toArray(), [0, 0, 0]);
  assert.deepEqual(state.pivotMarker.position.toArray(), [0, 0, 0]);
  assert.equal(state.dragMode, null);
  assert.equal(state.cameraRoll, 0);
  assert.equal(state.isoViewIndex, 0);
  context.setStep3DPivot(state.modelCorners[0]);
  assert.deepEqual(state.target.toArray(), [-20, -10, -5], 'manual corner selection remains available');
  context.setStep3DView('center');
  assert.deepEqual(state.target.toArray(), [0, 0, 0], 'Center returns to the model centre');
});

test('workpiece capture never changes the live camera or uses a gradient/JPEG fill', () => {
  const capture = extractFunction('captureStep3DExcelThumbnail');
  assert.match(capture, /const camera = state\.camera\.clone\(\)/);
  assert.doesNotMatch(capture, /createRadialGradient|fillRect|image\/jpeg|state\.renderer\.setSize/);
  assert.match(capture, /finally[\s\S]*state\.scene\.background = background/);
});
