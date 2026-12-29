// node Assets/Tools/check-dairy.mjs [full|light|slow|phone|xbox]
// Exercise real walk-in geometry, colliders, LOD transitions and seats
// without starting another copy of Lamp or requiring a GPU.
import assert from 'node:assert/strict';
import './offline-scene.mjs';

location.search = '?world=ann-arbor&tier=' + (process.argv[2] || 'full');
globalThis.Path2D = class extends Path2D { roundRect() {} arc() {} };
const THREE = await import('three/webgpu');
const { buildMoreLandmarks, buildWalkIns } = await import('../../Web/js/more-landmarks.js');
const { ThirdPersonControllerManager } = await import('../../Web/js/controllers.js');
const { CameraSystem } = await import('../../Web/js/cameras.js');
const { setStreetLife } = await import('../../Web/js/street-life.js');
const { createSeats } = await import('../../Web/js/seats.js');
const { TIER } = await import('../../Web/js/device-tier.js');
globalThis.__menorahWatch?.unref();

const colliders = [], specs = [], seats = [], group = new THREE.Group();
buildMoreLandmarks(new THREE.Group(), colliders, seats, specs);
const shop = specs.find(s => s.key === 'Dairy');
const { floor, ceil } = shop.rooms[0];
const walkIns = buildWalkIns(group, [shop]);
const places = seats.filter(s => walkIns.roomAt(s.x, s.y, s.z));
const sit = createSeats({ seats: places });
const step = (x, z) => walkIns.update(.05, x, floor, z, true);
const far = group.getObjectByName('WalkInFarDairy');
const near = () => group.getObjectByName('WalkInNearDairy');
const door = walkIns.entrances()[0].door;
assert.equal(shop.doors.length, 2);
assert.equal(sit.count, 6);
assert(far.visible && !near());
setStreetLife('midday');
for (let i = 0; i < 10; i++) step(door.x, door.z);
assert.equal(door.t, 1);
const onThreshold = new THREE.Vector3(door.x, floor, door.z);
const behind = () => new THREE.Vector3(door.x + 4.8 * door.nx, floor + 2.75, door.z + 4.8 * door.nz);
const approaching = behind();
assert(walkIns.followDoor(approaching, onThreshold));
assert(Math.abs(Math.hypot(approaching.x - door.x, approaching.z - door.z) - 1.06) < .01);
assert(approaching.y > floor + 1.95 && approaching.y < floor + 2.15);
const beside = onThreshold.clone();
beside.x += door.nz; beside.z -= door.nx;
assert(!walkIns.followDoor(behind(), beside), 'Camera took a shortcut through the wall');
assert(!far.visible);
assert.equal(places.filter(s => s.busy?.()).length, 2);
// Hold a sitting pose long enough to test the final framing, after the
// initial over-the-shoulder view has eased all the way to the table.
for (const [x, z] of [[-153.64, 645.99], [-152.92, 636.26]]) {
  const { seat } = sit.nearest(x, z, 1.5, floor);
  assert.equal(seat.kind, 'chair');
  const view = {
    activePresetId: 'chase', controllerManager: { walkIns }, camera: new THREE.PerspectiveCamera(),
    _desiredPos: new THREE.Vector3(), _desiredLook: new THREE.Vector3(),
    currentPos: new THREE.Vector3(-155, floor + 2, 642), currentLookAt: new THREE.Vector3(x, floor + 1, z),
    setFov() {}
  };
  const sitter = { type: 'person', sitting: { seat } };
  for (let i = 0; i < 100; i++) CameraSystem.prototype.updateSwingCam.call(view, sitter, 1 / 25);
  assert(Math.hypot(view.currentPos.x - seat.x, view.currentPos.z - seat.z) > 2.3, 'Too close to the table');
  assert(Math.abs(view.currentLookAt.y - floor - 1.06) < .02);
  assert(walkIns.roomAt(view.currentPos.x, view.currentPos.y, view.currentPos.z));
}

const cm = Object.assign(Object.create(ThirdPersonControllerManager.prototype), {
  walkIns, nearColliders: () => colliders, rampTop: () => -Infinity, isPointOnSidewalk: () => true
});
const path = [[-152.56, 633.08], [-155.34, 636.15], [-155.25, 644.15], [-153.64, 645.99],
  [-153.55, 644.85], [-151.18, 644.77]];
