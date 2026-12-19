// js/car-tumble.js
// A car in a crash, played out as a rigid body until it's back on its wheels: the player's car (controllers.js), a
// parked car it hits (parked-cars.js) and a car in traffic it wrecks (traffic.js, handed to parked-cars.js). A box of
// its kind's proportions with its centre of mass at its height and its real moments of inertia (TUMBLE_BODY), under
// gravity, its eight corners meeting the ground with a little bounce and the friction of metal on asphalt (the four
// wheels rolling freely along the car while it's upright, gripping across it, and a curb tripping a wheel that slides
// sideways onto it). A hit is an impulse where it landed, at bumper height below the centre of mass: a square hit on
// the nose lifts the tail and slams it down, one on a corner spins the car and can stand it on two wheels, and whatever
// comes of it after (back down, over onto its side or its roof) is the physics'. One left on its side or roof is set
// back on its wheels after a moment.
import * as THREE from 'three/webgpu';

// each kind's body (measured cars, NHTSA's inertia tests): its centre of mass over the ground (h), its bumpers' height
// (b), its width, height and length, and its radii of gyration about its pitch, yaw and roll axes (m): a car's weight
// sits toward its middle, so it turns over more readily than a solid box its size
const TUMBLE_BODY = {
  sedan: { h: 0.55, b: 0.45, size: [1.84, 1.45, 4.8], k: [1.22, 1.3, 0.62] },
  sports: { h: 0.48, b: 0.42, size: [1.9, 1.3, 4.5], k: [1.15, 1.22, 0.6] },
  muscle: { h: 0.52, b: 0.45, size: [1.88, 1.32, 4.85], k: [1.25, 1.32, 0.6] },
  supercar: { h: 0.42, b: 0.38, size: [2.0, 1.15, 4.55], k: [1.12, 1.2, 0.6] },
  roadster: { h: 0.46, b: 0.4, size: [1.74, 1.25, 4.0], k: [1.0, 1.08, 0.55] },
  coupe: { h: 0.54, b: 0.45, size: [1.8, 1.43, 4.24], k: [1.12, 1.18, 0.6] },
  gt: { h: 0.52, b: 0.44, size: [1.92, 1.36, 4.93], k: [1.28, 1.34, 0.62] },
  suv: { h: 0.72, b: 0.55, size: [1.95, 1.8, 4.9], k: [1.28, 1.36, 0.7] },
  pickup: { h: 0.76, b: 0.6, size: [2.0, 1.9, 5.8], k: [1.55, 1.62, 0.72] },
  van: { h: 0.82, b: 0.58, size: [2.0, 2.1, 5.4], k: [1.45, 1.5, 0.76] },
  minivan: { h: 0.66, b: 0.5, size: [1.95, 1.75, 5.1], k: [1.32, 1.4, 0.68] },
  // (the trail buggy: wide on its long arms, its weight low in its floor pan, its cage light: special-vehicles.js)
  buggy: { h: 0.62, b: 0.5, size: [2.3, 1.9, 4.3], k: [1.1, 1.18, 0.66] }
};
const evBody = { ...TUMBLE_BODY.suv, h: 0.6 }, evTruckBody = { ...TUMBLE_BODY.pickup, h: 0.66 };
const tumbleBody = (kind) => TUMBLE_BODY[kind] || (kind === 'evsuv' || kind === 'evhatch' || kind === 'evsedan' ? evBody
  : kind === 'evpickup' || kind === 'wedgetruck' ? evTruckBody : TUMBLE_BODY.sedan);
// how hard a curb holds a wheel sliding sideways onto it: a car whose half-track over the height of its centre of mass
// (its static stability) is less goes over, SUVs, pickups and vans readily, a sedan barely, a sports car never
const TRIP_GRIP = 1.55;
// how hard a struck car's tyres hold the road as it's shoved sideways: a sedan stays up, an SUV, pickup or van can go over
const SHOVE_GRIP = 1.45;
// A crash that changes the player's car's speed by more than this (m/s, about 27 mph) is played out (controllers.js),
// and one that changes a parked car's or one in traffic's by more than this (about 16 mph)
const TUMBLE_DV = 12, OTHER_TUMBLE_DV = 7;
// Switch to the wall rebound model above 40 mph. A launch also needs
// this much speed perpendicular to the wall.
const WALL_LAUNCH_SPEED = 18;

