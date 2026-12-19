// The passenger shares the skinned dog batch even on the road. Pose in
// chassis space, then compose the car's sprung transform with each bone.
import { Matrix4, Vector3 } from 'three/webgpu';
import { BODY_SPECS } from './cars.js';
import { MOTO_SPECS } from './motorcycles.js';
import { doorLayout, openDoor } from './car-door.js';
import { stepDog } from './dog-stride.js';
import { DOG_CABS, dogCab, fitWindow } from './dog-seats.js';
import { inPark } from './outdoors.js';

const clamp = (v,a,b) => Math.max(a,Math.min(b,v));
const mix = (a,b,t) => a+(b-a)*t;
const ease = t => t*t*(3-2*t);
const smooth = (a,b,t) => ease(clamp((t-a)/(b-a),0,1));
const angle = a => a - Math.PI*2*Math.round(a/(Math.PI*2));
const local = new Vector3();

const boats = {
  kayak:'Ride in kayak', canoe:'Ride in canoe', rowboat:'Ride in rowboat', tube:'Ride on tube',
  pedal:'Ride in pedal boat', paddleboat:'Ride in pedal boat', motorboat:'Ride in motorboat'
};

export class DogPassenger {
  constructor(game) {
    this.game = game;
    this.choice = { mode:null, label:'', parked:null, moving:null, rack:null, beach:null, boat:null, tied:null, river:null, launch:null, runabout:null, pad:null,
      special:null, machine:null, semi:null, ground:null, train:null, bus:null, onBus:null, hill:null };
    this.airBias = (x,z) => this.facing(x,z);
    this.copPad = { police:true };
    this.source = 'parked';
    // Each source can win the comparison until all the others have
    // been considered. Keep separate results for the next hint poll.
    this.rack = {};
    this.beach = {};
    this.rental = {};
    this.tied = {};
    this.river = {};
    this.own = {};
    this.offerBoat = (source,item,distance,x,z,kind) => {
      this.offer('kayak',boats[kind],distance*this.facing(x,z),source,item);
    };
    this.bias = (x,z) => {
      const p = game.position;
      this.exit.set(x,game.ground(x,z),z);
      return Math.abs(this.exit.y-p.y)<1.25 && game.trail.clear(p,this.exit,.11) ? this.facing(x,z) : Infinity;
    };
    this.bikeClear = (x,z,yaw,kind,reach) => game.cm.bikeClear(x,z,yaw,kind,reach);
    this.matrix = new Matrix4();
    this.paws = [new Vector3(),new Vector3()];
    this.feet = new Vector3();
    this.exit = new Vector3();
    this.side = -1; this.latch = this.yaw = 0;
    this.out = this.phase = this.turn = this.brake = this.window = 0;
    this.car = this.swing = null;
    this.exiting = false;
    // nearestCar uses the same candidate set as F on foot. Reuse this
    // callback for the HUD and check the exact vehicle again at boarding.
    this.offerFleet = (source,item,kind) => {
      const label = DOG_CABS[kind]?.label;
      if (!label) return;
      const p = game.position, y = item.y ?? item.v?.group?.position.y ?? game.cm.getGroundHeight(item.x,item.z,'car');
      if (Math.abs(p.y-y)>1.5) return;
      // Check as far as the body, not through the bulk of a trailer,
      // vehicle collider or set of caterpillar tracks.
      const length = Math.hypot(item.x-p.x,item.z-p.z);
      if (length>.01) {
        this.exit.set(item.x,y,item.z).lerp(p,1-Math.min(1,item.d/length));
        if (!game.trail.clear(p,this.exit,.09,item.v?.collider)) return;
      }
      this.offer('car',label,item.d*this.facing(item.x,item.z)/2.5,source,item);
    };
    this.ratePassing = (v,y) => {
      const p = game.position;
      if (!(BODY_SPECS[v.bodyType]?.cabin || DOG_CABS[v.bodyType] || this.bike(v.bodyType)) || Math.abs(y-p.y) > 1.25 ||
          !game.trail.clear(p,this.exit.set(v.x,y,v.z),.09)) return Infinity;
      return this.facing(v.x,v.z);
    };
  }

  bike(kind) {
    return !!MOTO_SPECS[kind];
  }

  carLabel(kind) {
    if (kind === 'escooter') return 'Ride e-scooter';
    if (kind === 'hoverboard') return 'Ride hoverboard';
    if (DOG_CABS[kind]) return DOG_CABS[kind].label;
    return this.bike(kind) ? 'Ride bike' : 'Ride shotgun';
  }

