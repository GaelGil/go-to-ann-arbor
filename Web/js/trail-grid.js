// One path index for planting, the grass patches and the ground under
// nearby feet. Each bucket covers entire 10 m grass patches and also
// includes the six metres of clearance needed by the largest shrubs.
import { LIFT, TRAIL_RISE, TRAIL_PULL } from './ground-lifts.js';

const CELL = 20;
const grids = new WeakMap();
const empty = [];
export function pathSegment(p, i, width) {
  const ax = p[i], az = p[i + 1], bx = p[i + 2], bz = p[i + 3];
  const dx = bx - ax, dz = bz - az, half = width / 2, r = half + .2;
  return { ax, az, dx, dz, inv: 1 / (dx * dx + dz * dz || 1), half, r2: r * r,
    x0: Math.min(ax, bx) - r, x1: Math.max(ax, bx) + r,
    z0: Math.min(az, bz) - r, z1: Math.max(az, bz) + r };
}

export function trailGrid(trails = empty) {
  if (grids.has(trails)) return grids.get(trails);
  // Keep one offset per cell and one integer per segment visit.
  // Positions and widths already live in GEO. Only grass generation
  // needs the wider record with the bounds of each strip.
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  function sections(visit) {
    for (let n = 0; n < trails.length; n++) {
      const p = trails[n], r = p[1] / 2 + 6;
      for (let i = 2; i + 3 < p.length; i += 2) {
        const ax = p[i], az = p[i + 1], bx = p[i + 2], bz = p[i + 3];
        if ((bx - ax) ** 2 + (bz - az) ** 2 < .0025) continue;
        visit(Math.floor((Math.min(ax, bx) - r) / CELL), Math.floor((Math.min(az, bz) - r) / CELL),
          Math.floor((Math.max(ax, bx) + r) / CELL), Math.floor((Math.max(az, bz) + r) / CELL), i * trails.length + n);
      }
    }
  }
  sections((a, b, c, d) => {
    x0 = Math.min(x0, a); z0 = Math.min(z0, b);
    x1 = Math.max(x1, c); z1 = Math.max(z1, d);
  });
  const cols = Math.max(0, x1 - x0 + 1), rows = Math.max(0, z1 - z0 + 1);
  const start = new Uint32Array(cols * rows + 1);
  function cell(x, z) {
    const i = Math.floor(x / CELL) - x0, j = Math.floor(z / CELL) - z0;
    return i >= 0 && j >= 0 && i < cols && j < rows ? j * cols + i : -1;
  }
  // Count first, then fill backwards from each bucket's end. The
  // offsets become the starts and the last one stays the total count.
  function fill(ids) {
    sections((a, b, c, d, id) => {
      for (let j = b; j <= d; j++) for (let i = a; i <= c; i++) {
        const k = (j - z0) * cols + i - x0;
        if (ids) ids[--start[k]] = id;
        else start[k]++;
      }
    });
  }
  fill(null);
  for (let i = 1; i < start.length; i++) start[i] += start[i - 1];
  const ids = new Uint32Array(start[start.length - 1]);
  fill(ids);

  function near(x, z) {
    const c = cell(x, z);
    if (c < 0 || start[c] === start[c + 1]) return empty;
    const found = [];
    for (let k = start[c]; k < start[c + 1]; k++) {
      const p = trails[ids[k] % trails.length];
      found.push(pathSegment(p, Math.floor(ids[k] / trails.length), p[1]));
    }
    return found;
  }
  const top = TRAIL_RISE.map((y, i) => LIFT.lawn + y + TRAIL_PULL[i]);
  function sample(x, z, base, planting, hardOnly = false) {
    const c = cell(x, z);
    if (c < 0) return base;
    for (let k = start[c]; k < start[c + 1]; k++) {
      const p = trails[ids[k] % trails.length], i = Math.floor(ids[k] / trails.length);
      if (hardOnly && p[0] === 1) continue;
      // Raised boardwalks and stairs supply their own floor.
      const y = top[p[0]] || 0;
      if (!planting && y <= base) continue;
      const u = x - p[i], v = z - p[i + 1];
      const dx = p[i + 2] - p[i], dz = p[i + 3] - p[i + 1];
      const a = (u * dx + v * dz) / (dx * dx + dz * dz);
      // Ribbons end square. A rounded cap would lift wheels before
      // they reach the curb. The planting margin wraps both ends.
      if (!planting && ((i === 2 && a < 0) || (i + 4 === p.length && a > 1))) continue;
      const t = Math.max(0, Math.min(1, a)), half = p[1] / 2;
      const d2 = (u - t * dx) ** 2 + (v - t * dz) ** 2;
      if (planting) base = Math.min(base, Math.sqrt(d2) - half);
      else if (d2 <= half ** 2) base = y;
    }
    return base;
  }
  const clearance = (x, z) => sample(x, z, 6, true);
  const lift = (x, z, base) => sample(x, z, base, false);
  const hardClearance = (x, z) => sample(x, z, 6, true, true);
  const grid = { near, clearance, hardClearance, lift };
  grids.set(trails, grid);
  return grid;
}