// What a tumbling car sets off around it, set by main.js: `scrape(x, y, z, vx, vy, vz, n)`, sparks where its body (not
// a wheel) slides on the ground faster than SCRAPE_SPEED (wire-sparks.js)
// slam(x, y, z, vx, vz, speed) reports the hardest downward corner strike of a bounce.
const tumbleHooks = { scrape: null, slam: null };
const SCRAPE_SPEED = 4;

const _R = new THREE.Matrix3(), _M = new THREE.Matrix4(), _D = new THREE.Matrix3(), _Rt = new THREE.Matrix3(), _I = new THREE.Matrix3();
// The inverse of the car's inertia, turned as it is now (world axes; unit mass)
function invInertia(q, body) {
  _R.setFromMatrix4(_M.makeRotationFromQuaternion(q));
  const kp = body.k[0], ky = body.k[1], kr = body.k[2];
  _D.set(1 / (kp * kp), 0, 0, 0, 1 / (ky * ky), 0, 0, 0, 1 / (kr * kr));
  _Rt.copy(_R).transpose();
  return _I.multiplyMatrices(_R, _D).multiply(_Rt);
}

// A car of `kind` standing at (x, y, z) on its wheels, heading `yaw` and tilted (pitch, roll) as it's drawn, going
// (vx, vz) and turning `w` (rad/s)
function createTumble(kind, { x, y, z, yaw, pitch = 0, roll = 0, vx = 0, vz = 0, w = 0 }) {
  const body = tumbleBody(kind);
  return {
    body,
    p: new THREE.Vector3(x, y + body.h, z),
    v: new THREE.Vector3(vx, 0, vz),
    q: new THREE.Quaternion().setFromEuler(new THREE.Euler(-pitch, yaw, -roll, 'YXZ')),
    w: new THREE.Vector3(0, w, 0),
    t: 0, still: 0, settle: null, big: false, lift: 0, now: 0, clear: 0, lastSlam: -1, launchSpeed: 0, wallImpact: false
  };
}

// A hit of `dv` (m/s) along (nx, nz) at (hx, hz), at bumper height: the turn it gives about the level axes (its push
// and its yaw are the flat contact's, already in the speeds). Answers the tip it gave (rad/s).
const _r = new THREE.Vector3(), _J = new THREE.Vector3(), _tq = new THREE.Vector3();
// (`atY`: the height it was hit at over the ground, if not its own bumpers': another car's bumpers, struck by them)
// launch = 1 for the struck car, a smaller hop for the car driving underneath it, 0 for a fixed obstacle.
function kickTumble(T, nx, nz, dv, hx, hz, atY = null, launch = 1) {
  _r.set((Number.isFinite(hx) ? hx : T.p.x) - T.p.x, (atY ?? T.body.b) - T.body.h, (Number.isFinite(hz) ? hz : T.p.z) - T.p.z);
  const before = Math.sqrt(T.w.x * T.w.x + T.w.z * T.w.z);
  if (launch && dv > 18) {
    // A low bumper scoops up the near end. The suspension unloads first, then the
    // extra lift grows with the impulse. Bound the vertical speed even head-on.
    const excess = Math.min(42, dv - 18);
    const wedge = Math.min(1, Math.max(0, (T.body.b - (atY ?? T.body.b)) / 0.19));
    // Once the bumper gets underneath, lift and rotation must agree.
    // Blending in the opposite, flat bumper torque digs a tyre into the
    // ground just above the threshold, losing the whole launch.
    const lift = launch * (4.5 + 0.65 * Math.min(1, excess / 1.5) + 4.8 * excess / 42) * (1 + 0.54 * wedge);
    T.v.y = Math.max(T.v.y, lift);
    T.launchSpeed = lift;
    // Keep the far corner moving up at takeoff. Allow 89% of the lift
    // speed for the main rotation and 9% for twist about the other axis.
    // In a side impact that twist acts over the length of the car.
    _f.set(0, 0, 1).applyQuaternion(T.q);
    const along = Math.abs(nx * _f.x + nz * _f.z), across = Math.abs(nx * _f.z - nz * _f.x);
    const halfL = T.body.size[2] / 2 - 0.25, halfW = T.body.size[0] / 2;
    const reach = halfL * along + halfW * across;
    const side = _r.x * nz - _r.z * nx;
    const spin = Math.min(10, lift * 0.89 / Math.max(1, reach));
    const limit = Math.min(spin * 0.22, lift * 0.09 / Math.max(1, halfL * across + halfW * along));
    const twist = Math.max(-limit, Math.min(limit, spin * (side * 0.38 + 0.065)));
    _tq.set(nz * spin + nx * twist, 0, -nx * spin + nz * twist);
    // Fast yaw swings the long end back into the road mid-roll.
    // Limit the tip speed on the launched car. The driver can still skid.
    const yawLimit = launch === 1 ? Math.min(6, lift * 0.65 / halfL) : 6;
    T.w.y = Math.min(yawLimit, Math.max(-yawLimit, T.w.y - twist * 0.75));
  } else {
    _J.set(nx * dv, 0, nz * dv);
    _tq.crossVectors(_r, _J);
    _tq.y = 0;
    _tq.applyMatrix3(invInertia(T.q, T.body));
  }
  T.w.add(_tq);
  return Math.sqrt(T.w.x * T.w.x + T.w.z * T.w.z) - before;
}

