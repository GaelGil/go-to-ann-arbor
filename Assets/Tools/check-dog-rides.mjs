// Run with node Assets/Tools/check-dog-rides.mjs from the project root.
import './offline-scene.mjs';
import assert from 'node:assert/strict';
const THREE = await import('three/webgpu');
const { setup, v } = await import('./dog-fixture.mjs');
const { breeds, dressAs } = await import('../../Web/js/dog-walking.js');
const { createSpecialEntity } = await import('../../Web/js/special-vehicles.js');
globalThis.__menorahWatch?.unref();

function onPaws() {
  const g = setup();
  g.cm.setMode('dog');
  g.dog.active = true;
  g.dog.position.set(-1.63,0,112);
  g.dog.heading = Math.PI/2;
  g.dog.teleported();
  return g;
}

function dismount(cm,dog) {
  const b = dog.rig.breed;
  const out = cm.enterOrExit();
  assert.equal(out.mode,'person');
  cm.setMode('dog',out.exit);
  assert.equal(dog.rig.breed,b);
  assert.ok(dog.active && !dog.riding && !dog.rig.play.ride);
  assert.ok(dog.position.distanceTo(dog.owner.human.position) > .6);
}

// A trailhead buggy becomes the player's car. Both seats should stay
// inside its cage on a banked turn, including at full suspension travel.
{
  const { cm,dog,p,car } = onPaws(), ride = dog.companion;
  const group = new THREE.Group();
  group.position.set(0,0,112);
  const special = { x:0,z:112,yaw:0,d:.55,v:{kind:'buggy',group,collider:{}} };
  cm.specials = { nearest:()=>special };
  assert.equal(dog.interaction,'Ride in buggy');
  assert.equal(cm.enterOrExit().special,special);
  cm.specials = null;
  cm.carLook = { kind:'buggy' };
  Object.assign(car,createSpecialEntity(cm.carLook,new THREE.Group()));
  car.mesh.position.copy(car.position.copy(group.position));
  const d = dog.rig, inv = new THREE.Matrix4(), head = v();
  for (const b of breeds) {
    dressAs(d,b.index);
    dog.breedChanged();
    dog.board('car');
    cm.setMode('car');
    assert.ok(car.dogRider && !car.dogPassenger && !ride.packed);
    for (let i=0;i<16;i++) {
      const a = i*Math.PI/8;
      car.mesh.rotation.y = car.heading = a;
      car.steerAngle = .5*Math.cos(a);
      car.chassisPivot.position.y = .17*Math.sin(a);
      car.chassisPivot.rotation.set(.26*Math.sin(a),0,.25*Math.cos(a));
      p.rig.perch(car.cab.seat,car.cab.driver(car,.04));
      ride.update(.04);
      assert.ok(d.pose.every(Number.isFinite));
      inv.copy(car.chassisPivot.matrixWorld).invert();
      head.set(0,.83,.37).applyMatrix4(d.head).applyMatrix4(inv);
      const driver = p.rig.headPosition.clone().applyMatrix4(inv);
      assert.ok(driver.x > .16 && driver.y < 1.8 && head.x < -.1 && head.y > 1 && head.y < 1.8,b.name);
      assert.ok(d.paws.every(f=>f.p.x<0 && Math.abs(f.p.y-.78)<.001 && f.p.z < -.1),b.name);
    }
  }
  dismount(cm,dog);
  assert.ok(!car.dogRider && dog.owner.led);
  assert.equal(dog.interaction,'Ride in buggy');
  assert.equal(cm.enterOrExit().special,null);
}
// Each source must survive polling the other candidates before F uses
// its token. Pass through the same retrieval path a walker would use.
{
  const { cm,dog } = onPaws();
  const { x,z } = dog.position;
  const sources = [
    ['livery','boat','pedal','Ride in pedal boat'],
    ['docks','tied','canoe','Ride in canoe'],
    ['docks','tied','rowboat','Ride in rowboat'],
    ['riverPeople','river','tube','Ride on tube']
  ];
  for (const [owner,key,kind,label] of sources) {
    cm[owner] = {nearest(a,b,reach,filter,result) {
      assert.ok(!filter || filter === kind);
      return Object.assign(result,{ x,z,i:3,d:.12,kind });
    }};
    assert.equal(dog.interaction,label);
    const choice = cm.enterOrExit();
    assert.equal(choice[key].i,3);
    for (const [,other] of sources) if (other!==key) assert.equal(choice[other],null);
    cm[owner] = null;
  }
  const hull = {x,z,yaw:0}, off = {x,z,d:.25,t:{},at:hull};
  cm.truckRigs = {boatAfloat:()=>off, nearestBoat:()=>({x,z,d:1,b:hull})};
  assert.equal(cm.enterOrExit().launch,off);
  cm.ownBoatAfloat = ()=>({fromX:x,fromZ:z,yaw:0});
  cm.entities.car.trailer = {thex:42};
  assert.equal(cm.enterOrExit().launch.thex,42);
  cm.ownBoatAfloat = cm.truckRigs.boatAfloat = ()=>null;
  assert.equal(dog.interaction,'Ride in motorboat');
  assert.equal(cm.enterOrExit().runabout,hull);
  assert.equal(cm.enterOrExit().launch,null);
}

