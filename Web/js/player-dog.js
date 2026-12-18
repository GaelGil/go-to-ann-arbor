// F selects a park dog or a dog already out walking with its handler.
import * as THREE from 'three/webgpu';
import { waterLevel, riverDepth } from './terrain.js';
import { TOWN_BOUNDS } from './city-config.js';
import { dogRig, freeStride, stepDog } from './dog-stride.js';
import { dressAs } from './dog-walking.js';
import { dogParkAt } from './dog-park-sites.js';
import { ParkDogs, playLabels } from './dog-friends.js';
import { DogPeople, DogWalk } from './dog-people.js';
import { dogCab } from './dog-seats.js';
import { DogPassenger } from './dog-passenger.js';
import { DogCompanion } from './dog-companion.js';
import { DogControl } from './dog-control.js';
import { DogNose } from './dog-instincts.js';
import { Fetch } from './dog-fetch.js';
import { DogOwner, ScentTrail } from './dog-owner.js';

const clamp = (x, a, b) => Math.max(a, Math.min(b,x));
const smooth = (x, y, rate, dt) => x + (y-x)*(1-Math.exp(-dt*rate));

export class PlayerDog {
  constructor({ scene, cm, traffic, camera, select, notice, sound, animals, findScent, rideMaterial }) {
    this.type = 'dog';
    this.label = 'Dog';
    this.position = new THREE.Vector3();
    this.cameraTargetOffset = new THREE.Vector3(0,.48,0);
    this.chaseDistance = 2.5; this.chaseHeight = .91;
    this.heading = this.speed = this.desired = this.vy = 0;
    this.age = this.idle = this.turn = this.barkTime = this.shake = this.cool = 0;
    this.airborne = this.held = this.swim = this.active = this.riding = false;
    this.park = null;
    this.radius = .31;
    this.stamina = { left: 1, running: false, empty: false, available: true };
    this.stain = { pending: false, yellow: true, side: 1, contact: 1, px: 0, py: 0, pz: 0, yaw: 0 };
    this.overShoulder = this.watchBall = 0;
    this.shoulder = -1;
    this.cm = cm; this.traffic = traffic; this.camera = camera;
    this.select = select; this.notice = notice; this.sound = sound;
    this.rig = freeStride(dressAs(dogRig(20),3));
    this.friends = new ParkDogs(cm);
    this.trail = new ScentTrail(cm);
    this.ground = (x,z) => cm._personStanding?.size ? cm.personFloor(x,z,true) : cm.getGroundHeight(x,z,'person',this.position.y,true);
    this.owner = new DogOwner(this);
    this.fetch = new Fetch(this, scene);
    this.animals = animals; this.findScent = findScent;
    this.nose = new DogNose(this);
    this.control = new DogControl(this, scene);
    this.people = new DogPeople(this);
    this.walk = null;
    this.passenger = new DogPassenger(this);
    this.companion = new DogCompanion(this, scene, rideMaterial);
    this.wet = false;
    // Share the foot-shadow material, including its phone fallback.
    this.mesh = new THREE.Group();
    this.mesh.name = 'PlayerDog';
    this.shadow = new THREE.Mesh(cm.entities.person.shadow.geometry, cm.entities.person.shadow.material);
    this.shadow.renderOrder = 998;
    this.mesh.add(this.shadow);
    this.mesh.visible = false;
    scene.add(this.mesh);
    // A transient viewpoint. Do not save it as an extra parked vehicle,
    // add it to vehicle collisions, or restore it without a park dog.
    Object.defineProperty(cm.entities, 'dog', { value: this, configurable: true });
    cm.dog = this;
    traffic.dogs.play = this;
  }

  breedChanged() {
    this.radius = .14 + .18*this.rig.breed.scale;
    this.label = this.rig.breed.name;
    this.rig.active = false;
  }

  get trot() { return 2.27 + 1.47*this.rig.breed.scale; }

  get action() {
    if (this.passenger.exiting) return '';
    if (this.park) return this.fetch.cue;
    return this.owner.action;
  }

  get atGate() {
    return this.park && Math.hypot(this.position.x-this.park.x,this.position.z-this.park.z) < 3;
  }

