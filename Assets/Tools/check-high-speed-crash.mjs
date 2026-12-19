// node Assets/Tools/check-high-speed-crash.mjs
// Exercise both live contact paths, including the handoff from traffic to a temporary wreck.
import assert from 'node:assert/strict';
import './offline-scene.mjs';

const motion = { matches: false };
globalThis.matchMedia = () => motion;
const THREE = await import('three/webgpu');
const { ThirdPersonControllerManager } = await import('../../Web/js/controllers.js');
const { CameraSystem } = await import('../../Web/js/cameras.js');
const { buildParkedCars, clearTrafficWrecks } = await import('../../Web/js/parked-cars.js');
const { createTrafficSystem } = await import('../../Web/js/traffic.js');
const { createTumble, kickTumble, stepTumble, tumbleHooks, poseOf } = await import('../../Web/js/car-tumble.js');
const { vehicleContact, sweptVehicleContact, resolveVehicleContact } = await import('../../Web/js/vehicle-physics.js');
const { groundHeight } = await import('../../Web/js/terrain.js');
const { createWallDebris } = await import('../../Web/js/wall-debris.js');
const { createWireSparks } = await import('../../Web/js/wire-sparks.js');
const { createSkidEffects } = await import('../../Web/js/skid-effects.js');
const { CityAudioSystem } = await import('../../Web/js/audio-system.js');
globalThis.__menorahWatch?.unref();

let seed = 1234;
Math.random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
const traffic = createTrafficSystem(new THREE.Group(), [], [], [], []);
const yard = buildParkedCars(new THREE.Group());
const row = [];
yard.near = () => row;
const fx = new THREE.Group(), camera = new THREE.PerspectiveCamera(56, 16 / 9, 0.1, 300);
const wallDebris = createWallDebris(fx), skidEffects = createSkidEffects(fx);
let slams = 0;
const wire = createWireSparks(fx, { cue(kind) { if (kind === 'slam') slams++; } });
tumbleHooks.scrape = wire.scrape;
tumbleHooks.slam = wire.slam;
const debris = fx.getObjectByName('WallDebris'), sparks = fx.getObjectByName('ScrapeSparks');
const smoke = fx.getObjectByName('SkidEffects').children.find(m => m.geometry?.attributes.fade);
const shower = traffic.group.getObjectByName('CollisionSparks');
const x = 885, z = 5904, y = groundHeight(x, z);
const near = (value, expected, tolerance = 1e-6) => assert.ok(Math.abs(value - expected) < tolerance, value + ' vs ' + expected);
const flat = () => y;
function driver(mph) {
  const car = { type: 'car', kind: 'supercar', heading: 0, speed: mph * 0.44704, boxL: 2.2, boxW: 0.96,
    position: new THREE.Vector3(x, y, z), drive: { mass: 1550 }, pitchVel: 0, rollVel: 0, heaveVel: 0 };
  return Object.assign(Object.create(ThirdPersonControllerManager.prototype), {
    activeMode: 'car', entities: { car }, keys: {}, carLook: { kind: car.kind, hex: 0xffce00 },
    parkedCars: yard, wallDebris, skidEffects, getGroundHeight: flat, isPointOnSidewalk: () => false
  });
}
function clearRow() {
  for (const col of row) yard.forget(col.parked);
  row.length = 0;
}
function parked(mph, kind = 'suv', yaw = 0, count = 1, depth = 0.06, offset = 0) {
  clearRow();
  const cm = driver(mph), c = cm.entities.car;
  for (let i = 0; i < count; i++) {
    const col = yard.take(null, { kind, hex: 0xab1631, x, z: z + i * 6.2, yaw, y: 0 }).collider;
    row.push(col);
    yard.unsave(col.parked);
  }
  const o = row[0].obb;
  const touch = o.cz - Math.abs(o.cs) * o.hz - Math.abs(o.sn) * o.hx - c.boxL;
  c.prevZ = touch - 0.2; c.prevX = c.position.x = x + offset;
  c.position.z = touch + depth;
  cm.shoveParked(row[0].parked, c.position, c, c, 0, 1);
  return cm;
}
function stepEffects(dt) {
  wallDebris.update(dt);
  skidEffects.update(dt, null, false, camera);
  wire.update(dt);
}

