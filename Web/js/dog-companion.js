// Use the same skinned dog as on the ground. A cyclist's chest carries
// the pack through every pedal stroke. The kayak's bow follows its hull
// through a rapid, independently of the paddler's upper body.
import { Matrix4, Object3D, Quaternion, Vector3 } from 'three/webgpu';
import { waterLevel, riverDepth } from './terrain.js';
import { dogParkAt } from './dog-park-sites.js';
import { stepDog } from './dog-stride.js';
import { dogGear } from './dog-gear.js';
import { BOATS } from './boat-docks.js';
import { dogCab, fitWindow } from './dog-seats.js';
import { DogFlight } from './dog-flight.js';
import { RIDER } from './bus-layout.js';
import { CAB_EYES } from './rail-cab.js';

// A route bus and a locomotive have no player-car driver rig. Seat the
// handler in the same moving frame as the dog, with room for the console.
const backwards = new Matrix4().makeRotationY(Math.PI);
const passenger = { hip:[0,.457,-.036], shoulder:[0,.997,-.104], hand:[.147,.583,.29], foot:[.138,.073,.483] };
const engineer = { hip:[0,.686,-.15], shoulder:[0,1.20,-.186], hand:[.186,.854,.357], foot:[.148,.15,.357] };


const unit = new Vector3(1,1,1);
const clamp = (x,a,b) => Math.max(a,Math.min(b,x));

function place(mesh,matrix) {
  mesh.matrix.copy(matrix);
  mesh.updateMatrixWorld(true);
  mesh.visible = true;
}

export class DogCompanion {
  constructor(game,scene,material) {
    this.game = game;
    this.scene = scene;
    this.material = material;
    this.mode = null;
    this.paws = [new Vector3(),new Vector3(),new Vector3(),new Vector3()];
    this.at = new Vector3();
    this.rotation = new Quaternion();
    this.matrix = new Matrix4();
    this.worn = new Matrix4();
    this.pad = new Matrix4();
    this.ledge = { matrix:this.matrix, paws:this.paws, out:1 };
  }

  board(mode,activity = null) {
    const g = this.game;
    g.startRide();
    this.mode = mode;
    this.activity = activity;
    this.vehicle = g.cm.entities[mode];
    const cab = mode === 'car' && dogCab(this.vehicle);
    this.packed = mode === 'cyclist' || (mode === 'car' && !cab);
    this.vehicle.dogRider = true;
    if (mode === 'helicopter') {
      this.air = this.flightKit ??= new DogFlight(g,this.scene,this.material);
      this.air.board();
      return;
    }
    // The car already draws the handler. The bicycle and kayak normally
    // have their own copies of the player's rig, so seat the walker there.
    if (g.walk && (mode === 'cyclist' || mode === 'kayak')) {
      this.seat = mode === 'cyclist' ? 'riderRig' : 'paddlerRig';
      this.usualRider = this.vehicle[this.seat];
      this.vehicle[this.seat] = g.owner.human.rig;
    }
    if (this.material && (this.packed || mode === 'kayak')) {
      this.gear = this.packed ? (this.pack ??= dogGear(this.scene,this.material,mode))
        : (this.kit ??= dogGear(this.scene,this.material,mode));
    }
    this.look = this.turn = 0;
    this.heading = this.vehicle.heading;
    const d = g.rig, r = d.play, b = d.breed;
    const narrow = this.packed || this.vehicle.machine === 'tug' || activity === 'bus';
    const s = Math.min(b.scale,activity === 'sled' ? .74 : narrow ? .79 : .93);
    d.x = d.yaw = d.turn = d.speed = d.vx = d.vz = 0;
    r.air = r.lean = r.wind = 0;
    r.size = s/b.scale;
    r.ride = this;
    r.sit = 1;
    r.interest = 1;
    if (mode === 'kayak') return this.boardBoat();
    if (activity === 'sled') return this.sit(0,.165,.259,s);
    if (activity === 'bus') {
      // The first curb-side pair is reserved, window for the rider
      // and aisle for the dog. Leave the other passengers in place.
      this.transitSeat(passenger,RIDER.x+.06,RIDER.y,RIDER.z);
      return this.sit(-.495,.887,RIDER.z+.089,s);
    }
    if (this.vehicle.train) {
      const eye = CAB_EYES[this.vehicle.train.cars[0].kind];
      this.transitSeat(engineer,eye.x,eye.y-1.36,eye.z);
      return this.sit(-eye.x,eye.y-.6875,eye.z-.16,s);
    }
    // The folding bench over the right front wheel faces the aisle.
    if (this.vehicle.special === 'bus') {
      d.yaw = .38;
      return this.sit(-.918,1.244,3.39,s);
    }
    if (cab?.sill) {
      // Reuse the car pose with the forepaws hooked over the sill.
      // The hind feet stay on the inside, including on a tight turn.
      const w = this.ledge;
      w.width = cab.width; w.sill = cab.sill; w.at = cab.z; w.size = s;
      w.cushion = w.sill-.31*s;
      fitWindow(w,b);
      d.x = -w.width+(w.inset-.104)*s;
      d.z = w.at;
      d.yaw = -1.48;
      r.sit = .57;
      r.base = w.sill-.306*s;
      r.ride = w;
      return;
    }
    if (!this.packed) {
      if (this.vehicle.machine === 'tug') return this.sit(-.458,.94,-.45,s);
      const { seat } = this.vehicle.cab.layout;
      return this.sit(-seat.x,seat.y-.03,seat.z+.027,s);
    }
    // Rest the front paws on the padded rim of the carrier.
    d.x = -.042;
    d.z = -.31;
    r.base = .216+.14*(.79-s)-.339*s;
    for (let i=0; i<4; i++) {
      const front = i < 2, side = i%2 ? -1 : 1;
      this.paws[i].set(front ? (side>0 ? -.055 : -.206) : side*s*.116,
        front ? .318 : -.08,front ? -.072 : -.29);
    }
  }

