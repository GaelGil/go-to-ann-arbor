// Run with node Assets/Tools/check-dog-mode.mjs from the project root.
// Use the real player, owner and dog rigs on a flat surface with no traffic.
import './offline-scene.mjs';
import assert from 'node:assert/strict';
const THREE = await import('three/webgpu');
const { ThirdPersonControllerManager } = await import('../../Web/js/controllers.js');
const { BODY_SPECS, carLayout } = await import('../../Web/js/cars.js');
const { drivingPosition } = await import('../../Web/js/cockpit-layout.js');
const { PersonRig } = await import('../../Web/js/pedestrians.js');
const { dressAs, breeds } = await import('../../Web/js/dog-walking.js');
const { dogParkAt, DOG_PARKS } = await import('../../Web/js/dog-park-sites.js');
const { PlayerDog } = await import('../../Web/js/player-dog.js');
const { dogCitation } = await import('../../Web/js/wanted.js');
const { dogModel } = await import('../../Web/js/dog-model.js');
globalThis.__menorahWatch?.unref();

const v = (x,y,z) => new THREE.Vector3(x,y,z);
function setup() {
  const scene = new THREE.Group();
  const p = { type:'person', position:v(), mesh:new THREE.Group(), shadow:new THREE.Mesh(),
    rig:new PersonRig(), heading:0, speed:0, crowd:{begin(){},add(){},end(){}}, grounded:true };
  const car = { type:'car', position:v(20,0,30), mesh:new THREE.Group(), chassisPivot:new THREE.Group(),
    heading:0, speed:0, boxW:.94, boxL:2.4, leftEmpty:true };
  car.mesh.add(car.chassisPivot);
  const cm = Object.assign(Object.create(ThirdPersonControllerManager.prototype), {
    activeMode:'person', scene, entities:{person:p,car}, keys:{forward:0,backward:0,left:0,right:0,boost:0,up:0},
    getGroundHeight:()=>0, personFloor:()=>0, nearColliders:()=>[], groundShadow(){}, _personStanding:new Set()
  });
  const traffic = { dogs:{}, peds:[], dogService:{vehicles:[],edges:[]}, laneFree:()=>true, inView:()=>false };
  const notices = [];
  const dog = new PlayerDog({ scene, cm, traffic, camera:{resetForTeleport(){}},
    notice:(...a)=>notices.push(a), sound(){}, select:mode=>cm.setMode(mode),
    animals:{}, findScent:()=>null });
  return { dog, cm, p, car, notices };
}
function cockpit(car,spec) {
  const shape = carLayout(spec);
  car.cockpit = { panels:{shape,spec}, layout:drivingPosition(spec,shape), lowerWindow(o){this.open=o;} };
}

const { dog, cm, p, notices } = setup();
const world = v();
function step(count) {
  for (let i = 0; i < count; i++) {
    dog.update(.04);
    p.rig.update(.04, p.position.x, p.position.z, p.heading, dog.ground, null, 0, true);
    dog.afterPose(.04);
    // Rendering uses the frozen scene's matrixWorld. Reading a position
    // via getWorldPosition() here would refresh it and hide a regression.
    for (const obj of [dog.fetch.ball, dog.fetch.shadow, dog.mesh]) {
      if (obj.visible) assert.ok(world.setFromMatrixPosition(obj.matrixWorld).distanceTo(obj.position) < 1e-6);
    }
    assert.ok(dog.rig.pose.every(Number.isFinite) && p.rig.pose.every(Number.isFinite));
  }
}

function visit(site) {
  p.position.set(site.x, 0, site.z);
  p.heading = site.aim;
  dog.afterPose(.04);
  assert.equal(dog.friends.near?.breed.name, 'Black Lab Mix', site.name);
  assert.ok(dog.enter());
  assert.equal(cm.activeMode, 'dog');
  assert.equal(dog.park, site);
  assert.equal(dog.owner.state, 'park');
  assert.ok(!dog.owner.grip());
}

const playable = new Set();
for (const park of DOG_PARKS) {
  visit(park);
  const dogs = dog.friends.pack;
  assert.ok(dogs.length >= 4 && dogs.length <= 6);
  for (const d of dogs) {
    assert.equal(dogParkAt(d.x,d.z), park);
    playable.add(d.breed.index);
  }
  if (park.visiting != null) playable.add(park.visiting);
  step(7);
  dog.bark();
  step(11);
  assert.equal(dog.control.heat, 0);
  const other = dogs[1], next = other.breed, old = dog.rig.breed;
  dog.position.set(other.x,other.y,other.z);
  dog.afterPose(.01);
  assert.equal(dog.friends.near, null);
  assert.equal(dog.friends.cue, '');
  assert.ok(!dog.enter());
  dog.interact();
  assert.equal(dog.rig.breed, old);
  assert.equal(other.breed, next);
  step(8);
  assert.ok(Math.hypot(other.x-dog.position.x, other.z-dog.position.z) > .5, 'Space between playing dogs');
  cm.setMode('person');
  p.position.set(other.x,other.y,other.z);
  dog.afterPose(.01);
  assert.ok(dog.enter());
  assert.equal(dog.rig.breed, next, 'Change dogs only as a human');
  cm.setMode('person');
  p.position.set(0,0,0);
  dog.afterPose(0);
}
assert.equal(playable.size, 17);
assert.equal(playable.size, breeds.length);

