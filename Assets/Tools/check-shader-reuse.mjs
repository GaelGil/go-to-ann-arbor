// node Assets/Tools/check-shader-reuse.mjs (Node 22.15+). Build the real shader
// sources, without a GPU, Lamp, game assets or network requests.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

const web = new URL('../../Web/', import.meta.url);
const lamp = `export default {};
export const hot = () => ({ keep: (key, make) => make(), dispose() {} });
export function log() {} export function load() {} export function asset() {} export function work() {}`;
registerHooks({
  resolve(name, context, next) {
    if (name.endsWith('/lamp-game.js') || name.endsWith('/lamp-device.js')) {
      return { url: 'data:text/javascript,' + encodeURIComponent(lamp), shortCircuit: true };
    }
    const path = name === 'three' || name === 'three/webgpu' ? 'three-fork/three.webgpu.js'
      : name === 'three/tsl' ? 'three-fork/three.tsl.js' : name.startsWith('three/addons/') ? name : null;
    return path ? { url: new URL(path, web).href, shortCircuit: true } : next(name, context);
  }
});

// Procedural texture painters need a canvas. Only the texture types affect the shader.
const noop = () => {};
const gradient = () => ({ addColorStop: noop });
const context = new Proxy({ createLinearGradient: gradient, createRadialGradient: gradient,
  getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(4 * w * h) }),
  measureText: text => ({ width: 6 * text.length }) }, { get: (o, k) => o[k] ?? noop });
globalThis.window = globalThis;
globalThis.document = { createElement: () => ({ getContext: () => context }) };
globalThis.location = { search: '?season=12-15&tier=full' };

const THREE = await import('three/webgpu');
const { createPreWarBuildingMaterial, createParkLawnMaterial, createPuffMaterial } = await import('../../Web/js/tsl-materials.js');
const { BODY_SPECS, buildCarProxyGeometry, carAttributes, createLoftedCarMaterial } = await import('../../Web/js/cars.js');
const { drawOver } = await import('../../Web/js/terrain.js');
const { dressForSnow } = await import('../../Web/js/snow-cover.js');

const geometry = new THREE.BoxGeometry();
for (const [key, size] of Object.entries({ fade: 1, mow: 1, ground: 1, box: 4, facadeWall: 3, entry: 2 })) {
  geometry.setAttribute(key, new THREE.BufferAttribute(new Float32Array(geometry.attributes.position.count * size), size));
}

const bike = new THREE.BufferGeometry();
carAttributes(bike, 1, null);
assert.equal(bike.hasAttribute('carSnow'), false);

function car(snow) {
  const geo = buildCarProxyGeometry(BODY_SPECS.pickup);
  carAttributes(geo, 3, snow);
  return new THREE.InstancedMesh(geo, createLoftedCarMaterial(BODY_SPECS.pickup), 3);
}
const moving = car(), parked = car(1);
assert.equal(parked.material, moving.material);
assert.equal(dressForSnow(parked), 1);
assert.equal(dressForSnow(moving), 0);
parked.geometry.attributes.carSnow.setX(1, .25);
assert.deepEqual([...parked.geometry.attributes.carSnow.array], [1, .25, 1]);
assert.deepEqual([...moving.geometry.attributes.carSnow.array], [0, 0, 0]);
assert.notEqual(createLoftedCarMaterial(BODY_SPECS.pickup, 0x334455), moving.material);

for (const forceWebGL of [true, false]) {
  const renderer = new THREE.WebGPURenderer({ forceWebGL, canvas: { width: 64, height: 64, style: {} } });
  renderer.hasFeature = () => false;
  renderer._bindings = { getSharedBindGroup: group => group };
  const Builder = forceWebGL ? THREE.GLSLNodeBuilder : THREE.WGSLNodeBuilder;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
  function build(mesh) {
    const builder = new Builder(mesh, renderer);
    builder.scene = scene;
    builder.camera = camera;
    builder.material = builder.context.material = mesh.material;
    builder.build();
    return [builder.vertexShader, builder.fragmentShader];
  }
  const same = (label, a, b) => {
    const first = build(new THREE.Mesh(geometry, a)), second = build(new THREE.Mesh(geometry, b));
    for (let i = 0; i < 2; i++) assert.ok(first[i] === second[i], label + ' changed the ' + (i ? 'fragment' : 'vertex') + ' shader');
  };

  const facade = (x, y) => createPreWarBuildingMaterial({ boxLocal: true, footprintLocal: true, windowRatioX: x, windowRatioY: y });
  const narrow = facade(.42, .56), wide = facade(.67, .61);
  assert.notEqual(narrow, wide);
  assert.deepEqual(narrow.facadeInset.toArray(), [(1 - .42) / 2, (1 - .56) / 2]);
  assert.notDeepEqual(narrow.facadeInset, wide.facadeInset);
  same('Window proportions', narrow, wide);
  same('Mowing', createParkLawnMaterial(false, { width: 3, lift: .08 }), createParkLawnMaterial(false, { width: 6, lift: .02 }));
  same('Spray', createPuffMaterial(0xf0f5f8, 0x181c1f, 2, .3), createPuffMaterial(0xe4e4e2, 0x101010, 1.6, .42));
  const lifted = height => drawOver(new THREE.MeshStandardNodeMaterial(), height);
  same('Paving depth', lifted(.012), lifted(.024));

  const dusted = share => {
    const material = new THREE.MeshStandardNodeMaterial();
    material.userData.snow = share;
    assert.equal(dressForSnow(new THREE.Mesh(geometry, material)), 1);
    return material;
  };
  same('Snow amounts', dusted(.23), dusted(.67));

  const [vertex, fragment] = build(moving);
  assert.ok(vertex.includes('carSnow'));
  const [parkedVertex, parkedFragment] = build(parked);
  assert.ok(parkedVertex === vertex && parkedFragment === fragment, 'Parked and moving car shaders diverged');
  console.log('Passed ' + (forceWebGL ? 'GLSL' : 'WGSL') + ' material sharing and independent car snow');
}
