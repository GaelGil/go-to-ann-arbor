// Same dog and coat from the passenger window to touchdown. The pilot
// owns the skydive and controls both canopies, including a second pull.
import { Matrix4, Vector3 } from 'three/webgpu';
import { waterLevel, riverDepth } from './terrain.js';
import { dogParkAt } from './dog-park-sites.js';
import { stepDog } from './dog-stride.js';
import { dogGear } from './dog-gear.js';

const clamp = x => Math.min(1, Math.max(0, x));

export class DogFlight {
  constructor(game, scene, material) {
    this.game = game;
    this.scene = scene;
    this.gear = material && dogGear(scene,material,'helicopter');
    this.matrix = new Matrix4();
    this.paws = [new Vector3(),new Vector3()];
    this.out = 1;
    this.target = new Vector3();
  }

  board() {
    const d = this.game.rig;
    this.diving = false;
    d.active = false;
    d.turn = d.vx = d.vz = d.speed = 0;
    d.play.ride = this;
    d.play.interest = 1;
    d.play.air = d.play.lean = d.play.pitch = 0;
  }

  windowSeat() {
    const g = this.game, d = g.rig, r = d.play, h = g.cm.entities.helicopter;
    // Rear side window, aft of the wing strut. Use the same passenger
    // pose as in a car, in the aircraft's rolling/pitching frame.
    const plane = h.craft === 'plane', sill = plane ? 2.159 : 1.071;
    const width = plane ? .56 : 1.14, s = Math.min(d.breed.scale,plane ? .61 : .86);
    h.tiltPivot.updateWorldMatrix(true,false);
    this.matrix.copy(h.tiltPivot.matrixWorld);
    g.position.copy(h.position);
    g.heading = h.heading;
    d.x = -width + ((plane ? .307 : .279) + .292*(d.breed.long-1))*s;
    d.z = plane ? -.18 : -.21;
    d.yaw = -1.48;
    this.paws[0].set(-width-.058,sill,d.z+.147*s);
    this.paws[1].set(-width-.058,sill,d.z-.147*s);
    this.cushion = r.base = sill-.325*s;
    r.size = s/d.breed.scale;
    r.sit = .57;
    r.look = .48+.21*Math.sin(d.age*2.25);
    r.up = -.067+.04*Math.cos(d.age*2.8);
    r.wind = Math.min(1,Math.abs(h.speed)*.05);
  }

  jump() {
    const g = this.game, d = g.rig;
    this.diving = true;
    this.clock = 0;
    this.yaw = g.cm.entities.helicopter.heading;
    d.active = false;
    d.play.ride = null;
    d.play.sit = 0;
    g.trail.end = 0;
    g.airborne = true;
  }

  // Follow alongside in the pilot's frame. Leave room for both
  // canopies, flare toward the handler near the ground, and shorten
  // the separation next to a wall or the edge of a landing roof.
  descend(dt) {
    const g = this.game, p = g.owner.human, at = p.position, ch = p.chute;
    const d = g.rig, r = d.play, open = ch?.open || 0;
    this.clock += dt;
    const angle = p.heading-this.yaw;
    this.yaw += Math.atan2(Math.sin(angle),Math.cos(angle))*(1-Math.exp(-dt*9));
    const cs = Math.cos(this.yaw), sn = Math.sin(this.yaw);
    const level = waterLevel(at.x,at.z);
    const floor = Math.max(g.ground(at.x,at.z), level == null || riverDepth(at.x,at.z) <= .1 ? -Infinity : level);
    const height = Math.max(0,at.y-floor);
    const flare = clamp(height / 6);
    const bank = ch?.sway || 0;
    const reach = 1.65 + flare*(1.35+open*(2.56-2*bank));
    const ahead = flare*(.27+.35*Math.sin(this.clock*1.7));
    const y = Math.max(at.y,floor) + Math.min(.46,height*.21) * (1+.19*Math.sin(this.clock*3.4));
    const q = this.target;
    for (let dist = reach; ; dist -= .55) {
      if (dist < .48) { q.set(at.x,y,at.z); break; }
      q.set(at.x-cs*dist+sn*ahead,y,at.z+sn*dist+cs*ahead);
      const dy = g.ground(q.x,q.z) - floor;
      if (dy > height+.46 || (height < 2 && dy < -.82 && floor > (level ?? -Infinity))) continue;
      if (!g.cm.dogContact(q,g.radius,.84,true) && g.trail.clear(at,q,.17)) break;
    }
    g.position.copy(q);
    d.x = q.x; d.z = q.z;
    g.heading = d.yaw = this.yaw;
    r.base = q.y;
    r.size += (1-r.size)*(1-Math.exp(-dt*6));
    r.wind = 1-.61*open;
    r.air = clamp(height*3);
    r.pitch = .1 + (ch?.track || 0)*.43 - .23*open;
    r.lean = -bank*.62 + .057*Math.sin(this.clock*3);
    r.look = .18+.19*Math.cos(this.clock*2);
    r.up = .02+.09*open;
    if (!ch && (p.grounded || p.swimming || p.fallen)) {
      if (p.fallen) { r.wind = r.air = r.lean = r.pitch = 0; }
      else { g.cm.setMode('dog'); return; }
    }
  }

