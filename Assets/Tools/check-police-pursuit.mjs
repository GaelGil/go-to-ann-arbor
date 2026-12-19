// node Assets/Tools/check-police-pursuit.mjs
import assert from 'node:assert/strict';
import './offline-scene.mjs';
import { approachSpeed, pacePursuit, pursuitRoute, steerCruiser } from '../../Web/js/police-driving.js';

const THREE = await import('three/webgpu');
const { TRAILERS } = await import('../../Web/js/trailers.js');
const { createTrafficSystem } = await import('../../Web/js/traffic.js');
const { vehicleContact } = await import('../../Web/js/vehicle-physics.js');
globalThis.__menorahWatch?.unref();

// A small change in measured distance shouldn't swap the lead and backup.
const units = [14, 17, 23, 32].map(x => ({ x: -x, z: 0, tx: 1, tz: 0 }));
const first = units[0], target = { x: 0, z: 0, vx: 11, vz: 0 };
pacePursuit(units, target);
assert.ok(first.pace > 10 && units[1].pace < first.pace);
assert.ok(units.every((u, i) => !i || u.spacing > units[i - 1].spacing + 10));
first.x -= 5;
pacePursuit(units, target);
assert.equal(units[0], first);
assert.equal(approachSpeed(6, 7.5, 0), 0);
const atRest = { speed: 0, yaw: 1, delta: 0, axle: 1.4, driver: { lock: .6, grip: 8 } };
for (let i = 0; i < 120; i++) assert.equal(steerCruiser(atRest, Math.PI, 0, 1 / 60), 1);

let seed = 1234;
Math.random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
const traffic = createTrafficSystem(new THREE.Group(), [], [], [], []);
globalThis.document = undefined;
const { network, cars } = traffic;
const liberty = network.edges.find(e => e.street === 'W Liberty St' && Math.abs(e.sx + 1098) < 1 && e.dx > .94);
const eighth = liberty.moves.find(m => m.to.street === 'Eighth St').to;
const route = pursuitRoute();
route.update(network.edges, { x: -936, z: 187, vx: 0, vz: -9 });
assert.equal(route.distances.get(eighth), 0);
assert.equal(route.distances.get(liberty), liberty.len + 12);

// Isolate a few actual vehicles on the city's streets. Let normal dispatch,
// driving, contacts, citations and rendering run without random respawns.
for (const car of cars) car.held = true;
const patrol = cars.filter(v => v.cruiser && !v.trap);
const sedan = cars.find(v => !v.cruiser && v.bodyType === 'sedan' && !v.tr);
const player = { type: 'car', position: new THREE.Vector3(), boxW: .92, boxL: 2.23, angularVel: 0 };
let clock = 30, citation = 0;
traffic.setNotice((text, time, kind) => { if (kind === 'citation') citation = clock; });
const dt = .04;
function place(v, e, s, speed) {
  const x = e.sx + e.dx * s + e.rx * e.lanes[0], z = e.sz + e.dz * s + e.rz * e.lanes[0];
  Object.assign(v, {
    x, z, prevX: x, prevZ: z, edge: e, s, speed, tx: e.dx, tz: e.dz, yaw: Math.atan2(e.dx, e.dz),
    lane: 0, dl: 0, dlv: 0, delta: 0, nose: 0, wait: 0, vx: 0, vz: 0, yawRate: 0, yawVel: 0,
    conn: null, commit: null, trail: null, move: e.moves.find(m => m.turn === 'S') || e.moves[0],
    nextCall: Infinity, callUntil: Infinity, parked: false, homing: false, holdUntil: 0, clearUntil: 0,
    backUntil: 0, boxed: 0, backs: 0, homeAfter: 0, laneTimer: 0, leftAt: clock, pullUntil: 0, pullOff: 0
  });
}
function step(e, s, speed) {
  player.heading = Math.atan2(e.dx, e.dz);
  player.speed = speed;
  player.position.set(e.sx + e.dx * s + e.rx * e.lanes[0], 0, e.sz + e.dz * s + e.rz * e.lanes[0]);
  // The test driver follows a straight lane, including the first frame
  // of each scenario. Never sweep a car all the way from the last test.
  player.prevX = player.position.x - e.dx * speed * dt;
  player.prevZ = player.position.z - e.dz * speed * dt;
  traffic.update(dt, clock += dt, player.position, player, 'car');
}
function body(v) {
  return { x: v.x, z: v.z, cos: Math.cos(v.yaw), sin: Math.sin(v.yaw), halfW: v.halfWidth, halfL: v.halfL };
}

