// Hook Game on Blank Slate Creamery's porch (W Liberty at S First St), on the building's south side toward its west
// end: a ring on a string tied to the porch ceiling, and across from where you stand, a plain black post with a
// screw hook at chest height. Walk up on foot and get-in says Play Hook Game.
//
// As many tries as you like, the hooks counted against them. Swing is held to draw the ring back and up beside the shoulder (it rises and falls back as it's held,
// as the golf and fishing meters do) and let go to drop it: it swings on its string as a real pendulum does, under
// gravity, losing a little to the air on the way, so let go from too low and it falls short of the hook, too high and
// it arrives fast and clanks off (the top third of the pull is all too hard). The turn keys, the stick or a drag across
// the view move the hand a little to the side. A ring that comes through square onto the hook's shank slowly enough stays on with a
// clink; otherwise it bounces off the hook or the post and swings back to the player, who reaches out and takes
// it. Stopping, the tally in the notice box.
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { hot, log, random, sound } from '../lamp-game.js';
import { drawOver, groundHeight } from './terrain.js';
import { blockAt, TOWN_BOUNDS } from './city-config.js';
import { TIER, XBOX } from './device-tier.js';
import { worldHas } from './world-pack.js';

const G = 9.81;
const DAMP = 0.12;          // 1/s: the air on a steel ring and its cord
const PULL = 0.5;          // rad: the most the ring is drawn back past where it's let go from at the bottom of the meter
const SWEEP = 1.4;         // s: the meter from empty to full
const RING_R = 0.05;        // to the middle of the ring's wire
const WIRE = 0.0055;
const SHANK = 0.0045;       // the hook's wire
const HOLE = RING_R - WIRE - SHANK; // how far the ring's middle can be from the shank and still have it through the hole
const CATCH_V = 0.5;        // m/s: faster than this onto the hook and it clanks off
const TWIST_W = 4.2;        // 1/s: the ring turning back and forth on its cord as it twists and untwists
const POST = 0.36;          // the hook's post, square
const POST_B = 0.15;        // the plain porch post
const SPAN = 1.45;          // each post from the middle of the porch
const CORNER_U = 2.13, CORNER_S = -1.81; // the plain post: the porch's outer corner on the player's end, out of their way
const LINE_U = 1.85;        // the posts and the ring's swing, out from the wall
const DEPTH = 2.25, HALF = 1.95, CEIL = 2.64; // the porch roof
const HOOK_Y = 1.42;
const HOOK_OUT = 0.066;     // the hook's tip, out from the post's face
// Blank Slate's south wall (building 16949's footprint), east corner to west, and how far in from its west corner
const WALL = [[-232, -2], [-254.5, -2.5]], FROM_WEST = 4;
const SEGS = 12;            // the cord's pieces

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _w = new THREE.Vector3(), _s = new THREE.Vector3();
const _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
const _top = new THREE.Vector3(), _one = new THREE.Vector3(); // the cord's end at the ring; a segment's scale
const gauss = () => { let u = 0, v = 0; while (!u) u = random(); while (!v) v = random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };

// the tally as you stop: how many hooked of how many tries, and a word on it once there have been a few
function verdict(hooks, tries) {
  const line = `${hooks} hooked out of ${tries} ${tries === 1 ? 'try' : 'tries'}`;
  if (tries < 5) return line;
  const r = hooks / tries;
  return `${line} · ${r === 0 ? 'Try again' : r < 0.2 ? 'Keep at it' : r < 0.4 ? "You've got skill" : r < 0.6 ? "You're a star" : r < 0.8 ? "You're a champion!" : "You're an official Master!"}`;
}

// a square post with its edges eased (a rounded square extruded up), its foot at 0
function postGeometry(w, h, r = 0.012) {
  const s = new THREE.Shape(), a = w / 2 - r;
  s.moveTo(-a, -w / 2);
  s.lineTo(a, -w / 2); s.absarc(a, -a, r, -Math.PI / 2, 0, false);
  s.lineTo(w / 2, a); s.absarc(a, a, r, 0, Math.PI / 2, false);
  s.lineTo(-a, w / 2); s.absarc(-a, a, r, Math.PI / 2, Math.PI, false);
  s.lineTo(-w / 2, -a); s.absarc(-a, -a, r, Math.PI, Math.PI * 1.5, false);
  const g = new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: false, curveSegments: 6 });
  return g.rotateX(-Math.PI / 2);
}
const flat = (g) => { g.deleteAttribute('uv'); return g.index ? g.toNonIndexed() : g; };
const merge = (parts) => mergeGeometries(parts.map(flat));

// the hook: a steel screw hook, its shank straight out of the post then curled up to a blunt tip (+x out, +y up)
function hookGeometry() {
  const pts = [];
  for (let i = 0; i <= 8; i++) pts.push(new THREE.Vector3(-0.012 + (0.062 * i) / 8, 0, 0));
  const r = 0.016, cx = 0.05, cy = r;
  for (let i = 1; i <= 16; i++) {
    const a = -Math.PI / 2 + (i / 16) * Math.PI * 0.62;
    pts.push(new THREE.Vector3(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 0));
  }
  const tip = pts[pts.length - 1].clone();
  pts.push(tip.clone().add(new THREE.Vector3(-0.004, 0.012, 0)));
  const curve = new THREE.CatmullRomCurve3(pts);
  const tube = new THREE.TubeGeometry(curve, 64, SHANK, 12, false);
  const end = new THREE.SphereGeometry(SHANK, 12, 8).translate(pts[pts.length - 1].x, pts[pts.length - 1].y, 0);
  // a collar where it's screwed home
  const collar = new THREE.CylinderGeometry(0.008, 0.0095, 0.006, 16).rotateZ(Math.PI / 2).translate(0.002, 0, 0);
  return merge([tube, end, collar]);
}

