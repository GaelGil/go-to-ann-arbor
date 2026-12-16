// A vehicle meets the bole at bumper height, above the flared roots.
// Keep the planted position and trunk size shared with the tree model.
export const trunkRadius = tree => tree.kind === 'utility' ? tree.trunk : Math.max(.045, tree.trunk * 1.06);
export const hasShaft = item => item?.kind === 'tree' || item?.kind === 'utility' ||
  item?.kind === 'goalpost' || item?.kind === 'hoop' || item?.kind === 'cycleKiosk';

// Speed in m/s for a 1500 kg car. Keep saplings breakable. Once the
// trunk is a handspan in radius, a much harder impact is needed.
export function treeGive(r) {
  const stout = Math.max(0, r - .14);
  return 8.5 * (Math.max(.06, r) / .2) ** 1.5 * (1 + 8 * stout);
}

// Closest point on the car's rounded rectangle in axle coordinates.
// The normal points from the trunk to the car, as for a wall hit.
export function trunkContact(tree, x, z, body, contact) {
  const { sin, cos, hx, hz } = body;
  const corner = Math.min(.16, hx * .25, hz * .25);
  const w = hx - corner, l = hz - corner;
  // Contact walks along the leaning trunk at bumper height. The
  // section grows wider as it tilts. Keep big trees solid at the root.
  const slide = tree.log?.slide || 0;
  const dx = x - tree.x - (slide ? slide * tree.dx : 0), dz = z - tree.z - (slide ? slide * tree.dz : 0);
  const reach = hx + hz + trunkRadius(tree) + Math.abs(body.centerZ || 0);
  if (Math.abs(dx) > reach || Math.abs(dz) > reach) return false;
  const a = dx * cos - dz * sin, b = dx * sin + dz * cos + (body.centerZ || 0);
  const r = trunkRadius(tree) + corner;
  let u = a - Math.max(-w, Math.min(w, a));
  let v = b - Math.max(-l, Math.min(l, b));
  const d2 = u * u + v * v;
  if (d2 >= r * r) return false;
  if (!contact) return true;
  if (d2 > 1e-14) {
    const d = Math.sqrt(d2);
    u /= d; v /= d;
    contact.depth = r - d;
  } else if (w - Math.abs(a) <= l - Math.abs(b)) {
    u = a < 0 ? -1 : 1;
    contact.depth = r + w - Math.abs(a);
  } else {
    v = b < 0 ? -1 : 1;
    contact.depth = r + l - Math.abs(b);
  }
  contact.nx = u * cos + v * sin;
  contact.nz = v * cos - u * sin;
  return true;
}

// Only small trunks can pass under a car. Fit the timber to the
// terrain along the direction of fall, including the tree's own
// lean. A steep bank or ledge can leave it propped too high to cross.
export function fallingLog(tree, floor) {
  if (tree.fall) return tree.fall();
  if (tree.trunk > .17) return null;
  const stem = tree.stem?.();
  if (!stem?.length) return null;
  if (tree.kind === 'utility') return fitPole(tree, stem, floor);
  const { x, z, dx, dz, g } = tree;
  const base = floor(x, z) + .32 * tree.trunk;
  let sum = 0, len2 = 0;
  for (const p of stem) {
    const s = p.y - g;
    if (s < .36) continue;
    const along = (p.x - x) * dx + (p.z - z) * dz;
    const y = floor(p.x + dx * (s - along), p.z + dz * (s - along));
    sum += s * (y + .78 * p.r - base + along);
    len2 += s * s;
  }
  const slope = sum / Math.max(.25, len2);
  if (Math.abs(slope) > .32) return null;
  return Object.assign(timberSpan(stem), { rest: Math.PI / 2 - Math.atan(slope), rise: base - g, slope });
}

// The pole is a straight, rigid beam. A least-squares fit through a
// curb buries part of it. Balance on two supports straddling the
// centre, choosing the pair that holds the centre highest.
function fitPole(pole, stem, floor) {
  const { x, z, dx, dz, g, yaw } = pole;
  const arm = pole.arm(), half = arm[0].distanceTo(arm[1]) / 2;
  const at = arm[0].y - g, centre = (stem.at(-1).y - g) * .5;
  const samples = stem.map(p => ({ s: p.y - g, r: p.r }));
  const bar = { s: at };
  samples.push(bar);
  let sine = 0, base, tilt;
  for (let pass = 0; pass < 2; pass++) {
    const run = Math.sqrt(1 - sine * sine);
    const top = (s, w) => floor(x + dx * s * run + dz * w, z + dz * s * run - dx * w);
    for (const p of samples) if (p !== bar) p.h = top(p.s, 0) + p.r - .018;
    const a = top(at, -half), b = top(at, half);
    tilt = Math.max(-.24, Math.min(.24, (b - a) / (2 * half * run)));
    bar.h = (a + b) * .5 + arm[0].r;
    let highest = -Infinity;
    for (const l of samples) if (l.s < centre) {
      for (const r of samples) if (r.s > centre) {
        const grade = (r.h - l.h) / (r.s - l.s);
        const h = l.h + grade * (centre - l.s);
        if (h > highest) {
          highest = h;
          sine = grade;
          base = l.h - l.s * grade;
        }
      }
    }
    if (Math.abs(sine) > .32) return null;
  }
  // Roll the nearer end of the crossarm onto the high side of the
  // verge. Either end can lead, so turn at most a quarter revolution.
  const delta = Math.atan2(dx, dz) - yaw;
  const twist = Math.atan(Math.tan(delta + Math.asin(tilt)));
  // A road cut or a bridge abutment can prop the pole up well
  // above the tyres. Keep it solid like a large tree in that case.
  const propped = samples.some(p => base + p.s * sine - p.h > .37);
  return Object.assign(timberSpan(stem), { rest: Math.acos(sine), rise: (base - g) / (1 - sine * sine),
    twist, arm: timberSpan(arm), propped });
}

