import { GEO } from './world-geodata.js';
import { ACTIVE_WORLD, worldHas } from './world-pack.js';
import { CITY } from './world-city-data.js';

// Geometry and lookup code is shared. A package supplies only its own local
// data through CITY, so this module contains no city-specific coordinates.
const HAS_AUTHORED_CONTENT = CITY.authored === true;
const {
  roundabouts: ROUNDABOUTS = [],
  historicDistrictAt = () => null,
  neighborhoodAt = () => null,
  fitParkingLot = () => {},
  accessLanes: ACCESS_LANES = [],
  championTrees: CHAMPION_TREES = [],
  golfHoles: GOLF_HOLES = [],
  dogParks: DOG_PARKS = [],
  sledHills: SLED_HILLS = [],
  golfCourses: GOLF_COURSES = [],
  trailNetwork = {},
  areas: CITY_AREAS = [],
  landmarkDefinitions: CITY_LANDMARKS = [],
  landmarkPoints: CITY_LANDMARK_POINTS = {},
  extraLandmarks: CITY_EXTRA_LANDMARKS = [],
  golfShortNames: GOLF_SHORT = {},
  hikes: CITY_HIKES = [],
  localNeighborhoods: LOCAL_NAMES = {},
  signalTiming: CITY_SIGNAL_TIMING
} = CITY;
const B2B_NAME = trailNetwork.name || '';
const onB2B = trailNetwork.contains || (() => false);
const B2B_PLACES = trailNetwork.places || [];

const toPts = (flat) => {
  const out = [];
  for (let i = 0; i < flat.length; i += 2) out.push({ x: flat[i], z: flat[i + 1] });
  return out;
};
const CUT_Z = GEO.frame.cutZ;
const FAR = 1e6; // somewhere nothing is

// No numbered street grid here: a street "number" falls back to a spacing from downtown, so older code that asks
// still gets a number rather than an error
const streetZ = (n) => (42 - n) * 80;
const ALL_AVENUES = [];
const avenueX = () => FAR;
const AVENUES = [];
const STREETS = [];
const ALL_STREETS = [];

// No big park drawn on its own: its bounds are far away, so every "inside the park" test is false
const BIG_PARK_BOUNDS = { minX: FAR, maxX: FAR + 1, minZ: FAR, maxZ: FAR + 1 };

// Lamp: a point inside a ring [{x, z}] (even-odd)
const inRingXZ = (ring, x, z) => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j];
    if ((a.z > z) !== (b.z > z) && x < (b.x - a.x) * (z - a.z) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
};
// Lamp: the freeways' carriageways (motorway and trunk, cls 0) and their ramps (the links, cls 5, joined to one through
// other links) as straight pieces with their half width: [ax, az, bx, bz, half], and in 100 m cells for freewayAt
let RAMP_PIECES = [];
const FREEWAY_PIECES = (() => {
  const RG = GEO.roadGraph, N = RG.nodes, out = [];
  const freeway = RG.links.map((l) => l[7] === 0);
  const at = new Map();
  RG.links.forEach((l, i) => { for (const n of [l[0], l[1]]) { if (!at.has(n)) at.set(n, []); at.get(n).push(i); } });
  const queue = RG.links.map((_, i) => i).filter((i) => freeway[i]);
  while (queue.length) {
    const l = RG.links[queue.pop()];
    for (const n of [l[0], l[1]]) for (const j of at.get(n)) if (!freeway[j] && RG.links[j][7] === 5) { freeway[j] = true; queue.push(j); }
  }
  // (Lamp: and, apart, the other ramps' pieces, for the patches below: one whose freeway lies past the map's data)
  RAMP_PIECES = [];
  RG.links.forEach(([a, b, , w, , , inner, cls], i) => {
    if (!freeway[i] && cls !== 5) return;
    const pts = [N[a * 2], N[a * 2 + 1], ...inner, N[b * 2], N[b * 2 + 1]];
    for (let k = 0; k + 3 < pts.length; k += 2) (freeway[i] ? out : RAMP_PIECES).push([pts[k], pts[k + 1], pts[k + 2], pts[k + 3], w / 2]);
  });
  return out;
})();
const FREEWAY_CELL = 100;
const freewayCells = new Map();
for (const piece of FREEWAY_PIECES) {
  const [ax, az, bx, bz, hw] = piece, r = hw + 10;
  for (let i = Math.floor((Math.min(ax, bx) - r) / FREEWAY_CELL); i <= Math.floor((Math.max(ax, bx) + r) / FREEWAY_CELL); i++) {
    for (let j = Math.floor((Math.min(az, bz) - r) / FREEWAY_CELL); j <= Math.floor((Math.max(az, bz) + r) / FREEWAY_CELL); j++) {
      const k = i * 65536 + j;
      if (!freewayCells.has(k)) freewayCells.set(k, []);
      freewayCells.get(k).push(piece);
    }
  }
}
// Lamp: whether (x, z) is on a freeway's carriageway or a ramp, or within `margin` m of its edge (up to 10)
function freewayAt(x, z, margin = 0) {
  for (const [ax, az, bx, bz, hw] of freewayCells.get(Math.floor(x / FREEWAY_CELL) * 65536 + Math.floor(z / FREEWAY_CELL)) || []) {
    const ex = bx - ax, ez = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1)));
    if (Math.hypot(ax + ex * t - x, az + ez * t - z) < hw + margin) return true;
  }
  return false;
}
// Lamp: the freeways' stretches the town's edge cuts across though they run on in town. Where the city's limits (and
// the 120 m round them) only graze a freeway, the edge's outline cut a notch across its carriageway (US-23's
// northbound lanes by Geddes Rd: a wedge of the countryside over the road, and an edge the car stopped at as at the
// end of the world). Each piece of carriageway (10 m at most) with any of its width or shoulder outside the outline is
// taken into town as a quad over its lanes and 4 m of shoulder each side, [{x, z} x 4] with its bounds: a freeway
// that grazes out of town for longer (US-23's northbound lanes by the Washtenaw cloverleaf, 190 m of them, where the car
// stopped dead) and one leaving town, out to the end of its ways in the map's data. They're paved as the town's road
// deck (city-grid.js), in town for inTown, and the countryside is kept under them (outskirts.js).
const EDGE_PATCH_SHOULDER = 4;
function freewayEdgePatches(inEdge) {
  const out = [];
  for (const [ax, az, bx, bz, hw, ramp] of [...FREEWAY_PIECES, ...RAMP_PIECES.map((p) => [...p, true])]) {
    const L = Math.hypot(bx - ax, bz - az);
    if (L < 0.5) continue;
    const dx = (bx - ax) / L, dz = (bz - az) / L, r = hw + EDGE_PATCH_SHOULDER, n = Math.ceil(L / 10);
    for (let k = 0; k < n; k++) {
      const s0 = L * k / n, s1 = L * (k + 1) / n, sm = (s0 + s1) / 2;
      const mx = ax + dx * sm, mz = az + dz * sm;
      // (a piece in the town's grid squares well inside the outline is left alone)
      let cut = false;
      for (const s of [s0, sm, s1]) {
        for (const o of [-r, 0, r]) {
          const x = ax + dx * s - dz * o, z = az + dz * s + dx * o, m = townMaskAt(x, z);
          if (m === 0 || (m === 2 && !inEdge(x, z))) cut = true;
        }
      }
      if (!cut) continue;
      // (a ramp that isn't a freeway's in the map's data only where it's out of town altogether, at the data's end)
      if (ramp && [s0, sm, s1].some((s) => inEdge(ax + dx * s, az + dz * s))) continue;
      // 1 m more at each end, so the quads overlap where they meet
      const e0 = s0 - 1, e1 = s1 + 1;
      const pts = [
        { x: ax + dx * e0 + dz * r, z: az + dz * e0 - dx * r }, { x: ax + dx * e1 + dz * r, z: az + dz * e1 - dx * r },
        { x: ax + dx * e1 - dz * r, z: az + dz * e1 + dx * r }, { x: ax + dx * e0 - dz * r, z: az + dz * e0 + dx * r }
      ];
      out.push({ pts, minX: Math.min(...pts.map((p) => p.x)), maxX: Math.max(...pts.map((p) => p.x)),
        minZ: Math.min(...pts.map((p) => p.z)), maxZ: Math.max(...pts.map((p) => p.z)) });
    }
  }
  return out;
}

