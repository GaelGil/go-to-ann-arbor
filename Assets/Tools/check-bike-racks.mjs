// node Assets/Tools/check-bike-racks.mjs. Real city rows, control
// footprints, collisions and rendered contact without starting Lamp.
import assert from 'node:assert/strict';
import './offline-scene.mjs';
const THREE = await import('three/webgpu');
const { buildBikeRacks, loadBikeRacks } = await import('../../Web/js/bike-racks.js');
const { ThirdPersonControllerManager } = await import('../../Web/js/controllers.js');
const { createKnockdowns } = await import('../../Web/js/knockdowns.js');
const { buildMotoGeometry, MOTO_SPECS } = await import('../../Web/js/motorcycles.js');
const { loosePose, launch, tumble } = await import('../../Web/js/bike-motion.js');
const { groundHeight } = await import('../../Web/js/terrain.js');
const { crankSet } = await import('../../Web/js/player-bicycle.js');
const { fitBicycle, blockLift } = await import('../../Web/js/wheel-support.js');
const { setupSceneCulling } = await import('../../Web/js/scene-culling.js');
const { gpuOnly, releaseUploaded } = await import('../../Web/js/gpu-only.js');
globalThis.__menorahWatch?.unref();

const data = await loadBikeRacks();
const group = new THREE.Group();
const api = buildBikeRacks(group, { data });
const count = api.spots.reduce((sum, r) => sum + r.n, 0);
assert.equal(api.obstacles.length, count + 3);
assert.equal(api.spots.filter(r => r.dock).length, 3);

function manager(colliders) {
  const car = { type: 'car', position: new THREE.Vector3(), heading: 0, speed: 0, boxW: .94, boxL: 2.22,
    vx: 0, vz: 0, angularVel: 0, drive: { mass: 1500 }, mesh: new THREE.Group(), chassisPivot: new THREE.Group() };
  const cm = Object.create(ThirdPersonControllerManager.prototype);
  return Object.assign(cm, { activeMode: 'car', colliders, entities: { car }, getGroundHeight: groundHeight, feelHit() {} });
}

const cm = manager(api.obstacles);
let bikes = 0;
for (const r of api.spots) {
  api.update(.6, r);
  for (const s of r.slots) {
    const target = api.nearest(s.x, s.z, .07, undefined, cm.bikeClear.bind(cm));
    assert.equal(target?.slot, s, `Cannot reach bike at ${s.x},${s.z}`);
    const { x, z, yaw } = target;
    assert.ok(cm.bikeClear(x, z, yaw, s.kind), 'No room for handlebars');
    assert.ok(cm.bikeClear(x, z, yaw, s.kind, .4), 'Stand in front of rider');
    if (r.dock) assert.ok(Math.cos(s.yaw - yaw) < -.99, 'Facing the lock');
    bikes++;
  }
}
assert.ok(bikes > 1700);
const east = api.spots[0], sample = east.slots[0], second = east.slots[1];
api.update(.6, east);
const a = api.nearest(sample.x, sample.z, .08);
api.reserve(sample.kind, a.x, a.z);
api.update(.03, east);
assert.equal(api.nearest(sample.x, sample.z, .08), null, 'Second copy on top of a saved bike');
assert.equal(api.take(second).kind, 'ebike');
assert.equal(api.nearest(second.x, second.z, .08), null);

// The player uses car mode on a borrowed bike. Sample the very
// same centres the stationary tyres rest on, including the dock pad.
for (const s of [east.slots[3], api.spots.find(r => !r.dock && r.slots.length).slots[0]]) {
  const pos = { x: s.x, z: s.z, y: groundHeight(s.x, s.z) };
  const spec = MOTO_SPECS[s.kind], t = {};
  fitBicycle(t, pos, s.yaw, spec.axle, spec.rr, groundHeight, null, api.dockLift);
  assert.ok(Math.abs(pos.y + t.rise - s.y) < .012);
  assert.ok(Math.abs(t.pitch + s.pitch) < .014);
  if (s.dock != null) assert.ok(t.rise > blockLift(s.x, s.z));
}
const bb = new THREE.Vector3(0, .3, .02);
const { crankPivot, pedals } = crankSet(new THREE.MeshBasicMaterial(), bb, .16);
for (let k = 0; k < 32; ++k) {
  const phase = k * Math.PI / 16;
  crankPivot.rotation.x = phase;
  for (let i = 0; i < 2; ++i) {
    const p = pedals[i], side = i ? -1 : 1;
    p.rotation.x = -phase;
    const v = p.getWorldPosition(new THREE.Vector3()).sub(bb);
    assert(Math.abs(v.y + side * .16 * Math.cos(phase)) < 1e-6);
    assert(Math.abs(v.z + side * .16 * Math.sin(phase)) < 1e-6);
    assert(Math.abs(p.matrixWorld.elements[5] - 1) < 1e-6);
  }
}

