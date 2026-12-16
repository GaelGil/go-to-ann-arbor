// node Assets/Tools/check-bike-transfer.mjs
// Exercise rack checkout with real mapped slots, the player's bones and
// production motion. Do not substitute the requested IK targets for poses.
import assert from 'node:assert/strict';
import './offline-scene.mjs';
const THREE = await import('three/webgpu');
const { buildBikeRacks, loadBikeRacks } = await import('../../Web/js/bike-racks.js');
const { ThirdPersonControllerManager } = await import('../../Web/js/controllers.js');
const { CameraSystem } = await import('../../Web/js/cameras.js');
const { MOTO_SPECS } = await import('../../Web/js/motorcycles.js');
const { PEDALLED, startPickup, mountPose } = await import('../../Web/js/cycle-transfer.js');
const { PersonRig, PERSON_BONES: B } = await import('../../Web/js/pedestrians.js');
const { groundHeight } = await import('../../Web/js/terrain.js');
const { blockLift } = await import('../../Web/js/wheel-support.js');
globalThis.__menorahWatch?.unref();

const v = (...xyz) => new THREE.Vector3(...xyz);
const api = buildBikeRacks(new THREE.Group(), { data: await loadBikeRacks() });
const cm = Object.assign(Object.create(ThirdPersonControllerManager.prototype),
  { bikeRacks: api, colliders: api.obstacles, getGroundHeight: groundHeight, keys: {} });
const rig = new PersonRig({ seed: 4.2, scale: 1, girth: 1.02, hair: .18 });
const bone = (b, relative = v()) => relative.add(rig.bind[b])
  .applyQuaternion(new THREE.Quaternion().fromArray(rig.pose, b * 8)).add(v().fromArray(rig.pose, b * 8 + 4));
const fixtures = new Map();
let checked = 0, samples = 0;

function start(slot, offset = 0, ahead = false) {
  const s = MOTO_SPECS[slot.kind];
  const a = api.nearest(slot.x, slot.z, .1, undefined, cm.bikeClear.bind(cm));
  assert.equal(a?.slot, slot);
  const car = { type: 'car', chassisPivot: new THREE.Group(), mesh: new THREE.Group(), heading: a.yaw,
    position: v(a.x, groundHeight(a.x, a.z), a.z), speed: 0, wheelSpin: 0, wheelRadius: s.rr, cranks: {},
    wheels: [true, false].map(isFront => ({ isFront, tire: new THREE.Object3D(),
      steerPivot: { position: v(0, s.rr, isFront ? s.axle : -s.axle) } })) };
  car.mesh.add(car.chassisPivot);
  const h = slot.yaw + (ahead ? Math.PI : 0);
  const x = slot.x - Math.sin(h) * 1.04 + Math.cos(h) * offset;
  const z = slot.z - Math.cos(h) * 1.04 - Math.sin(h) * offset;
  cm.entities = { car, person: { rig, heading: h, position: v(x, groundHeight(x, z), z) } };
  return startPickup(cm, slot);
}

for (const rack of api.spots) {
  api.update(.6, rack);
  for (const slot of rack.slots) {
    const m = start(slot), c = cm.entities.car;
    assert(m && cm.bikeClear(c.position.x, c.position.z, c.heading, slot.kind, 1.5), 'No clear rollout');
    if (!fixtures.has(slot.kind) && m.spin === !!rack.dock) fixtures.set(slot.kind, [rack, slot]);
    checked++;
  }
}
assert(checked > 1700 && fixtures.size === 2);

for (const [kind, [rack, slot]] of fixtures) {
  api.update(.6, rack);
  const frame = PEDALLED[kind], low = kind === 'ebike';
  for (const fps of [24, 60, 120]) for (const hurry of [false, true]) for (const side of [-1, 1]) {
    const m = start(slot, side * .28), c = cm.entities.car;
    const near = m.side > 0 ? 0 : 1;
    const far = near ? B.FOOT_L : B.FOOT_R;
    const local = p => c.chassisPivot.worldToLocal(p);
    const dt = 1 / fps;
    cm.keys.forward = hurry;
    const camera = Object.assign(Object.create(CameraSystem.prototype), { controllerManager: cm });
    cm.cycleMove = m;
    let prev, lastView = 1;
    function turn() {
      const view = camera.pickupTurn(c, dt);
      assert(view <= lastView && (lastView - view) / dt < 2, 'View reversed or jumped');
      lastView = view;
    }
    do {
      c.mesh.position.copy(c.position);
      c.mesh.position.y += blockLift(c.position.x, c.position.z) + api.dockLift(c.position.x, c.position.z);
      c.mesh.rotation.set(0, c.heading, 0, 'YXZ');
      const a = mountPose(cm, m, dt, frame);
      if (!a) break;
      turn();
      rig.ride(c.chassisPivot, c.pedalPhase, frame, a);
      assert(rig.pose.every(Number.isFinite));
      if (m.t < .37) assert(bone(near ? B.GRIP_R : B.GRIP_L).distanceTo(a.hands[near]) < .01);
      else assert(a.helmet.distanceTo(rig.headPosition) < .001);
      for (const i of [0, 1]) {
        const foot = i ? B.FOOT_R : B.FOOT_L;
        if (!a.on[i] && (i === near || m.t < (m.spin ? .613 : .418))) {
          assert(bone(foot).distanceTo(a.ankles[i]) < .012, 'Floating stance');
        }
        if (a.hold[i] === 1) {
          const hand = local(bone(i ? B.GRIP_R : B.GRIP_L));
          assert(hand.distanceTo(frame.bars.clone().setX((i ? -1 : 1) * frame.gripHalf)) < .012);
        }
        if (!hurry && (m.spin ? m.t < .62 : m.t < .4)) {
          const leg = local(bone(foot)), knee = local(bone(i ? B.SHIN_R : B.SHIN_L));
          for (let k = 0; k <= 10; k++) {
            const at = leg.clone().lerp(knee, k / 10);
            const radial = Math.hypot(at.y - c.wheelRadius, Math.abs(at.z) - c.wheels[0].steerPivot.position.z);
            assert(Math.abs(at.x) > .055 || radial > c.wheelRadius + .049, 'Rear tyre swept through rider');
          }
        }
      }
      const knee = bone(near ? B.SHIN_L : B.SHIN_R);
      if (prev && !hurry) assert(knee.distanceTo(prev) < 8 * dt, 'Knee flipped during transfer');
      prev = knee;
      if (m.t > (m.spin ? .625 : .425)) for (const d of [-.066, .06, .19]) {
        const sole = local(bone(far, v(0, -.08, d)));
        if (Math.abs(sole.x) < .077) {
          if (low) assert(sole.y > .5 + .48 * sole.z, 'Clipped step-through tube');
          else assert(sole.z < -.33 && Math.hypot(sole.y - .34, sole.z + .52) > .38, 'Clipped back wheel');
        }
      }
      samples++;
    } while (m.t < 1);
    assert(m.t >= 1 && (!hurry || m.t / 2.6 < .43));
    cm.cycleMove = null;
    for (let i = 0; i < fps; i++) turn();
    assert.equal(lastView, 0);
    assert.equal(camera._pickup, null);
  }
  const normal = start(slot);
  cm.entities.car.airborne = true;
  assert.equal(mountPose(cm, normal, .01, frame), null);
  assert.equal(startPickup(cm, { ...slot, fly: true }), null);
}
console.log(`${checked} clear checkouts and ${samples} mount poses at 24/60/120 Hz`);