// Four units approach a moving vehicle, which then pulls over on Eighth.
// Keep watching the original cars after their lights go dark.
let along = 87;
step(eighth, along, 8);
for (let i = 0; i < 4; i++) place(patrol[i], eighth, 65 - 17 * i, 8);
for (let i = 0; i < 6; i++) traffic.wanted.offence('cop', clock, { again: 0 });
const joined = new Set();
let closest = Infinity;
for (let i = 0; i < 800; i++) {
  const speed = Math.min(8, Math.max(0, (450 - i) * .32));
  along += speed * dt;
  step(eighth, along, speed);
  let close = 0;
  for (const v of cars) {
    if (v.chase) joined.add(v);
    if (!joined.has(v)) continue;
    assert.ok(v.edge, 'a nearby cruiser disappeared');
    assert.ok(Math.hypot(v.x - v.prevX, v.z - v.prevZ) < 1, 'a cruiser snapped to another position');
    const d = Math.hypot(player.position.x - v.x, player.position.z - v.z);
    if (v.chase && !speed) closest = Math.min(closest, d);
    if (v.chase && d < 14) close++;
    for (const o of joined) {
      if (o !== v) assert.ok(!vehicleContact(body(v), body(o), {}), 'cruisers drove through one another');
    }
  }
  assert.ok(close <= 1, 'backup crowded the lead car');
}
assert.ok(joined.size >= 4 && closest >= 5 && closest < 13);
assert.ok(citation && clock - citation > 7 && !traffic.wanted.stars);
for (const v of joined) {
  assert.ok(!v.chase && !v.isPolice && v.holdUntil < clock);
  v.edge = null;
}

// The third siren still counts. The first two are already ahead.
for (const [i, s] of [144, 126, 45].entries()) {
  place(patrol[i], liberty, s, 11);
  patrol[i].isPolice = true;
}
place(sedan, liberty, 73, 8);
let offset = 0;
for (let i = 0; i < 120; i++) {
  step(liberty, 195, 0);
  offset = Math.max(offset, sedan.dl);
}
assert.ok(offset > 1.9, 'driver did not make space for the third siren');
for (const v of patrol) { v.isPolice = false; v.edge = null; }

// On Main, parked cars occupy much of the shoulder. The sedan and
// cruiser can share the remaining space without crossing the centre line.
const main = network.edges.find(e => e.street === 'S Main St' && e.dz < -.99 && Math.abs(e.sz - 152) < 1);
const cop = patrol[0];
place(cop, main, 6, 13);
place(sedan, main, 25, 8);
traffic.wanted.offence('pedestrian', clock, { again: 0 });
for (let i = 0; i < 125; i++) {
  step(main, 74 + 11 * dt * i, 11);
  assert.ok(!vehicleContact(body(cop), body(sedan), {}), 'cruiser clipped the yielding car');
  assert.ok(main.lanes[0] + cop.dl > cop.halfWidth);
  assert.ok(sedan.speed > 3, 'sedan stopped in the lane');
}
assert.ok(cop.chase && cop.s > sedan.s + 8 && sedan.dl > 1);
traffic.resetPolice();

// Turning southbound from Eighth onto Liberty, the exit lane is only
// ten metres long. Under full throttle a slow steering return used to
// carry the cruiser across the oncoming lanes and onto the sidewalk.
for (const v of cars) { v.edge = null; v.isPolice = false; }
const south = eighth.reverse;
const east = south.moves.find(m => m.turn === 'L' && m.to.street === 'W Liberty St').to;
step(east, 5, 8);
place(cop, south, south.len - 30, 10);
traffic.wanted.offence('pedestrian', clock, { again: 0 });
for (let i = 0; i < 240; i++) {
  step(east, 5 + 8 * i * dt, 8);
  assert.ok(Math.abs(cop.dl) < 1.2, 'cruiser drifted out of the turn');
}
assert.ok(cop.chase && !cop.homing && cop.edge.street === 'W Liberty St' && cop.x > -920);
traffic.resetPolice();

// A cruiser outside the lane and a civilian car in the same spot. Start
// at rest so the test cannot pass thanks to an unrelated impact flag.
place(cop, liberty, 54, 0);
place(sedan, liberty, 58, 0);
cop.homing = true;
cop.holdUntil = clock + 3;
cop.isPolice = false;
sedan.parked = true;
assert.ok(vehicleContact(body(cop), body(sedan), {}));
step(liberty, 105, 0);
const contact = {};
assert.ok(!vehicleContact(body(cop), body(sedan), contact) || contact.depth < .001);

