// Foot-level contacts and a short greeting use the same nearby walkers.
// No new scene objects. The walker keeps their own route and skeleton.
import { Vector3 } from 'three/webgpu';

const ease = t => t <= 0 ? 0 : t >= 1 ? 1 : t*t*(3-2*t);
const feet = p => (p.rig.feet[0].py+p.rig.feet[1].py)*.5;

export class DogPeople {
  constructor(game) {
    this.game = game;
    this.near = new Array(game.traffic.peds.length + 1);
    this.spot = new Vector3();
    this.pose = { brace:0, wave:0, kneel:0, hold:0, toss:0, pat:0, target:new Vector3(), yaw:0 };
    this.reset();
  }

  reset() {
    if (this.walker) this.walker.rig.pet = null;
    this.walker = this.previous = null;
    this.elapsed = this.cool = this.blend = 0;
    this.count = 0;
  }

  // Either end of a short lead is within reach when walking up to
  // the pair. A fence or a different deck still separates you.
  nearbyWalker() {
    const g = this.game, person = g.cm.entities.person, p = person.position;
    if (g.active || g.cm.activeMode !== 'person' || person.fallen || person.jumping || person.swimming ||
        person.onBus || person.chute || person.sitting || person.swing || g.cm.doorMove) return null;
    const crowd = g.traffic.peds;
    let best = null, reach = 2.36**2;
    for (let i = 0; i < crowd.length; i++) {
      const q = crowd[i], d = q.dog;
      if (!d || !q.placed || !d.placed || !q.rig.placed || !q.rig.leash || q.ragdoll ||
          q.rig.diving || q.seat || Math.abs(d.y-p.y)>1.3) continue;
      const dist = Math.min((q.x-p.x)**2+(q.z-p.z)**2,(d.x-p.x)**2+(d.z-p.z)**2);
      if (dist >= reach || Math.abs(feet(q)-p.y)>1.3 || !g.trail.clear(p,d,.18)) continue;
      this.spot.set(q.x,feet(q),q.z);
      if (!g.trail.clear(this.spot,d,.16)) continue;
      best = q;
      reach = dist;
    }
    return best;
  }

  collect() {
    const g = this.game, p = g.position, all = g.traffic.peds;
    this.blocked = false;
    let n = 0;
    const me = g.walk;
    if (me && Math.abs(me.x-p.x)<2.6 && Math.abs(me.z-p.z)<2.6) this.near[n++] = me;
    for (let i = 0; i < all.length; i++) {
      const q = all[i];
      if (!q.placed || q.ragdoll || Math.abs(q.x-p.x)>2.6 || Math.abs(q.z-p.z)>2.6 ||
          !q.rig.placed || q.rig.diving) continue;
      const dy = p.y-feet(q);
      if (dy > 1.85*q.rig.s || dy < -1.15) continue;
      this.near[n++] = q;
    }
    this.count = n;
  }

  // Sweep a capsule from the hips to the nose in each short movement
  // step. Let a walker yield a little, using the crowd's normal offset
  // from the walking line. Never force a seated person out of a seat.
  contact(fx,fz) {
    const g = this.game, p = g.position, b = g.rig.breed;
    const back = -.25*b.scale*b.long, front = .34*b.scale;
    for (let i = -1; i < this.count; i++) {
      const handler = i < 0;
      const q = handler ? g.owner.human : this.near[i];
      const at = handler ? q.position : q;
      const dx = at.x-p.x, dz = at.z-p.z;
      if (dx*dx+dz*dz > 1.21) continue;
      const y = handler ? at.y : feet(q);
      if (p.y-y > 1.7*q.rig.s || y-p.y > .8*b.scale) continue;
      const reach = .245*q.rig.s + .183*b.scale;
      const along = Math.min(front,Math.max(back,dx*fx+dz*fz));
      const x = dx-fx*along, z = dz-fz*along;
      if (x*x+z*z >= reach*reach) continue;
      const d = Math.hypot(x,z);
      const nx = d > 1e-5 ? x/d : fz, nz = d > 1e-5 ? z/d : -fx;
      let push = reach-d;
      if (handler) {
        // The handler steps to the side on a head-on approach. In a
        // narrow passage, slide the dog instead of shoving them through.
        const lateral = dx*fz-dz*fx;
        const slip = (lateral < 0 ? -1 : 1)*Math.min(.18,Math.max(0,reach-Math.abs(lateral)));
        this.spot.set(at.x+fz*slip,y,at.z-fx*slip);
        if (!g.cm.dogContact(this.spot,.245,1.68,true)) {
          at.copy(this.spot);
          continue;
        }
      } else if (q !== g.walk && !q.seat && !q.node && q !== this.walker) {
        const share = push*.32, ax = nx*share, az = nz*share;
        const bx = (q.bx || 0)+ax, bz = (q.bz || 0)+az;
        this.spot.set(q.x+ax,y,q.z+az);
        if (bx*bx+bz*bz < .29**2 && !g.cm.dogContact(this.spot,.23,1.7,true)) {
          q.bx = bx; q.bz = bz;
          q.x += ax; q.z += az;
          push -= share;
        }
      }
      this.blocked = true;
      p.x -= nx*push;
      p.z -= nz*push;
    }
  }

