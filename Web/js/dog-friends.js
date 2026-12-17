// All 17 breeds use the existing dog batches. Only the six (or five)
// in the nearest run are stepped. The selected dog leaves a hole in the pack.
import { DOG_PARKS, dogParkAt, nearDogPark } from './dog-park-sites.js';
import { dogRig, freeStride, stepDog } from './dog-stride.js';
import { breeds, dressAs } from './dog-walking.js';

const playLabels = breeds.map(b => 'Play as ' + b.name);
const angle = a => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));

export class ParkDogs {
  constructor(cm) {
    this.cm = cm;
    this.ground = (x, z) => cm.getGroundHeight(x, z, 'person', Infinity, true);
    this.runs = DOG_PARKS.map(p => p.breeds.map((breed, index) => {
      const d = freeStride(dressAs(dogRig(26 + breed), breed));
      d.slot = index;
      d.homeBreed = breed;
      d.site = p;
      d.rest = d.next = d.run = d.delay = 0;
      d.toX = d.toZ = 0;
      d.called = false;
      d.range = Infinity;
      d.show = false;
      return d;
    }));
    this.area = this.near = this.away = null;
    this.visit = 0;
    this.cue = '';
  }

  // A repeatable scatter, with a greeter just inside the inner gate.
  reset(d, site) {
    const i = d.slot;
    const fx = Math.sin(site.aim), fz = Math.cos(site.aim);
    let side = !i ? -.99 : (i & 1 ? 1 : -1) * (i < 3 ? 2 : 3.6);
    let out = !i ? 1.62 : i === 1 ? 3.1 : 3.63 + (i-2)*2.52;
    for (let k = 0; k < 8; k++) {
      d.x = site.x + fx*out + fz*side;
      d.z = site.z + fz*out - fx*side;
      d.y = this.ground(d.x, d.z);
      if (dogParkAt(d.x, d.z) === site && !this.cm.dogContact(d, .48, .85, true)) break;
      side *= -.8; out += .85;
    }
    d.toX = d.x; d.toZ = d.z;
    d.speed = d.vx = d.vz = d.turn = d.next = d.delay = d.play.bark = 0;
    d.yaw = Math.atan2(site.x - d.x, site.z - d.z);
    d.active = d.called = false;
    d.rest = i < 2 ? 2.3 : 0;
  }

  leave() {
    // Restore swaps before changing parks, including visits with a breed
    // that isn't in the local pack and therefore has no reserved slot.
    if (this.pack) for (let i = 0; i < this.pack.length; i++) {
      const d = this.pack[i];
      if (d.breed.index !== d.homeBreed) dressAs(d, d.homeBreed);
      if (d === this.away) this.reset(d, d.site);
    }
    this.away = this.near = null;
  }

  choose(d, pet) {
    if (!pet) {
      this.away = d;
      d.show = false;
    } else {
      const old = pet.breed.index;
      dressAs(pet, d.breed.index);
      dressAs(d, old);
      d.rest = .57;
    }
    this.near = null;
    this.cue = '';
  }

  reply(x, z) {
    const pack = this.pack;
    if (!pack) return;
    let n = 0;
    for (let i = 0; i < pack.length; i++) {
      const d = pack[i];
      if (d === this.away || (d.x-x)**2+(d.z-z)**2 > 18*18) continue;
      d.called = true;
      d.next = .96 + .04*i;
      d.rest = 0;
      if (n++ < 2 && !d.delay) d.delay = .18 + n*.227 + .09*Math.sin(d.age+i);
    }
  }