// The detailed area's edge (the city's limits and a margin round them): the "shore" tests find land everywhere inside it
const TOWN_EDGE = toPts(GEO.edge);
const TOWN_BOUNDS = (() => {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const p of TOWN_EDGE) {
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z);
  }
  return { minX, maxX, minZ, maxZ, sidewalkHeight: 0.22, waterLevel: -2.2 };
})();
// Inside the detailed area's edge (the city's limits and a margin round them): a 25 m grid of the outline, answered at once
const TOWN_CELL = 25;
const townMask = (() => {
  const B = TOWN_BOUNDS, cols = Math.ceil((B.maxX - B.minX) / TOWN_CELL) + 1, rows = Math.ceil((B.maxZ - B.minZ) / TOWN_CELL) + 1;
  const mask = new Uint8Array(cols * rows);
  // each row's crossings of the outline, filled between pairs (even-odd)
  for (let r = 0; r < rows; r++) {
    const z = B.minZ + (r + 0.5) * TOWN_CELL, xs = [];
    for (let i = 0, j = TOWN_EDGE.length - 1; i < TOWN_EDGE.length; j = i++) {
      const a = TOWN_EDGE[i], b = TOWN_EDGE[j];
      if ((a.z > z) !== (b.z > z)) xs.push(a.x + (z - a.z) / (b.z - a.z) * (b.x - a.x));
    }
    xs.sort((u, v) => u - v);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const c0 = Math.max(0, Math.ceil((xs[k] - B.minX) / TOWN_CELL - 0.5)), c1 = Math.min(cols - 1, Math.floor((xs[k + 1] - B.minX) / TOWN_CELL - 0.5));
      for (let c = c0; c <= c1; c++) mask[r * cols + c] = 1;
    }
  }
  return { mask, cols, rows };
})();
// Lamp: and the cells the outline passes through (or next to) asked of the outline itself, so a freeway's lanes by the
// edge aren't cut off by the grid's 25 m squares (the edge's own 25 m cells are 2)
{
  const { mask, cols, rows } = townMask;
  const near = new Uint8Array(cols * rows);
  for (let i = 0, j = TOWN_EDGE.length - 1; i < TOWN_EDGE.length; j = i++) {
    const a = TOWN_EDGE[i], b = TOWN_EDGE[j], L = Math.hypot(b.x - a.x, b.z - a.z), n = Math.max(1, Math.ceil(L / 5));
    for (let k = 0; k <= n; k++) {
      const x = a.x + (b.x - a.x) * k / n, z = a.z + (b.z - a.z) * k / n;
      const c = Math.floor((x - TOWN_BOUNDS.minX) / TOWN_CELL), r = Math.floor((z - TOWN_BOUNDS.minZ) / TOWN_CELL);
      for (let rr = r - 1; rr <= r + 1; rr++) for (let cc = c - 1; cc <= c + 1; cc++) if (rr >= 0 && cc >= 0 && rr < rows && cc < cols) near[rr * cols + cc] = 1;
    }
  }
  for (let k = 0; k < mask.length; k++) if (near[k]) mask[k] = 2;
}
// (Lamp: the outline itself, asked through its edges in each 25 m row)
const edgeRows = (() => {
  const rows = new Map();
  for (let i = 0, j = TOWN_EDGE.length - 1; i < TOWN_EDGE.length; j = i++) {
    const a = TOWN_EDGE[i], b = TOWN_EDGE[j];
    for (let r = Math.floor((Math.min(a.z, b.z) - TOWN_BOUNDS.minZ) / TOWN_CELL); r <= Math.floor((Math.max(a.z, b.z) - TOWN_BOUNDS.minZ) / TOWN_CELL); r++) {
      if (!rows.has(r)) rows.set(r, []);
      rows.get(r).push(a, b);
    }
  }
  return rows;
})();
function inEdge(x, z) {
  const list = edgeRows.get(Math.floor((z - TOWN_BOUNDS.minZ) / TOWN_CELL));
  if (!list) return false;
  let inside = false;
  for (let k = 0; k < list.length; k += 2) {
    const a = list[k], b = list[k + 1];
    if ((a.z > z) !== (b.z > z) && x < (b.x - a.x) * (z - a.z) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}
function townMaskAt(x, z) {
  const c = Math.floor((x - TOWN_BOUNDS.minX) / TOWN_CELL), r = Math.floor((z - TOWN_BOUNDS.minZ) / TOWN_CELL);
  return c < 0 || r < 0 || c >= townMask.cols || r >= townMask.rows ? 0 : townMask.mask[r * townMask.cols + c];
}
const TOWN_EDGE_PATCHES = freewayEdgePatches(inEdge);
// (Lamp: in 100 m cells, for inTown)
const patchCells = new Map();
for (const q of TOWN_EDGE_PATCHES) {
  for (let i = Math.floor(q.minX / FREEWAY_CELL); i <= Math.floor(q.maxX / FREEWAY_CELL); i++) {
    for (let j = Math.floor(q.minZ / FREEWAY_CELL); j <= Math.floor(q.maxZ / FREEWAY_CELL); j++) {
      const k = i * 65536 + j;
      if (!patchCells.has(k)) patchCells.set(k, []);
      patchCells.get(k).push(q);
    }
  }
}
function inTown(x, z) {
  const c = Math.floor((x - TOWN_BOUNDS.minX) / TOWN_CELL), r = Math.floor((z - TOWN_BOUNDS.minZ) / TOWN_CELL);
  const m = c < 0 || r < 0 || c >= townMask.cols || r >= townMask.rows ? 0 : townMask.mask[r * townMask.cols + c];
  if (m === 1) return true;
  if (m === 2 && inEdge(x, z)) return true;
  for (const q of patchCells.get(Math.floor(x / FREEWAY_CELL) * 65536 + Math.floor(z / FREEWAY_CELL)) || []) {
    if (x >= q.minX && x <= q.maxX && z >= q.minZ && z <= q.maxZ && inRingXZ(q.pts, x, z)) return true;
  }
  return false;
}
// The active city's official limits, as the map draws them (each outline and island)
const CITY_LIMITS = (GEO.limits || []).map(toPts);
// The middle of town (downtown, campus, Kerrytown, the Old West Side, the big parks), drawn at full detail; the outer
// neighborhoods beyond it get simpler houses and fewer props
const CORE_BOUNDS = (() => {
  const pts = GEO.core ? toPts(GEO.core) : TOWN_EDGE;
  return { minX: Math.min(...pts.map((p) => p.x)), maxX: Math.max(...pts.map((p) => p.x)), minZ: Math.min(...pts.map((p) => p.z)), maxZ: Math.max(...pts.map((p) => p.z)) };
})();
const inCore = (x, z) => x >= CORE_BOUNDS.minX && x <= CORE_BOUNDS.maxX && z >= CORE_BOUNDS.minZ && z <= CORE_BOUNDS.maxZ;

const townSides = Object.freeze({ westX: TOWN_BOUNDS.minX, eastX: TOWN_BOUNDS.maxX });
function getTownBoundsAtZ() {
  return townSides;
}

// Water: the Huron River, its ponds (Argo, Barton, Geddes) and the lakes, as polygons with holes [[outer, ...holes]]
const WATER_POLYGONS = GEO.water.map((rings) => rings.map(toPts));
// Surface parking lots (drawn as asphalt on the lawns)
const PARKING_LOTS = GEO.parking.map((rings) => rings.map(toPts));
const baker = PARKING_LOTS.find(([ring]) => pointInPoly(ring, -10, 425));
if (HAS_AUTHORED_CONTENT && baker) fitParkingLot(baker[0]);
// Access lanes share the lots' pavement. Keep them free of parking
// stripes, parked cars, trailers and piles from the snowplows.
export const PARKING_PAVING = PARKING_LOTS.concat((worldHas('airport') ? ACCESS_LANES : []).map(rings => rings.map(toPts)));

// No piers or suspension bridges unless the active city supplies them.
const WATERFRONT_PIERS = [];
const SUSPENSION_BRIDGES = [];

// Named roads (the real centreline of each OpenStreetMap way) — maps, labels & lookups
// (a freeway known only by its OpenStreetMap refs, 'US 23;M 14', is shown as 'US-23 / M-14'; `raw` keeps the refs)
const REF = /^(?:BUS )?(?:US|M|I) \d+(?: BL| BUS)?$/;
const refName = (name) => {
  const parts = name.split(';');
  if (!parts.every((p) => REF.test(p))) return name;
  return parts.map((p) => p.replace(/(US|M|I) (\d+)/, '$1-$2')).join(' / ');
};
const ROADS = GEO.roads.map(([name, w, dir, lanes, hw, flat]) => ({ name: refName(name), raw: name, w, dir, lanes, highway: !!hw, pts: toPts(flat) }));

// Nearest-road index (labels, sidewalk tests): uniform grid of road segments
const ROAD_CELL = 64;
const ROAD_GRID = new Map();
for (const r of ROADS) {
  for (let i = 0; i + 1 < r.pts.length; i++) {
    const a = r.pts[i];
    const b = r.pts[i + 1];
    const seg = { r, ax: a.x, az: a.z, bx: b.x, bz: b.z };
    const ix0 = Math.floor(Math.min(a.x, b.x) / ROAD_CELL), ix1 = Math.floor(Math.max(a.x, b.x) / ROAD_CELL);
    const iz0 = Math.floor(Math.min(a.z, b.z) / ROAD_CELL), iz1 = Math.floor(Math.max(a.z, b.z) / ROAD_CELL);
    for (let ix = ix0; ix <= ix1; ix++) for (let iz = iz0; iz <= iz1; iz++) {
      const k = ix * 100000 + iz;
      if (!ROAD_GRID.has(k)) ROAD_GRID.set(k, []);
      ROAD_GRID.get(k).push(seg);
    }
  }
}
/** Nearest roads to (x, z) within `radius`: [{ road, dist }] sorted by distance (one entry per road name) */
function nearestRoads(x, z, radius = 60) {
  const best = new Map();
  const ix0 = Math.floor((x - radius) / ROAD_CELL), ix1 = Math.floor((x + radius) / ROAD_CELL);
  const iz0 = Math.floor((z - radius) / ROAD_CELL), iz1 = Math.floor((z + radius) / ROAD_CELL);
  for (let ix = ix0; ix <= ix1; ix++) for (let iz = iz0; iz <= iz1; iz++) {
    const list = ROAD_GRID.get(ix * 100000 + iz);
    if (!list) continue;
    for (const s of list) {
      const dx = s.bx - s.ax, dz = s.bz - s.az;
      const L2 = dx * dx + dz * dz || 1e-9;
      const t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / L2));
      const d = Math.hypot(s.ax + t * dx - x, s.az + t * dz - z);
      if (d > radius) continue;
      const prev = best.get(s.r.name);
      if (!prev || d < prev.dist) best.set(s.r.name, { road: s.r, dist: d, horizontal: Math.abs(dx) > Math.abs(dz) });
    }
  }
  return [...best.values()].sort((a, b) => a.dist - b.dist);
}