  // Reuse one F prompt and one source reference. Clearing the previous
  // source matters when, for example, a rack stands next to a parked car.
  offer(mode,label,score,source = 'parked',item = null) {
    if (!(score < this.best)) return;
    this.best = score;
    const c = this.choice;
    c[this.source] = null;
    this.source = source;
    c[source] = item;
    c.mode = mode;
    c.label = label;
  }

  facing(x,z) {
    const g = this.game, dx = x-g.position.x, dz = z-g.position.z;
    const d = Math.hypot(dx,dz);
    return d < .3 ? 1 : 1-.45*(dx*Math.sin(g.heading)+dz*Math.cos(g.heading))/d;
  }

  // Parked, last driven or passing. As for a person, favour the one
  // ahead of the dog when two vehicles are within reach.
  nearest() {
    const g = this.game, p = g.position, cm = g.cm, car = cm.entities.car;
    if (g.park || g.airborne || g.shake || this.exiting || (!g.owner.led && g.owner.distance > 3.1)) return null;
    this.best = Infinity;
    const k = cm.entities.kayak;
    if (k && boats[k.boat] && !k.ashore) {
      const at = k.position, d = Math.hypot(at.x-p.x,at.z-p.z);
      if (d < 7 && Math.abs(at.y-p.y)<2 && g.trail.clear(p,at,.09,k))
        this.offer('kayak',boats[k.boat],d*this.facing(at.x,at.z)/7);
    }
    cm.nearbyBoats(p,this.offerBoat,this);
    if (g.swim) return this.best < Infinity ? this.choice : null;
    const hill = cm.sledding?.launchAt(p);
    if (hill) {
      this.offer('person',cm.sledding.hill ? 'Sled again' : 'Sled',-1,'hill',hill);
      return this.choice;
    }
    // Match the two doors on a route bus. The driver's side is
    // available in traffic, the curb door only while stopped.
    if (g.traffic.driveBus?.(p.x,p.z,2.5,true)) {
      this.offer('car',DOG_CABS.bus.label,-1,'bus',true);
      return this.choice;
    }
    if (g.traffic.boardBus?.(p.x,p.z,5,true)) {
      this.offer('person','Board the bus',-1,'onBus',true);
      return this.choice;
    }
    // Both kinds of aircraft use the fly controller. A pad refers to
    // an airport aircraft, whereas the last one flown is already ours.
    const h = cm.entities.helicopter;
    if (h) {
      const at = h.position, d = Math.hypot(at.x-p.x,at.z-p.z);
      if (d < 7.5 && Math.abs(at.y-p.y) < 2 && at.y-cm.helicopterFloor(h,at.y) <= .8)
        this.offer('helicopter',h.craft === 'plane' ? 'Ride in plane' : 'Ride in helicopter',d*this.facing(at.x,at.z)/7.5);
      const pad = cm.airport?.nearest(p.x,p.z,7.5,this.airBias);
      if (pad) this.offer('helicopter',pad.kind === 'plane' ? 'Ride in plane' : 'Ride in helicopter',
        pad.d*this.facing(pad.x,pad.z)/7.5,'pad',pad);
      const cop = cm.policeHeli?.nearest?.(p.x,p.z,7.5);
      if (cop) this.offer('helicopter','Ride in helicopter',cop.d*this.facing(cop.x,cop.z)/7.5,'pad',Object.assign(this.copPad,cop));
    }
    const cycle = cm.entities.cyclist;
    if (cycle && !cycle.airborne) {
      const at = cycle.position, d = Math.hypot(at.x-p.x,at.z-p.z);
      if (d < 2.4 && Math.abs(at.y-p.y)<1.25 && g.trail.clear(p,at,.09,cycle))
        this.offer('cyclist','Ride bike',d*this.facing(at.x,at.z)/2.4);
    }
    const rack = cm.bikeRacks?.nearest(p.x,p.z,1.8,this.bias,this.bikeClear,this.rack);
    if (rack) this.offer('car','Ride bike',rack.d*this.facing(rack.x,rack.z)/1.8,'rack',rack);
    const scooter = cm.scooters?.nearest(p.x,p.z,1.8,this.bias);
    if (scooter) this.offer('car','Ride e-scooter',scooter.d*this.facing(scooter.x,scooter.z)/1.8,'rack',scooter);
    cm.nearbyFleet(p,this.offerFleet);
    const train = cm.railways?.nearestCab?.(p.x,p.z,p.y,3);
    if (train) this.offer('car',DOG_CABS.train.label,train.d*this.facing(train.x,train.z)/3,'train',train);
    // A driven truck or buggy stays with the player until exchanged.
    // Compare the nearest point on that body with a new fleet vehicle.
    const cab = dogCab(car);
    if (cab && !cm.groundReturned(car) && !car.tumble && !car.airborne && Math.abs(car.speed)<=1 &&
        Math.abs(p.y-car.position.y)<(car.train ? 3 : 1.5)) {
      const sn = Math.sin(car.heading), cs = Math.cos(car.heading);
      const dx = p.x-car.position.x, dz = p.z-car.position.z;
      const d = Math.hypot(Math.max(0,Math.abs(dx*cs-dz*sn)-car.boxW),
        Math.max(0,Math.abs(dx*sn+dz*cs)-car.boxL));
      if (d<2.5 && g.trail.clear(p,car.position,.09,car))
        this.offer('car',cab.label,d*this.facing(car.position.x,car.position.z)/2.5);
    }
    const list = cm.nearColliders(p.x,p.z,4.2,false);
    let score = Infinity, entry = null, target = null;
    for (let i = -1; i < list.length; i++) {
      const c = i < 0 ? null : list[i].parked;
      if (i < 0 ? !(car.cockpit || this.bike(cm.carLook?.kind)) || car.tumble || car.airborne || Math.abs(car.speed)>1 :
        !c || c.gone || !(BODY_SPECS[c.kind]?.cabin || DOG_CABS[c.kind] || this.bike(c.kind))) continue;
      const at = c || car.position;
      const d = Math.hypot(p.x-at.x,p.z-at.z);
      if (d >= 4.2 || Math.abs((c ? c.g+c.y : at.y)-p.y) > 1.25) continue;
      const weight = d*this.facing(at.x,at.z)/4.2;
      if (weight < score) { score = weight; entry = c; target = at; }
    }
    // clear() reuses the collider list, so finish scanning it first.
    if (target) {
      const q = this.exit;
      if (entry) q.set(entry.x,entry.g+entry.y,entry.z);
      else q.copy(car.position);
      if (!g.trail.clear(p,q,.09,entry ? entry.collider : car)) score = Infinity;
    }
    const passing = g.traffic.nearestCar?.(p.x,p.z,5,this.ratePassing);
    const kind = entry ? entry.kind : cm.carLook?.kind;
    this.offer('car',this.carLabel(kind),score,'parked',entry);
    if (passing) this.offer('car',this.carLabel(passing.bodyType),
      Math.hypot(passing.x-p.x,passing.z-p.z)*this.facing(passing.x,passing.z)/5,'moving',passing);
    return this.best < Infinity ? this.choice : null;
  }

