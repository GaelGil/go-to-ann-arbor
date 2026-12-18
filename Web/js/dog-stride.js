// Four planted paws. Target and contact positions live in the street's
// coordinates so the body can turn or climb a curb over a stationary paw.
import { Vector3, Quaternion, Matrix4 } from 'three/webgpu';

export const BODY = 0, HEAD = 1, JAW = 2, EAR = 3, TAIL = 5, LEG = 9;
export const EYES = LEG + 4 * 4;
export const PALETTE = EYES + 1, DOG_ROWS = PALETTE * 3 + 5;
const point = (x, y, z) => new Vector3(x, y, z);
const X = point(1, 0, 0), Y = point(0, 1, 0), Z = point(0, 0, 1);
const centre = point(0, .493, 0), nape = point(0, .65, .292), hinge = point(0, .668, .415);
const snap = point(0, .706, .181), eyelid = point(0, .742, .461);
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
    [point(a * .083, .49, -.205), point(a * .091, .297, -.148),
      point(a * .086, .151, -.279), point(a * .085, .038, -.277)];
});
const tail = Array.from({ length: 5 }, (_, i) => point(0, .547, -.266 - i * .103));
const yaw = new Quaternion(), rot = new Quaternion(), delta = new Quaternion();
const a = new Vector3(), b = new Vector3(), v = new Vector3(), w = new Vector3();
const down = new Vector3(), along = new Vector3(), bend = new Vector3();
const upper = new Vector3(), middle = new Vector3(), lower = new Vector3(), end = new Vector3();
const matrix = new Matrix4(), worldPose = new Matrix4(), flap = new Quaternion();

export function dogRig(id) {
  const paws = legs.map(() => ({
    p: new Vector3(), from: new Vector3(), target: new Vector3(),
    swing: false, load: 0, pitch: 0, ground: 0, plant: false,
    print: { paw: true, side: 1, contact: 1 }
  }));
  return { id, x: 0, z: 0, y: 0, yaw: 0, turn: 0, vx: 0, vz: 0, speed: 0, age: 0, phase: 0,
    placed: false, active: false, breed: null, paws, snap: new Vector3(),
    torso: new Matrix4(), head: new Matrix4(), pose: new Float32Array(DOG_ROWS * 4) };
}

