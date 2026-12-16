// Local +z faces out from the bench, +x is the sitter's left. Plan
// the short approach once. Each contact stays put until that foot lifts.
// Advancing the same contacts backwards also supports F mid-turn.
import { MathUtils } from 'three/webgpu';

const { lerp, smoothstep } = MathUtils;
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const lowerTime = .68;

// Leave room for the toes when turning the lifted foot across the
// planted one. Work in the frame bisecting their two directions.
function clearance(u, v, angle, planted, index) {
  const half = wrap(angle - planted.a) * .5, yaw = planted.a + half;
  const side = index ? -1 : 1;
  const turn = side * Math.sin(half);
  const span = side * (Math.cos(yaw) * (u - planted.u) - Math.sin(yaw) * (v - planted.v));
  return Math.max(0, .125 + Math.max(.072 * turn, -.31 * turn) - span) * side;
}

export function benchMove(cm, p, st, from = st.from) {
  const { seat, hipY } = st;
  if (seat.kind !== 'bench' || !st.footOffsets || !p.rig || !seat.box?.obb ||
      globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return null;
  const c = Math.cos(seat.yaw), s = Math.sin(seat.yaw);
  const point = (u, v) => ({ x: seat.x + c * u + s * v, z: seat.z - s * u + c * v });
  const x = from.x - seat.x, z = from.z - seat.z;
  const across = c * x - s * z, front = s * x + c * z;
  const first = { u: across, v: front, a: wrap(from.heading - seat.yaw) };
  const reach = Math.min(.5, .2 + hipY * .62) - .03;
  const end = { u: 0, v: reach, a: 0 };
  const routes = [];
  if (front > .39 && (front > .66 || Math.abs(across) < .48)) routes.push([end]);
  else if (!seat.covered) {
    // Approach the front around a free armrest. Leave room for the
    // swinging foot at the corner, even from the centre of the back.
    const b = seat.box.obb;
    const centre = (b.cx - seat.x) * c - (b.cz - seat.z) * s;
    const side = across > centre ? 1 : -1;
    for (const sign of [side, -side]) {
      const u = centre + sign * (b.hx + .58), path = [];
      // To use the other end from alongside an armrest, go round
      // the back first. A diagonal here cuts through the seat.
      if (front > -.71 && sign !== side) path.push({ u: centre + side * (b.hx + .58), v: -.76, a: Math.PI });
      if (front < -.34 || sign !== side) path.push({ u, v: -.76, a: Math.atan2(u - across, -.76 - front) });
      path.push({ u, v: .85, a: 0 }, end);
      routes.push(path);
    }
  }
  const valid = route => {
    let a = from;
    for (const node of route) {
      const b = point(node.u, node.v);
      b.y = cm.personFloor(b.x, b.z, true);
      if (Math.abs(b.y - a.y) > .27 || !cm.clearAccess(a, b.x, b.y, b.z, seat.box, true)) return false;
      a = b;
    }
    return true;
  };
  const path = routes.find(valid);
  if (!path) return null;
  // Travel along a long edge before turning. Otherwise a broadside
  // approach puts the feet a stride apart in the middle of the pivot.
  const route = [];
  let prev = first;
  for (const b of path) {
    const du = b.u - prev.u, dv = b.v - prev.v;
    const dir = Math.atan2(du, dv), length = Math.hypot(du, dv);
    if (length > .5) {
      if (Math.abs(wrap(dir - prev.a)) > 1.04) route.push({ u: prev.u, v: prev.v, a: dir });
      if (Math.abs(wrap(b.a - dir)) > .83) route.push({ u: b.u - du * (.35 / length), v: b.v - dv * (.35 / length), a: dir });
    }
    route.push(b);
    prev = b;
  }

  const sole = (node, i, last = false) => {
    const d = (i ? -1 : 1) * (last ? .13 : node === first ? .074 : .092);
    const u = node.u + Math.cos(node.a) * d, v = node.v - Math.sin(node.a) * d;
    const a = point(u, v);
    const y = last ? seat.baseY + st.footOffsets[i] : cm.personFloor(a.x, a.z, true);
    return { u, v, y, a: node.a + (node === first ? (i ? -.08 : .08) : 0) };
  };
  let a = first, index = wrap(route[0].a - first.a) < 0 ? 1 : 0;
  const feet = [sole(first, 0), sole(first, 1)], steps = [];
  let time = 0;
  for (const b of route) {
    const angle = wrap(b.a - a.a), distance = Math.hypot(b.u - a.u, b.v - a.v);
    const n = Math.max(1, Math.ceil(distance / .385), Math.ceil(Math.abs(angle) / .93));
    // The last two contacts are the same two soles that will stay
    // planted as the knees bend and the hips move down and back.
    let stop = n + (b === end ? 1 : 0);
    for (let j = 1; j <= stop; j++) {
      const t = Math.min(1, j / n);
      const at = { u: lerp(a.u, b.u, t), v: lerp(a.v, b.v, t), a: a.a + angle * t };
      const dest = sole(at, index, b === end && j >= n), src = feet[index];
      const fixed = feet[1 - index], shift = clearance(dest.u, dest.v, dest.a, fixed, index);
      if (shift) {
        const yaw = fixed.a + wrap(dest.a - fixed.a) * .5;
        dest.u += Math.cos(yaw) * shift;
        dest.v -= Math.sin(yaw) * shift;
        const pos = point(dest.u, dest.v);
        dest.y = cm.personFloor(pos.x, pos.z, true);
        if (b === end && j === n) stop++;
      }
      if (Math.abs(dest.y - src.y) > .25) return null;
      const span = Math.hypot(dest.u - src.u, dest.v - src.v);
      const dt = Math.min(.37, .124 + span * .15 + Math.abs(wrap(src.a - dest.a)) * .025);
      steps.push({ from: src, to: dest, start: time, dt, index, planted: feet[1 - index], lift: .052 + .042 * span });
      feet[index] = dest;
      index = 1 - index;
      time += dt;
    }
    a = b;
  }
  const pose = { hip: [0, 0, 0], shoulder: [0, 0, 0], hand: [0, 0, 0], foot: [0, .07, 0],
    ankles: [[0, 0, 0], [0, 0, 0]], footTurns: [0, 0], hands: [[0, 0, 0], [0, 0, 0]], footOffsets: st.footOffsets,
    contacts: [1, 1] };
  return { steps, pose, c, s, t: 0, walk: time, duration: time + lowerTime, leaving: false, seated: 0,
    x: from.x, z: from.z, from };
}

// Once seated, stand up facing the view. Only retrace the approach
// if the way ahead is blocked or F was pressed during the approach.
export function rise(cm, p, st) {
  const m = st.motion, { x, z, yaw } = st.seat;
  if (m.leaving || m.t < m.walk) {
    m.leaving = !m.leaving;
    m.quick = m.jump = false;
    return;
  }
  const at = { x: x + .87 * m.s, z: z + .87 * m.c, heading: yaw };
  at.y = cm.personFloor(at.x, at.z, true);
  const out = (cm.canStandAt(at) && benchMove(cm, p, st, at)) || m;
  out.t = out.walk + (m.t - m.walk);
  out.leaving = true;
  st.motion = out;
  benchPose(p, st, 0);
}

// Both feet are targets in the same world frame. Solve the pelvis
// between them, then convert to the local frame expected by PersonRig.
export function benchPose(p, st, dt) {
  const { motion: m, seat, hipY } = st;
  m.t = MathUtils.clamp(m.t + (m.leaving ? -dt : dt), 0, m.duration);
  const steps = m.steps, o = m.pose;
  let j = 0;
  while (j + 1 < steps.length && steps[j + 1].start <= m.t) j++;
  const { from, to, planted, index, start, dt: length, lift } = steps[j];
  const t = Math.min(1, (m.t - start) / length), w = smoothstep(t, 0, 1);
  m.planted = t <= .12 || t >= .88;
  const h = Math.sin(Math.PI * t) ** 2;
  const angle = from.a + w * wrap(to.a - from.a);
  const arch = (index ? -1 : 1) * .058 * h;
  let u = lerp(from.u, to.u, w) + Math.cos(angle) * arch;
  let v = lerp(from.v, to.v, w) - Math.sin(angle) * arch;
  const y = lerp(from.y, to.y, w), soleY = y + (lift + Math.abs(to.y - from.y) * .7) * h;
  const mid = planted.a + wrap(angle - planted.a) * .5;
  const shift = clearance(u, v, angle, planted, index);
  u += Math.cos(mid) * shift;
  v -= Math.sin(mid) * shift;
  // Let the torso keep turning through consecutive footfalls.
  const turn = wrap(to.a - from.a);
  const blend = j && j + 1 < steps.length ? .76 : 0;
  const yaw = mid + (t - w) * turn * .5 * blend;
  const cs = Math.cos(yaw), sn = Math.sin(yaw);
  const lower = (m.t - m.walk) / lowerTime;
  const sit = m.seated = smoothstep(lower, 0, .93);
  const weight = .5 - .09 * h;
  const x = lerp(planted.u, u, weight), z = lerp(planted.v, v, weight);
  const ground = lerp(lerp(planted.y, y, weight), seat.baseY, sit);
  const push = Math.sin(Math.PI * smoothstep(lower, -.11, .96));
  const cz = z * (1 - sit);
  m.x = seat.x + m.c * x + m.s * cz;
  m.z = seat.z - m.s * x + m.c * cz;
  p.position.set(m.x, ground, m.z);
  p.heading = seat.yaw + yaw;
  const spread = Math.hypot(u - planted.u, v - planted.v);
  const height = p.rig.standingHeight(0) - .068 - .15 * spread ** 2 - Math.abs(planted.y - y) * .5;
  const hip = o.hip[1] = lerp(height, hipY, sit);
  o.hip[2] = -.02 - .02 * sit;
  o.shoulder[1] = hip + .52;
  o.shoulder[2] = o.hip[2] + lerp(.035, -.06, sit) + .32 * push;
  for (let i = 0; i < 2; i++) {
    const step = index === i;
    const du = (step ? u : planted.u) - x, dv = (step ? v : planted.v) - cz;
    const ankle = o.ankles[i];
    ankle[0] = cs * du - sn * dv;
    ankle[1] = (step ? soleY : planted.y) + .08 - ground;
    ankle[2] = sn * du + cs * dv;
    o.footTurns[i] = wrap((step ? angle : planted.a) - yaw);
    o.contacts[i] = step ? 1 - smoothstep(h, 0, .12) : 1;
    const hand = o.hands[i];
    hand[0] = (i ? -1 : 1) * lerp(.212, .16, sit);
    hand[1] = hip + lerp(-.096, .13, sit) + .04 * push;
    hand[2] = lerp(.042 - ankle[2] * .54, .25, sit) + .3 * push;
  }
}
