// One human throughout the walk, the chase and the drive. Use the existing
// player skeleton, including its planted feet and actual right-hand grip.
import { Vector3 } from 'three/webgpu';
import { waterLevel, riverDepth } from './terrain.js';

const LINE = 2.8;
const SAMPLES = 1024;
const wrap = a => a - 2*Math.PI*Math.round(a/(2*Math.PI));
const clamp = (x, lo, hi) => Math.max(lo, Math.min(x, hi));

function humanPose() {
  return { brace: 0, wave: 0, kneel: 0, toss: 0, hold: 0, pat: 0 };
}

// A circular trail of safe positions for the two runners. When you round
// a corner, they follow the path around the obstruction, not through it.
export class ScentTrail {
  constructor(cm) {
    this.cm = cm;
    this.x = new Float32Array(SAMPLES);
    this.y = new Float32Array(SAMPLES);
    this.z = new Float32Array(SAMPLES);
    this.end = 0;
    this.at = new Vector3();
    this.sample = new Vector3();
  }

  record(p) {
    const i = (this.end-1) & (SAMPLES-1);
    if (this.end && (p.x-this.x[i])**2+(p.z-this.z[i])**2 < .35**2) return;
    const j = this.end++ & (SAMPLES-1);
    this.x[j] = p.x; this.y[j] = p.y; this.z[j] = p.z;
  }

  read(index) {
    const j = index & (SAMPLES-1);
    return this.at.set(this.x[j], this.y[j], this.z[j]);
  }

  clear(pos, to, radius, ignore = null) {
    const len = Math.hypot(to.x-pos.x, to.z-pos.z);
    for (let d = .3; d < len; d += .46) {
      this.sample.lerpVectors(pos, to, d/len);
      if (this.cm.dogContact(this.sample, radius, 1.5, true, ignore)) return false;
    }
    return true;
  }

  follow(runner, target, dt) {
    const pos = runner.position;
    runner.sampleIn -= dt;
    if (runner.sampleIn <= 0) {
      runner.sampleIn = .17;
      let n = Math.max(0, this.end-SAMPLES, runner.from);
      if (pos.distanceToSquared(target) < 11*11 && this.clear(pos, target, .19)) {
        runner.direct = true;
        runner.from = this.end-1;
        return target;
      }
      runner.direct = false;
      // Find the closest part of the trail ahead; a little lookahead
      // lets a runner cut across an opening and clear the corner cleanly.
      let best = Infinity, first = n;
      for (let i = n; i < this.end; i++) {
        const d = pos.distanceToSquared(this.read(i));
        if (d < best) { best = d; first = i; }
      }
      for (let j = Math.min(this.end-1, first+7); j > first; j--) {
        if (this.clear(pos, this.read(j), .22)) { first = j; break; }
      }
      runner.from = first;
    }
    if (runner.direct || !this.end) return target;
    while (runner.from < this.end-1 && pos.distanceToSquared(this.read(runner.from)) < .54) runner.from++;
    return this.read(runner.from);
  }
}

export class DogOwner {
  constructor(game) {
    this.game = game;
    this.cm = game.cm;
    this.human = game.cm.entities.person;
    this.position = this.human.position;
    this.pose = humanPose();
    this.hand = new Vector3();
    this.end = new Vector3();
    this.goal = new Vector3();
    this.state = 'park';
    this.t = this.age = this.speed = this.effort = this.clip = 0;
  }

  start() {
    const p = this.human;
    p.speed = p.verticalVel = p.jumpPrep = 0;
    p.rig.placed = p.jumping = p.swimming = false;
    p.rig.pet = this.pose;
    this.pose.brace = this.pose.wave = this.pose.pat = this.pose.hold = this.pose.toss = this.pose.kneel = 0;
    this.age = this.effort = this.speed = this.clip = 0;
    this.state = 'park';
    this.change('park');
  }

  stop() {
    this.human.rig.pet = null;
    this.human.rig.leash = 0;
    this.human.rig.placed = false;
    this.human.speed = 0;
    this.human.swimming = false;
    this.game.rig.play.end = null;
    this.clip = 0;
  }

