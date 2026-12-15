import { blockAt, nearestRoads } from './city-config.js';
import { groundHeight } from './terrain.js';
import { polygonBoxOverlaps } from './building-collision.js';
import { curbCutTest } from './yards.js';
import { shelterPlan } from './transit-shelter.js';
import { STAND_GAP } from './rack-layout.js';

function bounds(x, z, r) {
  return { minX: x - r, maxX: x + r, minZ: z - r, maxZ: z + r };
}

// Long bridge rails have huge axis-aligned bounds. Test the four
// actual axes so the whole Maiden Lane sidewalk isn't blocked.
function apart(o, x, z, hx, hz, cs, sn) {
  const dx = x - o.cx, dz = z - o.cz;
  const a = Math.abs(cs * o.cs + sn * o.sn), b = Math.abs(sn * o.cs - cs * o.sn);
  return Math.abs(cs * dx - sn * dz) > hx + o.hx * a + o.hz * b
    || Math.abs(sn * dx + cs * dz) > hz + o.hz * a + o.hx * b
    || Math.abs(o.cs * dx - o.sn * dz) > o.hx + hx * a + hz * b
    || Math.abs(o.sn * dx + o.cs * dz) > o.hz + hz * a + hx * b;
}

// Index only the cells holding bus stops, plus a margin for searching
// along the same curb. Use surveyed trees even where they stream in
// later, and leave space for a bike locked to each stand.
function spaceAt(sites, { colliders = [], posts = [], trees = [], racks }) {
  const cells = new Map(), byStop = new Map(), margin = 22;
  const key = p => Math.floor(p.x / 32) + Math.floor(p.z / 32) * 4096;
  for (const st of sites) {
    const k = key(st);
    if (!cells.has(k)) cells.set(k, []);
    // A fitted pole may have crossed a cell boundary. Keep the
    // original neighbourhood for the shelter search that follows.
    byStop.set(st, cells.get(k));
  }
  function add(c) {
    const i1 = Math.floor((c.maxX + margin) / 32), j1 = Math.floor((c.maxZ + margin) / 32);
    for (let j = Math.floor((c.minZ - margin) / 32); j <= j1; ++j)
      for (let i = Math.floor((c.minX - margin) / 32); i <= i1; ++i) cells.get(i + j * 4096)?.push(c);
  }
  for (const c of colliders) add(c);
  for (const t of trees) add(bounds(t.x, t.z, .83));
  for (const o of posts) add(bounds(o.x, o.z, o.r || .2));
  const list = racks?.racks || [];
  for (let i = 0; i + 4 < list.length; i += 5) {
    const [x, z, yaw, n, dock] = list.slice(i, i + 5);
    const gap = dock ? 1 : STAND_GAP;
    for (let j = 0; j < n; ++j) {
      const u = (j - (n - 1) / 2) * gap;
      add(bounds(x + Math.sin(yaw) * u, z + Math.cos(yaw) * u, dock ? 1.3 : 1));
    }
  }
  // Oriented footprint, with its x axis along the curb. Skip elevated
  // spans and test the actual outlines of buildings in tight corners.
  function clear(st, x, z, hx, hz, cs = st.nz, sn = st.nx) {
    const g = groundHeight(x, z);
    const ex = Math.abs(cs) * hx + Math.abs(sn) * hz, ez = Math.abs(sn) * hx + Math.abs(cs) * hz;
    for (const c of byStop.get(st)) {
      if (x - ex > c.maxX || x + ex < c.minX || z - ez > c.maxZ || z + ez < c.minZ) continue;
      if (g + .19 > c.maxY || g + 3.2 < c.minY) continue;
      if (c.obb && apart(c.obb, x, z, hx, hz, cs, sn)) continue;
      if (c.polygon && !polygonBoxOverlaps(c.polygon, x, z, hx, hz, cs, sn)) continue;
      return false;
    }
    return true;
  }
  return { clear, add, nearCut: curbCutTest() };
}

// Find the nearest location that clears the post, guide case and
// projecting flag. Never slide onto a roadway to clear an obstacle.
function pole(st, space) {
  const { nx, nz } = st, block = blockAt(st.x, st.z);
  const fits = (x, z, tight) => {
    if (blockAt(x, z) !== block) return false;
    const a = x + .25 * nx, b = z + .25 * nz;
    if (!space.clear(st, a, b, tight ? .34 : .64, tight ? .59 : .85)) return false;
    if (block && blockAt(x + nx * .64, z + nz * .64) !== block) return false;
    return block || nearestRoads(x, z, 16).every(p => p.dist >= p.road.w * .5 + .28);
  };
  let best = Infinity, chosen;
  for (const back of [0, .8, 1.6, 2.4]) {
    for (let i = 0; i <= 26; ++i) {
      const d = (i % 2 ? -1 : 1) * Math.ceil(i / 2) * .65;
      const distance = back * 1.5 + Math.abs(d);
      if (distance >= best) break;
      const x = st.x + nx * back + nz * d, z = st.z + nz * back - nx * d;
      if (!fits(x, z)) continue;
      const score = distance + (space.nearCut(x, z, 2.9) ? 7 : 0);
      if (score < best) { best = score; chosen = { x, z }; }
    }
  }
  if (chosen) return chosen;
  // A narrow furnishing strip may be the only available sidewalk.
  // Retain the actual guide and flag clearance even in that case.
  for (let i = 0; i <= 26; ++i) {
    const d = (i % 2 ? -1 : 1) * Math.ceil(i / 2) * .52;
    const x = st.x + nz * d, z = st.z - nx * d;
    if (fits(x, z, true) && !space.nearCut(x, z, 2.2)) return { x, z };
  }
}

export function fitStops(sites, world, network) {
  const space = spaceAt(sites, world), colliders = [], placed = [];
  for (const st of sites) {
    const p = pole(st, space);
    if (!p) continue;
    const { x, z } = p, g = groundHeight(x, z);
    st.x = st.m[12] = x;
    st.m[13] = g - (blockAt(x, z) ? 0 : .15);
    st.z = st.m[14] = z;
    for (const sign of st.signs) { sign.x = x; sign.z = z; }
    const box = { ...bounds(x, z, .116), minY: g - .1, maxY: g + 3.07, thin: true };
    colliders.push(box);
    space.add(bounds(x, z, .63));
    network.addWalkObstacle(box);
    st.placed = true;
    placed.push(st);
  }
  const shelters = shelterPlan(placed, { blockAt, ground: groundHeight, space }, colliders, network.addWalkObstacle);
  return { colliders, placed, ...shelters };
}