// G at Olson, sprint after the throw and jump before it lands.
// Turn back and make sure the handoff completes exactly once.
visit(DOG_PARKS[0]);
step(59);
dog.actionKey();
step(16);
assert.ok(dog.fetch.ball.visible && dog.fetch.shadow.visible);
cm.keys.forward = 1;
step(7);
cm.keys.boost = 1;
step(18);
cm.keys.up = 1;
step(3);
cm.keys.up = 0;
step(12);
assert.ok(dog.airborne && dog.fetch.carrying);
assert.equal(dog.fetch.catches, 1);
assert.ok(dog.fetch.ball.visible && !dog.fetch.shadow.visible);
cm.keys.boost = 0;
step(19);
cm.keys.forward = 0;
step(18);
cm.keys.left = 1;
step(21);
cm.keys.left = 0;
step(16);
cm.keys.forward = 1;
step(15);
cm.keys.boost = 1;
step(37);
cm.keys.forward = cm.keys.boost = 0;
step(50);
assert.equal(dog.fetch.returns, 1);
assert.ok(!dog.fetch.carrying);
assert.ok(!dog.fetch.ball.visible && !dog.fetch.shadow.visible);

// Walk in town, drag the owner to the end of the lead, slip out and get caught.
dog.position.set(-10.75,0,85.4);
dog.heading = -1.51;
dog.teleported();
step(10);
assert.ok(dog.owner.led);
const slack = dog.owner.grip().distanceTo(dog.rig.snap);
cm.keys.forward = cm.keys.boost = 1;
step(25);
const taut = dog.owner.grip().distanceTo(dog.rig.snap);
assert.ok(taut > slack && taut >= 2.55 && taut < 2.95);
assert.ok(dog.owner.effort > .85);
dog.actionKey();
step(14);
dog.bark();
assert.ok(dog.owner.loose && !dog.owner.grip());
assert.ok(dog.control.heat > 0 && dog.control.barked);
dog.control.nuisance('mark');
dog.control.caught();
assert.equal(dog.park.id, 'broadway-dogs');
assert.equal(dog.owner.state, 'park');
assert.equal(dog.control.heat, 0);
const [message,,style] = notices.at(-1);
assert.equal(style, 'animal');
assert.match(message,/warning this time/i);
assert.ok(dogCitation(false,false).includes('9:47(1)'));
for (const [section, bark, mark] of [['9:47(2)',true,false], ['9:47(3)',false,true]]) {
  assert.ok(message.includes(section));
  assert.ok(dogCitation(bark,mark).includes(section));
  assert.ok(!dogCitation(mark,bark).includes(section));
}

// Use the same movement and water states for every size, from the
// Dachshund's short legs to the poodles' long ones. No leash or obstacles
// on the sprint course. Use a flat pool for the stroke and exit tests.
const { setPools } = await import('../../Web/js/terrain.js');
const pool = { level: 2 };
const place = v(), rotation = new THREE.Quaternion();
for (const breed of breeds) {
  const { dog: pet, cm: manager, p: human } = setup();
  dressAs(pet.rig, breed.index);
  pet.breedChanged();
  pet.position.set(0, 0, -120);
  pet.active = true;
  manager.setMode('dog');
  pet.teleported();
  pet.owner.change('loose');
  const s = pet.stamina, keys = manager.keys;
  function advance(frames) {
    for (let i = 0; i < frames; i++) pet.update(.04);
  }
  keys.forward = 1;
  advance(10);
  const trot = pet.speed;
  keys.boost = 1;
  advance(16);
  assert.ok(pet.speed > trot * 2 && s.running && s.left < 1, 'Zoomies ' + breed.name);
  s.left = .001;
  advance(10);
  assert.ok(s.empty && !s.running && s.left > 0 && pet.speed < trot * 1.1);
  keys.boost = 0;
  advance(1);
  assert.ok(!s.empty);
  keys.boost = 1;
  advance(3);
  assert.ok(s.running);
  keys.boost = keys.forward = 0;
  advance(14);
  const charge = s.left;
  setPools({ wet: () => pool });
  let low = Infinity, high = -Infinity;
  for (let i = 0; i < 80; i++) {
    keys.forward = i >= 40 ? 1 : 0;
    pet.update(.04);
    assert.ok(pet.swim && human.swimming && !s.running && !s.available);
    assert.ok(pet.rig.pose.every(Number.isFinite));
    assert.ok(place.set(0,.71,.54).applyMatrix4(pet.rig.head).y > pool.level, 'Muzzle ' + breed.name);
    for (const foot of pet.rig.paws) assert.ok(foot.p.y < pool.level, 'Paddle ' + breed.name);
    if (i > 12) {
      const lead = (pet.rig.paws[0].p.y - pet.rig.paws[1].p.y) / breed.scale;
      low = Math.min(low, lead);
      high = Math.max(high, lead);
    }
    human.rig.swim(.04, human.position.x, pool.level, human.position.z, human.heading, Math.min(1,Math.abs(human.speed)/1.8));
    human.rig.headTransform(place, rotation);
    assert.ok(place.y > pool.level, 'Treading and swimming with ' + breed.name);
  }
  assert.ok(low < -.05 && high > .05, 'Alternating paddle ' + breed.name);
  assert.ok(s.left > charge);
  setPools(null);
  advance(1);
  assert.ok(!pet.swim && !human.swimming && s.available && pet.shake > 0);
  advance(26);
  assert.equal(pet.shake, 0);
}