// Values from the old 25 mph impulse, including its small penetration nudge.
const slow = parked(25), low = slow.entities.car;
near(low.speed, 4.232, 0.001);
near(low.pitchVel, -1.249997326); near(low.heaveVel, 0.694442959); near(slow.jolt, 0.593887741);
near(row[0].parked.vz, 5.635, 0.001);
assert.ok(!low.tumble && !row[0].parked.tumble && !slow.hitStop);
stepEffects(1 / 60);
assert.equal(debris.count + smoke.count + sparks.count, 0);
parked(39);
assert.equal(row[0].parked.tumble.v.y, 0);

// Flat asphalt, different bumper heights, both principal axes and four frame rates.
for (const [mph, kind, yaw, hz] of [[150, 'sedan', 0, 30], [180, 'pickup', 0, 60], [200, 'suv', Math.PI / 2, 60],
  [180, 'suv', 0, 20], [200, 'suv', 0, 120]]) {
  const cm = parked(mph, kind, yaw), c = cm.entities.car, p = row[0].parked, t = p.tumble;
  assert.ok(t.v.y > 7 && t.v.y < 16 && Math.abs(t.w.x) > 2 && Math.abs(t.w.y) > 0.01 && Math.abs(t.w.z) > 0.01);
  assert.ok(c.tumble.v.y > 1 && c.pitchVel < -2.2 && cm.jolt > 1 && cm.jolt <= 4);
  assert.ok(cm.hitStop > 0.025 && cm.hitStop <= 0.05);
  const before = slams, up = new THREE.Vector3();
  let apex = 0, inverted = false;
  for (let i = 0; i < hz * 5; i++) {
    if (c.tumble) cm.tumbleStep(c, 1 / hz);
    yard.step(1 / hz);
    apex = Math.max(apex, t.p.y - t.body.h - y);
    if (up.set(0, 1, 0).applyQuaternion(t.q).y < -0.5) inverted = true;
    assert.ok(t.p.y > y && c.position.y >= y - 0.02);
    if (i < hz * 0.5) assert.ok(p.z - c.position.z >= (yaw ? 3 : 4.3), 'cars separated');
  }
  assert.ok(inverted && slams > before && !c.tumble, 'flip, slam and player recovery');
  assert.ok(apex >= (mph >= 180 ? 4 : 2.5) && apex <= 8, kind + ' apex ' + apex);
}

// A slight angle should still engage the width of the bumper. At first
// contact the geometric overlap alone might be only a few micrometres.
for (const angle of [0.002, Math.PI / 2 - 0.002]) {
  parked(90, 'suv', angle);
  const t = row[0].parked.tumble, up = new THREE.Vector3();
  assert.ok(t.v.y > 5 && Math.abs(t.w.y) < 1, 'broad contact');
  let inverted = false;
  for (let i = 0; i < 120; i++) {
    yard.step(1 / 60);
    if (up.set(0, 1, 0).applyQuaternion(t.q).y < -0.5) inverted = true;
  }
  assert.ok(inverted, 'flip at 90 mph');
}

// At a 90 mph approach on N Main the change of speed measured in the
// SUV at contact was 18.179 m/s. A narrow dead zone used to cancel the roll.
for (const dv of [17.999, 18.179]) {
  const hit = createTumble('suv', { x, y, z, yaw: Math.PI / 2, vz: dv });
  kickTumble(hit, 0, 1, dv, x, z - 0.97, 0.38);
  if (dv < 18) assert.equal(hit.v.y, 0);
  else {
    assert.ok(hit.v.y > 5);
    for (let i = 0; i < 40; i++) stepTumble(hit, 1 / 60, flat, null, false);
    assert.ok(hit.clear > 1 && new THREE.Vector3(0, 1, 0).applyQuaternion(hit.q).y < -0.5);
  }
}

// Off-centre T-bone. With a long bed, roll plus twist used to drive one
// corner into the asphalt on the very first substep at 120 Hz.
for (const hz of [20, 60, 120]) {
  parked(200, 'pickup', Math.PI / 2, 1, 0.035, 0.59);
  const t = row[0].parked.tumble;
  assert.ok(Math.abs(t.w.y) > 1 && Math.abs(t.w.z) > 0.1, 'angled impact retains spin');
  const apex = t.v.y * t.v.y / (2 * 9.8);
  let height = 0;
  for (let i = 0; i < hz * 1.5; i++) {
    yard.step(1 / hz);
    height = Math.max(height, t.p.y - t.body.h - y);
  }
  assert.ok(t.lastSlam < 0 && apex >= 4 && apex <= 8, hz + ' Hz pickup launch');
  near(height, apex, 0.08);
}

