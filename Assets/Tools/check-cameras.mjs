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

// A dog can ride in the passenger seat without changing an ordinary
// driving view. Compare the entire camera, including the near plane.
for (const view of ['chase','pov']) {
  function drive(passenger) {
    const subject = { ...car, dogPassenger: passenger };
    const manager = { ...cm, getActiveEntity: () => subject };
    const camera = new THREE.PerspectiveCamera(56, 16/9);
    const system = new CameraSystem({ style: {}, addEventListener: noop }, manager, camera);
    system.setCameraPreset(view, true);
    for (let i = 0; i < 15; i++) system.update(.04, .04 * i);
    return [camera.position.toArray(), camera.quaternion.toArray(), camera.near, camera.fov];
  }
  assert.deepEqual(drive({ phase: 1, out: 1 }), drive(null), view);
}

// Dog flight keeps the side window in view at close zoom. On exit
// look under the tail, then fit both falling bodies and open canopies.
for (const hz of [30,60,120]) {
  const v = (x,y,z) => new THREE.Vector3(x,y,z);
  const pilot = { type:'person', position:v(0,100,0), heading:0, speed:0, chute:{t:0,open:0} };
  const craft = { type:'helicopter', position:v(0,100,0), speed:0, heading:0, dogRider:true,
    chaseDistance:15, chaseHeight:5.2, cameraTargetOffset:v(0,2.6,0) };
  const dog = { position:v(-3,100.46,0), companion:{air:{diving:false}} };
  let subject = craft;
  const camera = new THREE.PerspectiveCamera(56,16/9);
  const system = new CameraSystem({style:{}, addEventListener:noop},
    { ...cm, dog, getActiveEntity:()=>subject }, camera);
  const check = point => {
    const q = point.clone().project(camera);
    assert(Math.abs(q.x)<.9 && Math.abs(q.y)<.92 && q.z>0 && q.z<1, [hz, pilot.chute.t, q.x, q.y, q.z].join(' '));
  };
  if (hz === 60) system.onResize(393,852,true);
  system.setCameraPreset('chase',true);
  Object.assign(system,{orbitYawOffset:2.3,orbitPitchOffset:-.1,zoomMultiplier:.45,userOrbitTimer:2});
  system.update(1/hz,0);
  camera.updateMatrixWorld();
  check(v(-1.27,101.4,-.2));
  assert(Math.abs(craft.position.clone().project(camera).x)<.05, 'orbit around cabin');
  subject = pilot;
  dog.companion.air.diving = true;
  system.resetForTeleport();
  for (let i = 0; i < 3*hz; i++) {
    const t = pilot.chute.t = i/hz;
    const open = pilot.chute.open = Math.min(1,Math.max(0,(t-.72)*4));
    pilot.position.y -= 7/hz;
    dog.position.set(-3-2.56*open,pilot.position.y+.46,0);
    system.update(1/hz,t);
    camera.updateMatrixWorld();
    check(pilot.position);
    check(dog.position);
    if (t < .51) assert(camera.position.y-pilot.position.y<.65,'clear the tail');
    if (t>1.3) {
      check(v(0,pilot.position.y+6.71,0));
      check(v(-5.56,dog.position.y+3.2,0));
    }
  }
  system.release();
}

