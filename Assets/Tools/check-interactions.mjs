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
    // Each hit queries the same boxes from a fresh manager, which
    // has to see the pole, in either direction.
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

// A small driver and a stationary car, using the real change of mode,
// contact tests, deck query and the same peek used for the on-screen hint.
function stopped(colliders = [], parking = null) {
  const cm = manager(colliders);
  const { car } = cm.entities;
  car.wheels = [];
  car.position.set(885, groundHeight(885, 222), 222);
  cm.entities.person = { type: 'person', riding: 'car', heading: 0, position: new THREE.Vector3(), mesh: new THREE.Group(),
    rig: { reset() {} }, crowd: { begin() {}, add() {}, end() {} } };
  for (const mode of ['kayak', 'helicopter', 'cyclist']) {
    cm.entities[mode] = { type: mode, ripples: [], position: new THREE.Vector3(860, 0, 204), heading: 0 };
  }
  cm.parking = parking;
  return cm;
}

// Argo's land destination is on the path inside the bank blend. Only
// watercraft should move off it. Clear saved positions stay where picked.
{
  const { TELEPORT_LOCATIONS } = await import('../../Web/js/city-config.js');
  const { CASCADE_START, CASCADE_WAVES, cascadePutIn, onWeirRocks } = await import('../../Web/js/cascades.js');
  const cm = stopped(), boat = cm.entities.kayak;
  boat.mesh = new THREE.Group();
  Object.assign(cm, { _pressedCodes: new Set(), keys: {}, activeMode: 'kayak' });
  const { x, z, heading } = TELEPORT_LOCATIONS.cascades;
  assert.deepEqual(cm.teleportActiveTo(x, z, heading), { x: 380, z: -1228.5 });
  assert.equal(boat.heading, Math.PI / 2);
  assert.equal(TELEPORT_LOCATIONS.cascades.z, z);
  assert.deepEqual(cascadePutIn(380, -1225, -.5), { x: 380, z: -1225, heading: -.5 });
  assert.deepEqual(cascadePutIn(CASCADE_START.x, CASCADE_START.z, CASCADE_START.heading), CASCADE_START);
  assert.equal(cascadePutIn(0, 0, 0), null);
  for (const w of CASCADE_WAVES) for (const lateral of [-13, -5, 0, 5, 13]) for (const offset of [-1.6, 0, 1.6]) {
    const p = cascadePutIn(w.x - lateral * w.tz + offset * w.tx, w.z + lateral * w.tx + offset * w.tz, Math.atan2(w.tx, w.tz));
    if (!p) continue; // outside the channel on a bend
    for (const d of [-1.55, 0, 1.55]) {
      assert(!onWeirRocks(p.x + d * Math.sin(p.heading), p.z + d * Math.cos(p.heading)), 'stranded hull at a weir');
    }
  }
}

