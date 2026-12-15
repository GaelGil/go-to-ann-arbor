// The timetable supplies service, not a survey of shelters. Fit a
// small open-front canopy to a clear section of the stop's own block.
// Dimensions are in metres. +z faces passengers out toward the bus.
import { locations } from './shelter-locations.js';

export const ROOF_X = 1.96, ROOF_Z = .91, PAD_X = 1.95, PAD_Z = .964;
export const SIDE = 1.755, REAR = -.677, FRONT = .565, SEAT_X = -.435, SEAT_Z = -.33;
export const HIP = .466;
export const WALK_Y = .194;
const HALF_WALK = 1.055, TONGUE = 1.88, INSET = .26;

export function frame(x, z, y, stop, yaw = Math.atan2(-stop.nx, -stop.nz)) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const point = (u, v) => ({ x: x + c * u + s * v, z: z - s * u + c * v });
  const planes = (a, b) => [[c, -s, a], [-c, s, a], [s, c, b], [-s, -c, b]]
    .map(([nx, nz, h]) => [nx, nz, x * nx + z * nz + h]);
  return { x, z, y, c, s, point, yaw, stop,
    roof: { planes: planes(ROOF_X, ROOF_Z), y0: y - .35, y1: y + 2.83,
      x0: x - 2.2, x1: x + 2.2, z0: z - 2.2, z1: z + 2.2 } };
}

// The concrete links go into the sidewalk layer, which is cut along
// the same terrain triangles as the grass. Keep the same footprint
// for the blades of grass, even outside the current streaming radius.
export const landings = locations.map(([x, z, yaw, depth]) => {
  const s = Math.sin(yaw), c = Math.cos(yaw);
  const world = (u, v) => [x + c * u + s * v, z - s * u + c * v];
  const edge = depth - INSET;
  const walk = depth ? [[-HALF_WALK, edge], [HALF_WALK, edge], [HALF_WALK, TONGUE], [-HALF_WALK, TONGUE]] : [];
  const out = depth ? [[-HALF_WALK, PAD_Z], ...walk.slice(0, 2), [HALF_WALK, PAD_Z]] : [];
  const apron = [[-PAD_X, -PAD_Z], [-PAD_X, PAD_Z], ...out, [PAD_X, PAD_Z], [PAD_X, -PAD_Z]];
  return { apron, world, walk: walk.map(([u, v]) => { const [x, z] = world(u, v); return { x, z }; }) };
});

// This list is deliberately independent of the mutable order and IDs
// in the two timetable feeds. If a stop moves to the other side of a
// street, a tree grows in or a new porch is built, leave the pad out.
function locate(stop, { blockAt, ground, space }, sites, pads) {
  const block = blockAt(stop.x, stop.z);
  if (!block || block.median || block.park > .6) return;
  for (const [x, z, yaw, verge] of pads) {
    const dx = x - stop.x, dz = z - stop.z;
    if (dx * dx + dz * dz > 10.5 ** 2) continue;
    const p = frame(x, z, 0, stop, yaw), { c, s } = p;
    if (stop.nx * s + stop.nz * c > -.98 || dx * s + dz * c > .3) continue;
    if (sites.some(q => (q.x - x) ** 2 + (q.z - z) ** 2 < 18 ** 2)) continue;
    // Space for the roof and bench plus a clear walking line in
    // front and room to use an entrance behind the shelter.
    const open = (u, v, a, b) => {
      const q = p.point(u, v);
      return space.clear(stop, q.x, q.z, a, b, c, s);
    };
    if (!open(0, -.325, 2.455, 1.902) || !open(0, 1.93, 2.018, .912)) continue;
    if (verge && !open(0, verge * .5, 1.18, verge * .5 - .23)) continue;
    if (space.nearCut(x, z, 5.1)) continue;
    let lo = Infinity, hi = -Infinity, ok = true;
    check: for (const u of [-2.1, -1, 0, 1, 2.1]) for (const v of [-1.12, 0, 1.12, 2.8]) {
      const a = p.point(u, v);
      if (blockAt(a.x, a.z) !== block) { ok = false; break check; }
      if (v > 2) continue;
      const h = ground(a.x, a.z);
      lo = Math.min(lo, h);
      hi = Math.max(hi, h);
      if (hi - lo > .092) { ok = false; break check; }
    }
    if (ok) return { ...frame(x, z, hi + .206, stop, yaw), verge };
  }
}