// A wall arrests the bumper. The far end comes up, the opposite pitch to a
// car scooping another up. Give the nose room to dive without driving the
// wheels into the road on the first substep. Otherwise the ground impulse
// catapults tall vehicles much higher than low ones at the same speed.
function kickWallTumble(T, nx, nz, speed, hx, hz) {
  _f.set(0, 0, 1).applyQuaternion(T.q);
  const along = Math.abs(nx * _f.x + nz * _f.z), across = Math.abs(nx * _f.z - nz * _f.x);
  const halfL = T.body.size[2] / 2 - 0.25, halfW = T.body.size[0] / 2;
  const reach = halfL * along + halfW * across;
  const lift = 2.5 + 0.1 * Math.min(72, speed - WALL_LAUNCH_SPEED);
  const pitch = Math.min(6, lift * 0.9 / Math.max(1, reach));
  const offset = (hz - T.p.z) * nx - (hx - T.p.x) * nz;
  const limit = lift * 0.09 / Math.max(1, halfL * across + halfW * along);
  const twist = Math.max(-limit, Math.min(limit, offset * pitch * 0.36));
  T.wallImpact = true;
  T.launchSpeed = T.v.y = lift;
  T.w.x = -nz * pitch + nx * twist;
  T.w.z = nx * pitch + nz * twist;
  return pitch;
}

// Moved (dx, dz) by something solid it met (a wall, a car): moved with it, and the speed into it gone
function pushTumble(T, dx, dz) {
  const d = Math.sqrt(dx * dx + dz * dz);
  if (d < 1e-4) return;
  T.p.x += dx; T.p.z += dz;
  const vn = (T.v.x * dx + T.v.z * dz) / d;
  if (vn < 0) { T.v.x -= dx / d * vn * 1.2; T.v.z -= dz / d * vn * 1.2; }
}

