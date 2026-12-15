// Four planted paws. Target and contact positions live in the street's
// coordinates so the body can turn or climb a curb over a stationary paw.
import { Vector3, Quaternion, Matrix4 } from 'three/webgpu';

export const BODY = 0, HEAD = 1, JAW = 2, EAR = 3, TAIL = 5, LEG = 9;
export const EYES = LEG + 4 * 4;
export const PALETTE = EYES + 1, DOG_ROWS = PALETTE * 3 + 4;
const point = (x, y, z) => new Vector3(x, y, z);
const X = point(1, 0, 0), Y = point(0, 1, 0), Z = point(0, 0, 1);
const centre = point(0, .493, 0), nape = point(0, .65, .292), hinge = point(0, .668, .415);
const snap = point(0, .706, .181), eyelid = point(0, .742, .451);
const ears = [point(.089, .78, .344), point(-.089, .78, .344)];
const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ease = t => t * t * (3 - 2 * t);
const unit = v => v - Math.floor(v);
const side = i => i & 1 ? -1 : 1;

// Scapula / elbow / wrist and hip / stifle / hock, then paw and toes.
// Forward is +Z, the dog's left is +X. The two knees bend in opposite
// directions. The hind ankle is well above the paw at rest.
export const legs = Array.from({ length: 4 }, (_, i) => {
  const a = side(i);
  return i < 2 ?
    [point(a * .085, .502, .213), point(a * .09, .299, .134),
      point(a * .083, .108, .206), point(a * .082, .038, .218)] :
    [point(a * .083, .49, -.205), point(a * .091, .31, -.089),
      point(a * .086, .174, -.235), point(a * .085, .038, -.219)];
});
const tail = Array.from({ length: 5 }, (_, i) => point(0, .547, -.266 - i * .103));
const yaw = new Quaternion(), rot = new Quaternion(), delta = new Quaternion();
const a = new Vector3(), b = new Vector3(), v = new Vector3(), w = new Vector3();
const down = new Vector3(), along = new Vector3(), bend = new Vector3();
const upper = new Vector3(), middle = new Vector3(), lower = new Vector3(), end = new Vector3();
const matrix = new Matrix4();

export function dogRig(id) {
  const paws = legs.map(() => ({
    p: new Vector3(), from: new Vector3(), target: new Vector3(),
    swing: false, load: 0, pitch: 0, ground: 0
  }));
  return { id, x: 0, z: 0, y: 0, yaw: 0, vx: 0, vz: 0, speed: 0, age: 0, phase: 0,
    placed: false, active: false, breed: null, paws, snap: new Vector3(),
    torso: new Matrix4(), head: new Matrix4(), pose: new Float32Array(DOG_ROWS * 4) };
}

// Each transform occupies three rows so a slightly longer rib cage
// and the last few millimetres of reach can use independent scales.
function write(d, i, m) {
  const p = d.pose, e = m.elements;
  for (let j = 0, k = i * 12; j < 3; j++, k += 4) {
    p[k] = e[j]; p[k + 1] = e[j + 4]; p[k + 2] = e[j + 8]; p[k + 3] = e[j + 12];
  }
}

function anchor(m, q, scale, origin, to) {
  m.compose(to, q, scale);
  v.copy(origin).applyMatrix4(m).sub(to);
  return m.setPosition(w.copy(to).sub(v));
}

// Carry a joint and its local frame from bind space to world space.
// Only length along the bone changes when a step is out of reach.
function link(d, id, start, finish, p, q, width) {
  a.subVectors(finish, start);
  b.subVectors(q, p);
  const length = a.length(), span = b.length();
  a.multiplyScalar(1 / length);
  b.multiplyScalar(1 / Math.max(span, .00001)).applyAxisAngle(Y, -d.yaw);
  rot.copy(yaw).multiply(delta.setFromUnitVectors(a, b));
  matrix.makeRotationFromQuaternion(rot).scale(w.setScalar(width));
  const stretch = span / length - width;
  b.applyQuaternion(yaw).multiplyScalar(stretch);
  const m = matrix.elements;
  for (let j = 0; j < 3; j++) {
    const k = j * 4, r = a.getComponent(j);
    m[k] += r * b.x; m[k + 1] += r * b.y; m[k + 2] += r * b.z;
  }
  matrix.setPosition(v.copy(start).applyMatrix4(matrix).negate().add(p));
  write(d, id, matrix);
}