// Each transform occupies three rows so a slightly longer rib cage
// and the last few millimetres of reach can use independent scales.
function write(d, i, m) {
  const ride = d.play?.ride;
  const p = d.pose, e = ride ? worldPose.multiplyMatrices(ride.matrix, m).elements : m.elements;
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
  const angle = front && d.play?.ride?.mode === 'kayak' ? 1.36 :
    (front ? .092 : .192) + dz * (front ? 1.92 : 2.43) - f.pitch * .73;
  const ankle = (front ? .071 : .115) * s * Math.min(1,d.breed.leg ?? 1);
  lower.copy(end).addScaledVector(along.copy(Z).applyQuaternion(yaw), -ankle * Math.sin(angle));
  lower.y += ankle * Math.cos(angle);
  const reach = s*(d.breed.leg ?? 1);
  if (front && d.play?.ride?.packed) {
    // The bag supports both elbows. Rest the wrists on its padded lip.
    lower.set(end.x,.365,-.124);
    middle.set(end.x*.91,.225,-.209);
  } else knee(upper, lower, (front ? .204 : .205)*reach, (front ? .196 : .189)*reach, front, middle);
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

// Independent dogs share every bone, coat, paw solver and draw with the
// dogs on walks. Only their root and foot targets are player/sim driven.
// Coordinates are world metres, or passenger-local until write() during a ride.
export function freeStride(d) {
  d.play = {
    base: 0, air: 0, pitch: 0, lean: 0, land: 0, swim: 0, wind: 0, slip: 0, shake: 0,
    sniff: 0, raise: 0, kick: 0, interest: 0, look: 0, up: 0, tilt: 0, grab: 0, bark: 0, wag: 0,
    scramble: 0, gallop: 0, sit: 0, ride: null, size: 1, tension: 0, speed: 0
  };
  return d;
}

// At speed a diagonal trot turns into an asymmetric gallop. The two
// forepaws land in succession, then the two hind paws. Short stance
// time + flight keep the legs within their reach even at full stretch.
function runStride(d, dt, ground, s, close) {
  const r = d.play, speed = d.speed / s, swim = r.swim;
  const blend = 1 - Math.exp(-dt * 13);
  r.gallop += (ease(clamp((speed - 3.15) / 2.6, 0, 1)) * (1-swim) - r.gallop) * blend;
  const gallop = r.gallop, air = r.air;
  const move = Math.min(1, Math.max(speed * 1.47, Math.abs(d.turn), swim, r.scramble));
  const cadence = (1 - swim) * (Math.min(4.5, 1.42 + speed * .69) - gallop * .67 + .86*r.scramble)
    + swim * (1.13 + .245 * Math.min(5, speed));
  d.phase = unit(d.phase + dt * cadence * move * (1 - .8 * air));
  const si = Math.sin(d.yaw), cs = Math.cos(d.yaw);
  const stride = Math.min(.58, speed / cadence * .48) * (1 - .56 * r.scramble);
  const duty = .58 - .15 * move - .245 * gallop;
  d.y = r.base;
  for (let i = 0; i < 4; i++) {
    const f = d.paws[i], front = i < 2, rest = legs[i][3], a = side(i);
    const offset = i === 1 ? .5 - gallop * .37 : i === 2 ? .5 : i === 3 ? -.37 * gallop : 0;
    const t = unit(d.phase + offset);
    const u = clamp((t - duty) / (1 - duty), 0, 1), lift = Math.sin(Math.PI * u);
    let x = rest.x, z = rest.z * d.breed.long + (front ? 0 : .058*r.sit);
    let h = (.077 + .084*gallop) * lift * move, tilt = lift * Math.sin(TAU*u) * .75 * move;
    const range = Math.min(.61, stride + .11 * r.scramble);
    z += (t < duty ? .5 - t / duty : ease(u) - .5) * range;
    if (air > 0) {
      // Reach when launching, fold the forelegs as the hips come over.
      const reach = front ? .32 - r.pitch * .43 : -.24 + .065 * a + .26 * Math.max(0, r.pitch);
      z += (reach - z) * air;
      h += ((front ? .23 : .16) + .028 * a - h) * air;
      tilt += ((front ? .86 : .48) - tilt) * air;
    }
    if (swim > 0) {
      // The root is the waterline. Reach forward on recovery and sweep
      // down and back on the power stroke. Replace the land stride, with
      // opposite fore and hind paws paired even at full swimming speed.
      const stroke = TAU * (d.phase + (i & 1)*.5 + (front ? 0 : .44));
      const pull = Math.sin(stroke), reach = Math.cos(stroke);
      const leg = d.breed.leg ?? 1, power = Math.min(1, speed*.24);
      const depth = (front ? .057 : .11) + leg*(.259 + (.057+.033*power)*pull);
      const sweep = (front ? .022 : -.055) + (.098+.076*power)*reach;
      h += (-depth - h) * swim;
      z += (rest.z*d.breed.long + leg*sweep - z) * swim;
      x += a*.022*(1+pull)*swim;
      tilt += (.41 - .32*pull - tilt)*swim;
    }
    if (!front) {
      const raise = Math.max(0, r.raise * a), kick = i === 2 ? Math.max(r.kick, 0) : Math.max(-r.kick, 0);
      h += .322 * raise + .11 * kick;
      x += a * .224 * raise;
      z -= .045 * raise + .282 * kick;
      tilt += .91 * raise + .75 * kick;
    }
    if (r.sit) {
      x += a * .037 * r.sit;
      z += (front ? .05 : .178) * r.sit;
    }
    const tx = d.x + s * (cs * x + si * z), tz = d.z + s * (cs * z - si * x);
    let y = r.base;
    if (close && !r.ride && !air && !swim) {
      const actual = ground(tx, tz);
      if (Math.abs(actual - y) < .295) y = actual;
    }
    const swing = h > .012 || air > 0 || swim > 0;
    f.plant = !swing && (f.swing || !d.active);
    if (swing || f.swing || !d.active || r.ride || (f.p.x-tx)**2 + (f.p.z-tz)**2 > .008*s*s) {
      f.p.set(tx, y+s*h, tz);
    } else f.p.y = y;
    if (r.ride?.mode) {
      f.p.copy(r.ride.paws[i]);
      if (front && r.ride.packed) tilt += .76;
    } else if (r.ride) {
      if (front) {
        f.p.lerp(r.ride.paws[i], r.ride.out);
        tilt += .44*r.ride.out;
      } else f.p.y += (r.ride.cushion - f.p.y)*r.ride.out;
    }
    f.ground = y;
    f.pitch = tilt;
    f.swing = swing;
    f.load = swing ? 0 : 1;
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
  const r = d.play;
  const stride = Math.sin(gait) * move, bob = Math.cos(2 * gait - .93) * move;
  let roll = -.026 * stride, y = .493 + .011 * bob + .0028 * Math.sin(t * 4.7 + seed);
  let bodyTilt = pitch + .014 * bob;
  if (r) {
    const bound = r.gallop * (1-r.air) * (1-r.swim);
    y += .045 * Math.sin(2*gait-1.4) * bound - .058 * bound - r.swim * (.555 - .009 * stride);
    y -= .165*r.sniff + .092*r.slip + .154*r.sit + .098*r.land;
    bodyTilt += .142*Math.sin(gait)*bound + r.pitch + .497*r.sniff + .235*r.slip - .682*r.sit - .111*r.swim;
    roll += r.lean - .196*r.raise + r.shake*.24*Math.sin(t*32);
    if (r.ride || r.air || r.swim) d.baseline = r.base;
  }
  // Vary standing height without moving planted feet or sinking a
  // short-legged swimmer. The window sill sets its own absolute height.
  if (!r?.ride) y += .389*((d.breed.leg ?? 1)-1)*(1-(r?.swim ?? 0));
  yaw.setFromAxisAngle(Y, d.yaw);
  const q = rot.copy(yaw);
  // A carrier dog leans over one shoulder with its ribs, not just its head.
  if (r?.ride?.packed) q.multiply(delta.setFromAxisAngle(Z, roll));
  q.multiply(delta.setFromAxisAngle(X, bodyTilt));
  if (!r?.ride?.packed) q.multiply(delta.setFromAxisAngle(Z, roll));
  const origin = a.set(d.x, d.baseline + y * s, d.z);
  anchor(d.torso, q, b.set(s*(d.breed.chest ?? 1), s, s * d.breed.long), centre, origin);
  write(d, BODY, d.torso);

  // Anticipate turns with the eyes and head. A resting dog sniffs,
  // flicks an ear and looks around independently of the handler.
  const sniff = r ? r.sniff : (1 - move) * Math.pow(Math.max(0, Math.sin(.83 * t + seed - 1)), 7);
  let glance = .177 * Math.sin(t * 1.8 + seed) * (1 - .72 * move);
  let nod = .079 + .038 * bob + sniff * .39 + .019 * Math.sin(5.46 * t);
  if (r) {
    glance = glance * (1 - r.interest) + r.look + .18 * r.shake * Math.sin(t*30);
    nod += .46*r.sniff + .593*r.slip - .25*r.bark - r.up - .07*r.wind + .48*r.sit - .22*r.swim;
    nod -= r.pitch*.56 + r.gallop*.072*Math.sin(gait);
  } else if (d.hello > 0) {
    const p = d.visitor.position;
    const a = Math.atan2(p.x-d.x,p.z-d.z) - d.yaw;
    glance += clamp(Math.atan2(Math.sin(a),Math.cos(a)),-1,1)*d.hello;
    nod += d.hello*.34;
  }
  q.multiply(delta.setFromAxisAngle(Y, clamp((r ? .2 : .56) * d.turn + glance, -.98, .98)));
  q.multiply(delta.setFromAxisAngle(X, nod));
  if (r) q.multiply(delta.setFromAxisAngle(Z, r.shake*.54*Math.sin(t*32 + .54) - .18*r.slip + r.tilt));
  // Only the neck reaches through the window. Keep the ribs and elbows
  // behind the door while the forepaws hook over the sill.
  a.copy(nape);
  if (r?.ride?.packed) {
    // An upright torso tips the throat back into the ruff. Reach the
    // neck over the rim, leaving room for a panting jaw above the bib.
    q.multiply(delta.setFromAxisAngle(Z,-.88*roll));
    a.x -= .041;
    a.y -= .088;
    a.z += .115;
  } else if (r?.ride && !r.ride.mode) a.z += .117*r.ride.out;
  const width = s*(d.breed.skull ?? 1);
  anchor(d.head, q, b.set(width,s,s), nape, a.applyMatrix4(d.torso));
  write(d, HEAD, d.head);
  // Both eyes close together, fast on the way down and slower
  // opening. Vary the spacing between blinks and phase per dog.
  const cycle = unit(t * .253 + .081 * Math.sin(1.05 * t + seed) + seed + .28);
  const shut = ease(Math.max(0, Math.min(cycle * 57, (.057 - cycle) * 25)));
  // Let the gaze lead a turn very slightly. Both eyes share the
  // offset so the pupils stay aligned even during a quick glance.
  const gaze = clamp(.74*glance+.29*d.turn+.22*Math.sin(t*2.37+seed), -1, 1);
  a.copy(eyelid);
  a.x = .0023*gaze*(1-shut);
  a.applyMatrix4(d.head);
  b.set(width, s * (1 - .978 * shut), s * (1 - .67 * shut));
  write(d, EYES, anchor(matrix, q, b, eyelid, a));
  d.snap.copy(snap).applyMatrix4(d.torso);
  a.copy(hinge).applyMatrix4(d.head);
  let open = (.198 + .143 * move + (.051 + .019*move) * Math.sin(t * 8.77 + seed)) * (1 - sniff);
  if (r) open = Math.max(open + r.bark * .45 + r.wind * (.247 + .071 * Math.sin(t*15)), r.grab*.44);
  else if (d.reply) open += d.reply * .42;
  const jaw = delta.setFromAxisAngle(X, open).premultiply(q);
  write(d, JAW, anchor(matrix, jaw, b.set(width,s,s), hinge, a));
  for (let i = 0; i < 2; i++) {
    const tip = ears[i], f = Math.max(0, Math.sin(2.47 * t + seed + i));
    const flick = f ** 32 * .153 + (d.breed.pointed ? .049 : .166)*bob
      + (r && !d.breed.pointed ? .24*r.gallop*Math.sin(gait*2 - i*.49) : 0);
    a.copy(tip).applyMatrix4(d.head);
    const perk = r ? Math.max(r.interest * .7, r.bark) : (d.reply || 0);
    const wind = r ? r.wind : 0;
    const toss = r ? r.shake*.48*Math.sin(t*32-i*.48) : 0;
    const turn = delta.setFromAxisAngle(Z, side(i) * (flick + (d.breed.pointed ? -.082 : .158) * perk + .23 * wind) + toss);
    if (wind) turn.multiply(flap.setFromAxisAngle(X, (d.breed.pointed ? -.56 : 1.19) * wind * (1 + .214*Math.sin(29*t+i*1.47))));
    turn.premultiply(q);
    write(d, EAR + i, anchor(matrix, turn, b.set(width, s*(d.breed.ear ?? 1), s*(d.breed.fold ?? 1)), tip, a));
  }

  // Propagate a wag along the tail, with a little lag toward the tip.
  upper.copy(tail[0]).applyMatrix4(d.torso);
  const carry = d.breed.carry ?? 0;
  for (let i = 0; i < 4; i++) {
    const wave = Math.sin(t * (6.4 + d.id * .013) + seed - i * .37)
      + (r ? r.wag*.65*Math.sin(16*t - .49*i) + r.shake*.58*Math.sin(t*30 - .47*i) : 0);
    const turn = (.176 + .102 * i) * wave + .09 * Math.sin(.82 * t + seed);
    let lift = r?.ride ? -.16 + .19*Math.sin(t*14) : pitch + carry + (d.breed.curl ?? 0)*i + .112*Math.cos(t*5-.3*i);
    if (r?.swim) lift += (-.12 - lift)*r.swim;
    q.copy(yaw).multiply(delta.setFromAxisAngle(Y, turn)).multiply(delta.setFromAxisAngle(X, lift));
    if (r?.ride?.mode) {
      // Fold around the near hip, inside the carrier or along the mat.
      const arc = r.ride.packed ? .935 - i*.68 : r.ride.transit ? 1.66 + i*.48 : .65 + i*.58;
      end.set(Math.sin(arc),-.13,(r.ride.packed ? 1 : -1)*Math.cos(arc)).multiplyScalar(.082*s).add(upper);
    } else end.set(0, 0, -.103 * s * (d.breed.tail ?? 1)).applyQuaternion(q).add(upper);
    link(d, TAIL + i, tail[i], tail[i + 1], upper, end, s*(d.breed.plume ?? 1));
    upper.copy(end);
  }
  for (let i = 0; i < 4; i++) solveLeg(d, i, s);
}

export function stepDog(d, dt, ox, oz, fx, fz, ground, draw, side, close) {
  dt = clamp(dt, 0, .1);
  if (d.play) d.age += dt;
  else follow(d, dt, ox, oz, fx, fz, side);
  if (!draw) { d.active = false; return; }
  if (!d.active) { d.baseline = NaN; d.settle = 0; }
  const s = d.breed.scale * (d.play ? d.play.size : 1);
  const move = d.play ? runStride(d, dt, ground, s, close) : advance(d, dt, ground, s, close);
  pose(d, dt, s, move);
  if (d.play?.ride) {
    d.head.premultiply(d.play.ride.matrix);
    d.snap.applyMatrix4(d.play.ride.matrix);
  }
}