function vehicleAccess() {
  const wall = (x, z, w, l) => ({ minX: 885 + x - w, maxX: 885 + x + w, minZ: 222 + z - l, maxZ: 222 + z + l,
    minY: -1, maxY: 2.6, solid: true });
  const left = wall(1, 0, .02, 4), right = wall(-1, 0, .02, 4);
  const normal = stopped(), car = normal.entities.car;
  car.cockpit = { seat: { position: { z: -.18 } } };
  const door = normal.enterOrExit();
  assert.equal(door.exit.side, 1);
  assert.equal(door.exit.along, -.18);
  normal.setMode(door.mode, door.exit);
  const p = normal.entities.person;
  assert.ok(p.position.x > car.position.x + car.boxW + .5 && p.grounded && car.leftEmpty);
  assert.equal(normal.enterOrExit(null, null, true).mode, 'car');
  assert.ok(!p.riding && car.leftEmpty, 'A hint must not board the car');
  car.position.y += 3.4;
  assert.equal(normal.enterOrExit(), null, 'Same map location, different floor');
  assert.equal(stopped([left]).enterOrExit().exit.side, -1, 'A thin wall between two clear points');
  const aisle = stopped([left, right]);
  aisle.entities.car.trailer = { placed: true, yaw: 0, body: { position: new THREE.Vector3(885, 0, 217) },
    spec: { halfW: 1.05, halfL: 2.5 } };
  assert.ok(aisle.enterOrExit().exit.along > 2.8, 'Walk forward when the trailer fills the rear aisle');
  const enclosed = stopped([left, right, wall(0, 2.4, 2, .03), wall(0, -2.4, 2, .03)]);
  enclosed.entities.car.speed = 1;
  let notice = 0;
  enclosed.onExitBlocked = () => notice++;
  assert.equal(enclosed.enterOrExit(), null);
  assert.ok(notice === 1 && enclosed.entities.person.riding === 'car' && enclosed.entities.car.speed === 1);
  enclosed.entities.car.speed = 20;
  assert.equal(enclosed.enterOrExit().jump, 'thrown', 'Keep the moving bailout');
  const roof = stopped([{ ...wall(0, 0, 6, 6), maxY: 8 }]);
  roof.entities.car.position.y = 8;
  assert.equal(roof.enterOrExit().exit.y, 8);
  const parked = wall(0, 0, .9, 2);
  const other = stopped([parked]);
  const here = new THREE.Vector3(886.6, 0, 222);
  assert.ok(!other.clearAccess(here, 885, 0, 222) && other.clearAccess(here, 885, 0, 222, parked));
  console.log('Passed blocked doors, trailer, roof, re-entry, peek and moving bailout');
}

async function deckExits() {
  const { buildParkingStructures } = await import('../../Web/js/parking-structures.js');
  const garage = await buildParkingStructures(new THREE.Group());
  const cm = stopped(garage.colliders, garage);
  const { car, person } = cm.entities;
  let count = 0;
  for (const stall of garage.stalls) {
    if (!stall.deck) continue;
    car.position.set(stall.x, groundHeight(stall.x, stall.z) + stall.y, stall.z);
    car.heading = stall.yaw;
    // Deliberately leave the walking entity on the street below.
    person.position.set(stall.x, car.position.y - stall.y, stall.z);
    const choice = cm.enterOrExit();
    assert.ok(choice?.exit, 'Room beside the car or at the end of the row');
    cm.setMode(choice.mode, choice.exit);
    assert.ok(Math.abs(person.position.y - car.position.y) < 1.21, 'Stay on the right floor');
    assert.equal(cm.enterOrExit().mode, 'car');
    cm.setMode('car');
    count++;
  }
  assert.ok(count > 0);
  console.log('Passed ' + count + ' upper-deck exits and returns');
}

async function trafficChoice() {
  const { createTrafficSystem } = await import('../../Web/js/traffic.js');
  const traffic = createTrafficSystem(new THREE.Group(), [], [], []);
  for (const v of traffic.cars) v.edge = null;
  const [behind, ahead, above] = traffic.cars;
  Object.assign(behind, { x: 883, z: 224, ay: 0, edge: {} });
  Object.assign(ahead, { x: 883, z: 228.6, ay: 0, edge: {} });
  Object.assign(above, { x: 883, z: 226.6, ay: 6.2, edge: {} });
  const cm = stopped();
  cm.setMode('person');
  cm.entities.person.position.set(883, .2, 226);
  const hint = cm.enterOrExit(null, traffic, true);
  assert.ok(hint.moving === ahead);
  const choice = cm.enterOrExit(null, traffic);
  assert.ok(choice.moving === ahead);
  const taken = traffic.takeCar(883, 226, 5, null, choice.moving);
  assert.ok(taken.z === ahead.z && !ahead.edge && behind.edge && above.edge);
  assert.equal(traffic.takeCar(883, 226, 5, null, choice.moving), null);
  console.log('Passed traffic selection by floor and facing');
}

vehicleAccess();
await deckExits();
await trafficChoice();

const { buildPosts, equipmentBox, raisedBars } = await import('../../Web/js/sports-posts.js');
const { buildCourtNets } = await import('../../Web/js/court-nets.js');

