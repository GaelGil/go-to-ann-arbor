import { gpuOnly, dropBuffers } from './gpu-only.js';
import { createShrubs } from './trees.js';
import { MOBILE, TIER, uploadOnce } from './device-tier.js';
import { nextTask } from './next-task.js';
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Fn, attribute, float, vec2, vec3, log2, color, fract, floor, abs, clamp, max, min, mix, step, smoothstep, sin, fwidth, uv, texture, pow, mod, varying, positionGeometry, positionWorld, normalWorldGeometry, cameraPosition, normalize, dot, length } from 'three/tsl';
import { bumpNormal, cityUniforms, filteredPulse, menorahNodes } from './tsl-materials.js';
import { localReflections } from './street-reflections.js';
import { detachedGarage } from './detached-garages.js';
import { houseGlass } from './house-glass.js';
import { houseSign, fasciaHeight } from './house-signs.js';
import { postbox } from './postbox.js';
import { gutterRun, installGutters, selectGutters } from './house-gutters.js';
import { BLOCK, BRICK, LATTICE, cladding, roofFinish, stepFinish, walkFinish } from './house-finishes.js';
import { entryGeometry, entryMaterial, doorPaint, porchWash } from './house-entry.js';
import { nearestRoads, PARKING_LOTS } from './city-config.js';
import { historicDistrictAt } from './districts.js';
import { groundHeight } from './terrain.js';
import { festive, lightStringMaterial, LightStrings } from './holidays.js';
import { GEO } from './world-geodata.js';
import { REAL_BUILDINGS } from './building-geodata.js';
import { BUILDING_STYLE } from './city-building-style.js';

// Ann Arbor's houses, from the city's surveyed footprints and heights. Each footprint is split into its main block and
// up to three wings (the largest rectangles inside it), so L-shapes, side wings and back additions keep their shape.
// The main block gets the roof its shape and age suggest (a gable to the street on a narrow lot, a hip on a square
// foursquare, a side gable with dormers on a storey-and-a-half bungalow), or the one OpenStreetMap's mappers tagged
// (data/roof-shapes.json); wings get their own lower gables or lean-tos. Roofs overhang the walls with fascia, soffits
// and rake boards. Walls are clapboard in Ann Arbor's colors, or brick, stone, stucco or shakes, with trim, sash
// windows, shutters on some, a colored front door, and a foundation above the ground; most older houses have a porch
// with posts, railings and steps, a light by the door, a chimney, a front walk to the sidewalk and shrubs.
// Walls are one mesh per square kilometer, drawn by one shader from each wall's meters along and up (`wallInfo`);
// roofs, trim, porches and chimneys are another, in vertex colours. Railings, steps, shrubs and porch lights are
// instanced and only drawn up close (scene-culling.js). Every choice is seeded from the house's position, so a house
// always looks the same.

const SIDING = BUILDING_STYLE.siding;
const SIDING_PICK = [...SIDING, ...BUILDING_STYLE.sidingPickExtra];
const HERITAGE = BUILDING_STYLE.heritage;
const BRICKS = BUILDING_STYLE.bricks;
const STONES = BUILDING_STYLE.stones;
const MODERN_SIDING = BUILDING_STYLE.modernSiding;
const MODERN_BRICKS = BUILDING_STYLE.modernBricks;
// a house of that era: the assessor says built in 1955 or later, or (where it says nothing) one out past the town that
// stood by 1950, about 2.3 km from Main & Liberty
// Lamp: a footprint this big (m²) is a garden apartment block or a townhouse row, not a house: two storeys where the
// survey's roof average reads 6 to 9 m (its low roof pulls the average down; not a storey and a half under a steep
// roof with a shed dormer), a 4/12 roof no more than 2.6 m high, no dormers or gambrel, brick on half of them (not
// an old big house or fraternity house: the historic districts and anything the assessor dates before 1940 keep theirs)
const APARTMENT_AREA = 400;
const apartmentStoreys = (h) => (h < 4.2 ? 1 : h < 9.5 ? 2 : 3);
// Lamp: a newer house's storeys where the assessor gives none, from the survey's roof average as the assessor's own
// rated ones read: 4 to 5 m is a ranch (5,088 of them against 200 storey-and-a-halfs), 6 m and up two storeys; few
// newer houses are a storey and a half (8%), so none is guessed to be one, under the steep roof and dormers it brings
const postwarStoreys = (h) => (h < 5.5 ? 1 : h < 10 ? 2 : 3);
const modernHouse = (r, year, historic, garage) => !garage && !historic && (year >= 1955 || (!year && Math.hypot(r.cx, r.cz) > 2300));
// the lawns sit this far over the ground (city-grid.js), and a house's first floor and front steps with them
const LAWN_Y = LIFT.lawn;
const lawnLevel = (x, z) => groundHeight(x, z) + LAWN_Y;
// how far up a house's wall the uphill lawn may reach on a sloping lot
const UPHILL = 0.7, DOWNHILL = 0.8, BANKED = 1.5;
import { LIFT } from './ground-lifts.js';
import { forecourtAt } from './wheel-support.js';
import { drivewayCuts } from './driveway-cuts.js';
import { curbCuts, squareYards, yardSquares } from './yards.js';
const STUCCO = BUILDING_STYLE.stucco;
const SHAKES = BUILDING_STYLE.shakes;
// a building look's wall color indexes its material's palette (clapboard: SIDING, then HERITAGE)
const LOOK_PALETTES = [[...SIDING, ...HERITAGE], BRICKS, STONES, STUCCO, SHAKES];
const SHINGLES = BUILDING_STYLE.shingles;
// trim (row 0 of the palette texture) and doors & shutters (row 1)
const TRIM = BUILDING_STYLE.trim;
const ACCENT = BUILDING_STYLE.accent;
const SHRUBS = BUILDING_STYLE.shrubs;
const CHIMNEY = BUILDING_STYLE.chimney, CONCRETE = BUILDING_STYLE.concrete, DECK = BUILDING_STYLE.deck;
const CEILING = BUILDING_STYLE.ceiling, FLAT_ROOF = BUILDING_STYLE.flatRoof;

// Wall kinds (wallInfo.w): a side wall, the wall with the front door (in its middle), a gable end, a blank wall
// (garages, sheds, lean-to ends), a dormer's face, a dormer's cheek, and the rest of the front. A front wall too low for
// its door under the eaves, at a gable end with the door in its middle, is K_ENTRY, and the gable over it K_GABLE_DOOR:
// the door rises past the wall's top into the gable
const K_WALL = 0, K_FRONT = 1, K_GABLE = 2, K_BLANK = 3, K_DORMER = 4, K_CHEEK = 5, K_FACADE = 6, K_ENTRY = 7, K_GABLE_DOOR = 8;
// the front door is 2.08 m high and its trim 2.24 m: it needs this much from the floor to the eaves over it
const DOOR_NEED = 2.3;
// Wall materials (houseStyle.x)
const M_CLAP = 0, M_BRICK = 1, M_STONE = 2, M_STUCCO = 3, M_SHAKE = 4;
const FASCIA = 0.2; // how deep the fascia boards are
const GARAGE_HEAD = 2.36, GARAGE_RETURN = .18; // panel height and clearance for the casing

function hash(x, z, k) {
  const v = Math.sin(x * 12.9898 + z * 78.233 + k * 37.719) * 43758.5453;
  return v - Math.floor(v);
}
const lin = (hex) => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
const pick = (list, r) => list[Math.min(list.length - 1, Math.floor(r * list.length))];
const luma = (hex) => (0.299 * ((hex >> 16) & 255) + 0.587 * ((hex >> 8) & 255) + 0.114 * (hex & 255)) / 255;

// The footprint's oriented bounding box, along its longest wall
function orientedBox(ring) {
  let best = 0, ux = 1, uz = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], c = ring[(i + 1) % ring.length];
    const dx = c.x - a.x, dz = c.z - a.z, L = Math.hypot(dx, dz);
    if (L > best) { best = L; ux = dx / L; uz = dz / L; }
  }
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (const p of ring) {
    const u = p.x * ux + p.z * uz, v = -p.x * uz + p.z * ux;
    u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
  }
  const cu = (u0 + u1) / 2, cv = (v0 + v1) / 2;
  let L = u1 - u0, W = v1 - v0, ax = ux, az = uz;
  if (W > L) { [L, W] = [W, L]; ax = -uz; az = ux; }
  return { cx: cu * ux - cv * uz, cz: cu * uz + cv * ux, ax, az, L, W };
}

function ringArea(ring) {
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += ring[j].x * ring[i].z - ring[i].x * ring[j].z;
  return a / 2;
}

function insideRing(ring, x, z) {
  let inn = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j];
    if ((a.z > z) !== (b.z > z) && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) inn = !inn;
  }
  return inn;
}

// Which way the street is: from the house's middle to the nearest point of the nearest road
function streetDirection(cx, cz) {
  const near = nearestRoads(cx, cz, 70);
  if (!near.length) return null;
  const pts = near[0].road.pts;
  let best = Infinity, bx = 0, bz = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1], dx = b.x - a.x, dz = b.z - a.z, L2 = dx * dx + dz * dz || 1e-9;
    const t = Math.max(0, Math.min(1, ((cx - a.x) * dx + (cz - a.z) * dz) / L2));
    const x = a.x + t * dx, z = a.z + t * dz, d = (x - cx) ** 2 + (z - cz) ** 2;
    if (d < best) { best = d; bx = x; bz = z; }
  }
  const L = Math.hypot(bx - cx, bz - cz) || 1;
  return { x: (bx - cx) / L, z: (bz - cz) / L };
}

// Whether (x, z) is in a driveway's or an alley's mouth (yards.js curb cuts)
function onCurbCut(x, z) {
  return drivewayCuts(curbCuts()).near(x, z);
}

// Whether (x, z) is on a driveway, within `pad` metres. The city's paving where it's a car's width or more (a front
// walk is narrower), read square by square from the yards' files (loadDriveways, before the houses in a square are
// built); and, where the paving doesn't reach the curb, each curb cut's drive taken as a strip its width from the curb
// straight in away from the street for DRIVE_LEN (yards.js curb cuts)
const DRIVE_LEN = 36, DRIVE_SQ = 500;
const inRing = (r, x, z) => {
  let inside = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    const az = r[i + 1], bz = r[j + 1];
    if ((az > z) !== (bz > z) && x < r[i] + (r[j] - r[i]) * (z - az) / (bz - az)) inside = !inside;
  }
  return inside;
};
// the paving of each yards square read so far (or its read under way), its rings in 20 m cells
const driveSquares = new Map();
let yardKeys = null;
const squareKey = (x, z) => Math.floor(x / DRIVE_SQ) * 100000 + Math.floor(z / DRIVE_SQ);
function readDriveSquare(k) {
  yardKeys ||= new Set(yardSquares());
  if (driveSquares.has(k)) return driveSquares.get(k);
  if (!yardKeys.has(k)) { driveSquares.set(k, { cells: new Map() }); return driveSquares.get(k); }
  const read = squareYards(k).then(({ driveways, cuts }) => {
    const cells = new Map();
    // (the points 2 to 10 m in from each curb cut nearby, and a metre either side of each garage door: paving a cut
    // leads into or a garage opens onto is a drive, the rest a walk, a patio or a front apron)
    const fed = [];
    for (let i = 0; i < cuts.length; i += 5) for (let a = 2; a <= 10; a++) fed.push(cuts[i] - cuts[i + 2] * a, cuts[i + 1] - cuts[i + 3] * a);
    const D = GEO.garageDoors || [], kx = Math.round(k / 100000), kz = k - kx * 100000;
    for (let i = 0; i < D.length; i += 4) {
      const mx = (D[i] + D[i + 2]) / 2, mz = (D[i + 1] + D[i + 3]) / 2;
      if (mx < kx * DRIVE_SQ - 40 || mx > (kx + 1) * DRIVE_SQ + 40 || mz < kz * DRIVE_SQ - 40 || mz > (kz + 1) * DRIVE_SQ + 40) continue;
      const L = Math.hypot(D[i + 2] - D[i], D[i + 3] - D[i + 1]) || 1, nx = -(D[i + 3] - D[i + 1]) / L, nz = (D[i + 2] - D[i]) / L;
      fed.push(mx + nx, mz + nz, mx - nx, mz - nz);
    }
    for (const rings of driveways) {
      const o = rings[0];
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (let i = 0; i < o.length; i += 2) { x0 = Math.min(x0, o[i]); x1 = Math.max(x1, o[i]); z0 = Math.min(z0, o[i + 1]); z1 = Math.max(z1, o[i + 1]); }
      let isDrive = false;
      for (let i = 0; i < fed.length && !isDrive; i += 2) {
        isDrive = fed[i] >= x0 && fed[i] <= x1 && fed[i + 1] >= z0 && fed[i + 1] <= z1 && inRing(o, fed[i], fed[i + 1]);
      }
      const item = { rings, x0, z0, x1, z1, drive: isDrive };
      for (let a = Math.floor(x0 / 20); a <= Math.floor(x1 / 20); a++) for (let b = Math.floor(z0 / 20); b <= Math.floor(z1 / 20); b++) {
        const c = a * 100000 + b;
        if (!cells.has(c)) cells.set(c, []);
        cells.get(c).push(item);
      }
    }
    driveSquares.set(k, { cells });
  }).catch(() => driveSquares.set(k, { cells: new Map() }));
  driveSquares.set(k, read);
  return read;
}
// The paving of the squares within `radius` of (x, z) read, for the houses built there (main.js, before the city's
// houses near the start; streamHouses, before each of its squares)
function loadDriveways(x, z, radius) {
  const out = [];
  for (let a = Math.floor((x - radius) / DRIVE_SQ); a <= Math.floor((x + radius) / DRIVE_SQ); a++) {
    for (let b = Math.floor((z - radius) / DRIVE_SQ); b <= Math.floor((z + radius) / DRIVE_SQ); b++) {
      const r = readDriveSquare(a * 100000 + b);
      if (r instanceof Promise) out.push(r);
    }
  }
  return Promise.all(out);
}
// the paving read for squares further than `reach` from (x, z) let go
function forgetDriveways(x, z, reach) {
  for (const [k, sq] of driveSquares) {
    if (sq instanceof Promise) continue;
    const a = Math.round(k / 100000), b = k - a * 100000;
    const dx = Math.max(a * DRIVE_SQ - x, 0, x - (a + 1) * DRIVE_SQ), dz = Math.max(b * DRIVE_SQ - z, 0, z - (b + 1) * DRIVE_SQ);
    if (Math.hypot(dx, dz) > reach) driveSquares.delete(k);
  }
}
// whether the paving round x0..x1, z0..z1 has been read (and if not, its read started)
function drivewaysRead(x0, z0, x1, z1) {
  let ready = true;
  for (let a = Math.floor((x0 - 40) / DRIVE_SQ); a <= Math.floor((x1 + 40) / DRIVE_SQ); a++) {
    for (let b = Math.floor((z0 - 40) / DRIVE_SQ); b <= Math.floor((z1 + 40) / DRIVE_SQ); b++) {
      if (readDriveSquare(a * 100000 + b) instanceof Promise) ready = false;
    }
  }
  return ready;
}
function paved(x, z, any) {
  const key = Math.floor(x / 20) * 100000 + Math.floor(z / 20);
  if (forecourtAt(x, z)) return true;
  const sq = driveSquares.get(squareKey(x, z));
  const l = sq && sq.cells && sq.cells.get(key);
  if (!l) return false;
  for (const { rings, x0, z0, x1, z1, drive } of l) {
    if (x < x0 || x > x1 || z < z0 || z > z1 || !(any || drive) || !inRing(rings[0], x, z)) continue;
    let hole = false;
    for (let h = 1; h < rings.length && !hole; h++) hole = inRing(rings[h], x, z);
    if (!hole) return true;
  }
  return false;
}
// paving at (x, z) that most of a circle 1.3 m round it is paved too: a drive or a parking pad, not a walk
const RING8 = [...Array(8)].map((_, k) => [Math.cos(k * Math.PI / 4) * 1.3, Math.sin(k * Math.PI / 4) * 1.3]);
function widePaving(x, z, any) {
  if (!paved(x, z, any)) return false;
  let n = 0, miss = 0;
  for (const [a, b] of RING8) {
    if (paved(x + a, z + b, any)) { if (++n >= 5) return true; } else if (++miss > 3) return false;
  }
  return false;
}
// (`any`: any paving a car's width, a cut's or a garage's or not: beside a house, where it's a drive the map left
// unjoined to the street, rather than out in front of it, where it's a front apron or a patio)
function onDriveway(x, z, pad = 0, any = false) {
  if (drivewayCuts(curbCuts()).onDrive(x, z, DRIVE_LEN, pad)) return true;
  if (widePaving(x, z, any)) return true;
  return pad > 0 && [[pad, 0], [-pad, 0], [0, pad], [0, -pad]].some(([a, b]) => widePaving(x + a, z + b, any));
}

// Whether (x, z) is on a surface parking lot (city-config.js PARKING_LOTS), its holes left out: lots in 100 m cells
let lotCells = null;
function onParkingLot(x, z) {
  if (!lotCells) {
    lotCells = new Map();
    for (const rings of PARKING_LOTS) {
      const o = rings[0];
      if (!o || o.length < 3) continue;
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (const p of o) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); }
      for (let i = Math.floor(x0 / 100); i <= Math.floor(x1 / 100); i++) for (let j = Math.floor(z0 / 100); j <= Math.floor(z1 / 100); j++) {
        const k = i * 100000 + j;
        if (!lotCells.has(k)) lotCells.set(k, []);
        lotCells.get(k).push(rings);
      }
    }
  }
  const inside = (ring) => {
    let c = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[i], b = ring[j];
      if ((a.z > z) !== (b.z > z) && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) c = !c;
    }
    return c;
  };
  for (const rings of lotCells.get(Math.floor(x / 100) * 100000 + Math.floor(z / 100)) || []) {
    if (inside(rings[0]) && !rings.slice(1).some(inside)) return true;
  }
  return false;
}

// Paving that already leads to a garage, curb cut or lot is a way out.
// A separate patio at the foot of a stair still needs its link across the
// grass. Refine both joints to a centimetre, even on a diagonal drive.
function frontWalk(p, n, length) {
  if (length <= 0.08 || length >= 30) return null;
  const linked = (d, off = 0) => {
    const x = p.x + n.x * d - n.z * off, z = p.z + n.z * d + n.x * off;
    return paved(x, z, false) || onParkingLot(x, z);
  };
  const apron = (d) => paved(p.x + n.x * d, p.z + n.z * d, true);
  // A mapped path can run slightly off centre from the opening in the rail.
  if (linked(0)) return null;
  for (const side of [-1, 1]) {
    if (linked(0.04, 0.48 * side) && linked(Math.min(length, 1), 0.32 * side)) return null;
  }
  const joint = (lo, hi, inside) => {
    while (hi - lo > 0.01) {
      const t = (lo + hi) * 0.5;
      if (inside(t)) hi = t; else lo = t;
    }
    return hi;
  };
  let start = apron(0) ? -1 : 0, end = length;
  const count = Math.ceil(length / 0.44), step = length / count;
  for (let i = 1; i <= count; i++) {
    const d = step * i;
    if (linked(d)) {
      if (start < 0) return null;
      end = Math.min(length, joint(d - step, d, linked) + 0.03);
      break;
    }
    if (start < 0 && !apron(d)) start = Math.max(0, joint(d - step, d, (t) => !apron(t)) - 0.04);
  }
  return start >= 0 && end > start + 0.08 ? { start, end } : null;
}

// Some of the short walks and patios on the city map wrap around
// the house. Keep the roots off all paving, including a path too
// narrow for the driveway check. Search the same side of the steps.
const shrubOffsets = [[0, 0], [-0.6, 0], [0.6, 0], [0, 0.64], [-0.64, 0.64], [0.64, 0.64],
  [-1.2, 0], [1.2, 0], [0, 1.25], [-0.7, 1.25], [0.7, 1.25], [-1.25, 1.15], [1.25, 1.15], [0, 1.84], [-0.58, 1.84], [0.58, 1.84]];
function plantBesideEntry(Q, t, d, rad, width, yard, door, used, hard, planted) {
  const r = rad * 0.72;
  for (const [dt, dd] of shrubOffsets) {
    const a = t + dt, b = d + dd;
    if (a < r || a > width - r || b + rad > yard + 0.05 || (a - door) * (t - door) < 0) continue;
    const near = (box, m) => Math.hypot(Math.max(box[0] - a, 0, a - box[1]), Math.max(box[2] - b, 0, b - box[3])) < m;
    if (hard.some((v) => near(v, rad * 0.85 + 0.05)) || used.some((v) => near(v, r))) continue;
    const p = Q(a, b);
    if (planted.some((s) => Math.hypot(s.x - p.x, s.z - p.z) < r + s.r)) continue;
    if (paved(p.x, p.z, true) || onParkingLot(p.x, p.z)) continue;
    if (RING8.some(([x, z]) => paved(p.x + x * r / 1.3, p.z + z * r / 1.3, true))) continue;
    planted.push({ x: p.x, z: p.z, r, rad });
    return p;
  }
  return null;
}

// How far along the ray from (x, z) toward (nx, nz) the nearest road's edge is, or -1
function distanceToStreet(x, z, nx, nz) {
  let best = -1;
  for (const { road } of nearestRoads(x, z, 50).slice(0, 3)) {
    const pts = road.pts;
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i], qx = pts[i + 1].x - a.x, qz = pts[i + 1].z - a.z;
      const den = nx * qz - nz * qx;
      if (Math.abs(den) < 1e-6) continue;
      const wx = a.x - x, wz = a.z - z;
      const s = (wx * qz - wz * qx) / den, t = (wx * nz - wz * nx) / den;
      if (s <= 0 || t < 0 || t > 1) continue;
      const edge = s - (road.w || 8) / 2;
      if (best < 0 || edge < best) best = edge;
    }
  }
  return best;
}

// ---------------------------------------------------------------------------------------------------------------------
// The footprint as rectangles: rasterised at half a meter in its box's frame, then the largest rectangle inside it (the
// main block, at least 3 m a side) and up to three more from what's left (wings, at least 2 m a side), each edge snapped
// to the footprint's own corner lines so they meet its walls exactly.
const GRID = 0.5;
function largestRect(grid, nu, nv, minU, minV) {
  const h = new Int16Array(nu);
  const st = [];
  let best = null, bestA = 0;
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) h[i] = grid[j * nu + i] ? h[i] + 1 : 0;
    st.length = 0;
    for (let i = 0; i <= nu; i++) {
      const hi = i < nu ? h[i] : 0;
      let start = i;
      while (st.length && st[st.length - 1][1] >= hi) {
        const [s, hh] = st.pop();
        const w = i - s;
        if (w >= minU && hh >= minV && w * hh > bestA) { bestA = w * hh; best = { i0: s, i1: i, j0: j - hh + 1, j1: j + 1 }; }
        start = s;
      }
      st.push([start, hi]);
    }
  }
  return best;
}

function decompose(loc, L, W) {
  const nu = Math.max(1, Math.round(L / GRID)), nv = Math.max(1, Math.round(W / GRID));
  const du = L / nu, dv = W / nv;
  const grid = new Uint8Array(nu * nv);
  for (let j = 0; j < nv; j++) {
    const v = -W / 2 + (j + 0.5) * dv;
    const xs = [];
    for (let k = 0, m = loc.length - 1; k < loc.length; m = k++) {
      const a = loc[m], b = loc[k];
      if ((a.v > v) !== (b.v > v)) xs.push(a.u + ((v - a.v) / (b.v - a.v)) * (b.u - a.u));
    }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const i0 = Math.max(0, Math.ceil((xs[k] + L / 2) / du - 0.5));
      const i1 = Math.min(nu - 1, Math.floor((xs[k + 1] + L / 2) / du - 0.5));
      for (let i = i0; i <= i1; i++) grid[j * nu + i] = 1;
    }
  }
  const us = loc.map((p) => p.u), vs = loc.map((p) => p.v);
  const snap = (x, list) => {
    let best = x, d = 0.6;
    for (const c of list) if (Math.abs(c - x) < d) { d = Math.abs(c - x); best = c; }
    return best;
  };
  const take = (r) => {
    for (let j = r.j0; j < r.j1; j++) for (let i = r.i0; i < r.i1; i++) grid[j * nu + i] = 0;
    return {
      u0: snap(-L / 2 + r.i0 * du, us), u1: snap(-L / 2 + r.i1 * du, us),
      v0: snap(-W / 2 + r.j0 * dv, vs), v1: snap(-W / 2 + r.j1 * dv, vs)
    };
  };
  const main = largestRect(grid, nu, nv, Math.ceil(3 / du), Math.ceil(3 / dv));
  if (!main) return [{ u0: -L / 2, u1: L / 2, v0: -W / 2, v1: W / 2 }];
  const rects = [take(main)];
  for (let k = 0; k < 3; k++) {
    const w = largestRect(grid, nu, nv, Math.ceil(2 / du), Math.ceil(2 / dv));
    if (!w || (w.i1 - w.i0) * du * (w.j1 - w.j0) * dv < 6) break;
    const r = take(w);
    if (r.u1 - r.u0 > 1.5 && r.v1 - r.v0 > 1.5) rects.push(r);
  }
  return rects;
}

