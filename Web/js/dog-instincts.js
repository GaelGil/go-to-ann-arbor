// Instinct changes the heading, never the input. A player steering the
// other way always has more authority. Only a deliberate stop at a scent
// starts the short sniff, mark and scratch animation.
const clamp = (v,a,b) => Math.max(a, Math.min(b,v));
const wrap = a => a - 2*Math.PI*Math.round(a/(2*Math.PI));
const ease = n => (n=clamp(n,0,1), n*n*(3-2*n));
const reach = (p, a) => (p.x-a.x)**2 + (p.z-a.z)**2;
const radius = o => Math.max(.18,o.trunk || o.r || 0);
const signal = (t,a,b) => ease((t-a)/.2) * ease((b-t)/.2);

export class DogNose {
  constructor(game) {
    this.game = game;
    // The last few centimetres can touch the bark on a visible climber.
    this.visible = a => game.cm.dogSight(game.position,a) >= (a.mode === 'trunk' ? .97 : 1);
    this.clear();
  }

  clear() {
    this.scent = this.mark = this.last = this.prey = this.friend = null;
    this.t = this.pause = this.cool = this.next = this.social = this.greet = this.focus = 0;
    this.look = this.up = this.tug = this.step = 0;
    this.side = this.yaw = this.orbit = this.breath = 0;
    this.wooded = false;
    this.target = null;
    this.search = this.scanIn = this.watch = 0;
    this.game.rig.play.tilt = 0;
  }

  get canSearch() {
    const g = this.game;
    return this.wooded && g.cm.activeMode === 'dog' && !g.park && !g.airborne && !g.swim &&
      !g.shake && !g.riding && !this.mark && (g.owner.led || g.owner.loose);
  }

  findSquirrel() {
    if (!this.canSearch || this.search) return;
    const g = this.game;
    g.animals.refreshHabitat?.();
    this.search = .001;
    this.target = null;
    this.startYaw = g.camera.orbitYawOffset;
    this.startPitch = g.camera.orbitPitchOffset;
    this.breath = 4;
    this.pause = 0;
  }

  track(dt) {
    const g = this.game, p = g.position, keys = g.cm.keys, cam = g.camera, r = g.rig.play;
    if (!this.canSearch || keys.forward || keys.backward || keys.left || keys.right || keys.up || keys.lookBack ||
        cam.isDragging || Math.abs(cam.orbitYawOffset-this.startYaw) > .01 ||
        Math.abs(cam.orbitPitchOffset-this.startPitch) > .01) {
      this.search = 0;
      return;
    }
    const t = this.search;
    this.search += dt;
    r.interest = 1;
    r.sniff = signal(t,0,.61)*(.85+.12*Math.sin(25*t));
    if (t < .46 && this.search >= .46) {
      this.target = g.animals.nearestSquirrel(p.x,p.z,Math.sin(g.heading),Math.cos(g.heading),32,this.visible);
    }
    const a = this.target;
    if (a?.mode === 'gone') {
      this.search = 0;
      return;
    }
    if (!a) {
      r.tilt = .32*signal(t,.65,1.42);
      r.up = .18*signal(t,.49,1.55);
      if (t > 1.55) this.search = 0;
      return;
    }
    const dx = a.x-p.x, dz = a.z-p.z, turn = wrap(Math.atan2(dx,dz)-g.heading);
    const alert = ease((t-.46)/.36);
    this.tug = clamp(5.5*turn,-3.36,3.36)*alert;
    r.look = clamp(turn,-.74,.74)*alert;
    r.up = clamp(Math.atan2(a.y-p.y-.45,Math.hypot(dx,dz)),-.4,.78)*alert;
    this.watch = ease((t-.53)/.91)*ease((3.7-t)/.61);
    if (t >= 3.7) this.search = 0;
  }

  // Aim partway from the normal sight line toward the live animal.
  // Keep the usual look distance so a distant squirrel can't yank
  // the camera around as the dog turns, or on release.
  watchSquirrel(eye, look, blend = 1) {
    const a = this.target;
    if (!a || !this.watch) return;
    const dx = a.x-eye.x, dy = a.y+.14-eye.y, dz = a.z-eye.z;
    const k = look.distanceTo(eye)/Math.max(.5,Math.hypot(dx,dy,dz));
    const weight = .96*this.watch*blend;
    look.x += (eye.x + k*dx - look.x)*weight;
    look.y += (eye.y + k*dy - look.y)*weight;
    look.z += (eye.z + k*dz - look.z)*weight;
  }