for (let i = 1; i < path.length; i++) {
  const [a, b] = path[i - 1], [c, d] = path[i];
  for (let k = 0; k <= 35; k++) {
    const x = a + (c - a) * k / 35, z = b + (d - b) * k / 35;
    assert(cm.canStandAt({ x, y: floor, z }), 'Blocked at ' + [x, z]);
    assert.equal(cm.getGroundHeight(x, z, 'person', floor), floor);
  }
}
for (const [x, z] of [[-157.87, 636], [-152.6, 639.52], [-152.8, 642.34], [-155.49, 647.81], [-153.4, 647.46]]) {
  assert(!cm.canStandAt({ x, y: floor, z }), 'Walked through a fixture at ' + [x, z]);
}

// The door may be a free path for the player. A closed door between
// the street and the camera still has to bring the camera outside.
const eye = new THREE.Vector3(-153.64, floor + 2.44, 644.98);
const lens = new THREE.PerspectiveCamera(56, 16 / 9, .1);
const walker = { type: 'person', position: new THREE.Vector3(-148.87, floor - .33, 644.63) };
CameraSystem.prototype.pullClear.call({ camera: lens, currentPos: eye, controllerManager: { walkIns, solidAt: () => false } }, walker, 1 / 60);
assert(eye.x > -151.10, 'Camera left behind after exit');
const crossing = { type: 'person', position: new THREE.Vector3(-151.29, floor, 644.86) };
eye.set(-154.45, floor + 2.12, 645.10);
CameraSystem.prototype.pullClear.call({ camera: lens, currentPos: eye, controllerManager: { walkIns, solidAt: () => false } }, crossing, 1 / 60);
assert(eye.y > floor + 1.95, 'Camera clipped through the player while exiting');
const seat = new THREE.Vector3(-153.425, floor + .1, 647.46);
eye.set(-159, ceil + 2, 650);
assert(walkIns.keepIndoors(eye, new THREE.Vector3(), seat));
assert(walkIns.roomAt(eye.x, eye.y, eye.z));

// Turn away from the booth past the milk cooler, then turn beside the
// window table with the grocery rack behind the camera.
assert.equal(shop.tallFittings.length, 2);
for (const [x, z, obstacle] of [[-153.64, 645.99, 'cooler'], [-154.13, 642.34, 'rack']]) {
  const pivot = new THREE.Vector3(x, floor, z);
  for (let i = 0; i < 96; i++) {
    const angle = Math.PI * i / 48;
    eye.set(x + 2.9 * Math.cos(angle), floor + 2.05, z + 2.9 * Math.sin(angle));
    assert(walkIns.keepIndoors(eye, new THREE.Vector3(), pivot));
    assert(walkIns.roomAt(eye.x, eye.y, eye.z));
    for (const f of shop.tallFittings) {
      assert(eye.x <= f.x0 - .079 || eye.x >= f.x1 + .079 || eye.z <= f.z0 - .079 || eye.z >= f.z1 + .079,
        'Camera passed through ' + obstacle);
    }
  }
}

const first = near();
assert.equal(first.children.length, 2);
let triangles = 0, disposed = 0;
for (const mesh of first.children) {
  const g = mesh.geometry;
  triangles += g.index.count / 3;
  assert(g.boundingSphere.radius < 11);
  assert.equal(mesh.matrixWorld.elements[12], -162, 'View must be in place before any other scene update');
  for (const a of Object.values(g.attributes)) {
    assert.equal(a.count, g.attributes.position.count);
    assert(a.array.every(Number.isFinite));
  }
  g.addEventListener('dispose', () => disposed++);
}
const fittings = first.getObjectByName('WalkInNearDairyFittings');
const clock = fittings.geometry.attributes.position;
fittings.onBeforeRender();
const version = clock.version;
setStreetLife('golden');
fittings.onBeforeRender();
assert(clock.version > version && clock.array.every(Number.isFinite));
setStreetLife('midnight');
for (let i = 0; i < 18; i++) step(-155, 640);
assert.equal(door.t, 0);
assert(!walkIns.followDoor(behind(), onThreshold), 'Camera passed through a closed door');
assert(!places.some(s => s.busy?.()));
step(-212, 642);
assert(far.visible && !near());
assert.equal(disposed, 2);
step(-155, 640);
assert(!far.visible && near() !== first);
assert.equal(near().getObjectByName(fittings.name).material, fittings.material);
console.log('Dairy', TIER.name, triangles, 'triangles. Passed walk-in, seats, time, door camera and return visit.');