  romp(d, dt, eye, pet, sound) {
    const p = d.site, r = d.play;
    const dx = eye.x-d.x, dz = eye.z-d.z, dist = Math.hypot(dx,dz);
    d.range = dist;
    d.show = dist < 92;
    if (!d.show) { d.active = false; return; }
    let interested = false;
    d.rest -= dt; d.next -= dt;
    if (d.delay > 0 && (d.delay -= dt) <= 0) {
      d.delay = 0; r.bark = 1;
      sound?.('bark', d, d.breed.scale);
    } else r.bark = Math.max(0, r.bark - dt*4);
    if (d.next <= 0) d.called = false;
    if (dist < 2.5 || d.called || (!pet && d.slot === 0 && dist < 6)) {
      interested = true;
      d.toX = eye.x; d.toZ = eye.z;
      d.rest = .47;
    } else if (d.rest <= 0 && (d.next <= 0 || (d.x-d.toX)**2+(d.z-d.toZ)**2 < .8)) {
      const a = d.age*2.37 + d.id*1.7;
      const rad = 3 + 2*Math.sin(a*3);
      // Romp in loose pairs, keeping a couple of dogs within greeting distance.
      const anchor = d.slot < 2 ? 5 : 8 + d.slot * 1.7;
      const gx = p.x + Math.sin(p.aim)*anchor, gz = p.z + Math.cos(p.aim)*anchor;
      d.toX = gx + Math.sin(a)*rad; d.toZ = gz + Math.cos(a)*rad;
      if (dogParkAt(d.toX,d.toZ) !== p) { d.toX = gx; d.toZ = gz; }
      d.next = 2.6 + .71*Math.cos(a);
      d.rest = (1 + Math.sin(5*a)) * .38;
      d.run = 3.15 + 1.74*Math.cos(a*2.41);
    }
    let tx = d.toX - d.x, tz = d.toZ - d.z;
    // A greeter faces the player. If the player keeps coming, peel off
    // to the nearer side before the two muzzles cross. Never displace
    // the player or block their path to a gate.
    const close = pet && dist < 3.25 && Math.abs(eye.y-d.y) < .78;
    const room = close ? .59*d.breed.scale*d.breed.long + .57*pet.breed.scale*pet.breed.long : 0;
    let pause = interested ? dist < 1.58 : d.rest > 0;
    if (close && pet.speed > .42) {
      const sx = Math.sin(pet.yaw), sz = Math.cos(pet.yaw);
      const ahead = -dx*sx - dz*sz, across = dz*sx - dx*sz;
      if (ahead > 0 && ahead < room+Math.min(2,pet.speed*.33) && Math.abs(across) < room) {
        const side = (across < 0 ? -1 : 1) * (room+.12) - across;
        tx = sz*side + .35*sx;
        tz = -sx*side + .35*sz;
        pause = false;
      }
    }
    const pack = this.pack;
    if (!pause) {
      for (let j = 0; j < pack.length; j++) {
        const b = pack[j];
        if (d === b || b === this.away) continue;
        const x = d.x-b.x, z = d.z-b.z, rr = x*x + z*z;
        if (rr < 1) { tx += x*(1-rr)*12; tz += z*(1-rr)*12; }
      }
    }
    const turn = angle(Math.atan2(tx,tz)-d.yaw);
    d.turn = Math.max(-1, Math.min(1,turn));
    d.yaw += turn * (1-Math.exp(-dt * (pause ? 7 : 9)));
    const speed = pause ? 0 : Math.min(2*Math.hypot(tx,tz), interested ? 2.4 : d.run) * Math.max(0, Math.cos(turn));
    d.speed += (speed - d.speed) * (1-Math.exp(-dt*10));
    if (d.speed < .03) d.speed = 0;
    d.vx = Math.sin(d.yaw)*d.speed; d.vz = Math.cos(d.yaw)*d.speed;
    const x = d.x, z = d.z;
    if (d.speed > 0 || (close && dist < room)) {
      d.x += d.vx * dt; d.z += d.vz * dt;
      if (close) {
        // Resolve the remaining overlap, including a swap to a larger
        // breed. Less room is needed for a shoulder-to-shoulder pass.
        const rx = d.x-eye.x, rz = d.z-eye.z, gap = Math.hypot(rx,rz);
        const nose = Math.abs(rx*Math.sin(pet.yaw) + rz*Math.cos(pet.yaw));
        const keep = room * (.65 + .35*nose/Math.max(.001,gap));
        if (gap < keep) {
          d.x = eye.x + keep * (gap > .001 ? rx/gap : Math.cos(pet.yaw));
          d.z = eye.z + keep * (gap > .001 ? rz/gap : -Math.sin(pet.yaw));
        }
      }
      if (this.cm.dogContact(d, .28, .69)) d.next = 0;
      const across = (d.x-p.gateX)*p.fz - (d.z-p.gateZ)*p.fx;
      const inward = (d.x-p.gateX)*p.fx + (d.z-p.gateZ)*p.fz;
      if (dogParkAt(d.x,d.z) !== p || (Math.abs(across)<1.41 && inward<3.68)) {
        d.x = x; d.z = z; d.next = d.speed = 0;
      }
    }
    if (close) d.range = Math.hypot(eye.x-d.x, eye.z-d.z);
    r.base = this.ground(d.x, d.z);
    r.interest = interested ? 1 : 0;
    r.up = interested && !pet ? .32 : .03;
    r.wag = interested ? 1 : .39;
    r.sniff += ((d.rest > .1 && !interested ? .87 : 0)-r.sniff) * (1-Math.exp(-dt*5));
    stepDog(d, dt, 0,0,0,1, this.ground, true, 1, dist < 15);
  }

  update(dt, eye, pet, sound) {
    const site = nearDogPark(eye.x, eye.z, 92);
    const inside = site && dogParkAt(eye.x, eye.z);
    this.cue = '';
    this.near = null;
    if (site !== this.area) {
      this.leave();
      this.area = site;
      this.pack = site ? this.runs[DOG_PARKS.indexOf(site)] : null;
      // Keep six places per run and the Lab at every gate. Two regulars
      // alternate on visits to Broadway, so all 17 breeds get a turn.
      if (site?.visiting != null) {
        const guest = this.pack[this.pack.length-1];
        guest.homeBreed = this.visit++ % 2 ? site.visiting : site.breeds[guest.slot];
        dressAs(guest, guest.homeBreed);
      }
      if (site) for (let i = 0; i < this.pack.length; i++) {
        const d = this.pack[i];
        this.reset(d,site);
        if (d.breed === pet?.breed) this.away = d;
      }
    }
    if (!site) return;
    let nearest = 2.36;
    for (let i = 0; i < this.pack.length; i++) {
      const d = this.pack[i];
      if (d === this.away) continue;
      this.romp(d, Math.min(dt,.08), eye, pet, sound);
      if (!inside || d.breed === pet?.breed || d.range >= nearest || Math.abs(eye.y-d.y)>1.7) continue;
      this.near = d;
      this.cue = playLabels[d.breed.index];
      nearest = d.range;
    }
  }

  drawDogs(batch) {
    if (!this.pack) return;
    for (let i = 0; i < this.pack.length; i++) {
      const d = this.pack[i];
      if (d !== this.away && d.show) batch.submit(d, null, d.range);
    }
  }
}