  transitSeat(pose,x,y,z) {
    this.transit = pose;
    this.anchor ??= new Object3D();
    this.anchor.matrixAutoUpdate = false;
    this.seatAt ??= new Matrix4();
    this.seatAt.makeTranslation(x,y,z);
  }

  // Position all four paws on the cushion, just inside its front edge.
  sit(x,y,z,s) {
    const d = this.game.rig;
    d.x = x; d.z = z;
    d.play.base = y;
    for (let i=0;i<4;i++) this.paws[i].set(x+(i%2 ? -1 : 1)*.12*s,y,z+(i<2 ? .205 : -.086)*s);
  }

  boardBoat() {
    const kind = this.boat = this.vehicle.boat, d = this.game.rig, r = d.play;
    const s = Math.min(d.breed.scale,kind === 'tube' ? .67 : .84);
    r.size = s/d.breed.scale;
    this.onPad = false;
    if (this.gear) this.gear.base.visible = false;
    // Alongside the driver in the unused bucket, or tucked on the
    // rider's lap between their knees with paws over the tube's rim.
    if (kind === 'motorboat') return this.sit(.52,.40,-.33,s);
    if (kind === 'paddleboat') return this.sit(-.32,.36,-.25,s);
    if (kind === 'tube') {
      this.sit(0,.375,.24,s);
      for (let i=0;i<2;i++) this.paws[i].set(i ? -.075 : .075,.26,.49);
      return;
    }
    // The kayak's pad sits on its deck. The same pad rests on the
    // forward thwart of an open hull, clear of the oar sweep.
    this.onPad = true;
    const hull = BOATS[kind];
    const z = kind === 'kayak' ? 0 : hull.L*.55-.875;
    const y = kind === 'kayak' ? 0 : hull.H*.4+.0175-.04-.236;
    this.pad.makeTranslation(0,y,z);
    d.x = 0;
    d.z = .843+z;
    r.base = .35+y-.177*s;
    for (let i=0; i<4; i++) {
      const front = i < 2, side = i%2 ? -1 : 1;
      this.paws[i].set(side*s*(front ? .103 : .125),.35+y,d.z+s*(front ? .374 : -.09));
    }
  }

  // A bike or sled crash hands the camera to the rider's ragdoll.
  // Keep the same dog through the temporary person mode.
  thrown() {
    this.vehicle.dogRider = false;
    this.activity = null;
    this.mode = 'person';
  }

  jump() {
    this.vehicle.dogRider = false;
    this.mode = 'person';
    this.air.jump();
  }