// Intersect the two joint spheres in the plane of the leg. Keep
// the bend on its original side even when climbing a tall tread.
function knee(p, r, u, l, front, out) {
  down.subVectors(r, p);
  const dist = Math.max(.001, down.length());
  down.multiplyScalar(1 / dist);
  along.copy(Z).applyQuaternion(yaw);
  bend.copy(along).addScaledVector(down, -down.dot(along)).normalize();
  const len = clamp(dist, Math.abs(u - l) + .0001, u + l - .0001);
  const at = (len * len + u * u - l * l) / (2 * len);
  const height = Math.sqrt(Math.max(.00001, u * u - at * at));
  return out.copy(p).addScaledVector(down, dist * at / len).addScaledVector(bend, front ? -height : height);
}

function solveLeg(d, i, s) {
  const f = d.paws[i], rest = legs[i], j = LEG + i * 4;
  const front = i < 2, scale = s * (d.breed.thick || 1);
  upper.copy(rest[0]).applyMatrix4(d.torso);
  end.copy(f.p); end.y += .038 * s;
  const dz = clamp(((end.x - upper.x) * Math.sin(d.yaw) + (end.z - upper.z) * Math.cos(d.yaw)) / s, -.31, .31);
  // The shoulder moves forward with a reaching paw. The pastern
  // rolls off over the toes as it passes behind the hip.
  upper.addScaledVector(along.copy(Z).applyQuaternion(yaw), dz * (front ? .152 : .097) * s);
  const angle = (front ? .092 : .192) + dz * (front ? 1.92 : 2.43) - f.pitch * .73;
  const ankle = (front ? .071 : .137) * s;
  lower.copy(end).addScaledVector(along.copy(Z).applyQuaternion(yaw), -ankle * Math.sin(angle));
  lower.y += ankle * Math.cos(angle);
  knee(upper, lower, (front ? .218 : .215) * s, (front ? .205 : .202) * s, front, middle);
  link(d, j, rest[0], rest[1], upper, middle, scale);
  link(d, j + 1, rest[1], rest[2], middle, lower, scale);
  link(d, j + 2, rest[2], rest[3], lower, end, scale);
  rot.copy(yaw).multiply(delta.setFromAxisAngle(X, f.pitch));
  write(d, j + 3, anchor(matrix, rot, a.setScalar(s), rest[3], end));
}

// The lead is a damped constraint on the chest. Solve the spring
// analytically to keep a skipped frame from throwing a dog backwards.
function follow(d, dt, ox, oz, fx, fz, side) {
  const s = d.breed.scale, out = (side < 0 ? .53 : .68) * Math.max(.8, s) * side;
  const tx = ox + fz * out + fx * .668, tz = oz - fx * out + fz * .668;
  if (!d.placed || (d.x - tx) ** 2 + (d.z - tz) ** 2 > 2.4 ** 2) {
    d.x = tx; d.z = tz; d.vx = d.vz = 0; d.speed = 0;
    d.yaw = Math.atan2(fx, fz); d.placed = true; d.active = false;
  }
  const rate = 6.2, decay = Math.exp(-rate * dt);
  const x = d.x - tx, z = d.z - tz;
  const vx = d.vx + rate * x, vz = d.vz + rate * z;
  d.x = tx + (x + vx * dt) * decay; d.z = tz + (z + vz * dt) * decay;
  d.vx = (d.vx - rate * vx * dt) * decay; d.vz = (d.vz - rate * vz * dt) * decay;
  const speed = Math.hypot(d.vx, d.vz);
  const aim = speed > .19 ? Math.atan2(d.vx, d.vz) : Math.atan2(fx, fz);
  const turn = aim - d.yaw;
  d.turn = clamp(turn - Math.round(turn / TAU) * TAU, -1.8, 1.8);
  d.yaw += d.turn * (1 - Math.exp(-dt * 9));
  d.speed = speed;
  d.age += dt;
}

