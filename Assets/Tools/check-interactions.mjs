// node Assets/Tools/check-interactions.mjs (Node 22.15+). Exercise
// the actual collision paths using the bundled city data, without a GPU.
import assert from 'node:assert/strict';
import './offline-scene.mjs';
const THREE = await import('three/webgpu');
const { ThirdPersonControllerManager } = await import('../../Web/js/controllers.js');
const { createKnockdowns } = await import('../../Web/js/knockdowns.js');
const { buildUtilityPoles } = await import('../../Web/js/utility-poles.js');
const { fallingLog, poseLog, rideLogs } = await import('../../Web/js/tree-contact.js');
const { groundHeight } = await import('../../Web/js/terrain.js');
const { blockLift } = await import('../../Web/js/wheel-support.js');
const { setupSceneCulling } = await import('../../Web/js/scene-culling.js');
const { gpuOnly, releaseUploaded } = await import('../../Web/js/gpu-only.js');
globalThis.__menorahWatch?.unref();

function manager(colliders) {
  const car = { type: 'car', position: new THREE.Vector3(), heading: 0, speed: 0, boxW: .94, boxL: 2.3,
    vx: 0, vz: 0, angularVel: 0, drive: { mass: 1500 }, mesh: new THREE.Group(), chassisPivot: new THREE.Group() };
  const cm = Object.create(ThirdPersonControllerManager.prototype);
  return Object.assign(cm, { entities: { car }, colliders, activeMode: 'car' });
}

function utilityImpact() {
  const scene = new THREE.Group();
  const { obstacles } = buildUtilityPoles(scene);
  // Reproduce the real split into cells and disposal of uploaded
  // geometry. Contact still needs the transformer's vertex positions.
  setupSceneCulling(scene, [scene], true);
  gpuOnly(scene);
  assert.ok(releaseUploaded({ backend: { data: { get: () => ({ buffer: {} }) } } }) > 0);
  function rendered(mesh, i) {
    const [chunk, id] = mesh.userData.movedTo?.[i] ?? [mesh, i];
    chunk.getMatrixAt(id, m);
  }
  const o = obstacles.find(t => t.transformer && Math.hypot(t.x, t.z) < 650 && t.lines().length);
  assert.ok(o, 'A pole with a transformer and wires');
  assert.ok(o.parts.at(-2).geometry.attributes.position.array.length);
  const g = groundHeight(o.x, o.z);
  const pole = { ...o, g, down: false };
  for (const yaw of [0, 1.7, Math.PI, -1.23]) {
    const t = { ...o, x: 0, z: 0, g: 0, dx: 0, dz: 1, yaw, landed: true };
    const verge = (x, z) => .05 * x + .03 * z + (z < 6 ? .15 : 0);
    const log = t.log = fallingLog(t, verge);
    assert.ok(!log.propped);
    t.angle = t.rest = log.rest;
    const turn = new THREE.Matrix4().makeRotationX(t.angle).multiply(new THREE.Matrix4().makeRotationY(log.twist));
    poseLog(t, turn.setPosition(0, log.rise * Math.sin(t.angle) ** 2, 0));
    for (const p of [...log.points, ...log.arm.points]) assert.ok(p.y - p.r >= verge(p.x, p.z) - .022);
    const [a, b] = log.arm.points;
    assert.ok(Math.abs(a.y - b.y - (a.x - b.x) * .05) < .002);
    assert.ok(fallingLog(t, (x, z) => z > 3 && z < 8 ? -.8 : 0).propped);
  }
  const box = { minX: o.x - o.r, maxX: o.x + o.r, minZ: o.z - o.r, maxZ: o.z + o.r,
    minY: g - 1, maxY: g + 6, thin: true, knock: pole };
  let fallen = 0, lying = 0, loose = null;
  const kd = createKnockdowns({ onFall() { fallen++; }, onLie() { lying++; }, onRest(it) { loose = it; } });
  function hit(speed) {
    // A second player queries the same boxes on the same frame.
    // Each fresh manager has to see the pole, in either direction.
    const cm = manager([box]), car = cm.entities.car;
    cm.knockdowns = kd;
    let kicks = 0;
    cm.feelHit = strength => { if (strength > 5) kicks++; };
    car.speed = speed;
    car.position.set(o.x + .57, g, o.z - Math.sign(speed) * (car.boxL + .08));
    cm.resolveHorizontalCollision(car.position, 1.35, car);
    assert.ok(Math.abs(Math.abs(car.position.z - o.z) - car.boxL - o.trunk) < 1e-6);
    assert.equal(kicks, 1);
    assert.ok(car.pitchVel * Math.sign(speed) > 0 && car.rollVel > 0);
    return car;
  }
  assert.ok(hit(11).speed < 1 && hit(-11).speed > -1);
  assert.equal(pole.down, false);
  const car = hit(18);
  assert.equal(fallen, 1);
  assert.ok(pole.down && !pole.log.clear && box.maxY > g);
  assert.ok(car.speed >= 0 && car.speed < 2, 'The bumper must wait for the shaft');
  assert.equal(kd.hit(box, 18, 1500, 0, 1), null);

  const m = new THREE.Matrix4();
  const point = (x, y, z) => new THREE.Vector3(x, y, z).applyMatrix4(m);
  for (let n = 0; kd.falling && n < 300; n++) {
    kd.update(1 / 60);
    rendered(pole.parts[0], pole.parts[1]);
    assert.ok(point(0, o.height, 0).distanceTo(pole.log.points.at(-1)) < .001);
    assert.ok(point(1.2, 9.6, 0).distanceTo(pole.log.arm.points[1]) < .001);
  }
  assert.equal(kd.falling, 0);
  assert.equal(lying, 1);
  assert.ok(pole.landed && pole.log.clear && pole.log.arm.clear);
  const [l, r] = pole.log.arm.points;
  assert.ok(Math.abs(l.y - r.y) < .001);
  const set = { x: .8, z: 1.4, centerZ: 0, radius: .325, ground: new Float64Array(4) };
  const cross = (x, z) => {
    car.position.set(x, g, z);
    set.ground.fill(l.y - .08);
    return rideLogs(car, set, [pole.log, pole.log.arm]);
  };
  assert.equal(cross(o.x, o.z + 3), 0, 'The shaft fits between the tyres');
  assert.equal(cross(o.x, l.z - set.z), 3, 'Both front tyres reach the crossarm');
  assert.equal(cross(o.x, l.z - set.z), 0, 'No repeated thump at rest');
  assert.equal(cross(o.x, l.z + set.z), 12, 'Rear tyres follow');

  assert.equal(loose.kind, 'transformer');
  assert.equal(loose.box.knock, loose);
  assert.ok(loose.x < o.x - 1.3, 'Loose can rolls away from the offset strike');
  const [mesh, i] = loose.parts;
  rendered(mesh, i);
  const p = mesh.geometry.attributes.position;
  let low = Infinity;
  for (let j = 0; j < p.count; j++) low = Math.min(low, point(p.getX(j), p.getY(j), p.getZ(j)).y);
  assert.ok(Math.abs(low - groundHeight(loose.x, loose.z) - blockLift(loose.x, loose.z)) < .002);
  assert.ok(kd.hit(loose.box, 8, 1500, 0, 1).keep < 1);
  for (let n = 0; kd.falling && n < 300; n++) kd.update(1 / 60);
  assert.ok(!loose.down && loose.box.maxY > loose.g);
  console.log('Passed pole impact, tyre contact, crossarm and loose transformer');
}

utilityImpact();
