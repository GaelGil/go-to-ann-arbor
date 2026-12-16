// node Assets/Tools/check-car-snow.mjs [full|light|phone|xbox]
import assert from 'node:assert/strict';
import './offline-scene.mjs';

location.search = '?season=12-16&tier=' + (process.argv[2] || 'full');
const THREE = await import('three/webgpu');
const { cityUniforms } = await import('../../Web/js/tsl-materials.js');
const { BODY_SPECS, carAttributes } = await import('../../Web/js/cars.js');
const { buildParkedCars } = await import('../../Web/js/parked-cars.js');
const { createCarSnow } = await import('../../Web/js/car-snow.js');
const { ThirdPersonControllerManager } = await import('../../Web/js/controllers.js');
globalThis.__menorahWatch?.unref();
cityUniforms.uSnow.value = 1;

function run(kind, rate = 60, yaw = 0, deck = 0, other = null) {
  const group = new THREE.Group(), fx = createCarSnow(group);
  const mesh = group.getObjectByName('LooseCarSnow');
  const geometry = new THREE.BufferGeometry();
  carAttributes(geometry, 2, 1);
  const c = { kind, x: -22, z: 228, yaw, vx: 0, vz: 0, n: 0, slot: { geometry },
    mat: new THREE.Matrix4().makeRotationY(yaw).setPosition(-22, deck, 228), g: 0, y: deck, deck: !!deck };
  const sn = geometry.attributes.carSnow;
  const pos = new THREE.Vector3(), mat = new THREE.Matrix4(), dt = 1 / rate;
  function strike(force, u = .9, v = 1.55) {
    pos.set(u, 0, v).applyMatrix4(c.mat);
    fx.shake(c, force, pos.x, pos.z, 'sports', other);
  }
  function tick(n = 1) {
    for (let i = 0; i < n; i++) fx.update(dt);
    const chips = [];
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, mat);
      assert.ok(mat.elements.every(Number.isFinite));
      chips.push(pos.setFromMatrixPosition(mat).clone());
    }
    return chips;
  }
  strike(.25);
  cityUniforms.uSnow.value = 0;
  strike(8);
  assert.ok(!c.snowPatches && !tick(rate).length);
  cityUniforms.uSnow.value = 1;
  strike(3.4);
  assert.ok(c.snowPatches.every(v => v === 1));
  assert.equal(tick().length, 0);
  assert.ok(c.snowPatches.every(v => v === 1));
  assert.ok(tick(Math.round(rate * .4)).length > 0);
  assert.ok(c.snow > .6 && c.snow < 1);
  tick(rate);
  const after = Array.from(c.snowPatches);
  assert.ok(after[7] < .2 && after[6] > .28 && after[0] > .7 && after[1] > .7);
  assert.ok(sn.array.slice(4).every(x => x === 65535));
  for (let i = 0; i < 4; i++) {
    assert.equal(sn.array[i] >>> 8, Math.round(after[i * 2] * 255));
    assert.equal(sn.array[i] & 255, Math.round(after[i * 2 + 1] * 255));
  }
  const landed = tick(rate);
  if (!other) assert.ok(landed.every(p => p.y >= deck && p.y < deck + .24), 'clumps reach the surface');
  if (other) {
    const caught = landed.filter(p => p.y > .5);
    assert.ok(caught.length);
    other.elements[12] += 1.1;
    const moved = tick().filter(p => p.y > .5);
    for (let i = 0; i < caught.length; i++) assert.ok(Math.abs(moved[i].x - caught[i].x - 1.1) < .001);
  }
  assert.equal(tick(rate * 4).length, 0);
  strike(2.6, -.8, -1.7);
  tick(Math.round(rate * .17));
  strike(3, -.8, -1.7);
  tick(rate);
  assert.ok(c.snowPatches[0] < .05);
  assert.ok(c.snowPatches.every((v, i) => v <= after[i]));
  fx.reset();
  assert.ok(!mesh.visible && !tick().length);
  return after;
}