setupSceneCulling(group, [group], true);
gpuOnly(group);
releaseUploaded({ backend: { data: { get: () => ({ buffer: {} }) } } });
const m = new THREE.Matrix4();
function bottom(p, matrix, slope = 0) {
  let lowest = Infinity;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).applyMatrix4(matrix);
    lowest = Math.min(lowest, v.y - v.x * slope);
  }
  return lowest;
}

// A near miss doesn't take the row with it. Drop one loaded post,
// then verify the same instance moved after culling and buffer release.
const loaded = east.slots[2];
const at = api.obstacles.find(b => b.knock.kind === 'cycleDock' && Math.abs(b.knock.z - loaded.z) < .03);
const sim = createKnockdowns();
assert.equal(sim.hit(at, 1, 1500, 1, 0), null);
assert(!loaded.fly);
assert(sim.hit(at, 12, 1500, 1, 0)?.keep < 1);
assert(loaded.fly && !second.fly);
assert.equal(api.nearest(loaded.x, loaded.z, .12), null, 'Caught a moving bike');
assert.equal(sim.hit(at, 15, 1500, 1, 0), null, 'Same lock struck twice');
for (let i = 0; i < 300; i++) {
  sim.update(1 / 60);
  api.update(1 / 60, east);
}
assert.ok(at.knock.landed && loaded.rest && !loaded.fly);
assert.equal(api.nearest(loaded.x, loaded.z, .12)?.slot, loaded, 'Fallen bike cannot be picked up');
const [mesh, id] = at.knock.parts;
const [visible, index] = mesh.userData.movedTo?.[id] ?? [mesh, id];
visible.getMatrixAt(index, m);
const p = visible.geometry.attributes.position;
assert(Math.abs(bottom(p, m) - at.knock.g) < .005, 'Lock landed through the floor');
assert(Math.abs(m.elements[5]) < .01);

// Both crank positions, slopes, frame rates and original bike types.
// Check the actual rubber, metal and saddle throughout the tumble.
let poses = 0;
for (const kind of ['bicycle', 'ebike']) {
  const p = buildMotoGeometry(MOTO_SPECS[kind]).attributes.position;
  for (const fps of [24, 60, 120]) for (const side of [-1, 1]) {
    const s = { kind, x: 0, y: .12, z: 0, pitch: 0, yaw: .47, lean: 0 };
    const slope = .064 * side;
    launch(s, side * 7.5, 3.4, 4);
    for (let frame = 0; frame < fps * 6 && s.fly; ++frame) {
      tumble(s, 1 / fps, p.array, x => slope * x);
      assert.ok(bottom(p, loosePose(m, s), slope) >= -.003, 'Bike clipped through the ground');
      poses++;
    }
    assert(s.rest && !s.fly, 'Bike never settles');
    assert.ok(Math.abs(bottom(p, m, slope)) < .004, 'Floating on one side');
    const pos = m.clone();
    launch(s, -side * 5, 1.3, -1);
    loosePose(m, s);
    assert(m.elements.every((a, i) => Math.abs(a - pos.elements[i]) < 1e-6), 'Repeated hit teleported bike');
  }
}

// A car driven through the solar terminal has to wait for it to tip.
// High enough to reach the roof, the case cannot vanish on contact.
for (const fps of [24, 60, 120]) {
  const g = new THREE.Group(), test = buildBikeRacks(g, { data: { racks: data.racks.slice(0, 5) } });
  const c = test.obstacles.find(b => b.knock.kind === 'cycleKiosk'), t = c.knock;
  const cm = manager(test.obstacles), car = cm.entities.car;
  cm.knockdowns = createKnockdowns();
  car.position.set(t.x + 5.8, t.g - .17, t.z);
  car.speed = 13;
  car.heading = -Math.PI / 2;
  let contact = false;
  for (let i = 0; i < fps * 2; i++) {
    cm.knockdowns.update(1 / fps);
    for (let step = 0; step < 120 / fps; ++step) {
      car.position.x += (car.vx - car.speed) / 120;
      cm.resolveHorizontalCollision(car.position, 1.35, car);
      if (!t.down || t.log?.clear) continue;
      contact = true;
      assert(car.position.x - car.boxL > t.x - t.log.slide - .015, 'Overran the terminal');
    }
  }
  assert(contact && t.landed && t.log?.clear);
  assert(car.speed > 0 && car.speed < 13);
}

console.log(`${api.count} rows, ${bikes} bikes, ${api.obstacles.length} fixtures, ${poses} landing poses, 24/60/120 Hz kiosk impacts passed`);