  board(car,seated = false) {
    this.game.startRide();
    this.car = car;
    car.dogPassenger = this;
    this.out = this.window = this.turn = this.brake = this.look = this.scan = this.interest = 0;
    this.speed = car.speed;
    this.heading = car.heading;
    this.phase = seated ? 1 : 0;
    this.exiting = false;
    this.fit(car.cockpit);
  }

  fit(cp) {
    const seat = cp.layout.seat, { spec, shape } = cp.panels;
    this.seat = seat;
    const low = cp.layout.low, z = Math.max(seat.z+.14,spec.doors[1]+.193);
    this.at = Math.min(z, spec.doors[0]-.21);
    const c = shape.cabin(this.at);
    this.sill = c.beltY;
    this.width = c.beltX;
    this.cushion = seat.y-.004;
    // Lower the shoulders in a coupe and let a little dog stand higher
    // on its haunches. Do not grow a small breed to fill a truck cabin.
    const breed = this.game.rig.breed;
    // The neck starts on the scaled rib cage. Keep the nape at the
    // same point above the sill for a pug and for a long dachshund.
    const ceiling = shape.cabinTop(shape.cabin(seat.z+.30),seat.x+.073);
    const crown = breed.pointed ? .932 : breed.curly ? .89 : .854;
    this.size = Math.min(breed.scale, low ? .86 : .965, (ceiling-seat.y-.043)/crown);
    const rail = shape.cabin(this.at+.17).railY;
    this.duck = Math.max(.02, this.sill + this.size*(crown-.465) - rail + .043);
    fitWindow(this,breed);
  }

