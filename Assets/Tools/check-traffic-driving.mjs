// node Assets/Tools/check-traffic-driving.mjs
import assert from 'node:assert/strict';
import './offline-scene.mjs';

const THREE = await import('three/webgpu');
const { createTrafficSystem } = await import('../../Web/js/traffic.js');
const { groundHeight } = await import('../../Web/js/terrain.js');
const { vehicleContact } = await import('../../Web/js/vehicle-physics.js');
const { signalPhase } = await import('../../Web/js/city-config.js');
globalThis.__menorahWatch?.unref();

let seed = 1234;
Math.random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
const traffic = createTrafficSystem(new THREE.Group(), [], [], [], []);
globalThis.document = undefined;
const { network, cars } = traffic;
const fleet = cars.filter(v => v.bodyType === 'sedan' && !v.cruiser && !v.tr && !v.reserve);
const [car, following, opposing] = fleet;
const dt = 1 / 25;
let clock = 30;
function street(name, x, z) {
  const e = network.edges.find(e => e.street === name && Math.hypot(e.sx - x, e.sz - z) < .6);
  assert.ok(e, name);
  return e;
}
function point(e, s, i = 0) {
  const x = e.sx + e.dx * s + e.rx * e.lanes[i], z = e.sz + e.dz * s + e.rz * e.lanes[i];
  return { x, y: groundHeight(x, z), z };
}
function begin() {
  traffic.setStillBodies([]);
  for (const v of cars) { v.held = true; v.edge = null; }
}
function put(v, edge, s, speed, turn = 'S', lane = 0) {
  const { x, z } = point(edge, s, lane);
  const move = edge.moves.find(m => m.turn === turn && m.out[lane] >= 0);
  assert.ok(move, edge.street + ' ' + turn);
  Object.assign(v, {
    edge, move, lane, s, speed, x, z, prevX: x, prevZ: z, tx: edge.dx, tz: edge.dz, yaw: Math.atan2(edge.dx, edge.dz),
    v0: 11.8, laneTimer: 0, laneSignal: 0, nextOvertake: 0, dl: 0, dlv: 0, delta: 0, nose: 0, acc: 0, wait: 0,
    vx: 0, vz: 0, yawRate: 0, yawVel: 0, yawOffset: 0, pullUntil: 0, shaken: 0, impactTime: 0, holdUntil: 0,
    conn: null, commit: null, trail: null, parked: false, passing: null, stoppedAt: null, rtorAt: null, readyNode: null
  });
}
function step(focus) { traffic.update(dt, clock += dt, focus, null, 'person'); }
function body(v) {
  return { x: v.x, z: v.z, sin: Math.sin(v.yaw), cos: Math.cos(v.yaw), halfW: v.halfWidth, halfL: v.half };
}

// A short connector where W Liberty gains a turn lane just before Seventh.
// A straight driver should neither brake for a hairpin nor move backwards.
begin();
const split = street('W Liberty St', -904, 205.7);
put(car, split, 2, 9);
const through = car.move.to;
for (let i = 0; i < 90; i++) {
  const x = car.x, z = car.z;
  step(split.to);
  assert.ok((car.x - x) * split.dx + (car.z - z) * split.dz > 0, 'forward motion at lane split');
  assert.ok(car.speed > 7 && Math.abs(car.nose) < .25, 'stay aligned through the split');
  if (car.edge === through) car.move = through.moves.find(m => m.turn === 'S');
}
assert.ok(car.edge === through);
assert.ok(car.s > 13 && Math.abs(car.dl) < .8);

// Stop and turn on a tight residential corner. Countersteering on the way
// out must not light the opposite indicator.
begin();
const corner = street('Eberwhite Blvd', -1078.5, 659.6);
put(car, corner, corner.len - 30, 10, 'R');
const exit = car.move.to;
let stop = 0, curve = 0;
for (let i = 0; i < 500 && (car.edge === corner || car.s < 19); i++) {
  step(corner.to);
  if (!car.conn && car.edge === corner && car.speed < .15) stop += dt;
  if (car.conn) { curve++; assert.equal(car.blink, 1); }
  assert.notEqual(car.blink, -1);
  assert.ok(Math.abs(car.dl) < 1.35, 'avoid swerving into the next lane');
}
assert.ok(stop > .4 && curve > 10 && car.edge === exit && car.s >= 19, 'stop, turn, clear the corner');