// The second axle can strike a few milliseconds after the first. It
// should not launch the wreck again during the landing sound cooldown.
for (const [kind, yaw] of [['evsedan', Math.PI / 20], ['pickup', 0]]) {
  const t = createTumble(kind, { x, y, z, yaw, vz: 46 });
  kickTumble(t, 0, 1, 46, x, z - 2, 0.38);
  const initial = t.v.y;
  let rebound = 0;
  for (let i = 0; i < 480; i++) {
    if (stepTumble(t, 1 / 120, flat, null, false) !== 'moving') break;
    if (t.lastSlam >= 0) rebound = Math.max(rebound, t.v.y);
  }
  assert.ok(rebound > 0 && rebound <= initial * 0.55, kind + ' rebound speed ' + rebound);
}

// Sweep all the way through the target in one step. The fixed overlap
// test alone would miss this. The sweep should give the same impulse.
const through = parked(200, 'suv', 0, 1, 11);
near(row[0].parked.vz, 41.005, 0.001);
assert.ok(row[0].parked.z - through.entities.car.position.z >= 4.5);

// In a parked row, at least one neighbour leaves the ground and more
// than two cars tumble. Cars above the next roof must fly clear of it.
let secondaryHits = 0;
yard.onCrash = (hit, speed, a, b) => {
  assert.ok(speed > 20 && Number.isFinite(hit.vz) && a !== b);
  secondaryHits++;
};
parked(200, 'sedan', 0, 5);
let second = 0, rolling = 0;
for (let i = 0; i < 80; i++) {
  const updates = yard.step(1 / 30);
  assert.equal(new Set(updates).size, updates.length, 'one refresh per moved collider');
  second = Math.max(second, row[1].parked.tumble?.clear || 0);
  rolling = Math.max(rolling, row.filter(c => c.parked.tumble).length);
}
assert.ok(second > 0.35 && rolling >= 3 && secondaryHits > 0, 'domino launch');
yard.onCrash = null;
clearRow();

// The main traffic update sweeps the player's car against a moving car on
// South State, then uses the production listener to turn it into a wreck.
const edge = traffic.network.edges.find(e => e.street === 'S State St' && e.len > 500 && e.dz > 0 && Math.hypot(e.sx - 842, e.sz - 5784) < 12);
assert.ok(edge);
const tx = edge.sx + edge.dx * 132 + edge.rx * edge.lanes[0];
const tz = edge.sz + edge.dz * 132 + edge.rz * edge.lanes[0];
const heading = Math.atan2(edge.dx, edge.dz);
const target = traffic.cars.find(v => !v.cruiser && !v.tr && !v.reserve && v.bodyType === 'sedan');
const wrecks = [];
const trafficHit = (v, player, hit, dv, otherDv, body, speed) => {
  const wreck = driverCM.hitTraffic(traffic, v, player, hit, dv, otherDv, body, speed);
  if (wreck) wrecks.push(wreck);
};
traffic.setHardHitListener(trafficHit);
let driverCM;
globalThis.document = undefined;
for (const mph of [150, 200]) {
  for (let i = 0; i < 800; i++) stepEffects(0.05);
  for (const v of traffic.cars) { v.held = true; v.edge = null; }
  Object.assign(target, { edge, held: false, x: tx, z: tz, prevX: tx, prevZ: tz, yaw: heading, s: 132, lane: 0,
    move: edge.moves.find(m => m.turn === 'S'), speed: 10, v0: 10, tx: edge.dx, tz: edge.dz, dl: 0, dlv: 0, vx: 0,
    vz: 0, yawRate: 0, yawVel: 0, yawOffset: 0, shaken: 0, impactTime: 0, holdUntil: 0, parked: false, conn: null });
  driverCM = driver(mph);
  const c = driverCM.entities.car;
  c.heading = heading; c.prevX = tx - edge.dx * 6; c.prevZ = tz - edge.dz * 6;
  c.position.set(tx - edge.dx * 3, groundHeight(tx, tz), tz - edge.dz * 3);
  traffic.update(1 / 25, mph / 5, c.position, c, 'car');
  assert.equal(wrecks.length, 1);
  const p = wrecks[0], t = p.tumble;
  assert.ok(c.pitchVel < -2 && c.heaveVel > 0.7);
  assert.ok(t.v.y > 6 && Math.hypot(t.w.x, t.w.z) > 2 && Math.abs(t.w.y) > 0.01);
  assert.ok(!target.edge && c.tumble && c.tumble.v.y > 1 && driverCM.hitStop > 0.025);
  stepEffects(0.016);
  assert.ok(debris.count >= 30 && smoke.count > 10);
  assert.ok(shower.count >= 48 && shower.count <= 120);
  assert.ok(Math.hypot(c.position.x - p.x, c.position.z - p.z) >= 4.25);
  clearTrafficWrecks(wrecks, yard, { x: p.x, z: p.z + 250 });
  assert.equal(wrecks.length, 1);
  clearTrafficWrecks(wrecks, yard, { x: p.x, z: p.z + 251 });
  assert.ok(p.gone && !p.tumble && !wrecks.length && !yard.colliders.includes(p.collider));
}