// ---------------------------------------------------------------------------------------------------------------------
// The roof shapes OpenStreetMap's mappers tagged: [x, z, shape] in 20 m cells (1 gabled, 2 hipped, 3 flat, 4 gambrel,
// 5 half-hipped, 6 skillion)
const ROOF_CELL = 20;
let roofGrid = new Map();
export function setRoofShapes(data) {
  roofGrid = new Map();
  for (let i = 0; data && i + 2 < data.length; i += 3) {
    const k = Math.floor(data[i] / ROOF_CELL) * 100000 + Math.floor(data[i + 1] / ROOF_CELL);
    if (!roofGrid.has(k)) roofGrid.set(k, []);
    roofGrid.get(k).push(data[i], data[i + 1], data[i + 2]);
  }
}
function taggedRoof(ring, cx, cz, grid = roofGrid) {
  const ix = Math.floor(cx / ROOF_CELL), iz = Math.floor(cz / ROOF_CELL);
  for (let a = ix - 1; a <= ix + 1; a++) for (let b = iz - 1; b <= iz + 1; b++) {
    const list = grid.get(a * 100000 + b);
    for (let i = 0; list && i < list.length; i += 3) if (insideRing(ring, list[i], list[i + 1])) return list[i + 2];
  }
  return 0;
}

// How each house and shopfront really looks (data/building-looks.json, build-building-looks.py): the assessor's year
// built and storeys, and what Jev saw in a Mapillary street photo. [x, z, code] with (x, z) inside the footprint, in
// the roof shapes' 20 m cells; a field left 0 keeps the generated look.
// House code, from bit 0: material 3 (1 clapboard … 5 shakes), color 6 (1 + index into that material's palette),
// porch 2, shutters 2, dormers 2 (1 no, 2 yes), roof 3 (as tagged roofs), storeys 3 (1, 1.5, 2, split level), year 7
// ((year - 1800) / 2). Shop code: facade 3, awning 2, display windows 2 (1 small, 2 medium, 3 large), frame color 4.
let houseLooks = new Map(), shopLooks = new Map();
function lookGrid(data) {
  const grid = new Map();
  for (let i = 0; data && i + 2 < data.length; i += 3) {
    const k = Math.floor(data[i] / ROOF_CELL) * 100000 + Math.floor(data[i + 1] / ROOF_CELL);
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(data[i], data[i + 1], data[i + 2]);
  }
  return grid;
}
export function setBuildingLooks(data) {
  houseLooks = lookGrid(data && data.houses);
  shopLooks = lookGrid(data && data.shops);
}
// Each house's roof as the USGS's 2016 aerial LiDAR measured it (build-lidar-roofs.py, data/lidar-roofs.bin.gz): one
// Uint32 per survey building, in REAL_BUILDINGS' order (r.id), 0 where the fit wasn't sure. Shape in bits 0-2 (as
// tagged roofs), the ridge's direction in x, z in 3-9 (1.5° steps), pitch (tan, 0.025 steps) in 10-15 (a skillion's in
// 10-14, bit 15 set when its high side is left of the ridge), eave and rise (peak - eave) over the ground in dm, 16-23
// and 24-31. Read straight from the array: nothing per house is kept.
let lidarRoofs = null;
export function setLidarRoofs(arr) { lidarRoofs = arr; }
// The file's words ('LRF1', count, then the count's Uint32s), or null where it's missing or not for these buildings;
// each survey building with a fit gets its index as r.id, which the house records copied from it carry
export async function readLidarRoofs(bytes) {
  if (!bytes) return null;
  let data = new Uint8Array(bytes);
  if (data[0] === 0x1f && data[1] === 0x8b) {
    data = new Uint8Array(await new Response(new Response(data).body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  }
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (data.length < 8 || view.getUint32(0, true) !== 0x3146524c) return null;
  const count = view.getUint32(4, true);
  if (count !== REAL_BUILDINGS.length || data.length < 8 + count * 4) return null;
  const words = new Uint32Array(data.buffer.slice(data.byteOffset + 8, data.byteOffset + 8 + count * 4));
  // (only those with a fit: an index on all 35,000 would give each a property store of its own)
  for (let i = 0; i < count; i++) if (words[i]) REAL_BUILDINGS[i].id = i;
  return words;
}
// the fit for record r in the house's frame (its u axis ux, uz; v is (-uz, ux)), or null
function lidarRoof(r, ux, uz) {
  const w = lidarRoofs && r.id >= 0 && r.id < lidarRoofs.length ? lidarRoofs[r.id] : 0;
  if (!w) return null;
  const shape = w & 7, skillion = shape === 6, a = (w >> 3 & 127) * 1.5 * Math.PI / 180;
  const rx = Math.cos(a), rz = Math.sin(a);
  const along = Math.abs(rx * ux + rz * uz) >= Math.abs(rz * ux - rx * uz) ? 'u' : 'v';
  // a skillion's high side along the axis across its ridge (u or v), +1 or -1
  const hx = w & 1 << 15 ? -rz : rz, hz = w & 1 << 15 ? rx : -rx;
  const high = Math.sign(along === 'u' ? hz * ux - hx * uz : hx * ux + hz * uz) || 1;
  return { shape, along, high, pitch: (w >> 10 & (skillion ? 31 : 63)) * 0.025, eave: (w >>> 16 & 255) / 10, rise: (w >>> 24) / 10 };
}

export function shopLook(b) {
  for (const p of b.polygons) {
    const code = taggedRoof(p.outer, b.cx, b.cz, shopLooks);
    if (code) return code;
  }
  return 0;
}

// ---------------------------------------------------------------------------------------------------------------------
// Wall shader

// Share of a pixel's footprint w around x that lies in [a, b] (an anti-aliased box, not repeating)
const box = (x, a, b, w) => clamp(min(x.add(w.mul(0.5)), float(b)).sub(max(x.sub(w.mul(0.5)), float(a))).div(w), 0.0, 1.0);

let paletteTex = null;
function paletteTexture() {
  if (paletteTex) return paletteTex;
  const data = new Uint8Array(16 * 2 * 4);
  [TRIM, ACCENT].forEach((list, row) => list.forEach((hex, i) => {
    const o = (row * 16 + i) * 4;
    data[o] = (hex >> 16) & 255; data[o + 1] = (hex >> 8) & 255; data[o + 2] = hex & 255; data[o + 3] = 255;
  }));
  paletteTex = new THREE.DataTexture(data, 16, 2);
  paletteTex.colorSpace = THREE.SRGBColorSpace;
  paletteTex.magFilter = paletteTex.minFilter = THREE.NearestFilter;
  paletteTex.needsUpdate = true;
  return paletteTex;
}

// A single repeat spans a one-car door. Paint the bevels, rails and panes
// once. Mipmaps keep the moulding on distant garages from breaking up.
function garagePanels() {
  const canvas = document.createElement('canvas');
  canvas.width = 256; canvas.height = 512;
  const g = canvas.getContext('2d');
  const rect = (paint, x, y, w, h) => {
    g.fillStyle = paint;
    g.fillRect(x, y, w, h);
  };
  const shade = (y, h, a, b) => {
    const paint = g.createLinearGradient(0, y, 0, y + h);
    paint.addColorStop(0, a); paint.addColorStop(1, b);
    return paint;
  };
  // Pressed steel sections with an optional top row of divided lights.
  // The fifth course covers the foundation revealed on downhill lots.
  for (const base of [0, 256]) {
    rect('#696760', 0, base, 256, 256);
    for (let row = 0; row < 5; row++) {
      const y = base + row * 51;
      rect(shade(y, 50, '#cac6bb', '#eae7dc'), 0, y + 1, 256, 49);
      rect('#faf7ee', 0, y + 2, 256, 2);
      for (let x = 7; x < 250; x += 64) {
        rect(shade(y + 6, 39, '#898580', '#f5f1e6'), x, y + 6, 50, 39);
        if (base && !row) {
          rect('#484842', x + 2, y + 8, 46, 34);
          rect(shade(y + 10, 30, '#788c94', '#2b3537'), x + 4, y + 10, 42, 30);
          rect('#dedacf', x + 24, y + 9, 2, 32);
          rect('#dedacf', x + 3, y + 22, 44, 2);
        } else {
          rect(shade(y + 10, 31, '#faf7ec', '#a49f94'), x + 4, y + 10, 42, 31);
          rect('#e1ddd1', x + 7, y + 13, 36, 25);
        }
      }
    }
    rect('#645f57', 116, base + 153, 24, 4);
    rect('#292a26', 118, base + 151, 20, 4);
    rect('#373632', 0, base + 251, 256, 5);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = false;
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

const richHomes = TIER.name === 'full' || TIER.name === 'light';

function createHouseWallMaterial() {
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.82, metalness: 0.0 });
  const info = attribute('wallInfo', 'vec4'); // meters along, meters up, wall length, kind
  // seed, eaves (meters up), a garage door's start & end along the wall; on gables and dormers z is -1 and w their height
  const house = varying(attribute('houseInfo', 'vec4'))
    .setInterpolation(THREE.InterpolationSamplingType.FLAT, THREE.InterpolationSamplingMode.EITHER);
  const style = attribute('houseStyle', 'vec4'); // wall material, trim color, door & shutter color, foundation height
  const siding = attribute('color', 'vec3');
  const u = info.x, v = info.y, len = info.z, kind = info.w;
  const seed = house.x, eave = house.y, fh = style.w, matKind = style.x;
  const fwU = max(fwidth(u), 0.002), fwV = max(fwidth(v), 0.002);
  const kindIs = (k) => step(abs(kind.sub(k)), 0.1);
  const matIs = (k) => step(abs(matKind.sub(k)), 0.1);
  const isEntry = kindIs(K_ENTRY), gableDoor = kindIs(K_GABLE_DOOR);
  const isDoorWall = max(kindIs(K_FRONT), isEntry), isFacade = kindIs(K_FACADE), isGable = max(kindIs(K_GABLE), gableDoor);
  const isDormer = kindIs(K_DORMER), isCheek = kindIs(K_CHEEK), isBlank = kindIs(K_BLANK);
  const frontLike = max(isDoorWall, isFacade);
  const storeyWall = max(frontLike, kindIs(K_WALL));
  const onGround = float(1.0).sub(max(isDormer, isCheek));
  const pal = paletteTexture();
  const trimColor = texture(pal, vec2(style.y.add(0.5).div(16.0), 0.25)).rgb;
  const accent = texture(pal, vec2(style.z.add(0.5).div(16.0), 0.75)).rgb;
  // this house's own window sizes, spacing, sashes and shutters
  const r1 = fract(seed.mul(1.913)), r2 = fract(seed.mul(3.171)), r3 = fract(seed.mul(5.337));
  const r4 = fract(seed.mul(7.719)), r5 = fract(seed.mul(2.713));

  // Standalone garages use four full courses under their lower eaves.
  // Leave the taller attached openings and their upstairs windows in place.
  const gd0 = house.z, gd1 = house.w;
  const hasGarage = step(0.0, gd0);
  const head = mix(2.75, eave.sub(GARAGE_RETURN).clamp(1.8, GARAGE_HEAD), isBlank);
  const garageDoor = box(u, gd0, gd1, fwU).mul(box(v, -0.6, head, fwV)).mul(hasGarage);
  const garageTrim = box(u, gd0.sub(0.15), gd1.add(0.15), fwU).mul(box(v, -0.6, head.add(0.15), fwV)).mul(hasGarage);
  let doorFinish;
  if (TIER.name === 'full' || TIER.name === 'light') {
    const width = gd1.sub(gd0).max(2.2);
    const s = u.sub(gd0).div(width).mul(step(4.5, width).add(1));
    const down = head.sub(v);
    const t = down.div(head.mul(3.35 / 2.75)).clamp(0.006, 0.994).add(step(0.42, r3)).mul(0.5);
    const enamel = texture(garagePanels(), vec2(s, t)).rgb;
    const jamb = min(u.sub(gd0), gd1.sub(u));
    const reveal = smoothstep(0.0, 0.075, jamb).mul(smoothstep(0.0, 0.2, down));
    const paint = mix(vec3(1.0), trimColor, r1.mul(0.38));
    doorFinish = enamel.mul(paint).mul(reveal.mul(0.72).add(0.28));
  } else {
    const panelLine = smoothstep(0.0, 0.06, fract(v.sub(0.5).div(0.56))).mul(0.25).add(0.75);
    doorFinish = color(0xe9e6dc).mul(panelLine);
  }

  // Storey walls: windows evenly along, closer on the front; storeys 2.8 m from the top of the foundation. The door
  // wall has an odd number of bays, the door in the middle one.
  const sp0 = mix(mix(float(3.7), float(5.3), r1), mix(float(3.0), float(4.1), r1), frontLike);
  const nEven = max(float(1.0), floor(len.div(sp0).add(0.5)));
  // Even a narrow bungalow can fit a door with a sash either side.
  // Reserve the centre for the door, lamp and number plate. A shorter
  // entrance on a wing still has just the door.
  const flankRoom = step(5.56, len);
  const nOdd = max(flankRoom, floor(len.div(sp0.mul(2)))).mul(2).add(1);
  const n = mix(nEven, nOdd, isDoorWall);
  const spacing = len.div(n);
  const col = floor(u.div(spacing));
  const x = fract(u.div(spacing)).sub(0.5).mul(spacing); // meters from the bay's middle
  const vs = v.sub(fh);
  const row = floor(vs.div(2.8));
  const y = fract(vs.div(2.8)).mul(2.8); // meters up its storey
  // Fit whole windows beside the garage trim. Keep the upper windows
  // aligned with them and leave the front door centred in its own bay.
  const entryCol = isDoorWall.mul(step(abs(col.sub(floor(n.mul(0.5)))), 0.1));
  const start = col.mul(spacing);
  const left = clamp(gd0.sub(0.15).sub(start), 0.0, spacing);
  const right = clamp(start.add(spacing).sub(gd1.add(0.15)), 0.0, spacing);
  // Use the wider end of a bay, or both ends if each has two metres.
  const useRight = mix(step(left, right), step(0.0, x), step(2.0, min(left, right)));
  const room = mix(left, right, useRight);
  const fits = step(2.0, room);
  const flank = hasGarage.mul(fits).mul(step(room.add(0.001), spacing)).mul(float(1.0).sub(entryCol));
  const span = mix(spacing, room, flank);
  const sashX = x.add(float(0.5).sub(useRight).mul(spacing.sub(span)));
  // Where the garage fills the bay, leave the upstairs windows alone.
  const blocked = hasGarage.mul(step(row, 0.1)).mul(float(1.0).sub(fits));

  // (Lamp: tall double-hung sashes, about 1.6 m by 0.85, as the town's older houses have, not near-square ones)
  // Lower eaves get a shorter opening, with the sill and head trim
  // entirely on the wall. Leave genuinely shallow rows solid.
  const clear = eave.sub(fh).sub(row.mul(2.8));
  const winTop = min(mix(float(2.3), float(2.5), r3), clear.sub(0.28)).max(1.32);
  const winBot = min(mix(float(0.85), float(0.72), r3), winTop.mul(0.39));
  const paired = step(r5, 0.3).mul(frontLike).mul(step(2.36, span));
  const hwBase = mix(float(0.38), float(0.5), r2);
  const space = min(span.mul(0.5).sub(0.32), spacing.sub(isDoorWall.mul(1.43)));
  const hw = min(mix(hwBase, hwBase.mul(2.0).add(0.05), paired), space).max(0.2);
  const rowFits = step(1.60, clear).mul(step(0.0, vs));
  const isDoorBay = entryCol.mul(step(row, 0.1));
  // the front door has its own fit, whatever the windows beside it need: its trim under the eaves, or rising into the
  // gable over it (K_ENTRY); the builder (DOOR_NEED) makes sure of it before it puts steps and a walk to it
  const doorFits = max(step(fh.add(DOOR_NEED - 0.03), eave), isEntry).mul(step(0.0, vs));
  // where the door is: its bay's middle on the wall, the gable's middle over a K_ENTRY wall; meters up from the floor
  const doorHere = max(isDoorBay.mul(doorFits), gableDoor);
  const dX = mix(x, u.sub(len.mul(0.5)), gableDoor), dY = vs;
  const colKeep = max(max(frontLike, flank), step(0.35, fract(sin(col.mul(12.9898).add(seed.mul(7.31)).add(len.mul(3.7))).mul(43758.5453))));
  const wallShow = storeyWall.mul(step(2.0, len)).mul(rowFits).mul(colKeep).mul(float(1.0).sub(blocked));

  // Gables: an attic window (a pair on a wide one) where it fits under the slope; house.w is the gable's height
  const rh = house.w;
  const gx = u.sub(len.mul(0.5)), gy = v.sub(eave);
  const gPaired = step(7.0, len).mul(step(3.2, rh));
  const ghwBase = mix(float(0.32), float(0.46), r2);
  const ghw = mix(ghwBase, ghwBase.mul(2.0).add(0.05), gPaired);
  // (over a door that rises into the gable, the attic window stands clear above the door's trim, or there's none)
  const gyb = max(mix(float(0.45), float(0.65), r4), fh.add(2.54).sub(eave).mul(gableDoor));
  const gyt = min(gyb.add(1.45), rh.mul(float(1.0).sub(ghw.add(0.3).div(len.mul(0.5)))));
  const gShow = isGable.mul(step(0.8, gyt.sub(gyb)));

  // Dormers: their face filled with windows; house.w is the face's height
  const dn = max(float(1.0), floor(len.div(1.35)));
  const dsp = len.div(dn);
  const dx = fract(u.div(dsp)).sub(0.5).mul(dsp);
  const dhw = min(float(0.42), dsp.mul(0.5).sub(0.16));
  const dShow = isDormer.mul(step(0.9, rh));

  const sel = (a, b, c) => mix(mix(a, b, isGable), c, isDormer);
  const WX = sel(sashX, gx, dx), WY = sel(y, gy, v), WHW = sel(hw, ghw, dhw);
  const WYB = sel(winBot, gyb, float(0.28)), WYT = sel(winTop, gyt, rh.sub(0.22));
  const pairedW = sel(paired, gPaired, float(0.0));
  const show = max(max(wallShow.mul(float(1.0).sub(isDoorBay)), gShow), dShow);

  const winOpen = box(WX, WHW.negate(), WHW, fwU).mul(box(WY, WYB, WYT, fwV)).mul(show);
  const winTrim = max(
    box(WX, WHW.negate().sub(0.13), WHW.add(0.13), fwU).mul(box(WY, WYB.sub(0.1), WYT.add(0.13), fwV)),
    box(WX, WHW.negate().sub(0.2), WHW.add(0.2), fwU).mul(box(WY, WYB.sub(0.17), WYB.sub(0.08), fwV))
  ).mul(show);
  // the sash's meeting rail, the middle muntin (a mullion between a pair), divided lights up top on some
  const mid = WYB.add(WYT).mul(0.5).add(0.1);
  const lightW = WHW.mul(2.0).div(mix(float(3.0), float(6.0), pairedW));
  const lightD = abs(fract(WX.add(WHW).div(lightW).add(0.5)).sub(0.5)).mul(lightW);
  // (one-over-one: a meeting rail across, an upright only as the mullion between a pair)
  const muntin = max(max(box(WY, mid.sub(0.04), mid.add(0.04), fwV), box(WX, float(-0.06), float(0.06), fwU).mul(step(0.5, pairedW))),
    step(r4, 0.5).mul(step(mid, WY)).mul(step(lightD, 0.02)));
  // shutters beside the windows of some clapboard and brick houses
  const sw = WHW.mul(0.92);
  const shutterFits = step(WHW.add(sw).add(0.24), span.mul(0.5))
    .mul(step(WHW.add(sw).add(0.15).add(isDoorWall.mul(1.23)), spacing));
  const shutter = shutterFits.mul(step(0.68, r5)).mul(step(matKind, 1.5)).mul(float(1.0).sub(pairedW)).mul(storeyWall)
    .mul(box(abs(WX), WHW.add(0.15), WHW.add(0.15).add(sw), fwU)).mul(box(WY, WYB, WYT, fwV)).mul(wallShow).mul(float(1.0).sub(isDoorBay));
  const louver = smoothstep(0.0, 0.3, fract(WY.div(0.07))).mul(0.25).add(0.75);
  // the front door, glazed at the top on some
  const doorOpen = box(dX, -0.48, 0.48, fwU).mul(box(dY, 0.0, 2.08, fwV)).mul(doorHere);
  const doorTrim = box(dX, -0.62, 0.62, fwU).mul(box(dY, 0.0, 2.24, fwV)).mul(doorHere);
  const glazed = step(r3, 0.55);
  const bars = max(box(dY, 1.56, 1.59, fwV), box(abs(dX), 0.088, 0.112, fwU));
  const divided = bars.mul(step(0.32, r1));
  const leaf = richHomes ? doorPaint(dX, dY, glazed, accent) : accent;
  const doorGlass = box(dX, -0.3, 0.3, fwU).mul(box(dY, 1.3, 1.85, fwV)).mul(glazed).mul(doorOpen)
    .mul(divided.oneMinus());

  // Wall surfaces: clapboard, brick in running bond, coursed stone, stucco, cedar shakes; fine joints fade out far off
  const fadeFine = float(1.0).sub(smoothstep(0.012, 0.035, max(fwU, fwV)));
  const fadeCoarse = float(1.0).sub(smoothstep(0.03, 0.09, max(fwU, fwV)));
  const mortar = color(0x897e70);
  const lap = fract(v.div(0.18));
  const board = smoothstep(0.78, 1, lap).mul(-0.23).add(1.02).add(smoothstep(0.0, 0.055, lap).oneMinus().mul(0.09));
  const clap = siding.mul(mix(float(0.97), board, fadeCoarse));
  const bRow = floor(v.div(0.0762));
  const bU = u.div(0.203).add(mod(bRow, 2.0).mul(0.5));
  const bVar = fract(sin(bRow.mul(12.9898).add(floor(bU).mul(78.233)).add(seed)).mul(43758.5453));
  const bMortar = max(filteredPulse(v.div(0.0762), 0.0, 0.115, fwV.div(0.0762)),
    filteredPulse(bU, 0.0, 0.046, fwU.div(0.203)));
  const bClay = siding.mul(bVar.mul(0.46).add(0.77));
  const brick = mix(mix(siding, mortar, 0.15), mix(bClay, mortar, bMortar), fadeCoarse);
  // (Lamp: random-coursed fieldstone and rubble, as Ann Arbor's stone houses and foundations are: courses about 0.23 m,
  // stepped up and down a little every half metre so no joint runs the length of a wall, stones 0.3 to 0.6 m long, each
  // its own shade of tan, gray or rust, in dark recessed mortar; not even gray blocks in pale joints, which read as
  // cinder block)
  const sCol = floor(u.div(0.47));
  const sV = v.add(fract(sin(sCol.mul(31.7).add(seed)).mul(4375.85)).sub(0.5).mul(0.09)).div(0.23);
  const sRow = floor(sV);
  const sRowH = fract(sin(sRow.mul(17.13).add(seed)).mul(4375.85));
  const sU = u.div(sRowH.mul(0.3).add(0.3)).add(sRowH.mul(7.0));
  const sVar = fract(sin(sRow.mul(12.9898).add(floor(sU).mul(78.233)).add(seed.mul(1.7))).mul(43758.5453));
  const sHue = fract(sVar.mul(7.31));
  const sMortar = max(smoothstep(0.1, 0.04, fract(sV)), smoothstep(0.08, 0.03, fract(sU)));
  const sTint = mix(vec3(1.06, 0.98, 0.88), mix(vec3(0.9, 0.93, 0.97), vec3(1.08, 0.9, 0.78), step(0.7, sHue)), step(0.45, sHue));
  const stoneOf = (base) => mix(mix(base, base.mul(0.6), 0.15),
    mix(base.mul(sTint).mul(sVar.mul(0.36).add(0.78)), base.mul(0.5), sMortar), fadeCoarse);
  const stucco = siding.mul(sin(u.mul(3.1).add(sin(v.mul(2.3)).mul(2.0))).mul(0.025).add(0.97));
  const kRow = floor(v.div(0.19));
  const kU = u.div(0.24).add(fract(kRow.mul(0.37)));
  const kVar = fract(sin(kRow.mul(12.9898).add(floor(kU).mul(78.233)).add(seed)).mul(43758.5453));
  const shake = siding.mul(kVar.mul(0.25).add(0.85)).mul(smoothstep(0.0, 0.3, fract(v.div(0.19))).mul(0.18).add(0.82))
    .mul(float(1.0).sub(step(fract(kU), 0.06).mul(0.4).mul(fadeFine)));
  // clapboard houses often have shingled gables
  const shingledGable = isGable.mul(matIs(M_CLAP)).mul(step(r4, 0.55));
  const shakes = max(matIs(M_SHAKE), shingledGable);
  const finish = richHomes ? cladding(u.mul(0.43).add(seed), v.mul(0.49)) : vec2(0.5);
  const grit = finish.x.sub(0.5);
  const mottling = finish.y.sub(0.5);
  const weathered = richHomes ? cladding(u.mul(0.14), v.mul(0.089).add(seed)).y.sub(0.5) : float(0);
  const grain = grit.mul(0.22).add(mottling.mul(0.15)).add(weathered.mul(0.19));


  const corner = max(step(u, 0.14), step(len.sub(0.14), u)).mul(max(storeyWall, isBlank)).mul(max(matIs(M_CLAP), matIs(M_SHAKE)));
  const frieze = step(eave.sub(0.19), v).mul(storeyWall).mul(float(1.0).sub(doorTrim));
  const foundation = step(v, fh).mul(onGround);
  const stoneFoundation = step(fract(seed.mul(9.13)), 0.45);
  // One stable room per opening. A gable can cross both a bay and a
  // storey boundary. Neither should turn off half of its lights.
  const roomX = sel(col, float(0), floor(u.div(dsp)));
  const roomY = row.mul(storeyWall);
  const key = roomX.mul(12.99).add(roomY.mul(78.23)).add(seed.mul(3.7)).add(floor(kind.add(0.5)).mul(5.1));
  const salt = fract(sin(key).mul(43758.5));
  const lit = step(0.6, salt);

  const nightFactor = smoothstep(0.7, 1.45, cityUniforms.uInteriorGlow);
  // (the panes catch the sky: a mid blue-grey, lighter toward the top, not black holes)
  const glassColor = mix(color(0x2c3640), color(0x5a6874), smoothstep(WYB.add(0.2), WYT, WY));
  const glass = winOpen.mul(float(1.0).sub(muntin));
  // Before Christmas (holidays.js): a lit tree behind one of the front's ground floor windows at some houses, an electric
  // candle on each sill of the front at others, and a wreath on the door at many
  const festive = cityUniforms.uFestive;
  const rx = fract(seed.mul(11.37).add(0.31)), rw = fract(seed.mul(4.91).add(0.17));
  const front0 = frontLike.mul(wallShow).mul(float(1.0).sub(isDoorBay));
  const treeBay = mix(float(0.0), n.sub(1.0), step(0.5, fract(seed.mul(8.3))));
  const treeWin = festive.mul(max(isDoorWall, step(fract(len.mul(3.7).add(seed)), 0.5))).mul(front0).mul(step(abs(row), 0.1)).mul(step(abs(col.sub(treeBay)), 0.1)).mul(step(rx, 0.4));
  // It stands half a metre inside. Both pushWall and wallPoly measure
  // the horizontal coordinate along (-normal.z, 0, normal.x).
  const eye = normalize(positionWorld.sub(cameraPosition));
  const along = vec3(normalWorldGeometry.z.negate(), 0, normalWorldGeometry.x);
  const back = float(0.5).div(max(abs(dot(eye, normalWorldGeometry)), 0.25));
  const tX = WX.add(dot(eye, along).mul(back)), tY = y.add(eye.y.mul(back));
  const tH = tY.div(2.05), tier = fract(tH.mul(5.0));
  const tWide = max(float(1.0).sub(tH).mul(0.68).mul(float(1.12).sub(tier.mul(0.3))), 0.0);
  const treeShape = smoothstep(fwU, fwU.negate(), abs(tX).sub(tWide)).mul(step(tH, 1.0));
  const treeStar = step(abs(tX).add(abs(tY.sub(2.12))), 0.1);
  const tG = vec2(tX, tY).div(0.13), tId = floor(tG);
  const tB = fract(sin(tId.x.mul(12.99).add(tId.y.mul(78.23)).add(seed)).mul(43758.5));
  const tD = length(fract(tG).sub(0.5).add(vec2(tB.sub(0.5), fract(tB.mul(7.3)).sub(0.5)).mul(0.4)));
  const tFine = float(1.0).sub(smoothstep(0.02, 0.06, max(fwU, fwV)));
  const tBulb = mix(float(0.14), smoothstep(0.26, 0.12, tD).mul(step(0.25, tB)).add(smoothstep(0.8, 0.0, tD).mul(0.12)), tFine);
  const tHue = fract(tB.mul(31.7));
  const tMany = mix(mix(mix(vec3(1.0, 0.12, 0.08), vec3(0.12, 0.95, 0.22), step(0.25, tHue)), vec3(0.2, 0.4, 1.0), step(0.5, tHue)), vec3(1.0, 0.6, 0.12), step(0.75, tHue));
  const tBulbCol = mix(vec3(1.0, 0.72, 0.38), mix(vec3(0.62, 0.45, 0.4), tMany, tFine), step(0.45, fract(seed.mul(6.7))));
  const treeMask = treeWin.mul(glass).mul(max(treeShape, treeStar)).toVar();
  const treeGlow = mix(tBulbCol.mul(tBulb).mul(2.6), vec3(2.2, 1.6, 0.7), treeStar).toVar();
  // candles, a pair's in the middle of each sash
  const candle = festive.mul(front0).mul(glass).mul(step(0.4, rx)).mul(step(rx, 0.62));
  const cX = abs(mix(WX, abs(WX).sub(WHW.mul(0.5)), step(0.5, pairedW))), cY = WY.sub(WYB);
  const candleStick = candle.mul(step(cX, 0.022)).mul(step(cY, 0.24));
  const flame = candle.mul(float(1.0).sub(smoothstep(0.0, 1.0, length(vec2(cX.div(max(float(0.028), fwU)), cY.sub(0.28).div(max(float(0.045), fwV)))))));
  const halo = candle.mul(pow(max(float(1.0).sub(length(vec2(cX, cY.sub(0.28))).div(0.3)), 0.0), 2.0)).mul(0.3);
  // in the nights of Hanukkah, at a few other houses, a menorah on the sill of that window
  const jewish = step(0.62, rx).mul(step(rx, 0.68)).mul(step(0.5, cityUniforms.uMenorah));
  const menorahWin = jewish.mul(isDoorWall).mul(front0).mul(step(abs(row), 0.1)).mul(step(abs(col.sub(treeBay)), 0.1)).mul(glass);
  // (a pair of sashes has it in the one on the left of the wall)
  const menorah = menorahNodes(WX.add(WHW.mul(0.5).mul(step(0.5, pairedW))).negate(), WY.sub(WYB), max(fwU, fwV));
  const menorahBody = menorahWin.mul(max(menorah.body, menorah.candles)), menorahFire = menorahWin.mul(menorah.flame);
  // the wreath
  const wP = vec2(dX, dY.sub(1.56)), wR = length(wP);
  const wLeaf = sin(wP.x.mul(97.0).add(sin(wP.y.mul(71.0)).mul(3.0))).mul(sin(wP.y.mul(89.0))).mul(0.5).add(0.5);
  const wOn = festive.mul(step(rw, 0.55)).mul(float(1.0).sub(step(0.62, rx).mul(step(rx, 0.68)))).mul(doorHere);
  const wreath = wOn.mul(step(abs(wR.sub(0.21)), wLeaf.mul(0.025).add(0.06)));
  const bowP = vec2(dX, dY.sub(1.36));
  const wBow = wOn.mul(max(step(abs(abs(bowP.x).sub(0.06)).div(0.06).add(abs(bowP.y).div(0.05)), 1.0), step(abs(bowP.x).sub(0.015).sub(bowP.y.negate().mul(0.25)).abs(), 0.02).mul(step(bowP.y, 0.0)).mul(step(-0.17, bowP.y))));
  const wBerry = wOn.mul(step(length(fract(wP.div(0.11)).sub(0.5)), 0.17)).mul(step(abs(wR.sub(0.21)), 0.05)).mul(tFine);

  // Shadows where the sill projects beyond its trim, under the eaves
  // and where the cladding meets the foundation.
  const below = WYB.sub(WY).sub(0.15);
  const sill = smoothstep(-0.015, 0.04, below).mul(smoothstep(0.04, 0.20, below).oneMinus())
    .mul(smoothstep(WHW.add(0.14), WHW.add(0.29), abs(WX)).oneMinus()).mul(show);
  const underEave = smoothstep(0.0, 0.68, eave.sub(v)).oneMinus().mul(max(storeyWall, isBlank));
  const skirt = smoothstep(0, 0.36, fh.sub(v)).oneMinus().mul(foundation);
  const ledge = sill.mul(0.41).add(underEave.mul(0.245).mul(doorTrim.oneMinus())).add(skirt.mul(0.24));
  const stain = smoothstep(-0.21, 0.84, v.add(mottling.mul(0.29))).oneMinus().mul(onGround).mul(0.17);
  const paint = max(max(doorTrim, winTrim), max(corner, frieze));
  mat.colorNode = Fn(() => {
    let c = clap;
    c = mix(c, brick, matIs(M_BRICK));
    c = mix(c, stoneOf(siding), matIs(M_STONE));
    c = mix(c, stucco, matIs(M_STUCCO));
    c = mix(c, shake, shakes);
    c = c.mul(grain.add(1).mul(sill.mul(-0.34).add(1)));
    c = mix(c, trimColor, max(corner, frieze));
    c = mix(c, accent.mul(louver), shutter);
    c = mix(c, trimColor, max(winTrim, doorTrim));
    c = mix(c, localReflections ? glassColor.mul(0.13) : glassColor, glass);
    c = mix(c, vec3(0.025, 0.085, 0.038).mul(float(1.2).sub(tier.mul(0.6))).add(glassColor.mul(0.2)), treeMask);
    c = mix(c, vec3(0.8, 0.78, 0.7), candleStick);
    c = mix(c, mix(vec3(0.42, 0.29, 0.09), vec3(0.7, 0.75, 0.9), menorah.candles), menorahBody);
    c = mix(c, trimColor, winOpen.mul(muntin));
    c = mix(c, leaf, doorOpen);
    c = mix(c, glassColor, doorGlass);
    c = mix(c, vec3(0.02, 0.085, 0.03).mul(wLeaf.add(0.5)), wreath);
    c = mix(c, vec3(0.55, 0.02, 0.03), max(wBow, wBerry));
    c = mix(c, mix(color(0x8e8a83), stoneOf(color(0x8a8278)), stoneFoundation).mul(grain.mul(1.65).add(1)), foundation);
    c = c.mul(stain.oneMinus());
    c = mix(c, trimColor, garageTrim);
    c = mix(c, doorFinish, garageDoor);
    return c;
  })();
  if (richHomes) {
    // Heights in metres. Mipmapped grit and the same joint filters as
    // the colour keep the surface quiet while the camera moves.
    // A short rounded underside rolls the height back to zero at each
    // course. Differentiating a sawtooth left a broken one-pixel seam.
    const bevel = (s) => s.oneMinus().mul(smoothstep(0, 0.105, s)).mul(0.009).mul(fadeCoarse);
    const wood = bevel(lap);
    const mortarDepth = bMortar.mul(-0.0055).mul(fadeCoarse);
    const rubble = sMortar.mul(-0.011).mul(fadeCoarse);
    let height = wood.mul(matIs(M_CLAP)).add(mortarDepth.mul(matIs(M_BRICK))).add(rubble.mul(matIs(M_STONE)));
    height = mix(height, bevel(fract(v.div(0.19))), shakes);
    height = mix(height, rubble.mul(stoneFoundation), foundation).add(grit.mul(0.0016));
    const moulding = max(paint, max(shutter, garageTrim));
    mat.normalNode = bumpNormal(mix(height, float(0.003), moulding).mul(max(winOpen, doorOpen).oneMinus()));
    mat.aoNode = ledge.mul(-0.80).add(1).clamp(0.54, 1);
  }
  mat.roughnessNode = mix(grit.mul(0.12).add(0.82), float(0.155), max(glass, doorGlass));
  // (and the door's lit glass in the wreath's ring and just round it stays dark: lit behind it, the ring read as a
  // glowing halo at night)
  const wreathed = max(max(wreath, max(wBow, wBerry)), wOn.mul(step(wR, 0.3)));
  const windowMask = glass.mul(treeMask.mul(-0.97).add(1)).mul(max(candleStick, menorahBody).oneMinus());
  const lamp = lit.mul(nightFactor);
  const bulb = vec3(1.0, 0.72, 0.42);
  const roomLight = localReflections ? houseGlass(cityUniforms, {
    mask: windowMask, x: WX, y: WY, hw: WHW, bottom: WYB, top: WYT,
    normal: normalWorldGeometry, eye, tangent: along, height: v, salt, lamp,
    dusk: nightFactor, fw: vec2(fwU, fwV), trim: trimColor
  }) : bulb.mul(lamp).mul(0.9);
  const front = max(isDoorWall, gableDoor);
  const wash = richHomes ? porchWash(cityUniforms, u.sub(len.mul(0.5)), vs, front, mat.colorNode) : vec3(0);
  const roomGlow = roomLight.mul(windowMask).add(bulb.mul(doorGlass).mul(wreathed.oneMinus()).mul(nightFactor).mul(0.57)).add(wash);
  mat.emissiveNode = roomGlow.add(vec3(0.1, 0.06, 0.02).mul(menorahBody).mul(nightFactor)).add(treeGlow.mul(treeMask).mul(nightFactor.mul(0.75).add(0.25)))
    .add(vec3(1.0, 0.6, 0.22).mul(flame.mul(2.4).add(halo).add(menorahFire.mul(2.6)).add(menorahWin.mul(menorah.halo))).mul(nightFactor.mul(0.8).add(0.2)));
  return mat;
}

// A painted section between two posts. All streamed squares share the
// template. The square balusters end inside the rails, so omit those caps.
let railPanel, paintedRails;
// Each 250 m square keeps the short list of section centres. Repack
// the two draws only on a change of detail.
const railSets = new WeakMap();
const railAt = new THREE.Vector3(), railScale = new THREE.Vector3(), railUp = new THREE.Vector3(0, 1, 0);
const railRotation = new THREE.Quaternion(), railMatrix = new THREE.Matrix4(), railColor = new THREE.Color();
function putSection(mesh, i, values, o) {
  const length = values[o + 4];
  const lengths = mesh.geometry.attributes.railLen;
  if (lengths) lengths.setX(i, length);
  railAt.set(values[o], values[o + 1], values[o + 2]);
  railRotation.setFromAxisAngle(railUp, values[o + 3]);
  mesh.setMatrixAt(i, railMatrix.compose(railAt, railRotation, railScale.set(length, 0.92, 1)));
  mesh.setColorAt(i, railColor.setRGB(values[o + 5], values[o + 6], values[o + 7]));
}
function selectRails(set, distance, x, z) {
  const { solid, flat, values, flags } = set;
  // A porch may extend past the boundary that holds its house centre.
  if (distance > 90 && !solid.count) return;
  let changed = false;
  for (let i = 0, o = 0; i < flags.length; i++, o += 8) {
    const px = values[o], pz = values[o + 2];
    const r = flags[i] ? 60 : 51;
    const near = (px - x) ** 2 + (pz - z) ** 2 < r * r;
    if (+near !== flags[i]) { flags[i] = +near; changed = true; }
  }
  if (!changed) return;
  solid.count = flat.count = 0;
  for (let i = 0; i < flags.length; i++) {
    const mesh = flags[i] ? solid : flat;
    putSection(mesh, mesh.count++, values, i * 8);
  }
  for (const mesh of [solid, flat]) {
    mesh.instanceMatrix.needsUpdate = mesh.instanceColor.needsUpdate = true;
  }
  flat.geometry.attributes.railLen.needsUpdate = true;
}
function porchPanel() {
  if (railPanel) return railPanel;
  const parts = [];
  const beam = (x, y, w, h, d, tone, slat = false) => {
    const box = new THREE.BoxGeometry(w, h, d);
    if (slat) {
      const indices = box.index.array;
      box.setIndex([...indices.slice(0, 12), ...indices.slice(24)]);
    }
    const normal = box.attributes.normal, colours = [];
    for (let i = 0; i < normal.count; i++) {
      const v = tone * (normal.getY(i) < 0 ? 0.64 : 1);
      colours.push(v, v, v);
    }
    box.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
    box.deleteAttribute('uv');
    parts.push(box.translate(x, y, 0));
  };
  beam(0, 0.975, 1, 0.05, 0.133, 1);
  beam(0, 0.913, 1, 0.074, 0.094, 0.85);
  beam(0, 0.126, 1, 0.076, 0.082, 0.91);
  for (const x of [-0.481, 0.481]) beam(x, 0.48, 0.038, 0.96, 0.098, 0.94);
  for (let i = 1; i <= 7; i++) beam(i / 8 - 0.5, 0.52, 0.041, 0.722, 0.048, 0.94, true);
  railPanel = mergeGeometries(parts);
  railPanel.userData.keepArrays = railPanel.userData.shared = true;
  return railPanel;
}

// Porch railings on lower tiers: a top and bottom rail with balusters between, cut out of one quad (attribute railLen, meters)
function createRailMaterial() {
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.75, side: THREE.DoubleSide });
  const len = attribute('railLen', 'float');
  const p = uv();
  const m = p.x.mul(len), h = p.y.mul(0.92);
  const balusters = step(h, 0.84).mul(step(0.08, h)).mul(step(abs(fract(m.div(0.15)).sub(0.5)), 0.17));
  const rails = max(step(0.82, h), step(abs(h.sub(0.1)), 0.04));
  const ends = max(step(m, 0.08), step(len.sub(0.08), m));
  mat.colorNode = color(0xffffff);
  mat.opacityNode = max(max(balusters, rails), ends);
  mat.alphaTest = 0.5;
  return mat;
}

