// A dog at large calls out a single municipal van, independent of wanted
// stars. The van never follows onto the sidewalk. The last stretch is on
// foot, with a spare hand for a tennis ball instead of a traffic stop.
import * as THREE from 'three/webgpu';
import { PersonRig } from './pedestrians.js';
import { inPark } from './outdoors.js';
import { districtAt } from './city-config.js';
import { closestDogPark } from './dog-park-sites.js';
import { waterLevel, riverDepth, groundHeight } from './terrain.js';
import { carStyleCode } from './cars.js';
import { dogCitation } from './wanted.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const angle = a => a - 2*Math.PI*Math.round(a/(2*Math.PI));
const footprint = () => ({ x: 0, z: 0, fx: 0, fz: 1, halfW: .37, halfL: .37 });

function roofLight(scene) {
  // One little turned lens with a magnetic foot; no light, map or bloom pass.
  const profile = [[.13,0],[.14,.026],[.14,.054],[.117,.061],[.115,.077],
    [.114,.16],[.104,.185],[.088,.197],[0,.203]].map(([r,h]) => new THREE.Vector2(r,h));
  const lens = new THREE.LatheGeometry(profile, 18);
  const colors = new THREE.Float32BufferAttribute(new Float32Array(lens.attributes.position.count*3), 3);
  const c = new THREE.Color();
  for (let i = 0; i < colors.count; i++) {
    const j = i%profile.length;
    c.setHex(j < 4 ? 0x1c2327 : j === 5 ? 0xffcb49 : 0xf38b11);
    colors.setXYZ(i, c.r, c.g, c.b);
  }
  lens.setAttribute('color', colors);
  lens.translate(0, 2.65, -.29);
  const light = new THREE.Mesh(lens, new THREE.MeshBasicMaterial({ vertexColors: true }));
  light.name = 'Animal Control · amber beacon';
  light.visible = light.matrixAutoUpdate = false;
  scene.add(light);
  return light;
}

export class DogControl {
  constructor(game, scene) {
    this.game = game;
    this.service = game.traffic.dogService;
    this.hand = footprint();
    this.boots = footprint();
    this.position = new THREE.Vector3();
    this.fromBank = new THREE.Vector3();
    this.ground = (_, x, z) => game.ground(x,z);
    this.officer = new PersonRig({ seed: .437, scale: .98, female: true, hair: .45 });
    this.officer.pet = { wave: 0, hold: 0, kneel: 0, brace: 0, toss: 0, pat: 0 };
    this.van = { bodyType: 'van', style: carStyleCode({ livery: 7, trim: 2, wheel: 3, plate: 5 }),
      paint: [.887,.914,.939], beacon: roofLight(scene), edge: null,
      x: 0, z: 0, fx: 0, fz: 1, prevX: 0, prevZ: 0, halfL: 3.08, halfW: 1,
      yaw: 0, yawOffset: 0, wheelSpin: 0, steer: 0, pitch: 0, roll: 0,
      speed: 0, acc: 0, blink: 0, blinkPhase: 0, hornAt: -100 };
    this.reset();
  }

  reset() {
    if (this.onFoot) this.game.fetch.ball.visible = false;
    this.service.van = this.service.officer = this.service.owner = null;
    this.van.beacon.visible = false;
    this.onFoot = this.barked = this.marked = this.paddling = false;
    this.heat = this.hidden = this.hideRate = this.timer = this.scan = this.wait = this.pull = this.grace = 0;
    this.range = Infinity;
  }

  nuisance(what) {
    const g = this.game;
    if (g.park || !g.owner.loose || this.grace > 0) return;
    this.hidden = this.hideRate = 0;
    this.heat += what === 'bark' ? .218 : .32;
    if (what === 'bark') this.barked = true;
    if (what === 'mark') this.marked = true;
  }