// Age out the previous effects. An impact reuses the exact same buffers and
// materials, even with both a heavy landing and a roof slide.
for (const car of traffic.cars) { car.edge = null; car.held = true; }
for (let i = 0; i < 800; i++) stepEffects(0.05);
for (let i = 0; i < 20; i++) traffic.update(0.05, 41 + i / 20, { x, y, z }, null, 'person');
const meshes = [debris, smoke, sparks, shower];
assert.ok(meshes.every(m => m.count === 0));
const stores = meshes.map(m => [m.instanceMatrix.array, m.material, m.geometry]);
const textureId = new THREE.Texture().id, materialId = new THREE.MeshBasicMaterial().id;
const burst = parked(200), player = burst.entities.car, struck = row[0].parked;
assert.ok(player.lastCollisionSpark.speed > 80 && player.lastCollisionSpark.cars);
traffic.update(0.016, 43, player.position, player, 'car');
stepEffects(0.016);
assert.ok(debris.count >= 55 && debris.count <= 60 && smoke.count >= 15);
assert.ok(shower.count >= 70 && shower.count <= 90);
// Use successive instance positions so the random spawn spread cancels.
// A normal nudge throws sparks back. A very fast hit carries most forwards.
function checkSpray(speed, fast) {
  for (let i = 0; i < 15; i++) traffic.update(0.05, 50 + i / 20, { x, y, z }, null, 'person');
  traffic.spawnCollisionSparks(x, 0.58, z, 0, -1, speed, true);
  traffic.update(0.01, 51, { x, y, z }, null, 'person');
  const at = shower.instanceMatrix.array, first = at.slice(0, shower.count * 16);
  traffic.update(0.02, 51.02, { x, y, z }, null, 'person');
  let forward = 0, fastest = 0;
  for (let i = 12; i < first.length; i += 16) {
    const dx = at[i] - first[i], dz = at[i + 2] - first[i + 2];
    if (dz > 0) forward++;
    fastest = Math.max(fastest, Math.hypot(dx, dz) / 0.02);
  }
  if (fast) {
    assert.ok(forward > shower.count / 2 && fastest > 34 && fastest < 45, 'fast fan ' + fastest);
  } else assert.ok(!forward && fastest < 13 && shower.count <= 24, 'usual spray ' + fastest);
}
checkSpray(11, false);
checkSpray(89, true);
const color = new THREE.Color(), paint = new Set();
for (let i = 0; i < debris.count; i++) { debris.getColorAt(i, color); paint.add(color.getHex()); }
assert.ok(paint.has(burst.carLook.hex) && paint.has(struck.hex));
const slide = createTumble('sedan', { x, y: y + 0.35, z, yaw: 0, roll: Math.PI, vx: 22 });
slide.v.y = -6;
const before = slams;
stepTumble(slide, 0.016, flat, null, false);
wire.update(0.016);
assert.ok(sparks.count >= 8 && slams === before + 1);
for (let i = 0; i < 40; i++) { stepTumble(slide, 0.016, flat, null, false); wire.update(0.016); }
assert.ok(sparks.count > 0, 'roof continues to spark');
for (let i = 0; i < 40; i++) stepEffects(0.05);
assert.equal(smoke.count, 0, 'initial cloud has cleared');
struck.vx = struck.vz = 0; struck.tumble = null;
for (let i = 0; i < 150; i++) stepEffects(0.05);
assert.ok(smoke.count > 0 && smoke.count < 20, 'hood still steaming');
for (let i = 0; i < 200; i++) stepEffects(0.05);
assert.equal(smoke.count, 0);
for (let i = 0; i < 450; i++) stepEffects(0.05);
assert.equal(debris.count + sparks.count, 0);
wallDebris.smashCar(x, y + 0.4, z, 0, 22, 0, 1, 22, 0xcba321, 0x892323);
wallDebris.update(0.016);
assert.ok(debris.count >= 12 && debris.count <= 15);
// Overflow all the particle cursors, including a mix of body panels and
// masonry. A forgotten wreck must stop venting before the normal timeout.
for (let i = 0; i < 16; i++) {
  wallDebris.smashCar(x, y + 0.5, z, 0, 89, 0, 1, 89, 0xffcc00, 0x841712);
  wallDebris.smash(x, y, z, 1, 0, 0.8, { look: 'brick', hex: 0xb78962 });
  skidEffects.crash(x, y + 0.6, z, 0, 89, 89, struck);
  wire.slam(x, y + 0.07, z, 0, 23, 15);
  traffic.spawnCollisionSparks(x, 0.58, z, 0, -1, 89, true);
}
stepEffects(0.016);
traffic.update(0.016, 52, player.position, null, 'person');
for (const mesh of meshes) {
  assert.ok(mesh.count > 0 && mesh.count <= mesh.instanceMatrix.count, mesh.name);
  assert.ok(mesh.instanceMatrix.array.every(Number.isFinite));
}
clearRow();
for (let i = 0; i < 45; i++) {
  stepEffects(0.05);
  traffic.update(0.05, 53 + i / 20, player.position, null, 'person');
}
assert.equal(smoke.count + shower.count + sparks.count, 0, 'no sparks or steam on a removed wreck');
for (let i = 0; i < 680; i++) stepEffects(0.05);
assert.equal(debris.count, 0, 'the saturated pool clears');
assert.equal(new THREE.Texture().id, textureId + 1);
assert.equal(new THREE.MeshBasicMaterial().id, materialId + 1);
meshes.forEach((m, i) => {
  assert.equal(m.instanceMatrix.array, stores[i][0]);
  assert.equal(m.material, stores[i][1]);
  assert.equal(m.geometry, stores[i][2]);
});

