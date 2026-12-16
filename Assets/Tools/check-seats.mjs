// node Assets/Tools/check-seats.mjs
import assert from 'node:assert/strict';
import './offline-scene.mjs';
const THREE = await import('three/webgpu');
const { ThirdPersonControllerManager } = await import('../../Web/js/controllers.js');
const { PersonRig } = await import('../../Web/js/pedestrians.js');
const { createSeats } = await import('../../Web/js/seats.js');
globalThis.__menorahWatch?.unref();

function setup(u, v, yaw = .83, seatIndex = 1, slope = 0, extra = []) {
  const cx = 84, cz = 224, cs = Math.cos(yaw), sn = Math.sin(yaw);
  const box = { minX: cx - 1, minZ: cz - 1, maxX: cx + 1, maxZ: cz + 1, minY: -1, maxY: 2,
    obb: { cx, cz, cs, sn, hx: .91, hz: .272 }, knock: { kind: 'bench' } };
  const seats = createSeats({ benches: [{ x: cx, z: cz, yaw, baseY: 0 }], boxOf: () => box });
  const seat = seats.within(cx, cz, 2, []).sort((a, b) => (a.x - b.x) * cs - (a.z - b.z) * sn)[seatIndex];
  const personFloor = (x, z) => slope * ((x - cx) * sn + (z - cz) * cs);
  const x = seat.x + cs * u + sn * v, z = seat.z - sn * u + cs * v;
  const p = { type: 'person', heading: yaw + Math.atan2(-u, -v), position: new THREE.Vector3(x, personFloor(x, z), z),
    rig: new PersonRig({ seed: 4.2, scale: 1 }) };
  const cm = Object.assign(Object.create(ThirdPersonControllerManager.prototype), {
    activeMode: 'person', entities: { person: p }, seats, keys: {}, colliders: [box, ...extra], personFloor
  });
  p.rig.reset(x, z, p.heading, personFloor);
  return { cm, p, box, seat, seats };
}
const delta = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
let poses = 0, travel = 0, turn = 0, closest = 1, slide = 0, clearance = 0;
function play(hz, args, cancel = false) {
  const { cm, p, box, seat, seats } = setup(...args);
  const start = p.position.clone(), heading = p.heading;
  const sit = () => cm.sitDown(seat);
  sit();
  const m = p.sitting.motion;
  assert(m, 'no steps');
  assert(p.position.distanceTo(start) < .001 && delta(p.heading, heading) < .001);
  let prev = start, oldYaw = p.heading, soles;
  const tick = () => {
    assert(seat.taken === p && !seats.nearest(seat.x, seat.z, .25));
    cm.updatePerson(1 / hz);
    travel = Math.max(travel, hz * prev.distanceTo(p.position));
    prev = p.position.clone();
    turn = Math.max(turn, hz * delta(p.heading, oldYaw));
    oldYaw = p.heading;
    if (!p.sitting) return;
    poses++;
    p.rig.perch(cm._sitRoot(p), cm._sitPose(p.sitting));
    assert(p.rig.pose.every(Number.isFinite));
    const [l, r] = p.rig.seatedFeet;
    assert(Math.max(l.contact, r.contact) === 1);
    const { cs, sn, cx, cz, hx, hz: depth } = box.obb;
    // Each shoe spans a segment from just in front of the heel to
    // just behind the toe. A gap between ankles alone misses crossed toes.
    for (const f of [l, r]) {
      if (f.contact === 1) {
        clearance = Math.max(clearance, Math.abs(f.py - cm.personFloor(f.px, f.pz)));
        const other = soles?.[f === l ? 0 : 1];
        if (other?.contact === 1) slide = Math.max(slide, Math.hypot(f.px - other.px, f.pz - other.pz));
      }
      for (const z of [-.031, .06, .152]) {
        const x = f.px + Math.sin(f.yaw) * z, zp = f.pz + Math.cos(f.yaw) * z;
        const across = (x - cx) * cs - (zp - cz) * sn, front = (x - cx) * sn + (zp - cz) * cs;
        assert(Math.abs(across) > hx + .036 || Math.abs(front) > depth + .036, 'foot through bench');
        if (f === r) continue;
        const dx = x - r.px, dz = zp - r.pz, s = Math.sin(r.yaw), c = Math.cos(r.yaw);
        const span = THREE.MathUtils.clamp(dx * s + dz * c, -.031, .152);
        closest = Math.min(closest, Math.hypot(dx - s * span, dz - c * span));
      }
    }
    soles = [{ ...l }, { ...r }];
  };
  const limit = cancel ? m.walk * .63 : m.duration + .1;
  for (let i = 0; i < limit * hz; i++) tick();
  if (!cancel) {
    assert.equal(m.seated, 1);
    assert(Math.hypot(p.position.x - seat.x, p.position.z - seat.z) < .001);
  }
  cm.standUp();
  for (let i = 0; i < hz * 9 && p.sitting; i++) tick();
  assert(!p.sitting && seat.taken == null && seats.nearest(seat.x, seat.z, .25)?.seat === seat);
  if (cancel) assert(p.position.distanceTo(start) < .001 && delta(p.heading, heading) < .001);
  else {
    assert(delta(p.heading, seat.yaw) < .001);
    assert(Math.abs(Math.hypot(p.position.x - seat.x, p.position.z - seat.z) - .87) < .001);
  }
}