  get loose() { return this.state === 'loose' || this.state === 'slip'; }
  get led() { return this.state === 'led'; }
  get distance() {
    const a = this.position, b = this.game.position;
    return Math.hypot(a.x-b.x, a.z-b.z);
  }

  change(state) {
    this.t = 0;
    this.state = state;
    this.from = Math.max(0, this.game.trail.end-14);
    this.direct = true;
    this.sampleIn = 0;
    if (state === 'park') {
      this.clip = 0;
      this.game.rig.play.slip = this.game.rig.play.tension = this.effort = 0;
    }
    if (state === 'led') this.clip = 1;
    if (state === 'loose') {
      this.game.sound('whistle', this.position, 1);
      this.game.notice('Your human is calling!', 1.45);
    }
  }

  slip() {
    if (this.led) {
      this.change('slip');
      this.end.copy(this.game.rig.snap);
    } else if (this.loose && this.distance < 2.35) this.change('approach');
  }

  get action() {
    if (this.led) return 'Slip leash';
    if (this.loose && this.distance < 2.35) return 'Clip leash';
    return '';
  }

  update(dt) {
    const game = this.game, d = game.rig, pet = game.position, p = this.human, pos = p.position;
    const r = d.play, pose = this.pose;
    this.age += dt;
    this.t += dt;
    const distance = this.distance;
    if (game.park && this.state !== 'park') this.change('park');
    if (!game.park && this.state === 'park') this.change('approach');
    if (this.state === 'slip') {
      r.slip = Math.sin(Math.PI*Math.min(1, this.t/.4));
      this.clip = Math.max(0, 1-this.t/.45);
      this.end.y = Math.max(game.ground(this.end.x,this.end.z)+.02, this.end.y - 9.81*this.t*dt);
      if (this.t >= .45) {
        r.slip = 0;
        this.change('loose');
      }
    }
    const close = distance < 1.29 && Math.abs(pos.y-pet.y) < 1.15;
    if (close && (this.state === 'approach' || (this.state === 'loose' && this.t > 1.05 && Math.abs(game.speed) < 5.2
        && game.control.range > 2.3))) {
      this.change('clip');
    }
    if (this.state === 'clip') {
      this.clip = clamp((this.t-.27)/.31, 0, 1);
      if (this.t > .96) this.change('led');
    }

    const sin = Math.sin(game.heading), cos = Math.cos(game.heading);
    let to = this.goal.copy(pet), pace, turnToDog = false;
    const fetching = game.fetch.busy;
    if (this.state === 'park') {
      // Stroll near the dog; hold the throwing spot until a retrieve.
      const a = this.age*.39;
      to.x += 2.3*Math.cos(a); to.z += 2.3*Math.sin(a);
      pace = fetching ? 0 : clamp((distance-3.1)*.66, 0, 1.48);
      if (fetching || pace < .35) turnToDog = true;
      if (game.fetch.carrying && distance < 3.25 && Math.abs(game.speed) < 3.9 && !game.airborne) {
        to.copy(pet);
        pace = Math.min(1.35, Math.max(0,distance-1.24)*2.6);
      }
      if (game.fetch.throwing) {
        to.copy(game.fetch.aim); pace = 0; turnToDog = false;
      }
      if (distance > 8 && !fetching) to = game.trail.follow(this, pet, dt);
    } else if (this.led) {
      // Walk a little to the left of the line. At its limit the pulling
      // component depends steeply on breed size, with a skidding brace.
      const drag = d.breed.scale >= .85;
      const pull = clamp((distance-2.24)/.59, 0, 1);
      const effort = pull * Math.min(1, Math.abs(game.desired)/6.4);
      this.effort += (effort - this.effort) * (1-Math.exp(-dt*12));
      const gap = 1.56 + .45*pull;
      to.x -= .87*game.shoulder*cos + gap*sin; to.z += .87*game.shoulder*sin - gap*cos;
      pace = Math.min(Math.max(0, (distance - 1.42)*3.64), 3.45)
        + effort * (drag ? 2.75 + 4*(d.breed.scale-.85) : .24);
      if (distance < 1.47) turnToDog = true;
      if (distance > 2.12 && !game.trail.clear(pos, to, .2)) to = game.trail.follow(this, pet, dt);
    } else {
      pace = this.state === 'clip' ? 0 : clamp((distance-.71)*3.5, 0, this.loose ? 5.03 : 6.18);
      if (distance < 2) turnToDog = true;
      else to = game.trail.follow(this, pet, dt);
    }
    if (!this.led) this.effort *= Math.exp(-dt*9);
    const tx = to.x-pos.x, tz = to.z-pos.z, dist = Math.max(.001, Math.hypot(tx,tz));
    this.speed += (pace-this.speed) * (1-Math.exp(-dt*9));
    const step = Math.min(dist, dt*this.speed);
    const want = turnToDog ? Math.atan2(pet.x-pos.x, pet.z-pos.z) : Math.atan2(tx,tz);
    p.heading += wrap(want-p.heading)*(1-Math.exp(-dt*10));
    const ox = pos.x, oz = pos.z;
    pos.x += step * tx/dist; pos.z += step * tz/dist;
    if (!game.park) game.control.clearTraffic(pos,.245);
    this.cm.dogContact(pos, .245, 1.68);
    const h = game.ground(pos.x,pos.z);
    const level = waterLevel(pos.x,pos.z);
    // riverDepth is a shore mask. Use metres below the surface to decide
    // when to swim, including a little hysteresis on the way back out.
    p.swimming = level != null && h < level-(p.swimming ? 1.03 : 1.19) && riverDepth(pos.x,pos.z) > .02;
    pos.y = p.swimming ? level-1 : h;
    p.speed = Math.hypot(pos.x-ox,pos.z-oz) / Math.max(.001,dt);
    p.prevX = ox; p.prevZ = oz;
    const k = 1 - Math.exp(-dt*9);
    pose.brace += ((d.breed.scale >= .85 ? this.effort : this.effort*.25)-pose.brace)*k;
    pose.wave += ((this.loose && this.t < 1.75 ? 1 : 0)-pose.wave)*k;
    pose.kneel = this.state === 'clip' ? Math.sin(Math.PI * this.t/.96) : 0;
    pose.pat = pose.kneel;
    p.rig.leash = this.clip > 0 ? -1 : 0;
    this.cm.groundShadow(p, h);
    if (p.swimming) p.shadow.visible = false;

    if (this.led) this.constrain(sin,cos,dt);
    else r.tension *= 1-k;
    r.scramble = d.breed.scale < .85 ? this.effort : 0;
  }