function noiseSound(secs, fn, name) {
  const R = 48000, n = Math.round(R * secs), out = new Float32Array(n);
  let s = 0x13579b;
  for (let i = 0; i < n; i++) {
    s ^= s << 13; s ^= s >>> 17; s ^= s << 5;
    out[i] = fn(i / R, ((s >>> 0) / 4294967296) * 2 - 1);
  }
  return sound.samples(out, R, name);
}
function makeSounds() {
  // a ring of partials as a steel ring's, struck: each its own pitch and how fast it dies
  const ring = (secs, parts, tick, name, gain) => noiseSound(secs, (t, w) => {
    let v = w * Math.exp(-t * 900) * tick;
    for (const [hz, d, a] of parts) v += Math.sin(2 * Math.PI * hz * t + a) * Math.exp(-t * d) * a;
    return Math.tanh(v * gain) * 0.6;
  }, name);
  return {
    v: 1,
    // the ring dropping onto the hook: a bright clink, then the ring chattering on the shank
    clink: noiseSound(0.9, (t, w) => {
      let v = w * Math.exp(-t * 700) * 0.4;
      for (const [at, k] of [[0, 1], [0.085, 0.45], [0.14, 0.25]]) {
        if (t < at) continue;
        const u = t - at;
        v += k * (Math.sin(2 * Math.PI * 2380 * u) * Math.exp(-u * 9) * 0.6 + Math.sin(2 * Math.PI * 3930 * u) * Math.exp(-u * 14) * 0.4 +
          Math.sin(2 * Math.PI * 6170 * u) * Math.exp(-u * 22) * 0.3 + Math.sin(2 * Math.PI * 8420 * u) * Math.exp(-u * 35) * 0.2);
      }
      return Math.tanh(v * 1.3) * 0.55;
    }, 'hook-clink'),
    // off the hook's tip: a duller clank
    clank: ring(0.4, [[1420, 18, 0.7], [2870, 26, 0.5], [4610, 40, 0.3], [6900, 60, 0.15]], 0.8, 'hook-clank', 1.4),
    // against the post's wood: a knock
    knock: noiseSound(0.2, (t, w) => (Math.sin(2 * Math.PI * (210 - 260 * t) * t) * Math.exp(-t * 32) * 0.9 + w * Math.exp(-t * 160) * 0.5) * 0.6, 'hook-knock')
  };
}

export class HookGame {
  constructor({ scene, cm, cameraSystem, notice, soundOn, onChange }) {
    this.scene = scene;
    this.cm = cm;
    this.cameraSystem = cameraSystem;
    this.notice = notice;
    this.soundOn = soundOn;
    this.onChange = onChange;
    this.on = null;
    this.colliders = [];
    if (!worldHas('hook-game')) return;
    this.sounds = makeSounds();
    if (!this.layOut()) return;
    this.build();
    this.tune();
  }

  // the porch's frame on the shop's south wall: o on the wall, n out to the street, f along the wall from the
  // player's end toward the hook, picked so the ring is on your right hand
  layOut() {
    // the wall's outward normal (south), and the porch's middle FROM_WEST m in from the west corner
    const [[ex, ez], [wx, wz]] = WALL, wl = Math.hypot(wx - ex, wz - ez);
    const d = { x: (wx - ex) / wl, z: (wz - ez) / wl };
    let n = { x: d.z, z: -d.x };
    if (n.z < 0) n = { x: -n.x, z: -n.z };
    const o = { x: wx - d.x * FROM_WEST, z: wz - d.z * FROM_WEST };
    let f = { x: -n.z, z: n.x };
    // the player's right is -X in their own frame, X = (f.z, -f.x): out from the wall must be their right
    if (f.z * n.x - f.x * n.z > 0) f = { x: -f.x, z: -f.z };
    const floorAt = (x, z) => { const b = blockAt(x, z); return groundHeight(x, z) + (b && !(b.park > 0.6 && !b.median) ? TOWN_BOUNDS.sidewalkHeight : 0); };
    const mid = { x: o.x + n.x * LINE_U, z: o.z + n.z * LINE_U };
    this.frame = { o, n, f, y: floorAt(mid.x, mid.z) };
    // the swing: the hand lets go across from the anchor to the hook, both on the string's sphere
    const faceS = SPAN - POST / 2;
    this.faceS = faceS;
    this.hook = { u: LINE_U, s: faceS - 0.035, y: HOOK_Y };
    const tipS = faceS - HOOK_OUT;
    this.tipS = tipS;
    const relS = -SPAN + 0.5;
    const As = (relS + tipS) / 2, Ay = CEIL - 0.012;
    this.anchor = { u: LINE_U, s: As, y: Ay };
    this.len = Math.hypot(tipS - As, Ay - HOOK_Y);
    this.thetaR = Math.atan2(As - relS, Ay - HOOK_Y);
    this.stand = this.world(LINE_U - 0.4, -SPAN + 0.06, 0);
    // where the map sets you down: clear of the plain post (a teleport moves you on from anything you'd touch), in reach
    this.arrive = this.world(LINE_U - 0.95, -SPAN + 0.3, 0);
    return true;
  }

  // a point in the porch's own frame (u out from the wall, s along it toward the hook, y over the porch floor)
  world(u, s, y, out = { x: 0, y: 0, z: 0 }) {
    const F = this.frame;
    out.x = F.o.x + F.n.x * u + F.f.x * s;
    out.z = F.o.z + F.n.z * u + F.f.z * s;
    out.y = F.y + y;
    return out;
  }

