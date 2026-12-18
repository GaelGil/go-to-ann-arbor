// One path index for planting, the grass patches and the ground under
// nearby feet. Each bucket covers entire 10 m grass patches and also
// includes the six metres of clearance needed by the largest shrubs.
import { staticGrid } from './static-grid.js';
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
  const { cell, start, ids } = staticGrid(CELL, visit => {
    for (let n = 0; n < trails.length; n++) {
      const p = trails[n], r = p[1] / 2 + 6;
      for (let i = 2; i + 3 < p.length; i += 2) {
        const ax = p[i], az = p[i + 1], bx = p[i + 2], bz = p[i + 3];
        if ((bx - ax) ** 2 + (bz - az) ** 2 < .0025) continue;
        visit(Math.min(ax, bx) - r, Math.min(az, bz) - r,
          Math.max(ax, bx) + r, Math.max(az, bz) + r, i * trails.length + n);
      }
    }
  });

  function near(x, z) {
    const c = cell(x, z);
    if (c < 0 || start[c] === start[c + 1]) return empty;
    const found = [];
    // Preserve the original reverse order for grass generation.
    for (let k = start[c + 1] - 1; k >= start[c]; k--) {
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