  constrain(sin, cos, dt) {
    const game = this.game, p = game.position, d = game.rig, scale = d.breed.scale;
    const a = this.position, yaw = this.human.heading;
    // Right hand extends past the hip. Include the vertical separation
    // at the collar so a jump takes up slack too.
    const dx = p.x + .18*sin*scale - (a.x + .38*Math.sin(yaw) - .3*Math.cos(yaw));
    const dz = p.z + .18*cos*scale - (a.z + .38*Math.cos(yaw) + .3*Math.sin(yaw));
    const collar = game.swim ? .17 : .694+.389*(d.breed.leg-1);
    const dy = p.y + collar*scale - a.y - (this.human.swimming ? .87 : 1.02);
    const dist = Math.hypot(dx,dz), max = Math.sqrt(Math.max(1, LINE*LINE - dy*dy));
    if (dist > max) {
      const stretch = (dist - max) / dist;
      p.x -= dx*stretch; p.z -= dz*stretch;
      this.cm.dogContact(p, game.radius, .71*scale);
    }
    d.play.tension += (clamp((dist-max+.39)/.4,0,1) - d.play.tension)*(1-Math.exp(-dt*23));
  }

  grip() {
    if (this.clip <= 0) return null;
    const game = this.game, d = game.rig;
    this.human.rig.handAt(1,this.hand);
    if (this.state === 'slip') {
      const y = game.ground(this.end.x,this.end.z) + .02;
      this.hand.y += (y-this.hand.y)*(1-this.clip)**2;
      d.play.end = this.end;
    } else if (this.clip < 1) {
      d.play.end = this.end.lerpVectors(this.hand, d.snap, this.clip);
    } else d.play.end = null;
    return this.hand;
  }
}

export { humanPose };