  // Pick a point from the crown toward the shoulders. Approach from the
  // front or side, never reach through the dog or through a barrier.
  canPet(q) {
    if (!q.placed || !q.rig.placed || q.ragdoll || q.rig.diving || q.seat || q.node || q.dog ||
        q.conversation || q.hold || q.returning || q.dodge || q.dodgeTarget || q.speed > 2.3) return false;
    const g = this.game, p = g.position, y = feet(q);
    if (Math.abs(p.y-y) > .32) return false;
    const a = this.pose.target, dx = a.x-q.x, dz = a.z-q.z;
    const reach = .55*q.rig.s + .19*(a.y-y) + (this.walker ? .09 : 0);
    if (dx*dx+dz*dz > reach*reach || dx*dx+dz*dz < .21**2) return false;
    if (!this.walker && dx*Math.sin(q.rig.yaw)+dz*Math.cos(q.rig.yaw) < -.18) return false;
    this.spot.set(q.x,y,q.z);
    return g.trail.clear(p,this.spot,.14);
  }

  lookUp() {
    const g = this.game, r = g.rig.play, q = this.walker;
    if (!q || g.nose.mark || g.fetch.busy || g.swim) return;
    const dx = q.x-g.position.x, dz = q.z-g.position.z, s = Math.sin(g.heading), c = Math.cos(g.heading);
    r.interest = this.blend;
    r.look = Math.max(-.72,Math.min(.72,Math.atan2(dx*c-dz*s,dx*s+dz*c)))*this.blend;
    r.up = this.blend * (.22+.035*Math.sin(this.elapsed*8.8));
  }

  update(dt) {
    const g = this.game, pose = this.pose, d = g.rig;
    this.cool = Math.max(0,this.cool-dt);
    if (this.previous && (this.previous.x-g.position.x)**2+(this.previous.z-g.position.z)**2 > 9) this.previous = null;
    const calm = !g.airborne && !g.swim && !g.shake && !g.nose.mark && !g.fetch.busy &&
      !g.control.onFoot && g.owner.state !== 'clip' && Math.abs(g.speed) < (this.walker ? 1.8 : 1);
    if (!this.walker && (!calm || this.cool || !this.count)) return;
    const a = pose.target;
    a.set(0,.837,.355).applyMatrix4(d.head);
    if (!this.walker) {
      for (let i = 0; i < this.count; i++) {
        const q = this.near[i];
        // A stable disposition per pedestrian, not a new roll every frame.
        if (q === this.previous || q.rig.seed%1 > .45 || !this.canPet(q)) continue;
        this.walker = q;
        q.rig.pet = pose;
        this.blend = this.elapsed = 0;
        break;
      }
      if (!this.walker) return;
    }
    const q = this.walker;
    this.elapsed += dt;
    const staying = calm && this.elapsed < 2.25 && this.canPet(q);
    if (!staying) this.elapsed = Math.max(this.elapsed,2.25);
    this.blend = Math.max(0,Math.min(1,this.blend + dt*(staying ? 1.85 : -2.8)));
    if (!this.blend || !q.placed || q.seat || q.ragdoll || q.hold || q.rig.diving) {
      q.rig.pet = null;
      this.previous = q;
      this.walker = null;
      this.cool = 2.8;
      return;
    }
    const stroke = Math.sin(this.elapsed*8.8);
    pose.yaw = Math.atan2(a.x-q.x,a.z-q.z) + .32;
    pose.kneel = ease(this.blend) * Math.max(.38,Math.min(1.05,1.55-(a.y-feet(q))/q.rig.s));
    pose.pat = ease((this.blend-.18)/.82);
    a.x += Math.sin(g.heading)*stroke*.055;
    a.y += .009 + .016*(1-Math.cos(this.elapsed*8.8));
    a.z += Math.cos(g.heading)*stroke*.055;
    if (this.elapsed > .38 && this.elapsed < .38+dt) q.rig.lookAtDog(a.x,a.z);
  }
}