// A lateral sequence at a walk blends into diagonal pairs at a trot.
// Plant the paw at the exact target sampled in the preceding swing.
// Once planted, leave it in world space until the next lift-off.
function advance(d, dt, ground, s, close) {
  const speed = d.speed / s;
  const trot = ease(clamp((speed - .76) / .78, 0, 1));
  const move = ease(clamp(speed / .47 + Math.abs(d.turn), 0, 1));
  const duty = .643 - .151 * trot;
  const cadence = clamp(speed / (.584 + .213 * trot), 1.21, 4.5);
  if (move > .023 || d.settle > 0) {
    d.phase = unit(d.phase + dt * cadence);
    d.settle = move > .023 ? 1 : Math.max(0, d.settle - dt * cadence);
  }
  const si = Math.sin(d.yaw), c = Math.cos(d.yaw);
  d.y = ground(d.x, d.z);
  for (let i = 0; i < 4; i++) {
    const front = i < 2, f = d.paws[i], rest = legs[i][3];
    const u = unit(d.phase + (i === 1 || i === 2 ? .5 : 0) + (front ? 0 : .22 * (1 - trot)));
    const px = rest.x * s, pz = rest.z * s * d.breed.long;
    const x = d.x + px * c + pz * si, z = d.z - px * si + pz * c;
    const invalid = !d.active || Math.hypot(x - f.p.x, z - f.p.z) > s * .43;
    const t = clamp((u - duty) / (1 - duty), 0, 1);
    const swing = t > 0 && (move > .023 || d.settle > .47 || (f.swing && d.settle > 0));
    if (f.swing && !swing) f.p.copy(f.target);
    if (invalid || swing) {
      if (!f.swing) f.from.copy(f.p);
      const predict = Math.min(.286, ((1 - t) * (1 - duty) + duty * .5) / cadence);
      const tx = invalid ? x : x + d.vx * predict, tz = invalid ? z : z + d.vz * predict;
      let h = close ? ground(tx, tz) : d.y;
      // At an overhang the body follows the bridge before the paws
      // sample its edge. Never extend a leg down to the river bed.
      if (Math.abs(h - d.y) > .32) h = d.y;
      f.target.set(tx, h, tz);
      if (invalid) f.p.copy(f.target);
      if (invalid) f.from.copy(f.p);
    }
    if (swing) {
      f.p.lerpVectors(f.from, f.target, ease(t));
      const lift = Math.sin(Math.PI * t);
      f.p.y += lift * (s * (.027 + .062 * move) + Math.abs(f.target.y - f.from.y) * .52);
      f.pitch = Math.sin(t * TAU) * (.38 + .16 * trot) * move * lift;
      f.ground = f.from.y + (f.target.y - f.from.y) * ease(t);
      f.load = 1 - Math.min(1, lift * 2.7);
    } else {
      f.pitch = 0; f.load = 1; f.ground = f.p.y;
    }
    f.swing = swing;
  }
  d.active = true;
  return move;
}

