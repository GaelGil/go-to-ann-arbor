// node Assets/Tools/check-motorcycles.mjs
// Run the player's real vehicle controller on level, clear pavement.
import assert from 'node:assert/strict';
import './offline-scene.mjs';
const THREE = await import('three/webgpu');
const { ThirdPersonControllerManager } = await import('../../Web/js/controllers.js');
const { MOTO_SPECS, motoRiderPose } = await import('../../Web/js/motorcycles.js');
const { setRoadWeather } = await import('../../Web/js/road-feel.js');
globalThis.__menorahWatch?.unref();

function track(kind) {
  const cm = Object.assign(Object.create(ThirdPersonControllerManager.prototype), {
    entities: {}, scene: new THREE.Group(), activeMode: 'car', keys: {}, carLook: { kind, hex: 0xe62239 },
    nearColliders: () => [], resolveHorizontalCollision() {}, getGroundHeight: () => 0,
    carRoof: () => -Infinity, onTrailerRamp: () => false, rampTop: () => -Infinity,
    feelShove() {}, feelRoad() {}, isPointOnSidewalk: () => false
  });
  const c = cm.entities.car = cm.createBikeEntity(cm.carLook, new THREE.Group());
  function reset(speed = 0) {
    cm.stopCar(c);
    c.position.set(1000, 0, 2200);
    c.speed = speed; c.heading = c.vy = c.skid = 0; c.airborne = false;
    if (c.nos) c.nos.left = 1;
    cm.keys = {};
  }
  const run = (seconds, keys, hz = 60) => {
    cm.keys = keys;
    for (let i = 0; i < Math.round(seconds * hz); i++) cm.updateCar(1 / hz);
  };
  reset();
  return { cm, c, reset, run };
}

for (const [kind, spec] of Object.entries(MOTO_SPECS)) {
  const { cm, c, reset, run } = track(kind);
  if (spec.quiet) {
    assert(!c.nos);
    continue;
  }
  assert.notEqual(c.riderPose, motoRiderPose(kind), kind + ' cannot move another rider');
  assert.notEqual(c.riderPose.shoulder, motoRiderPose(kind).shoulder);
  const mph = speed => speed * 2.237;
  let rollUp = 0;
  for (const hz of [24, 30, 60, 120]) {
    reset();
    const before = c.thumps || 0;
    run(1.5, { forward: true, up: true }, hz);
    const lift = c.wheelie;
    assert(lift > .27 && lift < .7, kind + ' pulls up from a standing start');
    assert(!c.airborne && c.speed > 5);
    c.chassisPivot.updateMatrixWorld();
    const rear = c.wheels[1].steerPivot.getWorldPosition(new THREE.Vector3());
    assert(Math.abs(rear.y - spec.rr) < .05, kind + ' rear tire stays on the road');
    assert(!rollUp || Math.abs(rollUp - lift) < .025);
    rollUp = lift;
    run(.75, { forward: true }, hz);
    assert.equal(c.wheelie, 0);
    assert.equal(c.thumps, before + 1, kind + ' lands once');
    run(.85, { forward: true, up: true }, hz);
    run(.7, { backward: true, up: true }, hz);
    assert.equal(c.wheelie, 0, kind + ' brake brings the front down');
    cm.stopCar();
    assert.equal(c.wheelieShown, 0);
    assert.equal(c.chassisPivot.position.y, 0);
    assert.equal(c.chassisPivot.rotation.x, 0);
  }
  // Space / A alone rides off and pulls the front up once it's rolling
  reset();
  run(.6, { up: true });
  assert(c.speed > 1, 'Space alone rides off');
  run(.8, { up: true });
  assert(c.wheelie > .05, 'Space alone pulls a wheelie');
  reset();
  run(2, { forward: true });
  const launch = mph(c.speed);
  reset(16);
  run(.7, { forward: 1, left: 1 });
  const slip = Math.hypot(c.vx, c.vz);
  assert(slip < 1.75 && c.speed > 16 && c.heading > .42, kind + ' tracks a bend');
  assert(c.chassisPivot.rotation.z < -.25, kind + ' banks left');
  reset(5);
  run(.4, { left: 1 });
  assert(c.heading < .8 && c.speed > 3, kind + ' stays controllable in a tight turn');
  reset(20);
  run(.5, { backward: 1, left: .3 });
  assert(c.speed < 16 && Math.hypot(c.vx, c.vz) < 1, kind + ' brakes in line');
  reset();
  setRoadWeather({ kind: 'snow' });
  run(2, { forward: true });
  assert(c.speed > 0 && mph(c.speed) < launch, kind + ' still feels slush');
  setRoadWeather(null);
  console.log(kind, Math.round(launch) + ' mph in 2 s, wheelie ' + Math.round(rollUp * 180 / Math.PI) + ' degrees');
}