cs.setCameraPreset('pov', true);
tick();
inSeat();
tick(.32, 2); // a small hop
inSeat();
tick();
// A real jump rides along with the car: from behind a rear corner, out to
// nearly side-on over the top, behind before the landing. The
// angle never whips round, and the camera stays well clear of the car.
const offTail = () => {
  const dx = cs.camera.position.x - car.position.x, dz = cs.camera.position.z - car.position.z;
  return Math.atan2(Math.abs(dx), -dz) * 180 / Math.PI;
};
for (const view of ['pov', 'chase']) {
  cs.setCameraPreset(view, true);
  tick();
  let last = null, peak = 0, lowest = 180, lastRel = null;
  for (let i = 1; i < 120; i++) {
    tick(i/60, 9.8);
    assert.equal(cs.activePresetId, view);
    if (i < 18) { assert(!cs.jumpCam); continue; }
    assert(cs.jumpCam?.orbit, 'riding along');
    assert.equal(cm.viewInside, false);
    assert.equal(cs.camera.near, .35);
    assert(cs.camera.fov >= 42 && cs.camera.fov <= 46);
    assert(cs.camera.position.distanceTo(car.position) > 5);
    const a = offTail();
    if (i >= 111) assert(a < .01, 'the last 150 ms are straight down the road');
    if (last === null) assert(a > 30 && a < 40, 'starts behind a rear corner');
    else assert(Math.abs(a - last) < 2.5, 'turns slowly');
    // follows the car smoothly: no jump in where it sits relative to the car
    const rel = cs.camera.position.clone().sub(car.position);
    if (lastRel) assert(rel.distanceTo(lastRel) < .35, 'moves smoothly');
    lastRel = rel;
    last = a; peak = Math.max(peak, a); lowest = Math.min(lowest, a);
  }
  assert(peak > 78 && peak < 96, 'near side-on over the top');
  assert(lowest < .01 && last < .01, 'directly behind before the landing');
  tick();
  assert(cs.jumpCam && offTail() < .01); // hold the landing
  for (let i = 0; i < 65 && cs.jumpCam; i++) tick();
  assert(!cs.jumpCam);
  assert.equal(cs.activePresetId, view);
  if (view === 'pov') inSeat();
  else assert.equal(cm.viewInside, false);
}
assert.equal(stats.length, 2);
assert.deepEqual(stats[0].air, stats[1].air);
assert(stats.every(s => s.distanceFt > 150 && s.heightFt > 15));
// The shortest cinematic jumps get a smaller sweep, the long ones
// retain their full arc. Both finish in the air on either vehicle.
for (const [frames, speed, bike] of [[88, 23, true], [269, 55, false]]) {
  car.speed = speed;
  car.bike = bike;
  cs.resetForTeleport();
  tick();
  let peak = 0, last = null;
  for (let i = 1; i < frames; i++) {
    tick(i/60, 4.9 * frames / 60);
    if (!cs.jumpCam?.orbit) continue;
    const a = offTail();
    if (last !== null) assert(Math.abs(a - last) < 2.5);
    if (i >= frames - 6) assert(a < .01);
    peak = Math.max(peak, a);
    last = a;
  }
  assert(peak > (bike ? 50 : 92) && last < .01);
  tick();
  for (let i = 0; i < 70 && cs.jumpCam; i++) tick();
}
stats.length = 2;
car.speed = 24;
delete car.bike;
// Down sooner than predicted, on a roof partway through the sweep: the
// camera eases round to the landing's angle instead of jumping there. The
// leaves between it and the car fade (sightLine) all the while.
{
  cs.setCameraPreset('chase', true);
  cs.resetForTeleport();
  car.position.set(0, 0, 0);
  tick();
  for (let i = 1; i < 120; i++) {
    tick(i / 60, 9.8);
    if (!cs.jumpCam?.orbit) continue;
    assert(cs.camera.userData.sightLine?.distanceTo(car.position) < 1, 'foliage cut away');
    if (cs.jumpCam.orbit.u > .5) break;
  }
  assert(cs.jumpCam.orbit.u < .7);
  const roof = car.position.y;
  let rel = cs.camera.position.clone().sub(car.position), turned = 0;
  for (let k = 0; k < 40 && cs.jumpCam?.orbit; k++) {
    car.airborne = false;
    car.flightTime = car.vy = 0;
    car.position.y = roof;
    car.position.z += car.speed / 60;
    car.chassisPivot.position.copy(car.position);
    cs.update(1/60, elapsed += 1/60);
    const now = cs.camera.position.clone().sub(car.position);
    assert(now.distanceTo(rel) < .35, 'no pop on an early landing');
    turned += now.distanceTo(rel);
    rel = now;
  }
  assert(turned > 2, 'still comes round toward the rear');
  car.position.y = 0;
  tick();
  for (let i = 0; i < 70 && cs.jumpCam; i++) tick();
  stats.length = 2;
}
// The side the camera rides on: the open one, away from a tree; the
// passenger side with a dog leaning out of its window, unless that's the
// side blocked; and nearer the car for a motorbike.
{
  cs.setCameraPreset('chase', true);
  const sideOf = (setup) => {
    cs.resetForTeleport();
    car.position.set(0, 0, 0);
    setup?.();
    tick(.3, 10);
    assert(cs.jumpCam?.orbit);
    const x = cs.camera.position.x, d = cs.camera.position.distanceTo(car.position);
    let near = Infinity;
    for (let i = 19; i < 120 && cs.jumpCam?.orbit; i++) {
      tick(i / 60, 10);
      near = Math.min(near, cs.camera.position.distanceTo(car.position));
    }
    cm.nearColliders = () => [];
    delete car.dogPassenger;
    delete car.bike;
    tick();
    for (let i = 0; i < 70 && cs.jumpCam; i++) tick();
    return { x, d, near };
  };
  car.speed = 32;
  const tree = (x) => () => { cm.nearColliders = () => [{ knock: { kind: 'tree', x, z: 32, height: 13, g: 0, trunk: .5 } }]; };
  assert(sideOf(tree(8)).x < 0, 'tree on the left');
  const open = sideOf();
  assert(open.x > 0, 'open on the left');
  const dog = sideOf(() => { car.dogPassenger = { out: 1 }; });
  assert(dog.x < 0 && dog.near > 5, 'the dog in profile, never close up');
  assert(sideOf(() => { car.dogPassenger = { out: 1 }; tree(-8)(); }).x > 0, 'passenger side blocked');
  const bike = sideOf(() => { car.bike = true; });
  assert(bike.x > 0 && bike.d < open.d, 'frame the rider more closely');
  // A building closing in on the moving camera hands over to the
  // stationary shot beside the arc, glided rather than cut.
  cs.resetForTeleport();
  car.position.set(0, 0, 0);
  let wall = false;
  cm.solidAt = (x) => wall && x > 2;
  tick(.3, 10);
  assert(cs.jumpCam?.orbit);
  wall = true;
  let prev = cs.camera.position.clone();
  for (let i = 19; i < 40; i++) {
    tick(i / 60, 10);
    assert(cs.camera.position.distanceTo(prev) < 1.6, 'glides over');
    prev = cs.camera.position.clone();
  }
  assert(cs.jumpCam && !cs.jumpCam.orbit && cs.jumpCam.glide);
  delete cm.solidAt;
  tick();
  for (let i = 0; i < 70 && cs.jumpCam; i++) tick();
  // A cruiser following them off it: both held in the stationary shot.
  cs.resetForTeleport();
  car.position.set(0, 0, 0);
  const cop = { x: 0, y: 0, z: -12, airborne: false };
  cs.pursuers = () => [cop];
  tick(.3, 10);
  assert(cs.jumpCam?.orbit);
  cop.airborne = true;
  for (let i = 19; i < 30; i++) { cop.z = car.position.z - 12; cop.y = car.position.y; tick(i / 60, 10); }
  assert(cs.jumpCam && !cs.jumpCam.orbit && cs.jumpCam.glide, 'cruiser in the shot');
  delete cs.pursuers;
  tick();
  for (let i = 0; i < 70 && cs.jumpCam; i++) tick();
  cs.resetForTeleport();
  // On a flight out of the stadium, wait for the rim, then ride along
  // high with the car at the top of its arc in either driving view.
  car.speed = 53;
  for (const view of ['pov', 'chase']) {
    cs.setCameraPreset(view, true);
    tick();
    tick(.35, 22);
    assert(!cs.jumpCam);
    tick(.75, 22);
    assert(cs.jumpCam?.orbit && cs.camera.fov < 45 && cs.camera.fov >= 42);
    tick(1.8, 22);
    assert(cs.camera.position.y > 20 && cs.camera.position.distanceTo(car.position) > 7.5);
    cs.resetForTeleport();
  }
  car.speed = 24;
  tick();
}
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
const told = stats.length;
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
  assert.equal(stats.length, told);
}