let wallMaterial = null, solidMaterial = null, roofMaterial = null, railMaterial = null, stepMaterial = null, lampMaterial = null;
const mailboxGeometry = [null, null];
let trimMaterial = null, mailboxMaterial = null;

// The timber and the baked enamel have different highlights. A post
// gets its street number from the same address as the porch. No plate
// is printed on a house without a known address.
function createMailboxMaterial() {
  if (!richHomes) return new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: .58, metalness: .13 });
  const mat = new THREE.MeshStandardNodeMaterial();
  const finish = attribute('finish', 'vec4'), role = finish.z.mul(255);
  const label = attribute('postLabel', 'vec3');
  const p = positionGeometry;
  const grain = cladding(p.x.add(p.z).mul(3.8).add(label.z), p.y.mul(.31));
  const base = attribute('color', 'vec3');
  const timber = base.mul(grain.x.mul(.58).add(grain.y.mul(.65)).add(.38))
    .mul(smoothstep(.02, .38, p.y).mul(.32).add(.68));
  const paint = mix(mix(color(0x2d343c), color(0x395448), step(.52, label.z)),
    mix(color(0x89362a), color(0xd6d5c8), step(.86, label.z)), step(.69, label.z));
  const stamp = plateFace(label.xy, vec2(uv().x, uv().y.oneMinus()));
  const printed = mix(paint, stamp, step(2.5, role).mul(step(.5, label.x)));
  mat.colorNode = mix(mix(base, timber, step(.5, role)), printed, step(1.5, role));
  mat.roughnessNode = finish.x;
  mat.metalnessNode = finish.y;
  return mat;
}

// The garage doors, in 16 m cells: [x0, z0, x1, z1]
const DOOR_CELL = 16;
let doorGrid = null;
function doorsNear(x, z) {
  if (!doorGrid) {
    doorGrid = new Map();
    const D = GEO.garageDoors || [];
    for (let i = 0; i < D.length; i += 4) {
      const k = Math.floor((D[i] + D[i + 2]) / 2 / DOOR_CELL) * 100000 + Math.floor((D[i + 1] + D[i + 3]) / 2 / DOOR_CELL);
      if (!doorGrid.has(k)) doorGrid.set(k, []);
      doorGrid.get(k).push([D[i], D[i + 1], D[i + 2], D[i + 3]]);
    }
  }
  const out = [], ix = Math.floor(x / DOOR_CELL), iz = Math.floor(z / DOOR_CELL);
  for (let a = ix - 2; a <= ix + 2; a++) for (let b = iz - 2; b <= iz + 2; b++) out.push(...(doorGrid.get(a * 100000 + b) || []));
  return out;
}
// Leave room below the overhang for the panels and their casing, even on
// low sheds where the survey gives an average roof height rounded to metres.
function detachedEave(h, lidar) {
  const measured = lidar ? Math.min(h - .5, lidar.eave) : Math.min(3, h - 1);
  const slope = lidar ? (lidar.shape === 3 ? 0 : Math.min(1.35, Math.max(.18, lidar.pitch))) : .45;
  return Math.max(measured, 2.22 + FASCIA + .45 * slope);
}

// The wall shader supplies the inset panels. Give the opening depth in
// the nearby trim batch. Tall gables get a louvred attic vent.
function garageCasing(hc, a, b, [l, r], base, eave, rise) {
  const { c, g, trimRGB: trim, soffitRGB: edge } = hc;
  const width = Math.hypot(b.x - a.x, b.z - a.z), u = (b.x - a.x) / width, v = (b.z - a.z) / width;
  const p = (x, y, d) => [a.x + u * x + v * d, y, a.z + v * x - u * d];
  const face = (x, y, w, h, d, rgb) =>
    fQuad(c, p(x, y, d), p(x, y + h, d), p(x + w, y + h, d), p(x + w, y, d), rgb);
  const head = g + Math.min(GARAGE_HEAD, eave - GARAGE_RETURN);
  const reveal = trim.map(t => t * .38);
  const jamb = (x, w) => {
    face(x, base, w, head - base, .092, trim);
    for (const s of [x, x + w]) fQuad(c, p(s, base, .092), p(s, head, .092), p(s, head, 0), p(s, base, 0), reveal);
  };
  jamb(l - .15, .15);
  jamb(r, .15);
  if (r - l >= 4.5 && hc.seed % 1 < .55) jamb((l + r) / 2 - .068, .136);
  face(l - .15, head, r - l + .3, .15, .092, trim);
  fQuad(c, p(l - .15, head, 0), p(l - .15, head, .092), p(r + .15, head, .092), p(r + .15, head, 0), reveal);
  fQuad(c, p(l - .15, head + .15, .092), p(l - .15, head + .15, 0), p(r + .15, head + .15, 0), p(r + .15, head + .15, .092), edge);
  if (rise < 1.5) return;
  const x = width / 2, y = g + eave + rise * .34;
  face(x - .37, y - .39, .74, .78, .034, trim);
  face(x - .29, y - .31, .58, .62, .045, reveal);
  for (let i = 0; i < 7; i++) {
    const t = y - .29 + i * .085;
    fQuad(c, p(x - .29, t, .098), p(x - .29, t + .061, .045), p(x + .29, t + .061, .045), p(x + .29, t, .098), edge);
  }
}

// The garage door on the wall a to b, as meters along it, or null
function doorOnWall(doors, a, b) {
  const dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz);
  if (L < 2.4) return null;
  const ux = dx / L, uz = dz / L;
  for (const [x0, z0, x1, z1] of doors) {
    const off0 = Math.abs((x0 - a.x) * uz - (z0 - a.z) * ux), off1 = Math.abs((x1 - a.x) * uz - (z1 - a.z) * ux);
    if (off0 > 1.2 || off1 > 1.2) continue;
    if (Math.abs((x1 - x0) * ux + (z1 - z0) * uz) < Math.hypot(x1 - x0, z1 - z0) * 0.9) continue;
    let t0 = (x0 - a.x) * ux + (z0 - a.z) * uz, t1 = (x1 - a.x) * ux + (z1 - a.z) * uz;
    if (t0 > t1) [t0, t1] = [t1, t0];
    t0 = Math.max(0.35, t0); t1 = Math.min(L - 0.35, t1);
    if (t1 - t0 >= 2.2) return [t0, t1];
  }
  return null;
}