// The bottle is separate from a wheelie. An empty bottle must not
// repeatedly open for a frame while the rider keeps the button down.
{
  const { c, reset, run } = track('superbike');
  const gas = { forward: 1 }, boost = { ...gas, boost: 1 };
  assert.equal(c.nosFlames.children.length, 4); // two jets plus each pipe's backfire
  for (const hz of [24, 30, 60, 120]) {
    reset();
    run(1.8, gas, hz);
    const stock = c.speed;
    reset();
    run(.5, { boost: 1 }, hz);
    assert.equal(c.nos.left, 1);
    run(1.8, boost, hz);
    assert(c.speed * 2.237 > 60 && c.speed > stock * 1.27 && !c.wheelie);
    assert(c.nos.left > .55 && c.nos.left < .62 && c.nos.wanted);
    assert(c.nosFlames.children.slice(0, 2).every(m => m.visible));
    run(.15, { ...boost, backward: 1 }, hz);
    assert(!c.nos.wanted && c.nos.left > .55, 'braking shuts off the bottle');
    run(4.5, boost, hz);
    assert(c.nos.empty && !c.nos.on && !c.nos.wanted);
    const recovered = c.nos.left;
    run(.5, boost, hz);
    assert(c.nos.left > recovered && !c.nos.wanted);
    run(.15, gas, hz);
    run(.2, boost, hz);
    assert(c.nos.wanted);
    run(.4, gas, hz);
    reset();
    run(1.15, { ...boost, up: 1 }, hz);
    assert(c.wheelie > .25 && c.nos.on > .8);
    reset();
    c.nos.left = .01;
    c.nos.pump = true;
    const vents = c.nos.vented || 0;
    run(1.2, {}, hz);
    assert.equal(c.nos.left, 1);
    assert.equal(c.nos.vented, vents + 1);
    c.nos.pump = false;
  }
}

{
  const { BIKE_RATIOS, BIKE_IDLE, CAR_RATIOS, carRatios, newGearState, shiftGear, engineRPM } = await import('../../Web/js/gearbox.js');
  for (const kind of ['sportbike', 'superbike']) assert.equal(carRatios(kind), BIKE_RATIOS);
  assert.equal(carRatios('sedan'), CAR_RATIOS);
  const box = newGearState();
  let shifts = 0;
  for (let i = 0; i <= 100; i++) {
    if (shiftGear(box, i, 1, i / 10, i === 0, BIKE_RATIOS)) shifts++;
    const rpm = engineRPM(box, i, 1, BIKE_RATIOS, BIKE_IDLE);
    assert(rpm >= BIKE_IDLE && rpm <= 13200);
    if (i >= 20) assert(rpm > 7100);
  }
  assert.equal(shifts, 5);
  shiftGear(box, 0, 0, 10.1, false, BIKE_RATIOS);
  assert.equal(engineRPM(box, 0, 0, BIKE_RATIOS, BIKE_IDLE), BIKE_IDLE);
}

