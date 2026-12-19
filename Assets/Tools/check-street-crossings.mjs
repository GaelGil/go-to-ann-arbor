// node Assets/Tools/check-street-crossings.mjs
import assert from 'node:assert/strict';
import './offline-scene.mjs';

const THREE = await import('three/webgpu');
const { createTrafficSystem } = await import('../../Web/js/traffic.js');
const { createPedestrianRoutes } = await import('../../Web/js/pedestrian-routes.js');
const { createTrailRides } = await import('../../Web/js/b2b-riders.js');
const { blockAt } = await import('../../Web/js/city-config.js');
const { groundHeight } = await import('../../Web/js/terrain.js');
globalThis.__menorahWatch?.unref();

let seed = 1234;
Math.random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
const traffic = createTrafficSystem(new THREE.Group(), [], [], [], []);
globalThis.document = undefined;
const { network, cars } = traffic;
const first = kind => cars.find(v => v.bodyType === kind && !v.cruiser && !v.tr && !v.reserve && !v.onTrail);
const car = first('sedan'), bike = first('bicycle');
const dt = 1 / 30;
let clock = 30;
function street(name, x, z) {
  const e = network.edges.find(e => e.street === name && Math.hypot(e.sx - x, e.sz - z) < .6);
  assert.ok(e, name);
  return e;
}
const liberty = street('W Liberty St', -1097.9, 260.1);
const plymouth = street('Plymouth Rd', 1517, -1888);
const eighth = street('Eighth St', -943.2, -125.9);
function point(e, s, off = 0) {
  const x = e.sx + e.dx * s + e.rx * off, z = e.sz + e.dz * s + e.rz * off;
  return { x, z, y: groundHeight(x, z) };
}
function reset() {
  for (const v of traffic.dogService.vehicles) {
    v.held = true;
    v.edge = null;
    v.parked = false;
  }
}
function put(v, edge, s, speed, lane = 0) {
  const { x, z } = point(edge, s, edge.lanes[lane] + (v.curb ? 1.2 : 0));
  const move = edge.moves.find(m => m.turn === (edge === eighth ? 'R' : 'S') && m.out[lane] >= 0);
  assert.ok(move, edge.street);
  Object.assign(v, {
    edge, move, lane, s, speed, x, z, prevX: x, prevZ: z, tx: edge.dx, tz: edge.dz, yaw: Math.atan2(edge.dx, edge.dz),
    v0: 11.8, curbSpeed: 5, laneTimer: 0, dl: 0, dlv: 0, delta: 0, nose: 0, acc: 0, wait: 0, yawRate: 0,
    vx: 0, vz: 0, yawVel: 0, yawOffset: 0, pullUntil: 0, shaken: 0, impactTime: 0, holdUntil: 0, ride: null,
    conn: null, commit: null, trail: null, passing: null, parked: false
  });
}
function step(focus, entity = null, mode = 'person') {
  traffic.update(dt, clock += dt, focus, entity, mode);
}

// Same rider on a narrow street, a wider road with a free passing lane,
// and beside a marked bike lane. Don't squeeze past or force them to brake.
for (const e of [eighth, plymouth, liberty]) {
  reset();
  const lane = e.lanes.length - 1;
  put(car, e, e === eighth ? 24 : 12, e === eighth ? 6 : 13, lane);
  put(bike, e, 36, 5, lane);
  const focus = point(e, 54);
  let closest = Infinity;
  for (let i = 0; i < 8 / dt; i++) {
    step(focus);
    if (Math.abs(car.s - bike.s) < car.half + bike.half) {
      const side = (bike.x - car.x) * e.rx + (bike.z - car.z) * e.rz;
      closest = Math.min(closest, side - car.halfWidth - bike.halfWidth);
    }
    assert.ok(bike.speed > 4.8, e.street + ': rider keeps pace');
  }
  if (e === eighth) assert.ok(car.s + 5 < bike.s, 'wait behind the rider');
  else {
    assert.ok(closest > .9 && car.s > bike.s + 6, e.street + ': clear pass');
    assert.equal(car.lane, 0, 'use adjacent lane on Plymouth, stay in lane on Liberty');
  }
}

// The last few metres of the bike lane on Liberty taper back into the
// street. Finish a clear pass without making the bike brake at the rear
// bumper. Hold back if there's too little room to finish before the taper.
for (const start of [120, 135]) {
  reset();
  put(car, liberty, start - 36, 13);
  put(bike, liberty, start, 5);
  let passed = false;
  for (let i = 0; i < 5.4 / dt; i++) {
    step(liberty.to);
    if (bike.conn || bike.edge !== liberty) break;
    if (car.s > bike.s) passed = true;
    assert.ok(bike.acc > -4, 'leave merging space');
  }
  assert.equal(passed, start === 120, 'only pass before the taper');
}

