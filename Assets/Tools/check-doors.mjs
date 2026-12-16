// node Assets/Tools/check-doors.mjs. Exercise the actual car shells,
// articulated player and first-person lens without starting the game.
import assert from 'node:assert/strict';
import './offline-scene.mjs';
const THREE = await import('three/webgpu');
const { ThirdPersonControllerManager } = await import('../../Web/js/controllers.js');
const { BODY_SPECS, buildCarGeometry } = await import('../../Web/js/cars.js');
const { outfitCar, driverMaterials } = await import('../../Web/js/cockpit.js');
const { doorLayout, openDoor } = await import('../../Web/js/car-door.js');
const { beginTransfer, advanceTransfer, poseTransfer, transferView } = await import('../../Web/js/door-transfer.js');
const { PersonRig, PERSON_BONES } = await import('../../Web/js/pedestrians.js');
const { groundHeight } = await import('../../Web/js/terrain.js');
globalThis.__menorahWatch?.unref();

const materials = driverMaterials();
const v = () => new THREE.Vector3();
function area(g) {
  const a = v(), b = v(), c = v(), pos = g.attributes.position, ix = g.index.array;
  let sum = 0;
  for (let i = 0; i < ix.length; i += 3) {
    a.fromBufferAttribute(pos, ix[i]);
    b.fromBufferAttribute(pos, ix[i + 1]);
    c.fromBufferAttribute(pos, ix[i + 2]);
    sum += b.sub(a).cross(c.sub(a)).length() * .5;
  }
  return sum;
}

function setup(spec) {
  const body = new THREE.Group();
  const car = { type: 'car', position: new THREE.Vector3(885, groundHeight(885, 222), 222),
    heading: 0, speed: 0, boxW: Math.max(...spec.halfWidth.map(k => k[1])), boxL: (spec.zFront - spec.zRear) / 2,
    mesh: new THREE.Group(), chassisPivot: body, cockpit: outfitCar(body, spec, materials) };
  car.mesh.position.copy(car.position);
  car.mesh.add(body);
  body.add(car.cockpit.panels.shell = new THREE.Mesh(buildCarGeometry(spec, false, true)));
  const person = { type: 'person', position: v(), heading: 0,
    rig: new PersonRig({ seed: 4.2, scale: 1, girth: 1.02, hair: .18 }) };
  const cm = Object.create(ThirdPersonControllerManager.prototype);
  return Object.assign(cm, { colliders: [], entities: { car, person }, keys: {} });
}

function checkCuts(car, door) {
  const cp = car.cockpit, p = cp.panels;
  const swing = openDoor(cp, door);
  swing(1);
  const frame = car.chassisPivot.children.at(-1);
  const hinge = frame.children[0], moving = hinge.children[0];
  assert.equal(hinge.rotation.y, -door.side);
  const sources = [p.shell, p.windows, p.cabin];
  if (door.mirror) sources.push(p.mirrors);
  for (const [i, mesh] of sources.entries()) {
    const rest = frame.children[i + 1], panel = moving.children[i];
    assert.ok(!mesh.visible && panel.material === mesh.material && rest.material === mesh.material);
    for (const part of [panel, rest]) {
      for (const attr of Object.values(part.geometry.attributes)) assert.ok(attr.array.every(Number.isFinite));
    }
    const ratio = (area(panel.geometry) + area(rest.geometry)) / area(mesh.geometry);
    assert.ok(Math.abs(1 - ratio) < 1e-6, 'No holes or double faces across the cut');
  }
  swing(0);
  assert.equal(swing, openDoor(cp, door), 'Reuse each split on a second opening');
  assert.ok(!frame.visible && sources.every(m => m.visible));
  return hinge;
}

let frames = 0, clearance = Infinity;
function checkMotion(cm, hinge, move) {
  const { car, person } = cm.entities, { door, cockpit } = move;
  const rig = person.rig, shape = cockpit.panels.shape, q = new THREE.Quaternion();
  const bone = (i, dy = 0) => {
    const a = v().copy(rig.bind[i]);
    a.y += dy;
    return a.applyQuaternion(q.fromArray(rig.pose, i * 8)).add(v().fromArray(rig.pose, i * 8 + 4)).sub(car.position);
  };
  const eye = v(), at = v();
  const count = Math.ceil(480 * move.span);
  let prior;
  for (let k = 0; k <= count; ++k) {
    move.t = k / count;
    poseTransfer(move, car, person);
    transferView(move, car, person, eye, at, 0, 0);
    assert.ok(rig.pose.every(Number.isFinite) && eye.distanceTo(at) > 35);
    const top = bone(PERSON_BONES.HEAD, .234), section = shape.cabin(top.z);
    if (Math.abs(top.x) < section.railX + .02) {
      const gap = shape.cabinTop(section, top.x) - top.y;
      assert.ok(gap > .03, [shape.spec.name, door.side, k, count, gap, 'clear the roof'].join(' '));
      clearance = Math.min(clearance, gap);
    }
    const { SHIN_L, SHIN_R, FOOT_L, FOOT_R } = PERSON_BONES;
    const legs = [bone(SHIN_L), bone(SHIN_R), bone(FOOT_L), bone(FOOT_R)];
    assert.ok(legs[0].distanceTo(legs[1]) > .115 && legs[2].distanceTo(legs[3]) > .115, 'Uncrossed stance');
    const a = hinge.rotation.y;
    const path = new THREE.Line3(new THREE.Vector3(door.x, 0, door.front),
      new THREE.Vector3(door.x - door.width * Math.sin(a), 0, door.front - door.width * Math.cos(a)));
    for (const knee of legs.slice(0, 2)) {
      if (knee.y < door.base - .07) continue;
      const flat = knee.clone().setY(0);
      assert.ok(path.closestPointToPoint(flat, true, v()).distanceTo(flat) > .11, 'Knee clear of the door');
    }
    const joints = [top, ...legs, eye.clone()];
    if (prior) for (let j = 0; j < joints.length; ++j) assert.ok(joints[j].distanceTo(prior[j]) < .035, 'Continuous trajectory');
    prior = joints;
    frames++;
  }
}

