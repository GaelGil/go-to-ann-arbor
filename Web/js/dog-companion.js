// Use the same skinned dog as on the ground. A cyclist's chest carries
// the pack through every pedal stroke. The kayak's bow follows its hull
// through a rapid, independently of the paddler's upper body.
import { Matrix4, Quaternion, Vector3 } from 'three/webgpu';
import { waterLevel, riverDepth } from './terrain.js';
import { dogParkAt } from './dog-park-sites.js';
import { stepDog } from './dog-stride.js';
import { dogGear } from './dog-gear.js';

const back = new Quaternion(0,1,0,0);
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
  }

  board(mode) {
    const g = this.game;
    g.startRide();
    this.mode = mode;
    this.packed = mode !== 'kayak';
    this.vehicle = g.cm.entities[mode];
    this.vehicle.dogRider = true;
    if (this.material) {
      this.gear = this.packed ? (this.pack ??= dogGear(this.scene,this.material,false))
        : (this.kit ??= dogGear(this.scene,this.material,true));
    }
    this.look = this.turn = 0;
    this.heading = this.vehicle.heading;
    const d = g.rig, r = d.play, b = d.breed;
    const s = Math.min(b.scale,this.packed ? .79 : .84);
    d.x = d.yaw = d.turn = d.speed = d.vx = d.vz = 0;
    r.air = r.lean = r.wind = 0;
    r.size = s/b.scale;
    r.ride = this;
    r.sit = 1;
    r.interest = 1;
    // Rest the front paws on the padded rim. The small breeds sit
    // higher in the carrier. On the bow, fold the legs onto the mat.
    d.z = this.packed ? .266 : .843;
    r.base = this.packed ? .186-.339*s : .35-.177*s;
    for (let i=0; i<4; i++) {
      const front = i < 2, side = i%2 ? -1 : 1;
      const foot = this.paws[i];
      if (this.packed) foot.set(side*s*.116,front ? .225 : -.08,front ? .5 : .296);
      else foot.set(side*s*(front ? .103 : .125),.35,d.z+s*(front ? .374 : -.09));
    }
  }

  update(dt) {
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
    this.look += (glance + this.turn*(this.packed ? -.36 : .42)-this.look)*(1-Math.exp(-dt*4));
    r.look = this.look;
    if (this.packed) {
      const rider = this.mode === 'cyclist' ? v.riderRig : g.owner.human.rig;
      rider.chestTransform(this.at,this.rotation);
      this.matrix.compose(this.at,this.rotation.multiply(back),unit);
      // Level the gaze as the rider leans over the bars.
      const slope = Math.asin(clamp(this.matrix.elements[9],-.9,.9));
      r.pitch = -.34;
      r.up = -.316 - slope*.86 + .053*Math.cos(t*4.1);
      r.wind = Math.min(.67,speed*.066);
      r.lean = -.083*this.turn;
    } else {
      v.tiltPivot.updateWorldMatrix(true,false);
      this.matrix.copy(v.tiltPivot.matrixWorld);
      r.pitch = .43;
      r.up = .008 + .057*Math.cos(t*2.18);
      r.wind = Math.min(.52,speed*.085);
      r.lean = -.54*v.tiltPivot.rotation.z;
    }
    stepDog(d,dt,0,0,0,1,g.ground,true,1,true);
    if (this.gear) {
      place(this.gear.base,this.matrix);
      place(this.gear.wear,this.packed ? d.head : this.worn.multiplyMatrices(this.matrix,d.torso));
    }
  }

  // Stay on the side where the player dismounted. Prefer a dry spot
  // alongside them, or swim together when out on open water.
  leave() {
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
      if (dogParkAt(x,z)!==park || (!inWater && (Math.abs(y-at.y)>.61 || riverDepth(x,z)>.22))) continue;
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
    if (this.vehicle) this.vehicle.dogRider = false;
    if (this.gear) this.gear.base.visible = this.gear.wear.visible = false;
    this.gear = this.vehicle = this.mode = null;
    this.game.rig.play.ride = null;
  }
}