// A scent mark lives in the alpha channel and survives more steps than
// the rolling footprint buffer can retain. It must fade and be reusable.
const { soleField, STRIDE_MAP } = await import('../../Web/js/sole-field.js');
const field = soleField();
const pixels = new Uint8Array(STRIDE_MAP*STRIDE_MAP*4);
function center(now) {
  field.advance(now);
  pixels.fill(0);
  field.paint(pixels, 0, 0, 0);
  return pixels[(STRIDE_MAP+1)*STRIDE_MAP*2+3];
}
const mark = { px: 0, pz: 0, yaw: 0, contact: 1, yellow: true };
assert.ok(field.add(mark,1));
const paw = { px: 0, pz: 0, yaw: 0, contact: 1, paw: true, side: 1 };
for (let i = 0; i < 220; i++) {
  paw.px = (i%4)*.1;
  assert.ok(field.add(paw,1));
}
// The origin falls halfway between texels.
const fresh = center(1);
assert.ok(fresh >= 250);
const fading = center(62);
assert.ok(fading > 0 && fading < fresh);
assert.equal(center(80),0);
assert.ok(field.add(mark,1));
assert.equal(center(81), fresh);

// Exercise the real dog bones and cockpit cross sections at rest, at speed
// and after braking. Keep the crown inside the roof and the muzzle outside
// the passenger window. Use the actual seat and sill of each body style.
const { dog: rider, car } = setup();
const d = rider.rig, ride = rider.passenger;
car.position.set(0,0,0);
let cabins = 0;
for (const spec of Object.values(BODY_SPECS)) {
  if (!spec.cabin) continue;
  cabins++;
  cockpit(car,spec);
  const cp = car.cockpit, shape = cp.panels.shape;
  for (let j = 0; j < breeds.length; j++) {
    dressAs(d,j);
    rider.breedChanged();
    car.speed = 0;
    ride.board(car);
    ride.phase = 1;
    const label = spec.name + ' / ' + d.breed.name;
    for (let tick = 0; tick < 110; tick++) {
      car.speed = tick >= 20 && tick < 76 ? 11 : 0;
      ride.update(.04);
      const crown = v(0, d.breed.pointed ? .927 : d.breed.curly ? .868 : .84, .375).applyMatrix4(d.head);
      const section = shape.cabin(crown.z);
      if (Math.abs(crown.x) < section.railX + .06) {
        assert.ok(shape.cabinTop(section,crown.x) > crown.y, 'Roof clearance, ' + label);
      }
      if (tick === 19 || tick === 109) assert.ok(ride.out < .01, 'Sitting, ' + label);
      if (tick === 70) {
        const ear = v(0,.765,.36).applyMatrix4(d.head);
        const nose = v(0,.716,.564).applyMatrix4(d.head);
        assert.ok(cp.open > .99 && ride.out > .98, 'Open window, ' + label);
        assert.ok(-nose.x > ride.width && -ear.x > ride.width, 'Out the window, ' + label);
        assert.ok(ear.z > spec.doors[1] && ear.z < spec.doors[0], 'Front seat, ' + label);
      }
    }
    ride.stop();
    assert.equal(car.dogPassenger, null);
    assert.equal(cp.open, 0);
  }
}
assert.ok(cabins > 0);

let bytes = 0;
for (const family of new Set(breeds.map(b => b.family))) {
  for (const fine of [true,false]) {
    const mesh = dogModel(family,fine);
    const count = mesh.attributes.position.count;
    assert.ok(count && mesh.index.array.every(i => i < count));
    bytes += mesh.index.array.byteLength;
    for (const attr of Object.values(mesh.attributes)) {
      assert.equal(attr.count,count);
      assert.ok(attr.array.every(Number.isFinite));
      bytes += attr.array.byteLength;
    }
  }
}
console.log('Dog Mode passed for', DOG_PARKS.length, 'parks,', playable.size, 'dogs and', cabins, 'cabins,', bytes, 'bytes of shared geometry.');