// Clearance is measured at the lowest corner. A wreck can clear a post at
// the top of its arc and still take it down on the way back to the street.
const against = parked(200), wreck = row[0].parked;
const pole = { minX: x - 0.1, maxX: x + 0.1, minZ: z + 1.7, maxZ: z + 1.9, minY: y - 1, maxY: y + 6, knock: {} };
let strikes = 0;
against.colliders = [pole];
against.nearColliders = () => against.colliders;
against.knockdowns = { hit(c, closing) { assert.equal(c, pole); assert.ok(closing > 30); strikes++; return { keep: 0.8 }; } };
wreck.tumble.clear = 2.9;
against.settleParked(wreck);
assert.equal(strikes, 0);
wreck.tumble.clear = 2.7;
against.settleParked(wreck);
assert.equal(strikes, 1);

const blocked = parked(200), incoming = blocked.entities.car;
const wall = { minX: x - 25, maxX: x + 25, minZ: z + 6, maxZ: z + 6.15, minY: y - 1, maxY: y + 15 };
blocked.colliders = [wall];
blocked.nearColliders = () => blocked.colliders;
const solid = p => blocked.settleParked(p);
let closest = z - 5, farthest = z;
for (let frame = 0; frame < 30; frame++) {
  yard.step(0.05, solid);
  if (incoming.tumble) blocked.tumbleStep(incoming, 0.05);
  closest = Math.max(closest, incoming.position.z);
  farthest = Math.max(farthest, row[0].parked.z);
}
assert.ok(closest > z && closest < wall.minZ - 1, 'striker reaches the wall and stops');
assert.ok(farthest > z + 2 && farthest < wall.minZ - 1, 'wreck cannot pass a thin wall');
clearRow();