  get cue() {
    if (!this.scent || this.search || this.mark || this.game.airborne || this.game.swim) return '';
    return this.scent.kind === 'hydrant' ? 'Sniff hydrant' : this.scent.kind === 'tree' ? 'Sniff tree' : 'Sniff lamppost';
  }

  sniff() {
    const g = this.game, p = g.position, o = this.scent;
    if (!this.cue || !o || o.down || reach(p,o) > 3.6**2) return;
    this.mark = o;
    this.side = (o.x-p.x)*Math.cos(g.heading) - (o.z-p.z)*Math.sin(g.heading) > 0 ? 1 : -1;
    this.yaw = Math.atan2(o.x-p.x, o.z-p.z);
    this.t = -1.85;
  }

  finish() {
    this.last = this.mark;
    this.mark = this.scent = null;
    this.cool = 25;
    this.breath = 5.5;
    this.pause = 0;
  }

  animate(dt) {
    const g = this.game, o = this.mark, p = g.position, s = g.rig.breed.scale, r = g.rig.play;
    const dx = o.x-p.x, dz = o.z-p.z, dist = Math.hypot(dx,dz);
    if (o.down || g.swim || g.park || dist > 4) { this.finish(); return; }
    if (this.t < 0) {
      // Approach under the normal collision solver, even when pressing
      // F across a fence. Abandon an unreachable spot without warping.
      if (dist > radius(o)+.61*s+.09) {
        this.yaw = Math.atan2(dx,dz);
        const err = wrap(this.yaw-g.heading);
        this.tug = clamp(err*6,-5,5);
        this.step = Math.max(0,Math.cos(err))*Math.min(2.65,(dist-radius(o)-.49*s)*5);
        r.sniff = .31;
        this.t += dt;
        if (this.t >= 0) this.finish();
        return;
      }
      this.yaw = Math.atan2(dx,dz);
      this.t = 0;
    }
    const t = this.t;
    this.t += dt;
    const side = this.side, turn = ease((t-.43)/.65);
    // Rotate the flank to the post, then lift the leg next to it.
    this.tug = clamp(wrap(this.yaw - side*1.571*turn - g.heading)*11, -4.75,4.75);
    const edge = Math.abs(dx*Math.cos(g.heading)-dz*Math.sin(g.heading));
    this.step = t < .7 ? clamp((dist-radius(o)-.38*s)*3.3,-.21,1.1)
      : t < 1.21 ? clamp((dx*Math.sin(g.heading)+dz*Math.cos(g.heading)+.17*s)*4,0,.96)
      : t > 1.99 ? .54 : 0;
    r.interest = 1;
    r.sniff = signal(t,0,.86) * (.91 + .077*Math.sin(t*26));
    r.look = turn*side*.44 * ease((2.05-t)/.4);
    r.raise = side*signal(t,.88,1.91);
    r.kick = Math.sin(Math.PI*clamp((t-1.92)/.27,0,1)) - Math.sin(Math.PI*clamp((t-2.2)/.27,0,1));
    if (t <= 1.21 && this.t > 1.21 && edge < radius(o)+.95) {
      const q = g.stain, k = (radius(o)+.075)/Math.max(.01,dist);
      q.px = o.x - k*dx; q.pz = o.z - k*dz;
      q.py = g.ground(q.px,q.pz); q.yaw = Math.atan2(-dx,-dz);
      q.pending = true;
      g.control.nuisance('mark');
    }
    if (t >= 2.5) this.finish();
  }

  sense() {
    const g = this.game, p = g.position, fx = Math.sin(g.heading), fz = Math.cos(g.heading);
    const wildlife = g.animals;
    const a = wildlife?.nearestSquirrel?.(p.x,p.z,fx,fz);
    const b = wildlife?.riverBirds?.nearestWaterfowl?.(p.x,p.z,fx,fz);
    const prey = !b || (a && reach(p,a) < reach(p,b)) ? a : b;
    if (prey && Math.abs(prey.y-p.y) < 4.5) {
      this.prey = prey;
      this.focus = .75;
    } else if (this.focus <= 0 || this.prey?.mode === 'gone') this.prey = null;

    if (!g.swim) {
      const o = g.findScent?.(g.cm.nearColliders(p.x,p.z,3.6,false),p.x,p.z,this.cool > 0 ? this.last : null);
      if (this.scent !== o) this.pause = 0;
      this.scent = o;
    } else this.scent = null;

    if (this.social > 0) return;
    const crowd = g.traffic.peds;
    for (let i = 0; i < crowd.length; i++) {
      const w = crowd[i], d = w.dog;
      if (!w.placed || !d?.active || reach(p,d) > 4.55**2 || Math.abs(p.y-d.y)>1.2) continue;
      this.friend = d;
      this.social = 9; this.greet = 1.82;
      break;
    }
  }