// One step, in four substeps: gravity, the corners on the ground (an impulse along the ground's normal and friction
// across it, then pushed out of it), the turn. `ground(x, z)` is the height there, `curb(x, z)` whether a curb's
// sidewalk is. Answers 'moving', 'down' (back on all four wheels and steady: its speeds in T.v and T.w.y go on as a
// car's) or 'righted' (at rest, set straight on its wheels)
const _c = new THREE.Vector3(), _vp = new THREE.Vector3(), _t = new THREE.Vector3(), _d = new THREE.Vector3();
const _f = new THREE.Vector3(), _u = new THREE.Vector3(), _wq = new THREE.Quaternion(), _Y = new THREE.Vector3(0, 1, 0);
// Normal impulse first, then friction. The body slides. An upright wheel
// grips across the car and rolls with just a little drag along it. Reuse the
// corner, directions and torque scratch space through all eight contacts.
function hitGround(T, Iinv, wheel, curb) {
  let normal = 0, forward = 0;
  for (let axis = 0; axis < (wheel ? 3 : 2); axis++) {
    let speed, limit;
    if (axis === 0) {
      _d.set(0, 1, 0);
      speed = -_vp.y * (_vp.y < -2 ? 1.25 : 1);
      limit = Infinity;
    } else if (axis === 1) {
      // Leave the sliding velocity in _vp for scrape sparks.
      _vp.crossVectors(T.w, _r).add(T.v);
      _vp.y = 0;
      if (wheel) {
        forward = _vp.x * _f.x + _vp.z * _f.z;
        _d.set(_vp.x - _f.x * forward, 0, _vp.z - _f.z * forward);
      } else _d.copy(_vp);
      speed = Math.sqrt(_d.x * _d.x + _d.z * _d.z);
      if (speed <= 1e-4) continue;
      _d.multiplyScalar(-1 / speed);
      // A wheel sliding into a curb can trip, as can the rim of a car shoved sideways.
      const grip = !wheel ? 0.55 : speed > 2 && curb?.(_c.x, _c.z) ? TRIP_GRIP
        : speed > 3 && T.shoved && !T.launchSpeed ? SHOVE_GRIP : 0.9;
      limit = grip * normal;
    } else {
      speed = Math.abs(forward);
      if (speed <= 1e-3) continue;
      _d.set(_f.x, 0, _f.z).normalize().multiplyScalar(-Math.sign(forward));
      limit = 0.03 * normal;
    }
    // Both effective mass and angular velocity need I⁻¹ (r × d).
    _t.crossVectors(_r, _d);
    const x = _t.x, y = _t.y, z = _t.z;
    _t.applyMatrix3(Iinv);
    const j = Math.min(limit, speed / (1 + x * _t.x + y * _t.y + z * _t.z));
    T.v.addScaledVector(_d, j);
    T.w.addScaledVector(_t, j);
    if (axis === 0) normal = j;
  }
}
// (`right`: whether one come to rest on its side or roof is set back on its wheels: only the car the player's in; any
// other lies as it fell, 'resting', till it's hit again or the player gets in)
// (`rock`: the player turning the wheels, on its side or roof: held a moment, it's rocked back onto its wheels then,
// not left lying the second and more it would be)
function stepTumble(T, dt, ground, curb, right = true, rock = 0) {
  const B = T.body, W = B.size[0], H = B.size[1], L = B.size[2], CH = B.h;
  T.t += dt;
  if (T.rested) {
    if (!right) return 'resting';
    T.rested = false;
    _f.set(0, 0, 1).applyQuaternion(T.q);
    T.settle = { t: 0, q0: T.q.clone(), q1: new THREE.Quaternion().setFromAxisAngle(_Y, Math.atan2(_f.x, _f.z)), y0: T.p.y, up: 0 };
  }
  if (T.settle) {
    // back onto its wheels: turned the short way to upright about its own heading, set down
    T.settle.t = Math.min(1, T.settle.t + dt / (T.settle.rocked ? 0.65 : 0.9));
    const e = T.settle.t * T.settle.t * (3 - 2 * T.settle.t);
    T.q.slerpQuaternions(T.settle.q0, T.settle.q1, e);
    const floor = ground(T.p.x, T.p.z);
    T.p.y = T.settle.y0 + (floor + CH - T.settle.y0) * e;
    if (T.settle.up < 0.9) {
      // Rock back over the lowest edge. Interpolating height alone buries
      // the doors halfway through righting a car that landed on its roof.
      _u.set(0, 1, 0).applyQuaternion(_wq.copy(T.q).conjugate());
      const support = Math.abs(_u.x) * W / 2 + Math.abs(_u.z) * (L / 2 - 0.25)
        + (_u.y >= 0 ? CH : CH - H) * _u.y;
      T.p.y = Math.max(T.p.y, floor + support);
    }
    T.v.set(0, 0, 0); T.w.set(0, 0, 0);
    return T.settle.t >= 1 ? 'righted' : 'moving';
  }
  const n = 4, h = dt / n, r = _r;
  // A crumpled end drags after landing. Bleed off the spin so a car
  // doesn't keep pirouetting on its nose after a diagonal strike.
  if (T.wallImpact && T.lastSlam >= 0) T.w.multiplyScalar(Math.exp(-0.44 * dt));
  // (the fastest body corner sliding on the ground this step, for its sparks)
  let scrape = 0, sx = 0, sy = 0, sz = 0, svx = 0, svz = 0;
  const canSlam = T.t - T.lastSlam > 0.08;
  let slam = 4, bx = 0, by = 0, bz = 0, bvx = 0, bvz = 0;
  for (let k = 0; k < n; k++) {
    T.v.y -= 9.8 * h;
    T.p.addScaledVector(T.v, h);
    // the turn: q += ½ w q h
    _wq.set(T.w.x * h * 0.5, T.w.y * h * 0.5, T.w.z * h * 0.5, 0).multiply(T.q);
    T.q.set(T.q.x + _wq.x, T.q.y + _wq.y, T.q.z + _wq.z, T.q.w + _wq.w).normalize();
    // Most launch substeps have no ground contact. Only build the inverse
    // inertia tensor and wheel axes when a corner actually takes an impulse.
    let Iinv;
    let lift = 0, deep = 0, clear = Infinity, strike = 0;
    for (let i = 0; i < 8; i++) {
      const cx = i & 4 ? W / 2 : -W / 2, cy = i & 2 ? H - CH : -CH, cz = i & 1 ? L / 2 - 0.25 : 0.25 - L / 2;
      r.set(cx, cy, cz).applyQuaternion(T.q);
      _c.copy(T.p).add(r);
      const g = ground(_c.x, _c.z);
      if (cy < 0) lift = Math.max(lift, _c.y - g);
      clear = Math.min(clear, _c.y - g);
      if (_c.y >= g) continue;
      _vp.crossVectors(T.w, r).add(T.v);
      if (_vp.y < 0) {
        if (!Iinv) {
          Iinv = invInertia(T.q, B);
          _f.set(0, 0, 1).applyQuaternion(T.q);
          _u.set(0, 1, 0).applyQuaternion(T.q);
        }
        strike = Math.max(strike, -_vp.y);
        if (strike > slam) {
          slam = -_vp.y; bx = _c.x; by = g; bz = _c.z; bvx = _vp.x; bvz = _vp.z;
        }
        const wheel = _u.y > 0.7 && cy < 0;
        hitGround(T, Iinv, wheel, curb);
        if (!wheel) {
          const slide = _vp.x * _vp.x + _vp.z * _vp.z;
          if (slide > scrape * scrape) {
            scrape = Math.sqrt(slide); sx = _c.x; sy = g; sz = _c.z; svx = _vp.x; svz = _vp.z;
          }
        }
      }
      deep = Math.max(deep, g - _c.y);
    }
    if (strike && T.launchSpeed) {
      // Lose energy to crumpling once per landing. A second axle hitting
      // during that same bounce still has to respect the rebound limit.
      if (strike > 4 && T.t - T.lastSlam > 0.08) {
        const loss = T.wallImpact ? Math.min(0.32, strike * 0.019) : Math.min(0.22, strike * 0.011);
        T.v.multiplyScalar(1 - loss);
        T.w.multiplyScalar(1 - loss);
        T.lastSlam = T.t;
      }
      if (T.wallImpact && T.lastSlam >= 0 && T.w.lengthSq() > 64) T.w.setLength(8);
      if (T.lastSlam >= 0) T.v.y = Math.min(T.v.y, 0.52 * T.launchSpeed);
    }
    // (out of the ground once, by the deepest corner: each pushing it out on its own sent it up too far)
    T.p.y += deep * 0.8;
    T.lift = Math.max(T.lift, lift);
    T.now = lift; T.clear = clear;
  }
  if (slam > 4 && canSlam) {
    T.lastSlam = T.t;
    tumbleHooks.slam?.(bx, by + 0.04, bz, bvx, bvz, slam);
  }
  if (scrape > SCRAPE_SPEED && tumbleHooks.scrape) tumbleHooks.scrape(sx, sy + 0.03, sz, svx, 0, svz, Math.min(15, 1 + Math.round(scrape * dt * 13)));
  _u.set(0, 1, 0).applyQuaternion(T.q);
  if (!T.big && (T.lift > 0.5 || _u.y < 0.6)) T.big = true;
  // back down on all four wheels and steady, not sliding across: a car again
  _f.set(0, 0, 1).applyQuaternion(T.q);
  if (T.t > 0.3 && _u.y > 0.97 && T.now < 0.04 && T.w.x * T.w.x + T.w.z * T.w.z < 0.35 ** 2) {
    const across = T.v.x * _f.z - T.v.z * _f.x;
    if (across * across < 9 * (_f.x * _f.x + _f.z * _f.z)) return 'down';
  }
  // at rest: still for a moment; set straight off on its wheels, or righted after a while on its side or roof
  const v2 = T.v.x * T.v.x + T.v.y * T.v.y + T.v.z * T.v.z;
  const w2 = T.w.x * T.w.x + T.w.y * T.w.y + T.w.z * T.w.z;
  const still = v2 < 0.16 && w2 < 0.16;
  T.still = still ? T.still + dt : 0;
  T.rock = rock && right && _u.y < 0.6 && v2 < 6.25 && w2 < 4 ? (T.rock || 0) + dt : 0;
  if ((T.still > 0.35 && _u.y > 0.9) || T.still > 1.4 || T.rock > 0.3 || T.t > 12) {
    // (on its side or roof and not to be righted: lying there)
    if (_u.y <= 0.9 && !right) { T.rested = true; T.v.set(0, 0, 0); T.w.set(0, 0, 0); return 'resting'; }
    T.settle = { t: _u.y > 0.9 ? 0.85 : 0, q0: T.q.clone(), q1: new THREE.Quaternion().setFromAxisAngle(_Y, Math.atan2(_f.x, _f.z)), y0: T.p.y, up: _u.y, rocked: T.rock > 0.3 };
  }
  return 'moving';
}