  get interaction() {
    if (this.passenger.exiting) return '';
    const ride = this.passenger.nearest();
    if (ride) return ride.label;
    if (this.atGate) return 'Return to human';
    return this.nose.cue;
  }

  get playCue() {
    if (this.active) return '';
    const walker = !this.friends.near && this.people.nearbyWalker();
    return walker ? playLabels[walker.dog.breed.index] : this.friends.cue;
  }

  enter() {
    if (this.active || this.cm.activeMode !== 'person') return false;
    const friend = this.friends.near;
    const walker = !friend && this.people.nearbyWalker();
    if (!friend && !walker) return false;
    if (walker) this.walk = new DogWalk(this,walker);
    else {
      this.friends.choose(friend);
      dressAs(this.rig, friend.breed.index);
    }
    const dog = friend || walker.dog;
    this.active = true;
    this.stamina.left = 1;
    this.position.set(dog.x,dog.y,dog.z);
    this.heading = walker ? dog.yaw : this.cm.entities.person.heading;
    this.breedChanged();
    this.teleported(true);
    this.select('dog');
    this.camera.resetForTeleport();
    this.notice(this.label, 1.7);
    return true;
  }

  teleported(keepOwner = false) {
    if (!keepOwner) this.cm._personStanding?.clear();
    this.people.reset();
    this.control.reset();
    const p = this.position, human = this.owner.human;
    if (this.passenger.exiting) this.passenger.stop();
    this.park = dogParkAt(p.x,p.z);
    const floor = this.cm.getGroundHeight(p.x,p.z,'person',Infinity,true);
    p.y = floor;
    // Selecting a dog or stepping out of the car preserves the handler's
    // location. A true teleport has already checked the pair will fit.
    if (!keepOwner && this.owner.landing(p,this.heading)) {
      human.position.copy(this.owner.goal);
      human.heading = this.heading;
    }
    this.airborne = this.held = this.swim = false;
    this.stamina.running = this.stamina.empty = false;
    this.stamina.available = true;
    this.stain.pending = false;
    this.nose.clear();
    this.wet = false;
    this.speed = this.vy = this.desired = this.turn = this.age = this.shake = this.barkTime = 0;
    this.rig.active = false;
    const r = this.rig.play;
    r.base = floor; r.swim = r.land = r.scramble = r.sniff = r.raise = r.kick = r.tension = 0;
    r.pitch = r.lean = r.sit = r.wind = r.air = r.slip = r.shake = r.grab = r.gallop = 0; r.size = 1; r.ride = null;
    this.trail.end = 0;
    this.trail.record(p);
    this.owner.start();
    this.shoulder = this.owner.side;
    this.overShoulder = this.park ? 0 : 1;
    if (!this.park) this.owner.change('led');
    this.watchBall = 0;
    this.fetch.clear();
  }

  get rideMode() {
    return this.riding ? this.companion.mode || 'car' : null;
  }

  // F boards a nearby ride. The mode keys can also go directly from
  // one ride to another, retaining the selected dog and its stamina.
  board(mode, seated = false) {
    const v = this.cm.entities[mode];
    if (mode === 'helicopter' || mode === 'cyclist' || (mode === 'car' && (dogCab(v) || this.passenger.bike(this.cm.carLook?.kind))) ||
        mode === 'kayak') this.companion.board(mode);
    else if (mode === 'car' && v.cockpit) this.passenger.board(v,seated);
  }

  startRide() {
    this.passenger.stop();
    this.companion.stop();
    this.people.reset();
    this.owner.stop();
    this.fetch.clear();
    this.nose.clear();
    this.control.reset();
    this.mesh.visible = false;
    this.park = null;
    this.swim = this.airborne = this.wet = false;
    this.riding = true;
    const r = this.rig.play;
    r.slip = r.swim = r.sniff = r.grab = r.raise = r.kick = r.shake = r.scramble = r.land = r.gallop = 0;
  }