  // Integrate with the driver's normal swing/transfer when available.
  // Otherwise animate the door on the dog's side for the short hop.
  door() {
    const g = this.game, cm = g.cm, car = this.car;
    const frame = car.chassisPivot;
    frame.updateWorldMatrix(true,false);
    frame.worldToLocal(this.feet.copy(g.position));
    this.yaw = angle(g.heading-car.heading);
    const move = cm.doorMove;
    const door = move?.door || doorLayout(car.cockpit,this.feet.x>0 ? 1 : -1);
    this.side = door.side;
    this.latch = mix(door.back,door.front,.37);
    if (!move) {
      this.angle = cm.doorClearance(car,door);
      if (this.angle > 0) this.swing = openDoor(car.cockpit,door);
    }
  }

  leave() {
    const g = this.game, cm = g.cm, car = this.car;
    const at = g.owner.position, p = g.position;
    // Use the same clear side as the driver so the lead never crosses
    // the roof. Try along the sill, then further out in a tight space.
    const f = Math.sin(car.heading), c = Math.cos(car.heading);
    const side = (at.x-car.position.x)*c-(at.z-car.position.z)*f > 0 ? 1 : -1;
    p.copy(at);
    for (let i = 0; i < 8; i++) {
      const a = i%2 ? -1 : 1;
      const dz = i<4 ? a*(i<2 ? 1.3 : .88) : a*.43;
      const dx = side*(i<4 ? .51 : i<6 ? 1.23 : .18);
      const q = this.exit.set(at.x+f*dz+c*dx,at.y,at.z+c*dz-f*dx);
      if (Math.abs((q.x-car.position.x)*c-(q.z-car.position.z)*f) < car.boxW+.32 &&
          Math.abs((q.x-car.position.x)*f+(q.z-car.position.z)*c) < car.boxL+.32) continue;
      const safe = cm.carExit(car,q);
      if (safe) { p.copy(safe); break; }
    }
    car.dogPassenger = null;
    g.riding = false;
    g.heading = car.heading;
    g.teleported(true);
    g.shoulder = side;
    this.exiting = true;
    this.out = this.window = this.turn = this.brake = 0;
    this.phase = 1;
    car.cockpit.lowerWindow(0);
    this.door();
  }

  stop() {
    if (this.car) {
      this.car.dogPassenger = null;
      this.car.cockpit?.lowerWindow(0);
    }
    this.swing?.(0);
    this.car = this.swing = null;
    this.game.rig.play.ride = null;
    this.exiting = false;
  }

  // The most interesting thing *on this side* of the road. Sample a
  // short distance ahead and turn smoothly as it passes the passenger.
  glance() {
    const g = this.game, car = this.car, p = car.position;
    const f = Math.sin(car.heading), c = Math.cos(car.heading);
    const people = g.traffic.peds;
    let best = 22*22, turn = 0;
    const animal = g.animals?.nearestSquirrel?.(p.x,p.z,-c,f,23);
    for (let i = -1; i < people.length; i++) {
      const h = i < 0 ? animal : people[i];
      if (i < 0 ? !h : !h.placed || h.ragdoll) continue;
      const dx = h.x-p.x, dz = h.z-p.z, d = dx*dx+dz*dz;
      if (d >= best) continue;
      const right = dz*f-dx*c, ahead = dx*f+dz*c;
      if (right < 1 || ahead < -6) continue;
      best = d;
      turn = Math.atan2(right,ahead);
    }
    this.interest = turn || (inPark(p.x+f*10-c*13,p.z+c*10+f*13) ? 1.14 : .59);
  }