// One V press, one frame. The LCD should never lag a change of
// view, a cinematic cut or a glance over the rider's shoulder.
{
  const { makeBikeDial } = await import('../../Web/js/motorcycles.js');
  const dial = car.bikeDial = makeBikeDial();
  cm.entities = { car };
  cm.keys = {};
  delete car.bmx;
  car.quiet = false;
  car.nos = { left: 1, on: 0 };
  car.gears = true;
  car.speed = 14;
  cs.setCameraPreset('pov', true);
  tick();
  assert(dial.panel.visible && dial.reading);
  const version = dial.panel.material.map.version;
  cm.keys.lookBack = 1;
  tick();
  assert(!dial.panel.visible);
  cm.keys.lookBack = 0;
  tick();
  assert(dial.panel.visible && dial.panel.material.map.version > version);
  tick(.48, 10);
  assert(cs.jumpCam && !dial.panel.visible);
  for (let i = 0; i < 70 && cs.jumpCam; i++) tick();
  assert(dial.panel.visible);
  cs.setCameraPreset('chase', true);
  tick();
  assert(!dial.panel.visible);
  delete car.bikeDial;
}

// The paddler's high hand is within a forearm's length of the eye.
{
  const kayak = { type: 'kayak', boat: 'kayak', position: new THREE.Vector3(), heading: 0,
    speed: 0, chaseHeight: 2.3, chaseDistance: 7.6, cameraTargetOffset: new THREE.Vector3(0, .85, 0) };
  cm.getActiveEntity = () => kayak;
  for (const [view, near] of [['pov', .075], ['chase', .35]]) {
    cs.setCameraPreset(view, true);
    cs.update(1/60, elapsed += 1/60);
    assert.equal(cs.camera.near, near);
  }

  // Both directions including X. Until both ends pass the deck, the
  // sightline must clear its .69 m beams and the camera's near plane.
  const span = (x, z) => Math.abs(z) <= 1.5 ? 2.75 : -Infinity;
  for (const sign of [-1, 1]) for (const hz of [25, 60, 120]) {
    let prev = 2.91;
    for (let z = -20; z <= 20; z += 6 / hz) {
      kayak.position.z = z;
      cs.currentPos.set(0, 2.91, z + 8 * sign);
      cs.currentLookAt.set(0, 2.4, z - 5 * sign);
      cs.clearFootbridge(kayak.position, 1 / hz, span);
      const eye = cs.currentPos;
      if (Math.min(z, eye.z) <= 1.5 && Math.max(z, eye.z) >= -1.5) {
        assert(eye.y <= 1.65 && eye.y > 1.25);
        assert(cs.currentLookAt.y < eye.y);
      }
      assert(Math.abs(prev - eye.y) < .18);
      prev = eye.y;
    }
    assert(prev > 2.9);
  }
}