  stop() {
    if (!this.active) return;
    this.fetch.clear();
    this.control.reset();
    this.people.reset();
    this.passenger.stop();
    this.companion.stop();
    this.friends.leave();
    const swimming = this.owner.human.swimming;
    this.owner.stop();
    if (this.walk) {
      this.walk.finish(this,swimming);
      this.walk = null;
    }
    this.mesh.visible = false;
    this.active = this.riding = false;
    this.park = null;
  }

  interact() {
    if (this.passenger.exiting) return;
    if (this.atGate) this.select('person');
    else this.nose.sniff();
  }

  actionKey() {
    if (this.passenger.exiting) return;
    if (this.park) this.fetch.startThrow();
    else this.owner.slip();
  }

  bark() {
    if (!this.active || this.barkTime > 0) return;
    this.barkTime = .33;
    if (!this.riding) this.control.nuisance('bark');
    this.sound('bark',this.position,this.rig.breed.scale,this.rig.breed.index);
    this.friends.reply(this.position.x,this.position.z);
    const crowd = this.traffic.peds, pos = this.position;
    let replies = 0;
    for (let i = 0; i < crowd.length; i++) {
      const p = crowd[i];
      if (!p.placed || p.ragdoll || (p.x-pos.x)**2+(p.z-pos.z)**2 > 15*15) continue;
      p.rig.lookAtDog(pos.x, pos.z);
      if (p.dog && p.dog.answerIn <= 0 && replies < 2) p.dog.answerIn = .23 + .18*++replies;
    }
  }

  tipChair(hit,vx,vz) {
    // An empty café chair can tip. Keep clear of seated customers,
    // people walking past, and the handler. No vehicle damage events.
    const a = hit.knock, list = this.traffic.peds;
    for (let i = 0; i < list.length; i++) {
      const h = list[i];
      if (h.placed && ((h.x-a.x)**2+(h.z-a.z)**2 < 2.7**2 || h.seat?.box === hit)) return;
    }
    if (this.owner.distance < 2) return;
    const m = 35*this.rig.breed.scale**2;
    if (!this.cm.knockdowns?.hit(hit, this.speed, m, vx,vz) || !a.fly) return;
    const f = a.fly;
    f.vx = vx*.075; f.vz = vz*.075; f.vy = .6; f.w = 4.3;
    this.control.nuisance('chair');
  }

  scattered(kind) {
    if (kind === 'goose') this.control.nuisance('geese');
  }

  // Bound horizontal substeps as well as frame dt: even a tiny dog at
  // full tilt can't tunnel through a chain-link panel on a slow frame.
  move(dt, sprint) {
    const p = this.position, d = this.rig, r = d.play, scale = d.breed.scale;
    const keys = this.cm.keys, owner = this.owner;
    if (owner.reuniting) {
      this.held = keys.up > .3;
      return;
    }
    const step = +keys.forward - .58*keys.backward;
    const steer = this.nose.mark ? 0 : +keys.left - keys.right;
    let speed = this.swim ? 3.42+1.66*scale : sprint ? 7.2 + 4.65*scale : this.trot;
    this.desired = speed * step;
    if (owner.state === 'approach') speed = Math.min(speed,1.58);
    if (owner.state === 'clip' || this.shake > 0) speed = 0;
    const rate = (4.61 - scale*1.07) / (1+.077*Math.abs(this.speed));
    this.turn = smooth(this.turn, steer * rate + this.nose.tug + (this.nose.mark ? 0 : this.control.pull), this.nose.mark ? 25 : 15, dt);
    this.heading += this.turn * dt * (this.airborne ? .65 : 1);
    const jump = keys.up > .3;
    if (jump && !this.nose.mark && !this.held && !this.airborne && !this.swim && this.shake <= 0 && owner.state !== 'clip') {
      this.airborne = true;
      this.vy = (5.05 + 1.64*scale) * (this.owner.led ? .92 : 1);
    }
    this.held = jump;
    const drive = !speed ? 0 : this.nose.mark || this.nose.step ? this.nose.step : step*speed;
    if (this.nose.mark) this.desired = drive;
    this.speed = smooth(this.speed, drive, this.airborne ? 1.25 : (sprint ? 7.62 : 11.53), dt);
    if (Math.abs(this.speed) < .018) this.speed = 0;
    this.advance(dt,17);
  }

