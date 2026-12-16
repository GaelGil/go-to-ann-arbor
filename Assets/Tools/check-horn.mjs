// node Assets/Tools/check-horn.mjs. No browser or audio device required.
import assert from 'node:assert/strict';
import './offline-scene.mjs';
import { createDriverHorn, hearHorn, answerHorn } from '../../Web/js/car-horn.js';
const THREE = await import('three/webgpu');
const { BODY_SPECS, carLayout } = await import('../../Web/js/cars.js');
const { drivingPosition, seatedDriver } = await import('../../Web/js/cockpit-layout.js');
const { PersonRig, PERSON_BONES } = await import('../../Web/js/pedestrians.js');
const { drivingHand } = await import('../../Web/js/driving-hands.js');
globalThis.__menorahWatch?.unref();

const car = { type: 'car', cockpit: {}, heading: 0, position: { x: 0, y: 0, z: 0 } };
for (const hz of [20, 30, 60, 120]) {
  let notes = 0, ends = 0, messages = 0, quiet = false, bells = 0;
  const button = createDriverHorn({
    unlock() {},
    honk(c) {
      if (c !== car) { bells++; return; }
      assert.equal(car.cockpit.horn, 1, 'audio at contact');
      if (quiet) return;
      notes++;
      return { stop() { ends++; } };
    }
  }, { honk(c) { assert.equal(c, car); messages++; } });
  const step = (seconds, held = false) => {
    for (let i = 0; i < Math.round(seconds * hz); i++) button.update(1 / hz, car, held);
  };

  button.press(car);
  step(.05);
  assert.equal(notes, 0);
  step(.13);
  assert.deepEqual([notes, ends, messages], [1, 0, 1]);
  step(.45);
  assert.equal(car.cockpit.horn, 0);
  button.press(car);
  step(3, true);
  assert.deepEqual([notes, ends, messages], [2, 1, 2]);
  step(.05);
  assert.equal(ends, 2);
  button.press(car);
  step(.17);
  button.press(car);
  step(.7);
  assert.deepEqual([notes, ends, messages], [4, 4, 4]);

  quiet = true;
  button.press(car);
  step(.18);
  assert.equal(car.cockpit.horn, 1);
  assert.deepEqual([notes, messages], [4, 5]);
  button.cancel();
  assert.equal(car.cockpit.horn, 0);
  quiet = false;
  button.press(car);
  step(.3, true);
  const old = car.cockpit;
  car.cockpit = {};
  step(.15, true);
  assert.equal(old.horn, 0);
  assert.equal(ends, 5);
  button.press(car);
  button.update(.2, { type: 'person' }, true);
  assert.equal(car.cockpit.horn, 0);
  for (const vehicle of [{ type: 'cyclist' }, { type: 'car', train: {} }, { type: 'car', quiet: true }]) button.press(vehicle);
  assert.deepEqual([bells, notes, messages], [3, 5, 6]);
}

// A browser can unlock audio at pointer-up on the very first tap.
let played = 0, stopped = 0, heard = 0;
const context = { state: 'suspended' };
const touch = createDriverHorn({
  enabled: true, context, unlock() {},
  honk() {
    if (context.state === 'running') {
      played++;
      return { stop() { stopped++; } };
    }
  }
}, { honk() { heard++; } });
touch.press(car);
touch.update(.12, car, true);
assert.deepEqual([played, heard], [0, 1]);
context.state = 'running';
touch.update(.08, car, false);
assert.deepEqual([played, stopped, heard], [1, 0, 1]);
touch.update(.19, car, false);
assert.deepEqual([played, stopped, heard], [1, 1, 1]);
touch.cancel();

const vehicle = z => ({ x: 0, y: 0, z, yaw: 0, speed: 7, s: 15, lane: 0, dl: 0, move: { turn: 'S' },
  edge: { lanes: [1.7], len: 100 }, reaction: .8, hornAt: -Infinity });
const apart = (y, v) => Math.abs(v.y - y) > 3;
const leader = vehicle(11), next = vehicle(23);
const others = [vehicle(-5), { ...vehicle(5), x: 3.4 }, { ...vehicle(4), yaw: Math.PI },
  { ...vehicle(5), y: 6 }, { ...vehicle(6), parked: true }, { ...vehicle(9), held: true }, vehicle(38)];
