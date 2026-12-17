// node Assets/Tools/check-cameras.mjs
import assert from 'node:assert/strict';
import { noop } from './offline-scene.mjs';
const THREE = await import('three/webgpu');
const { CameraSystem, FOLLOW_CAMERAS, nextFollowCamera } = await import('../../Web/js/cameras.js');

assert.deepEqual(FOLLOW_CAMERAS, ['chase', 'pov']);
for (const step of [-1, 1]) {
  assert.equal(nextFollowCamera('chase', step), 'pov');
  assert.equal(nextFollowCamera('pov', step), 'chase');
  assert.equal(nextFollowCamera('drone', step), 'chase');
  assert.equal(nextFollowCamera('diag', step), 'chase');
}

window.addEventListener = document.addEventListener = noop;
const eye = new THREE.Vector3(.4, 1.2, .22);
const car = {
  type: 'car', speed: 24, heading: 0, position: new THREE.Vector3(), chaseDistance: 6,
  chaseHeight: 2, cameraTargetOffset: new THREE.Vector3(0, 1, 0),
  cockpit: { layout: { eye } }, chassisPivot: new THREE.Object3D()
};
const cm = { getActiveEntity: () => car, nearColliders: () => [], getGroundHeight: () => 0 };
const cs = new CameraSystem({ style: {}, addEventListener: noop }, cm, new THREE.PerspectiveCamera(56, 16/9));
const stats = [];
cs.onJumpStats = s => stats.push(s);
let elapsed = 0;
function tick(t = 0, lift = 0) {
  car.airborne = t > 0;
  car.flightTime = t;
  car.vy = lift - 9.8 * t;
  car.position.y = lift * t - 4.9 * t * t;
  car.position.z += car.speed / 60;
  car.chassisPivot.position.copy(car.position);
  cs.update(1/60, elapsed += 1/60);
  assert(cs.camera.position.toArray().every(Number.isFinite));
}
function inSeat() {
  assert.equal(cm.viewInside, true);
  assert.equal(cs.camera.near, .142);
  assert.equal(cs.camera.fov, 68);
  assert(cs.camera.position.distanceTo(eye.clone().add(car.position)) < 1e-6);
}

cs.setCameraPreset('pov', true);
tick();
inSeat();
tick(.32, 2); // a small hop
inSeat();
tick();
for (const view of ['pov', 'chase']) {
  cs.setCameraPreset(view, true);
  tick();
  for (let i = 1; i < 120; i++) {
    tick(i/60, 9.8);
    assert.equal(cs.activePresetId, view);
    if (i < 18) { assert(!cs.jumpCam); continue; }
    assert(cs.jumpCam);
    assert.equal(cm.viewInside, false);
    assert.equal(cs.camera.near, .35);
    assert.equal(cs.camera.fov, 40);
    assert(cs.camera.position.distanceTo(car.position) > 5);
  }
  tick();
  assert(cs.jumpCam); // hold the landing
  for (let i = 0; i < 65 && cs.jumpCam; i++) tick();
  assert(!cs.jumpCam);
  assert.equal(cs.activePresetId, view);
  if (view === 'pov') inSeat();
  else assert.equal(cm.viewInside, false);
}
assert.equal(stats.length, 2);
assert.deepEqual(stats[0].air, stats[1].air);
assert(stats.every(s => s.distanceFt > 150 && s.heightFt > 15));
cs.setCameraPreset('drone', true);
tick(.5, 9.8);
assert(!cs.jumpCam);
cs.setCameraPreset('action', true); // previous save
assert.equal(cs.activePresetId, 'chase');
// Helmet view cuts out for a spin, even from rest. A hop keeps the
// rider's eye and neither trick should produce the big-jump scoreboard.
delete car.cockpit;
car.bike = car.quiet = true;
car.riderMesh = { visible: true, position: eye.clone() };
car.bmx = { spinning: false };
for (const speed of [0, 6]) {
  car.speed = speed;
  cs.setCameraPreset('pov', true);
  tick();
  tick(.21, 4.2);
  assert(!cs.jumpCam && cm.viewInside);
  tick();
  car.bmx.spinning = true;
  tick(.04, 4.2);
  assert(cs.jumpCam?.trick && !cm.viewInside);
  assert(cs.camera.position.toArray().every(Number.isFinite));
  car.bmx.spinning = false;
  for (let i = 0; i < 16; i++) tick();
  assert(!cs.jumpCam && cm.viewInside);
  assert.equal(cs.activePresetId, 'pov');
  assert.equal(stats.length, 2);
}
cs.release();
console.log('Passed camera controls, small hops, cinematic jumps, both landings, saved views and BMX tricks');