  update(dt) {
    const g = this.game, d = g.rig, r = d.play;
    if (this.diving) this.descend(dt);
    else this.windowSeat();
    if (!g.riding) return;
    g.barkTime = Math.max(0,g.barkTime-dt);
    r.bark = Math.sin(Math.PI*g.barkTime/.33);
    stepDog(d,dt,0,0,0,1,g.ground,true,1,true);
    if (this.gear) {
      const { base, wear } = this.gear;
      base.visible = this.diving;
      if (this.diving) { base.matrix.copy(d.torso); base.updateMatrixWorld(true); }
      wear.matrix.copy(d.head);
      wear.updateMatrixWorld(true);
      wear.visible = true;
    }
    const ch = this.diving && g.owner.human.chute;
    if (!ch?.open) {
      if (this.canopy) this.canopy.visible = false;
      return;
    }
    if (!this.canopy) {
      // Share both materials and geometries. Only the two transforms
      // are independent and the same kit is used again next flight.
      this.canopy = g.cm.parachute().clone();
      this.canopy.name = 'Dog parachute';
      this.scene.add(this.canopy);
    }
    const c = this.canopy, size = .31+.145*d.breed.scale;
    const w = size*(.2+.8*ch.open), h = size*(.35+.65*ch.open);
    c.visible = true;
    c.rotation.set(0,this.yaw,0);
    c.rotateZ(-.72*ch.sway+.055*Math.sin(this.clock*3.1));
    c.scale.set(w,h,w);
    // The lower ends of the shared shroud lines are at local y=1.45.
    c.position.set(0,.719,.017).applyMatrix4(d.torso)
      .sub(this.target.set(0,1.45*h,0).applyQuaternion(c.quaternion));
    c.updateMatrixWorld(true);
  }

  land() {
    const g = this.game, d = g.rig, r = d.play, p = g.position;
    const level = waterLevel(p.x,p.z), floor = g.ground(p.x,p.z);
    g.swim = g.wet = level != null && level > floor+.32*d.breed.scale && riverDepth(p.x,p.z) > .34*d.breed.scale;
    p.y = g.swim ? level : floor;
    g.park = dogParkAt(p.x,p.z);
    g.airborne = g.riding = false;
    g.vy = g.turn = g.desired = g.speed = g.overShoulder = 0;
    g.held = !!g.cm.keys.up;
    r.base = p.y;
    r.ride = null;
    r.pitch = r.air = r.lean = r.wind = r.sit = r.up = r.look = 0;
    r.size = 1;
    r.swim = g.swim ? 1 : 0;
    r.land = g.swim ? 0 : 1;
    d.active = false;
    g.trail.record(p);
    const wet = g.owner.human.swimming;
    g.owner.start();
    g.owner.human.swimming = wet;
    if (!g.park) g.owner.change(g.owner.distance < 2.65 && g.owner.canReach() ? 'led' : 'approach');
    stepDog(d,0,0,0,0,1,g.ground,true,1,true);
  }

  hide() {
    if (this.canopy) this.canopy.visible = false;
    if (this.gear) this.gear.base.visible = this.gear.wear.visible = false;
    this.diving = false;
  }
}