const waitingFloor = person => person.y;

// The two rigs already dressed by the crowd keep their identity. While
// they are player-controlled, use their crowd slot for the human who
// stayed behind. Only the meeting point belongs in a saved game.
export class DogWalk {
  constructor(g, handler) {
    const p = g.owner.human;
    this.handler = handler;
    this.side = handler.rig.leash;
    this.soleFloor = handler.rig.soleFloor;
    this.x = p.position.x; this.y = p.position.y; this.z = p.position.z;
    this.heading = p.heading;
    this.rig = p.rig;
    this.parkDog = g.rig;

    handler.placed = false;
    p.rig = handler.rig;
    p.rig.soleFloor = this.rig.soleFloor;
    p.rig.hold = 0;
    p.heading = p.rig.yaw;
    p.position.set(handler.x, feet(handler), handler.z);
    p.prevX = handler.x; p.prevZ = handler.z;
    g.rig = handler.dog;
    g.rig.play = this.parkDog.play;
    g.rig.answerIn = g.rig.reply = g.rig.hello = 0;
  }

  wait(dt, crowd, x, z) {
    const d = (this.x-x)**2 + (this.z-z)**2;
    if (d > 90*90) return;
    this.rig.update(dt,this.x,this.z,this.heading,waitingFloor,this);
    crowd.add(this.rig,Math.sqrt(d));
  }

  // The handler can pass beside the player just like other walkers.
  passBy(pos) {
    const x = pos.x-this.x, z = pos.z-this.z, d2 = x*x+z*z;
    if (d2 >= .61*.61 || Math.abs(pos.y-this.y)>1.4) return;
    const d = Math.sqrt(d2);
    pos.x = this.x + .61*(d ? x/d : Math.cos(this.heading));
    pos.z = this.z + .61*(d ? z/d : -Math.sin(this.heading));
  }

  finish(g, swimming) {
    const p = g.owner.human, q = this.handler;
    q.rig.soleFloor = this.soleFloor;
    q.rig.ragdolling = false;
    q.rig.hold = q.hold || 0;
    q.rig.leash = this.side;
    const d = q.dog;
    d.play = null;
    d.speed = d.vx = d.vz = d.turn = 0;
    d.active = false;
    d.placed = !g.riding && !swimming && !g.swim && g.owner.distance < 2.4;
    // If still on foot the pair can walk on from here. A ride or swim
    // has no sidewalk position, so resume their original route together.
    g.traffic.dogs.resumeWalk?.(q, g.riding || swimming ? null : p);
    q.placed = true;
    g.rig = this.parkDog;
    if (p.riding) g.cm.entities[p.riding].leftEmpty = true;
    p.riding = p.fallen = null;
    p.rig = this.rig;
    p.position.set(this.x,this.y,this.z);
    p.prevX = this.x; p.prevZ = this.z;
    p.heading = this.heading;
    p.verticalVel = p.jumpPrep = p.speed = 0;
    p.jumping = p.swimming = false;
    p.grounded = true;
    if (p.shadow) p.shadow.visible = true;
    g.cm.finishDoor();
    g.traffic.onPlayerTeleport?.();
    g.camera.resetForTeleport();
  }
}