// Exercise the actual hull transforms and the shared flotation vest.
// Skip the deck pad in molded seats and when sitting on the rider's lap.
{
  const { cm,dog } = onPaws(), k = cm.entities.kayak = {
    type:'kayak',position:v(0,0,112),heading:0,speed:0,ripples:[],tiltPivot:new THREE.Group()
  };
  const ride = dog.companion;
  ride.material = new THREE.MeshBasicNodeMaterial({vertexColors:true});
  cm.updateRipples = ()=>{};
  const inv = new THREE.Matrix4();
  for (const kind of ['canoe','rowboat','tube','paddleboat','motorboat','kayak']) {
    k.boat = kind;
    k.tiltPivot.position.copy(k.position);
    dog.position.set(-1.65,0,112);
    dog.teleported();
    assert.equal(cm.enterOrExit().mode,'kayak');
    const pad = kind==='canoe' || kind==='rowboat' || kind==='kayak';
    for (const b of breeds) {
      dressAs(dog.rig,b.index);
      dog.breedChanged();
      dog.board('kayak');
      cm.setMode('kayak');
      for (let i=0;i<8;i++) {
        const a = i*Math.PI/4;
        k.tiltPivot.rotation.set(.16*Math.cos(a),a,.11*Math.sin(a));
        k.heading = a;
        ride.update(.04);
        const d = dog.rig;
        assert.ok(d.pose.every(Number.isFinite));
        assert.equal(ride.kit.base.visible,pad);
        assert.ok(ride.kit.wear.visible && ride.kit.wear.matrixWorld.equals(new THREE.Matrix4().multiplyMatrices(ride.matrix,d.torso)));
        const head = v(0,.83,.37).applyMatrix4(d.head).applyMatrix4(inv.copy(k.tiltPivot.matrixWorld).invert());
        assert.ok(head.y>.38 && d.paws.every(f=>f.p.y>.1),kind+' '+b.name);
        if (pad) assert.ok(head.z>.9);
        if (kind==='paddleboat') assert.ok(head.x<-.14);
        if (kind==='motorboat') assert.ok(head.x>.25);
        if (kind==='tube') assert.ok(d.paws.every(f=>f.p.z<.62 && f.p.z>.12));
      }
    }
    dismount(cm,dog);
    assert.ok(!k.dogRider && !ride.kit.wear.visible && !ride.kit.base.visible);
  }
}
// Rental scooters, passing riders and the last ride share the same pack.
// A moving target must still be the exact one that won the prompt.
{
  const { cm,p,dog,car } = onPaws();
  const { motoRiderPose } = await import('../../Web/js/motorcycles.js');
  const ride = dog.companion;
  ride.material = new THREE.MeshBasicNodeMaterial({vertexColors:true});
  const rental = { x:-1,z:112,d:.63,from:{},slot:{} };
  cm.scooters = {nearest:()=>rental};
  assert.equal(dog.interaction,'Ride e-scooter');
  assert.equal(cm.enterOrExit().rack,rental);
  cm.scooters = null;
  for (const kind of ['escooter','hoverboard']) {
    const moving = {bodyType:kind,x:0,z:112};
    dog.position.set(-1.6,0,112);
    dog.teleported();
    car.position.set(12,0,112);
    dog.traffic.nearestCar = (x,z,reach,rate)=>Number.isFinite(rate(moving,0)) ? moving : null;
    const prompt = kind==='escooter' ? 'Ride e-scooter' : 'Ride hoverboard';
    assert.equal(dog.interaction,prompt);
    assert.equal(cm.enterOrExit().moving,moving);
    assert.equal(cm.enterOrExit().rack,null);
    dog.traffic.nearestCar = null;
    car.mesh.position.copy(car.position.set(0,0,112));
    cm.carLook = {kind};
    car.bike = car.quiet = true;
    car.wheels = [];
    car.boxW = .28; car.boxL = .6;
    for (const b of breeds) {
      dressAs(dog.rig,b.index);
      dog.breedChanged();
      dog.board('car');
      cm.setMode('car');
      car.chassisPivot.rotation.set(.08,0,.13);
      p.rig.perch(car.chassisPivot,motoRiderPose(kind));
      ride.update(.04);
      assert.ok(ride.packed && ride.pack.base.visible && ride.pack.wear.visible && car.dogRider);
      assert.ok(dog.rig.pose.every(Number.isFinite));
      assert.ok(v(0,0,1).transformDirection(dog.rig.head).z>.42);
    }
    dismount(cm,dog);
    assert.equal(dog.interaction,prompt);
    assert.equal(cm.enterOrExit().moving,null);
    assert.ok(!ride.pack.base.visible && !ride.pack.wear.visible);
  }
}
// Reach the sides of long vehicles, respect obstructions, and verify the
// window fit through a turn, for both construction and airport equipment.
{
  const { DOG_CABS } = await import('../../Web/js/dog-seats.js');
  const { GROUND_KINDS } = await import('../../Web/js/airport.js');
  const { SPECIALS } = await import('../../Web/js/special-vehicles.js');
  for (const kind of ['wrecker','rollback','dumptruck','snowplow','semi','excavator','tug','stairtruck','fueltruck']) {
    const {cm,dog,car,p} = onPaws(), ride = dog.companion;
    const seat = DOG_CABS[kind], at = {x:0,z:112,d:.44,yaw:0};
    const ground = GROUND_KINDS.has(kind);
    let source;
    if (ground) {
      source = 'ground'; at.kind = kind;
      cm.airport = {nearest:()=>null,nearestGround:()=>at};
    } else if (kind==='semi') {
      source = 'semi'; at.rig = {};
      cm.truckRigs = {nearest:()=>at};
    } else if (SPECIALS[kind]) {
      source = 'special'; at.v = {kind};
      cm.specials = {nearest:()=>at};
    } else {
      source = 'machine'; at.machine = {kind};
      cm.roadWork = {nearestMachine:()=>at};
    }
    dog.position.z += seat.z ?? 0;
    dog.teleported();
    assert.equal(dog.interaction,seat.label);
    assert.equal(cm.enterOrExit()[source],at);
    const clear = dog.trail.clear;
    dog.trail.clear = ()=>false;
    assert.equal(cm.enterOrExit(),null);
    dog.trail.clear = clear;
    cm.specials = cm.airport = cm.roadWork = cm.truckRigs = null;
    if (kind==='semi' || kind==='rollback') {
      const moving = {bodyType:kind,x:0,z:112};
      dog.traffic.nearestCar = (x,z,reach,rate)=>Number.isFinite(rate(moving,0)) ? moving : null;
      assert.equal(cm.enterOrExit().moving,moving);
      dog.traffic.nearestCar = null;
    }
    const look = cm.carLook = {kind}, root = new THREE.Group();
    const made = SPECIALS[kind] ? createSpecialEntity(look,root) :
      kind==='semi' ? cm.createRigEntity(look,root) : cm.createMachineEntity(look,root);
    Object.assign(car,made);
    car.mesh.position.copy(car.position.set(0,0,112));
    const inv = new THREE.Matrix4();
    for (const b of breeds) {
      dressAs(dog.rig,b.index);
      dog.breedChanged();
      dog.board('car');
      cm.setMode('car');
      for (let i=0;i<8;i++) {
        const a = i*Math.PI/4;
        car.mesh.rotation.y = car.heading = a;
        car.chassisPivot.rotation.set(.12*Math.sin(a),0,.09*Math.cos(a));
        if (kind==='tug') p.rig.perch(car.cab.seat,car.cab.driver(car,.04));
        ride.update(.04);
        const d = dog.rig;
        assert.ok(d.pose.every(Number.isFinite));
        assert.ok(!ride.packed && !car.dogPassenger && car.dogRider);
        inv.copy(car.chassisPivot.matrixWorld).invert();
        const head = v(0,.78,.39).applyMatrix4(d.head).applyMatrix4(inv);
        const nose = v(0,.716,.564).applyMatrix4(d.head).applyMatrix4(inv);
        if (kind==='tug') {
          assert.ok(head.y<1.96 && head.x<-.25 && p.rig.headPosition.clone().applyMatrix4(inv).y<1.96);
        } else {
          assert.ok(nose.x < -seat.width && head.y>seat.sill && head.y<seat.sill+.65,kind+' '+b.name);
          assert.ok(d.paws.slice(0,2).every(f=>f.p.x < -seat.width && Math.abs(f.p.y-seat.sill)<.005));
        }
      }
    }
    car.mesh.rotation.y = car.heading = 0;
    dismount(cm,dog);
    if (ground) cm.airport = {nearest:()=>null,nearestGround:()=>at};
    assert.equal(dog.interaction,seat.label);
    assert.equal(cm.enterOrExit()[source],ground ? at : null);
  }
}
// Each door of a route bus offers a different ride. The scheduled
// passenger frame is written after the controller finishes its step.
{
  const {cm,dog,car,p} = onPaws(), ride = dog.companion;
  const { makeAccessories } = await import('../../Web/js/avatar-accessories.js');
  p.cameraTargetOffset = v();
  p.avatar = makeAccessories(cm.scene,'handler',0);
  p.earbuds = new THREE.Group();
  let driver = true;
  dog.traffic.driveBus = (x,z,reach,peek) => peek && driver && Math.abs(x-dog.position.x)<.01 && reach===2.5;
  dog.traffic.boardBus = (x,z,reach,peek) => peek && reach===5;
  assert.ok(cm.enterOrExit().bus);
  assert.equal(dog.interaction,'Drive the bus');
  driver = false;
  assert.ok(cm.enterOrExit().onBus && !cm.enterOrExit().bus);
  assert.equal(dog.interaction,'Board the bus');
  const bus = {frame:new THREE.Matrix4(),x:2,z:112,yaw:0,doorX:-.55,doorZ:116.7};
  const inv = new THREE.Matrix4(), batch = {submit(){}};
  for (const b of breeds) {
    dressAs(dog.rig,b.index);
    dog.breedChanged();
    ride.board('person','bus');
    cm.setMode('person');
    cm.getOnBus(bus);
    assert.equal(dog.rideMode,'person');
    assert.ok(p.onBus && p.dogRider);
    for (let i=0; i<4; i++) {
      cm.viewInside = !!(i%2);
      dog.afterPose(.04);
      bus.frame.makeRotationY(i*1.47).setPosition(2+i,1,112);
      dog.drawDogs(batch);
      assert.equal(p.mesh.visible,!cm.viewInside);
      assert.ok(dog.rig.pose.every(Number.isFinite) && p.rig.pose.every(Number.isFinite));
      inv.copy(bus.frame).invert();
      const dogHead = v(0,.78,.39).applyMatrix4(dog.rig.head).applyMatrix4(inv);
      const humanHead = p.rig.headPosition.clone().applyMatrix4(inv);
      assert.ok(humanHead.x<-.81 && dogHead.x>-.74 && dogHead.x<-.32 && dogHead.z<1.95,b.name);
    }
  }
  cm.getOffBus(bus);
  cm.setMode('dog');
  assert.ok(!p.onBus && !p.dogRider && !ride.activity && !dog.riding && dog.active);
  assert.ok(dog.owner.distance<1.4);
  delete dog.traffic.boardBus;
  assert.ok(!cm.enterOrExit());
  cm.carLook = {kind:'bus',hex:0x13408d,style:8198};
  Object.assign(car,createSpecialEntity(cm.carLook,new THREE.Group()));
  car.mesh.position.copy(car.position.set(0,0,112));
  for (const b of breeds) {
    dressAs(dog.rig,b.index);
    dog.breedChanged();
    dog.board('car');
    cm.setMode('car');
    ride.update(.04);
    assert.ok(!ride.packed && !ride.activity && !ride.transit);
    assert.ok(dog.rig.pose.every(Number.isFinite));
    assert.ok(dog.rig.paws.every(f=>f.p.x<-.64 && f.p.z>2.97 && f.p.z<4.08));
  }
  dismount(cm,dog);
  assert.equal(dog.interaction,'Drive the bus');
}
// A freight engine and either end of a push-pull passenger train.
// The car proxy is at a different origin from the rotating locomotive.
{
  const { makeAccessories } = await import('../../Web/js/avatar-accessories.js');
  const { CAB_EYES } = await import('../../Web/js/rail-cab.js');
  for (const [kind,reverse] of [['charger',false],['charger',true],['diesel',false]]) {
    const {cm,dog,car,p} = onPaws();
    p.earbuds = new THREE.Group();
    p.avatar = makeAccessories(cm.scene,'handler',0);
    const mesh = new THREE.Group();
    const t = {label:'local',cars:[{kind,mesh,reverse,cab:2}],v:0};
    const at = {t,back:reverse,x:0,z:112,d:.38};
    cm.railways = {
      nearestCab:(x,z,y,reach)=> !t.driven && reach===3 ? at : null,
      take:(train,back)=>{assert.equal(train,t);assert.equal(back,reverse);t.driven=true;},
      cab:()=>({x:0,y:.2,z:112,heading:0}),flipped:()=>reverse
    };
    assert.equal(dog.interaction,'Ride in train cab');
    const {train} = cm.enterOrExit();
    assert.ok(cm.boardTrain(train.t,train.back));
    for (const b of breeds) {
      dressAs(dog.rig,b.index);
      dog.breedChanged();
      dog.board('car');
      cm.setMode('car');
      for (let i=0; i<3; i++) {
        mesh.position.set(i+5,-.2,106);
        mesh.rotation.set(.071,i*.876,.022);
        cm.viewInside = i===1;
        dog.afterPose(.034);
        assert.equal(p.mesh.visible,!cm.viewInside);
        assert.ok(p.rig.pose.every(Number.isFinite) && dog.rig.pose.every(Number.isFinite));
        const inv = mesh.matrixWorld.clone().invert();
        const a = p.rig.headPosition.clone().applyMatrix4(inv);
        const d = v(0,.78,.39).applyMatrix4(dog.rig.head).applyMatrix4(inv);
        const eye = CAB_EYES[kind], sign = reverse ? -1 : 1;
        assert.ok(a.x*sign<-.37 && d.x*sign>.24 && Math.abs(d.z*sign-eye.z)<.49,b.name);
        assert.ok(d.y>eye.y-.64 && d.y<eye.y+.38);
      }
    }
    t.v = 8;
    assert.equal(cm.enterOrExit(),null);
    t.v = 0;
    dismount(cm,dog);
    assert.equal(dog.interaction,'Ride in train cab');
    assert.equal(cm.enterOrExit().train,null);
  }
}
// A sled and its dog follow the very same runner plane. Keep a route
// back to the same breed on retries, stepping off and a thaw.
{
  const { Sledding } = await import('../../Web/js/sledding.js');
  const { SLED_HILLS } = await import('../../Web/js/sled-run.js');
  const {cm,dog,p} = onPaws();
  const sled = new Sledding({scene:cm.scene,cm,onChange(){},cameraSystem:{setCameraPreset(){}},skids:{powder(){}}});
  cm.resolveHorizontalCollision = ()=>{};
  const ride = dog.companion;
  for (const [i,b] of breeds.entries()) {
    const h = SLED_HILLS[i%SLED_HILLS.length];
    dressAs(dog.rig,b.index);
    dog.breedChanged();
    dog.position.set(h.x,0,h.z);
    dog.heading = h.heading;
    dog.teleported();
    assert.ok(!cm.enterOrExit());
    sled.setOpen(true);
    assert.equal(dog.interaction,'Sled');
    assert.equal(cm.enterOrExit().hill,h);
    sled.start(h);
    assert.ok(dog.active && p.sled && p.dogRider && ride.activity==='sled');
    assert.equal(cm.activeMode,'person');
    const run = sled.run;
    for (let j=0; j<8; j++) {
      run.heading = .88*j;
      run.pitch = .32*Math.cos(j);
      run.roll = .12*Math.sin(j);
      run.steer = Math.sin(j);
      run.tuck = j/8;
      run.speed = 2*j;
      run.pushAge = .105*j;
      sled.place(p);
      p.rig.perch(p.sled.root,p.sled.pose);
      dog.afterPose(.04);
      const inv = sled.root.matrixWorld.clone().invert();
      assert.ok(p.rig.pose.every(Number.isFinite) && dog.rig.pose.every(Number.isFinite));
      assert.ok(ride.matrix.equals(sled.root.matrixWorld));
      assert.ok(ride.paws.every(f=>Math.abs(f.x)<.17 && f.z>0 && f.z<.49));
      const top = v(0,.78,.39).applyMatrix4(dog.rig.head).applyMatrix4(inv);
      assert.ok(top.z>.15 && top.y>.4 && top.y<1);
    }
    sled.retry();
    assert.notEqual(sled.run,run);
    assert.ok(dog.riding && p.sled && dog.rig.breed===b);
    sled.quit(true);
    assert.equal(cm.activeMode,'dog');
    assert.ok(!p.sled && !p.dogRider && !dog.riding && dog.active);
    assert.equal(dog.interaction,'Sled again');
    sled.start(h);
    sled.setOpen(false);
    assert.ok(!sled.active && !dog.riding && dog.active && cm.activeMode==='dog');
  }
  // A hard stop releases the dog at the bow and hands control back
  // after the handler recovers, rather than leaving a phantom passenger.
  const b = dog.rig.breed;
  cm.solidAt = () => false;
  p.cameraTargetOffset = v();
  sled.setOpen(true);
  sled.start(SLED_HILLS[0]);
  p.rig.perch(p.sled.root,p.sled.pose);
  dog.afterPose(.04);
  const launch = p.position.clone();
  sled.run.crash = 10;
  sled.crash();
  assert.ok(!p.dogRider && p.fallen && !p.sled && dog.riding && !ride.activity);
  let airborne = false;
  for (let i=0; i<210 && p.fallen; i++) {
    cm.updatePerson(.025,i*.025);
    if (!p.fallen) break;
    dog.afterPose(.025);
    airborne ||= dog.airborne;
    assert.ok(dog.rig.pose.every(Number.isFinite));
  }
  assert.ok(airborne && !p.fallen && !dog.riding && !dog.airborne && dog.active);
  assert.ok(dog.position.distanceTo(launch)>2);
  assert.equal(cm.activeMode,'dog');
  assert.equal(dog.rig.breed,b);
  sled.dispose();
}
// The leash and tow share a touch button, and the bus passenger and
// sled rider share the walking controller. Only expose usable actions.
{
  const { TouchControls } = await import('../../Web/js/touch-controls.js');
  const { cm,p,car } = onPaws();
  const button = action => ({ 'data-touch-action':action,
    setAttribute(key,value){ this[key] = value; }, getAttribute(key){ return this[key]; } });
  const up = button('up'), horn = button(), tow = button(), getInOut = button();
  const tc = Object.assign(Object.create(TouchControls.prototype), {
    controller:cm, root:{querySelector(){return null;}}, reset(){}, up,horn,tow,getInOut,buttons:[up]
  });
  tc.setMode('dog');
  tc.setTow('Slip leash');
  assert.ok(!tow.hidden);
  tc.setMode('car');
  assert.ok(tow.hidden && !horn.hidden && horn['aria-label']==='Bark');
  tc.setTow('Lift the car');
  assert.ok(!tow.hidden && tow['aria-label']==='Lift the car');
  car.train = {};
  tc.setMode('car');
  assert.ok(tow.hidden && up['aria-label']==='Emergency brake');
  tc.setMode('person');
  p.onBus = true;
  tc.setGetOutWords('Get off');
  assert.ok(up.hidden && !getInOut.hidden && !horn.hidden);
  p.onBus = false;
  p.sled = {};
  tc.setMode('person');
  assert.ok(!up.hidden && up['aria-label']==='Back to top');
  p.sled = null;
  tc.setMode('dog');
  assert.ok(!up.hidden && up['aria-label']==='Jump');
}
// Docks sit above the river mask. The owner and dog need two dry
// positions when boarding or disembarking, even on a narrow pier.
{
  const {setPools} = await import('../../Web/js/terrain.js');
  for (const source of ['livery','docks']) {
    const {cm,dog,p} = onPaws(), pool = {level:0};
    const onDeck = (x,z) => Math.abs(x-1.5)<.62 && Math.abs(z-112)<4;
    cm[source] = {dockTop:(x,z)=>onDeck(x,z) ? .22 : -Infinity};
    cm.personFloor = cm.getGroundHeight = (x,z)=>onDeck(x,z) ? .22 : -2;
    cm.entities.kayak = {type:'kayak',boat:'canoe',position:v(0,0,112),heading:0,speed:0,ripples:[],tiltPivot:new THREE.Group()};
    cm.updateRipples = ()=>{};
    setPools({at:()=>pool});
    assert.ok(cm.openWater(0,112,.19) && !cm.openWater(1.5,112,.19));
    dog.position.set(1.5,.22,112);
    dog.heading = -Math.PI/2;
    dog.teleported();
    assert.ok(onDeck(p.position.x,p.position.z) && dog.owner.distance<2);
    dog.board('kayak');
    cm.setMode('kayak');
    dismount(cm,dog);
    assert.ok(onDeck(p.position.x,p.position.z) && onDeck(dog.position.x,dog.position.z));
    assert.ok(!dog.swim && !p.swimming);
    setPools(null);
  }
}
console.log('Dog rides passed for',breeds.length,'breeds');