  update(dt) {
    const g = this.game, p = g.position, r = g.rig.play, keys = g.cm.keys;
    r.raise = r.kick = this.step = this.tug = 0;
    this.cool -= dt; this.social -= dt; this.greet -= dt; this.focus -= dt;
    this.breath -= dt;
    r.tilt = 0;
    if ((this.scanIn -= dt) <= 0) {
      this.scanIn = .36;
      this.wooded = !g.park && !!g.animals?.inWoods?.(p.x,p.z);
    }
    if (this.search) {
      this.track(dt);
      if (this.search) return;
    }
    this.watch *= Math.exp(-dt*10);
    if (this.watch < .001) { this.watch = 0; this.target = null; }
    if (this.mark) {
      this.animate(dt);
      if (this.t > 0) this.orbit = wrap(this.yaw-g.heading);
      return;
    }
    this.orbit *= Math.exp(-dt*(keys.forward || keys.backward || keys.left || keys.right ? 5 : 1.2));
    if (g.park || g.shake || g.owner.state === 'clip' || g.owner.state === 'approach') {
      this.prey = this.scent = this.friend = null;
      this.next = this.pause = this.focus = 0;
      return;
    }
    if ((this.next -= dt) <= 0) {
      this.next = .108;
      this.sense();
    }
    const post = this.scent, prey = this.prey;
    if (post?.down) this.scent = null;
    const greeting = this.greet > 0 && this.friend?.active && reach(p,this.friend) < 5*5;
    const interesting = post && (post.kind === 'hydrant' || reach(p,post)<2.1**2);
    const target = greeting ? this.friend : interesting && (!prey || post.kind === 'hydrant' || !keys.forward) ? post : prey || post;
    if (!target) {
      this.pause = 0;
      this.look *= Math.exp(-dt*8); this.up *= Math.exp(-dt*8);
      r.look = this.look; r.up = this.up;
      return;
    }
    const dx = target.x-p.x, dz = target.z-p.z, dist = Math.hypot(dx,dz);
    const angle = wrap(Math.atan2(dx,dz)-g.heading);
    const steering = Math.abs(keys.left-keys.right);
    const appeal = target === post ? post.kind === 'hydrant' ? 1.26 : .58 : greeting ? 1.08 : 1.54;
    const chase = target === prey, beyond = chase && (target.mode === 'trunk' || target.mode === 'air' || target.mode === 'wire');
    const canPull = Math.abs(angle)<(chase ? 1.41 : 2.1) && !beyond && !keys.backward && !g.airborne;
    // Even the strongest chase leaves room to countersteer at a sprint.
    if (canPull && (keys.forward || (this.breath <= 0 && this.pause > .22 && !chase && !keys.boost && Math.abs(g.speed)<1))) {
      this.tug = clamp(angle*1.8,-1,1)*appeal*(1-.44*steering)*(keys.boost ? .76 : 1);
    }
    const look = clamp(angle,-.85,.85);
    let up = chase ? clamp(Math.atan2(target.y-p.y-.47,dist),-.42,.69) : -.16;
    if (target === post && !g.swim) {
      const idle = this.breath <= 0 && !keys.forward && !keys.backward && !steering && !keys.boost && !keys.up && !g.airborne;
      const close = dist <= radius(post)+.88;
      const aim = Math.abs(angle)<1.86;
      if (idle && aim && dist < (post.kind === 'hydrant' ? 3.33 : 1.47)) {
        this.pause += dt;
        if (this.pause > .29 && canPull && !close) this.step = .96*Math.max(0,Math.cos(angle));
      } else this.pause = 0;
      if (close && this.breath <= 0 && (this.pause > .3 || (keys.forward && !keys.boost && !steering && Math.abs(angle)<.72 && !keys.up))) this.sniff();
      if (dist < 2) r.sniff = .24;
    } else this.pause = 0;
    if (greeting && dist < 1.62) {
      r.sniff = .34;
      up = -.25;
      target.visitor = g; target.hello = .8;
    }
    this.look += (look-this.look)*(1-Math.exp(-dt*12));
    this.up += (up-this.up)*(1-Math.exp(-dt*11));
    r.interest = .98; r.look = this.look; r.up = this.up;
  }
}