function courtImpact() {
  const scene = new THREE.Group();
  // Put the post at the Big House, where general survey obstacles are
  // ignored, with a field wall behind it. Use a second flat pitch.
  const post = (profile, x, z, surface) =>
    buildPosts(scene, profile, [{ x, z, yaw: Math.PI, lift: .18 }], surface)[0];
  const goal = post('stadium', -29.7, 1472.8, (x, z) => z > 1476.8 ? 1.4 : 0);
  const school = post('school', 25, 50);
  const board = post('basketball', 40, -50);
  const cloth = buildCourtNets(scene, [0, 14].map(d => ({ x: d, z: 0, ux: .6, uz: .8,
    half: 6.385, edge: 1.07, mid: .914, low: .04, lift: .25 })));
  setupSceneCulling(scene, [scene], true);
  gpuOnly(scene);
  releaseUploaded({ backend: { data: { get: () => ({ buffer: {} }) } } });
  const hit = (box, speed, x, z, heading = 0) => {
    const cm = manager([box]), car = cm.entities.car;
    const kd = cm.knockdowns = createKnockdowns();
    cm.feelHit = () => {};
    car.speed = speed;
    car.heading = heading;
    car.position.set(x, box.knock.g, z);
    cm.resolveHorizontalCollision(car.position, 1.35, car);
    return { car, kd };
  };
  const settle = kd => {
    for (let frame = 0; kd.falling && frame < 200; frame++) kd.update(1 / 60);
    assert.equal(kd.falling, 0);
  };
  for (const o of [goal, school, board]) {
    const box = equipmentBox(o), item = box.knock;
    const at = o.z - 2.3 - o.trunk + .025;
    assert.equal(hit(box, 18, o.x + 1.6, at).car.speed, 18, 'Free to pass under the crossbar or board');
    assert.ok(hit(box, 4, o.x, at).car.speed < .01);
    assert.ok(!item.down, 'A nudge meets a standing post');
    const { car, kd } = hit(box, 17, o.x, at);
    assert.ok(item.down && !item.log.clear && car.pitchVel > 0);
    kd.update(.06);
    assert.ok(item.angle > 0 && item.angle < item.rest && !item.log.clear);
    settle(kd);
    assert.ok(item.landed && item.log.clear && item.log.bars.every(b => b.clear));
    const [base, i, arm, j, top, k] = item.parts;
    const point = (mesh, id, y, z) => {
      const [drawn, index] = mesh.userData.movedTo?.[id] ?? [mesh, id];
      const m = new THREE.Matrix4();
      drawn.getMatrixAt(index, m);
      return new THREE.Vector3(0, y, z).applyMatrix4(m);
    };
    const [link, cross] = item.log.bars;
    assert.ok(point(base, i, o.frame.h, 0).distanceTo(link.points[0]) < .001);
    assert.ok(point(arm, j, o.frame.y - o.frame.h, o.frame.z).distanceTo(link.points[1]) < .001);
    const end = point(top, k, 0, 0);
    assert.ok(end.distanceTo(link.points[1]) < .001);
    assert.ok(end.distanceTo(cross.points[0].clone().lerp(cross.points[1], .5)) < .001);
    if (o === goal) {
      const blockers = raisedBars(item);
      assert.ok(blockers.length && blockers.every(c => c.obb.hx < .2), 'The wall props up individual rails');
    } else assert.equal(raisedBars(item).length, 0);
  }

  const box = equipmentBox(cloth[0]), net = box.knock;
  const heading = Math.atan2(net.ux, net.uz);
  const position = net.geometry.attributes.position;
  const original = position.array.slice();
  const offset = cloth[1].first * 3;
  assert.equal(hit(box, 9, -1.38 + .8 * 7.5, -1.84 - .6 * 7.5, heading).car.speed, 9);
  const { car, kd } = hit(box, 9, -1.38, -1.84, heading);
  assert.ok(net.down && car.speed > 8 && car.speed < 9);
  kd.update(.04);
  assert.ok(position.getZ(net.first + 21) > .1, 'Net bows away from the impact');
  assert.ok(position.getY(net.first + 21) < position.getY(net.first + 1));
  settle(kd);
  assert.ok(net.landed);
  for (let i = 0; i < cloth[1].first; i++) assert.ok(position.getY(i) < net.lift + .08);
  assert.deepEqual(position.array.slice(offset), original.slice(offset), 'Neighbouring court untouched');
  assert.equal(hit(box, 9, -1.38, -1.84, heading).car.speed, 9, 'No invisible barrier');
  console.log('Passed goalpost, backboard, wall support and yielding court net');
}