  update(dt) {
    const g = this.game, car = this.car, d = g.rig, r = d.play;
    if (!car?.cockpit) { g.stop(); return; }
    const move = g.cm.doorMove;
    const speed = car.speed, mph = Math.abs(speed)*2.237;
    const k = 1-Math.exp(-dt*8.5);
    const frame = car.chassisPivot;
    frame.updateWorldMatrix(true,false);
    this.matrix.copy(frame.matrixWorld);
    if (this.exiting || this.phase < 1) {
      this.phase = move ? 1-clamp(move.t*move.span-move.cross,0,1)
        : clamp(this.phase+(this.exiting ? -1 : 1)*dt*(mph > 1 ? 5 : 1.25),0,1);
      if (this.swing) {
        const a = smooth(.01,.25,this.phase)*(1-smooth(.71,.97,this.phase));
        this.swing(a*this.angle);
        if (this.exiting ? !this.phase : this.phase === 1) this.swing = null;
      }
      if (this.exiting && !this.phase) {
        this.stop();
        d.active = false;
        r.size = 1;
        r.air = r.lean = r.sit = r.pitch = r.wind = 0;
        return;
      }
    }
    if (!this.exiting) {
      g.position.copy(car.position);
      g.heading = car.heading;
      g.barkTime = Math.max(0,g.barkTime-dt);
    }
    // Roll the pane down before the first paw lands. On deceleration
    // it stays down until the dog has drawn its muzzle back in.
    this.window = clamp(this.window+dt*(this.exiting ? -2 : 2.6),0,1);
    car.cockpit.lowerWindow(this.window);
    const outside = this.phase === 1 && !this.exiting && this.window > .85 && !car.tumble;
    const stand = outside ? smooth(7.8,12.5,mph) : 0;
    this.out = mix(this.out,stand,1-Math.exp(-dt*5.4));
    const o = this.out, s = this.size, v = Math.max(.001,dt);
    this.turn = mix(this.turn,clamp(speed*angle(car.heading-this.heading)/v/10,-1,1),k);
    this.brake = mix(this.brake,clamp((this.speed-speed)/v/10,0,1),k);
    this.speed = speed; this.heading = car.heading;
    if ((this.scan-=dt) <= 0) { this.scan=.19; if (o>.15) this.glance(); }
    // In flight face into the wind instead of watching the street below.
    if (car.airborne) this.interest = .88;
    const driver = .12+.67*smooth(.32,.88,Math.sin(d.age*1.67));
    this.look = mix(this.look,mix(driver,clamp(1.47-this.interest,-.7,.71),o),1-Math.exp(-dt*5));
    // Keep the spine inside the window. Shoulder to sill distance is
    // small enough for the front elbows to bend at their usual lengths.
    const h = smooth(.17,.69,this.phase), hop = 4*h*(1-h);
    const throughWindow = 4*o*(1-o);
    const z = mix(this.seat.z+.078,this.at,o) + .032*this.brake - .094*throughWindow;
    const x = mix(-this.seat.x,-this.width+this.inset*s,o) - .014*this.turn;
    const base = mix(this.cushion, this.sill-.512*s,o) + .051*s*smooth(.7,.98,o)
      - this.duck*smooth(.11,.45,o)*(1-smooth(.883,.996,o));
    const through = this.side*(this.width+.36);
    const toDoor = smooth(0,.27,this.phase);
    d.x = mix(mix(this.feet.x,through,toDoor),x,h);
    d.z = mix(mix(this.feet.z,this.latch,toDoor),z,h);
    d.yaw = mix(this.yaw,-1.48*o,h) - this.side*1.38*hop;
    d.turn = d.speed = d.vx = d.vz = 0;
    r.ride = this;
    r.size = mix(1,s/d.breed.scale,h);
    r.base = mix(this.feet.y,base,h) + hop*.33;
    r.air = hop;
    r.pitch = .08*this.brake + hop*(h-.5)*.91;
    r.lean = .15*this.turn + .087*o*this.brake;
    r.sit = h*(1-.43*o);
    r.interest = h;
    r.up = -.015 - .053*o;
    r.look = this.look*h;
    r.wind = o*(.28+.72*smooth(10,51,mph));
    r.wag = .64+.31*Math.sin(d.age*4);
    r.bark = Math.sin(Math.PI*g.barkTime/.33);
    stepDog(d,dt,0,0,0,1,g.ground,true,1,true);
  }

  // Track the muzzle, reveal the airborne car, then swing up behind it
  // with the horizon level so the landing is visible even on a long jump.
  jumpView(eye, at, t, heading) {
    const out = smooth(.03,.65,t), arc = smooth(.32,1,t);
    const y = this.sill + .19*this.size;
    const a = 2.02 - 1.53*arc, arm = 2.17 + 3.76*out + 2.97*arc;
    const x = -Math.sin(a)*arm, z = -Math.cos(a)*arm;
    eye.set(x,y+.14-.26*out,z).applyMatrix4(this.matrix);
    at.set(-this.width*(1-out), y-.43*out, this.at*(1-out)).applyMatrix4(this.matrix);
    const p = this.car.position, sn = Math.sin(heading), cs = Math.cos(heading);
    local.set(p.x+cs*x+sn*z,p.y+1.65+2.52*arc,p.z+cs*z-sn*x);
    eye.lerp(local,arc);
    at.lerp(local.set(p.x+sn,p.y+.8,p.z+cs),arc);
  }

  // Follow the actual door. The driver may have to exit into the other
  // seat in tight parking, so taking a fixed shoulder can hide the hop.
  doorView(eye, at) {
    eye.set(this.side*4.73,1.51,-1.87).applyMatrix4(this.matrix);
    at.set(this.side*1.17,.74,this.latch).applyMatrix4(this.matrix);
  }
}
