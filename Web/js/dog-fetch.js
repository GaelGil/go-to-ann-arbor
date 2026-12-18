// One ball, from the thrower's palm to a bouncing arc to the jaw and back.
// Keep the seam physical and the shadow local. No label floating above it.
import * as THREE from 'three/webgpu';
import { dogParkAt } from './dog-park-sites.js';
import { createContactShadowMaterial } from './tsl-materials.js';

const GRAVITY = 9.81, RADIUS = .068;
const REST = 0, WINDUP = 1, FLYING = 2, LOOSE = 3, TAKE = 4, CARRY = 5, GIVE = 6;
const clamp = v => Math.max(0, Math.min(1, v));
const TAU = Math.PI*2;

export function tennisBall() {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(RADIUS, 22, 14),
    new THREE.MeshStandardNodeMaterial({ color: 0xff4307, roughness: .96, emissive: 0x971700 }));
  mesh.name = 'Tennis ball';
  mesh.castShadow = mesh.receiveShadow = true;
  const ring = [];
  for (let i = 0; i < 48; i++) {
    const a = i * TAU / 48, b = Math.cos(2*a)*.82;
    ring.push(new THREE.Vector3(Math.cos(b)*Math.sin(a), Math.sin(b), Math.cos(b)*Math.cos(a)).multiplyScalar(RADIUS));
  }
  const seam = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(ring,true), 58, .0042, 5, true),
    new THREE.MeshStandardNodeMaterial({ color: 0xffef74, roughness: .87 }));
  mesh.add(seam);
  mesh.visible = false;
  return mesh;
}

