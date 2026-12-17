// Curb returns, planted and paved refuges and bicycle separators. The contact
// surface and the drawn curb share a plan. A cut through it is open at grade.
import { REFUGES, EXTENSIONS, DIVIDERS } from './street-sites.js';

const GAP = 1.45; // half the clear path
const CELL = 16;
const bucket = (x, z) => Math.floor(x / CELL) * 100003 + Math.floor(z / CELL);
const cells = new Map(), pieces = [], crossings = [];

function axis(id, x, z, angle) {
  const a = angle * Math.PI / 180;
  return { id, x, z, dx: Math.cos(a), dz: Math.sin(a) };
}

function insert(p) {
  pieces.push(p);
  const { x, z, dx, dz, start, end, w } = p;
  const ax = x + dx * start, az = z + dz * start, bx = x + dx * end, bz = z + dz * end;
  const pad = w + 3.5;
  for (let i = Math.floor((Math.min(ax, bx) - pad) / CELL); i <= Math.floor((Math.max(ax, bx) + pad) / CELL); i++) {
    for (let j = Math.floor((Math.min(az, bz) - pad) / CELL); j <= Math.floor((Math.max(az, bz) + pad) / CELL); j++) {
      const key = i * 100003 + j;
      if (cells.has(key)) cells.get(key).push(p);
      else cells.set(key, [p]);
    }
  }
}

function addRun(a, start, end, width, finish, cutStart, cutEnd) {
  const w = width / 2, mount = finish[0] === 'M';
  const r = Math.min(w * .97, (end - start) * .48);
  insert({ ...a, start, end, w, mount, height: finish === 'XY' ? .064 : mount ? .095 : .15, fill: finish[1],
    r0: cutStart ? Math.min(r, .16) : r, r1: cutEnd ? Math.min(r, .16) : r });
}

for (const [id, x, z, angle, before, after, width, finish, lo, hi] of REFUGES) {
  const a = axis(id, x, z, angle);
  if (before) addRun(a, -before, -GAP, width, finish, false, true);
  if (after) addRun(a, GAP, after, width, finish, true, false);
  crossings.push({ ...a, before, after, width, lo, hi });
}

const posts = [], outlines = [];
for (const [id, x, z, angle, length, width, finish, count] of DIVIDERS) {
  const p = { ...axis(id, x, z, angle), separator: true };
  if (finish === 'XP') insert({ ...p, start: -length / 2, end: length / 2, w: width / 2, height: 0, r0: 0, r1: 0 });
  else addRun(p, -length / 2, length / 2, width, finish, false, false);
  for (let k = 0; k < count; k++) {
    const s = (length - .32) * ((k + .5) / count - .5);
    posts.push([x + p.dx * s, z + p.dz * s, finish === 'XY' ? .064 : .005]);
  }
}

// A return tapers into the existing sidewalk at either end. The opening
// follows the pedestrian path, including through the painted extensions.
function taper(p, s) {
  const t = Math.max(0, Math.min(1, (s - p.start) / p.lead, (p.end - s) / p.tail));
  return t * t * (3 - 2 * t);
}
function ramp(p, s) {
  return p.ramp ? Math.min(1, Math.max(0, (1.72 - Math.abs(s)) / .71)) : 0;
}

for (const [id, x, z, angle, before, after, width, finish, count, slot = 0] of EXTENSIONS) {
  const p = { ...axis(id, x, z, angle), start: -before, end: after, w: width, bulb: true,
    height: count ? 0 : .17, fill: finish[1], ramp: finish[0] === 'R',
    lead: Math.min(before - 1.55, 2.45), tail: Math.min(after - 1.55, 2.45) };
  insert(p);
  if (!count) continue;
  const edge = (s) => {
    const d = width * taper(p, s);
    return [x + p.dx * s - p.dz * d, z + p.dz * s + p.dx * d];
  };
  const clear = GAP + .15;
  const n = Math.ceil((before + after) / .38);
  let last = edge(-before);
  for (let i = 1; i <= n; i++) {
    const s = -before + (before + after) * i / n;
    const next = edge(s);
    if (s < slot - GAP || s - (before + after) / n > slot + GAP) outlines.push([...last, ...next, .14]);
    last = next;
  }
  for (let s = -before + 1.4; s < after - 1.2; s += 1.4) {
    const t = s + 1.1;
    if (s < slot + clear && t > slot - clear) continue;
    outlines.push([x + p.dx * s, z + p.dz * s, ...edge(t), .1]);
  }
  // Split the usable length at the actual zebra. At a corner one half
  // often disappears completely. Keep the first post off the curb face.
  const start = -before + .53, end = after - .53;
  const left = Math.max(0, Math.min(slot - clear, end) - start);
  const right = Math.max(0, end - Math.max(start, slot + clear));
  for (let k = 0; k < count; k++) {
    const d = (left + right) * (k + .5) / count;
    const s = d < left ? start + d : end - (left + right - d);
    posts.push([...edge(s), .005]);
  }
}