// ---------------------------------------------------------------------------------------------------------------------
// Blocks: every real curb island (raised sidewalk slab) with its lot rectangles inside the property line
//   poly: curb outline [{x, z}], rects: [[x0, x1, z0, z1], ...] building lots (axis-aligned; one for a grid block),
//   park: share covered by parkland (OpenStreetMap's parks), parkName, rect: the island is an axis-aligned rectangle,
//   lawn: a residential or campus block, green inside its sidewalk ring rather than paved to the lot line,
//   frames: irregular islands' lots laid out along the streets they front, [[θ, px, pz, rects], ...] (rects in a
//   frame turned by θ about (px, pz): world = p + R_y(θ)·(local − p)), or null
// ---------------------------------------------------------------------------------------------------------------------
const BLOCKS = GEO.blocks.map(([flat, rects, park, parkName, isRect, frames, lawn], id) => {
  const poly = toPts(flat);
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity, a = 0, cx = 0, cz = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const p = poly[i], q = poly[j];
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z);
    const c = q.x * p.z - p.x * q.z;
    a += c; cx += (q.x + p.x) * c; cz += (q.z + p.z) * c;
  }
  a *= 0.5;
  const area = Math.abs(a);
  return {
    id, poly, rects, frames: frames || null, park, parkName, rect: !!isRect, area, lawn: !!lawn,
    minX, maxX, minZ, maxZ,
    cx: a ? cx / (6 * a) : (minX + maxX) / 2,
    cz: a ? cz / (6 * a) : (minZ + maxZ) / 2,
    // only the narrow islands down the middle of a street: a park named "... Mall" here is a full campus block
    // (Ingalls Mall, with Burton Tower, Hill Auditorium and the League), not a planted median
    median: Math.min(maxX - minX, maxZ - minZ) < 9
  };