  build() {
    const g = this.group = new THREE.Group();
    g.name = 'HookGame';
    const F = this.frame;
    // the porch's frame as a matrix: x along n (out), z along f (toward the hook). (A mirror's when f is to the left of
    // n: the renderer turns the faces' winding for a matrix like that.)
    const basis = new THREE.Matrix4().makeBasis(new THREE.Vector3(F.n.x, 0, F.n.z), _up, new THREE.Vector3(F.f.x, 0, F.f.z))
      .setPosition(F.o.x, F.y, F.o.z);
    this.basis = basis;
    const local = new THREE.Group();
    local.matrixAutoUpdate = false;
    local.matrix.copy(basis);
    g.add(local);
    const small = XBOX || TIER.name === 'phone';
    const black = new THREE.MeshStandardNodeMaterial({ color: 0x141517, roughness: 0.55 });
    const trim = new THREE.MeshStandardNodeMaterial({ color: 0xeeeeea, roughness: 0.6 });
    const grey = new THREE.MeshStandardNodeMaterial({ color: 0x575d63, roughness: 0.75 });
    const roofMat = new THREE.MeshStandardNodeMaterial({ color: 0x3b4046, roughness: 0.45, metalness: 0.5 });
    const steel = new THREE.MeshStandardNodeMaterial({ color: 0x9a9892, roughness: 0.35, metalness: 0.85 });
    this.mats = [black, trim, grey, roofMat, steel];
    const add = (geo, mat, shadow = true) => {
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = shadow; m.receiveShadow = true;
      local.add(m);
      return m;
    };
    const H = CEIL;
    // (x out from the wall = u, z along it = s)
    // the hook's post, and the plain porch post at the outer corner behind you, on a little plinth with a cap under the ceiling
    add(postGeometry(POST, H).translate(LINE_U, 0, SPAN), black);
    const plain = [postGeometry(POST_B, H).translate(CORNER_U, 0, CORNER_S),
      postGeometry(POST_B + 0.05, 0.16, 0.008).translate(CORNER_U, 0, CORNER_S),
      postGeometry(POST_B + 0.04, 0.09, 0.008).translate(CORNER_U, H - 0.09, CORNER_S),
      new THREE.TorusGeometry(POST_B * 0.6, 0.012, 8, 4).rotateX(Math.PI / 2).rotateY(Math.PI / 4).translate(CORNER_U, 0.17, CORNER_S)];
    add(merge(plain), trim);
    // a concrete pad under the porch, 2 cm proud of the lot, so its paint doesn't run under the posts
    const pad = new THREE.MeshStandardNodeMaterial({ color: 0xb4b1a8, roughness: 0.9 });
    drawOver(pad, 0.035); // (the lot's stall paint is drawn 2 cm toward the eye: this is over it)
    add(new THREE.BoxGeometry(DEPTH + 0.1, 0.06, HALF * 2 + 0.1).translate((DEPTH + 0.1) / 2, -0.01, 0), pad, false);
    this.mats.push(pad);
    // the porch ceiling: tongue-and-groove beadboard run along the wall, a ledger board on the wall, a fascia with a
    // half-round gutter on the front, rake boards at the ends, and a dark standing-seam metal roof over it
    const ceiling = [];
    const boards = Math.round(DEPTH / 0.1);
    for (let i = 0; i < boards; i++) {
      const u0 = i * (DEPTH / boards);
      ceiling.push(new THREE.BoxGeometry(DEPTH / boards - 0.006, 0.016, HALF * 2).translate(u0 + DEPTH / boards / 2, H + 0.008, 0));
      ceiling.push(new THREE.CylinderGeometry(0.004, 0.004, HALF * 2, 6, 1, true).rotateX(Math.PI / 2).translate(u0 + 0.012, H + 0.001, 0));
    }
    ceiling.push(new THREE.BoxGeometry(0.03, 0.4, HALF * 2).translate(0.015, H + 0.16, 0));                  // ledger
    ceiling.push(new THREE.BoxGeometry(0.03, 0.27, HALF * 2 + 0.06).translate(DEPTH + 0.015, H + 0.08, 0));  // fascia
    // (the rake boards at the ends follow the roof's pitch down from the wall to the fascia)
    const rake = new THREE.Shape([new THREE.Vector2(0, H - 0.04), new THREE.Vector2(DEPTH + 0.03, H - 0.04), new THREE.Vector2(DEPTH + 0.03, H + 0.215), new THREE.Vector2(0, H + 0.36)]);
    for (const e of [-1, 1]) ceiling.push(new THREE.ExtrudeGeometry(rake, { depth: 0.03, bevelEnabled: false }).translate(0, 0, e * (HALF + 0.015) - 0.015));
    // a cove molding where the ceiling meets the fascia and the wall
    for (const u of [0.03, DEPTH - 0.012]) ceiling.push(new THREE.CylinderGeometry(0.018, 0.018, HALF * 2, 8, 1, false, u < 1 ? 0 : Math.PI, Math.PI).rotateX(Math.PI / 2).translate(u, H - 0.002, 0));
    add(merge(ceiling), trim, false).receiveShadow = true;
    // the roof, pitched down from the wall to the gutter, a seam every 0.4 m running down it
    const rise = 0.14, run = DEPTH + 0.08, pitch = Math.atan2(rise, run), slope = Math.hypot(rise, run);
    const roof = [new THREE.BoxGeometry(slope, 0.025, HALF * 2 + 0.1)];
    for (let z = -HALF + 0.05; z <= HALF; z += 0.4) roof.push(new THREE.CylinderGeometry(0.009, 0.012, slope, 6).rotateZ(Math.PI / 2).translate(0, 0.02, z));
    const roofGeo = merge(roof).rotateZ(-pitch).translate(run / 2, H + 0.215 + 0.0125 + rise / 2 - 0.01, 0);
    add(roofGeo, roofMat);
    // the gutter (an open half pipe) and its downspout at the far end, down the plain post's side
    const gutter = [new THREE.CylinderGeometry(0.06, 0.06, HALF * 2 + 0.1, 20, 1, true, Math.PI / 2, Math.PI).rotateX(Math.PI / 2).translate(DEPTH + 0.09, H + 0.2, 0),
      new THREE.TorusGeometry(0.06, 0.006, 6, 20, Math.PI).rotateY(Math.PI / 2).rotateX(-Math.PI / 2).translate(DEPTH + 0.09, H + 0.2, HALF + 0.05)];
    const spout = new THREE.CylinderGeometry(0.035, 0.035, H + 0.1, 12).translate(DEPTH + 0.09, (H + 0.1) / 2, -HALF + 0.08);
    add(merge([...gutter, spout]), trim);
    const faceS = this.faceS;
    // the hook: out of the post toward the player (its +x turned to -s)
    const hook = hookGeometry().rotateY(Math.PI / 2).translate(LINE_U, HOOK_Y, faceS);
    // the screw eye in the ceiling the cord is tied to
    const A = this.anchor;
    const eye = [new THREE.TorusGeometry(0.011, 0.0028, 8, 24).rotateY(Math.PI / 2).translate(A.u, A.y - 0.002, A.s),
      new THREE.CylinderGeometry(0.0032, 0.0032, 0.012, 8).translate(A.u, A.y + 0.012, A.s),
      new THREE.CylinderGeometry(0.009, 0.009, 0.003, 16).translate(A.u, CEIL - 0.0005, A.s)];
    add(merge([hook, ...eye]), steel);
    local.updateMatrixWorld(true);
    for (const m of local.children) { m.matrixAutoUpdate = false; m.updateMatrix(); m.updateMatrixWorld(true); }
    // the ring and its cord, moved each frame in the world
    this.ring = new THREE.Mesh(new THREE.TorusGeometry(RING_R, WIRE, small ? 10 : 16, small ? 36 : 64), steel);
    this.ring.castShadow = true;
    this.ring.matrixAutoUpdate = false;
    const cordMat = new THREE.MeshStandardNodeMaterial({ color: 0xe8405a, roughness: 0.75 });
    this.mats.push(cordMat);
    this.cord = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.0032, 0.0032, 1, 6, 1, true).translate(0, 0.5, 0), cordMat, SEGS);
    this.cord.frustumCulled = false;
    this.knot = new THREE.Mesh(new THREE.SphereGeometry(0.0065, 10, 8), cordMat);
    this.knot.matrixAutoUpdate = false;
    g.add(this.ring, this.cord, this.knot);
    this.scene.add(g);
    // solid to the player and the walkers
    const box = (u, s, half, y1) => {
      const c = this.world(u, s, 0), ux = F.n.x, uz = F.n.z;
      const ex = Math.abs(ux) * half + Math.abs(uz) * half, ez = ex;
      return { minX: c.x - ex, maxX: c.x + ex, minZ: c.z - ez, maxZ: c.z + ez, minY: F.y - 0.2, maxY: F.y + y1,
        obb: { cx: c.x, cz: c.z, hx: half, hz: half, cs: ux, sn: -uz }, keepsSurvey: true };
    };
    this.colliders = [box(LINE_U, SPAN, POST / 2, CEIL), box(CORNER_U, CORNER_S, POST_B / 2 + 0.03, CEIL)];
    // the ring hanging still under its eye while nobody plays
    this.rest();
    // the words over the key hints and the meter, as golf's and fishing's
    const line = this.box = document.createElement('div');
    line.className = 'golf-line hook-line';
    line.innerHTML = '<div class="golf-words"></div><div class="golf-meter"><i></i></div>';
    document.body.appendChild(line);
    this.text = line.firstChild;
    this.meter = line.lastChild.firstChild;
    log(`[hook-game] on Blank Slate's porch at ${this.stand.x.toFixed(1)}, ${this.stand.z.toFixed(1)}: cord ${this.len.toFixed(2)} m, posts ${(SPAN * 2).toFixed(1)} m apart`);
  }

  // the pull-back that brings the ring to the hook: where on the meter a release lands it, found by swinging it
  tune() {
    let lo = null, hi = null;
    for (let i = 0; i <= 200; i++) {
      const p = i / 200, v = this.fly(this.drop(p, 0), 3.5);
      if (v == null) continue;
      if (lo == null) lo = p;
      if (v <= CATCH_V) hi = p;
    }
    this.window = [lo, hi];
    log(`[hook-game] hooks from ${lo == null ? '-' : (lo * 100).toFixed(0)}% to ${hi == null ? '-' : (hi * 100).toFixed(0)}% of the pull`);
  }

  // where the hand lets go at pull p (0..1) and aim a (m to the side): on the cord's sphere, back toward the player
  drop(p, a) {
    const A = this.anchor, th = this.thetaR - 0.07 + PULL * p, ph = Math.max(-0.2, Math.min(0.2, a / this.len));
    return { u: A.u + this.len * Math.sin(ph), s: A.s - this.len * Math.sin(th) * Math.cos(ph), y: A.y - this.len * Math.cos(th) * Math.cos(ph), vu: 0, vs: 0, vy: 0 };
  }

  // a dry run from r (changed), straight down the line: null if it falls short of the hook's tip in t s, 0 if it gets
  // over the tip and drops onto the hook before the post, or its speed as it meets the post
  fly(r, t) {
    let over = false;
    for (let k = 0, n = Math.round(t / 0.002); k < n; k++) {
      this.step(r, 0.002);
      if (r.s >= this.tipS) over = true;
      if (over && r.vs <= 0) return 0;
      if (r.s >= this.faceS - WIRE - 0.02) return Math.hypot(r.vu, r.vs, r.vy);
      if (r.vs < 0 && r.s < this.anchor.s) return null;
    }
    return null;
  }

  // one step of the pendulum: gravity and the air, then held to the cord's length (it can go slack, never stretch)
  step(r, h) {
    r.vy -= G * h;
    const d = 1 - DAMP * h;
    r.vu *= d; r.vs *= d; r.vy *= d;
    r.u += r.vu * h; r.s += r.vs * h; r.y += r.vy * h;
    const A = this.anchor, du = r.u - A.u, ds = r.s - A.s, dy = r.y - A.y, l = Math.hypot(du, ds, dy);
    if (l > this.len) {
      const k = this.len / l, nu = du / l, ns = ds / l, ny = dy / l;
      r.u = A.u + du * k; r.s = A.s + ds * k; r.y = A.y + dy * k;
      const out = r.vu * nu + r.vs * ns + r.vy * ny;
      if (out > 0) { r.vu -= out * nu; r.vs -= out * ns; r.vy -= out * ny; }
    }
  }

  dispose() {
    this.group?.removeFromParent();
    this.group?.traverse((o) => o.geometry?.dispose());
    for (const m of this.mats || []) m.dispose();
    for (const t of this.tex || []) t.dispose();
    this.box?.remove();
    this.unbindDrag?.();
    if (this.on) this.quit(null);
  }

  get active() { return !!this.on; }

  // within reach of the post you play from, on foot
  near(x, z) {
    if (!this.frame) return false;
    return Math.hypot(x - this.stand.x, z - this.stand.z) < 2.6;
  }

  start() {
    if (!this.frame || this.on) return;
    const p = this.cm.entities.person;
    const y = this.cm.getGroundHeight(this.stand.x, this.stand.z, 'person');
    this.on = { phase: 'ready', t: 0, tries: 0, hooks: 0, power: 0, aim: 0, prevSwing: true, stand: { x: this.stand.x, y, z: this.stand.z },
      r: null, from: null, through: false, hold: 0, said: '' };
    p.speed = p.verticalVel = 0;
    p.position.set(this.stand.x, y, this.stand.z);
    p.heading = Math.atan2(this.frame.f.x, this.frame.f.z);
    p.hookGame = { pose: { hip: [0, 0.95, 0], shoulder: [0, 1.45, 0.03], hand: [0, 1.0, 0.3], foot: [0.16, 0.07, 0], standing: true, hands: [[0.2, 0.92, 0.02], [-0.2, 1.3, 0.35]] } };
    this.camHook = this.camHook || ((dt, pos, look) => this.camera(dt, pos, look));
    this.cameraSystem.override = this.camHook;
    this.bindDrag();
    log('[hook-game] playing');
    this.ready();
    this.onChange?.();
  }

  // stopping says the tally, unless told otherwise (null: nothing)
  quit(words) {
    if (!this.on) return;
    if (words === undefined && this.on.tries) words = verdict(this.on.hooks, this.on.tries);
    this.unbindDrag?.();
    const p = this.cm.entities.person;
    p.hookGame = null;
    if (p.rig) p.rig.placed = false;
    this.on = null;
    this.box.classList.remove('show', 'swinging');
    if (this.cameraSystem.override === this.camHook) { this.cameraSystem.override = null; this.cameraSystem.followEntity = null; }
    this.rest();
    if (words) this.notice(words, 4.5);
    log(`[hook-game] stopped${words ? `: ${words}` : ''}`);
    this.onChange?.();
  }

  // the ring brought back to the hand for the next try
  ready() {
    const o = this.on;
    o.phase = 'ready'; o.t = 0; o.power = 0; o.drag = false; o.through = false; o.hold = 0; o.yaw = 0; o.yawV = 0; o.maxS = null;
    o.from = o.r ? { u: o.r.u, s: o.r.s, y: o.r.y } : null;
    // the hand never comes back to quite the same place: a few cm to one side or the other, to be aimed again
    o.aim = Math.max(-0.12, Math.min(0.12, o.aim + gauss() * 0.045));
    o.waver = random() * 6.28;
    o.r = this.drop(0, o.aim);
    this.box.classList.add('show');
    this.box.classList.remove('swinging');
    this.say(o.tries ? `${o.hooks} of ${o.tries} hooked` : 'Hold to swing, or drag down and let go');
  }

  say(words) { if (this.text.textContent !== words) this.text.textContent = words; }

  // the ring hanging under the eye
  rest() {
    if (!this.anchor) return;
    this.idle = { u: this.anchor.u, s: this.anchor.s, y: this.anchor.y - this.len, vu: 0, vs: 0, vy: 0 };
  }

  update(dt, camera) {
    if (!this.frame) return;
    // drawn only near by (a few dozen triangles' worth of draws, but none for the rest of the town)
    if (camera) {
      const c = this.stand, vis = Math.hypot(camera.position.x - c.x, camera.position.z - c.z) < 140;
      if (this.group.visible !== vis) this.group.visible = vis;
      if (!vis && !this.on) return;
    }
    if (this.sounds.v !== 1) this.sounds = makeSounds();
    const o = this.on;
    if (!o) {
      // nudged by nobody: still, a breath of swing
      const r = this.idle;
      for (let i = 0; i < 4; i++) this.step(r, dt / 4);
      this.draw(r, false);
      return;
    }
    const cm = this.cm, p = cm.entities.person, k = cm.keys;
    if (cm.activeMode !== 'person' || p.fallen || p.onBus || p.chute) return this.quit();
    if (Math.hypot(p.position.x - o.stand.x, p.position.z - o.stand.z) > 4) return this.quit();
    p.position.set(o.stand.x, o.stand.y, o.stand.z);
    p.speed = p.verticalVel = 0;
    const swing = !!k.up, pressed = swing && !o.prevSwing;
    o.prevSwing = swing;
    const turn = (Number(k.left) || 0) - (Number(k.right) || 0);
    o.t += dt;
    if ((this.placeT = (this.placeT || 0) - dt) <= 0) {
      this.placeT = 0.4;
      const hint = document.querySelector('.controls-hint:not(.hints-off)'), rr = hint?.getBoundingClientRect();
      const bottom = rr && rr.height ? `${Math.round(innerHeight - rr.top + 8)}px` : '';
      if (this.box.style.bottom !== bottom) this.box.style.bottom = bottom;
    }
    if (o.phase === 'ready' || o.phase === 'load') {
      // (left moves the hand toward the wall, on your left; the aim kept to a hand's width either way)
      if (turn) o.aim = Math.max(-0.12, Math.min(0.12, o.aim - turn * dt * 0.12));
      if (o.phase === 'ready' && pressed) { o.phase = 'load'; o.t = 0; }
      if (o.phase === 'load') {
        // (drawn back by a drag, the pull is how far down the view it's dragged, and letting go lets go)
        if (!o.drag) {
          const u = (o.t / SWEEP) % 2;
          o.power = u < 1 ? u : 2 - u;
        }
        this.box.classList.add('swinging');
        this.meter.style.transform = `scaleX(${o.power.toFixed(3)})`;
        if (!swing && !o.drag) this.release();
      }
      if (o.phase !== 'swing') {
        // and it wavers a little while it's held, more the further it's drawn back
        o.waver = (o.waver || 0) + dt;
        const sway = (Math.sin(o.waver * 1.7) + 0.6 * Math.sin(o.waver * 2.9 + 1.3)) * (0.006 + 0.012 * o.power);
        const want = this.drop(o.power, Math.max(-0.14, Math.min(0.14, o.aim + sway)));
        // brought back in from where it was, then held
        if (o.from && o.t < 0.5 && o.phase === 'ready') {
          const e = Math.min(1, o.t / 0.5), s = e * e * (3 - 2 * e);
          o.r.u = o.from.u + (want.u - o.from.u) * s; o.r.s = o.from.s + (want.s - o.from.s) * s; o.r.y = o.from.y + (want.y - o.from.y) * s;
        } else { o.r.u = want.u; o.r.s = want.s; o.r.y = want.y; o.from = null; }
      }
    }
    if (o.phase === 'swing') this.fling(dt);
    else if (o.phase === 'hooked') {
      // swaying on the hook a moment, then the next try
      if (o.t > 1.6 || (pressed && o.t > 0.4)) this.next();
    } else if (o.phase === 'missed') {
      for (let i = 0; i < 6; i++) this.step(o.r, dt / 6);
      // swinging back: taken in the hand once it's in reach (or, come to rest short, fetched)
      const reach = this.reachOf(o.r);
      if ((o.t > 0.25 && reach < 0.68) || o.t > 2.4 || (pressed && o.t > 0.3)) this.next();
    }
    this.pose();
    this.draw(o.r, o.phase === 'hooked');
  }

  release() {
    const o = this.on;
    o.phase = 'swing'; o.t = 0;
    this.box.classList.remove('swinging');
    this.say('');
    // a hand never lets go quite clean: a little sideways, more the higher it's held back
    o.r.vu = gauss() * 0.02;
    o.r.vs = gauss() * 0.015; o.r.vy = 0;
    // and the hand a little off its line as it lets go, which the swing carries across to the other side of the hook
    o.r.u += gauss() * (0.012 + 0.02 * o.power);
    // and turning a little on the cord, more the harder it's thrown: the hook must meet the ring's face
    o.yaw = gauss() * (0.12 + 0.2 * o.power); o.yawV = gauss() * (0.5 + 1.2 * o.power);
    o.through = false; o.bounced = false;
    log(`[hook-game] try ${o.tries + 1}: let go at ${Math.round(o.power * 100)}% of the pull, ${(o.aim * 100).toFixed(0)} cm aside`);
  }

  // the ring in flight: the pendulum, then the hook and the post in its way
  fling(dt) {
    const o = this.on, r = o.r, n = Math.max(4, Math.ceil(dt / 0.003));
    const face = this.faceS - WIRE, tip = this.tipS;
    for (let i = 0; i < n; i++) {
      const ps = r.s;
      this.step(r, dt / n);
      o.yawV -= (TWIST_W * TWIST_W * o.yaw + 0.6 * o.yawV) * (dt / n); o.yaw += o.yawV * (dt / n);
      if (r.s > (o.maxS ?? -9)) { o.maxS = r.s; o.atMax = Math.hypot(r.u - this.hook.u, r.y - this.hook.y); }
      const off = Math.hypot(r.u - this.hook.u, r.y - this.hook.y);
      // coming onto the hook's tip
      if (!o.through && ps < tip && r.s >= tip && r.vs > 0) {
        const v = Math.hypot(r.vu, r.vs, r.vy);
        // (the hole as the hook sees it: narrower across the more the ring is turned from square)
        const across = Math.max(0, (RING_R - WIRE) * Math.abs(Math.cos(o.yaw)) - SHANK);
        if (Math.abs(r.u - this.hook.u) < across && Math.abs(r.y - this.hook.y) < HOLE) { o.through = true; o.hitV = v; o.yaw *= 0.2; }
        else if (off < HOLE + WIRE * 2 + SHANK * 2.5) {
          // struck the tip or the curl with the ring's rim: knocked back and aside
          this.play('clank', v);
          r.s = tip - 0.002; r.vs = -Math.abs(r.vs) * 0.35;
          const k = (r.u - this.hook.u) / (off || 1), m = (r.y - this.hook.y) / (off || 1);
          r.vu += k * 0.4 * v; r.vy += m * 0.4 * v;
          o.bounced = true;
        }
      }
      if (o.through) {
        // on the shank: the shank keeps the ring's hole round it
        if (off > HOLE) {
          const k = HOLE / off;
          r.u = this.hook.u + (r.u - this.hook.u) * k; r.y = this.hook.y + (r.y - this.hook.y) * k;
          r.vu *= 0.3; r.vy = Math.max(0, r.vy) * 0.3;
        }
        // over the tip and slowing: it drops onto the shank and the curl holds it as it tries to swing back
        if (r.vs <= 0) return this.hooked(o.hitV ?? 0.3);
        if (r.s >= face - 0.02) {
          const v = Math.hypot(r.vu, r.vs, r.vy);
          if (v <= CATCH_V) return this.hooked(v);
          // too hard: it slams the post and leaps back off over the tip
          this.play('clank', v);
          r.s = face - 0.021; r.vs = -Math.abs(r.vs) * 0.45; r.vy += 0.25 * v; o.hitV = null; o.bounced = true; o.through = false;
        }
      } else if (r.s >= face && Math.abs(r.u - this.hook.u) < POST / 2 + RING_R) {
        // the post
        const v = Math.hypot(r.vu, r.vs, r.vy);
        this.play('knock', v);
        r.s = face; r.vs = -Math.abs(r.vs) * 0.35; r.vu *= 0.7; r.vy *= 0.7;
        o.bounced = true;
      }
    }
    // back to the player's hand, or come to rest short of it
    if ((o.t > 0.6 && r.vs < 0 && r.s < this.anchor.s - 0.35) || o.t > 5) this.missed();
  }

  hooked(v) {
    const o = this.on;
    o.phase = 'hooked'; o.t = 0; o.hooks++; o.tries++;
    this.play('clink', Math.max(0.5, v));
    // hanging on the shank, against the post
    o.r.u = this.hook.u; o.r.s = this.faceS - 0.03; o.r.y = this.hook.y - HOLE; o.r.vu = o.r.vs = o.r.vy = 0;
    o.sway = 0.25 + v * 0.3; o.yaw = 0;
    this.say(o.hooks === 1 ? 'Hooked it!' : `Hooked it! · ${o.hooks} so far`);
    log(`[hook-game] hooked at ${v.toFixed(2)} m/s (${o.hooks} of ${o.tries})`);
  }

  missed() {
    const o = this.on;
    o.phase = 'missed'; o.t = 0; o.tries++;
    this.say(o.bounced ? 'Off the hook' : (o.maxS ?? 0) < this.tipS ? 'Short of the hook' : 'Missed the hook');
    log(`[hook-game] missed (${o.bounced ? 'bounced off' : 'fell short'}: reached ${((o.maxS ?? 0) - this.tipS).toFixed(3)} m from the tip, ${(o.atMax ?? 0).toFixed(3)} m off it)`);
    o.maxS = null;
  }

  next() {
    const o = this.on;
    this.ready();
  }

  play(which, v) {
    if (!this.soundOn() || v < 0.08) return;
    sound.play(this.sounds[which], { volume: Math.min(1, 0.25 + v * 0.45), pitch: 0.95 + random() * 0.1 });
  }

  // the player's hands: the right one holding the ring by its top until it's let go, then down; the left at their side
  pose() {
    const o = this.on, p = this.cm.entities.person, pose = p.hookGame?.pose;
    if (!pose) return;
    const h = p.heading, X = { x: Math.cos(h), z: -Math.sin(h) }, Fw = { x: Math.sin(h), z: Math.cos(h) };
    const R = pose.hands[1];
    if (o.phase === 'ready' || o.phase === 'load') {
      const w = this.world(o.r.u, o.r.s, o.r.y + RING_R + 0.02, _w);
      const dx = w.x - p.position.x, dz = w.z - p.position.z;
      R[0] = dx * X.x + dz * X.z; R[1] = w.y - p.position.y; R[2] = dx * Fw.x + dz * Fw.z;
    } else if (o.phase === 'missed') {
      // reaching out for the ring as it swings back: toward it, as far as an arm goes, easing there
      const w = this.world(o.r.u, o.r.s, o.r.y + RING_R + 0.02, _w), sh = this.shoulder(_s);
      let dx = w.x - sh.x, dy = w.y - sh.y, dz = w.z - sh.z;
      const d = Math.hypot(dx, dy, dz), k = d > 0.62 ? 0.62 / d : 1;
      dx = sh.x + dx * k - p.position.x; dy = sh.y + dy * k - p.position.y; dz = sh.z + dz * k - p.position.z;
      const tx = dx * X.x + dz * X.z, tz = dx * Fw.x + dz * Fw.z, e = Math.min(1, 0.25 + o.t * 1.5) * 0.25;
      R[0] += (tx - R[0]) * e; R[1] += (dy - R[1]) * e; R[2] += (tz - R[2]) * e;
    } else {
      // the follow-through: the hand carried on forward and down a little, then let fall
      const e = Math.min(1, o.t / 0.6);
      const tx = -0.22, ty = 1.0 + (1 - e) * 0.25, tz = 0.18 + (1 - e) * 0.25;
      R[0] += (tx - R[0]) * Math.min(1, 0.15 + e * 0.2); R[1] += (ty - R[1]) * 0.2; R[2] += (tz - R[2]) * 0.2;
    }
  }

  // the player's right shoulder in the world
  shoulder(out) {
    const p = this.cm.entities.person, h = p.heading;
    out.set(p.position.x - Math.cos(h) * 0.2 + Math.sin(h) * 0.03, p.position.y + 1.42, p.position.z + Math.sin(h) * 0.2 + Math.cos(h) * 0.03);
    return out;
  }

  // how far the ring is from the player's right shoulder
  reachOf(r) {
    const w = this.world(r.u, r.s, r.y + RING_R, _w), sh = this.shoulder(_s);
    return Math.hypot(w.x - sh.x, w.y - sh.y, w.z - sh.z);
  }

  // the mouse or a finger plays it too (and not the camera, which is the game's): pressed on the view and dragged down,
  // the ring is drawn back, further the further down; across, the hand moves to the side; let go, and so does the hand
  bindDrag() {
    if (this.unbindDrag) return;
    const canvas = this.cameraSystem.domElement;
    if (!canvas) return;
    let id = null, x = 0, y0 = 0;
    const down = (e) => {
      if (e.target !== canvas || e.button !== 0 || !this.on) return;
      e.stopImmediatePropagation(); e.preventDefault();
      id = e.pointerId; x = e.clientX; y0 = e.clientY;
      canvas.setPointerCapture?.(id);
      const o = this.on;
      if (o.phase === 'ready') { o.phase = 'load'; o.t = 0; o.power = 0; o.drag = true; }
      else if (o.phase === 'hooked' && o.t > 0.4) this.next();
      else if (o.phase === 'missed' && o.t > 0.3) this.next();
    };
    const move = (e) => {
      if (e.pointerId !== id) return;
      e.stopImmediatePropagation(); e.preventDefault();
      const o = this.on, dx = e.clientX - x;
      x = e.clientX;
      if (!o || (o.phase !== 'ready' && o.phase !== 'load')) return;
      // (the hand's whole range across about a third of the view, dragging right moving it to your right; all the
      // way back two fifths of the view's height down)
      o.aim = Math.max(-0.12, Math.min(0.12, o.aim + dx * 0.24 / Math.max(300, innerWidth * 0.33)));
      if (o.drag) o.power = Math.max(0, Math.min(1, (e.clientY - y0) / Math.max(200, innerHeight * 0.4)));
    };
    const up = (e) => {
      if (e.pointerId !== id) return;
      e.stopImmediatePropagation();
      if (canvas.hasPointerCapture?.(id)) canvas.releasePointerCapture(id);
      id = null;
      const o = this.on;
      if (o?.drag && o.phase === 'load') {
        o.drag = false;
        // (barely drawn back is no throw: the ring stays in the hand)
        if (o.power > 0.03) this.release();
        else { o.phase = 'ready'; o.power = 0; this.box.classList.remove('swinging'); }
      }
    };
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('pointermove', move, true);
    for (const t of ['pointerup', 'pointercancel']) window.addEventListener(t, up, true);
    this.unbindDrag = () => {
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('pointermove', move, true);
      for (const t of ['pointerup', 'pointercancel']) window.removeEventListener(t, up, true);
      if (id != null && canvas.hasPointerCapture?.(id)) canvas.releasePointerCapture(id);
      this.unbindDrag = null;
    };
  }

  // the ring and its cord in the world: the cord straight while taut, sagging when the ring is on the hook
  draw(r, onHook) {
    const A = this.world(this.anchor.u, this.anchor.s, this.anchor.y, { x: 0, y: 0, z: 0 });
    const c = this.world(r.u, r.s, r.y, { x: 0, y: 0, z: 0 });
    // the ring's up: toward the anchor (hung from its cord), or straight up on the hook; its face toward the hook
    if (onHook) {
      const o = this.on, sw = o ? Math.sin(o.t * 9) * Math.exp(-o.t * 2.5) * (o.sway || 0) : 0;
      _y.set(this.frame.n.x * sw * 0.3, 1, this.frame.n.z * sw * 0.3).normalize();
    } else _y.set(A.x - c.x, A.y - c.y, A.z - c.z).normalize();
    const yaw = onHook ? 0 : this.on?.yaw || 0, cy = Math.cos(yaw), sy = Math.sin(yaw), F = this.frame;
    _z.set(F.f.x * cy + F.n.x * sy, 0, F.f.z * cy + F.n.z * sy);
    _x.crossVectors(_y, _z).normalize();
    _z.crossVectors(_x, _y);
    _m.makeBasis(_x, _y, _z).setPosition(c.x, c.y, c.z);
    this.ring.matrix.copy(_m);
    this.ring.matrixWorld.copy(_m);
    const top = _top.set(c.x, c.y, c.z).addScaledVector(_y, RING_R + WIRE * 0.6);
    this.knot.matrix.makeTranslation(top.x, top.y, top.z);
    this.knot.matrixWorld.copy(this.knot.matrix);
    // the cord: a gentle bow when it's slack (the ring set on the hook, short of the cord's reach)
    const span = Math.hypot(top.x - A.x, top.y - A.y, top.z - A.z);
    const slack = Math.max(0, this.len - RING_R - span);
    const sag = Math.sqrt(0.375 * span * slack);
    let px = A.x, py = A.y, pz = A.z;
    for (let i = 0; i < SEGS; i++) {
      const t = (i + 1) / SEGS;
      const nx = A.x + (top.x - A.x) * t, nz = A.z + (top.z - A.z) * t, ny = A.y + (top.y - A.y) * t - sag * 4 * t * (1 - t);
      _v.set(nx - px, ny - py, nz - pz);
      const l = _v.length();
      _q.setFromUnitVectors(_up, _v.divideScalar(l || 1));
      _m.compose(_w.set(px, py, pz), _q, _one.set(1, l, 1));
      this.cord.setMatrixAt(i, _m);
      px = nx; py = ny; pz = nz;
    }
    this.cord.instanceMatrix.needsUpdate = true;
  }

  // straight behind the player, a little over their shoulder toward the ring, looking down the swing to the hook
  camera(dt, pos, look) {
    const o = this.on;
    if (!o) return false;
    const close = o.phase === 'hooked' ? Math.min(1, o.t / 0.5) : 0;
    this.world(LINE_U - 0.32 + close * 0.2, -SPAN - 1.9 + close * 3.0, 2.15 - close * 0.5, pos);
    const lookAt = this.world(LINE_U, this.faceS - 0.6 + close * 0.55, HOOK_Y + 0.15 - close * 0.05, { x: 0, y: 0, z: 0 });
    look.set(lookAt.x, lookAt.y, lookAt.z);
    return 4;
  }
}

hot(import.meta).accept();