  advance(dt, gravity) {
    const p = this.position, d = this.rig, r = d.play, scale = d.breed.scale;
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    let vx = fx*this.speed, vz = fz*this.speed;
    const radius = this.riding ? Math.max(this.radius,.62*scale) : this.radius;
    const n = Math.max(1, Math.ceil(Math.abs(this.speed)*dt/.18)), t = dt/n;
    let floor = p.y;
    for (let i = 0; i < n; i++) {
      p.x = clamp(p.x+vx*t,TOWN_BOUNDS.minX+4,TOWN_BOUNDS.maxX-4);
      p.z = clamp(p.z+vz*t,TOWN_BOUNDS.minZ+4,TOWN_BOUNDS.maxZ+760);
      const tx = p.x, tz = p.z;
      if (!this.park) this.control.clearTraffic(p,radius);
      if (!this.riding) this.people.contact(fx,fz);
      const hit = this.cm.dogContact(p,radius,.79*scale);
      // Passive flight after a bike impact. Keep glancing momentum along a
      // wall, with a small rebound instead of pushing the muzzle into it.
      if (this.riding && (p.x !== tx || p.z !== tz)) {
        const distance = Math.hypot(p.x-tx,p.z-tz);
        const nx = (p.x-tx)/distance, nz = (p.z-tz)/distance;
        const into = -(nx*vx+nz*vz);
        if (into > 0) {
          const bounce = Math.min(2.2,into*.22);
          vx = (vx+nx*into)*.82+nx*bounce;
          vz = (vz+nz*into)*.82+nz*bounce;
          this.speed = Math.hypot(vx,vz);
          this.heading = Math.atan2(vx,vz);
          if (this.vy > 0) this.vy *= .72;
        }
      }
      if (!this.riding && hit?.knock?.kind === 'chair' && this.speed > 7.3) this.tipChair(hit,vx,vz);
      floor = this.ground(p.x,p.z);
      const a = this.park?.agility;
      if (a && Math.abs(p.x-a.x) < 1.5) {
        // Leaving a side of the A-frame is a short drop. The slope
        // itself is shallow enough to keep all four feet planted.
        if (!this.airborne && p.y > floor+.25 && Math.abs(p.z-a.ramp) < a.length) {
          this.airborne = true;
          this.vy = 0;
        }
        if (this.airborne && Math.abs(p.z-a.tunnel) < 1.85 && Math.abs(p.x-a.x) < .99) {
          const headroom = 1.74-.95*scale;
          if (p.y + this.vy*t > floor+headroom) {
            p.y = floor+headroom;
            this.vy = 0;
          }
        }
      }
      const level = waterLevel(p.x,p.z);
      const water = level != null && riverDepth(p.x,p.z) > .34*scale && floor < level-.32*scale;
      const surface = water ? level : floor;
      if (this.airborne) {
        p.y += this.vy * t - .5*gravity*t*t;
        this.vy -= gravity*t;
      }
      if (!this.airborne || p.y <= surface) {
        if (this.airborne && !water) r.land = 1;
        this.airborne = false;
        this.vy = 0;
        p.y = surface;
        if (water) this.wet = true;
        else if (this.wet && (level == null || floor >= level+.012 || riverDepth(p.x,p.z) < .015)) {
          this.shake = 1; this.wet = false; this.sound('splash',p,.37);
        }
        if (!this.swim && water) {
          // The root moves from the lake bed to the surface this frame.
          // Start with the legs already partway into the first stroke.
          r.swim = Math.max(.5, r.swim);
          this.sound('splash',p,.64);
        }
        this.swim = water;
        if (water) this.shake = 0;
      }
    }
    r.land *= Math.exp(-dt*12);
    r.air = this.airborne ? clamp((p.y-floor)*4,0,1) : 0;
    r.pitch = this.airborne ? -this.vy*.051 : 0;
    r.lean = -.059*this.turn*Math.min(1,Math.abs(this.speed)*.28);
    this.park = dogParkAt(p.x,p.z);
  }