// Lamp: but not the little island a roundabout's ring encloses: roundabouts.js draws its central island there, and
// traffic circles it (road-network.js)
}).filter((b) => {
  const roundabouts = HAS_AUTHORED_CONTENT ? ROUNDABOUTS : [];
  for (let i = 0; i < roundabouts.length; i += 3) {
    const cx = roundabouts[i], cz = roundabouts[i + 1], r = roundabouts[i + 2];
    if (b.poly.every((p) => Math.hypot(p.x - cx, p.z - cz) < r + 4)) return false;
  }
  return true;
});
// Spatial index of the blocks (64 m cells)
const BLOCK_CELL = 64;
const BLOCK_GRID = new Map();
for (const b of BLOCKS) {
  for (let ix = Math.floor(b.minX / BLOCK_CELL); ix <= Math.floor(b.maxX / BLOCK_CELL); ix++) {
    for (let iz = Math.floor(b.minZ / BLOCK_CELL); iz <= Math.floor(b.maxZ / BLOCK_CELL); iz++) {
      const k = ix * 100000 + iz;
      if (!BLOCK_GRID.has(k)) BLOCK_GRID.set(k, []);
      BLOCK_GRID.get(k).push(b);
    }
  }
}
function pointInPoly(poly, x, z) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.z > z) !== (b.z > z) && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}
/** The block (curb island) under (x, z), or null on the roadway / in the water */
function blockAt(x, z) {
  const list = BLOCK_GRID.get(Math.floor(x / BLOCK_CELL) * 100000 + Math.floor(z / BLOCK_CELL));
  if (!list) return null;
  for (const b of list) {
    if (x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) continue;
    if (b.rect || pointInPoly(b.poly, x, z)) return b;
  }
  return null;
}