  // Find a clear stretch of the outside traffic lane near the dog's
  // anticipated path. No reversing, freeways, service paths or wrong-way runs.
  dispatch() {
    const g = this.game, p = g.position, list = this.service.edges, van = this.van;
    const lead = clamp(g.speed*3.55, 0, 42);
    const x = p.x + Math.sin(g.heading)*lead, z = p.z + Math.cos(g.heading)*lead;
    let best = Infinity;
    // The traffic graph ends at the public road. At Swift Run that is
    // 270 m away. Use the mapped lot's drive aisle beside the entrance.
    const site = closestDogPark(p.x,p.z), a = site.aisle;
    if (a && (p.x-a[2])**2+(p.z-a[3])**2 < 90**2) {
      const len = Math.hypot(a[2]-a[0],a[3]-a[1]);
      const fx = (a[2]-a[0])/len, fz = (a[3]-a[1])/len;
      const ahead = (p.x-a[0])*fx+(p.z-a[1])*fz;
      const sign = ahead > len*.5 ? 1 : -1;
      van.edge = site;
      van.x = van.prevX = sign > 0 ? a[0] : a[2];
      van.z = van.prevZ = sign > 0 ? a[1] : a[3];
      van.fx = fx*sign; van.fz = fz*sign;
      van.yaw = Math.atan2(van.fx,van.fz);
      this.left = len-1;
      for (let s = -2; s < len+2; s += 1.1) {
        const q = this.position;
        q.set(van.x+van.fx*s,0,van.z+van.fz*s);
        q.y = groundHeight(q.x,q.z);
        if (g.cm.dogContact(q,1.06,2.4,true)) { this.left = s-3.65; break; }
      }
      if (this.left >= 6) best = (x-a[2])**2+(z-a[3])**2;
    }
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (!e.general || e.closed || e.freeway || e.len < 24 || !e.lanes.length) continue;
      const lane = e.lanes.length-1, r = e.lanes[lane];
      const sx = e.sx + e.rx*r, sz = e.sz + e.rz*r;
      const end = clamp((x-sx)*e.dx + (z-sz)*e.dz, 18, e.len-5);
      const dist = Math.min(end-4, 27);
      const ex = sx + end*e.dx, ez = sz + end*e.dz;
      const ax = ex - dist*e.dx, az = ez - dist*e.dz;
      const score = (x-ex)**2+(z-ez)**2 + (27-dist)*2;
      if (score >= best || (ax-p.x)**2+(az-p.z)**2 < 14**2) continue;
      if (!g.traffic.laneFree(e,lane,end-dist,end)) continue;
      if (waterLevel(ex,ez) != null && riverDepth(ex,ez) > .25) continue;
      const cost = score + (g.traffic.inView(ax,az,4) ? 69 : 0);
      if (cost >= best) continue;
      best = cost;
      van.edge = e;
      van.x = van.prevX = ax; van.z = van.prevZ = az;
      van.fx = e.dx; van.fz = e.dz;
      van.yaw = Math.atan2(e.dx,e.dz);
      this.left = dist;
    }
    if (best === Infinity) return false;
    this.cruise = van.edge === site ? 6.7 : 8.9;
    van.speed = this.cruise;
    van._gy = groundHeight(van.x,van.z);
    this.service.van = van;
    this.timer = 0;
    g.notice('Animal Control is on the way', 2);
    return true;
  }

  // Brake early for a crossing pedestrian, car, owner or dog. Even a dog
  // running straight towards the van only brings it to an earlier stop.
  clearance(x,z,r) {
    const v = this.van, dx = x-v.x, dz = z-v.z;
    if (Math.abs(dx*v.fz-dz*v.fx) > v.halfW+r+.54) return;
    const ahead = dx*v.fx+dz*v.fz;
    if (ahead > 0) this.left = Math.min(this.left,Math.max(0,ahead-v.halfL-r-1.05));
  }

  arrive(dt) {
    const v = this.van, g = this.game, people = g.traffic.peds, cars = this.service.vehicles;
    if (this.left > 0) {
      this.clearance(g.position.x,g.position.z,1.5);
      this.clearance(g.owner.position.x,g.owner.position.z,1);
      for (let i = 0; i < people.length; i++) {
        const h = people[i];
        if (h.placed) this.clearance(h.x,h.z,.81);
      }
      for (let i = 0; i < cars.length; i++) {
        const car = cars[i];
        if (car.edge) this.clearance(car.x,car.z,car.halfWidth);
      }
    }
    const before = v.speed;
    v.speed = Math.min(this.cruise,Math.sqrt(11.4*this.left));
    const s = Math.min(this.left,dt*v.speed);
    v.prevX = v.x; v.prevZ = v.z;
    v.x += s*v.fx; v.z += s*v.fz;
    v.acc = (v.speed-before)/dt;
    this.left -= s;
    if (this.left > .01) return;
    v.speed = this.left = 0;
    const p = this.position;
    const toward = (g.position.x-v.x)*v.fz > (g.position.z-v.z)*v.fx ? 1 : -1;
    // Try both doors, a wider step onto the verge and finally the rear.
    for (let i = 0; i < 10; i++) {
      const side = (i%2 ? -toward : toward) * (i < 4 ? 1.53 : i < 8 ? 2.24 : .63);
      const along = i >= 8 ? -v.halfL-.69 : i%4 < 2 ? 1.01 : -1.83;
      p.set(v.x + along*v.fx + side*v.fz, 0, v.z + along*v.fz - side*v.fx);
      p.y = g.ground(p.x,p.z);
      if (g.cm.dogContact(p,.28,1.72,true)) continue;
      if (Math.abs(p.y - v._gy) > .68 || riverDepth(p.x,p.z) > .09) continue;
      this.heading = Math.atan2(g.position.x-p.x,g.position.z-p.z);
      this.officer.placed = false;
      this.from = Math.max(0,g.trail.end-190);
      this.direct = true;
      this.onFoot = true;
      this.timer = this.sampleIn = 0;
      v.prevX = v.x; v.prevZ = v.z;
      return;
    }
    // A boxed-in van must not retry the same impossible exits forever.
    this.escape();
  }

  pursue(dt) {
    const g = this.game, p = this.position, dog = g.position, rig = this.officer;
    const target = g.trail.follow(this,dog,dt);
    const dx = target.x-p.x, dz = target.z-p.z;
    const step = Math.min(1, dt*6.14/Math.max(.001,Math.hypot(dx,dz))) * clamp(this.timer*3,0,1);
    this.heading += angle(Math.atan2(dx,dz)-this.heading)*(1-Math.exp(-dt*11));
    const x = p.x, z = p.z;
    p.x += dx*step; p.z += dz*step;
    g.cm.dogContact(p,.245,1.68);
    this.clearTraffic(p,.26);
    const floor = g.ground(p.x,p.z);
    if ((waterLevel(p.x,p.z) ?? -Infinity) > floor+.23) { p.x = x; p.z = z; }
    else p.y = floor;
    this.boots.x = p.x; this.boots.z = p.z;
    this.service.officer = this.boots;
    this.range = p.distanceTo(dog);
    rig.pet.wave = .57+.21*Math.sin(this.timer*5.3);
    rig.pet.hold = .32;
    rig.pet.kneel = clamp(1.76-this.range,0,.62);
    rig.update(dt,p.x,p.z,this.heading,this.ground,null,.2*Math.max(0,1-this.timer*4),true);
    if (this.range < 6 && !g.swim) {
      this.pull = clamp(angle(Math.atan2(p.x-dog.x,p.z-dog.z)-g.heading),-.9,.9)*.68*(1-this.range/6);
      if (this.range < 1.16 && !g.airborne && this.timer > .6 && g.trail.clear(p,dog,.16)) return true;
    }
    return false;
  }

  // Traffic yields in its normal lane model. A fast turn into the side of
  // a moving vehicle slides the walker around its footprint without an impact.
  clearTraffic(p,r) {
    const all = this.service.vehicles;
    for (let i = -1; i < all.length; i++) {
      const c = i < 0 ? this.service.van : all[i];
      if (!c?.edge || Math.abs(c.x-p.x)>13 || Math.abs(c.z-p.z)>13 || Math.abs(c._gy-p.y)>2.6) continue;
      const fx = i < 0 ? c.fx : Math.sin(c.yaw), fz = i < 0 ? c.fz : Math.cos(c.yaw);
      const dx = p.x-c.x, dz = p.z-c.z;
      const s = dx*fx+dz*fz, t = dx*fz-dz*fx;
      const side = (i < 0 ? c.halfW : c.halfWidth) + r - Math.abs(t);
      const end = (i < 0 ? c.halfL : c.half) + r - Math.abs(s);
      if (side <= 0 || end <= 0) continue;
      if (side < end) {
        p.x += fz*side*(t < 0 ? -1 : 1); p.z -= fx*side*(t < 0 ? -1 : 1);
      } else {
        p.x += fx*end*(s < 0 ? -1 : 1); p.z += fz*end*(s < 0 ? -1 : 1);
      }
    }
  }

  submit(crowd) {
    if (!this.onFoot) return;
    crowd.add(this.officer, this.range);
    // Fetch and pursuit are mutually exclusive. Borrow the actual tennis ball.
    const ball = this.game.fetch.ball;
    this.officer.handAt(1,ball.position);
    ball.visible = true;
  }

  caught() {
    const g = this.game, dest = closestDogPark(g.position.x,g.position.z);
    const text = dogCitation(this.barked,this.marked);
    g.position.set(dest.x,0,dest.z);
    g.heading = dest.aim;
    g.teleported();
    g.camera.resetForTeleport();
    g.notice(text,10,'animal');
  }

  escape() {
    if (this.service.van) this.game.notice('Animal Control called off', 1.8);
    this.reset();
    this.grace = 21;
  }

  update(dt) {
    const g = this.game, p = g.position, service = this.service;
    this.pull = 0;
    if (g.park || !g.owner.loose) {
      if (this.heat || this.grace || service.van) {
        if (service.van && g.park) g.notice('Back in the dog park',1.45);
        this.reset();
      }
      if (g.park) { service.owner = null; return false; }
    }
    this.hand.x = g.owner.position.x; this.hand.z = g.owner.position.z;
    service.owner = this.hand;
    if (!g.owner.loose || dt <= 0) return false;
    if (this.grace > 0) { this.grace = Math.max(0,this.grace-dt); return false; }
    if (g.swim && !this.paddling) { this.fromBank.copy(p); this.paddling = true; }
    if (this.paddling && !g.swim) {
      this.paddling = false;
      if (p.distanceToSquared(this.fromBank) > 12*12) { this.escape(); return false; }
    }
    if ((this.scan -= dt) <= 0) {
      this.scan = .5;
      this.rate = districtAt(p.x,p.z) === 'downtown' ? .172 : .11;
    }
    this.heat += dt*this.rate;
    if (this.heat < 1) return false;
    if (!service.van) {
      this.wait -= dt;
      if (this.wait <= 0 && !g.swim && !this.dispatch()) this.wait = .72;
      return false;
    }
    this.timer += dt;
    const v = this.van;
    v.beacon.material.color.setScalar(.64+1.66*Math.max(0,Math.sin(this.timer*9.1))**4);
    if (!this.onFoot) {
      this.arrive(dt);
      if (!service.van) return false;
    }
    if (this.onFoot && this.pursue(dt)) { this.caught(); return true; }
    if ((this.wait -= dt) <= 0) {
      this.wait = .31;
      // Once the officer is out, measure the gap to the runner, not the
      // parked van. Only sample line of sight in the intermediate range.
      const q = this.position;
      if (!this.onFoot) q.set(v.x,v._gy,v.z);
      const d2 = (q.x-p.x)**2 + (q.z-p.z)**2;
      const park = inPark(p.x,p.z);
      const lost = d2 > (park ? 60**2 : 85**2) ||
        ((park || d2 > 50**2) && !g.trail.clear(q,p,.085));
      this.hideRate = lost ? (park ? 1 : .75) : 0;
      if (!lost) this.hidden = 0;
    }
    this.hidden += dt*this.hideRate;
    if (this.hidden >= 20) this.escape();
    return false;
  }
}