  update(dt) {
    if (this.passenger.exiting) return;
    dt = Math.min(.085, dt);
    const p = this.position, d = this.rig, r = d.play;
    const x = p.x, z = p.z;
    this.age += dt;
    this.barkTime = Math.max(0,this.barkTime-dt);
    this.shake = Math.max(0,this.shake-dt);
    r.sniff = 0; r.interest = 0; r.look = r.up = 0;
    if (this.fetch.busy && !this.fetch.carrying) {
      const ball = this.fetch.pos;
      const dx = ball.x - p.x, dz = ball.z - p.z;
      r.interest = .88;
      r.look = clamp(Math.atan2(dx*Math.cos(this.heading)-dz*Math.sin(this.heading),
        dx*Math.sin(this.heading)+dz*Math.cos(this.heading)), -.62,.62);
      r.up = clamp(Math.atan2(ball.y-p.y-.58, Math.hypot(dx,dz)), -.37, .52);
    }
    this.nose.update(dt);
    const sprint = this.cm.wantsRun(this.stamina) && !this.swim;
    const fromPark = this.park, inAir = this.airborne;
    this.people.collect();
    this.move(dt, sprint);
    this.trail.record(p);
    this.owner.update(dt, fromPark, inAir);
    const reset = this.control.update(dt);
    this.overShoulder = smooth(this.overShoulder, this.park || this.owner.loose ? 0 : 1, 6, dt);
    this.fetch.prepare(dt);
    // Lead a rising throw by a fraction of a second. Ease back to the
    // horizon on the descent, without following every bounce or carry.
    const f = this.fetch;
    let tilt = 0;
    if (f.airborne) {
      const dx = f.pos.x-p.x, dz = f.pos.z-p.z, ahead = dx*Math.sin(this.heading) + dz*Math.cos(this.heading);
      const high = f.pos.y+.11*f.v.y-p.y-.7*d.breed.scale;
      tilt = clamp(Math.atan2(high,Math.max(1,ahead-.32))-.28,0,.86)*clamp(ahead*1.8,0,1);
    }
    this.watchBall = smooth(this.watchBall, tilt, 11, dt);
    d.x = p.x; d.z = p.z; d.yaw = this.heading;
    d.turn = this.turn*.29;
    d.vx = reset ? 0 : (p.x-x)/Math.max(.001,dt); d.vz = reset ? 0 : (p.z-z)/Math.max(.001,dt);
    const speed = Math.hypot(d.vx,d.vz);
    // Only spend a burst on forward distance actually gained. A fence
    // or a taut lead can stop the dog while Shift is still held.
    this.stamina.available = !this.swim;
    const forward = d.vx*Math.sin(this.heading) + d.vz*Math.cos(this.heading);
    this.cm.spendStamina(this.stamina, dt, sprint && forward > this.trot);
    if ((this.owner.led || this.people.blocked) && Math.abs(this.speed) > speed) this.speed = Math.sign(this.speed)*speed;
    d.speed = smooth(d.speed,speed,19,dt);
    r.base = p.y;
    r.wag = this.fetch.busy || this.barkTime > 0 || this.people.walker ? 1 : .5;
    r.bark = Math.sin(Math.PI*this.barkTime/.33);
    r.shake = Math.sin(Math.PI*this.shake);
    r.swim = smooth(r.swim, this.swim ? 1 : 0, 16, dt);
    if (!this.swim && r.swim < .02) r.swim = 0;
    this.people.lookUp();
    stepDog(d,dt,0,0,0,1,this.ground,true,1,true);
    this.people.update(dt);
    const y = this.ground(p.x,p.z);
    this.mesh.visible = !this.swim && (this.airborne || !this.hasContacts);
    this.mesh.position.set(p.x,y+.016,p.z);
    this.mesh.rotation.y = this.heading;
    const size = d.breed.scale;
    this.shadow.scale.set(.85*size,1,size*1.48);
  }