function cycle(cm, p, car, hz, reverse) {
  let latches = 0;
  cm.onDoorShut = () => latches++;
  let move = beginTransfer(cm, car, p, true);
  for (let n = 0; move && n < hz * 3; n++) {
    if (reverse && n === Math.floor((.39 + move.cross / .87) * hz)) {
      assert.equal(beginTransfer(cm, car, p, false, move), move);
      assert.ok(!move.out);
    }
    move = advanceTransfer(cm, move, 1 / hz);
    if (move) poseTransfer(move, car, p);
  }
  assert.equal(move, null);
  assert.equal(latches, 1, 'One sound when the door closes');
  assert.ok(car.cockpit.panels.shell.visible);
}

for (const [kind, spec] of Object.entries(BODY_SPECS)) {
  const cm = setup(spec), { car, person: p } = cm.entities;
  for (const side of [1, -1]) {
    const door = doorLayout(car.cockpit, side), hinge = checkCuts(car, door);
    const pos = cm.carExit(car);
    p.heading = 0;
    p.position.set(car.position.x + side * (pos.x - car.position.x), pos.y, pos.z);
    const move = beginTransfer(cm, car, p, true);
    assert.equal(move?.door.side, side, kind);
    checkMotion(cm, hinge, move);
    for (const hz of [24, 60, 120]) {
      cycle(cm, p, car, hz, false);
      cycle(cm, p, car, hz, true);
    }
    p.heading = -side * 1.56;
    p.position.z = car.position.z + door.front - .134;
    const near = beginTransfer(cm, car, p, false);
    assert.ok(near?.walk, 'Step back when starting inside the arc');
    checkMotion(cm, hinge, near);
    cm.doorMove = near;
    const back = cm.carExit(car);
    assert.ok(Math.hypot(back.x - p.position.x, back.z - p.position.z) < .01 && back.heading === p.heading,
      'A second press during entry goes back to the same side');
    near.t = (near.cross + .45) / near.span;
    poseTransfer(near, car, p);
    assert.ok(!car.cockpit.panels.shell.visible);
    car.airborne = true;
    cm.doorMove = advanceTransfer(cm, near, .016);
    assert.equal(cm.doorMove, null);
    assert.ok(car.cockpit.panels.shell.visible);
    car.airborne = false;
    // Pull away early. Controls take effect immediately, with no
    // second latch sound when the interrupted transfer ends.
    let shut = 0;
    cm.onDoorShut = () => shut++;
    let early = beginTransfer(cm, car, p, false);
    cm.keys.forward = true;
    for (let n = 0; early && n < 20; ++n) {
      early = advanceTransfer(cm, early, 1 / 60);
      if (early) poseTransfer(early, car, p);
    }
    cm.keys.forward = false;
    assert.ok(!early && shut === 1 && car.cockpit.panels.shell.visible);
    near.t = (near.cross + .45) / near.span;
    cm.doorMove = near;
    poseTransfer(near, car, p);
    cm.finishDoor();
    assert.ok(!cm.doorMove && car.cockpit.panels.shell.visible);
  }
  car.speed = 14;
  assert.equal(beginTransfer(cm, car, p, true), null, 'Keep the moving bailout');
  car.speed = 0;
  // The usual standing spot is empty but a thin post lies inside
  // the arc of the front edge. Prefer the clear passenger door.
  const left = doorLayout(car.cockpit, 1);
  const x = 885 + left.x + .336, z = 222 + left.front - .31;
  const post = { minX: x - .045, maxX: x + .045, minZ: z - .045, maxZ: z + .045, minY: -1, maxY: 3 };
  cm.colliders.push(post);
  cm.refreshCollider(post);
  assert.equal(cm.doorClearance(car, left), 0);
  assert.equal(cm.carExit(car).side, -1);
  post.maxY = -1;
  assert.equal(cm.carExit(car).side, 1);
  const wall = { minX: 885 + car.boxW + .2, maxX: 885 + car.boxW + .24, minZ: 220, maxZ: 224, minY: -1, maxY: 3 };
  cm.colliders.push(wall);
  cm.refreshCollider(wall);
  assert.equal(cm.doorClearance(car, doorLayout(car.cockpit, 1)), 0, 'No swing through a thin wall');
  assert.equal(cm.carExit(car).side, -1, 'Leave through the passenger side');
}
console.log('Passed both doors of', Object.keys(BODY_SPECS).length, 'bodies,', frames,
  'poses, minimum crown clearance', Math.round(clearance * 1000), 'mm, reversals and latches at 24/60/120 Hz');
