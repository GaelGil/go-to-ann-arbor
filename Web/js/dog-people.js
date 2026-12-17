// Foot-level contacts and a short greeting use the same nearby walkers.
// No new scene objects. The walker keeps their own route and skeleton.
import { Vector3 } from 'three/webgpu';

const ease = t => t <= 0 ? 0 : t >= 1 ? 1 : t*t*(3-2*t);
const feet = p => (p.rig.feet[0].py+p.rig.feet[1].py)*.5;

export class DogPeople {
  constructor(game) {
    this.game = game;
    this.near = new Array(game.traffic.peds.length);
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

  collect() {
    const g = this.game, p = g.position, all = g.traffic.peds;
    this.blocked = false;
    let n = 0;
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
      } else if (!q.seat && !q.node && q !== this.walker) {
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