// The stunt rig must carry the rider and both wheels without turning the
// collision body. A tap is a full hop, holding it is still only one hop.
{
  const { PersonRig, PERSON_BONES: B } = await import('../../Web/js/pedestrians.js');
  const rig = new PersonRig({ seed: 4.2, scale: 1, girth: 1.02, hair: .18 });
  const { cm, c, reset, run } = track('bmx');
  const b = c.bmx;
  assert(!c.nos && !c.gears);
  cm.reportCollision = () => assert.fail('A clean BMX landing triggered a crash');
  function checkGrip() {
    c.mesh.position.copy(c.position);
    c.mesh.rotation.set(-c.airPitch || 0, c.heading, 0, 'YXZ');
    rig.ride(b.frame, Math.PI / 2, b.stance);
    assert(rig.pose.every(Number.isFinite));
    for (const [bone, side] of [[B.GRIP_R, -1], [B.GRIP_L, 1]]) {
      const hand = rig.bind[bone].clone().applyQuaternion(new THREE.Quaternion().fromArray(rig.pose, bone * 8))
        .add(new THREE.Vector3().fromArray(rig.pose, bone * 8 + 4));
      const miss = b.frame.worldToLocal(hand).distanceTo(b.stance.bars.clone().setX(b.stance.gripHalf * side));
      assert(miss < .015, 'Hand off the bar by ' + miss + ' m');
    }
  }
  for (const hz of [24, 30, 60, 120]) {
    for (const [label, input, spin, table] of [
      ['Bunny hop', { up: 1 }, 0, false], ['360', { left: 1, up: 1 }, 1, false],
      ['Tabletop', { boost: 1 }, 0, true], ['360 tabletop', { right: 1, boost: 1 }, -1, true]
    ]) {
      reset(7);
      const hits = c.thumps || 0;
      let peak = 0, yaw = 0, roll = 0;
      for (let i = 0; i < 1.4 * hz; i++) {
        cm.keys = i === 0 || !spin ? input : {};
        cm.updateCar(1 / hz);
        peak = Math.max(c.position.y, peak);
        yaw = Math.max(yaw, spin * b.pivot.rotation.y);
        roll = Math.max(roll, Math.abs(b.pivot.rotation.z));
        if (c.airborne) checkGrip();
      }
      assert(peak > .87 && peak < .93 && !c.airborne);
      assert.equal(c.thumps, hits + 1);
      assert.equal(b.label, label);
      assert.equal(roll > .97, table);
      assert.equal(yaw > 6.1, !!spin);
      assert(c.speed > 5 && Math.abs(c.heading) < .001);
      assert(b.pivot.quaternion.angleTo(new THREE.Quaternion()) < .001);
      run(.1, {}, hz);
      run(.4, { up: 1, right: 1 }, hz);
      assert(c.airborne && b.pivot.rotation.y < -.1);
      cm.stopCar(c);
      assert(!b.flying && !b.show && b.pivot.rotation.y === 0);
    }
  }
  // Jump up onto the actual funbox. The top of the bank is .55 m
  // above the takeoff, so a spin timed for a flat street would be late.
  const { buildSkatePark } = await import('../../Web/js/skate-park.js');
  const group = new THREE.Group(), park = await buildSkatePark(group);
  const surface = group.children[0].geometry;
  for (const key of ['uv', 'skate']) assert.equal(surface.attributes[key].count, surface.attributes.position.count);
  assert(park.keepOut(-2558.5, -557, 1.1), 'Tree in the bank');
  assert(!park.keepOut(-2600, -530, 1.1));
  cm.rampTop = cm.getGroundHeight = park.top;
  for (const hz of [24, 30, 60, 120]) {
    reset(8);
    const plaza = park.top(-2570.43, -530.68);
    c.position.set(-2570.43, plaza, -530.68);
    c.heading = Math.atan2(.554, -.832);
    for (let i = 0; i < 2.6 * hz; i++) {
      const t = i / hz;
      cm.keys = t >= 1.55 && t < 1.8 ? { left: 1, up: 1 } : {};
      cm.updateCar(1 / hz);
    }
    assert(!c.airborne && b.label === '360' && b.end < .8);
    assert(Math.abs(c.position.y - plaza - .55) < .02);
  }
  console.log('BMX grips, tricks, landings and reset at 24–120 Hz');
}

