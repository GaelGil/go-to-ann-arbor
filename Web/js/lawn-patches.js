// Short grass on the same parcels as the lawn mesh. This is a geometric
// mask, including interior rings. It's independent of where the viewer is
// looking, so a tree lawn stays put on the other side of the street.
import { pathSegment, trailGrid } from './trail-grid.js';

export const PATCH = 10; // divides the 500 m yard squares exactly
const CELL = 50;
const key = (x, z) => Math.floor(x / CELL) * 100000 + Math.floor(z / CELL);

export function yardBounds(rings) {
  const p = rings[0];
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < p.length; i += 2) {
    x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]);
    z0 = Math.min(z0, p[i + 1]); z1 = Math.max(z1, p[i + 1]);
  }
  return { rings, x0, x1, z0, z1 };
}

// Surfaces laid over a yard separately from its driveways and walks.
export function lawnExclusions(geo, golf, courts = [], pavilions = []) {
  const map = new Map();
  function add(o) {
    for (let cx = Math.floor(o.x0 / CELL); cx <= Math.floor(o.x1 / CELL); cx++) {
      for (let cz = Math.floor(o.z0 / CELL); cz <= Math.floor(o.z1 / CELL); cz++) {
        const k = cx * 100000 + cz;
        if (!map.has(k)) map.set(k, []);
        map.get(k).push(o);
      }
    }
  }
  const grid = trailGrid(geo.trails);
  for (const p of geo.parking) add(yardBounds(p));
  for (const p of pavilions) add(yardBounds([p.apron.flatMap(([u, v]) => p.world(u, v))]));
  for (const [p, bridge] of geo.rail?.tracks || []) {
    if (!bridge) for (let i = 0; i + 3 < p.length; i += 2) add(pathSegment(p, i, 3.6));
  }
  for (const [ring] of geo.playgrounds || []) add(yardBounds([ring]));
  if (golf) {
    for (const p of golf.paths) for (let i = 0; i + 3 < p.length; i += 2) add(pathSegment(p, i, 2.4));
    for (const set of [golf.tees, golf.greens, golf.bunkers, golf.fairways]) for (const p of set) add(yardBounds(p));
  }
  for (let i = 0; i < courts.length; i += 6) {
    const x = courts[i + 1], z = courts[i + 2], ux = Math.cos(courts[i + 3]), uz = Math.sin(courts[i + 3]);
    const a = courts[i + 4] / 2 + 0.2, b = courts[i + 5] / 2 + 0.2;
    const ring = [];
    for (const [u, v] of [[a, b], [-a, b], [-a, -b], [a, -b]]) ring.push(x + ux * u - uz * v, z + uz * u + ux * v);
    add(yardBounds([ring]));
  }
  return (x, z) => {
    const extra = map.get(key(x, z)), paths = grid.near(x, z);
    return extra ? extra.concat(paths) : paths;
  };
}

// The locations of many blades share a row. Intersect each outline just
// once with that row, even on a large green with thousands of corners.
function spans(out, row, x, z, hits, on) {
  if (z < row.z0 || z > row.z1) return;
  if (!row.rings) {
    for (let i = 0; i < out.length; i++) {
      if (!out[i] || x[i] < row.x0 || x[i] > row.x1) continue;
      const dx = x[i] - row.ax, dz = z - row.az;
      const t = Math.max(0, Math.min(1, (dx * row.dx + dz * row.dz) * row.inv));
      if ((dx - row.dx * t) ** 2 + (dz - row.dz * t) ** 2 <= row.r2) out[i] = 0;
    }
    return;
  }
  hits.length = 0;
  for (const p of row.rings) {
    for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
      const a = p[i + 1], b = p[j + 1];
      if ((a > z) !== (b > z)) hits.push(p[i] + (p[j] - p[i]) * ((z - a) / (b - a)));
    }
  }
  if (!hits.length) return;
  hits.sort((a, b) => a - b);
  for (let i = 0, j = 0; i < out.length; i++) {
    while (j < hits.length && hits[j] <= x[i]) j++;
    if (j & 1) out[i] = on;
  }
}

// Write only the roots, four floats apiece. Their height is relative to
// the actual terrain under each tuft. Return the number of instances.
export function plantPatch(roots, count, x0, z0, yard, exclude, height) {
  const near = (p) => p.x0 < x0 + PATCH && p.x1 > x0 && p.z0 < z0 + PATCH && p.z1 > z0;
  const lawns = yard.lawns.filter(near);
  if (!lawns.length) return 0;
  const paved = yard.paved.filter(near).concat(exclude.filter(near));
  const x = new Float32Array(count), on = new Uint8Array(count), hits = [];
  let seed = Math.imul(x0, 2654435761) ^ Math.imul(z0, 1597334677) ^ 3317;
  const random = () => ((seed = Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const size = PATCH / count;
  let n = 0;
  for (let r = 0; r < count; r++) {
    const z = Math.fround(z0 + size * (r + 0.05 + random() * 0.9));
    for (let i = 0; i < count; i++) x[i] = x0 + size * (i + 0.05 + random() * 0.9);
    on.fill(0);
    for (const p of lawns) spans(on, p, x, z, hits, 1);
    for (const p of paved) spans(on, p, x, z, hits, 0);
    for (let i = 0; i < count; i++) {
      const rand = random(), h = random();
      if (!on[i]) continue;
      // Patches of long and close-cut turf, with more light getting
      // through where the grass is shorter.
      const thick = Math.sin(2.7 * x[i] + 1.1 * z) * Math.sin(1.6 * z - 0.8 * x[i]);
      if (rand < 0.18 - 0.21 * thick) continue;
      const y = height(x[i], z);
      if (!Number.isFinite(y)) continue;
      roots[n++] = x[i];
      roots[n++] = y;
      roots[n++] = z;
      roots[n++] = (0.62 + 0.63 * h) * (1 + 0.28 * thick);
    }
  }
  return n / 4;
}