courtImpact();

async function cockpitControls() {
  const { BODY_SPECS } = await import('../../Web/js/cars.js');
  const { driverMaterials, outfitCar } = await import('../../Web/js/cockpit.js');
  const kit = driverMaterials();
  for (const spec of new Set(Object.values(BODY_SPECS))) {
    const pivot = new THREE.Group();
    const cab = outfitCar(pivot, spec, kit);
    const car = { speed: 9, steerAngle: .14 };
    const lever = pivot.getObjectByName('Handbrake');
    const down = lever.rotation.x;
    assert.equal(kit.parking.value, 0);
    cab.update(car, 1 / 60, true, false, 1);
    const power = kit.motion.value.z;
    cab.update(car, 1 / 60, true, true);
    assert.equal(kit.parking.value, 1);
    assert.equal(lever.rotation.x, down, 'Lamp responds before the hand reaches the lever');
    for (let i = 0; i < 30; i++) cab.update(car, 1 / 60, true, false, -1);
    assert.equal(kit.parking.value, 0);
    assert.ok(lever.rotation.x < down, 'A tap still finishes the pull');
    if (cab.layout.electric) assert.ok(power > .99 && kit.motion.value.z < .01);
    else assert.equal(kit.motion.value.z, cab.reading.rpm / 8000);
    car.steerAngle = -.31;
    for (let i = 0; i < 30; i++) cab.update(car, 1 / 60, true, false, -1);
    assert.equal(lever.rotation.x, down);
    assert.equal(cab.driver().open, 0);
    assert.equal(cab.driver().reach, 0);
    cab.update(car, 1 / 60, false, true);
    assert.equal(kit.parking.value, 0);
    assert.equal(kit.motion.value.w, 0);
  }
  console.log('Passed live cockpit controls and driver reset across vehicle swaps');
}

await cockpitControls();

// The facade across the street from the Veterans skatepark. A BMX hop
// into it used to leave the fallen player several metres inside.
{
  const { PersonRig } = await import('../../Web/js/pedestrians.js');
  const outline = [[-2538, -619], [-2519, -672.5], [-2504.5, -667], [-2502.5, -672], [-2489.5, -667.5], [-2511, -609]];
  const wall = { minX: -2538, maxX: -2489.5, minZ: -672.5, maxZ: -609, minY: 52, maxY: 62.37,
    polygon: { holes: [], outer: outline.map(([x, z]) => ({ x, z })) } };
  const cm = manager([wall]);
  const floor = () => 52.8;
  for (const hz of [25, 60, 120]) for (const speed of [8, 23, 52]) {
    const rig = new PersonRig({ scale: 1, seed: 4.2 });
    rig.reset(-2518, -606.5, 2.52, floor, cm);
    rig.startRagdoll(speed * .45, 3.6, -speed * .91, .5, 4);
    let done = false, nearest = Infinity;
    while (!done && rig.rag.time < 5) {
      done = rig.stepRagdoll(1 / hz, floor, cm, true, .4);
      const p = rig.rag.p;
      for (let k = 0; k < p.length; k += 3) {
        const gap = (27 * (p[k + 2] + 609) - 10 * (p[k] + 2511)) / Math.hypot(27, 10);
        assert.ok(gap >= (k ? .04 : .479), 'joint stays outside and leaves standing room at the hips');
        if (!k) nearest = Math.min(nearest, gap);
      }
    }
    assert.ok(nearest < .51 && rig.x > -2517, 'hit the wall and slide along it');
    assert.ok(done, 'come to rest without waiting for the timeout');
  }
  cm._personStanding = new Set([wall]);
  assert.equal(cm.ragdollWalls(-2516, -611), null, 'the roof underfoot is not a wall');
}