// The same crash should leave a pedalled frame, a faired motorcycle
// and the player's regular cycle lying on the ground. Check the real
// vertices with either crank down, including wide touring panniers.
{
  const { dropBike, updateBikeFall, liftPose, standBike } = await import('../../Web/js/bike-fall.js');
  const { PersonRig } = await import('../../Web/js/pedestrians.js');
  const rig = new PersonRig({ seed: 4.2, scale: 1 });
  function nearest(body, nx = 0, ny = 1, nz = 0) {
    body.updateWorldMatrix(true, true);
    let min = Infinity;
    body.traverseVisible(o => {
      if (!o.isMesh) return;
      const p = o.geometry.attributes.position, m = o.matrixWorld.elements;
      const project = j => nx * m[j] + ny * m[j + 1] + nz * m[j + 2];
      const a = project(0), b = project(4), c = project(8), d = project(12);
      for (let i = 0; i < p.count; i++) {
        min = Math.min(min, a * p.getX(i) + b * p.getY(i) + c * p.getZ(i) + d);
      }
    });
    return min;
  }
  for (const kind of [...Object.keys(MOTO_SPECS), 'cycle']) {
    const { cm, c } = track(kind === 'cycle' ? 'bicycle' : kind);
    const b = kind === 'cycle' ? cm.createCyclistEntity() : c;
    const body = b.chassisPivot || b.leanPivot, shadow = b.bikeShadow || b.contactShadow;
    b.heading = 0;
    b.position.set(0, 0, 0);
    if (kind === 'hoverboard' || kind === 'escooter') {
      dropBike(cm, b, 16, 0, 0);
      assert(!b.fall);
      continue;
    }
    for (const hz of [24, 120]) for (const side of [1, -1]) {
      const cranks = b.cranks || b;
      b.pedalPhase = hz === 24 ? 0 : Math.PI;
      if (cranks.crankPivot) {
        cranks.crankPivot.rotation.x = b.pedalPhase;
        for (const pedal of cranks.pedals) pedal.rotation.x = -b.pedalPhase;
      }
      cm.solidAt = x => x * side < -.5;
      dropBike(cm, b, 16, side * 3, 0);
      const f = b.fall;
      assert.equal(f.side, side, 'Fall away from the wall');
      updateBikeFall(b, false, 1 / hz);
      assert(Math.abs(f.pivot.rotation.z) < .1, 'A fall takes time');
      for (let i = 0; i < 3 * hz; i++) updateBikeFall(b, false, 1 / hz);
      assert(-side * f.pivot.rotation.z > 1.16 && shadow.position.x * side > .2, kind);
      assert(Math.abs(nearest(body)) < .015, kind + ' rests on the paving');
      for (let i = 0; i < hz && b.fall; i++) {
        const roll = Math.abs(f.pivot.rotation.z);
        updateBikeFall(b, true, 1 / hz);
        if (!b.fall) break;
        assert(Math.abs(f.pivot.rotation.z) <= roll + 1e-6, 'Smooth lift');
        const m = liftPose(b, rig);
        if (f.frame) rig.ride(body, b.pedalPhase, f.frame, m);
        else rig.perch(body, b.riderPose, m);
        assert(rig.pose.every(Number.isFinite));
        assert(rig.headPosition.y > .8 && rig.headPosition.y < 2);
      }
      assert(!b.fall && body.parent === b.mesh && shadow.position.x === 0 && shadow.scale.x === 1);
    }
    dropBike(cm, b, 18, 1, 2);
    updateBikeFall(b, false, .21);
    standBike(b);
    assert(!b.fall && body.parent === b.mesh, 'Teleport or vehicle swap mid-fall');

    // Put the riding collider against a wall and try to fall into it.
    for (const angle of [-.81, 0, .81]) {
      const sn = Math.sin(angle), cs = Math.cos(angle);
      const wall = b.bike ? b.boxW * Math.abs(sn) + b.boxL * cs : .65;
      cm.solidAt = (x, y, z) => x * sn + z * cs > wall;
      b.position.set(0, 0, 0);
      dropBike(cm, b, 16, sn < 0 ? 1 : -1, 0);
      updateBikeFall(b, false, 1);
      b.mesh.position.copy(b.position);
      assert(nearest(body, -sn, 0, -cs) >= -wall - .005, kind + ' protrudes through the wall');
      standBike(b);
    }
  }

  // Throw the actual player rig. The helmet's world transform must
  // travel with the head on the very first frame, too.
  for (const kind of ['bmx', 'superbike', 'cycle']) {
    const { cm, c } = track(kind === 'cycle' ? 'bicycle' : kind);
    const p = cm.entities.person = cm.createPersonEntity();
    cm.personFloor = () => 0;
    const b = kind === 'cycle' ? cm.entities.cyclist = cm.createCyclistEntity() : c;
    cm.setMode(b.type);
    b.position.set(-2357, 0, 667);
    b.mesh.position.copy(b.position);
    b.mesh.rotation.y = b.heading = .41;
    cm.poseCharacters(.04);
    const head = (b.riderRig || p.rig).headPosition.clone();
    if (b === c) cm.throwMotoRider(12);
    else cm.throwRider(12);
    cm.poseCharacters(.04);
    assert.equal(cm.activeMode, 'person');
    assert(b.leftEmpty && b.fall && p.rig.ragdolling);
    const h = b.riderMesh || b.helmet;
    assert(h.visible && h.position.distanceTo(head) < .003);
    p.rig.stepRagdoll(.06, () => 0, cm);
    cm.poseCharacters(.04);
    assert(h.position.distanceTo(head) > .1);
    if (h === c.riderMesh) assert(h.position.distanceTo(new THREE.Vector3().setFromMatrixPosition(h.matrixWorld)) < .003);
    cm.setMode(b.type);
    for (let i = 0; i < 30 && b.fall; i++) updateBikeFall(b, true, 1/25);
    cm.setMode('person');
    assert(!b.fall, 'An ordinary dismount leaves it upright');
  }
  // A dog riding in the pack follows the same throw and recovery as the
  // rider. Test the real BMX and motorcycle rigs, including side impacts.
  const { PlayerDog } = await import('../../Web/js/player-dog.js');
  for (const [kind,hz] of [['bmx',24],['ebike',60],['superbike',120]]) {
    const { cm, c } = track(kind);
    const p = cm.entities.person = cm.createPersonEntity();
    cm.personFloor = () => 0;
    cm.solidAt = () => false;
    const dog = new PlayerDog({cm, scene:cm.scene, traffic:{dogs:{},dogService:{vehicles:[]},peds:[]},
      sound(){}, notice(){}, select:mode=>cm.setMode(mode)});
    dog.active = true;
    c.position.set(-2357,0,667);
    c.mesh.position.copy(c.position);
    c.mesh.rotation.y = c.heading = .41;
    dog.board('car',true);
    cm.setMode('car');
    cm.poseCharacters(1/hz);
    dog.companion.update(1/hz);
    const heading = new THREE.Vector3(Math.sin(c.heading),0,Math.cos(c.heading));
    const muzzle = new THREE.Vector3(0,0,1).transformDirection(dog.rig.head);
    assert(muzzle.dot(heading) > .4, kind+' dog faces forward');
    cm.throwMotoRider(14,4,-1);
    assert(p.fallen && c.fall && !c.dogRider);
    let peak = 0;
    for (let i=0; i<8*hz && p.fallen; i++) {
      cm.updatePerson(1/hz,i/hz);
      if (!p.fallen) break;
      cm.poseCharacters(1/hz);
      dog.companion.update(1/hz);
      peak = Math.max(peak,dog.position.y);
    }
    assert(peak>1.25 && !dog.airborne && !p.fallen && !dog.riding && dog.active);
    assert.equal(cm.activeMode,'dog');
    assert(dog.position.distanceTo(c.position)>2 && dog.rig.pose.every(Number.isFinite));
  }
  console.log('Crashed bicycles and motorbikes, dog flight, ground contact, lift and reset');
}