  // Right-hand targets are ready after poseCharacters. Submit together
  // with the crowd a little later in the frame (also in both mirrors).
  afterPose(dt) {
    // A route bus gets its body matrix later, during traffic.update.
    // Pose both passengers only after that frame has been written.
    if (this.companion.activity === 'bus') this.busStep = Math.min(dt,.085);
    else if (this.companion.mode) this.companion.update(Math.min(dt,.085));
    else if (this.riding || this.passenger.exiting) this.passenger.update(Math.min(dt,.085));
    else if (this.active) this.fetch.update(dt);
    // The unpersisted dog isn't in the scene's list of vehicle roots.
    if (this.mesh.visible) this.mesh.updateMatrixWorld();
    this.friends.update(dt,this.cm.getActiveEntity().position,this.active ? this.rig : null,this.sound);
  }

  drawDogs(batch) {
    if (this.busStep != null && this.companion.activity === 'bus') this.companion.update(this.busStep);
    this.busStep = null;
    this.friends.drawDogs(batch);
    if (this.active && (this.riding || !this.cm.viewInside)) batch.submit(this.rig,this.riding || this.passenger.exiting ? null : this.owner.grip());
  }

  view(out, look, yaw, pitch, zoom, pov) {
    if (!pov) yaw += this.nose.orbit;
    const p = this.position, size = this.rig.breed.scale, sx = Math.sin(yaw), sz = Math.cos(yaw);
    const h = this.swim ? .29 : (.73+.389*(this.rig.breed.leg-1))*size;
    const face = clamp((Math.cos(yaw-this.heading)-.6)*2.5,0,1);
    if (pov) {
      const height = this.swim ? .28 : h - this.rig.play.sniff*.4*size;
      out.set(p.x+.32*size*sx,p.y+height,p.z+.32*size*sz);
      look.set(out.x + 6*sx, out.y + 6*Math.tan(this.watchBall*face) - 6*Math.sin(pitch) - .31, out.z + 6*sz);
      this.nose.watchSquirrel(out,look);
      return;
    }
    const line = this.overShoulder;
    // Float over the swinging gate while the owner catches up, keeping
    // the camera out of the mesh even when the second leaf shuts behind us.
    const site = this.friends.area;
    const pass = site ? clamp((8-Math.hypot(p.x-site.gateX,p.z-site.gateZ))*.28,0,1) : 0;
    const lift = pass*pass*(3-2*pass);
    // Give the throw some headroom and keep the landing visible over the dog.
    const chase = this.fetch.chasing ? face : 0;
    // Come beside the dog's shoulder as it points. The usual wide
    // leash shot would sweep through the handler when the dog turns.
    const focus = this.nose.watch;
    const dist = (2.1 + 1.45*chase + .48*size + 1.92*line - (1.92*line+.15)*focus + Math.min(1.13,Math.abs(this.speed)*.102))*zoom;
    const along = Math.cos(pitch)*dist, side = this.shoulder*(line*1.75*(1-focus)+.92*focus) + lift*.47*(1-line);
    const x = p.x - sx*along + sz*side, z = p.z - sz*along - sx*side;
    const y = this.swim ? .66 : .646 + .292*size + .66*chase + .49*focus;
    out.set(x, Math.max(this.ground(x,z)+.29, p.y + y*zoom + dist*Math.sin(pitch) + 1.94*lift), z);
    const a = site?.agility;
    if (a && Math.abs(x-a.x) < 1 && Math.abs(p.x-a.x) < 1) {
      // Keep the line of sight under the arch even when the dog
      // jumps just inside the opening and the lens is still outside.
      const gap = Math.max(0,Math.min(Math.abs(z-a.tunnel),Math.abs(p.z-a.tunnel))-2);
      if (gap < 2) {
        const offset = (x-a.x)*.98;
        out.y = Math.min(out.y,this.ground(x,z)+.76+Math.sqrt(1-offset*offset)+gap*gap);
      }
    }
    const ahead = 1.9 - 1.46*lift - (this.nose.mark ? .7 : 0);
    const rise = this.fetch.airborne ? clamp((this.fetch.pos.y-p.y-.73)*.51,0,1.5) : 0;
    look.set(p.x+sx*ahead, p.y + h*.68 + rise*chase, p.z+sz*ahead);
    this.nose.watchSquirrel(out,look);
  }
}