  flight(dt) {
    const g = this.game, human = g.owner.human, d = g.rig, r = d.play;
    if (this.packed) {
      human.rig.chestTransform(this.at,this.rotation);
      this.matrix.compose(this.at,this.rotation,unit);
    }
    const launch = human.fallen?.launch;
    if (r.ride && launch) {
      // Release from the carrier or the front of the sled, sharing the
      // rider's momentum. A sideways push separates their landing paths.
      g.position.set(d.x,this.packed ? .22 : r.base,d.z).applyMatrix4(this.matrix);
      if (this.packed) g.position.y -= .33*d.breed.scale*r.size;
      const vx = launch.vx - 1.48*Math.cos(this.heading);
      const vz = launch.vz + 1.48*Math.sin(this.heading);
      d.yaw = this.heading;
      g.heading = Math.atan2(vx,vz);
      g.speed = Math.hypot(vx,vz);
      g.vy = launch.vy + .66;
      g.airborne = true;
      g.turn = 0;
      d.active = false;
      r.ride = null;
      r.look = r.up = r.lean = 0;
      g.trail.end = 0;
    }
    // Use the same swept collisions, ledges and water entry as a normal jump.
    // Slow to a stop on landing, then look back at the rider getting up.
    const p = g.position;
    g.speed *= Math.exp(-dt*(g.airborne ? .13 : 7));
    g.advance(dt,9.81);
    g.trail.record(p);
    if (!g.airborne && g.speed < 1) {
      const angle = Math.atan2(human.position.x-p.x,human.position.z-p.z)-g.heading;
      g.heading += clamp(Math.atan2(Math.sin(angle),Math.cos(angle)),-4*dt,4*dt);
    }
    d.x = p.x; d.z = p.z;
    const diff = g.heading-d.yaw;
    d.yaw += clamp(Math.atan2(Math.sin(diff),Math.cos(diff)),-9*dt,9*dt);
    d.speed = Math.min(10,g.speed);
    d.vx = d.speed*Math.sin(g.heading); d.vz = d.speed*Math.cos(g.heading);
    r.base = p.y;
    r.sit *= Math.exp(-dt*12);
    r.size += (1-r.size)*(1-Math.exp(-dt*6));
    r.wind = Math.min(.6,g.speed*.05);
    r.swim += ((g.swim ? 1 : 0)-r.swim)*(1-Math.exp(-dt*16));
    stepDog(d,dt,0,0,0,1,g.ground,true,1,true);
    if (this.gear) {
      place(this.gear.base,this.matrix);
      place(this.gear.wear,d.head);
    }
  }

  recover() {
    const g = this.game;
    this.stop();
    g.riding = false;
    g.rig.play.sit = g.rig.play.wind = 0;
    g.rig.play.size = 1;
    g.owner.start();
    // Never draw a leash through an obstacle or across the whole street.
    if (!g.park) g.owner.change(g.owner.distance < 2.65 && g.owner.canReach() ? 'led' : 'approach');
    g.overShoulder = 0;
  }

  update(dt) {
    if (this.air) return this.air.update(dt);
    if (this.mode === 'person' && !this.activity) return this.flight(dt);
    const g = this.game, d = g.rig, r = d.play, v = this.vehicle;
    const speed = Math.abs(v.speed);
    const delta = v.heading-this.heading;
    const turn = Math.atan2(Math.sin(delta),Math.cos(delta))/Math.max(dt,.001);
    this.heading = g.heading = v.heading;
    this.turn += (clamp(turn,-1,1)-this.turn)*(1-Math.exp(-dt*6));
    g.position.copy(v.position);
    g.barkTime = Math.max(0,g.barkTime-dt);
    r.bark = Math.sin(Math.PI*g.barkTime/.33);
    const t = d.age+d.breed.index*2.1;
    const glance = .46*Math.sin(t*1.53)+.21*Math.cos(t*2.84);
    this.look += (glance + this.turn*(this.packed ? .31 : .42)-this.look)*(1-Math.exp(-dt*4));
    r.look = this.packed ? this.look*.68-.115 : this.look;
    if (this.packed) {
      const rider = this.mode === 'cyclist' ? v.riderRig : g.owner.human.rig;
      rider.chestTransform(this.at,this.rotation);
      this.matrix.compose(this.at,this.rotation,unit);
      // Level the gaze as the rider leans over the bars.
      const slope = Math.asin(clamp(this.matrix.elements[9],-.9,.9));
      r.pitch = -.27;
      r.up = -.26 - slope*.9 + .053*Math.cos(t*4.1);
      r.wind = Math.min(.67,speed*.066);
      // Offset the head to the rider's right so the muzzle clears the helmet.
      r.lean = .46 - .053*this.turn;
    } else if (this.activity === 'sled') {
      const {run,root} = v.sled;
      this.matrix.copy(root.matrixWorld);
      r.pitch = .038+.18*run.tuck-.085*run.brake;
      r.up = -.075-.57*run.pitch-.053*run.tuck;
      r.wind = Math.min(.76,speed*.066);
      r.lean = -.19*run.steer;
    } else if (this.transit) {
      if (this.activity === 'bus') this.matrix.copy(v.busFrame);
      else {
        // The controller follows a point on the track. Use the actual
        // powered end so the passenger follows curves and the rear cab.
        const loco = v.train.cars[0];
        loco.mesh.updateWorldMatrix(true,false);
        this.matrix.copy(loco.mesh.matrixWorld);
        if (loco.reverse) this.matrix.multiply(backwards);
      }
      this.anchor.matrix.multiplyMatrices(this.matrix,this.seatAt);
      this.anchor.matrixWorldNeedsUpdate = true;
      g.cm.poseTransit(this.anchor,this.transit);
      // Look across to the handler as well as through the windshield.
      r.look = -.36 + .81*this.look;
      r.lean = -.035*this.turn;
      r.pitch = .025;
      r.up = .025 + .051*Math.cos(t*2.18);
      r.wind = 0;
    } else if (this.mode === 'car') {
      v.chassisPivot.updateWorldMatrix(true,false);
      this.matrix.copy(v.chassisPivot.matrixWorld);
      const window = r.ride === this.ledge;
      if (window) r.look = .63+.42*this.look;
      else if (v.special === 'bus') r.look = .18+.72*this.look;
      r.pitch = window ? 0 : .035;
      r.lean = -.087*this.turn;
      r.wind = Math.min(.86,speed*.059);
      r.up = (window ? -.068 : -.025) + .043*Math.cos(t*2.18);
    } else {
      // A distant Paddle shortcut can substitute the Cascades kayak.
      if (this.boat !== v.boat) this.boardBoat();
      v.tiltPivot.updateWorldMatrix(true,false);
      this.matrix.copy(v.tiltPivot.matrixWorld);
      r.pitch = this.onPad ? .43 : .035;
      r.up = .008 + .057*Math.cos(t*2.18);
      r.wind = Math.min(.52,speed*.085);
      r.lean = -.54*v.tiltPivot.rotation.z;
    }
    stepDog(d,dt,0,0,0,1,g.ground,true,1,true);
    if (this.gear) {
      if (this.packed) place(this.gear.base,this.matrix);
      else if (this.onPad) place(this.gear.base,this.worn.multiplyMatrices(this.matrix,this.pad));
      place(this.gear.wear,this.packed ? d.head : this.worn.multiplyMatrices(this.matrix,d.torso));
    }
  }