// House numbers: a dark plate beside each front door with its brass digits, all one instanced mesh whose shader
// picks each digit from a 0-9 atlas by the plate's number and digit count (attribute `plate`)
let plateMaterial = null, digitsAtlas;
function makeDigits() {
  const W = 64, H = 96;
  const canvas = document.createElement('canvas');
  canvas.width = W * 10; canvas.height = H;
  const g = canvas.getContext('2d');
  g.fillStyle = '#1d2024';
  g.fillRect(0, 0, canvas.width, H);
  const brass = g.createLinearGradient(0, 14, 0, H - 12);
  brass.addColorStop(0, '#fff4cb');
  brass.addColorStop(0.65, '#eed495');
  brass.addColorStop(1, '#cb9b57');
  g.fillStyle = brass;
  g.shadowColor = '#08080a';
  g.shadowOffsetY = 2;
  g.font = `600 ${Math.round(H * 0.74)}px Georgia, "Times New Roman", serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (let d = 0; d < 10; d++) g.fillText(String(d), d * W + W / 2, H * 0.54);
  const tex = uploadOnce(new THREE.CanvasTexture(canvas));
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createPlateMaterial() {
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.45, metalness: 0.2 });
  mat.colorNode = plateFace(attribute('plate', 'vec2'), uv());
  return mat;
}

function plateFace(plate, p) {
  const tex = digitsAtlas ||= makeDigits();
  const W = tex.image.width / 10, H = tex.image.height;
  const k = plate.y;
  // A fixed margin for the brass studs. Compute the mip level from
  // the plate, before jumping between glyphs. Gradients across those
  // jumps sampled the entire atlas along the edges of the numbers.
  const w = k.mul(0.108).add(0.084);
  const x = p.x.mul(w);
  const band = x.sub(0.042).div(0.108);
  const i = floor(clamp(band, 0.0, k.sub(0.001)));
  const digit = mod(floor(plate.x.div(pow(float(10.0), k.sub(1.0).sub(i))).add(0.001)), 10.0);
  const cell = clamp(band.sub(i), 0.02, 0.98);
  const vy = p.y.sub(0.06).div(0.88).clamp();
  const mip = log2(max(max(fwidth(band).mul(W), fwidth(p.y).mul(H / 0.88)), 1)).min(4);
  const glyph = texture(tex, vec2(digit.add(cell).div(10.0), vy)).level(mip);
  const lip = min(min(x, w.sub(x)), min(p.y, p.y.oneMinus()).mul(0.24));
  const bevel = box(lip, 0.007, 0.0115, fwidth(lip).max(0.001));
  const pin = length(vec2(min(x, w.sub(x)).sub(0.026), p.y.sub(0.5).mul(0.24)));
  const stud = smoothstep(0.005, 0.009, pin).oneMinus();
  return mix(glyph.rgb, color(0xd0ac66), max(bevel, stud));
}

// ---------------------------------------------------------------------------------------------------------------------
// Geometry helpers. `hc` is the house being built: its cell, ground, seed, colors and style.

function pushWall(hc, a, b, y0, y1, kind, eaveRel) {
  const { c, g } = hc;
  const dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz);
  if (L < 0.05 || y1 <= y0) return;
  // the garage door is measured along the wall from a; the shader counts u the same way
  // (Lamp: on the front wall too for a newer house, whose garage faces the street beside its door, unless the door
  // would cover the middle bay, the front door's)
  const front = kind === K_FRONT || kind === K_ENTRY;
  let gd = (!front || hc.modern) && hc.doors.length ? doorOnWall(hc.doors, a, b) : null;
  if (gd && front && gd[0] < L / 2 + 1.3 && gd[1] > L / 2 - 1.3) gd = null;
  const nx = dz / L, nz = -dx / L;
  if (gd && richHomes) {
    (hc.garages ??= []).push({ x: a.x, z: a.z, ux: dx / L, uz: dz / L, length: L, opening: gd, g });
  }
  const o = c.pos.length / 3;
  c.pos.push(a.x, y0, a.z, b.x, y0, b.z, a.x, y1, a.z, b.x, y1, b.z);
  for (let k = 0; k < 4; k++) {
    c.nor.push(nx, 0, nz);
    c.col.push(...hc.sc);
    c.house.push(hc.seed, eaveRel, gd ? gd[0] : -1, gd ? gd[1] : -1);
    c.style.push(...hc.style);
  }
  c.info.push(0, y0 - g, L, kind, L, y0 - g, L, kind, 0, y1 - g, L, kind, L, y1 - g, L, kind);
  c.idx.push(o, o + 2, o + 1, o + 1, o + 2, o + 3);
  return gd;
}

// A flat convex wall face (a gable, a dormer's face or cheek) facing (nx, nz): its points [x, y, z], v measured up
// from vBase, w the gable's or dormer's height for the shader
function wallPoly(hc, pts, nx, nz, kind, eaveRel, w, vBase) {
  const { c } = hc;
  const us = pts.map((p) => -p[0] * nz + p[2] * nx);
  const u0 = Math.min(...us), len = Math.max(...us) - u0;
  if (len < 0.05) return;
  const o = c.pos.length / 3;
  pts.forEach((p, k) => {
    c.pos.push(p[0], p[1], p[2]);
    c.nor.push(nx, 0, nz);
    c.col.push(...hc.sc);
    c.house.push(hc.seed, eaveRel, -1, w);
    c.style.push(...hc.style);
    c.info.push(us[k] - u0, p[1] - vBase, len, kind);
  });
  const P0 = pts[0];
  for (let k = 1; k + 1 < pts.length; k++) {
    const P1 = pts[k], P2 = pts[k + 1];
    const e1x = P1[0] - P0[0], e1y = P1[1] - P0[1], e1z = P1[2] - P0[2];
    const e2x = P2[0] - P0[0], e2y = P2[1] - P0[1], e2z = P2[2] - P0[2];
    const cx = e1y * e2z - e1z * e2y, cz = e1x * e2y - e1y * e2x;
    if (cx * nx + cz * nz >= 0) c.idx.push(o, o + k, o + k + 1);
    else c.idx.push(o, o + k + 1, o + k);
  }
}

function sTri(c, A, B, C, rgb) {
  c.sPos.push(...A, ...B, ...C);
  for (let k = 0; k < 3; k++) c.sCol.push(...rgb);
}
function sQuad(c, A, B, C, D, rgb) {
  sTri(c, A, B, C, rgb);
  sTri(c, A, C, D, rgb);
}
// The same, into the house's small square of fine parts (trim, soffits, porch ceilings, walks), hidden further off
function fQuad(c, A, B, C, D, rgb) {
  const f = c.fine;
  f.pos.push(...A, ...B, ...C, ...A, ...C, ...D);
  for (let k = 0; k < 6; k++) f.col.push(...rgb);
}

// An upright box (centre p, its length along (ux, uz)) in vertex colour, into the cell's solid mesh
// A porch's, a stoop's, a landing's or a flight's box (`walk`: the deck's height, or a flight's top, risers, treads and
// which way it runs down) stops a car; someone riding a bike goes on through it, and someone on foot steps up onto it
// where it's within a step of their feet (the deck, a landing, the next tread) and walks into its side where it isn't
// (controllers.js: stepOn, and the ground under them, entryTop)
const STEP_UP = 0.55;
function entryTopAt(c, x, z, clamp) {
  const o = c.obb, dx = x - o.cx, dz = z - o.cz;
  let lx = dx * o.cs - dz * o.sn, lz = dx * o.sn + dz * o.cs;
  // Round trips through a rotated world frame can put a shared
  // edge a few ulps outside both slabs. Prefer the higher tread.
  if (!clamp && (Math.abs(lx) > o.hx + 1e-6 || Math.abs(lz) > o.hz + 1e-6)) return -Infinity;
  lx = Math.max(-o.hx, Math.min(o.hx, lx)); lz = Math.max(-o.hz, Math.min(o.hz, lz));
  const w = c.walk;
  if (w.flat !== undefined) return w.flat;
  const px = o.cx + lx * o.cs + lz * o.sn, pz = o.cz - lx * o.sn + lz * o.cs;
  const a = (px - w.ox) * w.ux + (pz - w.oz) * w.uz;
  return w.y0 - Math.min(w.n, Math.max(1, Math.ceil(a / w.tread - 1e-6))) * w.riser;
}
const entryStep = (c) => (x, z, y, mode) => mode !== 'car' && (mode !== 'person' || entryTopAt(c, x, z, true) <= y + STEP_UP);
// the boxes of the houses built now, in 8 m cells, for the ground under someone on foot
const stepCells = new Map();
function setEntrySolids(list, on) {
  for (const c of list) {
    for (let a = Math.floor(c.minX / 8); a <= Math.floor(c.maxX / 8); a++) for (let b = Math.floor(c.minZ / 8); b <= Math.floor(c.maxZ / 8); b++) {
      const k = a * 100000 + b;
      let l = stepCells.get(k);
      if (on) { if (!l) stepCells.set(k, (l = [])); if (!l.includes(c)) l.push(c); }
      else if (l) { const i = l.indexOf(c); if (i >= 0) l.splice(i, 1); if (!l.length) stepCells.delete(k); }
    }
  }
}
// Photo drafts persist when a procedural neighbourhood streams out.
// Replace their entries as a set on a live rebuild.
let draftedEntries = [];
export function setDraftedEntries(entries) {
  if (entries === draftedEntries) return;
  setEntrySolids(draftedEntries, false);
  draftedEntries = entries;
  for (const c of entries) c.stepOn = entryStep(c);
  setEntrySolids(entries, true);
}

// the highest porch deck, landing or tread under (x, z) within a step of feet at `y`, or -Infinity
function entryTop(x, z, y = Infinity) {
  const l = stepCells.get(Math.floor(x / 8) * 100000 + Math.floor(z / 8));
  let best = -Infinity;
  if (l) for (const c of l) {
    const t = entryTopAt(c, x, z, false);
    if (t > best && t <= y + STEP_UP) best = t;
  }
  return best;
}
// whether (x, z) is on a flight of steps or a landing within a step of feet at `y`: where the survey's outline of the
// house reaches out past its walls as they're drawn, over the steps beside it, someone on them walks on (controllers.js)
export function entryStair(x, z, y = Infinity) {
  const l = stepCells.get(Math.floor(x / 8) * 100000 + Math.floor(z / 8));
  if (l) for (const c of l) {
    if (!c.walk.stair) continue;
    const top = entryTopAt(c, x, z, false);
    if (top !== -Infinity && top <= y + STEP_UP) return c.walk;
  }
  return null;
}
function onEntryStair(x, z, y = Infinity) {
  return !!entryStair(x, z, y);
}

function addBox(c, p, ux, uz, len, dep, y0, y1, rgb, facing = 0, taper = 0) {
  const vx = -uz, vz = ux, hl = len / 2, hd = dep / 2;
  const C = (s, t, y) => {
    const shrink = y === y1 ? taper : 0;
    return [p.x + ux * (hl - shrink) * s + vx * (hd - shrink) * t, y, p.z + uz * (hl - shrink) * s + vz * (hd - shrink) * t];
  };
  const q = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  const start = c.sPos.length / 3;
  // The material has two sides, but the sun shadow bias still depends
  // on these normals pointing out of the box.
  for (let i = 0; i < 4; i++) {
    const [s0, t0] = q[i], [s1, t1] = q[(i + 1) % 4];
    sQuad(c, C(s0, t0, y0), C(s0, t0, y1), C(s1, t1, y1), C(s1, t1, y0), rgb);
  }
  if (richHomes && facing) (c.facings ||= []).push(start, c.sPos.length / 3, facing);
  sQuad(c, C(-1, -1, y1), C(-1, 1, y1), C(1, 1, y1), C(1, -1, y1), rgb);
}

// A bar from A to B ([x, y, z]) of `sides` faces round, `r` from its axis, into the house's fine parts
function bar(c, A, B, r, sides, rgb) {
  const dx = B[0] - A[0], dy = B[1] - A[1], dz = B[2] - A[2], L = Math.hypot(dx, dy, dz);
  if (L < 1e-3) return;
  const ax = dx / L, ay = dy / L, az = dz / L;
  let px = 1, pz = 0;
  if (Math.abs(ay) < 0.9) { const l = Math.hypot(az, ax); px = -az / l; pz = ax / l; }
  const qx = ay * pz, qy = az * px - ax * pz, qz = -ay * px;
  const ring = [];
  for (let k = 0; k < sides; k++) {
    const a = ((k + 0.5) / sides) * Math.PI * 2, cs = Math.cos(a) * r, sn = Math.sin(a) * r;
    ring.push([px * cs + qx * sn, qy * sn, pz * cs + qz * sn]);
  }
  for (let k = 0; k < sides; k++) {
    const o0 = ring[k], o1 = ring[(k + 1) % sides];
    fQuad(c, [A[0] + o0[0], A[1] + o0[1], A[2] + o0[2]], [A[0] + o1[0], A[1] + o1[1], A[2] + o1[2]],
      [B[0] + o1[0], B[1] + o1[1], B[2] + o1[2]], [B[0] + o0[0], B[1] + o0[1], B[2] + o0[2]], rgb);
  }
}
// A stair's handrail: its rail (a line of points), a lower rail, posts and pickets (pairs of points); round black iron
// on concrete steps, square painted wood on a porch's
function handrail(c, rail, lower, posts, pickets, rgb, wood) {
  for (let i = 0; i + 1 < rail.length; i++) bar(c, rail[i], rail[i + 1], wood ? 0.035 : 0.022, wood ? 4 : 8, rgb);
  for (const [a, b] of lower) bar(c, a, b, wood ? 0.025 : 0.014, 4, rgb);
  for (const [a, b] of posts) bar(c, a, b, wood ? 0.05 : 0.025, wood ? 4 : 8, rgb);
  for (const [a, b] of pickets) bar(c, a, b, wood ? 0.016 : 0.007, 4, rgb);
}

// A roof over the rectangle R (in the house's frame), its ridge along `along` ('u' or 'v'). Returns its frame (for
// dormers and chimneys), the soffit's height and the gable ends' profile.
function roofOf(hc, R, spec) {
  const { c, P } = hc;
  const alongU = spec.along === 'u';
  const cu = (R.u0 + R.u1) / 2, cv = (R.v0 + R.v1) / 2;
  const ha = (alongU ? R.u1 - R.u0 : R.v1 - R.v0) / 2, hb = (alongU ? R.v1 - R.v0 : R.u1 - R.u0) / 2;
  const W = (a, b, y) => { const p = alongU ? P(cu + a, cv + b) : P(cu + b, cv + a); return [p.x, y, p.z]; };
  const aDir = alongU ? hc.uDir : hc.vDir, bDir = alongU ? hc.vDir : hc.uDir;
  const { top, rh, shade } = spec;
  const ov = spec.ov ?? 0.45, ovr = 0.3, F = FASCIA;
  const trim = hc.trimRGB, soff = hc.soffitRGB;
  const frame = { W, aDir, bDir, ha, hb, top, rh, type: spec.type };

  if (spec.type === 'flat') {
    const A = ha + 0.3, B = hb + 0.3, y = top + 0.35;
    const k = [W(-A, -B, y), W(A, -B, y), W(A, B, y), W(-A, B, y)];
    sQuad(c, k[0], k[1], k[2], k[3], lin(FLAT_ROOF));
    for (let i = 0; i < 4; i++) {
      const p = k[i], q = k[(i + 1) % 4];
      sQuad(c, p, q, [q[0], top, q[2]], [p[0], top, p[2]], trim);
    }
    return { ...frame, soffit: top, ends: null, edges: k.map((p, i) => [p, k[(i + 1) % 4]].map((e) => [e[0], e[1] - 0.1, e[2]])) };
  }

  if (spec.type === 'hip') {
    const s = rh / hb, eY = top - ov * s, A = ha + ov, B = hb + ov, rl = Math.max(0, ha - hb), ry = top + rh;
    const k = [W(-A, -B, eY), W(A, -B, eY), W(A, B, eY), W(-A, B, eY)];
    const r0 = W(-rl, 0, ry), r1 = W(rl, 0, ry);
    sQuad(c, k[0], k[1], r1, r0, shade);
    sQuad(c, k[2], k[3], r0, r1, shade);
    sTri(c, k[1], k[2], r1, shade);
    sTri(c, k[3], k[0], r0, shade);
    const w = [W(-ha, -hb, eY - F), W(ha, -hb, eY - F), W(ha, hb, eY - F), W(-ha, hb, eY - F)];
    for (let i = 0; i < 4; i++) {
      const p = k[i], q = k[(i + 1) % 4];
      fQuad(c, p, q, [q[0], eY - F, q[2]], [p[0], eY - F, p[2]], trim);
      fQuad(c, [p[0], eY - F, p[2]], [q[0], eY - F, q[2]], w[(i + 1) % 4], w[i], soff);
    }
    const lit = [W(-A - 0.04, -B - 0.04, eY - F / 2), W(A + 0.04, -B - 0.04, eY - F / 2), W(A + 0.04, B + 0.04, eY - F / 2), W(-A - 0.04, B + 0.04, eY - F / 2)];
    return { ...frame, soffit: eY - F, ends: null, edges: lit.map((p, i) => [p, lit[(i + 1) % 4]]) };
  }

  // Gable, gambrel and lean-to: a profile across the ridge, swept along it
  let prof, ends;
  if (spec.type === 'shed') {
    const hi = spec.high; // the side (+1 or -1 along b) that's high, against the main house
    const s = rh / (2 * hb), eY = top - ov * s;
    prof = [[-hi * (hb + ov), eY], [hi * hb, top + rh]];
    ends = [[-hi * hb, top], [hi * hb, top + rh], [hi * hb, top]];
  } else if (spec.type === 'gambrel') {
    const s1 = (0.7 * rh) / (0.5 * hb), eY = top - ov * s1, ky = top + 0.7 * rh;
    prof = [[-hb - ov, eY], [-0.5 * hb, ky], [0, top + rh], [0.5 * hb, ky], [hb + ov, eY]];
    ends = [[-hb, top], [-0.5 * hb, ky], [0, top + rh], [0.5 * hb, ky], [hb, top]];
  } else {
    const s = rh / hb, eY = top - ov * s;
    prof = [[-hb - ov, eY], [0, top + rh], [hb + ov, eY]];
    ends = [[-hb, top], [0, top + rh], [hb, top]];
  }
  const A0 = -ha - ovr, A1 = ha + ovr;
  for (let i = 0; i + 1 < prof.length; i++) {
    const [pb, py] = prof[i], [qb, qy] = prof[i + 1];
    sQuad(c, W(A0, pb, py), W(A1, pb, py), W(A1, qb, qy), W(A0, qb, qy), shade);
    // rake boards along the ends, and the rake's underside
    for (const sa of [-1, 1]) {
      fQuad(c, W(sa * A1, pb, py), W(sa * A1, qb, qy), W(sa * A1, qb, qy - F), W(sa * A1, pb, py - F), trim);
      fQuad(c, W(sa * ha, pb, py - F), W(sa * A1, pb, py - F), W(sa * A1, qb, qy - F), W(sa * ha, qb, qy - F), soff);
    }
  }
  // fascia and soffit along the eaves (a lean-to's low side only)
  let soffitY = Infinity;
  for (const [eb, ey] of [prof[0], prof[prof.length - 1]]) {
    if (spec.type === 'shed' && Math.sign(eb) === spec.high) continue;
    const wb = Math.sign(eb) * hb;
    fQuad(c, W(A0, eb, ey), W(A1, eb, ey), W(A1, eb, ey - F), W(A0, eb, ey - F), trim);
    fQuad(c, W(A0, wb, ey - F), W(A1, wb, ey - F), W(A1, eb, ey - F), W(A0, eb, ey - F), soff);
    soffitY = Math.min(soffitY, ey - F);
  }
  // where a string of lights runs (holidays.js): the eaves, and up the rakes at both ends
  const edges = [];
  for (const [eb, ey] of [prof[0], prof[prof.length - 1]]) edges.push([W(A0, eb + Math.sign(eb) * 0.04, ey - F / 2), W(A1, eb + Math.sign(eb) * 0.04, ey - F / 2)]);
  for (const sa of [-1, 1]) edges.push(prof.map(([b, y]) => W(sa * (A1 + 0.04), b, y - F / 2)));
  return { ...frame, soffit: soffitY, ends, edges };
}

// A dormer on the roof `F` (gable or hip), on the slope toward sb (+1 or -1 along b), centered at ac along the ridge
function addDormer(hc, F, sb, ac, w, shed) {
  const { c } = hc;
  const yAt = (b) => F.top + F.rh * (1 - Math.abs(b) / F.hb);
  const nx = F.bDir.x * sb, nz = F.bDir.z * sb;
  const a0 = ac - w / 2, a1 = ac + w / 2;
  const cheeks = (bf, yb, yTop, bBack, yBack) => {
    for (const [a, s] of [[a0, -1], [a1, 1]]) {
      wallPoly(hc, [F.W(a, sb * bf, yb), F.W(a, sb * bf, yTop), F.W(a, sb * bBack, yBack)], F.aDir.x * s, F.aDir.z * s, K_CHEEK, 99, 0, yb);
    }
  };
  if (shed) {
    const yT = F.top + F.rh * 0.72;
    const bf = F.hb * (1 - (yT - 1.45 - F.top) / F.rh);
    const yBack = yT + 0.35, bBack = F.hb * (1 - (yBack - F.top) / F.rh);
    if (bf > F.hb - 0.5 || bf < 0.8 || bBack < 0 || bf - bBack < 0.5) return false;
    const yb = yAt(bf);
    wallPoly(hc, [F.W(a0, sb * bf, yb - 0.05), F.W(a1, sb * bf, yb - 0.05), F.W(a1, sb * bf, yT), F.W(a0, sb * bf, yT)],
      nx, nz, K_DORMER, 99, yT - yb, yb);
    cheeks(bf, yb, yT, bBack, yBack);
    const k = 0.35 / (bf - bBack), yF = yT + 0.02 - 0.25 * k;
    sQuad(c, F.W(a0 - 0.15, sb * (bf + 0.25), yF), F.W(a1 + 0.15, sb * (bf + 0.25), yF),
      F.W(a1 + 0.15, sb * bBack, yBack + 0.02), F.W(a0 - 0.15, sb * bBack, yBack + 0.02), hc.shade);
    fQuad(c, F.W(a0 - 0.15, sb * (bf + 0.25), yF), F.W(a1 + 0.15, sb * (bf + 0.25), yF),
      F.W(a1 + 0.15, sb * (bf + 0.25), yF - 0.16), F.W(a0 - 0.15, sb * (bf + 0.25), yF - 0.16), hc.trimRGB);
    return true;
  }
  const bf = F.hb * 0.62, yb = yAt(bf), yE = yb + 1.45;
  const ridgeD = yE + (w / 2) * 0.9;
  if (ridgeD > F.top + F.rh - 0.25) return false;
  const bE = F.hb * (1 - (yE - F.top) / F.rh), bR = F.hb * (1 - (ridgeD - F.top) / F.rh);
  if (bR < 0.1) return false;
  wallPoly(hc, [F.W(a0, sb * bf, yb - 0.05), F.W(a1, sb * bf, yb - 0.05), F.W(a1, sb * bf, yE), F.W(a0, sb * bf, yE)],
    nx, nz, K_DORMER, 99, yE - yb, yb);
  wallPoly(hc, [F.W(a0, sb * bf, yE), F.W(a1, sb * bf, yE), F.W(ac, sb * bf, ridgeD)], nx, nz, K_CHEEK, 99, 0, yb);
  cheeks(bf, yb, yE, bE, yE);
  const sd = (ridgeD - yE) / (w / 2), yEave = yE - 0.15 * sd;
  const bEave = F.hb * (1 - (yEave - F.top) / F.rh), bFront = sb * (bf + 0.2);
  for (const sa of [-1, 1]) {
    const aE = ac + sa * (w / 2 + 0.15);
    sQuad(c, F.W(aE, bFront, yEave), F.W(ac, bFront, ridgeD), F.W(ac, sb * bR, ridgeD), F.W(aE, sb * bEave, yEave), hc.shade);
    fQuad(c, F.W(aE, bFront, yEave), F.W(ac, bFront, ridgeD), F.W(ac, bFront, ridgeD - 0.16), F.W(aE, bFront, yEave - 0.16), hc.trimRGB);
  }
  return true;
}

// The stretches of rectangle R's side i that another rectangle covers from outside: [[t0, t1], ...]
function sideOf(R, i) {
  const cs = [[R.u0, R.v0], [R.u1, R.v0], [R.u1, R.v1], [R.u0, R.v1]];
  const [au, av] = cs[i], [bu, bv] = cs[(i + 1) % 4];
  const L = Math.hypot(bu - au, bv - av) || 1e-6;
  const du = (bu - au) / L, dv = (bv - av) / L;
  return { au, av, bu, bv, L, du, dv, nu: dv, nv: -du };
}
function coveredBy(S, O) {
  const pts = [[O.u0, O.v0], [O.u1, O.v0], [O.u1, O.v1], [O.u0, O.v1]];
  let nMin = Infinity, t0 = Infinity, t1 = -Infinity;
  for (const [u, v] of pts) {
    nMin = Math.min(nMin, (u - S.au) * S.nu + (v - S.av) * S.nv);
    const t = (u - S.au) * S.du + (v - S.av) * S.dv;
    t0 = Math.min(t0, t); t1 = Math.max(t1, t);
  }
  if (Math.abs(nMin) > 0.35) return null;
  t0 = Math.max(0, t0); t1 = Math.min(S.L, t1);
  return t1 - t0 > 0.3 ? [t0, t1] : null;
}

// ---------------------------------------------------------------------------------------------------------------------

// the city's address points in 20 m cells, made once for all the houses built from them (streamHouses builds a few
// streets' worth at a time)
const ADDR_CELL = 20;
const addressGrids = new WeakMap();
function addressGrid(addresses) {
  if (!addresses) return new Map();
  if (addressGrids.has(addresses)) return addressGrids.get(addresses);
  const addrGrid = new Map();
  for (let i = 0; i < addresses.length; i += 3) {
    const key = Math.floor(addresses[i] / ADDR_CELL) * 100000 + Math.floor(addresses[i + 1] / ADDR_CELL);
    if (!addrGrid.has(key)) addrGrid.set(key, []);
    addrGrid.get(key).push(i);
  }
  addressGrids.set(addresses, addrGrid);
  return addrGrid;
}

function buildHouses(records, addresses = null, { quiet = false, streamed = false } = {}) {
  if (!streamed) indexHomes(records);
  const addrGrid = addressGrid(addresses);
  // the house's number: an address point inside its footprint, else the nearest within a few metres of it
  const numberFor = (ring, cx, cz, reach) => {
    let best = -1, bestD = reach * reach, inBest = -1, inD = Infinity;
    const ix = Math.floor(cx / ADDR_CELL), iz = Math.floor(cz / ADDR_CELL), span = Math.ceil(reach / ADDR_CELL);
    for (let a = ix - span; a <= ix + span; a++) for (let b = iz - span; b <= iz + span; b++) {
      for (const i of addrGrid.get(a * 100000 + b) || []) {
        const d = (addresses[i] - cx) ** 2 + (addresses[i + 1] - cz) ** 2;
        if (insideRing(ring, addresses[i], addresses[i + 1])) { if (d < inD) { inD = d; inBest = i; } }
        else if (d < bestD) { bestD = d; best = i; }
      }
    }
    const i = inBest >= 0 ? inBest : best;
    return i >= 0 ? addresses[i + 2] : 0;
  };
  const plates = []; // x, y, z, yaw, number, digits
  const rails = [];  // x, y, z, yaw, length, r, g, b
  const steps = [];  // x, y0, z, yaw, width, height, depth, finish (concrete 0, wood 1, covered deck 2)
  // The lip overhangs the riser without changing a single walkable height.
  const noseDepth = richHomes ? 0.048 : 0;
  const tread = (p, y0, top, yaw, w, d, wood) => {
    steps.push(p.x, y0, p.z, yaw, w, top - y0 - noseDepth, d, +wood);
    if (noseDepth) steps.push(p.x, top - noseDepth, p.z, yaw, w + 0.036, noseDepth, d + 0.046, +wood);
  };
  const shrubs = []; // x, y, z, radius, r, g, b
  const lamps = [], entryColors = [];  // x, y, z, yaw and, on desktop, the casing colour
  const channels = [];
  const mailboxes = [], postLabels = []; // x, y, z, yaw: a mailbox on a post at the curb, out front of a newer house (knockdowns.js)
  const shopMounts = [];
  const entrySolids = []; // the porches', stoops' and steps' boxes, solid to a car (main.js adds them as they're built)

  wallMaterial ||= createHouseWallMaterial();
  solidMaterial ||= new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.88, side: THREE.DoubleSide });
  roofMaterial ||= richHomes ? roofFinish(cityUniforms) : solidMaterial;
  const cells = new Map(), fineCells = new Map();
  const cellOf = (x, z) => {
    const key = Math.floor(x / 1000) + ',' + Math.floor(z / 1000);
    let c = cells.get(key);
    if (!c) cells.set(key, (c = { pos: [], nor: [], col: [], info: [], house: [], style: [], idx: [], sPos: [], sCol: [] }));
    // the fine parts in 500 m squares, so the scene's culling hides those further off (set per house: fQuad)
    const fk = Math.floor(x / 500) + ',' + Math.floor(z / 500);
    if (!fineCells.has(fk)) fineCells.set(fk, { pos: [], col: [], walks: [], lights: new LightStrings() });
    c.fine = fineCells.get(fk);
    return c;
  };
  let houses = 0, porches = 0, wings = 0, dormers = 0, tagged = 0;
  // the front doors: fitting under their eaves, rising into a gable, on a lowered floor, moved to another wall, or none
  const entrances = { wall: 0, gable: 0, lowered: 0, moved: 0, raised: 0, side: 0, none: 0 };
  // their stairs: straight out, turned along the front, turned twice with a landing, squeezed in; with handrails
  const stairs = { straight: 0, side: 0, turned: 0, squeezed: 0, steep: 0, railed: 0 };

  for (const r of records) {
    const ring0 = r.polygons[0] && r.polygons[0].outer;
    if (!ring0 || ring0.length < 3) continue;
    const ring = ringArea(ring0) < 0 ? [...ring0].reverse() : ring0; // counter-clockwise in x, z: walls face out
    const fb = orientedBox(ring);
    const area = Math.abs(ringArea(ring));
    const detached = detachedGarage(r);
    const garage = detached || r.garage || area < 45;
    const id = (k) => hash(r.cx, r.cz, k);
    // what the assessor and a street photo say about it, where they do
    const look = garage ? 0 : taggedRoof(ring, r.cx, r.cz, houseLooks);
    const year = look >> 21 & 127 ? (look >> 21 & 127) * 2 + 1800 : 0;
    const archetype = BUILDING_STYLE.archetype({ area, height: Math.max(3, r.height), year, garage });
    // the historic districts' look, and that of any house the assessor says was built before 1915
    const historic = !garage && (historicDistrictAt(r.cx, r.cz) !== null || (year > 0 && year < 1915) || archetype === 'victorian');

    // the house's frame: u along its box, v across
    const vx = -fb.az, vz = fb.ax;
    const P = (u, v) => ({ x: fb.cx + fb.ax * u + vx * v, z: fb.cz + fb.az * u + vz * v });
    const loc = ring.map((p) => {
      const dx = p.x - fb.cx, dz = p.z - fb.cz;
      return { u: dx * fb.ax + dz * fb.az, v: dx * vx + dz * vz };
    });
    const rects = garage ? [{ u0: -fb.L / 2, u1: fb.L / 2, v0: -fb.W / 2, v1: fb.W / 2 }] : decompose(loc, fb.L, fb.W);
    const M = rects[0], wingRects = rects.slice(1);
    wings += wingRects.length;

    // Sample the highest, lowest and mean terrain across the decomposed house rectangles and polygon vertices. The
    // first-floor sill `g + fh` sits over the mean lawn (`LAWN_Y`, LIFT.lawn), letting the uphill lawn reach at most
    // UPHILL up the wall, as a house is graded into its slope, so the 1 m survey's real banks don't stand every
    // house on a flight of steps; the masonry foundation skirt (`base`) reaches down below the downhill lawn.
    let minG = r.minGround ?? groundHeight(r.cx, r.cz);
    let maxG = groundHeight(r.cx, r.cz), sumG = maxG, nG = 1;
    const sample = h0 => {
      if (h0 < minG) minG = h0;
      if (h0 > maxG) maxG = h0;
      sumG += h0; nG++;
    };
    for (const p of ring) sample(groundHeight(p.x, p.z));
    for (const R of rects) {
      for (const u of [R.u0, (R.u0 + R.u1) * 0.5, R.u1]) {
        for (const v of [R.v0, (R.v0 + R.v1) * 0.5, R.v1]) {
          const pt = P(u, v);
          sample(groundHeight(pt.x, pt.z));
        }
      }
    }
    // (not the footprint's highest ground the city's records carry, which stood every hillside house on the street)
    // On a steep bank the sill stays within DOWNHILL of the lowest lawn, the uphill side then dug in as deep as BANKED
    const steep = maxG - minG > UPHILL * 2;
    const g = LAWN_Y + (steep ? Math.max(Math.min(sumG / nG, minG + DOWNHILL), maxG - BANKED)
      : Math.max(sumG / nG, maxG - UPHILL));

    // Storeys as the assessor has them (ranch, storey and a half, two storey), else from the surveyed height (the LiDAR
    // roof average, which reads low), a storey and a half where the second floor lives under the roof
    const h = Math.max(3, r.height);
    const said = [0, 1, 1.5, 2, 0][look >> 18 & 7] || 0;
    const apt = !garage && !historic && (!year || year >= 1940) && area >= APARTMENT_AREA;
    const modern = BUILDING_STYLE.id === 'san-francisco' ? archetype === 'large' && !historic : modernHouse(r, year, historic, garage);
    const storeys = garage ? 0 : said || (BUILDING_STYLE.id === 'san-francisco' && archetype === 'victorian'
      ? (h < 4.6 ? 1.5 : h < 8 ? 2 : 3)
      : BUILDING_STYLE.id === 'san-francisco' && archetype === 'large'
        ? Math.max(2, postwarStoreys(h))
        : apt ? apartmentStoreys(h) : modern ? postwarStoreys(h) : h < 4.6 ? 1 : h < 6.6 ? 1.5 : h < 10 ? 2 : 3);
    const ranch = storeys === 1 && (said === 1 || !historic);
    let fh = garage ? 0.12 : historic ? 0.6 + 0.25 * id(21) : ranch ? 0.25 + 0.15 * id(21) : 0.45 + 0.25 * id(21);

    // Walls: clapboard in Ann Arbor's colors, about one in five brick, a few stone, stucco or cedar shakes
    const m = id(2);
    const brickP = apt ? 0.5 : historic ? 0.22 : modern ? 0.28 : ranch ? 0.25 : 0.18;
    let matKind = M_CLAP;
    if (!garage) {
      if (m < brickP) matKind = M_BRICK;
      else if (m < brickP + 0.03) matKind = M_STONE;
      else if (m < brickP + 0.07) matKind = M_STUCCO;
      else if (m < brickP + 0.07 + (storeys === 1.5 ? 0.15 : 0.05)) matKind = M_SHAKE;
    }
    // the walls and their color as the photo shows them
    if (look & 7) matKind = (look & 7) - 1;
    const seen = look >> 3 & 63;
    // (a garage with nothing to say otherwise: its house's walls and trim, homeWalls)
    const home = garage && !seen && homeOf(r);
    const homeLook = home ? homeWalls(home) : null;
    if (homeLook) matKind = homeLook.matKind;
    const sidingHex = homeLook ? homeLook.hex : seen ? LOOK_PALETTES[matKind][seen - 1]
      : matKind === M_BRICK ? pick(modern ? MODERN_BRICKS : BRICKS, id(3)) : matKind === M_STONE ? pick(STONES, id(3))
      : matKind === M_STUCCO ? pick(STUCCO, id(3)) : matKind === M_SHAKE ? pick(SHAKES, id(3))
      : pick(historic && id(12) < 0.5 ? HERITAGE : modern ? MODERN_SIDING : SIDING_PICK, id(3));
    // (Lamp: and its collider says what its walls are, for what a car driven into them knocks off: wall-debris.js)
    if (r.collider) r.collider.wall = { look: ['siding', 'brick', 'stone', 'stucco', 'shake'][matKind] || 'siding', hex: sidingHex };
    // trim: white on most; dark on some light houses, contrasting colors on historic ones
    const tr = id(9);
    const light = luma(sidingHex) > 0.7;
    let trim = 0;
    if (historic && matKind === M_CLAP) trim = tr < 0.4 ? 0 : tr < 0.6 ? 1 : pick([2, 4, 6, 3], (tr - 0.6) / 0.4);
    else if (light && matKind === M_CLAP) trim = tr < 0.6 ? 0 : pick([2, 3, 5, 7], (tr - 0.6) / 0.4);
    else trim = tr < 0.72 ? 0 : tr < 0.92 ? 1 : 6;
    if (homeLook) trim = homeLook.trim;
    const accent = Math.floor(id(10) * ACCENT.length);
    const trimRGB = lin(TRIM[trim]);
    // the wall shader gives shutters to houses whose seed's fract(seed * 2.713) is 0.68 or more: nudge the seed until
    // that agrees with the photo
    let seed = id(4) * 100;
    const shutters = look >> 11 & 3;
    for (let k = 0; shutters && k < 64 && (seed * 2.713 - Math.floor(seed * 2.713) >= 0.68) !== (shutters === 2); k++) seed += 0.731;
    // (a newer house the photo says nothing of has shutters one time in eight, not one in three)
    for (let k = 0; !shutters && modern && id(14) < 0.6 && k < 64 && seed * 2.713 - Math.floor(seed * 2.713) >= 0.68; k++) seed += 0.731;
    const hc = {
      c: cellOf(r.cx, r.cz), g, P, seed, sc: lin(sidingHex), style: [matKind, trim, accent, fh],
      doors: doorsNear(r.cx, r.cz), modern, uDir: { x: fb.ax, z: fb.az }, vDir: { x: vx, z: vz },
      trimRGB, soffitRGB: trimRGB.map((x) => x * 0.8), shade: lin(pick(SHINGLES, id(5)))
    };
    const c = hc.c;
    const wn = (S) => ({ x: fb.ax * S.nu + vx * S.nv, z: fb.az * S.nu + vz * S.nv });

    // The front: the main block's side that faces the street
    const street = garage ? null : streetDirection(r.cx, r.cz);
    let frontSide = -1, frontScore = 0.3;
    if (street) {
      for (let i = 0; i < 4; i++) {
        const n = wn(sideOf(M, i));
        const s = n.x * street.x + n.z * street.z;
        if (s > frontScore) { frontScore = s; frontSide = i; }
      }
    }
    // the door: in the longest stretch of that side no wing covers, else on the wing in front
    let door = null; // { rect, side, t0, t1 }
    // (the longest stretch of a block's side that no other block covers, and those that do)
    const freeStretch = (R, i) => {
      const S = sideOf(R, i);
      const cov = rects.filter((o) => o !== R).map((w) => coveredBy(S, w)).filter(Boolean).sort((a, b) => a[0] - b[0]);
      let t = 0, best = null;
      for (const [a, b] of [...cov, [S.L, S.L]]) {
        if (a - t > (best ? best[1] - best[0] : 0)) best = [t, a];
        t = Math.max(t, b);
      }
      return { S, cov, best };
    };
    if (frontSide >= 0) {
      const { S, cov, best } = freeStretch(M, frontSide);
      if (best && best[1] - best[0] >= 3.4) door = { rect: M, side: frontSide, t0: best[0], t1: best[1], cov };
      else {
        const w = wingRects.find((w) => coveredBy(S, w));
        if (w && sideOf(w, frontSide).L >= 2.4) door = { rect: w, side: frontSide, t0: 0, t1: sideOf(w, frontSide).L, cov: [] };
        else door = { rect: M, side: frontSide, t0: 0, t1: S.L, cov: [] };
      }
    }

    // The main roof: as mapped, or as the photo shows it, else from the house's shape and age
    const mapped = garage ? 0 : taggedRoof(ring, r.cx, r.cz) || (look >> 15 & 7);
    // (and the LiDAR's fit: its shape where nothing's mapped, its ridge and heights where it agrees with the map)
    const lid = garage && !detached ? null : lidarRoof(r, fb.ax, fb.az);
    const lidar = lid && (!mapped || mapped === lid.shape) ? lid : null;
    const tag = mapped || (lidar ? lidar.shape : 0);
    if (tag) tagged++;
    const mL = M.u1 - M.u0, mW = M.v1 - M.v0;
    const frontAlong = frontSide < 0 ? (mL >= mW ? 'u' : 'v') : frontSide % 2 === 0 ? 'u' : 'v';
    const deepAlong = frontAlong === 'u' ? 'v' : 'u';
    const fw = frontAlong === 'u' ? mL : mW, depth = frontAlong === 'u' ? mW : mL;
    const longer = mL >= mW ? 'u' : 'v';
    const ratio = Math.max(mL, mW) / Math.max(1, Math.min(mL, mW));
    const rr = id(11);
    let type = 'gable', along = longer;
    if (garage && !lidar) { type = 'gable'; along = longer; }
    else if (tag === 3) type = 'flat';
    else if (tag === 2) { type = 'hip'; along = longer; }
    else if (tag === 4) { type = 'gambrel'; along = frontAlong; }
    else if (tag === 1 || tag === 5 || tag === 6) along = fw <= depth * 1.05 ? deepAlong : frontAlong;
    else if (storeys >= 2 && ratio < 1.3 && rr < 0.7) { type = 'hip'; along = longer; }
    else if (fw <= depth * 1.05) { if (rr < 0.85 || frontSide < 0) along = deepAlong; else { type = 'hip'; along = longer; } }
    else if (storeys === 1.5) along = rr < 0.8 ? frontAlong : deepAlong;
    else if (storeys === 1) { if (rr < 0.45) { type = 'hip'; along = longer; } else along = frontAlong; }
    else if (rr < 0.55) along = frontAlong;
    else if (rr < 0.8) { type = 'hip'; along = longer; }
    else if (rr < 0.86 && !modern && !apt) { type = 'gambrel'; along = frontAlong; }
    else along = deepAlong;
    // the measured ridge; a skillion a lean-to over the whole house, its high wall up to the roof
    if (lidar && type !== 'flat') along = lidar.along;
    if (lidar && tag === 6) type = 'shed';
    // The lighter tier keeps San Francisco's Victorian roofs simple without changing their existing orientation.
    const sfVictorianLow = TIER.name === 'slow' && BUILDING_STYLE.id === 'san-francisco' && archetype === 'victorian';
    if (sfVictorianLow) {
      const flatVictorian = id(22) < 0.30;
      type = flatVictorian ? 'flat' : 'gable';
    }
    // (Lamp: a front over 12 m wide never shows the street one gable end across it, a 5 m triangle over the whole
    // front: a wide house is side-gabled, or hipped where it's as deep as it is wide, unless it's mapped or
    // photographed otherwise)
    if (!garage && !tag && type === 'gable' && along === deepAlong && fw > 12) {
      if (fw <= depth * 1.05) { type = 'hip'; along = longer; } else along = frontAlong;
    }
    // (Lamp: a newer house's roof is a 5/12 or 6/12 one, lower than the old town's, and no gambrel unless mapped)
    const pitch = lidar && type !== 'flat' ? Math.min(1.35, Math.max(0.18, lidar.pitch))
      : garage ? 0.45 : apt ? (type === 'hip' ? 0.33 : 0.36) : type === 'hip' ? (ranch ? 0.4 : modern ? 0.45 : 0.55) : storeys === 1.5 ? 0.95 : ranch ? 0.42 : historic ? 0.85 : modern ? 0.5 : 0.7;
    const mainTop = detached ? g + detachedEave(h, lidar) : lidar ? g + Math.min(h - 0.5, Math.max(2.4, lidar.eave))
      : garage ? g + Math.max(2.4, Math.min(3, h - 1)) : g + fh + (storeys === 1.5 ? 3.25 : Math.floor(storeys) * 2.8 + 0.2);
    const hbM = (along === 'u' ? mW : mL) / 2;
    // (a measured roof rises with its pitch over the main block, no higher than the LiDAR's peak saw it)
    const rhM = type === 'flat' ? 0 : lidar
      ? Math.max(0.5, Math.min(6.5, (type === 'shed' ? 2 : 1) * hbM * pitch, lidar.rise > 0 ? lidar.rise * 1.2 + 0.3 : 6.5))
      : Math.max(0.9, Math.min(garage ? 2 : apt ? 2.6 : 6.5, hbM * pitch));
    const roofSpecs = [{ type, along, top: mainTop, rh: rhM, shade: hc.shade, high: type === 'shed' ? lidar.high : undefined }];

    // Wings: lower, with their own cross gable, or a lean-to against the house
    const mainSoffitGuess = mainTop - 0.45 * pitch - FASCIA;
    for (const w of wingRects) {
      let touch = -1;
      for (let i = 0; i < 4 && touch < 0; i++) if (coveredBy(sideOf(M, i), w)) touch = i;
      const wl = w.u1 - w.u0, ww = w.v1 - w.v0;
      const projAxis = touch < 0 ? (wl >= ww ? 'u' : 'v') : touch % 2 === 0 ? 'v' : 'u';
      const proj = projAxis === 'u' ? wl : ww, wid = projAxis === 'u' ? ww : wl;
      const wArea = wl * ww;
      if (touch >= 0 && (proj < 2.8 || wArea < 14)) {
        const top = Math.min(g + fh + 3.0, mainSoffitGuess - 0.75);
        const rh = Math.max(0.25, Math.min(proj * 0.3, 1.2, mainSoffitGuess - 0.05 - top));
        const S = sideOf(M, touch);
        const nAlongB = projAxis === 'u' ? S.nu : S.nv; // the side's outward normal, along the lean-to's b axis
        roofSpecs.push({ type: 'shed', along: projAxis === 'u' ? 'v' : 'u', high: -Math.sign(nAlongB), top, rh, shade: hc.shade });
        continue;
      }
      const tall = storeys >= 2 && wArea >= 30 && Math.min(wl, ww) >= 4.5 && id(30 + roofSpecs.length) < 0.5;
      let top = tall ? mainTop : Math.min(g + fh + 3.0, mainTop);
      const wAlong = wid <= proj * 1.6 ? projAxis : projAxis === 'u' ? 'v' : 'u';
      const hb = (wAlong === 'u' ? ww : wl) / 2;
      let rh = Math.min(hb * Math.max(pitch, apt ? 0 : 0.6), mainTop + rhM - top - 0.4);
      if (rh < 0.8 && tall) { top = Math.min(g + fh + 3.0, mainTop); rh = Math.min(hb * Math.max(pitch, apt ? 0 : 0.6), mainTop + rhM - top - 0.4); }
      if (rh < 0.6) roofSpecs.push({ type: 'flat', along: wAlong, top, rh: 0, shade: hc.shade });
      else roofSpecs.push({ type: 'gable', along: wAlong, top, rh: Math.min(rh, 5), shade: hc.shade });
    }

    // Roofs first (they say where the soffits are), then the walls under them; measured first without being laid, as
    // the front door may yet raise one (below)
    const dryRoof = (k) => roofOf({ ...hc, c: { sPos: [], sCol: [], fine: { pos: [], col: [] } } }, rects[k], roofSpecs[k]);
    const frames = rects.map((R, k) => dryRoof(k));
    const base = Math.min(r.minGround ?? g, minG, g) - 0.6;
    const endSidesOf = (spec) => spec.type === 'hip' || spec.type === 'flat' ? [] : spec.along === 'u' ? [1, 3] : [0, 2];
    // a wall's eaves over the house's ground: a gable end's top, else the soffit over it
    const wallEave = (k, i) => (endSidesOf(roofSpecs[k]).includes(i) ? roofSpecs[k].top - 0.02 : frames[k].soffit) - g;
    // how high the gable over a gable end stands x m either side of its middle (none over other walls)
    const gableAt = (k, i, x) => {
      const spec = roofSpecs[k], hb = frames[k].hb;
      if (!endSidesOf(spec).includes(i) || !frames[k].ends) return 0;
      if (spec.type === 'gable') return Math.max(0, spec.rh * (1 - x / hb));
      if (spec.type === 'gambrel') return x <= hb / 2 ? spec.rh * (1 - 0.6 * x / hb) : Math.max(0, 1.4 * spec.rh * (hb - x) / hb);
      return 0;
    };

    // (the entrance on the wall stretch `dr`: its porch or stoop and the stair down from it, measured, not yet laid)
    const planEntry = (dr, allowPorch, pdMax = 9) => {
        const R = dr.rect, S = sideOf(R, dr.side), kR = rects.indexOf(R);
        const A0 = P(S.au, S.av), B0 = P(S.bu, S.bv);
        const dir = { x: (B0.x - A0.x) / S.L, z: (B0.z - A0.z) / S.L }, N = { x: dir.z, z: -dir.x };
        const Q = (t, d) => ({ x: A0.x + dir.x * t + N.x * d, z: A0.z + dir.z * t + N.z * d });
        const doorT = (dr.t0 + dr.t1) / 2, segLen = dr.t1 - dr.t0;
        const deckY = g + fh;
        const blockTop = roofSpecs[kR].top, blockSoffit = frames[kR].soffit;
        const onEnd = endSidesOf(roofSpecs[kR]).includes(dr.side);
        const craftsman = storeys === 1.5 || (!historic && storeys === 1 && id(17) < 0.3);
        const porchSeen = look >> 9 & 3;
        // (Lamp: how much yard there is in front of the door before the sidewalk's back edge, 4.6 m in from the curb:
        // a house set right up to the street (N Main at Summit) has no room for a porch, and a shallow yard a shallower
        // one, so it never stands out over the sidewalk or the street; a metre is kept for the steps down)
        const yard = (() => { const f = Q(doorT, 0.05), d = distanceToStreet(f.x, f.z, N.x, N.z); return d < 0 ? Infinity : d - 4.6; })();
        const sw = craftsman ? 1.8 : 1.5;
        // (Lamp: a porch's ceiling stands clear over the door's trim, 2.32 m up at least, its lean-to roof meeting the wall
        // under the eaves, or up in the gable on a gable end, at a pitch from 0.28 down to a low 0.08; where even that
        // can't clear the door, as under a low eave, the door has a stoop)
        let porch = null;
        if (allowPorch && yard >= 2.6 && (porchSeen ? porchSeen === 2 && segLen >= 2.6 : segLen >= 3.4 && id(8) < (historic ? 0.85 : ranch ? 0.3 : 0.65))) {
          const full = (historic && id(18) < 0.6) || (craftsman && id(18) < 0.7);
          const pw = full ? segLen - 0.2 : Math.min(segLen - 0.4, 3.6 + id(19) * 1.8);
          const pd = Math.min(historic ? 2.5 + id(20) * 0.5 : 2.1 + id(20) * 0.6, yard - 1, pdMax);
          const edge = Math.abs(doorT - S.L / 2) + pw / 2 + 0.3;
          const attach = onEnd ? Math.max(blockTop - 0.02, blockTop - 0.12 + gableAt(kR, dr.side, edge)) : Math.min(blockSoffit, blockTop - 0.05) - 0.05;
          const ph = Math.min(deckY + 2.65, attach - 0.05 - (pd + 0.3) * 0.08);
          if (ph >= deckY + 2.32 && pd >= 1.5) porch = { pw, pd, ph, yb: Math.min(ph + 0.05 + (pd + 0.3) * 0.28, attach) };
        }
        const outD = porch ? porch.pd : yard < Infinity ? Math.max(0.9, Math.min(1.3, yard - 0.1)) : 1.3;

        // Lamp: steps down from the porch or stoop to the lawn, as a builder lays them out: risers of 19 cm at most on
        // treads of 27 cm and up (never under 25), running straight out to where they meet the ground. Where the ground
        // falls away too fast for that before the sidewalk, as on a house up a bank right by the street, the stair turns
        // and runs down along the front of the house, clear of a wing or the garage door; and where even that runs out of
        // wall, it stops at a landing and turns again, out toward the street. Only where nothing fits do the steps get
        // steeper, as few as the treads allow. A flight of four risers or more has handrails both sides (the open side
        // along the house), from the top step down past the bottom one to the walk, which starts at its foot
        const RISE = 0.19, TREAD_MIN = 0.25, PITCH = RISE / 0.27;
        const at = (f, a) => [f.t + f.ut * a, f.d + f.ud * a];
        // the lawn under the stair at (t, d), across its width w
        const lawnAt = (t, d, w, ut, ud) => {
          const gs = [0, -0.5, 0.5].map((k) => { const q = Q(t - ud * w * k, d + ut * w * k); return groundHeight(q.x, q.z); });
          return { mid: (gs[0] * 2 + gs[1] + gs[2]) / 4 + LAWN_Y, low: Math.min(...gs) + LAWN_Y };
        };
        // how far a flight from (t, d) running (ut, ud) has to go to meet the lawn at a comfortable pitch, within `max`
        const meet = (f, max) => {
          let run = 0, drop = f.top - lawnAt(f.t, f.d, f.w, f.ut, f.ud).mid;
          if (drop <= 0.1) return { run: 0, drop, ok: true };
          for (let a = 0.27; a <= max + 0.001; a += 0.135) {
            const [t, d] = at(f, a);
            run = a; drop = f.top - lawnAt(t, d, f.w, f.ut, f.ud).mid;
            if (drop <= a * PITCH) return { run, drop, ok: true };
          }
          return { run, drop, ok: false };
        };
        // its risers: 19 cm or less where the run allows, else as many as treads of TREAD_MIN make room for
        const rise = (f, run, drop) => {
          if (drop <= 0.1) return { ...f, n: 0 };
          let n = Math.max(1, Math.ceil(drop / RISE));
          if (n > 1 && run / (n - 1) < TREAD_MIN) n = Math.max(1, Math.floor(run / TREAD_MIN) + 1);
          return { ...f, n, riser: drop / n, tread: n > 1 ? Math.min(0.34, run / (n - 1)) : 0, steep: drop / n > RISE + 0.005 };
        };
        const fdist = distanceToStreet(Q(doorT, outD).x, Q(doorT, outD).z, N.x, N.z);
        // (to a step short of the sidewalk, or right up to its back edge where there's no other way down)
        const reachOf = (d) => (fdist < 0 ? 8 : Math.max(0.3, fdist + outD - d - 5.1));
        const reachMax = (d) => (fdist < 0 ? 8 : Math.max(0.3, fdist + outD - d - 4.65));
        const straight = { t: doorT, d: outD, ut: 0, ud: 1, w: sw, top: deckY, outer: [-1, 1] };
        let plan = null, kind = 'straight', exit = 0;
        let m0 = meet(straight, reachOf(outD));
        if (!m0.ok) { const m1 = meet(straight, reachMax(outD)); if (m1.ok) m0 = m1; }
        // (Lamp: a straight flight that would come down on a driveway, from a door facing the drive's pad, turns along
        // the front instead where one side is clear of it, and stays straight where neither is)
        const onDrive = m0.ok && (() => {
          for (let d = outD; d <= outD + m0.run + 1.2; d += 0.3) for (const k of [-0.5, 0, 0.5]) {
            const q = Q(doorT + k * sw, d);
            if (onDriveway(q.x, q.z)) return true;
          }
          return false;
        })();
        if (m0.ok && !onDrive) plan = [rise(straight, m0.run, m0.drop)];
        else {
          // along the front: from the stoop's side, hugging the wall; or off the porch's end, along the house beyond
          // it (its railing open there), or from a landing in front of the porch's steps, along the porch. Each way as
          // far as the wall goes and up to 2.5 m past its corner, clear of the garage door and of any other part of
          // the house in its way
          const starts = [];
          if (!porch) { const wS = Math.max(0.8, Math.min(1.1, outD - 0.15)); starts.push({ wS, legD: 0.12 + wS / 2, from: 0.95, land: false, end: false }); }
          else {
            const wE = Math.min(1.1, porch.pd - 0.3);
            if (wE >= 0.8) starts.push({ wS: wE, legD: 0.12 + wE / 2, from: porch.pw / 2, land: false, end: true });
            if (yard >= outD + 1.3) starts.push({ wS: 1.2, legD: outD + 0.6, from: sw / 2, land: true, end: false });
          }
          const gd = hc.doors.length ? doorOnWall(hc.doors, A0, B0) : null;
          // the stretches along the wall, [t0, t1], where a lane `w` wide at `d` out from it is on a driveway
          // (sampled every 0.4 m, each span widened by the step and a quarter metre more)
          const spanMemo = new Map();
          // (how far the house runs along this wall's line, every block of it: paving past that is beside the house)
          const houseT = [Infinity, -Infinity];
          for (const o of rects) for (const [u, v] of [[o.u0, o.v0], [o.u1, o.v0], [o.u1, o.v1], [o.u0, o.v1]]) {
            const q = P(u, v), t = (q.x - A0.x) * dir.x + (q.z - A0.z) * dir.z;
            houseT[0] = Math.min(houseT[0], t); houseT[1] = Math.max(houseT[1], t);
          }
          const driveSpans = (d, w) => {
            const key = d + ',' + w;
            if (spanMemo.has(key)) return spanMemo.get(key);
            const spans = [];
            let from = null;
            for (let t = -3; t <= S.L + 3.001; t += 0.4) {
              const beside = t < houseT[0] || t > houseT[1];
              const on = [-0.5, 0, 0.5].some((k) => { const q = Q(t, d + k * w); return onDriveway(q.x, q.z, 0, beside); });
              if (on && from === null) from = t;
              if (!on && from !== null) { spans.push([from - 1.95, t + 1.35]); from = null; }
            }
            if (from !== null) spans.push([from - 1.95, Infinity]);
            spanMemo.set(key, spans);
            return spans;
          };
          const cands = [];
          for (const st of starts) for (const s of [-1, 1]) {
            const { wS, legD } = st;
            const blocks = gd ? [[gd[0] - 0.6, gd[1] + 0.6]] : [];
            for (const o of rects) {
              if (o === R) continue;
              const ts = [], ds = [];
              for (const [u, v] of [[o.u0, o.v0], [o.u1, o.v0], [o.u1, o.v1], [o.u0, o.v1]]) {
                const q = P(u, v), x = q.x - A0.x, z = q.z - A0.z;
                ts.push(x * dir.x + z * dir.z); ds.push(x * N.x + z * N.z);
              }
              // (a block whose face only lines up with this wall, or stands back from it, isn't in the way)
              if (Math.max(...ds) > legD - wS / 2 + 0.02 && Math.min(...ds) < legD + wS / 2 + 0.1) blocks.push([Math.min(...ts) - 0.2, Math.max(...ts) + 0.2]);
            }
            // (and a driveway beside the house: the steps stop short of it, with the walk from their foot (1.2 m past it) clear
            // of it too, so they turn the other way, or out toward the street, rather than come down where the car goes)
            blocks.push(...driveSpans(legD, wS));
            const t0 = doorT + s * st.from, exit = st.end ? s : 0;
            let lim = s > 0 ? S.L + 2.5 - t0 : t0 + 2.5;
            for (const [a, b] of blocks) {
              if (s > 0 && b > t0) lim = Math.min(lim, a - t0);
              if (s < 0 && a < t0) lim = Math.min(lim, t0 - b);
            }
            if (lim < 0.6) continue;
            const side = { t: t0, d: legD, ut: s, ud: 0, w: wS, top: deckY, outer: [s] };
            const top = st.land ? [{ land: [doorT, legD, sw, wS], top: deckY }] : [];
            const m = meet(side, lim);
            if (m.ok) { cands.push({ plan: [...top, rise(side, m.run, m.drop)], kind: 'side', score: 0, exit }); continue; }
            // (or all the way along, steeper)
            const along = rise(side, m.run, m.drop);
            cands.push({ plan: [...top, along], kind: 'squeezed', score: along.n ? along.riser : 0, exit });
            // to a landing at the wall's end, then out toward the street
            let n = Math.floor((lim - 1.0) / 0.28) + 1;
            if (n < 2) continue;
            const tL = (k) => t0 + s * ((k - 1) * 0.28 + 0.5);
            while (n > 2 && deckY - n * RISE < lawnAt(tL(n), legD, 1.0, 0, 1).mid + 0.1) n--;
            const yL = deckY - n * RISE;
            const out = { t: tL(n), d: legD + wS / 2, ut: 0, ud: 1, w: wS, top: yL, outer: [-1, 1] };
            const mo = meet(out, reachOf(out.d));
            const leg2 = mo.ok ? rise(out, mo.run, mo.drop) : (() => {
              const r = reachMax(out.d), [t, d] = at(out, r);
              return rise(out, r, yL - lawnAt(t, d, wS, 0, 1).mid);
            })();
            cands.push({ plan: [...top, { ...side, n, riser: RISE, tread: 0.28, steep: false }, { land: [tL(n), legD, 1.0, wS], top: yL }, leg2],
              kind: mo.ok ? 'turned' : 'squeezed', score: leg2.n ? leg2.riser : 0, exit });
          }
          // Lamp: or straight out from the door to a landing, and from there along the front of the house, either way
          // clear of a drive, of a wing standing out and of the wall's end: where the yard is too shallow for a run straight
          // down and the wall too short for one along it, the way a tight lot's steps go
          {
            const LD = Math.min(1.2, sw), reach = reachOf(outD);
            let n1 = Math.floor((reach - LD) / 0.28) + 1;
            const dL = (k) => outD + (k - 1) * 0.28 + LD / 2;
            while (n1 > 1 && deckY - n1 * RISE < lawnAt(doorT, dL(n1), sw, 0, 1).mid + 0.1) n1--;
            const yL = deckY - n1 * RISE, d2 = dL(n1);
            const clear = n1 >= 1 && ![[0, outD + 0.3], [0, d2], [-0.4, d2], [0.4, d2]].some(([k, d]) => { const q = Q(doorT + k * sw, d); return onDriveway(q.x, q.z); });
            if (clear && deckY - yL > 0.1) for (const s of [-1, 1]) {
              const blocks = [...(gd && d2 - LD / 2 < 0.5 ? [[gd[0] - 0.6, gd[1] + 0.6]] : []), ...driveSpans(d2, LD)];
              for (const o of rects) {
                if (o === R) continue;
                const ts = [], ds = [];
                for (const [u, v] of [[o.u0, o.v0], [o.u1, o.v0], [o.u1, o.v1], [o.u0, o.v1]]) {
                  const q = P(u, v), x = q.x - A0.x, z = q.z - A0.z;
                  ts.push(x * dir.x + z * dir.z); ds.push(x * N.x + z * N.z);
                }
                if (Math.max(...ds) > d2 - LD / 2 + 0.02 && Math.min(...ds) < d2 + LD / 2 + 0.1) blocks.push([Math.min(...ts) - 0.2, Math.max(...ts) + 0.2]);
              }
              const t0 = doorT + s * sw / 2;
              let lim = s > 0 ? S.L + 2.5 - t0 : t0 + 2.5;
              for (const [a, b] of blocks) {
                if (s > 0 && b > t0) lim = Math.min(lim, a - t0);
                if (s < 0 && a < t0) lim = Math.min(lim, t0 - b);
              }
              if (lim < 0.6) continue;
              const leg = { t: t0, d: d2, ut: s, ud: 0, w: LD, top: yL, outer: [-1, 1] };
              const m = meet(leg, lim);
              if (!m.ok) continue;
              cands.push({ plan: [{ ...straight, n: n1, riser: RISE, tread: 0.28, steep: false }, { land: [doorT, d2, sw, LD], top: yL }, rise(leg, m.run, m.drop)],
                kind: 'turned', score: 0 });
            }
          }
          // straight out but steeper, right up to the sidewalk
          const rM = reachMax(outD), [tE, dE] = at(straight, rM);
          const forced = rise(straight, rM, deckY - lawnAt(tE, dE, sw, 0, 1).mid);
          cands.push({ plan: [forced], kind: 'squeezed', score: forced.n ? forced.riser : 0 });
          if (m0.ok) cands.push({ plan: [rise(straight, m0.run, m0.drop)], kind: 'straight', score: 0 });
          const rank = (k) => ({ side: 0, straight: 0.5, turned: 1 })[k] ?? 2;
          cands.sort((a, b) => rank(a.kind) - rank(b.kind) || a.score - b.score);
          plan = cands[0].plan; kind = cands[0].kind; exit = cands[0].exit || 0;
        }
        // (Lamp: and where even that leaves the risers steep, as at a door right over a drive or a sidewalk with no
        // room to turn, a stoop is set a step down from the door's sill, the step out of the door taking one riser)
        let stoopTop = deckY;
        if (!porch && plan.some((f) => f.steep)) {
          const low = { ...straight, top: deckY - RISE }, ml = meet(low, reachMax(outD));
          const f = rise(low, ml.run, ml.drop);
          if (!f.steep || !f.n) { plan = [f]; kind = 'straight'; exit = 0; stoopTop = low.top; }
        }
        return { R, S, kR, A0, B0, dir, N, Q, doorT, segLen, deckY, stoopTop, craftsman, yard, sw, porch, outD, plan, kind, exit, at, lawnAt,
          score: plan.reduce((m, f) => Math.max(m, f.n ? f.riser : 0), 0) };
      };

    // Lamp: the front door needs DOOR_NEED from its floor to the eaves over it, whatever the windows beside it need.
    // Where the measured eaves come down too low for that, the door rises into the gable over it (a gable end with
    // the door in its middle), or the floor comes down nearer the ground (the foundation lower, not under 20 cm), or
    // the door goes to another wall facing the street that has the room for it, a wing's or the side of the house;
    // else that block's eaves are lifted the little they need (up to 0.7 m, its ridge kept where it can be: the LiDAR's
    // eaves on a small low house can read under 2.4 m). A house with none of those has no front door to the street,
    // and so no steps, light, number or walk leading to one
    let entry = null, layout = null; // 'wall' or 'gable'; and its entrance, planEntry's
    if (door && !garage) {
      const FH_MIN = 0.2;
      // the highest floor (not over fh, nor under FH_MIN) at which the door fits on its stretch, and how
      const fitOf = (d) => {
        const k = rects.indexOf(d.rect), e = wallEave(k, d.side), S = sideOf(d.rect, d.side);
        const fits = [];
        const fWall = Math.min(fh, e - DOOR_NEED);
        if (fWall >= FH_MIN) fits.push({ f: fWall, how: 'wall', cost: fh - fWall });
        if (Math.abs((d.t0 + d.t1) / 2 - S.L / 2) < 0.05) {
          const fGable = Math.min(fh, e + gableAt(k, d.side, 0.75) - DOOR_NEED - 0.12);
          if (fGable >= FH_MIN) fits.push({ f: fGable, how: 'gable', cost: fh - fGable + 0.15 });
        }
        return fits.sort((a, b) => a.cost - b.cost)[0] || null;
      };
      let fit = fitOf(door);
      if (!fit && street) {
        // another wall facing the street: the side's free stretch, at least 2.4 m of it, and seen (a wing's wall
        // against the house isn't drawn)
        const alts = [];
        rects.forEach((R, k) => {
          for (let i = 0; i < 4; i++) {
            if (R === door.rect && i === door.side) continue;
            const { S, cov, best } = freeStretch(R, i), n = wn(S), facing = n.x * street.x + n.z * street.z;
            if (facing < 0.15 || !best || best[1] - best[0] < 2.4) continue;
            const cv = k > 0 ? coveredBy(S, M) : null;
            if (cv && cv[1] - cv[0] > S.L * 0.7) continue;
            const d = { rect: R, side: i, t0: best[0], t1: best[1], cov }, f = fitOf(d);
            if (f) alts.push({ d, f, facing });
          }
        });
        alts.sort((a, b) => b.facing - a.facing);
        if (alts.length) { door = alts[0].d; fit = alts[0].f; entrances.moved++; }
      }
      if (!fit) {
        const k = rects.indexOf(door.rect), spec = roofSpecs[k];
        const lift = Math.max(FH_MIN, Math.min(fh, 0.3)) + DOOR_NEED + 0.01 - wallEave(k, door.side);
        if (lift > 0 && lift <= 0.7) {
          spec.top += lift;
          if (spec.rh) spec.rh = Math.max(Math.min(spec.rh, 0.5), spec.rh - lift);
          frames[k] = dryRoof(k);
          fit = fitOf(door);
          if (fit) entrances.raised++;
        }
      }
      if (fit) {
        entry = fit.how;
        if (fit.f < fh - 0.005) { fh = fit.f; hc.style[3] = fh; entrances.lowered++; }
        layout = planEntry(door, true);
        // (a porch too deep for its steps to get down in front of it is made shallower, down to 1.5 m, or the door has
        // a stoop instead)
        for (const pdMax of [1.9, 1.5]) {
          if (layout.score <= 0.195 || !layout.porch) break;
          const lp = planEntry(door, true, pdMax);
          if (lp.score < layout.score - 0.005) layout = lp;
        }
        if (layout.score > 0.195 && layout.porch) {
          const lp = planEntry(door, false);
          if (lp.score < layout.score - 0.02) layout = lp;
        }
        // (Lamp: a house up a bank over the street whose front steps can't get down at a decent pitch, in front of it
        // or along it, has its door on a side instead, where the ground comes up nearest its floor: a side door off a
        // stoop, a few steps down to the side yard)
        if (layout.score > 0.23) {
          let best = null;
          rects.forEach((R, k) => {
            for (let i = 0; i < 4; i++) {
              if (R === door.rect && i === door.side) continue;
              const { S, cov, best: free } = freeStretch(R, i), n = wn(S);
              if (!free || free[1] - free[0] < 2.6 || (street && n.x * street.x + n.z * street.z < -0.5)) continue;
              const cv = k > 0 ? coveredBy(S, M) : null;
              if (cv && cv[1] - cv[0] > S.L * 0.7) continue;
              const dx = (S.bu - S.au) / S.L, dv = (S.bv - S.av) / S.L;
              let tBest = -1, gBest = -Infinity;
              for (let t = free[0] + 1.3; t <= free[1] - 1.3 + 1e-6; t += 0.5) {
                const q = P(S.au + dx * t + S.nu * 1.2, S.av + dv * t + S.nv * 1.2), gq = groundHeight(q.x, q.z);
                if (gq > gBest) { gBest = gq; tBest = t; }
              }
              if (tBest < 0) continue;
              const d = { rect: R, side: i, t0: tBest - 1.3, t1: tBest + 1.3, cov }, f = fitOf(d);
              if (!f || f.f < fh - 0.005) continue;
              const lp = planEntry(d, false);
              if (lp.score < (best ? best.lp.score : layout.score) - 0.02) best = { d, f, lp };
            }
          });
          if (best) { door = best.d; entry = best.f.how; layout = best.lp; entrances.side++; }
        }
        entrances[entry]++;
      } else {
        entrances.none++;
        door = null;
      }
    }
    rects.forEach((R, k) => { frames[k] = roofOf(hc, R, roofSpecs[k]); });
    if (r.outlet) {
      const { wing } = r.outlet;
      const quad = (a, b, d, e, paint) => sQuad(c, a, b, d, e, lin(paint));
      if (wing && rects[wing.rect]) {
        const S = sideOf(rects[wing.rect], wing.side), t = S.L - wing.inset;
        const centre = P(S.au + S.du * t, S.av + S.dv * t);
        shopMounts.push(houseSign(r.outlet, centre, wn(S), 2 * Math.min(t, wing.inset),
          g + fh, g + wallEave(wing.rect, wing.side), null, quad));
      } else if (door && !garage) {
        const { Q, doorT, N, segLen, deckY, kR, porch, S } = layout;
        // A low gable can take a little more cloth above the door.
        // Clear both sloping ends and stop below the attic sill.
        const edge = Math.abs(doorT - S.L / 2) + r.outlet.width / 2;
        const rise = Math.max(0, Math.min(.38, gableAt(kR, door.side, edge) - .12));
        shopMounts.push(houseSign(r.outlet, Q(doorT, 0), N, segLen, deckY,
          g + wallEave(kR, door.side) + rise, porch, quad));
      }
    }
    const firstGutter = channels.length;
    const gutterPaint = richHomes && (id(34) < .78 ? trimRGB : lin(id(35) < .57 ? 0x676966 : 0xedece6));
    rects.forEach((R, k) => {
      const spec = roofSpecs[k], F = frames[k];
      const endSides = endSidesOf(spec);
      // (a skillion's high wall, the main block's only: a wing's lean-to leans on the house)
      const highSide = k === 0 && spec.type === 'shed' ? (spec.along === 'u' ? (spec.high > 0 ? 2 : 0) : (spec.high > 0 ? 1 : 3)) : -1;
      for (let i = 0; i < 4; i++) {
        const wallTop = i === highSide ? spec.top + spec.rh : spec.top;
        const S = sideOf(R, i);
        // a wing's wall against the main house is inside it
        if (k > 0) {
          const cv = coveredBy(S, M);
          if (cv && cv[1] - cv[0] > S.L * 0.7) continue;
        }
        const A = P(S.au, S.av);
        const at = (t) => P(S.au + S.du * t, S.av + S.dv * t);
        const isEnd = endSides.includes(i);
        const eaveRel = (isEnd ? spec.top - 0.02 : F.soffit) - g;
        const kindOf = garage ? K_BLANK : K_WALL;
        // Only slopes ending at this wall shed water here. Use the
        // roof's actual fascia, including any raise for a low doorway.
        if (richHomes && !isEnd && spec.type !== 'flat') {
          const shed = spec.type === 'shed';
          const side = spec.along === 'u' ? S.nv : S.nu;
          if (!shed || Math.sign(side) !== spec.high) {
            const end = at(S.L);
            // At a hip one pair of channels carries through the corner.
            const over = spec.type === 'hip' ? (i % 2 ? .446 : .603) : .30;
            const blocked = rects.length > 1 ? freeStretch(R, i).cov : [];
            const opening = hc.doors.length ? doorOnWall(hc.doors, A, end) : null;
            const front = door?.rect === R && door.side === i ? layout : null;
            gutterRun(channels, A, end, F.soffit + FASCIA, over, gutterPaint, blocked, opening,
              front, id(spec.type === 'hip' ? 41 : 41 + i) < .5, lawnLevel, firstGutter);
          }
        }
        if (door && door.rect === R && door.side === i) {
          // the front: the door's stretch, the rest of the front beside it, wings' stretches behind them
          const cuts = [...new Set([0, S.L, door.t0, door.t1, ...door.cov.flat()].map((t) => Math.max(0, Math.min(S.L, t))))].sort((a, b) => a - b);
          for (let j = 0; j + 1 < cuts.length; j++) {
            const t0 = cuts[j], t1 = cuts[j + 1];
            if (t1 - t0 < 0.05) continue;
            const midT = (t0 + t1) / 2;
            const kind = midT > door.t0 && midT < door.t1 ? (entry === 'gable' ? K_ENTRY : K_FRONT) : door.cov.some(([a, b]) => midT > a && midT < b) ? K_WALL : K_FACADE;
            pushWall(hc, at(t0), at(t1), base, wallTop, kind, eaveRel);
          }
        } else {
          const end = at(S.L), opening = pushWall(hc, A, end, base, wallTop, kindOf, eaveRel);
          if (detached && richHomes && opening) {
            garageCasing(hc, A, end, opening, base, eaveRel, isEnd && spec.type === 'gable' ? spec.rh : 0);
          }
        }
        // the gable over an end wall
        if (isEnd && F.ends) {
          const sa = i === 1 || i === 2 ? 1 : -1;
          const n = wn(S);
          const pts = F.ends.map(([b, y]) => F.W(sa * F.ha, b, y));
          const doorBelow = entry === 'gable' && door.rect === R && door.side === i;
          wallPoly(hc, pts, n.x, n.z, spec.type === 'shed' || garage ? K_BLANK : doorBelow ? K_GABLE_DOOR : K_GABLE, spec.top - g, spec.rh, g);
        }
      }
    });

    // The roofs' shapes on the house's collider, so the helicopter can set down on them (controllers.js)
    if (r.collider) {
      r.collider.roofs = rects.map((R, k) => {
        const F = frames[k], s = roofSpecs[k], C = P((R.u0 + R.u1) / 2, (R.v0 + R.v1) / 2);
        return { cx: C.x, cz: C.z, ax: F.aDir.x, az: F.aDir.z, bx: F.bDir.x, bz: F.bDir.z, ha: F.ha, hb: F.hb,
          top: s.top, rh: s.rh, type: s.type, high: s.high || 0 };
      });
      // its top at the ridges, so what flies at rooftop height meets the roof rather than passing through it
      for (const R of r.collider.roofs) r.collider.maxY = Math.max(r.collider.maxY, R.top + (R.type === 'flat' ? 0.35 : R.rh));
    }
    const MF = frames[0];
    // Christmas lights on about a third of them, in their weeks: warm white mostly, the old many-colored, red and green or
    // ice blue strings
    if (festive() && !garage && MF.edges && id(71) < (apt ? 0.1 : 0.34)) {
      const s = id(72), style = s < 0.45 ? 0 : s < 0.78 ? 1 : s < 0.9 ? 2 : 3;
      for (const line of MF.edges) {
        // Hang these below the gutter's lip. Rakes stay at mid-board.
        const lower = richHomes && type !== 'flat' && line.length === 2 && line[0][1] === line[1][1];
        const bulbs = lower ? line.map(([x, y, z]) => [x, y - .075, z]) : line;
        c.fine.lights.run(bulbs, [0, 1, 0], style);
      }
    }
    // Dormers where the photo shows them, else on a storey-and-a-half house and on many foursquares' hipped roofs
    const dormersSeen = look >> 13 & 3;
    const dormered = dormersSeen ? dormersSeen === 2 : storeys === 1.5 || (type === 'hip' && storeys >= 2 && id(13) < 0.7);
    if (!garage && !apt && (type === 'gable' || type === 'hip') && dormered) {
      const fN = frontSide >= 0 ? wn(sideOf(M, frontSide)) : null;
      const dotB = fN ? fN.x * MF.bDir.x + fN.z * MF.bDir.z : 0;
      if (Math.abs(dotB) > 0.7) {
        // the front slope: one wide shed dormer, or one or two gabled ones
        const sb = Math.sign(dotB);
        const ridgeLen = 2 * MF.ha;
        if (type === 'gable' && id(14) < 0.45 && ridgeLen > 6) { if (addDormer(hc, MF, sb, 0, ridgeLen * 0.5, true)) dormers++; }
        else if (type === 'gable' && ridgeLen > 9 && id(14) < 0.75) {
          for (const s of [-1, 1]) if (addDormer(hc, MF, sb, s * ridgeLen * 0.22, 1.9, false)) dormers++;
        } else if (addDormer(hc, MF, sb, 0, Math.min(2.4, ridgeLen * 0.35), false)) dormers++;
      } else if (type === 'gable' && storeys === 1.5 && MF.ha > 3.5) {
        // a front-gabled house: a shed dormer on one side slope
        if (addDormer(hc, MF, id(15) < 0.5 ? -1 : 1, -MF.ha * 0.15, MF.ha * 0.9, true)) dormers++;
      }
    }

    // A chimney: up the outside of a side gable, else through the roof near the ridge
    if (!garage && type !== 'flat' && id(6) < (historic ? 0.7 : 0.45)) {
      const chim = matKind === M_BRICK ? hc.sc : lin(CHIMNEY);
      const cap = (p, axis, height) => {
        const { x, z } = axis;
        if (richHomes) {
          // Keep the original height for flight and collision. The clay
          // liner and the coping occupy the top of the old solid stack.
          addBox(c, p, x, z, 0.85, 0.73, height - 0.124, height - 0.04, lin(0x92877b));
          addBox(c, p, x, z, 0.39, 0.34, height - 0.04, height + 0.116, lin(0x975d43));
          const top = height + 0.12;
          const q = (a, b) => [p.x + x * a - z * b, top, p.z + z * a + x * b];
          sQuad(c, q(-0.15, -0.13), q(-0.15, 0.13), q(0.15, 0.13), q(0.15, -0.13), lin(0x27221e));
        } else addBox(c, p, x, z, 0.84, 0.72, height, height + 0.12, chim.map((v) => v * 0.6));
      };
      const recess = richHomes ? 0.124 : 0;
      const ridgeY = MF.top + MF.rh;
      const fN = frontSide >= 0 ? wn(sideOf(M, frontSide)) : { x: 0, z: 0 };
      const endFacesFront = Math.abs(fN.x * MF.aDir.x + fN.z * MF.aDir.z) > 0.7;
      const sgn = id(7) < 0.5 ? -1 : 1;
      if ((type === 'gable' || type === 'gambrel') && !endFacesFront) {
        const b = MF.hb * 0.3 * (id(16) < 0.5 ? -1 : 1);
        const p3 = MF.W(sgn * (MF.ha + 0.32), b, 0), p = { x: p3[0], z: p3[2] };
        addBox(c, p, MF.bDir.x, MF.bDir.z, 1.1, 0.62, base, MF.top - 0.4, chim, BRICK);
        addBox(c, p, MF.bDir.x, MF.bDir.z, 0.72, 0.6, MF.top - 0.4, ridgeY + 0.7 - recess, chim, BRICK);
        cap(p, MF.bDir, ridgeY + 0.7);
        if (r.collider) r.collider.maxY = Math.max(r.collider.maxY, ridgeY + 0.82);
      } else {
        const b = MF.hb * 0.3 * sgn, a = (MF.ha - MF.hb > 1 ? (MF.ha - MF.hb) * 0.6 : MF.ha * 0.3) * (id(16) < 0.5 ? -1 : 1);
        const p3 = MF.W(a, b, 0), p = { x: p3[0], z: p3[2] };
        const yTop = Math.max(MF.top + MF.rh * (1 - Math.abs(b) / MF.hb) + 1.0, ridgeY + 0.4);
        addBox(c, p, MF.aDir.x, MF.aDir.z, 0.72, 0.6, MF.top, yTop - recess, chim, BRICK);
        cap(p, MF.aDir, yTop);
        if (r.collider) r.collider.maxY = Math.max(r.collider.maxY, yTop + 0.12);
      }
    }

    // The front door's wall: its porch or stoop and steps, its light and number, a walk to the street, shrubs
    if (door && !garage) {
      const { S, dir, N, Q, doorT, deckY, stoopTop, craftsman, yard, sw, porch, outD, plan, kind, exit, at, lawnAt } = layout;
      const yaw = Math.atan2(-dir.z, dir.x);
      // what the porch or stoop, the steps and the walk take up, as [t0, t1, d0, d1] along the wall and out from it,
      // and where shrubs would go (t, d, radius, colour), kept off them once they're laid out
      const used = [], hard = [], shrubSpots = [];
      const firstSolid = entrySolids.length;
      // (each part's box, square to the wall: [t0, t1, d0, d1] along it and out from it, from y0 up to y1; a car runs
      // into it, as into the house, and someone on foot or on a bike goes on as before)
      const solid = ([t0, t1, d0, d1], y0, y1, walk) => {
        if (t1 - t0 < 0.05 || d1 - d0 < 0.05) return; // (a single riser's flight has no run)
        const p = Q((t0 + t1) / 2, (d0 + d1) / 2), hx = (t1 - t0) / 2, hz = (d1 - d0) / 2, cs = dir.x, sn = -dir.z;
        const ex = Math.abs(cs) * hx + Math.abs(sn) * hz, ez = Math.abs(sn) * hx + Math.abs(cs) * hz;
        const c = { minX: p.x - ex, maxX: p.x + ex, minZ: p.z - ez, maxZ: p.z + ez, minY: y0, maxY: y1,
          obb: { cx: p.x, cz: p.z, hx, hz, cs, sn }, walk };
        c.stepOn = entryStep(c);
        entrySolids.push(c);
      };
      const skirtBaseOf = (t0, t1, pd) => Math.min(base, groundHeight(Q(t0, pd).x, Q(t0, pd).z) - 0.4, groundHeight(Q(t1, pd).x, Q(t1, pd).z) - 0.4);
      if (porch) {
        porches++;
        const { pw, pd, ph } = porch;
        const t0 = doorT - pw / 2, t1 = doorT + pw / 2;
        used.push([t0, t1, 0, pd]);
        solid([t0 - 0.04, t1 + 0.04, 0, pd + 0.03], skirtBaseOf(t0, t1, pd), ph + 0.1, { flat: deckY });
        // the deck on its skirt, the ceiling, posts (on brick piers on a craftsman porch), beams
        const skirtBase = skirtBaseOf(t0, t1, pd);
        const screen = richHomes && !craftsman && matKind !== M_BRICK && id(63) < 0.55;
        const skirt = matKind === M_BRICK ? BRICK : screen ? LATTICE : BLOCK;
        const facing = screen ? trimRGB : matKind === M_BRICK ? hc.sc : lin(0x6d6a64);
        addBox(c, Q(doorT, pd / 2), dir.x, dir.z, pw, pd, skirtBase, deckY - 0.1, facing, skirt);
        const deck = Q(doorT, pd / 2 + 0.03);
        addBox(c, deck, dir.x, dir.z, pw + 0.08, pd + 0.06, deckY - 0.1, deckY - noseDepth, lin(DECK));
        if (noseDepth) steps.push(deck.x, deckY - noseDepth, deck.z, yaw, pw + 0.12, noseDepth, pd + 0.10, 2);
        const nPosts = pw > 6.2 ? 4 : 2;
        if (screen) {
          addBox(c, Q(doorT, pd), dir.x, dir.z, pw + 0.05, 0.055, deckY - 0.18, deckY - 0.1, trimRGB);
          for (const t of [t0, t1]) addBox(c, Q(t, pd / 2), N.x, N.z, pd, 0.055, deckY - 0.18, deckY - 0.1, trimRGB);
          for (let i = 0; i < nPosts; i++) {
            const p = Q(t0 + i * pw / (nPosts - 1), pd);
            addBox(c, p, dir.x, dir.z, 0.096, 0.073, skirtBase, deckY - 0.1, trimRGB);
          }
        }
        for (let k = 0; k < nPosts; k++) {
          const p = Q(t0 + 0.2 + (k * (pw - 0.4)) / (nPosts - 1), pd - 0.2);
          if (craftsman) {
            const masonry = matKind === M_BRICK || (!richHomes && matKind !== M_SHAKE && matKind !== M_CLAP);
            const brick = masonry ? hc.sc : lin(pick(BRICKS, id(22)));
            addBox(c, p, dir.x, dir.z, 0.5, 0.5, deckY, deckY + 0.95, brick, BRICK);
            addBox(c, p, dir.x, dir.z, 0.3, 0.3, deckY + 0.95, ph - 0.28, trimRGB, 0, richHomes ? 0.053 : 0);
          } else addBox(c, p, dir.x, dir.z, 0.17, 0.17, deckY, ph - 0.28, trimRGB);
          if (richHomes) {
            if (craftsman) addBox(c, p, dir.x, dir.z, 0.582, 0.582, deckY + 0.944, deckY + 1.015, lin(0xb8afa1), 0, 0.016);
            const baseY = deckY + (craftsman ? 1.015 : 0), width = craftsman ? 0.358 : 0.23;
            addBox(c, p, dir.x, dir.z, width, width, baseY, baseY + 0.11, trimRGB);
            addBox(c, p, dir.x, dir.z, 0.29, 0.29, ph - 0.392, ph - 0.3, trimRGB, 0, -0.024);
          }
        }
        addBox(c, Q(doorT, pd - 0.2), dir.x, dir.z, pw, 0.24, ph - 0.3, ph, trimRGB);
        for (const t of [t0 + 0.2, t1 - 0.2]) addBox(c, Q(t, pd / 2), N.x, N.z, pd, 0.2, ph - 0.3, ph, trimRGB);
        fQuad(c, [Q(t0, 0).x, ph, Q(t0, 0).z], [Q(t1, 0).x, ph, Q(t1, 0).z], [Q(t1, pd).x, ph, Q(t1, pd).z], [Q(t0, pd).x, ph, Q(t0, pd).z], lin(CEILING));
        // its roof: a lean-to off the house, with fascia
        const yb = porch.yb, yf = ph + 0.05;
        const e0 = Q(t0 - 0.3, 0), e1 = Q(t1 + 0.3, 0), f0 = Q(t0 - 0.3, pd + 0.3), f1 = Q(t1 + 0.3, pd + 0.3);
        sQuad(c, [e0.x, yb, e0.z], [e1.x, yb, e1.z], [f1.x, yf, f1.z], [f0.x, yf, f0.z], hc.shade);
        // A lettered fascia stays with its roof when the fine trim is culled.
        const lettered = r.outlet && !r.outlet.wing;
        const fascia = lettered ? sQuad : fQuad, drop = lettered ? fasciaHeight(porch, deckY) : .2;
        fascia(c, [f0.x, yf, f0.z], [f1.x, yf, f1.z], [f1.x, yf - drop, f1.z], [f0.x, yf - drop, f0.z], trimRGB);
        for (const [e, f] of [[e0, f0], [e1, f1]]) fascia(c, [e.x, yb, e.z], [f.x, yf, f.z], [f.x, yf - drop, f.z], [e.x, yb - drop, e.z], trimRGB);
        // railings round the deck, open at the steps
        if (fh >= 0.4 && id(23) < 0.85) {
          const rail = (p, q) => {
            const L = Math.hypot(q.x - p.x, q.z - p.z);
            if (L < 0.4) return;
            const bays = richHomes ? Math.max(1, Math.round(L / 1.23)) : 1;
            const angle = Math.atan2(-(q.z - p.z), q.x - p.x);
            for (let i = 0; i < bays; i++) {
              const t = (i + 0.5) / bays;
              rails.push(p.x + (q.x - p.x) * t, deckY, p.z + (q.z - p.z) * t, angle, L / bays, ...trimRGB);
            }
          };
          // (or, where the steps go down off one end, all along the front and open at that end over them)
          if (exit) rail(Q(t0 + 0.2, pd - 0.2), Q(t1 - 0.2, pd - 0.2));
          else {
            rail(Q(t0 + 0.2, pd - 0.2), Q(doorT - sw / 2, pd - 0.2));
            rail(Q(doorT + sw / 2, pd - 0.2), Q(t1 - 0.2, pd - 0.2));
          }
          const open = exit ? plan.find((f) => f.n !== undefined)?.w + 0.12 : 0;
          rail(Q(t0 + 0.2, exit < 0 ? open : 0.15), Q(t0 + 0.2, pd - 0.2));
          rail(Q(t1 - 0.2, exit > 0 ? open : 0.15), Q(t1 - 0.2, pd - 0.2));
        }
        // shrubs either side of the steps, and at the porch's ends
        for (const s of [-1, 1]) {
          shrubSpots.push([doorT + s * (sw / 2 + 0.75), pd + 0.6, 0.5 + id(24 + s) * 0.3, pick(SHRUBS, id(26 + s))]);
          const t = s < 0 ? t0 - 0.9 : t1 + 0.9;
          if (t > 0.6 && t < S.L - 0.6) shrubSpots.push([t, 0.8, 0.6 + id(28 + s) * 0.35, pick(SHRUBS, id(29 + s))]);
        }
      } else {
        // a stoop: a landing at the door, shallower where the sidewalk is close
        const stoopP = Q(doorT, outD / 2);
        const stoopBase = Math.min(base, groundHeight(stoopP.x, stoopP.z) - 0.4);
        addBox(c, stoopP, dir.x, dir.z, 1.9, outD, stoopBase, stoopTop - noseDepth, lin(CONCRETE), BLOCK);
        if (noseDepth) steps.push(stoopP.x, stoopTop - noseDepth, stoopP.z, yaw, 1.94, noseDepth, outD + 0.046, 0);
        used.push([doorT - 0.95, doorT + 0.95, 0, outD]);
        solid(used[used.length - 1], stoopBase, stoopTop, { flat: stoopTop });
        for (const s of [-1, 1]) for (const t of [doorT + s * 1.9, doorT + s * 3.4]) {
          if (t < 0.6 || t > S.L - 0.6) continue;
          shrubSpots.push([t, 0.75, 0.45 + id(31 + t) * 0.3, pick(SHRUBS, id(33 + t))]);
        }
      }

      stairs[kind]++;
      // lay it: each tread a block down into the ground, landings the same; handrails on four risers or more
      const railRGB = porch ? trimRGB : lin(0x24262a);
      let foot = { t: doorT, d: outD, ut: 0, ud: 1 };
      for (const f of plan) {
        if (f.land) {
          const [t, d, lw, ld] = f.land, p = Q(t, d), gl = lawnAt(t, d, lw, 1, 0).low;
          const lb = Math.min(gl - 0.35, f.top - 0.5);
          tread(p, lb, f.top, yaw, lw, ld, !!porch);
          used.push([t - lw / 2, t + lw / 2, d - ld / 2, d + ld / 2]); hard.push(used[used.length - 1]);
          solid(used[used.length - 1], lb, f.top, { flat: f.top, stair: true });
          continue;
        }
        if (!f.n) continue;
        const across = [-f.ud, f.ut]; // (t, d) to the flight's right
        const yw = f.ut ? yaw + Math.PI / 2 : yaw;
        for (let k = 1; k < f.n; k++) {
          const top = f.top - k * f.riser, [t, d] = at(f, (k - 0.5) * f.tread), p = Q(t, d);
          const stepBase = Math.min(lawnAt(t, d, f.w, f.ut, f.ud).low - 0.35, top - f.riser - 0.35);
          tread(p, stepBase, top, yw, f.w, f.tread, !!porch);
        }
        const len = (f.n - 1) * f.tread;
        const [te, de] = at(f, len);
        const fp = [Math.min(f.t, te) - Math.abs(across[0]) * f.w / 2, Math.max(f.t, te) + Math.abs(across[0]) * f.w / 2,
          Math.min(f.d, de) - Math.abs(across[1]) * f.w / 2, Math.max(f.d, de) + Math.abs(across[1]) * f.w / 2];
        used.push(fp); hard.push(fp);
        // (its box up to the top step, and on up to the handrails over a railed flight)
        solid(fp, Math.min(lawnAt(f.t, f.d, f.w, f.ut, f.ud).low, lawnAt(te, de, f.w, f.ut, f.ud).low) - 0.4, f.top + (f.n >= 4 ? 0.9 : 0),
          (() => { const o = Q(f.t, f.d), e = Q(f.t + f.ut, f.d + f.ud); return { stair: true, y0: f.top, riser: f.riser, tread: f.tread, n: f.n, ox: o.x, oz: o.z, ux: e.x - o.x, uz: e.z - o.z }; })());
        if (f.steep) stairs.steep++;
        if (f.n >= 4) {
          stairs.railed++;
          for (const side of f.outer) {
            const off = side * (f.w / 2 - 0.06);
            const P3 = (a, y) => { const [t, d] = at(f, a), q = Q(t + across[0] * off, d + across[1] * off); return [q.x, y, q.z]; };
            const groundAt = (a) => { const [t, d] = at(f, a), q = Q(t + across[0] * off, d + across[1] * off); return groundHeight(q.x, q.z) + LAWN_Y; };
            // the nosings' line, the rail 0.88 m over it, run on past the bottom step and level for 0.3 m
            const nose = (a) => f.top - f.riser - (a * f.riser) / f.tread;
            const aEnd = len + 0.3, yEnd = Math.max(f.top - f.n * f.riser, groundAt(aEnd)) + 0.88;
            // posts on the top tread, on a middle one in a long flight, and in the ground past the foot
            const posts = [[0.08, f.top - f.riser]];
            if (len > 2.2) { const k = Math.round(f.n / 2); posts.push([(k - 0.5) * f.tread, f.top - k * f.riser]); }
            posts.push([aEnd, groundAt(aEnd)]);
            const pickets = [];
            for (let a = 0.21; a < len - 0.06; a += 0.13) pickets.push([P3(a, nose(a) + 0.1), P3(a, nose(a) + 0.88)]);
            handrail(c, [P3(0.08, nose(0.08) + 0.88), P3(len, f.top - f.n * f.riser + 0.88), P3(aEnd, yEnd)],
              [[P3(0.08, nose(0.08) + 0.1), P3(len, f.top - f.n * f.riser + 0.1)]],
              posts.map(([a, y]) => [P3(a, y - 0.02), P3(a, a === aEnd ? yEnd : nose(a) + 0.88)]), pickets, railRGB, !!porch);
          }
        }
        foot = { t: te, d: de, ut: f.ut, ud: f.ud, w: f.w };
      }
      // the porch light by the door and the house number on the other side
      const lp = Q(doorT - 0.9, 0.08);
      lamps.push(lp.x, deckY + 1.8, lp.z, yaw);
      if (richHomes) entryColors.push(...trimRGB);
      const num = addresses ? numberFor(ring, r.cx, r.cz, Math.max(fb.L, fb.W) / 2 + 8) : 0;
      if (num > 0) {
        const pp = Q(doorT + 0.95, 0.03);
        plates.push(pp.x, deckY + 1.6, pp.z, Math.atan2(N.x, N.z), num, String(num).length);
      }
      // a front walk from the foot of the steps to the sidewalk, following the ground; it stops at the sidewalk's back
      // edge (4.6 m from the curb: the tree lawn, then the sidewalk from 2.9 m, as build-annarbor.py lays them). From a
      // stair that comes down along the house it starts beside the bottom step, against the wall
      const walkT = foot.ut ? foot.t + foot.ut * 0.6 : foot.t;
      const footD = foot.ut ? foot.d - foot.w / 2 : foot.d;
      const s0 = Q(walkT, footD);
      const toStreet = distanceToStreet(s0.x, s0.z, N.x, N.z);
      const walk = frontWalk(s0, N, toStreet - 4.5);
      const startD = footD + (walk?.start || 0), walkLen = walk ? walk.end - walk.start : 0;
      // Even a single short slab bridges the grass between a long
      // flight and the sidewalk.
      if (walk) {
        used.push([walkT - 0.6, walkT + 0.6, startD, startD + walkLen]); hard.push(used[used.length - 1]);
        const n = Math.ceil(walkLen / 2.5), walkRGB = lin(CONCRETE);
        // each piece cut smaller (in four, down to 30 cm) where the ground bends under it more than a centimetre
        // from its two triangles' planes: on a hill a 2.5 m piece laid flat between its corners had the lawn, which
        // follows the ground, bulge up through it and hide it seen low, flickering as the camera moved
        const at = (t, d) => { const q = Q(t, d); return [q.x, groundHeight(q.x, q.z) + LAWN_Y + 0.03, q.z]; };
        const lay = (t0, t1, d0, d1) => {
          const A = at(t0, d0), B = at(t1, d0), C = at(t1, d1), D = at(t0, d1);
          if (d1 - d0 > 0.3) {
            const off = (u, v) => { // the ground over the piece's own surface at (u, v) of it, 0 to 1 each way
              const q = at(t0 + (t1 - t0) * u, d0 + (d1 - d0) * v);
              const plane = u >= v ? A[1] + (B[1] - A[1]) * u + (C[1] - B[1]) * v : A[1] + (C[1] - D[1]) * u + (D[1] - A[1]) * v;
              return q[1] - plane;
            };
            if ([[0.5, 0.5], [0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5], [0.75, 0.25], [0.25, 0.75]].some(([u, v]) => off(u, v) > 0.01)) {
              const tm = (t0 + t1) / 2, dm = (d0 + d1) / 2;
              lay(t0, tm, d0, dm); lay(tm, t1, d0, dm); lay(tm, t1, dm, d1); lay(t0, tm, dm, d1);
              return;
            }
          }
          if (richHomes) c.fine.walks.push(c.fine.pos.length / 3, t0 - walkT, t1 - walkT, d0 - startD, d1 - startD);
          fQuad(c, A, B, C, D, walkRGB);
        };
        for (let k = 0; k < n; k++) lay(walkT - 0.6, walkT + 0.6, startD + (walkLen * k) / n, startD + (walkLen * (k + 1)) / n);
      }
      // the shrubs, off the steps, the landings and the walk (a porch's or stoop's edge they may tuck under a little),
      // and inside the yard, never out over the sidewalk
      const planted = [];
      for (const [t, d, rad, hex] of shrubSpots) {
        const near = (b, m) => Math.hypot(Math.max(b[0] - t, 0, t - b[1]), Math.max(b[2] - d, 0, d - b[3])) < m;
        if (hard.some((b) => near(b, rad * 0.85 + 0.05)) || used.some((b) => near(b, rad * 0.5)) || d + rad > yard + 0.05) continue;
        let size = rad;
        let p = plantBesideEntry(Q, t, d, size, S.L, yard, doorT, used, hard, planted);
        if (!p && rad > 0.45) {
          size = Math.max(0.35, rad * 0.63);
          p = plantBesideEntry(Q, t, d, size, S.L, yard, doorT, used, hard, planted);
        }
        if (!p) continue;
        shrubs.push(p.x, groundHeight(p.x, p.z) + LAWN_Y, p.z, size, ...lin(hex));
      }
      // Use the existing entry's spatial index to find the beds and
      // front walk near the player, including streamed squares.
      const entry = entrySolids[firstSolid];
      if (richHomes && entry) {
        if (planted.length) entry.planting = planted;
        // Keep the plan with the entry's existing spatial record. Only
        // nearby houses need to resolve lawn polygons and plant sites.
        const corner = Q(0, 0);
        entry.garden = { x: corner.x, z: corner.z, ux: dir.x, uz: dir.z, length: S.L, yard,
          door: doorT, deck: porch?.pd || 0, used, seed: id(84), garages: hc.garages };
        if (walk) {
          const p = Q(walkT, startD + walkLen / 2);
          entry.frontWalk = { cx: p.x, cz: p.z, hx: 0.6, hz: walkLen / 2, cs: dir.x, sn: -dir.z };
        }
      }
      // (Lamp: a newer house's mail comes to a box on a post at the curb, out on the tree lawn by the walk, where the
      // carrier reaches it from the truck, its door to the street; an older one's, as in Ann Arbor's old neighbourhoods,
      // to a box or a slot by the front door. Not in a driveway's mouth, nor at a corner's curb ramps, nor out on a
      // parking lot a house fronts; main.js keeps it off a street tree's or a pole's spot)
      if (toStreet > 5.3 && toStreet < 34.5 && !historic && !apt && (modern || ranch) && id(24) < 0.8) {
        // (on one side of the walk or, where that's the driveway's mouth, the other; and where the walk meets the curb
        // right by the driveway, a step or two further along it, clear of the drive)
        const side = id(25) < 0.5 ? -1 : 1, off = 0.8 + id(26) * 0.6;
        for (const [s, o] of [[side, off], [-side, off], [side, off + 1.4], [-side, off + 1.4], [side, off + 2.8], [-side, off + 2.8]]) {
          const m = Q(walkT + s * o, footD + toStreet - 0.45);
          const street = nearestRoads(m.x, m.z, 30)[0]?.road;
          const corner = nearestRoads(m.x, m.z, 14).some(({ road }) => road !== street && road.name !== street?.name);
          if (corner || [[0, 0], [3, 0], [-3, 0], [0, 3], [0, -3]].some(([a, b]) => onParkingLot(m.x + a, m.z + b))) break;
          if (onCurbCut(m.x, m.z)) continue;
          mailboxes.push(m.x, groundHeight(m.x, m.z) + LAWN_Y, m.z, Math.atan2(N.x, N.z));
          if (richHomes) postLabels.push(num, String(num).length, id(37));
          break;
        }
      }
    }
    houses++;
  }

  const group = new THREE.Group();
  group.name = 'AnnArborHouses';
  for (const c of cells.values()) {
    if (c.idx.length) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(c.pos, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(c.nor, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(c.col, 3));
      geo.setAttribute('wallInfo', new THREE.Float32BufferAttribute(c.info, 4));
      geo.setAttribute('houseInfo', new THREE.Float32BufferAttribute(c.house, 4));
      geo.setAttribute('houseStyle', new THREE.Float32BufferAttribute(c.style, 4));
      geo.setIndex(c.idx);
      geo.computeBoundingSphere();
      const m = new THREE.Mesh(geo, wallMaterial);
      m.name = 'HouseWalls';
      m.castShadow = m.receiveShadow = true;
      m.userData.shadowStandIn = true;
      group.add(m);
    }
    if (c.sPos.length) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(c.sPos, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(c.sCol, 3));
      if (richHomes) {
        const facing = new Uint8Array(c.sPos.length / 3);
        const kinds = c.facings || [];
        for (let i = 0; i < kinds.length; i += 3) facing.fill(kinds[i + 2], kinds[i], kinds[i + 1]);
        geo.setAttribute('facing', new THREE.BufferAttribute(facing, 1, true));
      }
      geo.computeVertexNormals();
      geo.computeBoundingSphere();
      const m = new THREE.Mesh(geo, roofMaterial);
      m.name = 'HouseRoofs';
      m.castShadow = m.receiveShadow = true;
      m.userData.shadowStandIn = true;
      group.add(m);
    }
  }
  for (const f of fineCells.values()) {
    if (!f.lights.empty) {
      const m = new THREE.Mesh(f.lights.geometry(), lightStringMaterial());
      m.name = 'HouseLights';
      m.userData.cullDistance = 700;
      group.add(m);
    }
    if (!f.pos.length) continue;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(f.pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(f.col, 3));
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    if (richHomes) {
      trimMaterial ||= walkFinish(cityUniforms);
      const coords = new Uint16Array(f.pos.length / 3 * 2);
      // Reserve (0,0) for the trim and the ceilings in this same batch.
      for (let i = 0; i < f.walks.length; i += 5) {
        const j = f.walks[i] * 2;
        const l = (f.walks[i + 1] + 1) * 32767.5, r = (f.walks[i + 2] + 1) * 32767.5;
        const a = f.walks[i + 3] * (65535 / 32), b = f.walks[i + 4] * (65535 / 32);
        coords.set([l, a, r, a, r, b, l, a, r, b, l, b], j);
      }
      geo.setAttribute('walkCoord', new THREE.BufferAttribute(coords, 2, true));
    }
    const m = new THREE.Mesh(geo, richHomes ? trimMaterial : solidMaterial);
    m.name = 'HouseTrim';
    m.receiveShadow = true;
    m.userData.cullDistance = 420;
    group.add(m);
  }

  // The details only seen up close, instanced so the scene's culling draws them only near the camera
  const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  const at = new THREE.Vector3(), size = new THREE.Vector3(), col = new THREE.Color();
  const instanced = (geo, mat, count, name, cull) => {
    const mesh = new THREE.InstancedMesh(geo, mat, count);
    mesh.instanceMatrix.needsUpdate = true;
    mesh.name = name;
    mesh.userData.terrain = 'set';
    mesh.userData.cullDistance = cull;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };
  if (richHomes) installGutters(group, channels, instanced, streamed);
  if (rails.length) {
    // Bound both batches by the complete set before partitioning it.
    const count = rails.length / 8;
    const batch = (solid) => {
      const geo = solid ? porchPanel() : new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
      const mat = solid ? (paintedRails ||= new THREE.MeshStandardNodeMaterial({ roughness: 0.69, vertexColors: true }))
        : (railMaterial ||= createRailMaterial());
      const mesh = instanced(geo, mat, count, 'PorchRailings', 220);
      if (!solid) geo.setAttribute('railLen', new THREE.InstancedBufferAttribute(new Float32Array(count), 1));
      for (let i = 0; i < count; i++) putSection(mesh, i, rails, i * 8);
      mesh.castShadow = solid;
      mesh.computeBoundingSphere();
      return mesh;
    };
    const first = batch(richHomes);
    if (richHomes && streamed) {
      const flat = batch(false);
      first.count = 0;
      railSets.set(group, { values: new Float32Array(rails), flags: new Uint8Array(count), solid: first, flat });
    }
  }
  if (steps.length) {
    stepMaterial ||= richHomes ? stepFinish(cityUniforms, CONCRETE, DECK) : new THREE.MeshStandardNodeMaterial({ roughness: 0.9 });
    const count = steps.length / 8, geo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    const mesh = instanced(geo, stepMaterial, count, 'PorchSteps', 280);
    const shape = richHomes && new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      const o = i * 8;
      mtx.compose(at.set(steps[o], steps[o + 1], steps[o + 2]), q.setFromAxisAngle(up, steps[o + 3]), size.set(steps[o + 4], steps[o + 5], steps[o + 6]));
      mesh.setMatrixAt(i, mtx);
      if (shape) {
        size.toArray(shape, i * 4);
        shape[i * 4 + 3] = steps[o + 7];
      } else mesh.setColorAt(i, col.setHex(steps[o + 7] ? DECK : CONCRETE));
    }
    if (shape) geo.setAttribute('stepForm', new THREE.InstancedBufferAttribute(shape, 4));
  }
  if (shrubs.length) {
    // in the trees' own leaves (trees.js), as the drafted houses' yards are
    const bushes = [];
    for (let i = 0; i < shrubs.length / 7; i++) {
      const o = i * 7, rad = shrubs[o + 3];
      bushes.push({ x: shrubs[o], y: shrubs[o + 1] - 0.05, z: shrubs[o + 2], yaw: i * 1.7, w: rad * 2, h: rad * 1.45, len: rad * 2,
        color: new THREE.Color().setRGB(shrubs[o + 4], shrubs[o + 5], shrubs[o + 6]) });
    }
    for (const mesh of [...createShrubs(null, { bushes }).children]) {
      mesh.name = 'HouseShrubs';
      mesh.userData.terrain = 'set';
      mesh.userData.cullDistance = 320;
      mesh.castShadow = false;
      group.add(mesh);
    }
  }
  if (lamps.length) {
    if (richHomes) lampMaterial ||= entryMaterial(cityUniforms);
    if (!lampMaterial) {
      lampMaterial = new THREE.MeshStandardNodeMaterial({ color: 0xf1e6c8, roughness: 0.4 });
      lampMaterial.emissiveNode = color(0xffc477).mul(smoothstep(0.35, 1.3, cityUniforms.uInteriorGlow).mul(3.0).add(0.02));
    }
    const count = lamps.length / 4;
    const geo = richHomes ? entryGeometry(entryColors) : new THREE.BoxGeometry(0.16, 0.26, 0.14);
    const mesh = instanced(geo, lampMaterial, count, 'PorchLights', 450);
    for (let i = 0; i < count; i++) {
      const o = i * 4;
      mtx.compose(at.set(lamps[o], lamps[o + 1], lamps[o + 2]), q.setFromAxisAngle(up, lamps[o + 3]), size.set(1, 1, 1));
      mesh.setMatrixAt(i, mtx);
    }
  }

  if (mailboxes.length) {
    // Flag up or down. Like the porch fixtures, the labelled meshes
    // own their square's buffers. The unlabelled pair stays shared.
    mailboxMaterial ||= createMailboxMaterial();
    const count = mailboxes.length / 4, sites = [], which = [];
    for (let i = 0; i < count; i++) { const h = Math.sin(mailboxes[i * 4] * 12.9898 + mailboxes[i * 4 + 2] * 78.233) * 43758.5453; which.push(h - Math.floor(h) < 0.5 ? 1 : 0); }
    const meshes = [0, 1].map((f) => {
      const n = which.filter((w) => w === f).length;
      if (!n) return null;
      const model = mailboxGeometry[f] ||= postbox(f === 1, richHomes);
      const geo = richHomes ? model.clone() : model;
      if (richHomes) geo.setAttribute('postLabel', new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3));
      const mesh = instanced(geo, mailboxMaterial, n, 'HouseMailboxes', 220);
      mesh.castShadow = richHomes;
      return mesh;
    });
    const next = [0, 0];
    for (let i = 0; i < count; i++) {
      const o = i * 4, mesh = meshes[which[i]], j = next[which[i]]++;
      mesh.setMatrixAt(j, mtx.compose(at.set(mailboxes[o], mailboxes[o + 1], mailboxes[o + 2]), q.setFromAxisAngle(up, mailboxes[o + 3]), size.set(1, 1, 1)));
      if (richHomes) mesh.geometry.attributes.postLabel.setXYZ(j, postLabels[3 * i], postLabels[3 * i + 1], postLabels[3 * i + 2]);
      sites.push({ x: mailboxes[o], z: mailboxes[o + 2], yaw: mailboxes[o + 3], mesh, i: j });
    }
    // (each thrown by a car that hits it: main.js makes them knockdowns)
    group.userData.mailboxes = { meshes: meshes.filter(Boolean), sites };
  }
  group.userData.entrySolids = entrySolids;
  if (shopMounts.length) group.userData.shopMounts = shopMounts;

  if (plates.length) {
    plateMaterial ||= createPlateMaterial();
    const count = plates.length / 6;
    const geo = new THREE.PlaneGeometry(1, 1);
    const info = new Float32Array(count * 2);
    const mesh = new THREE.InstancedMesh(geo, plateMaterial, count);
    for (let i = 0; i < count; i++) {
      const o = i * 6, digits = plates[o + 5];
      info[i * 2] = plates[o + 4];
      info[i * 2 + 1] = digits;
      at.set(plates[o], plates[o + 1], plates[o + 2]);
      size.set(0.108 * digits + 0.084, 0.24, 1);
      mesh.setMatrixAt(i, mtx.compose(at, q.setFromAxisAngle(up, plates[o + 3]), size));
    }
    geo.setAttribute('plate', new THREE.InstancedBufferAttribute(info, 2));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.name = 'HouseNumbers';
    mesh.userData.terrain = 'set'; // on the house's own ground already
    mesh.userData.cullDistance = 160;
    group.add(mesh);
  }
  if (!quiet) console.info(`[houses] ${houses} houses, ${wings} wings, ${dormers} dormers, ${porches} porches, ${tagged} mapped roofs, ` +
    `${rails.length / 8} railings, ${shrubs.length / 7} shrubs, ${plates.length / 6} house numbers; front doors: ` +
    `${entrances.wall} under their eaves, ${entrances.gable} into the gable, ${entrances.lowered} on a lowered floor, ` +
    `${entrances.moved} moved to another wall, ${entrances.raised} under lifted eaves, ` +
    `${entrances.side} to a side door off a bank, ${entrances.none} without one; stairs: ${stairs.straight} straight, ` +
    `${stairs.side} along the front, ${stairs.turned} turned at a landing, ${stairs.squeezed} squeezed ` +
    `(${stairs.steep} flights over 19 cm risers), ${stairs.railed} flights with handrails`);
  return group;
}

// The houses built only near the player (a phone, or a Mac without much memory: device-tier.js), in STREAM_CELL
// squares: those within `radius` of (x, z) now, the rest a square a frame as the player comes near (update, each
// frame), and those left 300 m beyond it let go. Every house's collider stays, built or not. The porch details in a
// square are hidden beyond their own distances (`cullDistance`, scaled by `farCut`), as the scene's culling would.
// A dense 250 m square can take multiple frames to build on a phone.
// Split those jobs at the source so a whole house is always built together.
const STREAM_CELL = MOBILE ? 125 : 250;
async function streamHouses(records, addresses, { radius, x, z, farCut = 1 }) {
  indexHomes(records);
  const cells = new Map();
  for (const r of records) {
    const key = Math.floor(r.cx / STREAM_CELL) * 100000 + Math.floor(r.cz / STREAM_CELL);
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push(r);
  }
  const group = new THREE.Group();
  group.name = 'AnnArborHouses';
  const built = new Map();
  const distance = (key, px, pz) => {
    const cx = Math.round(key / 100000), cz = key - cx * 100000;
    const dx = Math.max(cx * STREAM_CELL - px, 0, px - (cx + 1) * STREAM_CELL);
    const dz = Math.max(cz * STREAM_CELL - pz, 0, pz - (cz + 1) * STREAM_CELL);
    return Math.hypot(dx, dz);
  };
  const stream = { update: null, built, onPosts: null };
  const showDetails = (made, d, px, pz) => {
    if (richHomes) selectGutters(made, d, px, pz);
    const set = railSets.get(made);
    if (set && d < 220 * farCut) selectRails(set, d, px, pz);
    for (const m of made.children) {
      if (m.userData.cullDistance) m.visible = d < m.userData.cullDistance * farCut && m.count !== 0;
    }
  };
  const build = (key, d, px, pz) => {
    const made = buildHouses(cells.get(key), addresses, { quiet: true, streamed: true });
    showDetails(made, d, px, pz);
    for (const m of made.children) {
      // ground that comes and goes casts its own shadow, not a stand-in's that would stay (scene-culling.js)
      delete m.userData.shadowStandIn;
      m.userData.streamed = true;
    }
    gpuOnly(made, { compact: TIER.name === 'phone', bytes: TIER.name === 'phone' }); // (their shared corners shared on a phone)
    group.add(made);
    made.updateMatrixWorld(true);
    built.set(key, made);
    // (its curbside mailboxes, knocked over by a car, made solid while it's here: main.js)
    stream.onPosts?.(made, true);
  };
  // (a square is built once the city's paving round it is read, for its steps to keep off the driveways: loadDriveways)
  const pavingRead = (key) => {
    const cx = Math.round(key / 100000), cz = key - cx * 100000;
    return drivewaysRead(cx * STREAM_CELL, cz * STREAM_CELL, (cx + 1) * STREAM_CELL, (cz + 1) * STREAM_CELL);
  };
  // Search only the local grid. Most of the city's cells are far away.
  const wanted = [];
  function near(px, pz) {
    wanted.length = 0;
    const x1 = Math.floor((px + radius) / STREAM_CELL), z1 = Math.floor((pz + radius) / STREAM_CELL);
    for (let a = Math.floor((px - radius) / STREAM_CELL); a <= x1; a++) {
      for (let b = Math.floor((pz - radius) / STREAM_CELL); b <= z1; b++) {
        const k = a * 100000 + b;
        if (cells.has(k) && !built.has(k) && distance(k, px, pz) < radius && pavingRead(k)) wanted.push(k);
      }
    }
    return wanted.sort((a, b) => distance(a, px, pz) - distance(b, px, pz));
  }
  // First load only. A dense starting neighborhood can take several
  // seconds to build. Finish each square intact before yielding.
  let started = performance.now();
  for (const k of near(x, z)) {
    build(k, distance(k, x, z), x, z);
    if (performance.now() - started > 100) {
      await nextTask();
      started = performance.now();
    }
  }
  let lastBuilt = -Infinity;
  const update = (px, pz) => {
    for (const [k, made] of built) {
      const d = distance(k, px, pz);
      if (d > radius + (TIER.keepBeyond ?? 300)) {
        made.removeFromParent();
        stream.onPosts?.(made, false);
        // (its meshes' render objects and bindings too: a geometry's dispose leaves them in the renderer)
        made.traverse((o) => {
          // (a geometry the squares share stays, with its buffers: only this mesh's own places go)
          const own = o.geometry && !o.geometry.userData.shared;
          if (o.geometry) dropBuffers([...(own ? [...Object.values(o.geometry.attributes), o.geometry.index] : []), o.instanceMatrix, o.instanceColor]);
          if (own) o.geometry.dispose();
          if (o.isMesh) o.dispatchEvent({ type: 'dispose' });
        });
        built.delete(k);
        forgetDriveways(px, pz, radius + (TIER.keepBeyond ?? 300) + DRIVE_SQ);
        continue;
      }
      showDetails(made, d, px, pz);
    }
    // Lamp: on the Xbox a square every few frames (about 4 at 60 fps) rather than every frame, so arriving doesn't stack
    // them up; timed, since the Xbox calls this only every few frames itself (main.js)
    if (TIER.spreadLoads) {
      const now = performance.now();
      if (now - lastBuilt < 64) return;
      lastBuilt = now;
    }
    const next = near(px, pz)[0];
    if (next !== undefined) build(next, distance(next, px, pz), px, pz);
  };
  stream.update = update;
  group.userData.stream = stream;
  console.info(`[houses] ${records.length} houses in ${cells.size} squares, ${built.size} built near the start`);
  return group;
}

export { buildHouses, streamHouses, loadDriveways, setEntrySolids, entryTop, onEntryStair, paved, onParkingLot };

// Lamp: a detached garage is painted like its house unless something says otherwise (nothing yet does: the photos
// tag houses, not garages). Its house is the nearest one whose walls are within 25 m of the garage's middle, found
// once over every house record (streamHouses or buildHouses with all of them, before the far city asks) and kept on
// the garage as `home`. The house's walls and trim are picked as buildHouses picks them: its photo look where
// there is one, else from its own seeds.
const HOME_REACH = 25, HOME_CELL = 50;
let homeGrid = null;
function indexHomes(records) {
  if (homeGrid) return;
  homeGrid = new Map();
  for (const r of records) {
    if (r.garage || detachedGarage(r)) continue;
    const ring = r.polygons[0]?.outer;
    if (!ring || ring.length < 3 || Math.abs(ringArea(ring)) < 45) continue;
    const key = Math.floor(r.cx / HOME_CELL) * 100000 + Math.floor(r.cz / HOME_CELL);
    if (!homeGrid.has(key)) homeGrid.set(key, []);
    homeGrid.get(key).push(r);
  }
}
const wallDistance = (ring, x, z) => {
  let best = Infinity, inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[j], b = ring[i], dx = b.x - a.x, dz = b.z - a.z;
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(a.x + dx * t - x, a.z + dz * t - z));
    if ((a.z > z) !== (b.z > z) && x < a.x + (z - a.z) / (b.z - a.z) * (b.x - a.x)) inside = !inside;
  }
  return inside ? 0 : best;
};
function homeOf(r) {
  if (r.home !== undefined || !homeGrid) return r.home ?? null;
  let best = HOME_REACH, home = null;
  const i0 = Math.floor(r.cx / HOME_CELL), j0 = Math.floor(r.cz / HOME_CELL);
  for (let i = i0 - 1; i <= i0 + 1; i++) {
    for (let j = j0 - 1; j <= j0 + 1; j++) {
      for (const h of homeGrid.get(i * 100000 + j) || []) {
        const d = wallDistance(h.polygons[0].outer, r.cx, r.cz);
        if (d < best) { best = d; home = h; }
      }
    }
  }
  r.home = home;
  return home;
}
function homeWalls(r) {
  if (r.homeWalls) return r.homeWalls;
  const ring0 = r.polygons[0].outer;
  const ring = ringArea(ring0) < 0 ? [...ring0].reverse() : ring0;
  const area = Math.abs(ringArea(ring));
  const id = (k) => hash(r.cx, r.cz, k);
  const look = taggedRoof(ring, r.cx, r.cz, houseLooks);
  const year = look >> 21 & 127 ? (look >> 21 & 127) * 2 + 1800 : 0;
  const h = Math.max(3, r.height);
  const archetype = BUILDING_STYLE.archetype({ area, height: h, year, garage: false });
  const historic = historicDistrictAt(r.cx, r.cz) !== null || (year > 0 && year < 1915) || archetype === 'victorian';
  const said = [0, 1, 1.5, 2, 0][look >> 18 & 7] || 0;
  const apt = !historic && (!year || year >= 1940) && area >= APARTMENT_AREA;
  const modern = BUILDING_STYLE.id === 'san-francisco' ? archetype === 'large' && !historic : modernHouse(r, year, historic, false);
  const storeys = said || (BUILDING_STYLE.id === 'san-francisco' && archetype === 'victorian'
    ? (h < 4.6 ? 1.5 : h < 8 ? 2 : 3)
    : BUILDING_STYLE.id === 'san-francisco' && archetype === 'large'
      ? Math.max(2, postwarStoreys(h))
      : apt ? apartmentStoreys(h) : modern ? postwarStoreys(h) : h < 4.6 ? 1 : h < 6.6 ? 1.5 : h < 10 ? 2 : 3);
  const ranch = storeys === 1 && (said === 1 || !historic);
  const m = id(2);
  const brickP = apt ? 0.5 : historic ? 0.22 : modern ? 0.28 : ranch ? 0.25 : 0.18;
  let matKind = M_CLAP;
  if (m < brickP) matKind = M_BRICK;
  else if (m < brickP + 0.03) matKind = M_STONE;
  else if (m < brickP + 0.07) matKind = M_STUCCO;
  else if (m < brickP + 0.07 + (storeys === 1.5 ? 0.15 : 0.05)) matKind = M_SHAKE;
  if (look & 7) matKind = (look & 7) - 1;
  const seen = look >> 3 & 63;
  const hex = seen ? LOOK_PALETTES[matKind][seen - 1]
    : matKind === M_BRICK ? pick(modern ? MODERN_BRICKS : BRICKS, id(3)) : matKind === M_STONE ? pick(STONES, id(3))
    : matKind === M_STUCCO ? pick(STUCCO, id(3)) : matKind === M_SHAKE ? pick(SHAKES, id(3))
    : pick(historic && id(12) < 0.5 ? HERITAGE : modern ? MODERN_SIDING : SIDING_PICK, id(3));
  const tr = id(9), light = luma(hex) > 0.7;
  const trim = historic && matKind === M_CLAP ? (tr < 0.4 ? 0 : tr < 0.6 ? 1 : pick([2, 4, 6, 3], (tr - 0.6) / 0.4))
    : light && matKind === M_CLAP ? (tr < 0.6 ? 0 : pick([2, 3, 5, 7], (tr - 0.6) / 0.4))
    : tr < 0.72 ? 0 : tr < 0.92 ? 1 : 6;
  return (r.homeWalls = { matKind, hex, trim });
}

// Lamp: the far city's stand-in for a house (far-city.js): its oriented box, its walls' and roof's colours as
// buildHouses picks them (the same seeds and photo looks), where its eaves are over its floor and how high its roof
// rises, a gable along its length or a flat top; no wings, porches or dormers. And its streamed square's key, which
// streamHouses keys its squares by, so the far city knows when the house itself is drawn.
export function houseFarLook(r) {
  const ring0 = r.polygons[0] && r.polygons[0].outer;
  if (!ring0 || ring0.length < 3) return null;
  const ring = ringArea(ring0) < 0 ? [...ring0].reverse() : ring0;
  const fb = orientedBox(ring);
  const area = Math.abs(ringArea(ring));
  const detached = detachedGarage(r);
  const garage = detached || r.garage || area < 45;
  const id = (k) => hash(r.cx, r.cz, k);
  const look = garage ? 0 : taggedRoof(ring, r.cx, r.cz, houseLooks);
  const year = look >> 21 & 127 ? (look >> 21 & 127) * 2 + 1800 : 0;
  const h = Math.max(3, r.height);
  const archetype = BUILDING_STYLE.archetype({ area, height: h, year, garage });
  const historic = !garage && (historicDistrictAt(r.cx, r.cz) !== null || (year > 0 && year < 1915) || archetype === 'victorian');
  const said = [0, 1, 1.5, 2, 0][look >> 18 & 7] || 0;
  const apt = !garage && !historic && (!year || year >= 1940) && area >= APARTMENT_AREA;
  const modern = BUILDING_STYLE.id === 'san-francisco' ? archetype === 'large' && !historic : modernHouse(r, year, historic, garage);
  const storeys = garage ? 0 : said || (BUILDING_STYLE.id === 'san-francisco' && archetype === 'victorian'
    ? (h < 4.6 ? 1.5 : h < 8 ? 2 : 3)
    : BUILDING_STYLE.id === 'san-francisco' && archetype === 'large'
      ? Math.max(2, postwarStoreys(h))
      : apt ? apartmentStoreys(h) : modern ? postwarStoreys(h) : h < 4.6 ? 1 : h < 6.6 ? 1.5 : h < 10 ? 2 : 3);
  const ranch = storeys === 1 && (said === 1 || !historic);
  const fh = garage ? 0.12 : historic ? 0.6 + 0.25 * id(21) : ranch ? 0.25 + 0.15 * id(21) : 0.45 + 0.25 * id(21);
  const m = id(2);
  const brickP = apt ? 0.5 : historic ? 0.22 : modern ? 0.28 : ranch ? 0.25 : 0.18;
  let matKind = M_CLAP;
  if (!garage) {
    if (m < brickP) matKind = M_BRICK;
    else if (m < brickP + 0.03) matKind = M_STONE;
    else if (m < brickP + 0.07) matKind = M_STUCCO;
    else if (m < brickP + 0.07 + (storeys === 1.5 ? 0.15 : 0.05)) matKind = M_SHAKE;
  }
  if (look & 7) matKind = (look & 7) - 1;
  const seen = look >> 3 & 63;
  const home = garage && !seen && homeOf(r);
  const wall = home ? homeWalls(home).hex : seen ? LOOK_PALETTES[matKind][seen - 1]
    : matKind === M_BRICK ? pick(modern ? MODERN_BRICKS : BRICKS, id(3)) : matKind === M_STONE ? pick(STONES, id(3))
    : matKind === M_STUCCO ? pick(STUCCO, id(3)) : matKind === M_SHAKE ? pick(SHAKES, id(3))
    : pick(historic && id(12) < 0.5 ? HERITAGE : modern ? MODERN_SIDING : detached ? SIDING_PICK : SIDING, id(3));
  const mapped = garage ? 0 : taggedRoof(ring, r.cx, r.cz) || (look >> 15 & 7);
  // (the LiDAR's fit as buildHouses takes it: its ridge across the box where it runs so, a hip's ends sloped)
  const lid = garage && !detached ? null : lidarRoof(r, fb.ax, fb.az);
  const lidar = lid && (!mapped || mapped === lid.shape) ? lid : null;
  const tag = mapped || (lidar ? lidar.shape : 0);
  const sfVictorianLow = TIER.name === 'slow' && BUILDING_STYLE.id === 'san-francisco' && archetype === 'victorian';
  const flatVictorian = sfVictorianLow && id(22) < 0.30;
  const across = !!lidar && tag !== 3 && lidar.along === 'v';
  const eave = detached ? detachedEave(h, lidar) : lidar ? Math.min(h - 0.5, Math.max(2.4, lidar.eave))
    : garage ? Math.max(2.4, Math.min(3, h - 1)) : fh + (storeys === 1.5 ? 3.25 : Math.floor(storeys) * 2.8 + 0.2);
  const pitch = lidar ? Math.min(1.35, Math.max(0.18, lidar.pitch))
    : garage ? 0.45 : apt ? 0.36 : storeys === 1.5 ? 0.95 : ranch ? 0.42 : historic ? 0.85 : modern ? 0.5 : 0.7;
  const half = (across ? fb.L : fb.W) / 2;
  const rise = (tag === 3 && !sfVictorianLow) || flatVictorian ? 0 : lidar
    ? Math.max(0.5, Math.min(6.5, (tag === 6 ? 2 : 1) * half * pitch, lidar.rise > 0 ? lidar.rise * 1.2 + 0.3 : 6.5))
    : Math.max(0.9, Math.min(garage ? 2 : apt ? 2.6 : 6.5, fb.W / 2 * pitch));
  const key = Math.floor(r.cx / STREAM_CELL) * 100000 + Math.floor(r.cz / STREAM_CELL);
  return { box: fb, area, garage, wall, roof: pick(SHINGLES, id(5)), eave, rise, key, across,
    hip: !sfVictorianLow && !!lidar && tag === 2 };
}