// Where surveyed concrete segments protect a bike lane, leave their gaps
// open for driveways instead of joining them with a second continuous curb.
function hasSeparator(e, offset) {
  const x = e.sx + e.rx * offset, z = e.sz + e.rz * offset;
  for (let s = 0; s < e.len; s += 8) {
    const near = cells.get(bucket(x + e.dx * s, z + e.dz * s));
    if (!near) continue;
    for (const p of near) {
      if (!p.separator || p.w > .4 || Math.abs(e.dx * p.dx + e.dz * p.dz) < .995) continue;
      if (Math.abs((p.x - x) * e.rx + (p.z - z) * e.rz) > .16) continue;
      const t = (p.x - x) * e.dx + (p.z - z) * e.dz;
      if (t > 0 && t < e.len) return true;
    }
  }
  return false;
}

// Mark the cut-throughs once. A few old map crossings are at the intersection's
// stop bar, several metres from the new mid-block walk. Leave perpendicular legs.
function replacesWalk(e, s) {
  const x = e.sx + e.dx * s, z = e.sz + e.dz * s;
  for (const p of crossings) {
    if (!p.lo || Math.abs(x - p.x) > 19 || Math.abs(z - p.z) > 19 || Math.abs(e.dx * p.dx + e.dz * p.dz) < .94) continue;
    const along = (x - p.x) * p.dx + (z - p.z) * p.dz;
    const across = (z - p.z) * p.dx - (x - p.x) * p.dz;
    if (Math.abs(along) < 10.5 && across > p.lo && across < p.hi) return true;
  }
  return false;
}

// Leave a gap in a painted centre line or buffer, retaining the phase of
// dashed paint past the gap. Only test the lines along the same street.
function clearCrossingPaint(line, cuts) {
  const [[ax, az], [bx, bz]] = line.ends;
  const x = bx - ax, z = bz - az;
  if (Math.abs(x) + Math.abs(z) < .1) return;
  const x0 = Math.min(ax, bx) - 4, x1 = Math.max(ax, bx) + 4;
  const z0 = Math.min(az, bz) - 4, z1 = Math.max(az, bz) + 4;
  for (const p of crossings) {
    if (p.x < x0 || p.x > x1 || p.z < z0 || p.z > z1) continue;
    if (Math.abs(line.e.dx * p.dx + line.e.dz * p.dz) < .94) continue;
    const f = x * p.dx + z * p.dz;
    if (Math.abs(f) < .1) continue;
    const t = ((p.x - ax) * p.dx + (p.z - az) * p.dz) / f;
    if (t < 0 || t > 1) continue;
    const o = (az + z * t - p.z) * p.dx - (ax + x * t - p.x) * p.dz;
    if (p.lo ? o < p.lo || o > p.hi : Math.abs(o) > p.width / 2) continue;
    const d = 1.48 / Math.abs(f);
    cuts.push([Math.max(0, t - d), Math.min(1, t + d)]);
  }
  if (cuts.length > 1) cuts.sort((a, b) => a[0] - b[0]);
}

// Signed inset from the two ends and the rolled corners. Small pads also
// reserve room for parked cars and for the bases of flexible posts.
function inset(p, x, z) {
  const s = (x - p.x) * p.dx + (z - p.z) * p.dz;
  const lateral = (z - p.z) * p.dx - (x - p.x) * p.dz;
  if (p.bulb) return Math.min(s - p.start, p.end - s, lateral + .16, p.w * taper(p, s) - lateral);
  const d = Math.abs(lateral);
  const left = s - p.start, right = p.end - s, side = p.w - d;
  const r = left < right ? p.r0 : p.r1, tip = Math.min(left, right);
  return tip < r && side < r ? r - Math.hypot(r - tip, r - side) : Math.min(tip, side);
}

function occupied(x, z, pad) {
  const near = cells.get(bucket(x, z));
  if (!near) return false;
  for (const p of near) if (inset(p, x, z) > -pad) return true;
  return false;
}

// For a wheel strike use the full rise of the bevel, independent of
// how far the tyre reached into it on the first frame.
function rise(x, z, strike = false) {
  const near = cells.get(bucket(x, z));
  if (!near) return 0;
  let h = 0;
  for (const p of near) {
    const d = inset(p, x, z);
    if (d <= 0 || !p.height) continue;
    if (p.bulb) {
      const s = (x - p.x) * p.dx + (z - p.z) * p.dz;
      const cross = (z - p.z) * p.dx - (x - p.x) * p.dz;
      h = Math.max(h, p.height - .148 * ramp(p, s) * Math.max(0, cross / p.w));
    } else h = Math.max(h, p.height * (strike ? 1 : Math.min(1, d / (p.mount ? .16 : .045))));
  }
  return h;
}

const streetEdges = {
  crossings, outlines, replacesWalk, clearCrossingPaint, hasSeparator, rise, occupied,
  keepOut: (x, z) => occupied(x, z, 3.25)
};

export { streetEdges, pieces, crossings, posts, inset, taper, ramp, GAP };