// ---------------------------------------------------------------------------------------------------------------------
// Neighbourhoods (for building styles, labels & the maps)
// ---------------------------------------------------------------------------------------------------------------------
// [id, label, minX, maxX, minZ, maxZ], first match wins.
const AREAS = CITY_AREAS;
function districtAt(x, z) {
  for (const [id, , x0, x1, z0, z1] of AREAS) if (x >= x0 && x <= x1 && z >= z0 && z <= z1) return id;
  return 'neighborhood';
}
const districtLabel = (id) => (AREAS.find((a) => a[0] === id) || [0, ACTIVE_WORLD.label])[1];
for (const b of BLOCKS) b.district = districtAt(b.cx, b.cz);

// ---------------------------------------------------------------------------------------------------------------------
// Landmarks (real footprints from OpenStreetMap: centre, width x depth, height)
// ---------------------------------------------------------------------------------------------------------------------
const LANDMARK_SITES = Array.isArray(GEO.landmarks)
  ? Object.fromEntries(GEO.landmarks.map((landmark) => [landmark.name, landmark]))
  : (GEO.landmarks || {});
const site = (name, fallback) => LANDMARK_SITES[name] || fallback;
const LANDMARKS = (HAS_AUTHORED_CONTENT ? CITY_LANDMARKS.flatMap(([id, name, short, sourceName]) => {
  const s = site(sourceName, null);
  if (!s) return [];
  const at = CITY_LANDMARK_POINTS[id] || s;
  return [{ id, name, short, x: at.x, z: at.z, district: districtLabel(districtAt(at.x, at.z)) }];
}) : (GEO.landmarks || []).map((landmark, index) => ({
  ...landmark,
  id: landmark.name?.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') || `landmark-${index + 1}`,
  short: landmark.name,
  district: ACTIVE_WORLD.label
})));
for (const [id, name, short, x, z] of CITY_EXTRA_LANDMARKS) {
  LANDMARKS.push({ id, name, short, x, z, district: districtLabel(districtAt(x, z)) });
}

// The city's champion trees (champion-trees.js), pinned on the map in green like the art, each by its kind
for (const c of HAS_AUTHORED_CONTENT ? CHAMPION_TREES : []) LANDMARKS.push({ id: `champion-${c.name.toLowerCase().replace(/[^a-z]+/g, '-')}`, name: `Champion ${c.name}`, short: `Champion ${c.name}`, x: c.x, z: c.z, art: 'tree' });

// The golf courses (golf-holes.js for Huron Hills, golf-courses.js for the rest), pinned at their first tee with the
// map's golf flag; their arrival (GOLF_TEES) puts you on foot just behind that tee, looking down hole 1
const GOLF_TEES = {};
for (const { name, holes } of HAS_AUTHORED_CONTENT ? [{ name: CITY.homeGolfCourseName || '', holes: GOLF_HOLES }, ...GOLF_COURSES] : []) {
  const h = holes.find((o) => o.ref === '1') || holes[0];
  if (!h) continue;
  const [x, z, x1, z1] = h.line, d = Math.hypot(x1 - x, z1 - z) || 1;
  const id = `golf-${name.toLowerCase().replace(/[^a-z]+/g, '-').replace(/-$/, '')}`;
  LANDMARKS.push({ id, name, short: GOLF_SHORT[name] || name, x, z, art: 'golf', holes: holes.length, district: districtLabel(districtAt(x, z)) });
  GOLF_TEES[id] = { x: x - (x1 - x) / d * 4, z: z - (z1 - z) / d * 4, heading: Math.atan2(x1 - x, z1 - z), lookUp: 0, foot: true };
}