// Time the hold at a high refresh rate, including the fractional release frame.
const driverView = driver(0), car = driverView.entities.car;
const view = Object.assign(Object.create(CameraSystem.prototype), {
  controllerManager: driverView, camera, activePresetId: 'chase', baseFov: 56, smoothedSpeed: 0
});
driverView.stopOnImpact(42);
assert.ok(!driverView.hitStop);
driverView.stopOnImpact(42.5);
const hold = driverView.hitStop;
assert.ok(hold >= 0.025 && hold < 0.026);
let stopped = 0;
for (let i = 0; i < 8; i++) stopped += 1 / 120 - driverView.crashStep(1 / 120, 1 / 120);
near(stopped, hold);
driverView.stopOnImpact(90);
assert.equal(driverView.hitStop, 0, 'pileup cannot restart the pause');
driverView.crashStep(0.05, 0.8);
driverView.stopOnImpact(90);
near(driverView.hitStop, 0.05);
driverView.feelHit(65);
near(driverView._impactUntil - driverView._hitAt, 750);
function feel(dt, t) {
  camera.position.set(0, 0, 0); camera.rotation.set(0, 0, 0);
  view.feel(car, dt, t);
}
feel(0.01, 0);
near(camera.fov, 54.2);
assert.ok(camera.position.length() > 0.12 && camera.position.length() < 0.22);
assert.ok(camera.rotation.z > 0.026 && camera.rotation.z <= 0.044);
let wide = 0;
for (let i = 1; i <= 60; i++) {
  driverView.crashStep(0.01, 0.01);
  feel(0.01, i / 100);
  wide = Math.max(wide, camera.fov);
}
assert.ok(wide >= 60 && wide <= 62);
near(camera.fov, 56);
driverView.crashStep(0.05, 0.4);
driverView.stopOnImpact(90);
motion.matches = true;
near(driverView.crashStep(0.016, 0.016), 0.016);
driverView.crashStep(0.05, 1);
driverView.stopOnImpact(90);
driverView.jolt = 4;
feel(0.016, 1);
assert.ok(!driverView.hitStop && !camera.rotation.z && !camera.position.length());
near(camera.fov, 56);
motion.matches = false;

// A normal bump can still get a horn. A violent collision gets the heavier
// sound instead, with a lazily generated pressure wave at the phone rate.
globalThis.document = { hidden: false };
const sounds = [];
const audio = Object.assign(Object.create(CityAudioSystem.prototype), {
  ready: true, enabled: true, haveListener: true, context: { state: 'running', currentTime: 0 },
  listener: { x, y, z }, sources: { controllers: { getActiveEntity: () => car } },
  collisionPairs: new WeakMap(), collisionSequence: 0,
  emit(kind, source, options) { sounds.push([kind, options.heavy]); return true; }
});
for (const mph of [25, 50, 115, 200]) {
  audio.context.currentTime += 2;
  audio.crash({ a: car, b: { x, z, yaw: 0, yawOffset: 0 }, kind: 'vehicle', x, y, z, speed: mph * 0.44704 });
}
assert.deepEqual(sounds.map(s => s[0]), ['horn', 'crash', 'horn', 'crash', 'crash', 'crash']);
assert.ok(!sounds[1][1] && !sounds[3][1] && sounds[4][1] > 0 && sounds[4][1] < sounds[5][1] && sounds[5][1] === 1);
const { createEventResources } = await import('../../Web/js/audio-events.js');
const { crashes } = createEventResources({
  sampleRate: 24000, createBuffer(channels, n, sampleRate) {
    const samples = new Float32Array(n);
    return { length: n, sampleRate, duration: n / sampleRate, getChannelData: () => samples };
  }
}, {});
assert.ok(Object.getOwnPropertyDescriptor(crashes, 'pressure').get);
assert.equal(crashes.pressure.sampleRate, 24000);
assert.ok(crashes.pressure.getChannelData(0).some(v => Math.abs(v) > 0.1));

// Guard the per-corner work. Entering a crash and the one-time righting
// transition may create state. The solve, sweep and repeated draws reuse it.
const hot = stepTumble.toString().match(/for \(let k = 0;[\s\S]*?if \(slam > 4/);
assert.ok(hot);
for (const fn of [vehicleContact, sweptVehicleContact, resolveVehicleContact, kickTumble, hot[0]]) {
  assert.doesNotMatch(fn.toString(), /\bnew\b|=>|\.clone\(|\bof\s*\[|=\s*[\[{]\s*[\]}]/);
}
const pos = {}, body = createTumble('suv', { x, y, z, yaw: 0, vz: 42 });
const { p, v, q, w } = body;
kickTumble(body, 0, 1, 42, x, z - 2, 0.38);
for (let i = 0; i < 320; i++) {
  stepTumble(body, 1 / 120, flat, null, false);
  assert.equal(poseOf(body, pos), pos);
  assert.ok(body.p === p && body.v === v && body.q === q && body.w === w);
}
console.log('High-speed crashes passed. Checked low-speed feel, launches, pileups, walls, effects, timing, audio and cleanup.');