  // Stay on the side where the player dismounted. Prefer a dry spot
  // alongside them, or swim together when out on open water.
  leave() {
    if (this.air && this.mode === 'person') {
      this.air.land();
      this.stop();
      return;
    }
    if (this.mode === 'person' && !this.activity) return this.recover();
    const g = this.game, v = this.vehicle, human = g.owner.human;
    const at = human.position, p = g.position, wet = human.swimming;
    // The handler can still stand in water deep enough for the dog
    // to swim. Keep their separate landing spots in the shallows too.
    const inWater = wet || (this.mode === 'kayak' && at.y < (waterLevel(at.x,at.z) ?? -Infinity)
      && riverDepth(at.x,at.z) > .02);
    const f = Math.sin(v.heading), c = Math.cos(v.heading);
    const side = (at.x-v.position.x)*c-(at.z-v.position.z)*f < 0 ? -1 : 1;
    const park = dogParkAt(at.x,at.z);
    p.copy(at);
    for (let i=0; i<10; i++) {
      const a = v.heading+side*(i%2 ? Math.PI-.32 : .32)+side*(i>>1)*.29*(i%2 ? -1 : 1);
      const x = at.x+1.12*Math.sin(a), z = at.z+1.12*Math.cos(a);
      const y = g.cm.getGroundHeight(x,z,'person',at.y,true);
      if (dogParkAt(x,z)!==park || (!inWater && (Math.abs(y-at.y)>.61 || g.cm.openWater(x,z,.22)))) continue;
      this.at.set(x,y,z);
      if (g.cm.dogContact(this.at,g.radius,.85,true) || !g.trail.clear(at,this.at,.18)) continue;
      p.copy(this.at);
      break;
    }
    this.stop();
    g.riding = false;
    g.heading = v.heading;
    g.teleported(true);
    g.shoulder = side;
    const level = waterLevel(p.x,p.z);
    human.swimming = wet;
    if (level != null && p.y < level-.32*g.rig.breed.scale && riverDepth(p.x,p.z) > .34*g.rig.breed.scale) {
      g.swim = g.wet = true;
      g.rig.play.swim = 1;
      g.rig.play.base = p.y = level;
    }
  }

  stop() {
    if (this.air) { this.air.hide(); this.air = null; }
    if (this.vehicle) this.vehicle.dogRider = false;
    if (this.seat) {
      this.vehicle[this.seat] = this.usualRider;
      this.seat = this.usualRider = null;
    }
    if (this.gear) this.gear.base.visible = this.gear.wear.visible = false;
    this.transit = this.activity = this.gear = this.vehicle = this.mode = null;
    this.game.rig.play.ride = null;
  }
}