// The hikes (the Teleport menu's Hikes, the map's trail signs): each nature area's main trailhead, where its path leaves
// the road or the lot, and the first stretch of that path into the woods ([x, z, ...]: the mountain bike trails',
// data/mtb-trails.json, or the parks' paths, GEO.trails). You arrive on foot `at` metres in, facing along it, and a
// trail buggy waits a little further on (special-vehicles.js).
const alongPath = (path, d) => {
  for (let i = 2; i < path.length; i += 2) {
    const dx = path[i] - path[i - 2], dz = path[i + 1] - path[i - 1], l = Math.hypot(dx, dz) || 1;
    if (d <= l || i + 2 >= path.length) {
      const t = Math.min(d, l) / l;
      return { x: path[i - 2] + dx * t, z: path[i - 1] + dz * t, tx: dx / l, tz: dz / l };
    }
    d -= l;
  }
  return { x: path[0], z: path[1], tx: 0, tz: 1 };
};
const HIKES = (HAS_AUTHORED_CONTENT ? CITY_HIKES : []).map((h) => {
  const p = alongPath(h.path, h.at);
  return { ...h, x: p.x, z: p.z, heading: Math.atan2(p.tx, p.tz) };
});
const DOG_ARRIVALS = {};
for (const { id, name, short, x, z, aim } of HAS_AUTHORED_CONTENT ? DOG_PARKS : []) {
  LANDMARKS.push({ id, name, short, x, z, art: 'dogpark', district: districtLabel(districtAt(x, z)) });
  DOG_ARRIVALS[id] = { x, z, heading: aim, lookUp: 0, foot: true };
}
const HIKE_ARRIVALS = {};
for (const h of HIKES) {
  LANDMARKS.push({ id: h.id, name: h.name, short: h.short, x: h.x, z: h.z, art: 'hike', district: districtLabel(districtAt(h.x, h.z)) });
  HIKE_ARRIVALS[h.id] = { x: h.x, z: h.z, heading: h.heading, lookUp: 0, foot: true };
}

// Near a midnight weather refresh, update the shared list in place so
// the radar, landmark labels and the map agree with the Teleport menu.
export function setSledHills(open) {
  for (const hill of HAS_AUTHORED_CONTENT ? SLED_HILLS : []) {
    const { id, name, x, z, heading } = hill;
    const index = LANDMARKS.findIndex(l => l.id === id);
    if (open && index < 0) {
      LANDMARKS.push({ id, name, short: name, x, z, art: 'sled', district: districtLabel(districtAt(x, z)) });
      TELEPORT_LOCATIONS[id] = { x, z, heading, lookUp: 0, foot: true, hill };
    } else if (!open && index >= 0) {
      LANDMARKS.splice(index, 1);
      delete TELEPORT_LOCATIONS[id];
    }
  }
}

// A dog already on foot can visit other runs and trails. Only a human
// tees off or disembarks from a vehicle at a walking destination.
export function footArrivalMode(mode, key) {
  return mode === 'dog' && !key.startsWith('golf-') ? 'dog' : 'person';
}

// Authored arrivals: [x, z] where you land, the heading facing the landmark (heading 0 faces south, +z), and how far
// the camera looks up (each checked by eye for a clear view of its model)
const view = (x, z, tx, tz, lookUp = 0) => ({ x, z, heading: Math.atan2(tx - x, tz - z), lookUp });
const configuredTeleports = Object.fromEntries((CITY.teleports || []).map(([id, spec]) => {
  const [x, z, tx, tz, lookUp = 0, options = {}] = spec;
  return [id, { ...view(x, z, tx, tz, lookUp), ...options }];
}));
const TELEPORT_LOCATIONS = HAS_AUTHORED_CONTENT ? {
  ...configuredTeleports,
  ...GOLF_TEES,
  ...DOG_ARRIVALS,
  ...HIKE_ARRIVALS
} : Object.fromEntries([
  ['mainst', { ...ACTIVE_WORLD.start, lookUp: 0 }],
  ...LANDMARKS.map((landmark) => [landmark.id, view(
    landmark.x,
    landmark.z + Math.max(35, (landmark.d || 20) / 2 + 15),
    landmark.x,
    landmark.z,
    Math.min(8, (landmark.h || 0) / 50)
  )])
]);

// The city's building names (Bldg_Name, GEO.places): each named building's centre and half its size, in 100 m cells
const PLACE_CELL = 100;
const placeCells = new Map();
{
  const { names = [], list = [] } = GEO.places || {};
  for (let i = 0; i < list.length; i += 4) {
    const key = Math.floor(list[i] / PLACE_CELL) + ',' + Math.floor(list[i + 1] / PLACE_CELL);
    if (!placeCells.has(key)) placeCells.set(key, []);
    placeCells.get(key).push({ x: list[i], z: list[i + 1], r: list[i + 2], name: names[list[i + 3]] });
  }
}
// The named building you're beside (within 14 m of its edge, roughly), or null
function buildingNameAt(x, z) {
  const cx = Math.floor(x / PLACE_CELL), cz = Math.floor(z / PLACE_CELL);
  let best = null, bestD = Infinity;
  for (let i = -1; i <= 1; i++) {
    for (let j = -1; j <= 1; j++) {
      for (const p of placeCells.get(cx + i + ',' + (cz + j)) || []) {
        const d = Math.hypot(x - p.x, z - p.z) - p.r;
        if (d < 14 && d < bestD) { best = p; bestD = d; }
      }
    }
  }
  return best ? best.name : null;
}