export class Fetch {
  constructor(game, scene) {
    this.game = game;
    this.ball = tennisBall();
    this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(.3, .3).rotateX(-Math.PI/2),
      createContactShadowMaterial({ round: true }));
    this.shadow.visible = false;
    scene.add(this.ball, this.shadow);
    this.pos = new THREE.Vector3();
    this.v = new THREE.Vector3();
    this.start = new THREE.Vector3();
    this.aim = new THREE.Vector3();
    this.test = new THREE.Vector3();
    this.mouth = new THREE.Vector3();
    this.state = REST;
    this.idle = this.t = this.bounces = this.returns = this.catches = 0;
  }

  get busy() { return this.state !== REST; }
  get throwing() { return this.state === WINDUP || (this.state === FLYING && this.t < .5); }
  get carrying() { return this.state === CARRY; }
  get chasing() { return this.state >= WINDUP && this.state <= TAKE; }
  get inPlay() { return this.state === FLYING || this.state === LOOSE; }
  get airborne() { return this.state === FLYING && !this.bounces; }
  get cue() {
    if (this.state === REST) return 'Fetch';
    if (this.state === LOOSE || this.state === FLYING) return 'Throw again';
    return '';
  }
  clear() {
    this.state = REST;
    this.t = this.idle = 0;
    this.ball.visible = this.shadow.visible = false;
    this.ball.scale.setScalar(1);
    this.game.owner.pose.toss = this.game.owner.pose.hold = this.game.rig.play.grab = 0;
  }

  // Try along the player's heading first. Keep a little space beyond
  // the landing spot for the bounces, even at the narrow Broadway gate.
  startThrow() {
    const g = this.game, p = g.position, site = g.park, owner = g.owner.position;
    if (!site || !this.cue || g.swim || owner.distanceToSquared(p) > 32**2) return;
    let score = -Infinity;
    for (let i = 0; i < 18; i++) {
      const a = g.heading + (i&1 ? -1 : 1) * Math.ceil(i*.5) * Math.PI/9;
      const sx = Math.sin(a), sz = Math.cos(a);
      let n = 1;
      for (; n <= 16; n++) {
        const x = p.x+n*sx, z = p.z+n*sz;
        if (dogParkAt(x,z) !== site) break;
        this.test.set(x,g.ground(x,z)+.81,z);
        if (g.cm.dogContact(this.test,.55,.93,true)) break;
      }
      const reach = Math.max(1, n - 4), quality = reach - .6*i;
      if (quality <= score) continue;
      score = quality;
      this.aim.set(p.x + reach*sx, 0, p.z + reach*sz);
      if (reach >= 12) break;
    }
    this.aim.y = g.ground(this.aim.x,this.aim.z)+RADIUS;
    this.t = this.idle = this.bounces = 0;
    this.state = WINDUP;
    this.ball.visible = true;
    this.ball.scale.setScalar(1);
    this.shadow.visible = false;
  }

  prepare(dt) {
    const g = this.game, pose = g.owner.pose;
    if (!g.park) { if (this.busy) this.clear(); return; }
    this.t += dt;
    if (!this.busy) {
      this.idle = Math.abs(g.speed) < .12 && !g.airborne ? this.idle + dt : 0;
      if (this.idle > 17 && g.owner.distance < 9) this.startThrow();
      return;
    }
    if (this.state === WINDUP) {
      const s = this.t;
      pose.toss = s < .34 ? -.84*Math.sin(s/.34*1.571) : -.84 + 2.31*clamp((s-.34)/.24);
      pose.hold = .17;
    } else if (this.state === FLYING) {
      pose.toss = 1.47 * (1 - clamp(this.t/.5));
      pose.hold = 0;
    } else if (this.state === TAKE) {
      g.rig.play.sniff = Math.max(g.rig.play.sniff, .93*clamp(this.t/.22));
    } else if (this.state === GIVE) pose.kneel = pose.pat = Math.sin(Math.PI*clamp(this.t/.84));
  }

  update(dt) {
    if (this.busy) {
      this.advance(dt);
      // The felt would shrink to four pixels on a long toss. Give only
      // the distant model a little more size, keeping the bottom on the
      // ground and the real trajectory, catches and hand positions intact.
      const extra = this.shadow.visible ? .85*THREE.MathUtils.smoothstep(this.pos.distanceTo(this.game.position), 3, 15) : 0;
      this.ball.scale.setScalar(1+extra);
      this.ball.position.copy(this.pos);
      if (extra) {
        this.ball.position.y = Math.max(this.pos.y, this.shadow.position.y-.019+RADIUS*(1+extra));
        this.shadow.scale.multiplyScalar(1+extra);
      }
    }
    // The city freezes the scene's world matrices. Also update while the
    // officer is borrowing the ball, even though no fetch is in progress.
    if (this.ball.visible) this.ball.updateMatrixWorld();
    if (this.shadow.visible) this.shadow.updateMatrixWorld();
  }

  advance(dt) {
    const g = this.game, d = g.rig, r = d.play, p = this.pos, v = this.v;
    const owner = g.owner, rig = owner.human.rig;
    const mouth = this.mouth.set(0,.612,(d.breed.curly ? .564 : .583) - d.breed.short*.13).applyMatrix4(d.head);
    if (this.state === WINDUP) {
      rig.handAt(1,p);
      if (this.t < .54) return;
      const time = 1.56;
      v.subVectors(this.aim, p).multiplyScalar(1/time);
      v.y += GRAVITY * time * .5;
      this.state = FLYING;
      this.t = 0;
      g.friends.joinFetch(this.aim,p);
      g.sound('toss', p, 1);
      return;
    }
    if (this.state === GIVE) {
      rig.handAt(1, this.test);
      p.lerpVectors(this.start, this.test, clamp(this.t/.42));
      if (this.t > .84) {
        this.returns++;
        this.clear();
      }
      return;
    }
    if (this.state === CARRY) {
      p.copy(mouth);
      if (owner.distance < 1.56 && this.t > .42 && !g.airborne) {
        this.start.copy(p);
        this.t = 0; this.state = GIVE; r.grab = 0;
        g.sound('praise', owner.position, 1);
      }
      return;
    }
    let caught = false;
    if (this.state === FLYING) {
      const steps = Math.max(1,Math.ceil(dt*75)), step = dt/steps;
      for (let i = 0; i < steps; i++) {
        this.test.copy(p);
        p.addScaledVector(v,step);
        v.y -= GRAVITY*step;
        if (dogParkAt(p.x,p.z) !== g.park || g.cm.dogContact(p,RADIUS,.11,true)) {
          p.copy(this.test);
          v.x *= -.42; v.z *= -.42;
        }
        const y = g.ground(p.x,p.z) + RADIUS;
        if (p.y <= y) {
          p.y = y;
          v.y = Math.abs(v.y)*.48; v.x *= .29; v.z *= .29;
          if (++this.bounces <= 2) g.sound('bounce', p, v.y*.21);
          if (v.y < .45 || this.bounces > 4) { this.t = 0; this.state = LOOSE; break; }
        }
        if (this.t > .26 && mouth.distanceToSquared(p) < (g.airborne ? .87 : .52)**2) {
          caught = true;
          this.catches++;
          break;
        }
      }
      this.ball.rotation.x += dt*11; this.ball.rotation.z += dt*4;
      if (this.t > 5) { p.y = g.ground(p.x,p.z)+RADIUS; this.state = LOOSE; }
    }
    if (this.state === LOOSE && !g.airborne && (g.position.x-p.x)**2+(g.position.z-p.z)**2 < 1.08**2) {
      this.state = TAKE;
      this.t = 0;
    }
    if (this.state === TAKE) {
      p.lerp(mouth, clamp(this.t/.25));
      caught = this.t >= .22;
    }
    if (caught) {
      this.state = CARRY; this.t = 0;
      r.grab = 1; r.sniff = 0;
      p.copy(mouth);
      this.shadow.visible = false;
      g.sound('catch', p, 1);
      return;
    }
    this.shadow.visible = true;
    this.shadow.position.set(p.x,g.ground(p.x,p.z)+.019,p.z);
    this.shadow.scale.setScalar(1 + (p.y-this.shadow.position.y)*.21);
  }
}