for (const hz of [24, 60, 120]) {
  for (const args of [[0, 1.3], [.2, 1.35, 1.8, 2, .045], [.15, .74, -2.1, 0, -.033],
    [0, -1.2, 2], [-.24, -.97, .014, 0], [1.37, .05, -1, 1], [.89, .15, 0, 2], [-.89, .1, 3, 0]]) {
    play(hz, args);
    play(hz, args, true);
  }
}
assert(travel < 2.4 && turn < 5.6, 'abrupt position or turn');
assert(closest > .12 && slide < .002 && clearance < .007, 'foot placement');

for (const hz of [24, 60, 120]) {
  for (const [key, t] of [['forward', .59], ['up', 4], ['left', 4]]) {
    const { cm, p, seat } = setup(0, 1.3);
    cm.sitDown(seat);
    for (let i = 0; i < hz * t; i++) cm.updatePerson(1 / hz);
    cm.keys[key] = 1;
    const prev = p.position.clone();
    for (let i = 0; i < hz * .6 && p.sitting; i++) {
      cm.updatePerson(1 / hz);
      cm.keys[key] = 0;
      assert(prev.distanceTo(p.position) * hz < 5.5);
      prev.copy(p.position);
    }
    assert(!p.sitting && !seat.taken && cm.canStandAt(p.position));
    if (key === 'up') assert(p.jumpPrep > 0);
  }
}

// Going round a blocked end, with mid-rise reversal. The reservation
// must survive a change of mind and end on a mode change.
{
  const post = { minX: 82.38, maxX: 82.66, minY: -.2, maxY: 2, minZ: 223.88, maxZ: 224.12, knock: {} };
  const { cm, p, seat } = setup(0, -1.12, 0, 1, 0, [post]);
  seat.taken = {};
  cm.sitDown(seat);
  assert(!p.sitting);
  seat.taken = null;
  cm.sitDown(seat);
  assert(p.sitting.motion.steps.some(s => s.to.u > 1.35));
  for (let i = 0; i < 420; i++) cm.updatePerson(1 / 60);
  cm.standUp();
  for (let i = 0; i < 20; i++) cm.updatePerson(1 / 60);
  assert(p.sitting.motion.leaving && seat.taken === p);
  cm.standUp();
  for (let i = 0; i < 40; i++) cm.updatePerson(1 / 60);
  assert(!p.sitting.motion.leaving && p.sitting.motion.seated === 1);
  cm.entities.cyclist = {};
  cm.setMode('cyclist');
  assert(!seat.taken && !p.sitting);
}

{
  const { cm, p, seat, box } = setup(0, 1.25);
  globalThis.matchMedia = () => ({ matches: true });
  cm.sitDown(seat);
  assert(!p.sitting.motion && p.position.x === seat.x);
  cm.standUp();
  assert(!p.sitting && !seat.taken);
  delete globalThis.matchMedia;
  box.knock.down = true;
  cm.sitDown(seat);
  assert(!p.sitting);
}
// Even a close teleport (or the bench going loose) ends a reservation.
{
  const { cm, p, seat, box } = setup(0, 1.25);
  cm._pressedCodes = new Set();
  cm.findTeleportPosition = (x, z) => ({ x, z });
  cm.getGroundHeight = () => 0;
  cm.resolveHorizontalCollision = () => {};
  cm.personRoof = () => -Infinity;
  p.mesh = new THREE.Group();
  p.crowd = { begin() {}, add() {}, end() {} };
  p.cameraTargetOffset = new THREE.Vector3();
  cm.sitDown(seat);
  cm.teleportActiveTo(p.position.x + .1, p.position.z);
  assert(!p.sitting && !seat.taken);
  cm.sitDown(seat);
  box.knock.loose = true;
  cm.updatePerson(1 / 60);
  assert(!p.sitting && !seat.taken);
}

// Run all three cameras through the turn and a fast exit. No session
// state from a previous vehicle or game is needed to start in action view.
const { CameraSystem } = await import('../../Web/js/cameras.js');
window.addEventListener = document.addEventListener = () => {};
for (const preset of ['action', 'chase', 'pov']) {
  const { cm, p, seat } = setup(.04, 1.21);
  const camera = new THREE.PerspectiveCamera(56, 16 / 9, .35, 1000);
  const cs = new CameraSystem({ style: {}, addEventListener() {} }, cm, camera);
  Object.assign(p, { speed: 0, chaseHeight: 2.4, chaseDistance: 4.8, cameraTargetOffset: new THREE.Vector3(0, -.35, 0) });
  cs.setCameraPreset(preset, true);
  const prev = new THREE.Quaternion();
  for (let i = 0; i < 240; i++) {
    if (i === 15) cm.sitDown(seat);
    if (i === 167) cm.keys.forward = 1;
    if (p.sitting) cm.updatePerson(1 / 60);
    if (!p.sitting && i > 15) p.speed = 1;
    cs.update(1 / 60, i / 60);
    const d = camera.position.distanceTo(p.position);
    assert(d > (preset === 'pov' ? 1.15 : 2.5) && d < 8);
    if (i > 0) assert(prev.angleTo(camera.quaternion) < (preset === 'pov' ? .09 : .055));
    prev.copy(camera.quaternion);
  }
  assert(!p.sitting && !seat.taken);
  cs.release();
}

console.log(`Bench approaches, pivots, reversals and exits at 24, 60 and 120 Hz, ${poses} poses, ${(slide * 1000).toFixed(1)} mm max planted slide.`);
