// node Assets/Tools/check-first-draws.mjs
import assert from 'node:assert/strict';
import './offline-scene.mjs';
const THREE = await import('three/webgpu');
const { firstDraws } = await import('../../Web/js/first-draws.js');

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(56, 16 / 9, .1, 100);
const light = new THREE.DirectionalLight();
scene.add(light);
const geo = new THREE.BoxGeometry();
const add = (x, material = new THREE.MeshBasicMaterial()) => {
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.set(x, 0, -4);
  scene.add(mesh);
  return mesh;
};
const behind = add(500);
const parent = add(0);
const child = add(0);
parent.add(child);
parent.layers.enable(2);
child.frustumCulled = false;
const repeated = add(0, parent.material);
const hidden = add(0);
hidden.visible = false;
for (let i = 0; i < 27; i++) add(0);
scene.updateMatrixWorld();

let target = 'old', mrt = 'oldMRT', pending = false, fences = 0, count = 0, fail = false;
const gl = {
  TIMEOUT_EXPIRED: 1, fenceSync() { fences++; return {}; }, flush() {},
  clientWaitSync(sync, flags, timeout) { assert.equal(timeout, 0); return pending ? 1 : 2; },
  deleteSync() { fences--; }, isContextLost() { return false; }
};
const drawn = [];
const renderer = {
  backend: { gl }, getMRT: () => mrt, getRenderTarget: () => target,
  setMRT: v => { mrt = v; }, setRenderTarget: v => { target = v; },
  render(world, view) {
    count++;
    assert.equal(world, scene);
    assert.equal(view, camera);
    assert.equal(mrt, 'sceneMRT');
    assert.equal(target, 'scene');
    assert.equal(light.layers.mask, 1);
    if (fail) throw new Error('draw failed');
    scene.traverseVisible(o => {
      if (o.isMesh && o.layers.test(camera.layers)) {
        assert.equal(o.frustumCulled, false);
        drawn.push(o);
      }
    });
  }
};
const progress = [];
const begin = shadows => firstDraws({
  renderer, scene, camera, target: 'scene', mrt: 'sceneMRT',
  keyOf: o => o.material.id, shadows, progress: p => progress.push(p)
});
function restored() {
  assert.equal(mrt, 'oldMRT');
  assert.equal(target, 'old');
  assert.equal(parent.layers.mask, 5);
  assert.equal(parent.frustumCulled, true);
  assert.equal(child.frustumCulled, false);
  assert.equal(repeated.layers.mask, 1);
  assert.equal(hidden.visible, false);
}
const boot = begin(true);
assert.equal(boot.ready(), false);
pending = true;
assert.equal(boot.ready(), false);
assert.equal(count, 1);
restored();
pending = false;
while (!boot.ready()) { restored(); assert(count < 40); }
assert.equal(progress.at(-1), 1);
assert.equal(fences, 0);
assert(drawn.includes(behind));
assert(drawn.includes(parent) && drawn.includes(child));
assert(!drawn.includes(repeated) && !drawn.includes(hidden));
assert.equal(new Set(drawn).size, drawn.length);

drawn.length = 0;
const lightBoot = begin(false);
assert.equal(lightBoot.ready(), false);
assert(!drawn.includes(behind));
assert(drawn.includes(parent));
lightBoot.dispose();
assert.equal(fences, 0);
restored();
fail = true;
assert.throws(() => begin(true).ready(), /draw failed/);
restored();
console.log('Passed first-draw pacing, visibility, deduplication, cancellation and error recovery');