function furnish(p, colliders, seats, reserve) {
  function solid(u, v, hx, hz, y0, y1) {
    const { x, z } = p.point(u, v);
    const ex = Math.abs(p.c) * hx + Math.abs(p.s) * hz, ez = Math.abs(p.s) * hx + Math.abs(p.c) * hz;
    const box = {
      obb: { cx: x, cz: z, cs: p.c, sn: p.s, hx, hz },
      minX: x - ex, maxX: x + ex, minZ: z - ez, maxZ: z + ez, minY: p.y + y0, maxY: p.y + y1, thin: true
    };
    colliders.push(box);
    return box;
  }
  solid(0, REAR, SIDE, .055, 0, 2.36);
  for (const sign of [-1, 1]) solid(sign * SIDE, (FRONT + REAR) * .5, .065, (FRONT - REAR) * .5 + .042, 0, 2.36);
  solid(0, 0, ROOF_X, ROOF_Z, 2.34, 2.83);
  const bench = solid(SEAT_X, SEAT_Z, 1.015, .265, 0, .91);
  // A passenger on the far side of the glass can be closer than
  // someone in front of the bench. Only the open face is an entrance.
  const approach = (x, z) => {
    const dx = x - p.x, dz = z - p.z;
    return Math.abs(p.c * dx - p.s * dz) < SIDE - .08 && p.s * dx + p.c * dz > -.04;
  };
  for (const u of [-.611, 0, .611]) {
    const a = p.point(SEAT_X + u, SEAT_Z);
    seats.push({ ...a, kind: 'bench', yaw: p.yaw, baseY: p.y, y: p.y + HIP, box: bench, covered: true, approach });
  }
  // Route through-traffic around the shelter, leaving its front
  // unobstructed for the player. Use the rotated outline at corners.
  const outer = [p.point(-1.82, REAR), p.point(1.82, REAR), p.point(1.82, FRONT), p.point(-1.82, FRONT)];
  const xs = outer.map(a => a.x), zs = outer.map(a => a.z);
  reserve({ minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs), polygon: { outer, holes: [] } });
}

export function shelterPlan(placed, world, colliders, reserve, pads = locations) {
  const sites = [], seats = [], cells = new Map();
  const key = (x, z) => Math.floor(x / 24) * 100003 + Math.floor(z / 24);
  for (const stop of [...placed].sort((a, b) => b.calls - a.calls)) {
    if (!stop.calls) continue;
    const site = locate(stop, world, sites, pads);
    if (!site) continue;
    sites.push(site);
    furnish(site, colliders, seats, reserve);
    const reach = Math.max(2.3, (site.verge || 0) + .1);
    for (const dx of [-reach, reach]) for (const dz of [-reach, reach]) {
      const k = key(site.x + dx, site.z + dz);
      let row = cells.get(k);
      if (!row) cells.set(k, row = []);
      if (!row.includes(site)) row.push(site);
    }
  }
  function top(x, z) {
    const list = cells.get(key(x, z));
    if (list) for (const p of list) {
      const dx = x - p.x, dz = z - p.z;
      const u = Math.abs(p.c * dx - p.s * dz), v = p.s * dx + p.c * dz;
      if (u <= PAD_X && Math.abs(v) <= PAD_Z) return p.y;
      if (p.verge && u <= HALF_WALK && v >= TONGUE && v <= p.verge - INSET) return world.ground(x, z) + WALK_Y;
    }
    return -Infinity;
  }
  return { sites, seats, top, roofs: sites.map(p => p.roof) };
}