// The player pauses mid-crossing. Stop, keep the bike lane clear, and
// move off once the player reaches the other side.
reset();
put(car, liberty, 36, 10);
const offset = liberty.lanes[0], center = point(liberty, 70, offset);
const person = { position: center, heading: Math.atan2(liberty.rx, liberty.rz), speed: 0 };
for (let i = 0; i < 13 / dt; i++) {
  const t = i * dt;
  person.speed = t >= 8 && t < 12 ? 1.6 : 0;
  person.position = point(liberty, 70, offset + Math.max(0, Math.min(4, t - 8)) * 1.6);
  step(center, person);
  assert.ok(!car.panic && Math.abs(car.dl) < .15, 'yield in lane');
  if (t < 9) assert.ok(car.s + car.half < 69, 'give the walker room');
  if (t > 7.8 && t < 8) assert.ok(car.speed < .2, 'stop for someone standing in the lane');
}
assert.ok(car.s > 73, 'resume after crossing');

// Anticipate a cyclist riding across a driver's path, but leave somebody
// travelling parallel along the sidewalk alone.
for (const crossing of [true, false]) {
  reset();
  put(car, liberty, 45, 10);
  const entity = { heading: crossing ? Math.atan2(-liberty.rx, -liberty.rz) : Math.atan2(liberty.dx, liberty.dz), speed: crossing ? 3 : 1.5 };
  for (let i = 0; i < 5 / dt; i++) {
    const t = i * dt;
    entity.position = crossing ? point(liberty, 70, offset + 7.5 - 3 * t) : point(liberty, 70 + t * 1.5, offset + 5.5);
    step(center, entity, crossing ? 'cyclist' : 'person');
    if (t > .9 && t < 1.1) assert.equal(car.acc < 0, crossing, 'anticipate a crossing only');
    if (crossing && t < 3) assert.ok(car.s + car.half < 70, 'give cyclist time to clear');
    assert.ok(!car.panic && Math.abs(car.dl) < .15);
  }
}

// Against the hand on Main, a jaywalker must check the player's vehicle
// before inviting anybody else into the crosswalk.
const main = street('S Main St', -16.9, -27.4), n = main.to;
const route = createPedestrianRoutes(network, blockAt, []).across(n).find(r => r.side === main.inSide);
for (const mode of ['car', 'cyclist']) {
  reset();
  step(n);
  const p = traffic.peds.find(p => p.placed && !p.ragdoll && !p.dog && !p.seat && !p.conversation);
  const dir = route.ux > 0 ? 1 : -1, t = dir > 0 ? 1.6 : route.len - 1.6;
  Object.assign(p, route, {
    route, dir, t, x: route.ax + t * route.ux, z: route.az + t * route.uz, speed: 1.5, v: 0,
    pause: 0, waiting: true, waitSince: clock - 7, walkAt: -1, walkDelay: .3, jaywalker: true, avoidUntil: 0,
    resumeDir: 0, dodge: 0, dodgeTarget: 0, shift: 0, shiftTarget: 0, diveStart: -Infinity, nextRoute: null,
    goalTime: 0, restTime: Infinity, socialTime: Infinity, _curbNode: null, trail: false
  });
  p.rig.placed = false;
  n.offset = 15 - clock;
  n.jayAt = -Infinity;
  const speed = mode === 'car' ? 12 : 6;
  const entity = { heading: Math.atan2(main.dx, main.dz), speed };
  for (let i = 0; i < 5 / dt; i++) {
    const time = i * dt;
    entity.position = point(main, main.len + 1.25 + (time - 2.4) * speed, main.lanes[1]);
    step(n, entity, mode);
    if (time < 2.5) assert.ok(p.waiting && Math.abs(p.t - t) < .01, 'wait for approaching ' + mode);
    if (time > 1 && time < 2) assert.ok(p.rig.crossingLook > .5, 'look toward traffic');
  }
  assert.ok((p.t - t) * dir > 1 && p.dir === dir && !p.ragdoll, 'cross after ' + mode);
}

// Walking across a shared trail or a protected lane from either side.
// Refresh neighbours every third frame, like the live traffic simulation.
const rides = createTrailRides();
const crossings = [[1.8, 0], [4.5, 0], [4.5, 4.5]];
for (const rate of [24, 60]) for (const stops of [null, []]) for (const dir of [-1, 1]) for (const [across, along] of crossings) {
  const dt = 1 / rate;
  const path = { stops, len: 200, pts: [[0, 0], [0, 200]], cum: [0, 200], tangents: [[0, 1], [0, 1]] };
  const v = {}, walker = { key: {}, vx: dir * across, vz: along, foot: true };
  const users = [walker];
  const pace = along || 7;
  rides.start(v, path, 50, pace, 0, 1);
  const x = v.x;
  for (let i = 0; i < 6 / dt; i++) {
    const wx = x + walker.vx * (i * dt - 2), wz = 50 + pace * 2 + along * (i * dt - 2);
    if (i % 3 === 0) { walker.x = wx; walker.z = wz; walker.at = i * dt; }
    rides.step(v, dt, v, users, () => assert.fail('passing a crossing walker'), i * dt);
    assert.ok(Math.hypot(v.x - wx, v.z - wz) > 1.5, 'clear a crossing walker');
    assert.ok(!v.ride.passing && v.acc > -4, 'brake early and stay on the right');
  }
  assert.ok(v.z > 50 + pace * 2 + 5, 'resume riding');
}
console.log('Street crossings passed: safe passing, patient drivers and pedestrian checks for cars and bicycles.');