// The dog rides in front between the boots. Check the sightline at
// the rider's shoulders, the direction downhill and a full orbit.
{
  const rider = { type:'person', speed:0, heading:0, position:new THREE.Vector3(),
    chaseDistance:4.8, chaseHeight:2.4, cameraTargetOffset:new THREE.Vector3(), sled:{} };
  cm.getActiveEntity = () => rider;
  cm.keys = {};
  for (const pair of [false,true]) {
    rider.dogRider = pair;
    for (const heading of [0,1.07,2.36,4.92]) {
      rider.heading = heading;
      const s = Math.sin(heading), c = Math.cos(heading);
      const side = a => a.x*c-a.z*s, ahead = a => a.z*c+a.x*s;
      cs.setCameraPreset('chase',true);
      cs.orbitYawOffset = cs.orbitPitchOffset = 0;
      cs.zoomMultiplier = 1;
      for (let j=0; j<75; j++) cs.update(1/60,elapsed+=1/60);
      const eye = cs.currentPos, aim = cs.currentLookAt;
      assert.ok(ahead(eye)<-2 && ahead(aim)>1 && Math.abs(side(aim))<.02);
      const atShoulder = side(eye) * (.49+.25) / (.49-ahead(eye));
      if (pair) assert.ok(Math.abs(atShoulder)>.255);
      else assert.ok(Math.abs(atShoulder)<.01);
    }
  }
  rider.dogRider = true;
  cs.isDragging = true;
  for (let i=0; i<=48; i++) {
    cs.orbitYawOffset = i*Math.PI/24;
    cs.zoomMultiplier = .51;
    cs.update(1/60,elapsed+=1/60);
    assert(cs.currentPos.toArray().every(Number.isFinite));
  }
  cs.isDragging = false;
  cs.resetForTeleport();
}