function timberSpan(stem) {
  return { stem, points: stem.map(p => Object.assign(p.clone(), { r: p.r })), slide: 0, clear: false };
}

function poseSpan(span, turn) {
  for (let i = 0; i < span.points.length; i++) span.points[i].copy(span.stem[i]).applyMatrix4(turn);
}

// The roots and wheels use the very same transform as the rendered
// trunk. Once the bumper clears, only the tyres and underbody bear on it.
export function poseLog(tree, turn) {
  const log = tree.log;
  poseSpan(log, turn);
  if (log.arm) poseSpan(log.arm, turn);
  if (log.propped) return;
  const a = Math.min(1.3, tree.angle);
  log.slide = Math.max(0, .36 * Math.tan(a) - tree.trunk * (1 / Math.cos(a) - 1));
  if (tree.angle >= Math.min(1.3, tree.rest - .08)) log.clear = true;
  if (log.arm && (tree.bounced || tree.landed)) {
    log.arm.clear = true;
    log.arm.slide = 1;
  }
}

// While the wood is tipping, a bumper can follow it but cannot
// outrun it. Remove only the excess normal velocity so a glancing
// strike still slides sideways. This also works when reversing.
export function followTrunk(car, body, tree, contact) {
  const { nx, nz, depth } = contact;
  car.position.x += nx * depth;
  car.position.z += nz * depth;
  const { sin, cos } = body;
  const vx = car.speed * sin + (car.vx || 0), vz = car.speed * cos + (car.vz || 0);
  const allowed = tree.log && !tree.log.propped ? Math.max(0, -.36 * tree.spin * (nx * tree.dx + nz * tree.dz)) : 0;
  const take = -(vx * nx + vz * nz) - allowed;
  if (take <= 0) return;
  const x = vx + take * nx, z = vz + take * nz;
  car.speed = x * sin + z * cos;
  car.vx = x - sin * car.speed;
  car.vz = z - cos * car.speed;
}

// Roll a tyre of radius R over the tapered spans. Test the circle in
// its direction of travel and just the width of the tread across it.
// A sphere here lifts the car even when the wood runs between the tyres.
function support(log, x, z, sn, cs, R, width, floor) {
  let lift = 0;
  const path = log.points;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i];
    const u = (a.x - x) * sn + (a.z - z) * cs, v = (a.x - x) * cs - (a.z - z) * sn;
    const du = (b.x - a.x) * sn + (b.z - a.z) * cs, dv = (b.x - a.x) * cs - (b.z - a.z) * sn;
    // Closest point in the tyre footprint, including the end caps.
    const ratio = ((R + a.r) / (width + a.r)) ** 2;
    const t = Math.max(0, Math.min(1, -(u * du + v * dv * ratio) / (du * du + dv * dv * ratio + 1e-10)));
    const r = a.r + t * (b.r - a.r), edge = Math.max(0, Math.abs(v + dv * t) - width);
    if (edge >= r) continue;
    const radius = R + Math.sqrt(r * r - edge * edge);
    const d2 = radius * radius - (u + du * t) ** 2;
    if (d2 <= 0) continue;
    const h = a.y + (b.y - a.y) * t + Math.sqrt(d2) - R - floor;
    lift = Math.max(lift, h * Math.min(1, (r - edge) / .046));
  }
  return Math.min(lift, .38);
}

// Add each actual wheel contact to the sampled road plane. Short
// underbody rollers hold up the bumper on a tipping trunk and let a
// car straddle low wood without inventing a tyre hit.
export function rideLogs(car, set, logs) {
  const { x, z } = car.position, sn = Math.sin(car.heading), cs = Math.cos(car.heading);
  const h = set.ground, r = set.radius, half = car.boxL || 2.18;
  const roadFront = (h[0] + h[1]) * .5, roadBack = (h[2] + h[3]) * .5;
  let mask = 0, nose = 0, tail = 0;
  for (const log of logs) {
    if (!log.clear && log.slide < .06) continue;
    // The heel of the root can reach the tread a moment before
    // the leading edge of the bumper clears the leaning trunk.
    if (log.slide > .22) {
      for (let i = 0; i < 4; i++) {
        const w = i % 2 ? set.x : -set.x, l = i < 2 ? set.z : -set.z;
        const rise = support(log, x + cs * w + sn * l, z - sn * w + cs * l, sn, cs, r, r * .32, h[i])
          * Math.min(1, (log.slide - .22) / .44);
        h[i] += rise;
        if (rise > .012) mask |= 1 << i;
      }
    }
    // Check the skid plate from each bumper to the centre of the
    // chassis. Unload it as soon as the wheels have taken the weight.
    for (let j = -2; j <= 2; j++) {
      const l = half * j * .5 + set.centerZ;
      const floor = roadBack + (roadFront - roadBack) * (.5 + l / (2 * set.z));
      const rise = support(log, x + sn * l, z + cs * l, sn, cs, .55, car.boxW * .83, floor);
      if (j >= 0) nose = Math.max(nose, rise);
      if (j <= 0) tail = Math.max(tail, rise);
    }
  }
  const clearance = r * .58;
  nose = Math.max(0, Math.min(.185, nose - clearance - ((h[0] + h[1]) * .5 - roadFront)));
  tail = Math.max(0, Math.min(.185, tail - clearance - ((h[2] + h[3]) * .5 - roadBack)));
  car.plateLift = (nose + tail) * .5;
  car.platePitch = (nose - tail) / (2 * half);
  const struck = mask & ~car.logMask;
  car.logMask = mask;
  return struck;
}