hearHorn(others, car, 1, apart);
assert.ok(others.every(v => !v.hornReply));
hearHorn([next, leader], car, 2, apart);
assert.ok(leader.hornReply && !next.hornReply);
const when = leader.hornAt;
hearHorn([next, leader], car, 2.1, apart);
assert.equal(when, leader.hornAt, 'repeated taps must not postpone the reply');
const clear = () => true;
answerHorn(leader, 2, clear);
assert.equal(leader.hornReply.offset, 0);
answerHorn(leader, when + .6, clear);
assert.ok(leader.hornReply.offset > .4 && leader.hornReply.offset < .65);
answerHorn(leader, when + .9, () => false);
assert.equal(leader.hornReply.offset, 0);
answerHorn(leader, when + 1.25, clear);
assert.equal(leader.hornReply.offset, 0, 'do not resume after the curb becomes blocked');
assert.equal(leader.hornReply.yielded, true, 'suppress a false left signal on the return');
leader.speed = 0;
answerHorn(leader, when + 1.5, clear);
assert.equal(leader.hornReply.offset, 0);
assert.equal(leader.speed, 0);
answerHorn(leader, when + 2.6, clear);
assert.equal(leader.hornReply, null);
const waiting = { ...vehicle(9), speed: 0 };
hearHorn([waiting], car, 3, apart);
answerHorn(waiting, 3.4, () => assert.fail('no shift at a red light'));
assert.equal(waiting.speed, 0);
assert.equal(waiting.hornReply.yielded, false);
waiting.speed = 4;
answerHorn(waiting, 4, clear);
assert.equal(waiting.hornReply.offset, 0, 'no late swerve on green');
for (const override of [{ pullUntil: 8 }, { passing: {} }, { panic: true }, { conn: {} }, { lane: 1 },
  { impactTime: 1 }, { s: 87, move: { turn: 'R' } }]) {
  const v = vehicle(12);
  hearHorn([v], car, 3, apart);
  Object.assign(v, override);
  answerHorn(v, 4, clear);
  assert.equal(v.hornReply, null);
}

// Exercise the real arm solver. At every steering angle the palm lands
// on the cap, while the other grip follows either the rim or the lever.
const rig = new PersonRig(), seat = new THREE.Group();
const grip = PERSON_BONES.GRIP_L, palm = drivingHand(1, grip, 0).attributes.hairDelta;
const point = new THREE.Vector3(), hand = new THREE.Vector3(), q = new THREE.Quaternion();
for (const spec of Object.values(BODY_SPECS)) {
  const layout = drivingPosition(spec, carLayout(spec)), pose = seatedDriver(layout);
  const { wheel } = layout;
  seat.position.copy(layout.seat);
  const inverse = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -wheel.tilt);
  for (const angle of [-1.8, -.31, 0, .24, 1.8]) {
    for (const pull of [0, .34, 1]) {
      const right = [...pose(angle, pull, 0).hands[1]];
      for (const t of [0, .3, .6, .9, 1]) {
        const p = pose(angle, pull, t);
        assert.deepEqual(p.hands[1], right);
        rig.perch(seat, p);
        assert.ok(rig.pose.every(Number.isFinite));
      }
      rig.handAt(0, hand).sub(wheel).applyQuaternion(inverse);
      q.fromArray(rig.pose, grip * 8).premultiply(inverse);
      assert.ok(point.set(0, 0, 1).applyQuaternion(q).z < -.99);
      let front = -Infinity;
      for (let j = 0; j < palm.count; j++) {
        point.fromBufferAttribute(palm, j).applyQuaternion(q).add(hand);
        if (Math.hypot(point.x, point.y + .009) < .052) front = Math.max(front, point.z);
      }
      assert.ok(Math.abs(front + .047) < .004, spec.name + ' palm contact ' + front);
    }
  }
}
console.log('Passed horn timing, cancellation, silent play, lane clearance, and palm contact on', Object.keys(BODY_SPECS).length, 'cars.');