// No one-frame peek through a facade when walking up to it, looking
// back or switching straight to a zoomed-out chase. Test the actual
// near rectangle, independent of the renderer's depth convention.
const person = { type: 'person', speed: 0, heading: 0, position: new THREE.Vector3(), chaseDistance: 4.8,
  chaseHeight: 2.4, cameraTargetOffset: new THREE.Vector3(0, -.35, 0), rig: {} };
cm.getActiveEntity = () => person;
cm.solidAt = (x, y, z) => z > .48;
cm.keys = {};
const lens = cs.camera;
for (const aspect of [16/9, 9/16, 32/9]) {
  cs.onResize(900 * aspect, 900, true);
  for (const view of ['pov', 'chase']) for (const zoom of [1, 2.4]) {
    for (let i = 0; i < 360; i++) {
      cs.setCameraPreset(view, true);
      cm.keys.lookBack = i >= 180;
      person.heading = (i % 180) * Math.PI / 180;
      cs.zoomMultiplier = zoom;
      cs.update(1/60, elapsed += 1/60);
      const y = lens.near * Math.tan(lens.fov * Math.PI / 360);
      assert(lens.position.z < .48);
      for (const x of [-1, 1]) for (const h of [-1, 1]) {
        const q = new THREE.Vector3(x * y * lens.aspect, h * y, -lens.near).applyQuaternion(lens.quaternion).add(lens.position);
        assert(q.z < .48, `${view}, aspect ${aspect}, yaw ${i}°, lens corner through wall`);
      }
      if (view === 'pov') {
        const toward = new THREE.Vector3(Math.sin(i*Math.PI/180), 0, Math.cos(i*Math.PI/180));
        assert(lens.position.dot(toward) > .19, 'Looking back through own head');
      }
    }
  }
}

// A superbike hitting a wall cannot launch its rider through the
// building. Put the camera on the rider's side even when the rest of
// the predicted flight clears the opposite side.
cs.onResize(1600, 900);
cm.keys.lookBack = false;
cs.setCameraPreset('chase', true);
person.heading = 0;
person.rig = { ragdolling: true, rag: { p: [0, .94, 0], time: 0, still: 0 } };
person.fallen = { launch: { vx: 0, vy: 4.1, vz: 18 } };
cm.solidAt = (x, y, z) => z > 1 && z < 8;
cm.nearColliders = () => [{ minX: -40, maxX: 40, minZ: 1, maxZ: 8, minY: 0, maxY: 12 }];
cs.update(1/60, elapsed += 1/60);
assert(cs.jumpCam && !cs.jumpCam.orbit && lens.position.z < 1, 'a wipeout keeps the stationary shot');
assert(lens.position.distanceTo(person.position) < 9);

