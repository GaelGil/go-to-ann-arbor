// Run with node Assets/Tools/check-dog-mode.mjs from the project root.
// Use the real player, owner and dog rigs on a flat surface with no traffic.
import './offline-scene.mjs';
import assert from 'node:assert/strict';
const THREE = await import('three/webgpu');
const { ThirdPersonControllerManager } = await import('../../Web/js/controllers.js');
const { trunkRadius } = await import('../../Web/js/tree-contact.js');
const { BODY_SPECS, carLayout } = await import('../../Web/js/cars.js');
const { drivingPosition } = await import('../../Web/js/cockpit-layout.js');
const { PEDALLED } = await import('../../Web/js/cycle-transfer.js');
const { createPedestrianSystem } = await import('../../Web/js/pedestrian-system.js');
const { PersonRig } = await import('../../Web/js/pedestrians.js');
const { dogRig, stepDog } = await import('../../Web/js/dog-stride.js');
const { dressAs, breeds } = await import('../../Web/js/dog-walking.js');
const { footArrivalMode, TELEPORT_LOCATIONS } = await import('../../Web/js/city-config.js');
const { buildDogParks } = await import('../../Web/js/dog-parks.js');
const { dogParkAt, dogParkFixture, DOG_PARKS } = await import('../../Web/js/dog-park-sites.js');
const { PlayerDog } = await import('../../Web/js/player-dog.js');
const { createWanted, dogCitation } = await import('../../Web/js/wanted.js');
const { dogModel } = await import('../../Web/js/dog-model.js');
const { setStreetLife } = await import('../../Web/js/street-life.js');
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
    activeMode:'person', _pressedCodes:new Set(), scene, entities:{person:p,car}, keys:{forward:0,backward:0,left:0,right:0,boost:0,up:0},
    getGroundHeight:()=>0, personFloor:()=>0, nearColliders:()=>[], groundShadow(){}, _personStanding:new Set()
  });
  const traffic = { dogs:{}, peds:[], dogService:{vehicles:[],edges:[]}, laneFree:()=>true, inView:()=>false };
  const notices = [];
  const dog = new PlayerDog({ scene, cm, traffic, camera:{resetForTeleport(){}},
    notice:(...a)=>notices.push(a), sound(){}, select:mode=>cm.setMode(mode),
    animals:{}, findScent:()=>null });
  return { dog, cm, p, car, notices };
}
// A mature oak spans a grid boundary. Paws and the handler should
// slide around the same bark as the car, including on a diagonal.
{
  const { cm } = setup();
  delete cm.nearColliders;
  for (const fixed of [false, true]) {
    const oak = { kind:'tree', x:48.42, z:12, trunk:.649 };
    const r = trunkRadius(oak);
    const box = { thin:true, minX:oak.x-r, maxX:oak.x+r, minZ:oak.z-r, maxZ:oak.z+r, maxY:6,
      fixedTree:fixed ? oak : null, knock:fixed ? null : oak };
    cm.colliders = [box];
    cm._colliderCells = null;
    for (const radius of [.239, .2984, .32]) {
      const at = v(oak.x-.54, 0, oak.z);
      assert.equal(cm.dogContact(at,radius,.8,true),box);
      assert.equal(cm.dogContact(at,radius,.8),box);
      assert.ok(Math.abs(oak.x-at.x-r-radius) < 1e-6);
      at.set(oak.x+.6*(radius+r+.01),0,oak.z+.8*(radius+r+.01));
      assert.equal(cm.dogContact(at,radius,.8),null,'no square corners');
      at.set(oak.x,0,oak.z);
      assert.equal(cm.dogContact(at,radius,.8),box);
      assert.ok(Math.abs(at.distanceTo(v(oak.x,0,oak.z))-r-radius) < 1e-6);
    }
    if (!fixed) {
      oak.down = true;
      assert.equal(cm.dogContact(v(oak.x,0,oak.z),.3,.8),null);
    }
  }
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

// Swift Run is open play. Exercise the real obstacles with every
// stride length and both approaches, including a jump in the tunnel.
{
  const site = DOG_PARKS[1], a = site.agility;
  const {cm,dog,p} = setup(), obstacles = [];
  const {top,runs} = buildDogParks(cm.scene,obstacles);
  assert.deepEqual(runs.filter(r => r.top).map(r => r.site.id),['swift-dogs']);
  assert([a.bar,a.tunnel,a.ramp].every(z => dogParkFixture(a.x,z)));
  cm.nearColliders = () => obstacles;
  cm.getGroundHeight = (x,z) => Math.max(.18,top(x,z));
  p.position.set(site.x,.18,site.z);
  dog.afterPose(.04);
  assert(dog.enter());
  const step = (n=1) => {
    for (let i=0; i<n; i++) dog.update(.04);
  };
  const eye = v(), look = v();
  for (let j = 0; j < breeds.length; j++) {
    dressAs(dog.rig,j);
    dog.breedChanged();
    for (const dir of [-1,1]) {
      cm.keys.forward = 1;
      cm.keys.boost = dir > 0;
      dog.position.set(a.x,.18,dir < 0 ? a.bar+3 : a.ramp-5);
      dog.heading = dir < 0 ? Math.PI : 0;
      dog.teleported();
      let peak = 0, stalled = false, jumped = false;
      for (let i = 0; i < 300; i++) {
        step();
        const z = dog.position.z;
        cm.keys.up = 0;
        if (dir < 0 ? z < a.ramp-3 : z > a.bar+1) break;
        if (Math.abs(z-a.ramp) < a.length) peak = Math.max(peak,dog.position.y-.18);
        if (Math.abs(z-a.tunnel) < 1.8) {
          assert(dog.position.y+.79*dog.rig.breed.scale < 2.02);
          if (!jumped && dir < 0) { cm.keys.up = 1; jumped = true; }
          dog.view(eye,look,dog.heading,.09,1,false);
          assert(cm.dogSight(dog.position,eye) > .68);
        }
        const dz = (a.bar-z)*dir;
        if (!stalled && dz < .4 && dz > 0) {
          step(7);
          assert((a.bar-dog.position.z)*dir > .18, 'solid bar');
          stalled = true;
          cm.keys.up = 1;
        }
      }
      assert(stalled && peak > 1.13, dog.rig.breed.name);
      assert(dir < 0 ? dog.position.z < a.ramp-3 : dog.position.z > a.bar+1, dog.rig.breed.name);
    }
  }
  const side = v(a.x-1,.18,a.ramp);
  assert(cm.dogContact(side,.23,.8,true), 'cannot walk through the tall side');
  dog.position.set(a.x,top(a.x,a.ramp),a.ramp);
  dog.heading = Math.PI/2;
  dog.teleported();
  cm.keys.boost = 0;
  let dropped = false;
  for (let i=0; i<28; i++) { step(); if (dog.airborne) dropped = true; }
  assert(dropped && !dog.airborne && dog.position.y === .18);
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
const chasing = dog.friends.pack.filter(d => d.chase);
assert.equal(chasing.length,2);
assert(!chasing.includes(dog.friends.away) && chasing[0].chase === -chasing[1].chase);
const beforeChase = chasing.map(d => Math.hypot(d.x-dog.fetch.aim.x,d.z-dog.fetch.aim.z));
cm.keys.forward = 1;
step(7);
cm.keys.boost = 1;
step(18);
assert(chasing.every((d,i) => Math.hypot(d.x-dog.fetch.aim.x,d.z-dog.fetch.aim.z) < beforeChase[i]-1.5));
cm.keys.up = 1;
step(3);
cm.keys.up = 0;
step(12);
assert.ok(dog.airborne && dog.fetch.carrying);
assert(chasing.every(d => !d.chase));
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

// A trailhead can sit outside the park boundary while its trees load.
{
  const { buildAnimals } = await import('../../Web/js/animals.js');
  const { HIKES } = await import('../../Web/js/city-config.js');
  const animals = buildAnimals(new THREE.Group());
  const { createSquirrelKit } = await import('../../Web/js/animal-models.js');
  const kit = createSquirrelKit({ farCount:1 });
  for (const m of [kit.make('gray').mesh, kit.far.gray]) {
    assert(m.geometry.attributes.uv.array.every(Number.isFinite), 'squirrel fur UVs');
  }
  kit.dispose();
  for (const {id,x,z} of HIKES) assert(animals.inWoods(x,z), id);
  assert(!animals.inWoods(-23,228), 'no woodland prompt on Main');
  animals.dispose();
}

// Finding a squirrel works only on paws in wooded areas. The dog
// follows a real climber without forcing the player to run after it.
{
  const squirrel = {x:468, y:.05, z:2304, mode:'ground'};
  const eye = v(), look = v(), origin = v(465,0,2312);
  let woods = false, found = squirrel;
  const saved = dog.animals;
  dog.animals = { inWoods:()=>woods, nearestSquirrel:(x,z,fx,fz,r,seek)=>seek ? found : null };
  dog.position.copy(origin);
  dog.heading = -.01;
  dog.teleported();
  step(12);
  dog.nose.findSquirrel();
  assert(!dog.nose.search);
  woods = true;
  step(10);
  dog.nose.findSquirrel();
  step(6);
  assert(dog.rig.play.sniff > .6);
  step(44);
  assert.equal(dog.nose.target,squirrel);
  assert(dog.position.equals(origin) && Math.abs(dog.heading-Math.atan2(3,-8)) < .04);
  squirrel.mode = 'trunk'; squirrel.y = 5;
  step(6);
  assert(dog.rig.play.up > .4);
  for (const pov of [false,true]) {
    dog.view(eye,look,dog.heading,.09,1,pov);
    assert(look.sub(eye).angleTo(v(468,5,2304).sub(eye)) < .15);
  }
  // The handler can cross the lens as the dog turns around.
  const { CameraSystem } = await import('../../Web/js/cameras.js');
  dog.view(eye,look,dog.heading,.09,1,false);
  const shot = { controllerManager:{dogSight:()=>.24}, currentPos:eye, currentLookAt:look };
  CameraSystem.prototype.pullClear.call(shot,dog,1/60);
  assert(look.sub(eye).angleTo(v(468,5,2304).sub(eye)) < .15);
  dog.camera.isDragging = true;
  step(1);
  assert(!dog.nose.search);
  dog.camera.isDragging = false;
  found = null;
  step(24);
  dog.nose.findSquirrel();
  step(24);
  assert(dog.rig.play.tilt > .2 && !dog.nose.target);
  cm.keys.forward = 1;
  step(1);
  assert(!dog.nose.search && !dog.rig.play.tilt);
  cm.keys.forward = 0;
  dog.animals = saved;
}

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
const caughtAt = dog.position.clone(), oldHeading = dog.heading;
dog.control.caught();
assert.equal(dog.park, null);
assert.equal(dog.owner.state, 'approach');
assert.ok(dog.position.equals(caughtAt) && dog.heading === oldHeading);
cm.keys.forward = cm.keys.boost = 0;
step(50);
assert(dog.owner.led && dog.owner.canReach() && dog.position.distanceTo(caughtAt) < .1);
// A distant owner on the other side of a fence must return on our side.
dog.owner.change('loose');
p.position.x += 50;
cm.nearColliders = () => [{minX:caughtAt.x+.64,maxX:caughtAt.x+.72,minZ:caughtAt.z-8,maxZ:caughtAt.z+8,minY:-1,maxY:2}];
dog.control.caught();
assert(dog.owner.distance < 5 && p.position.x < caughtAt.x+.64);
step(50);
assert(dog.owner.led && dog.owner.canReach() && dog.position.distanceTo(caughtAt) < .2);
cm.nearColliders = () => [];
assert.equal(dog.control.heat, 0);
const [message,,style] = notices.find(([text,,type]) => type === 'animal' && text.includes('9:47(2)'));
assert.equal(style, 'animal');
assert.match(message,/warning this time/i);
assert.ok(dogCitation(false,false).includes('9:47(1)'));
for (const [section, bark, mark] of [['9:47(2)',true,false], ['9:47(3)',false,true]]) {
  assert.ok(message.includes(section));
  assert.ok(dogCitation(bark,mark).includes(section));
  assert.ok(!dogCitation(mark,bark).includes(section));
}

// An existing driver's chase must not award more stars for zoomies. The
// same record comes back when the human takes control again.
{
  const prior = globalThis.document;
  const hud = { isConnected:true, setAttribute(){}, children:[],
    classList:{ toggle(key,on){ this[key]=on; } } };
  globalThis.document = { createElement:()=>hud, querySelector:()=>({prepend(){}}) };
  try {
    const record = createWanted();
    record.offence('pedestrian',0);
    record.update(.1,.1,false);
    assert.ok(hud.classList.show && record.stars === 3);
    record.update(55,55,true,false);
    assert.ok(!hud.classList.show && record.stars === 3 && record.has('pedestrian'));
    record.update(.1,55.1,false);
    assert.ok(hud.classList.show && record.stars === 3);
    record.update(25,80,true);
    assert.ok(record.stars > 3);
    record.clear(81);
    assert.ok(!hud.classList.show && !record.stars);
  } finally {
    globalThis.document = prior;
  }
}

// Exercise the same mode choice and body clearance as a teleport button.
// Keep the real gate solids, including the two pieces of street furniture.
{
  const { cm, dog, p } = setup(), colliders = [];
  const { runs } = buildDogParks(cm.scene, colliders);
  cm.nearColliders = (x,z,r) => colliders.filter(c => c.minX < x+r && c.maxX > x-r && c.minZ < z+r && c.maxZ > z-r);
  const posts = colliders.filter(c => c.dogFixture);
  assert.equal(posts.length, DOG_PARKS.length*2);
  for (const { obb } of posts) {
    assert.ok(dogParkFixture(obb.cx,obb.cz));
    const s = DOG_PARKS.find(s => Math.hypot(obb.cx-s.gateX,obb.cz-s.gateZ)<4);
    assert.ok(Math.abs((obb.cx-s.gateX)*s.fz-(obb.cz-s.gateZ)*s.fx) - obb.hx > 1.7);
  }
  for (const {group} of runs) {
    const hardware = group.getObjectByName('Dog run hardware');
    assert.ok(hardware.material.vertexColors && !hardware.material.map);
    assert.ok(hardware.geometry.attributes.position.array.every(Number.isFinite));
  }
  function go(key) {
    const loc = TELEPORT_LOCATIONS[key];
    assert.ok(loc.foot);
    const mode = footArrivalMode(cm.activeMode,key);
    if (mode !== cm.activeMode) cm.setMode(mode);
    const at = cm.teleportActiveTo(loc.x,loc.z,loc.heading);
    assert.ok(Math.hypot(at.x-loc.x,at.z-loc.z)<.1, key);
    dog.afterPose(.04);
  }
  p.position.set(DOG_PARKS[0].x,0,DOG_PARKS[0].z);
  dog.afterPose(.04);
  assert.ok(dog.enter());
  const lab = dog.rig.breed;
  for (const [key,loc] of Object.entries(TELEPORT_LOCATIONS)) {
    if (!loc.foot || loc.hill || key.startsWith('golf-')) continue;
    go(key);
    const run = DOG_PARKS.find(s => s.id === key) || null;
    assert.ok(dog.active && cm.activeMode === 'dog' && dog.rig.breed === lab, key);
    assert.equal(dog.park,run);
    assert.equal(dogParkAt(p.position.x,p.position.z),run);
    assert.equal(dog.owner.led,!run);
    assert.ok(dog.owner.distance > .75 && dog.owner.distance < 2 && dog.trail.clear(dog.position,p.position,.22));
    if (run) {
      assert.equal(dog.friends.away.breed,lab);
      assert.ok(dog.friends.pack.every(d => d.breed !== lab || d === dog.friends.away));
    }
  }
  go('arb');
  assert.ok(dog.active && dog.owner.led);
  go('golf-huron-hills-golf-course');
  assert.ok(!dog.active && cm.activeMode === 'person');
  for (const mode of ['car','cyclist','helicopter','kayak','person']) assert.equal(footArrivalMode(mode,'arb'),'person');

  // Olson, handler behind the side panel. Do not clip through the fence.
  const s = DOG_PARKS[0];
  function at(q,u,inward) {
    q.set(s.gateX+u*s.fz+inward*s.fx,0,s.gateZ-u*s.fx+inward*s.fz);
  }
  dressAs(dog.rig,14);
  dog.breedChanged();
  dog.active = true;
  cm.setMode('dog');
  at(dog.position,0,7);
  dog.heading = Math.atan2(-s.fx,-s.fz);
  dog.teleported();
  at(p.position,2,.53);
  cm.keys.forward = cm.keys.boost = 1;
  let sprint = false;
  for (let k = 0; k < 225; k++) {
    cm.keys.up = +(k === 9);
    if (k === 39) cm.keys.forward = cm.keys.boost = 0;
    dog.update(.04);
    if (!dog.park && !dog.airborne && dog.owner.loose && dog.stamina.running && dog.speed>7) sprint = true;
    if (dog.owner.clip > 0) assert.ok(dog.trail.clear(p.position,dog.position,.12));
  }
  assert.ok(sprint && dog.owner.led && !dogParkAt(p.position.x,p.position.z));
}

// A stationary pursuer, including a van boxed in on Main Street.
{
  const { cm, dog } = setup(), c = dog.control, v = c.van;
  function start() {
    dog.position.set(-19.2,0,112);
    dog.teleported();
    dog.owner.change('loose');
    c.heat = 1;
    c.service.van = v;
    v.x = -19.2; v.z = 0; v._gy = c.left = v.speed = 0;
    c.cruise = 6;
  }
  start();
  let tested = 0;
  cm.dogContact = () => ++tested <= 4;
  c.arrive(.05);
  assert.ok(c.onFoot && tested === 5 && Math.abs(c.position.x-v.x) > 2);
  start();
  cm.dogContact = () => true;
  c.update(.05);
  assert.ok(!c.onFoot && !c.service.van && !v.beacon.visible && c.grace > 0);

  start();
  cm.dogContact = () => false;
  c.arrive(.05);
  c.pursue = () => false; // hold the officer's position to test each distance
  function chase(seconds) {
    for (let i=0; i<seconds*20; i++) c.update(.05);
  }
  chase(10);
  assert.ok(c.hidden > 0 && c.service.van);
  c.nuisance('bark');
  assert.equal(c.hidden,0);
  chase(19);
  assert.ok(c.service.van && c.hidden > 0);
  c.position.z = 52; // 60 m in clear sight on the street
  chase(1);
  assert.equal(c.hidden,0);
  cm.dogContact = () => true;
  chase(1);
  assert.ok(c.hidden > 0, 'Out of sight around a block');
  c.position.z = 0;
  cm.dogContact = () => false;
  chase(27);
  assert.ok(!c.service.van && !c.onFoot && c.grace > 0, 'Outran Animal Control on a street');
  start();
  dog.swim = true;
  c.update(.05);
  dog.position.z += 13;
  dog.swim = false;
  c.update(.05);
  assert.ok(!c.service.van && c.grace > 0);
  start();
  dog.park = DOG_PARKS[1];
  c.update(.05);
  assert.ok(!c.service.van && !c.heat);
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
const { soleField, STRIDE_MAP, SPAN, PAW_SPAN } = await import('../../Web/js/sole-field.js');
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
for (let i = 0; i < 620; i++) {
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

// A dog 12 metres ahead of the walker leaves a trail before we arrive.
// The distant channel must agree with real paw positions, stay put when
// the field moves and never contaminate a shoe, a landing or a scent.
{
  const field = soleField(), x = 3907.125, z = 5700.125;
  const a = { px: x, pz: z, yaw: 0, contact: 1, paw: true, side: 1 };
  const pixel = (cx, cz, span, channel) => {
    const u = Math.floor((x - cx) * STRIDE_MAP / span + STRIDE_MAP / 2);
    const v = Math.floor((z - cz + .01) * STRIDE_MAP / span + STRIDE_MAP / 2);
    return pixels[(v * STRIDE_MAP + u) * 4 + channel];
  };
  field.advance(3);
  assert.ok(field.add(a, .88));
  assert.ok(!field.add(a, .88), 'planted paws stay put');
  assert.ok(field.near({x: 3907, z: 5712}) && field.hasPaws);
  assert.ok(!field.near({x: 3907, z: 5750}));
  let pressure;
  for (const cz of [5712, 5709, 5700]) {
    pixels.fill(0);
    field.paint(pixels, 0, 3907, cz);
    const p = pixel(3907, cz, PAW_SPAN, 2);
    assert.ok(p > 120);
    assert.equal(p, pressure ?? p);
    pressure = p;
    if (cz === 5700) assert.ok(pixel(3907, cz, SPAN, 0) > 100);
    else for (let k = 0; k < pixels.length; k += 4) assert.equal(pixels[k] | pixels[k+1] | pixels[k+3], 0);
  }
  field.advance(85);
  assert.ok(!field.near({x, z}) && !field.hasPaws);
}

// The phone tier uses the same planted paws even before choosing a dog.
{
  const { simplePawPrints } = await import('../../Web/js/snow-prints.js');
  const scene = new THREE.Scene(), cover = { value: 1 };
  const prints = simplePawPrints(scene, cover, () => 0);
  const rig = { yaw: 0, breed: { scale: .88 }, show: true, range: 12,
    paws: Array.from({length: 4}, () => ({ plant: true, p: { x: 12, y: 0, z: 0 } })) };
  const cm = { activeMode: 'person', dog: { friends: { pack: [rig] }, stain: { pending: false } } };
  const mesh = scene.getObjectByName('Paw prints');
  prints.update(cm, [], {x: 0,z: 0}, 0);
  assert.ok(mesh.visible && mesh.count === 4);
  for (const f of rig.paws) f.plant = false;
  prints.update(cm, [], {x: 11,z: 0}, 1);
  assert.equal(mesh.count, 20, 'toe detail only when close');
  cover.value = 0;
  prints.update(cm, [], {x: 11,z: 0}, 1.1);
  assert.ok(!mesh.visible);
  prints.dispose();
}

// A passerby can stop, reach the crown of a small or large dog, then
// continue. Use the actual pedestrian and dog poses, including head turns.
for (const b of breeds) {
  const { dog, cm } = setup();
  dog.active = true;
  dressAs(dog.rig,b.index);
  dog.breedChanged();
  cm.setMode('dog');
  dog.position.set(1,0,112);
  dog.teleported();
  const q = {x:1,z:112.8,placed:true,speed:1.4,rig:new PersonRig({ seed:.13 })};
  q.rig.reset(q.x,q.z,Math.PI,dog.ground);
  dog.traffic.peds.push(q);
  const hand = v();
  let strokes = 0;
  for (let i = 0; i < 85; i++) {
    dog.update(.04);
    const pose = q.rig.pet;
    q.rig.update(.04,q.x,q.z,pose?.yaw ?? Math.PI,dog.ground,q,0,true);
    if (pose?.pat > .99) {
      assert.ok(q.rig.handAt(1,hand).distanceTo(pose.target) < .04,b.name);
      strokes++;
    }
  }
  assert.ok(strokes > 20 && !q.rig.pet, 'Finished greeting ' + b.name);
  dog.teleported();
  dog.update(.04);
  assert.ok(q.rig.pet);
  dog.stop();
  assert.ok(!q.rig.pet);
}

// On a sidewalk, either end of the lead offers the same dog. Take
// over the actual rigs, including the walker’s handedness and the
// dog's particular collar, then return to the same spot and heading.
for (const b of breeds) {
  const { dog, cm, p } = setup();
  const me = p.rig, original = dog.rig;
  const side = b.index % 2 ? -1 : 1;
  const q = { x:10,z:118,placed:true,rig:new PersonRig({seed:3.72,scale:.96,female:true}),
    dog:dressAs(dogRig(6),b.index,4) };
  const pet = q.dog, lead = pet.lead;
  q.rig.reset(q.x,q.z,0,dog.ground);
  q.rig.leash = side;
  stepDog(pet,.04,q.x,q.z,0,1,dog.ground,true,side,true);
  dog.traffic.peds.push(q);
  const start = v(q.x,0,q.z-2);
  p.position.copy(start);
  p.heading = .16;
  const label = 'Play as '+b.name;
  assert.equal(dog.playCue,label);
  p.position.set(pet.x,0,pet.z+2);
  assert.equal(dog.playCue,label);
  p.position.set(pet.x,3,pet.z);
  assert.equal(dog.playCue,'');
  p.position.copy(start);
  const blocked = cm.nearColliders;
  cm.nearColliders = () => [{minX:5,maxX:15,minZ:116.9,maxZ:117,maxY:2}];
  assert.equal(dog.playCue,'');
  assert.ok(!dog.enter());
  cm.nearColliders = blocked;
  q.ragdoll = true;
  assert.equal(dog.playCue,'');
  q.ragdoll = false;
  assert.ok(dog.enter());
  assert.equal(dog.rig,pet);
  assert.equal(dog.rig.lead,lead);
  assert.equal(p.rig,q.rig);
  assert.equal(cm.activeMode,'dog');
  assert.ok(!q.placed && dog.owner.led && !dog.enter() && !dog.playCue);
  assert.ok(Math.hypot(dog.position.x-pet.x,dog.position.z-pet.z) < .001);
  cm.keys.forward = 1;
  for (let i = 0; i < 52; i++) {
    dog.update(.04);
    p.rig.update(.04,p.position.x,p.position.z,p.heading,dog.ground,null,0,true);
    dog.afterPose(.04);
    dog.walk.wait(.04,p.crowd,dog.position.x,dog.position.z);
    assert.equal(p.rig.leash,side);
    assert.ok(dog.owner.grip().distanceTo(q.rig.handAt(side === 1 ? 0 : 1,v())) < 1e-5);
    assert.ok(pet.pose.every(Number.isFinite) && q.rig.pose.every(Number.isFinite));
  }
  assert.ok(p.position.distanceTo(start)>4);
  assert.ok(me.pose.every(Number.isFinite));
  if (b.name === 'Black Lab Mix') {
    const rider = new PersonRig(), paddler = new PersonRig();
    const bike = cm.entities.cyclist = { position:v(20,0,120),heading:0,riderRig:rider };
    const boat = cm.entities.kayak = { position:v(60,0,120),heading:0,boat:'kayak',paddlerRig:paddler,ripples:[] };
    cm.updateRipples = () => {};
    dog.board('cyclist');
    cm.setMode('cyclist');
    assert.equal(bike.riderRig,q.rig);
    dog.board('kayak');
    cm.setMode('kayak');
    assert.equal(bike.riderRig,rider);
    assert.equal(boat.paddlerRig,q.rig);
    dog.stop();
    assert.equal(boat.paddlerRig,paddler);
    assert.ok(boat.leftEmpty && !p.riding);
  }
  cm.setMode('person');
  assert.equal(p.rig,me);
  assert.equal(p.heading,.16);
  assert.ok(p.position.equals(start));
  assert.ok(q.placed && !q.rig.pet && q.dog===pet && !pet.play && !dog.walk && dog.rig===original);
}

// Force a full crowd refresh both near and far from the meeting point.
// The selected dog must not be released into the pool or submitted twice.
{
  const { dog, cm, p } = setup();
  let inView = true;
  const crowd = createPedestrianSystem({nodes:[],walkable:()=>true,onSidewalk:()=>true}, {
    player:{active:false}, nearEdges:[],nearSignals:[],visible:()=>inView,nearView:()=>inView
  });
  const { dogs, peds } = crowd;
  dogs.play = dog;
  dog.traffic.dogs = dogs;
  dog.traffic.peds = peds;
  const q = peds[0], d = dogs.take(.58);
  const start = v(1984,0,330);
  p.position.copy(start);
  q.dog = d;
  q.placed = true;
  q.x = start.x+1.5; q.z = start.z;
  q.rig.reset(q.x,q.z,0,dog.ground);
  q.rig.leash = 1;
  stepDog(d,.04,q.x,q.z,0,1,dog.ground,true,1,true);
  assert.ok(dog.enter());
  const free = dogs.available;
  for (let i=0; i<3; i++) {
    // Outside all paths, so no unrelated spawns affect the dog count.
    dog.position.set(20000+i*1000,0,20000);
    dog.teleported();
    dog.update(.04);
    p.rig.update(.04,p.position.x,p.position.z,p.heading,dog.ground,null,0,true);
    dog.afterPose(.04);
    crowd.update(.04,i+1,dog.position.x,dog.position.z,true,true,'dog');
    assert.equal(dogs.available,free);
    assert.ok(!q.placed && q.dog===d && p.rig===q.rig);
    assert.equal(dogs.meshes.reduce((n,m)=>n+(m.name.startsWith('Dogs-')?m.count:0),0),1);
  }
  dog.position.copy(start);
  dog.position.z += 4;
  dog.teleported();
  // The Arb's paths empty out overnight. Count the walkers at midday,
  // so this passes whatever the hour it runs.
  setStreetLife('midday', null);
  crowd.setBusy(1);
  for (let i=0; i<4; i++) crowd.update(.04,4+i*.04,start.x,start.z,true,true,'dog');
  assert.ok(crowd.stats().out>30);
  const end = p.position.clone();
  cm.setMode('person');
  assert.ok(p.position.equals(start));
  assert.ok(q.placed && q.dog===d && !d.play);
  assert.ok(Math.hypot(q.x-end.x,q.z-end.z)<.01);
  crowd.update(.04,5,start.x,start.z,false,true,'person');
  assert.ok(q.placed && q.dog===d && q.rig.leash && d.active);
  assert.ok(Math.hypot(q.x-d.x,q.z-d.z)<2.4);
  // Facing away from the pair must not immediately recycle them when
  // the local crowd thins. Look back, then leave the neighbourhood.
  inView = false;
  crowd.setBusy(.05);
  for (let i=0; i<20; i++) crowd.update(.04,6+i*.04,start.x,start.z,true,true,'person');
  assert.ok(q.placed && q.dog===d);
  inView = true;
  crowd.update(.04,7,start.x,start.z,false,true,'person');
  assert.ok(q.placed && q.dog===d && q.rig.leash && d.active);
  crowd.update(.04,8,20000,20000,true,true,'person');
  assert.ok(!q.placed && !q.dog);
}

// Running at a stranger can't carry the dog through their legs. Leave
// people above the dog (e.g. a footbridge) out of ground-level contact.
{
  const {dog,cm} = setup();
  dog.active = true;
  cm.setMode('dog');
  dog.position.set(1,0,112);
  dog.teleported();
  dog.owner.change('loose');
  const q = {x:1,z:113.7,placed:true,speed:1.4,rig:new PersonRig({ seed:.81 })};
  q.rig.reset(q.x,q.z,Math.PI,dog.ground);
  dog.traffic.peds.push(q);
  cm.keys.boost = cm.keys.forward = 1;
  for (let j = 0; j < 20; j++) dog.update(.08);
  assert.ok(!q.rig.pet && q.z - dog.position.z > .4 && q.z < 114 && !dog.stamina.running);
  q.rig.reset(q.x,q.z,Math.PI,()=>4);
  for (let j = 0; j < 6; j++) dog.update(.08);
  assert.ok(dog.position.z > q.z);
}

// A moving car within reach of the dog may still be >5 m from the
// handler. Use the traffic selection for both the hint and the action.
{
  const {dog,cm} = setup();
  dog.active = true;
  cm.setMode('dog');
  dog.position.set(-19.2,0,112);
  dog.heading = 0;
  dog.teleported();
  const sedan = Object.keys(BODY_SPECS).find(k => BODY_SPECS[k].cabin);
  const car = { x:-19.2,z:116.65,bodyType:sedan,speed:6,edge:true,ay:0 };
  dog.traffic.nearestCar = (x,z,reach,weigh) => Math.hypot(car.x-x,car.z-z) < reach &&
    Number.isFinite(weigh(car,car.ay)) ? car : null;
  assert.equal(dog.interaction,'Ride shotgun');
  assert.equal(cm.enterOrExit().moving,car);
  car.ay = 3;
  assert.equal(cm.enterOrExit(),null);
  car.ay = 0;
  cm.dogContact = () => true;
  assert.equal(cm.enterOrExit(),null);
  cm.dogContact = () => null;
  const parked = { x:-19.2,z:114,kind:sedan,g:0,y:0 };
  cm.nearColliders = () => [{parked}];
  assert.equal(cm.enterOrExit().parked,parked);
  assert.equal(cm.enterOrExit().moving,null);
  parked.gone = true;
  car.speed = 0;
  assert.equal(cm.enterOrExit().moving,car);
  assert.equal(cm.enterOrExit().parked,null);
}

// The same dog stays in a rider's pack and on the bow. Exercise the
// real pedal pose, lean, pitch, head transforms and all four paw targets.
{
  const { dog, cm, car, p } = setup(), ride = dog.companion;
  const bike = cm.entities.cyclist = { type:'cyclist', position:v(-10,0,112), heading:0,
    speed:0, pedalPhase:0, mesh:new THREE.Group(), riderRig:new PersonRig(), leanPivot:new THREE.Group(), bikeFrame:PEDALLED.bicycle };
  const k = cm.entities.kayak = { type:'kayak', position:v(-10,0,125), heading:0, speed:0,
    boat:'kayak', tiltPivot:new THREE.Group(), ripples:[] };
  cm.updateRipples = () => {};
  bike.mesh.add(bike.leanPivot);
  bike.leanPivot.position.copy(bike.position);
  k.tiltPivot.position.copy(k.position);
  ride.material = buildDogParks(cm.scene,[]).hardwareMaterial;
  cm.setMode('dog');
  dog.active = true;
  dog.position.copy(bike.position);
  dog.teleported();
  assert.equal(dog.interaction,'Ride bike');
  assert.equal(cm.enterOrExit().mode,'cyclist');
  const slot = {slot:{kind:'ebike'},x:-10,z:112,d:.1};
  bike.position.z += 5;
  cm.bikeRacks = {nearest:()=>slot};
  assert.equal(cm.enterOrExit().rack,slot);
  cm.bikeRacks = null;
  bike.position.z -= 5;
  const h = v(), inv = new THREE.Matrix4();
  for (const b of breeds) {
    dressAs(dog.rig,b.index);
    dog.breedChanged();
    for (const mode of ['cyclist','kayak']) {
      dog.board(mode,true);
      cm.setMode(mode);
      const d = dog.rig;
      for (let i=0; i<32; i++) {
        const t = i*Math.PI/16;
        bike.leanPivot.rotation.set(.17*Math.sin(t),t,.41*Math.cos(t));
        k.tiltPivot.rotation.set(.14*Math.sin(t),t,.09*Math.cos(t));
        bike.riderRig.ride(bike.leanPivot,t,bike.bikeFrame);
        ride.update(.04);
        assert.equal(dog.rideMode,mode);
        assert.ok(d.pose.every(Number.isFinite));
        h.set(0,.83,.37).applyMatrix4(d.head).applyMatrix4(inv.copy(ride.matrix).invert());
        if (mode === 'cyclist') {
          assert.ok(ride.gear.wear.matrixWorld.equals(d.head), 'Goggles follow the head');
          const nose = v(0,.716,.564).applyMatrix4(d.head);
          const gaze = v(0,0,1).transformDirection(d.head);
          const forward = v(0,0,1).transformDirection(bike.leanPivot.matrixWorld);
          assert.ok(gaze.dot(forward) > .42, 'Looking along the road ' + b.name);
          assert.ok(h.y > .4 && h.x < -.12 && nose.distanceTo(bike.riderRig.headPosition) > .18,
            'Clear the helmet over the right shoulder ' + b.name);
          assert.ok(d.paws[0].p.y > .25 && d.paws[1].p.z < 0, 'Over the rim ' + b.name);
        } else {
          assert.ok(h.z > .95 && h.y > .56 && d.paws.every(f => f.p.y === .35), 'Bow ' + b.name);
        }
      }
      assert.ok(ride.gear.base.matrixWorld.equals(ride.matrix));
      for (const mesh of [ride.gear.base,ride.gear.wear]) {
        assert.equal(mesh.material,ride.material);
        assert.ok(mesh.visible && mesh.geometry.attributes.position.array.every(Number.isFinite));
      }
    }
  }
  cm.riverPeople = {nearest:()=>({kind:'tube',d:.1})};
  const out = cm.enterOrExit();
  assert.equal(out.mode,'person');
  cm.setMode('dog',out.exit);
  assert.ok(dog.active && !dog.riding && !ride.kit.wear.visible && !ride.pack.base.visible);
  assert.ok(dog.owner.led && dog.position.distanceTo(p.position) > .6);
  assert.equal(dog.interaction,'Ride in kayak');
  assert.equal(cm.enterOrExit().rack,null);
  const beach = {x:dog.position.x,z:dog.position.z,d:0,i:0};
  cm.kayakLaunches = {nearest:()=>beach};
  assert.equal(cm.enterOrExit().beach,beach);
  cm.kayakLaunches = null;
  k.position.z += 20;
  cm.carLook = {kind:'bicycle'};
  car.position.copy(dog.position);
  car.bike = true;
  car.speed = 0;
  assert.equal(dog.interaction,'Ride bike');
  dog.board('car');
  cm.setMode('car');
  p.rig.ride(car.chassisPivot,1,PEDALLED.bicycle);
  ride.update(.04);
  assert.ok(car.dogRider && ride.pack.wear.visible && !car.dogPassenger);
  dog.board('cyclist');
  cm.setMode('cyclist');
  cm.solidAt = () => false;
  p.cameraTargetOffset = v();
  p.chaseDistance = p.chaseHeight = 1;
  bike.leanPivot.rotation.set(0,0,0);
  p.prevX = 661; p.prevZ = -912; // last on foot at Broadway
  cm.throwRider(9);
  assert.ok(p.prevX === p.position.x && p.prevZ === p.position.z);
  assert.ok(dog.active && dog.riding && !car.dogRider && !bike.dogRider && p.fallen);
  assert.equal(cm.activeMode,'person');
  let high = 0, down = false;
  for (let i=0; i<210 && p.fallen; i++) {
    const {x,z} = p.position;
    cm.updatePerson(.025,i*.025);
    assert.ok(p.prevX === x && p.prevZ === z);
    if (!p.fallen) break;
    ride.update(.025);
    high = Math.max(high,dog.position.y);
    down ||= !dog.airborne;
    assert.ok(dog.rig.pose.every(Number.isFinite) && ride.pack.wear.visible);
  }
  assert.ok(high > 1.1 && down && dog.position.z > bike.position.z+2, 'Flying, then safely on paws');
  assert.ok(dog.active && !dog.riding && !p.fallen && !ride.pack.base.visible && !ride.pack.wear.visible);
  assert.equal(cm.activeMode,'dog');

  // A second impact with a wall deflects the airborne dog. Its snout
  // should clear the wall and its new velocity point away from it.
  const resolve = cm.dogContact;
  cm.dogContact = (at,radius) => { at.z = Math.min(118-radius,at.z); };
  dog.position.set(0,1,117.3);
  dog.heading = 0;
  dog.riding = dog.airborne = true;
  dog.vy = 2; dog.speed = 20;
  dog.advance(.08,9.81);
  assert.ok(dog.position.z < 118-.62*dog.rig.breed.scale && Math.cos(dog.heading) < 0 && dog.speed < 3);
  cm.dogContact = resolve;
  dog.riding = dog.airborne = false;
  for (const level of [.91,2]) {
    setPools({ wet: () => ({level}) });
    k.position.y = level;
    dog.board('kayak');
    cm.setMode('kayak');
    cm.setMode('dog');
    assert.ok(dog.swim && dog.position.y === level);
    assert.equal(p.swimming,level > 1.3);
    assert.ok(Math.hypot(p.position.x-dog.position.x,p.position.z-dog.position.z) > 1,
      'The dog clears a wading or swimming handler on dismount');
    assert.equal(dog.interaction,'Ride in kayak');
    setPools(null);
  }
  dog.board('kayak');
  cm.setMode('kayak');
  cm.setMode('person');
  assert.ok(!dog.active && !dog.riding && !ride.kit.base.visible);
}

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

// Aircraft seats, release and canopy controls use the real character
// rigs, shared parachute meshes and the same F interaction as a car.
{
  const { cm, p, dog } = setup(), ride = dog.companion;
  const h = cm.entities.helicopter = { type:'helicopter', craft:'helicopter',
    position:v(-40,0,105), heading:0, mesh:new THREE.Group(), tiltPivot:new THREE.Group(),
    speed:0, verticalSpeed:0, leftEmpty:true };
  h.mesh.add(h.tiltPivot);
  ride.material = buildDogParks(cm.scene,[]).hardwareMaterial;
  cm.helicopterFloor = () => 0;
  cm.resolveHorizontalCollision = () => {};
  p.cameraTargetOffset = v(0,1,0);
  p.chaseDistance = 3;
  p.chaseHeight = 1;
  const canopy = cm.parachute();
  cm.setMode('dog');
  dog.active = true;
  dog.position.copy(h.position);
  dog.teleported();
  assert.equal(dog.interaction,'Ride in helicopter');
  const pad = { kind:'plane', x:-40,z:105,d:.5,i:6 };
  h.position.z += 20;
  cm.airport = { nearest: () => pad };
  assert.equal(cm.enterOrExit(null,null,true).pad,pad);
  assert.equal(dog.interaction,'Ride in plane');
  cm.airport = null;
  h.position.z -= 20;
  assert(!cm.enterOrExit().pad);
  const head = v(), inv = new THREE.Matrix4();
  for (const b of breeds) {
    dressAs(dog.rig,b.index);
    dog.breedChanged();
    for (const craft of ['helicopter','plane']) {
      h.craft = craft;
      h.position.set(-40,0,105);
      dog.board('helicopter');
      cm.setMode('helicopter');
      h.mesh.position.copy(h.position);
      h.tiltPivot.rotation.set(.21,.55,-.29);
      dog.afterPose(.03);
      const flight = ride.air;
      assert(dog.riding && h.dogRider && flight.gear.wear.visible);
      head.set(0,.75,.48).applyMatrix4(dog.rig.head).applyMatrix4(inv.copy(h.tiltPivot.matrixWorld).invert());
      assert(head.x < (craft === 'plane' ? -.55 : -1.08), b.name+' head outside '+craft);
      assert(head.y > (craft === 'plane' ? 2.09 : 1.08) && head.y < (craft === 'plane' ? 2.52 : 1.75));
      assert(!cm.enterOrExit(null,null,true));
      assert.equal(cm.enterOrExit().mode,'person');
      cm.setMode('dog');
      assert(!dog.riding && !h.dogRider && !flight.gear.wear.visible);
    }
  }
  // The Big House has one enclosing footprint. It is a wall to a
  // dog on the street, but cannot squeeze the two parachutists
  // together or eject either of them once inside the bowl.
  const { STADIUM:{cx,cz} } = await import('../../Web/js/stadium-shape.js');
  const stadium = {stadium:true,minX:cx-110,maxX:cx+110,minZ:cz-140,maxZ:cz+140,maxY:45};
  cm.nearColliders = () => [stadium];
  for (const craft of ['helicopter','plane']) {
    h.craft = craft;
    if (craft === 'helicopter') h.position.set(cx,52,cz);
    else h.position.set(-40,52,105);
    h.speed = 13;
    dog.board('helicopter');
    cm.setMode('helicopter');
    const flight = ride.air;
    cm.keys.up = 1;
    const exit = cm.enterOrExit();
    assert.equal(exit.jump,'chute');
    cm.setMode(exit.mode);
    cm.bailOut(exit.jump);
    assert(dog.active && !h.dogRider && p.chute && flight.diving);
    // A screen tap can start and finish between two animation frames.
    // Keep the helicopter's held ascend test and use taps on the plane.
    const touch = craft === 'plane';
    cm.resetInput();
    let opened = false, folded = false;
    for (let i=0; i<740 && p.chute; i++) {
      const press = i === 30 || i === 92 || i === 122;
      if (!touch) cm.keys.up = +(i < 24 || press);
      else if (press) {
        cm.setTouchInput('up', 1);
        cm.setTouchInput('up', 0);
      }
      cm.keys.left = +(i >= 30 && i < 88);
      cm.updateChute(1/60);
      dog.afterPose(1/60);
      if (!p.chute) break;
      if (press) assert.equal(p.chute.pulled, i !== 92, craft + ' missed canopy press at ' + i);
      assert.equal(!!flight.canopy?.visible,canopy.visible);
      if (i < 30) assert(!canopy.visible, 'climbing is not a pull');
      if (i === 121) folded = !canopy.visible;
      if (p.chute.open === 1) {
        assert.equal(flight.canopy.children[0].geometry,canopy.children[0].geometry);
        assert(flight.canopy.scale.x < .5 && flight.canopy !== canopy);
        if (p.position.y > 8) assert(dog.position.distanceTo(p.position)>4.25);
        if (i > 122) opened = true;
      }
    }
    assert(opened && folded);
    assert(!flight.canopy.visible && !flight.gear.wear.visible && !flight.gear.base.visible);
    assert(dog.active && !dog.riding && !p.chute && dog.owner.led && cm.activeMode === 'dog');
    assert(dog.owner.distance > .65 && dog.owner.distance < 2.7);
    assert.equal(dog.rig.breed.index,breeds.at(-1).index);
    if (craft === 'helicopter') {
      const pos = dog.position.clone();
      dog.advance(1/60,17);
      assert(dog.position.distanceTo(pos) < .01);
      assert.equal(cm.dogSight(pos,v(pos.x,pos.y+1,pos.z+4)),1);
      // A solid post inside the footprint still stops both dog and lens.
      const post = {solid:true,minX:pos.x-.2,maxX:pos.x+.2,minZ:pos.z+1.5,maxZ:pos.z+1.9,maxY:3};
      cm.nearColliders = () => [stadium,post];
      assert.equal(cm.dogContact(v(pos.x,pos.y,pos.z+1.6),.3,.75,true),post);
      assert(cm.dogSight(pos,v(pos.x,pos.y+1,pos.z+4)) < .5);
    }
  }
  h.position.set(-40,2,105);
  dog.board('helicopter');
  cm.setMode('helicopter');
  const exit = cm.enterOrExit();
  assert.equal(exit.jump,'drop');
  cm.setMode(exit.mode);
  cm.bailOut(exit.jump);
  dog.afterPose(.03);
  assert(!p.chute && !ride.air.canopy.visible && dog.riding);
  p.position.y = 0; p.grounded = true;
  dog.afterPose(.03);
  assert.equal(cm.activeMode,'dog');
  assert(dog.owner.led && !dog.riding);
}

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