// Project the tilted box onto the two horizontal axes used for wall
// contacts. Keep the usual bumper clearance throughout a rollover.
function tumbleFootprint(T, body) {
  const { size, h } = T.body;
  _wq.copy(T.q).conjugate();
  for (let axis = 0; axis < 2; axis++) {
    if (axis) _u.set(body.sin, 0, body.cos);
    else _u.set(body.cos, 0, -body.sin);
    _u.applyQuaternion(_wq);
    const extent = Math.abs(_u.x) * size[0] / 2 + Math.abs(_u.y) * Math.max(h, size[1] - h)
      + Math.abs(_u.z) * (size[2] / 2 - 0.25);
    if (axis) body.hz = Math.max(body.hz, extent);
    else body.hx = Math.max(body.hx, extent);
  }
  body.extX = Math.abs(body.cos) * body.hx + Math.abs(body.sin) * body.hz;
  body.extZ = Math.abs(body.sin) * body.hx + Math.abs(body.cos) * body.hz;
}

// Where it stands and how it's turned, as a car is drawn: (x, y, z) the ground under it when upright, heading (yaw),
// pitch (nose up) and roll, for the Euler (-pitch, yaw, -roll, 'YXZ')
const _e = new THREE.Euler();
function poseOf(T, out = {}) {
  _e.setFromQuaternion(T.q, 'YXZ');
  out.x = T.p.x; out.y = T.p.y - T.body.h; out.z = T.p.z;
  out.yaw = _e.y; out.pitch = -_e.x; out.roll = -_e.z;
  return out;
}
// The model's matrix: turned about its centre of mass, not the ground under its wheels
const _o = new THREE.Vector3(), _one = new THREE.Vector3(1, 1, 1);
function tumbleMatrix(T, m = new THREE.Matrix4()) {
  _o.set(0, -T.body.h, 0).applyQuaternion(T.q).add(T.p);
  return m.compose(_o, T.q, _one);
}
// Its heading, (sin, cos), from the way its nose points
function headingOf(T) {
  _f.set(0, 0, 1).applyQuaternion(T.q);
  return Math.atan2(_f.x, _f.z);
}

export { tumbleHooks, TUMBLE_DV, OTHER_TUMBLE_DV, WALL_LAUNCH_SPEED, SHOVE_GRIP, TUMBLE_BODY, TRIP_GRIP, tumbleBody, createTumble, kickTumble, kickWallTumble, pushTumble, stepTumble, tumbleFootprint, poseOf, tumbleMatrix, headingOf };