// A light fall can leave the rider facing out with their back to a wall.
// Stay on the open side as they get up, then ease back behind them.
{
  const wall = (x, y, z) => z < -.55;
  cm.solidAt = wall;
  cm.nearColliders = () => [];
  cs.resetForTeleport();
  cm.keys.lookBack = false;
  person.heading = Math.PI;
  person.rig = {};
  person.fallen = { getUp: -1 };
  cs.update(.04, elapsed += .04);
  person.heading = .18;
  person.fallen.getUp = 0;
  for (let j = 0; j < 40; j++) {
    cs.update(.04, elapsed += .04);
    person.fallen.getUp += .04;
    assert(lens.position.z > 2, 'The wall hid the recovering rider');
  }
  person.fallen = null;
  person.speed = 4;
  for (let j = 0; j < 70; j++) {
    person.position.z += .16;
    cs.update(.04, elapsed += .04);
    assert(lens.position.z > -.55);
  }
  assert(lens.position.z < person.position.z - 3);
  cs.setCameraPreset('pov', true);
  cs.update(.04, elapsed += .04);
  assert(lens.getWorldDirection(new THREE.Vector3()).z > .95);
}

// Fast, small pitch changes on a low car are tiring through the
// windscreen. Keep the eye in the seat and the lateral response exact.
{
  const { BODY_SPECS, carLayout } = await import('../../Web/js/cars.js');
  const { driverView, drivingPosition } = await import('../../Web/js/cockpit-layout.js');
  const spec = BODY_SPECS.supercar, layout = drivingPosition(spec, carLayout(spec));
  const pivot = new THREE.Object3D();
  const c = { type: 'car', speed: 5, heading: 0, position: pivot.position, chassisPivot: pivot, cockpit: { layout } };
  const m = { ...cm, getActiveEntity: () => c, keys: {} };
  const sys = new CameraSystem({ style: {}, addEventListener: noop }, m, new THREE.PerspectiveCamera(56, 16/9));
  const pos = new THREE.Vector3(), at = pos.clone(), ray = pos.clone();
  sys.setCameraPreset('pov', true);
  for (const hz of [30, 60, 120]) {
    let raw = 0, steady = 0, prev, prevRaw;
    for (let i = 0; i < 2 * hz; i++) {
      const wave = Math.sin(i * Math.PI * 10 / hz);
      c.position.set(0, .015 * wave, c.speed * i / hz);
      pivot.rotation.x = .014 * wave;
      sys.update(1/hz, elapsed += 1/hz);
      driverView(layout, pivot.matrixWorld, pos, at, sys.orbitYawOffset, sys.orbitPitchOffset, 0);
      const y = sys.camera.getWorldDirection(ray).y, base = at.sub(pos).normalize().y;
      if (i) { raw += Math.abs(base - prevRaw); steady += Math.abs(y - prev); }
      prev = y; prevRaw = base;
      assert(Math.abs(pos.z - sys.camera.position.z) < 1e-6 && Math.abs(pos.y - sys.camera.position.y) < .017);
    }
    assert(steady < raw * .4 && steady > 0, 'smooth out paving without eliminating feedback');
  }
  for (const test of [{ speed: 27 }, { speed: 4, airborne: true }, { airborne: false, treeJolt: .9 }]) {
    Object.assign(c, test);
    pivot.rotation.x += .08;
    sys.update(1/60, elapsed += 1/60);
    driverView(layout, pivot.matrixWorld, pos, at, sys.orbitYawOffset, sys.orbitPitchOffset, 0);
    assert(pos.distanceTo(sys.currentPos) < 1e-6 && at.distanceTo(sys.currentLookAt) < 1e-6);
  }
  sys.release();
}

cs.release();
console.log('Passed camera controls, jumps, landings, dog skydiving, BMX tricks, walking lens clearance and crash framing');