/**
 * The street, crossing or place at any world (x, z): a landmark close by, else the named building you're beside with
 * its street, else the nearest two named roads. `prefer`: the id of a landmark just teleported to (main.js), named while
 * the player is still at its viewpoint: a viewpoint framing a landmark from across the way can stand nearer another
 * landmark's middle than its own (Burton Tower's beside the League, the League's by Burton Tower, the Union's across
 * State St by the Museum of Art)
 */
// A city-owned trail network can replace the ordinary street label while on
// its own path; elsewhere places and streets label the location as usual.
function getLocationLabel(x, z, prefer = null) {
  if (!worldHas('trail-network') || !onB2B(x, z)) return placeLabel(x, z, prefer);
  let near = null, nearD = 700;
  for (const [name, px, pz] of B2B_PLACES) {
    const d = Math.hypot(px - x, pz - z);
    if (d < nearD) { nearD = d; near = name; }
  }
  if (!near) {
    const base = placeLabel(x, z, prefer), split = base.indexOf(' · ');
    near = split > 0 ? base.slice(0, split) : base;
  }
  return `${near} · ${B2B_NAME}`;
}
function placeLabel(x, z, prefer = null) {
  const chosen = prefer && LANDMARKS.find((l) => l.id === prefer && (!l.art || l.art === 'hike' || l.art === 'dogpark'));
  if (chosen && Math.hypot(x - chosen.x, z - chosen.z) < 200) {
    const near = nearestRoads(x, z, 120);
    return `${chosen.name}${near.length ? ` · ${near[0].road.name}` : ''}`;
  }
  // a mural or sculpture you're right beside names the place before the big landmark it's at
  // (a champion tree, much bigger, from 40 m)
  let art = null, artD = Infinity;
  for (const l of LANDMARKS) {
    if (!l.art) continue;
    const d = Math.hypot(x - l.x, z - l.z), reach = l.art === 'hike' ? 60 : l.art === 'tree' || l.art === 'golf' ? 40 : 22;
    if (d < reach && d - reach < artD) { art = l; artD = d - reach; }
  }
  if (art) {
    const near = nearestRoads(x, z, 120);
    // (a hike by its whole name: Bird Hills Nature Area)
    return `${art.art === 'hike' ? art.name : art.short}${near.length ? ` · ${near[0].road.name}` : ''}`;
  }
  // the nearest landmark within 90 m, not the first listed: Burton Tower, Hill Auditorium and the League stand closer
  // together than that
  let mark = null, markD = 90;
  for (const l of LANDMARKS) {
    if (l.art) continue;
    const d = Math.hypot(x - l.x, z - l.z);
    if (d < markD && d < (l.reach || 90)) { mark = l; markD = d; }
  }
  if (mark) {
    const near = nearestRoads(x, z, 120);
    return `${mark.name}${near.length ? ` · ${near[0].road.name}` : ''}`;
  }
  const building = buildingNameAt(x, z);
  if (building) {
    const near = nearestRoads(x, z, 120);
    return `${building}${near.length ? ` · ${near[0].road.name}` : ''}`;
  }
  const b = blockAt(x, z);
  if (b && b.park > 0.6 && b.parkName) return b.parkName;
  const near = nearestRoads(x, z, 160);
  // Lamp: inside one of the city's historic districts, its name over the street signs; elsewhere the neighbourhood's
  const historic = historicDistrictAt(x, z);
  const hood = historic ? null : neighborhoodName(x, z);
  const lead = historic || hood ? `${historic || hood} · ` : '';
  if (near.length >= 2) return `${lead}${near[0].road.name} & ${near[1].road.name}`;
  if (near.length) return `${lead}${near[0].road.name}`;
  if (historic) return historic;
  if (hood) return `${hood}, ${ACTIVE_WORLD.label}`;
  if (!inTown(x, z)) return ACTIVE_WORLD.outsideLabel || `Outside ${ACTIVE_WORLD.label}`;
  return districtLabel(districtAt(x, z)) === ACTIVE_WORLD.label ? ACTIVE_WORLD.label : `${districtLabel(districtAt(x, z))}, ${ACTIVE_WORLD.label}`;
}

function neighborhoodName(x, z) {
  const hood = neighborhoodAt(x, z);
  if (!hood) return null;
  const local = LOCAL_NAMES[hood];
  const id = local && districtAt(x, z);
  return local && local.includes(id) ? districtLabel(id) : hood;
}

// Positions authored in a legacy frame have no direct local equivalent, so keep them as supplied.
const fromOldFrame = (x, z) => ({ x, z });

/** The old midtown superblocks: none here */
function getBlockBounds() {
  return null;
}

// Keyboard shortcuts are ignored while typing into a form field (e.g. the map's street search box)
function isTypingInField(e) {
  return e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT');
}

// Traffic signal cycle shared by the signal heads (street-details.js) and the traffic (traffic.js), in seconds:
// avenues green until avenueAmber, amber until avenueRed; cross streets green from avenueRed until streetAmber,
// amber until the end of the cycle. Pedestrians cross with the traffic that runs parallel to them, stepping off
// only on the WALK, the first `walk` seconds of its green: long enough before the cross traffic's green for the
// slowest walker to get across the widest avenue.
// Lamp: where the avenue has a left-turn lane (a junction's `leftPhase`), its lefts lead, both ways at once, on a
// green arrow until leftGreen and a yellow arrow until leftAmber, its through traffic held on red meanwhile; then the
// lefts flash a yellow arrow (turn when clear) through the avenue's green, a steady yellow arrow with its amber and a
// red arrow after, as the town's four-section left-turn heads do. The avenue's WALK waits for the lead lefts to finish.
// Lamp: an all-red moment between the roads' turns (avenueRed to streetGreen, streetRed to the end), so the last car
// through on the amber clears the junction before the other road goes. Each junction keeps the one cycle but runs it
// from its own point (road-network.js `offset`, seconds added to the clock there): along a corridor the greens follow
// one another at about the speed limit, as the city's coordinated signals do.
const SIGNAL_TIMING = CITY_SIGNAL_TIMING || { cycle: 72, leftGreen: 7, leftAmber: 10, avenueAmber: 36, avenueRed: 40, streetGreen: 42, streetAmber: 66, streetRed: 70, walk: 7 };