function pose(d, dt, s, move) {
  const gait = d.phase * TAU, t = d.age, seed = d.id * 5.71;
  const feet = d.paws;
  const fore = (feet[0].ground + feet[1].ground) * .5, aft = (feet[2].ground + feet[3].ground) * .5;
  const pitch = clamp((aft - fore) / (.49 * s), -.31, .31);
  const slope = (fore + aft) * .5;
  d.baseline = !Number.isFinite(d.baseline) ? slope : d.baseline + (slope - d.baseline) * (1 - Math.exp(-dt * 23));
  const stride = Math.sin(gait) * move, bob = Math.cos(2 * gait - .93) * move;
  yaw.setFromAxisAngle(Y, d.yaw);
  const q = rot.copy(yaw).multiply(delta.setFromAxisAngle(X, pitch + .014 * bob));
  q.multiply(delta.setFromAxisAngle(Z, -.026 * stride));
  const y = .493 + .011 * bob + .0028 * Math.sin(t * 4.7 + seed);
  const origin = a.set(d.x, d.baseline + y * s, d.z);
  anchor(d.torso, q, b.set(s, s, s * d.breed.long), centre, origin);
  write(d, BODY, d.torso);

  // Anticipate turns with the eyes and head. A resting dog sniffs,
  // flicks an ear and looks around independently of the handler.
  const sniff = (1 - move) * Math.pow(Math.max(0, Math.sin(.83 * t + seed - 1)), 7);
  const glance = .177 * Math.sin(t * 1.8 + seed) * (1 - .72 * move);
  const nod = .079 + .038 * bob + sniff * .39 + .019 * Math.sin(5.46 * t);
  q.multiply(delta.setFromAxisAngle(Y, clamp(d.turn * .56 + glance, -.66, .66)));
  q.multiply(delta.setFromAxisAngle(X, nod));
  anchor(d.head, q, b.setScalar(s), nape, a.copy(nape).applyMatrix4(d.torso));
  write(d, HEAD, d.head);
  // Both eyes close together, fast on the way down and slower
  // opening. Vary the spacing between blinks and phase per dog.
  const cycle = unit(t * .253 + .081 * Math.sin(1.05 * t + seed) + seed + .28);
  const shut = ease(Math.max(0, Math.min(cycle * 57, (.057 - cycle) * 25)));
  a.copy(eyelid).applyMatrix4(d.head);
  b.set(s, s * (1 - .883 * shut), s * (1 - .41 * shut));
  write(d, EYES, anchor(matrix, q, b, eyelid, a));
  d.snap.copy(snap).applyMatrix4(d.torso);
  a.copy(hinge).applyMatrix4(d.head);
  const open = (.132 + .094 * move + .017 * Math.sin(t * 8.77 + seed)) * (1 - sniff);
  const jaw = delta.setFromAxisAngle(X, open).premultiply(q);
  write(d, JAW, anchor(matrix, jaw, b.setScalar(s), hinge, a));
  for (let i = 0; i < 2; i++) {
    const tip = ears[i], f = Math.max(0, Math.sin(2.47 * t + seed + i));
    const flick = f ** 32 * .179 + (d.breed.pointed ? .049 : .17) * bob;
    a.copy(tip).applyMatrix4(d.head);
    const turn = delta.setFromAxisAngle(Z, side(i) * flick).premultiply(q);
    write(d, EAR + i, anchor(matrix, turn, b.setScalar(s), tip, a));
  }

  // Propagate a wag along the tail, with a little lag toward the tip.
  upper.copy(tail[0]).applyMatrix4(d.torso);
  const carry = d.breed.pointed ? .79 : d.breed.curly ? .69 : .024;
  for (let i = 0; i < 4; i++) {
    const wave = Math.sin(t * (6.4 + d.id * .013) + seed - i * .37);
    const turn = (.176 + .102 * i) * wave + .09 * Math.sin(.82 * t + seed);
    const lift = pitch + carry + (d.breed.pointed ? .22 * i : -.293 * Math.sin(.95 * i)) + .13 * Math.cos(t * 5 - .3 * i);
    q.copy(yaw).multiply(delta.setFromAxisAngle(Y, turn)).multiply(delta.setFromAxisAngle(X, lift));
    end.set(0, 0, -.103 * s * (d.breed.curly ? .81 : 1)).applyQuaternion(q).add(upper);
    link(d, TAIL + i, tail[i], tail[i + 1], upper, end, s);
    upper.copy(end);
  }
  for (let i = 0; i < 4; i++) solveLeg(d, i, s);
}

export function stepDog(d, dt, ox, oz, fx, fz, ground, draw, side, close) {
  dt = clamp(dt, 0, .1);
  follow(d, dt, ox, oz, fx, fz, side);
  if (!draw) { d.active = false; return; }
  if (!d.active) { d.baseline = NaN; d.settle = 0; }
  const s = d.breed.scale;
  const move = advance(d, dt, ground, s, close);
  pose(d, dt, s, move);
}
