// node Assets/Tools/check-car-snow.mjs [full|light|phone|xbox]
import assert from 'node:assert/strict';
import './offline-scene.mjs';

location.search = '?world=ann-arbor&season=12-16&tier=' + (process.argv[2] || 'full');
const THREE = await import('three/webgpu');
const { TIER } = await import('../../Web/js/device-tier.js');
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
// Cull the draw without unloading the entire neighbourhood on phones.
visit(320 * TIER.farCut + 10);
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

// Use the real parked slots and driver's body. Approach on foot, get in,
// drive a few metres and trade it for another car of the same kind.
const owner = Object.assign(Object.create(ThirdPersonControllerManager.prototype), {
  scene: group, parkedCars: row, entities: {}
});
const look = { kind: 'sedan', hex: 0x447788 };
const car = owner.entities.car = owner.createCarEntity(look);
const mask = () => car.cockpit.panels.shell.material.userData.carSnow.value.toArray().map(x => Math.round(65535 * x));
function take(target, leaveAt = null) {
  const done = row.take(target, leaveAt === null ? null : { ...owner.carLook, x: -22, z: leaveAt, yaw: 0 });
  owner.restyleCar(done.look, target);
  car.position.set(target.x, target.g + target.y, target.z);
  car.mesh.position.copy(car.position);
  visit(-18);
  return done.collider?.parked;
}
function drive(speed, seconds, rate = 60) {
  car.speed = speed;
  for (let i = 0; i < Math.round(rate * seconds); i++) row.step(1 / rate);
}
const full = Array(4).fill(65535), empty = Array(4).fill(0);
const at = z => row.colliders.find(c => c.parked.home[1] === z).parked;
assert.deepEqual(mask(), empty);
row.history.length = 0;
take(at(228));
drive(0, 3, 30);
assert.deepEqual(mask(), full, 'getting in and idling keeps the coat');
assert.equal(mesh.count, 0);
drive(5, .9);
assert.ok(mesh.count > 0 && mesh.count < 12);
assert.ok(mask()[0] < 65535 && mask().slice(1).every(x => x === 65535));
drive(0, 1);
const partial = mask();
assert.deepEqual(partial, [255, 65535, 65535, 65535]);
drive(0, 5);
assert.deepEqual(mask(), partial, 'stopping leaves the other panels covered');
assert.equal(mesh.count, 0);
const left = take(at(234), 221);
assert.deepEqual(bytes(left), partial);
assert.deepEqual(mask(), full);
const history = JSON.parse(JSON.stringify(row.history));
take(left);
assert.deepEqual(mask(), partial);
owner.restyleCar(JSON.parse(JSON.stringify(owner.carLook)));
assert.deepEqual(mask(), partial, 'restore the driven car from a save');
drive(-9, 6, 24);
assert.ok(mesh.count > 0);
assert.deepEqual(mask(), empty);
assert.equal(owner.carLook.snowPatches, undefined);
drive(0, 6, 120);
assert.equal(mesh.count, 0);
assert.deepEqual(bytes(at(240)), full);
row.reset();
row.history.length = 0;
const [replayed] = row.replay(history);
visit(-18);
assert.deepEqual(bytes(replayed.parked), partial, 'restore the left car from a save');
visit(1300);
assert.equal(replayed.parked.slot, null);
visit(-18);
assert.deepEqual(bytes(replayed.parked), partial, 'player parking survives unloading its entire block');

// Swap bodies in the middle of a slide, in both directions. The same
// clumps keep moving and the vacated slot must never dirty another car.
const hitCar = at(240);
row.shake(hitCar, 3.2, hitCar.x + .9, hitCar.z + 1.6);
drive(0, .3);
const hit = bytes(hitCar);
assert.ok(hit.some(x => x < 65535) && mesh.count > 0);
take(hitCar);
assert.deepEqual(mask(), hit);
drive(0, .2);
assert.ok(mask().some((x, i) => x < hit[i]));
const moving = mask();
const swapped = take(replayed.parked, 244);
assert.deepEqual(bytes(swapped), moving);
drive(0, 1);
assert.ok(bytes(swapped).some((x, i) => x < moving[i]));
assert.deepEqual(row.history.at(-1).drop.snowPatches, [...swapped.snowPatches]);
assert.deepEqual(mask(), partial);
row.looseSnow.impact(car, 3.5, car.position.x + .8, car.position.z + 1.5);
drive(0, 1);
assert.ok(mask().some((x, i) => x < partial[i]));
owner.restyleCar(look);
assert.deepEqual(mask(), empty, 'a matching car from moving traffic stays bare');
owner.restyleCar({ ...look, snowPatches: [1, 1, 1, 1, 1, 1, 1, null] });
assert.deepEqual(mask(), empty, 'invalid coverage cannot reach the shader');
row.reset();
visit(-18);
cityUniforms.uSnow.value = 0;
take(at(228));
drive(8, 3);
assert.deepEqual(mask(), empty);
assert.equal(mesh.count, 0);
cityUniforms.uSnow.value = 1;
console.log('Passed pickup, idle, pullaway, stopping, reverse, swapping, saved coats and dry weather');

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