// 'green', 'amber' or 'red' for avenue or cross street traffic at a given time (the junction's own: the clock plus its
// offset; the avenue's through traffic held for the lead lefts at a junction with `leftPhase`)
function signalPhase(time, isAvenue, leftPhase = false) {
  const { cycle, leftAmber, avenueAmber, avenueRed, streetGreen, streetAmber, streetRed } = SIGNAL_TIMING;
  const t = ((time % cycle) + cycle) % cycle;
  if (isAvenue) return leftPhase && t < leftAmber ? 'red' : t < avenueAmber ? 'green' : t < avenueRed ? 'amber' : 'red';
  return t < streetGreen ? 'red' : t < streetAmber ? 'green' : t < streetRed ? 'amber' : 'red';
}

// A left-turn head's arrow: 'green' (protected), 'amber', 'flash' (flashing yellow: turn when clear) or 'red'. The
// avenue's lead lefts where `leftPhase`; elsewhere a left-turn lane's arrow flashes through its road's green.
function leftArrow(time, isAvenue, leftPhase = false) {
  const { cycle, leftGreen, leftAmber } = SIGNAL_TIMING;
  const t = ((time % cycle) + cycle) % cycle;
  if (isAvenue && leftPhase && t < leftAmber) return t < leftGreen ? 'green' : 'amber';
  const p = signalPhase(time, isAvenue, leftPhase);
  return p === 'green' ? 'flash' : p;
}

// Lamp: a crosswalk's pedestrian signal, as the town's coordinated downtown signals run theirs: the WALK comes up a
// moment before the parallel traffic's green (a leading interval, in the all-red; at a junction with lead lefts, once
// the lefts, which turn over it, are done) and rests on WALK through the green until there's just time left for
// someone stepping off to get across at 3.5 ft/s (1.07 m/s, the federal manual's walking speed) on the flashing
// DON'T WALK, which counts down to the parallel amber; a steady hand after. `width` is the road crossed, m. Seconds
// into the cycle (the start may be before 0: the end of the cycle before).
function pedTiming(isAvenue, leftPhase = false, width = 14) {
  const { cycle, leftAmber, avenueAmber, avenueRed, streetAmber, streetRed } = SIGNAL_TIMING;
  const start = isAvenue ? (leftPhase ? leftAmber : streetRed - cycle) : avenueRed;
  const end = isAvenue ? avenueAmber : streetAmber;
  const clear = Math.min(end - start - SIGNAL_TIMING.walk, Math.max(7, Math.ceil(width / 1.07)));
  return { start, walkEnd: end - clear, end };
}

// A crosswalk's pedestrian signal at a given time (the junction's own clock): 'walk', 'flash' (the flashing hand,
// with `left` seconds on its countdown) or 'dont' (the steady hand), for people walking alongside the avenue
// (isAvenue) or the cross street
const pedOut = { state: 'dont', left: 0 };
function pedSignal(time, isAvenue, leftPhase = false, width = 14) {
  const { start, walkEnd, end } = pedTiming(isAvenue, leftPhase, width);
  const { cycle } = SIGNAL_TIMING;
  const t = (((time - start) % cycle) + cycle) % cycle;
  pedOut.state = t < walkEnd - start ? 'walk' : t < end - start ? 'flash' : 'dont';
  pedOut.left = pedOut.state === 'flash' ? end - start - t : 0;
  return pedOut;
}

// Do pedestrians walking alongside avenue (or cross street) traffic have the WALK at a given time?
function walkSignal(time, isAvenue, leftPhase = false, width = 14) {
  return pedSignal(time, isAvenue, leftPhase, width).state === 'walk';
}

export {
  WATER_POLYGONS,
  PARKING_LOTS,
  districtLabel,
  AVENUES,
  ALL_AVENUES,
  BIG_PARK_BOUNDS,
  getTownBoundsAtZ,
  TOWN_EDGE,
  TOWN_EDGE_PATCHES,
  freewayAt,
  WATERFRONT_PIERS,
  SUSPENSION_BRIDGES,
  STREETS,
  ALL_STREETS,
  ROADS,
  LANDMARKS,
  LANDMARK_SITES,
  TELEPORT_LOCATIONS,
  HIKES,
  alongPath,
  TOWN_BOUNDS,
  inTown,
  CITY_LIMITS,
  CORE_BOUNDS,
  inCore,
  BLOCKS,
  CUT_Z,
  SIGNAL_TIMING,
  streetZ,
  avenueX,
  districtAt,
  blockAt,
  nearestRoads,
  getBlockBounds,
  getLocationLabel,
  fromOldFrame,
  isTypingInField,
  signalPhase,
  leftArrow,
  walkSignal,
  pedSignal,
  pedTiming
};