for (const kind of Object.keys(BODY_SPECS)) run(kind);
const baseline = run('sedan');
for (const rate of [24, 30, 60, 120]) assert.deepEqual(run('sedan', rate, 1.74, 13), baseline);
run('sedan', 60, 0, 0, new THREE.Matrix4().makeRotationY(-Math.PI / 2).setPosition(-18.75, 0, 229.45));
console.log(Object.keys(BODY_SPECS).length, 'bodies, dry days, multiple impacts, catching, roof decks and replays');

// Drive the real parking system with an otherwise empty street. A car's
// coverage must follow it through reordering, distance changes and reset.
const group = new THREE.Group();
const spot = (z, kind = 'sedan') => ({ kind, x: -22, z, yaw: 0 });
const row = buildParkedCars(group, null, [], () => true, [spot(228), spot(234), spot(240)]);
const visit = (x) => row.update({ position: { x, z: 226 } });
visit(-18);
const [first, second, third] = row.colliders.map(c => c.parked);
const mesh = group.getObjectByName('LooseCarSnow');
const bytes = c => Array.from(c.slot.geometry.attributes.carSnow.array.slice(4 * c.n, 4 * c.n + 4));
const cm = Object.assign(Object.create(ThirdPersonControllerManager.prototype), {
  parkedCars: row, carLook: { kind: 'sedan' }, carImpactKick() {}, reportCollision() {}
});
const player = { kind: 'sedan', speed: 8, boxW: .9, boxL: 2.2, drive: { mass: 1500 } };
cm.shoveParked(second, new THREE.Vector3(-21.7, 0, 229.65), player, player, 0, 1);
assert.equal(mesh.count, 0);
assert.ok(second.snowPatches.every(v => v === 1));
for (let i = 0; i < 22; i++) row.step(.025);
assert.ok(mesh.count && second.snow < 1 && second.snow > 0);
assert.ok(bytes(first).every(v => v === 65535));
row.take(first, null);
visit(-18);
assert.equal(second.n, 0);
const near = bytes(second), nearSlot = second.slot;
assert.ok(near.some(v => v !== 65535));
visit(36); // about 59 m, between the 55 m swap and the phone's 64 m cutoff
assert.ok(second.slot && second.slot !== nearSlot);
assert.deepEqual(bytes(second), near);
visit(330);
assert.equal(second.slot, null);
visit(-18);
assert.deepEqual(bytes(second), near);
for (let i = 0; i < 80; i++) row.step(.025);
assert.ok(third.snow < 1, 'snow lost in the follow-on collision');
const bare = row.take(null, { ...spot(221), hex: 0x88ccaa }).collider.parked;
visit(-18);
row.shake(bare, 9, -22, 222);
assert.ok(!bare.snowPatches && bytes(bare).every(x => x === 0));
row.reset();
visit(-18);
assert.ok(!mesh.visible && row.colliders.every(({ parked }) => bytes(parked).every(x => x === 65535)));
console.log('Passed parked-car impacts, slot changes, distance, dry paint and reset');
assert.equal(mesh.count, 0);

// A pile-up stays within one fixed-size batch. Taking the cars while
// snow is sliding cannot change the vehicles that replace them.
const pile = new THREE.Group(), fx = createCarSnow(pile);
const loose = pile.getObjectByName('LooseCarSnow');
const geom = new THREE.BufferGeometry();
carAttributes(geom, 1, 1);
const cars = Array.from({ length: 6 }, () => ({ x: 0, z: 0, yaw: 0, kind: 'van',
  vx: 0, vz: 0, mat: new THREE.Matrix4(), slot: { geometry: geom }, n: 0 }));
for (const c of cars) fx.shake(c, 18, 0, 0);
for (let i = 0; i < 24; i++) fx.update(.025);
assert.ok(loose.count > 0 && loose.count <= loose.instanceMatrix.count);
for (const c of cars) c.gone = true;
geom.attributes.carSnow.array.fill(0);
for (let i = 0; i < 120; i++) fx.update(.05);
assert.equal(loose.count, 0);
assert.ok(geom.attributes.carSnow.array.every(x => x === 0));