// The tractor is much farther ahead than the end of the attached trailer.
sedan.edge = null;
const truck = cars.find(v => v.trailer === 'van');
place(truck, liberty, 85, 0);
truck.parked = true;
step(liberty, 125, 0);
const box = TRAILERS[truck.trailer];
const trailer = {
  x: truck.tr.hx + liberty.dx * box.mid, z: truck.tr.hz + liberty.dz * box.mid,
  sin: liberty.dx, cos: liberty.dz, halfL: box.halfL, halfW: box.halfW
};
place(cop, liberty, 85 - truck.half - truck.tail - cop.halfL + .3, 0);
cop.homing = true;
cop.holdUntil = clock + 3;
assert.ok(vehicleContact(body(cop), trailer, {}));
step(liberty, 125, 0);
assert.ok(!vehicleContact(body(cop), trailer, contact) || contact.depth < .001);

// An ordinary patrol doesn't clear the road. With the player's siren on,
// the sedan should wait at the curb, then rejoin once the cruiser passes.
for (const v of cars) { v.edge = null; v.isPolice = false; }
Object.assign(player, { sirenKind: 'police', siren: false });
step(liberty, 10, 10);
place(sedan, liberty, 65, 8);
let waited = false;
for (let i = 0; i < 330; i++) {
  player.siren = i >= 25;
  const s = 10 + i * dt * 10;
  step(liberty, s, 10);
  if (!player.siren) assert.ok(!sedan.pullUntil);
  if (i === 35) assert.equal(sedan.blink, 1, 'signal toward the curb');
  if (sedan.dl > 1.9 && sedan.speed < .5 && sedan.s > s) waited = true;
  if (Math.abs(sedan.s - s) < 4) {
    assert.ok(sedan.dl > sedan.halfWidth + player.boxW);
    assert.ok(!sedan.panic && sedan.speed < .5, 'driver panicked while clear of the cruiser');
  }
}
assert.ok(waited && Math.abs(sedan.dl) < .25 && sedan.speed > 3, 'failed to yield to the player and resume');

// There's no shoulder beside the parking lane here. Don't stop in
// front of the player just because the siren is still on.
step(eighth, 15, 8);
place(sedan, eighth, 49, 8);
for (let i = 0; i < 130; i++) {
  step(eighth, 15 + i * dt * 8, 8);
  assert.ok(sedan.speed > 5 && !sedan.pullUntil, 'stopped without a usable shoulder');
}

// On Third at William, a straight-ahead driver with no shoulder should
// clear the junction. A car coming from William should wait outside it.
const third = network.edges.find(e => e.street === 'Third St' && Math.abs(e.sz - 397) < 2 && e.dz < -.99);
const william = third.to.in.find(e => e.street === 'W William St' && e.dx > .9);
place(sedan, third, third.len - 29, 8);
for (let i = 0; i < 128; i++) step(third, third.len - 64 + dt * 8 * i, 8);
assert.ok(sedan.edge?.street === 'Third St' && sedan.edge !== third, 'driver braked for a siren behind');
place(sedan, william, william.len - 29, 8);
for (let i = 0; i < 128; i++) step(third, third.len - 43 + dt * 8 * i, 8);
assert.ok(!sedan.conn && sedan.edge === william && sedan.speed < 1, 'driver pulled out across the siren');
player.siren = false;
for (let i = 0; i < 170; i++) step(third, third.len - 2 + dt * 8 * i, 8);
assert.ok(sedan.edge?.street === 'W William St' && sedan.edge !== william, 'cross street did not reopen');
player.siren = true;

// The same close pass with the wheel turned into the shoulder is a
// collision course. The siren mustn't prevent an evasive reaction.
place(sedan, liberty, 65, 8);
let dodged = false;
for (let i = 0; i < 158; i++) {
  if (i === 125) {
    assert.ok(!sedan.panic && sedan.dl > 1.9);
    player.angularVel = -.13;
  }
  step(liberty, 10 + i * dt * 10, 10);
  if (i >= 125 && sedan.panic) dodged = true;
}
assert.ok(dodged, 'driver ignored a cruiser turning toward the curb');
console.log('Pursuit OK. Four-car stop, post-ticket continuity, player and AI sirens, safe pass and off-lane contacts.');