// Freeze out incidental pedestrian arrivals at this one junction. A person
// across the entry must keep priority even after the full stop on red.
begin();
const william = street('W William St', -121, 186);
put(car, william, william.len - car.half - 1, 0, 'R');
const n = william.to, oldOffset = n.offset;
assert.ok(n.signal);
n.offset = (william.axisIndex ? 12 : 44) - clock;
const walker = { side: william.inSide, waiting: true };
for (let i = 0; i < 200 && !car.conn; i++) {
  n.walkers.length = 0;
  if (i < 70) n.walkers.push(walker);
  step(n);
  assert.equal(signalPhase(clock + n.offset, william.axisIndex === 0, n.leftPhase), 'red');
  if (i < 70) assert.equal(car.speed, 0);
  assert.ok(car.acc > -1, 'finish pulling away without restarting the red-light wait');
}
n.offset = oldOffset;
assert.ok(car.conn, 'cleared the line on red once the crosswalk was free');

// A slower car in the left lane on Plymouth. When the gap is clear the
// follower signals once, crosses the stripe smoothly and stays in its lane.
begin();
const plymouth = street('Plymouth Rd', 1516.9, -1887.6);
put(car, plymouth, 12, 10);
put(following, plymouth, 39, 0);
following.parked = true;
const mid = point(plymouth, 50);
let signalled = false;
for (let i = 0; i < 160; i++) {
  step(mid);
  if (car.blink === 1) signalled = true;
  assert.notEqual(car.blink, -1);
  assert.ok(Math.abs(car.dlv) < 3 && !vehicleContact(body(car), body(following), {}));
}
assert.ok(signalled && car.lane === 1 && Math.abs(car.dl) < .3 && car.s > following.s + 4);

// The real stationary-body path for an abandoned vehicle. Repeat with
// an angled obstruction and with a sedan approaching in the passing lane.
const liberty = street('W Liberty St', -1098, 260);
for (const [angle, oncoming, second] of [[0, false], [Math.PI / 2, false], [0, true], [0, false, 16]]) {
  begin();
  const position = point(liberty, 70), heading = Math.atan2(liberty.dx, liberty.dz) + angle;
  const stops = [position];
  if (second) stops.unshift(point(liberty, 70 + second));
  traffic.setStillBodies(stops.map(position => ({ position, heading, boxW: .92, boxL: 2.22 })));
  const obstacles = stops.map(p => ({ ...p, cos: Math.cos(heading), sin: Math.sin(heading), halfW: .92, halfL: 2.22 }));
  put(car, liberty, 44, 9);
  put(following, liberty, 26, 9);
  if (oncoming) put(opposing, liberty.reverse, liberty.reverse.len - 110, 9);
  let waited = false, passed = false;
  const clear = 100 + (second || 0);
  for (let i = 0; i < 700 && following.s < clear; i++) {
    step(position);
    if (oncoming && opposing.edge === liberty.reverse && car.s + opposing.s < liberty.len) {
      assert.ok(Math.abs(car.dl) < .2 && !car.passing, 'wait in lane for oncoming traffic');
      assert.equal(vehicleContact(body(car), body(opposing), {}), false);
      waited = true;
    }
    if (car.passing) passed = true;
    for (const v of [car, following]) {
      for (const obstacle of obstacles) assert.equal(vehicleContact(body(v), obstacle, {}), false, 'clear both ends');
    }
    assert.equal(vehicleContact(body(car), body(following), {}), false, 'keep a following gap');
  }
  assert.ok(passed && (waited || !oncoming) && following.s >= clear, 'both cars got around the obstacle');
  assert.ok(!liberty.reverse.passBy && !car.passing && !following.passing && Math.abs(following.dl) < .5);
}
// No gap at all. Wait on our side and move away when a lane frees up.
begin();
const blocked = [liberty, liberty.reverse].map(e => ({
  position: point(e, e === liberty ? 70 : e.len - 70), heading: Math.atan2(e.dx, e.dz), boxW: .9, boxL: 2.2
}));
traffic.setStillBodies(blocked);
put(car, liberty, 37, 10);
for (let i = 0; i < 240; i++) {
  step(blocked[0].position);
  assert.ok(!car.passing && Math.abs(car.dl) < .15);
}
assert.ok(car.speed < .1 && car.s < 62);
traffic.setStillBodies([blocked[0]]);
for (let i = 0; i < 300 && car.s < 100; i++) step(blocked[0].position);
assert.ok(car.s >= 100 && !car.passing);
console.log('Traffic OK. Lane split, cornering, red-light yield, lane change and five obstructed-road runs.');
