// node Assets/Tools/check-cockpit-steering.mjs
// Pose the real wheel, hands, horn and lever. The rig and the rim share a column.
import assert from 'node:assert/strict';
import './offline-scene.mjs';
const THREE = await import('three/webgpu');
const { BODY_SPECS } = await import('../../Web/js/cars.js');
const { outfitCar, driverMaterials } = await import('../../Web/js/cockpit.js');
const { steeringMotion } = await import('../../Web/js/cockpit-layout.js');
globalThis.__menorahWatch?.unref();
const materials = driverMaterials();
for (const name of ['sedan', 'supercar', 'pickup', 'wedgetruck']) {
  const pivot = new THREE.Group();
  const cp = outfitCar(pivot, BODY_SPECS[name], materials);
  const rim = pivot.getObjectByName('SteeringWheel');
  for (const hz of [24, 30, 60, 120]) {
    const car = Object.freeze({ steerAngle: .6, speed: 4 });
    cp.update(car, 1 / hz, false);
    let previous = 0;
    for (let i = 1; i <= hz; i++) {
      cp.update(car, 1 / hz, true);
      const angle = rim.rotation.z, pose = cp.driver();
      assert(angle <= previous && angle > -.5 && Math.abs(angle - previous) * hz < 2);
      const { wheel } = cp.layout;
      for (let side = 0; side < 2; side++) {
        const point = new THREE.Vector3(...pose.hands[side]).add(cp.seat.position);
        const a = side ? Math.PI - .072 : .072;
        const grip = rim.localToWorld(new THREE.Vector3(Math.cos(a) * wheel.r, Math.sin(a) * wheel.r, 0));
        assert(grip.distanceTo(point) < .00001, name + ' grip slipped off the rim');
      }
      if (i === hz / 2) assert(angle < -.43 && angle > -.46);
      previous = angle;
    }
    assert(previous < -.45);
    cp.horn = 1;
    cp.update(car, .1, true, true);
    assert.equal(cp.driver().press, 1);
    assert(cp.driver().reach > 0);
    cp.horn = 0;
    cp.update(car, .1, false);
    assert.equal(rim.rotation.z, 0);
    assert.equal(cp.driver().reach, 0);
  }
}
for (const hz of [30, 60, 120]) {
  const steer = steeringMotion();
  const run = (n, input) => { let a; for (let i = 0; i < n; i++) a = steer(true, input, 1 / hz); return a; };
  assert(Math.abs(run(hz / 10, .08)) < .04, 'quick lane correction');
  assert(Math.abs(run(hz / 2, 0)) < .002);
  assert(run(hz, -.6) > .45);
  assert(run(hz, .6) < -.45);
  assert.equal(steer(false, 0, 0), 0);
}
console.log('Smooth steering and attached grips in four cabins at 24–120 Hz. Horn and parking brake checked.');
