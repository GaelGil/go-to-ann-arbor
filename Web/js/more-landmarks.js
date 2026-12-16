import * as THREE from 'three/webgpu';
import { positionWorld, normalWorld, cameraPosition, vertexColor, mx_noise_float, smoothstep, step, mix, max, abs, floor, fract, float, vec3, color, attribute, clamp, texture, uniform } from 'three/tsl';
import { builder, groundOf, strips, landmarkGlass } from './campus-landmarks.js';
import { plazaGlass } from './landmark-glass.js';
import { buildDepot } from './depot.js';
import { localReflections, shopGlass } from './street-reflections.js';
import { REAL_BUILDINGS } from './building-geodata.js';
import { polygonContains } from './building-collision.js';
import { groundHeight } from './terrain.js';
import { LIFT } from './ground-lifts.js';
import { cityUniforms, createSidewalkMaterial } from './tsl-materials.js';
import { XBOX, TIER, phoneCanvas, uploadOnce } from './device-tier.js';
import { onStreetLife, LIFE } from './street-life.js';
import { PersonCrowd, PersonRig } from './pedestrians.js';
import { poseOf } from './shop-interiors.js';
import { log } from '../lamp-game.js';

// Lamp: the rest of Ann Arbor's landmark buildings, modelled by hand on the city survey's own outline of each (found by
// a point inside it, so the model stands exactly where the survey's plain block stood, which it replaces):
// - Michigan League (1929): brick with limestone bands and a dentilled cornice, round-arched windows below, tall ones
//   (some paired) and small square ones above, a steep slate roof with dormers and tall chimneys, and the stone
//   frontispiece of three arches under a balustrade facing Ingalls Mall.
// - Rackham Building (1938): Art Deco limestone on a granite base, bronze windows deep between fluted piers with
//   Deco spandrels and carved frieze panels, the bronze-doored south entrance and the green copper hipped roof.
// - Museum of Art: Alumni Memorial Hall (1910), limestone with window surrounds, a balustrade and its Ionic colonnade
//   on State Street, and the 2009 Frankel Wing behind it, stone panels and glass, cantilevered over S University.
// - Hatcher Graduate Library: the 1920 front on the Diag in buff brick with five tall arched windows in a stone
//   centre, and the taller stacks behind.
// - Crisler Center (1967): the round arena, concrete walls with a blue and maize band under its low domed roof.
// - Yost Ice Arena (1923): the brick field house with its barrel-vaulted roof, great arched end windows in deep brick
//   reveals, sashes of bold bars, the name across each end window's transom and over the canopied entrance on State.
// - Kerrytown Market & Shops: three old brick buildings round a courtyard, each its own height and brick, with
//   segmental-arched windows, wood-and-glass shopfronts, loading-dock decks and the Kerrytown Chime's belfry.
// - Ann Arbor Farmers Market: long open sheds, gabled along their length on green steel trusses, the stalls' tables
//   under them (no walls, so you can walk under them).
// - Ann Arbor District Library downtown: tan brick and precast, bronze window bands between brick piers, a deep fascia,
//   the Fifth Ave entrance's two-storey glass bay under a thin canopy on posts.
// - Tower Plaza: the new glass wall, mullions, lobby and entrance canopy.
// - The Gandy Dancer (1886): the Michigan Central depot in rough fieldstone with red sandstone arches, a red hipped
//   roof, its round tower and the platform porch along the tracks.
// - Huron High School (1969, Lane, Riebe, Weiland): three storeys of brown brick under a concrete fascia, its round
//   classroom pods joined by a long diagonal spine, curved wings around them, the gym block to the north, glass dome
//   skylights over the pods and ribbon windows wrapping every curve.
// - Atomic Object (123 N Ashley, 1926): cream brick with a shaped parapet, tall glass bays and punched windows.
// - Nickels Arcade (1915-18): the terra cotta State St front with its arched portico, the yellow brick Maynard end, and
//   the gable-skylit gallery between them, shopfronts down both sides, that you can walk through.
// Colliders follow each outline in strips, so the neighbours stay; the survey's block is dropped by `replaces`.

const LIME = [0.84, 0.8, 0.72];
const LIME_DARK = [0.72, 0.68, 0.6];
const BRICK_LEAGUE = [0.6, 0.38, 0.28];
const BRICK_BUFF = [0.74, 0.62, 0.46];
const BRICK_RED = [0.5, 0.26, 0.19];
const BRICK_BROWN = [0.42, 0.29, 0.22];
const SLATE = [0.24, 0.25, 0.28];
const COPPER = [0.36, 0.56, 0.48];
const ROOF = [0.27, 0.27, 0.29];
const CONCRETE = [0.7, 0.68, 0.64];
const BLUE = [0.04, 0.14, 0.3];
const MAIZE = [0.95, 0.75, 0.1];
const GREEN_STEEL = [0.16, 0.34, 0.24];
const TIN = [0.62, 0.64, 0.64];
const GLASS = [0.15, 0.19, 0.25];
const BRONZE = [0.28, 0.2, 0.12];

// the survey's building with a point inside it, its outline as [x, z, ...] and its height
function surveyAt(x, z) {
  for (const b of REAL_BUILDINGS) {
    if (x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) continue;
    for (const p of b.polygons) {
      if (!polygonContains(p, x, z)) continue;
      return { b, ring: p.outer.flatMap((q) => [q.x, q.z]), height: b.height };
    }
  }
  return null;
}

// the walls of a ring, each with its outward normal, longest first
function edgesOf(ring) {
  const n = ring.length / 2;
  let area = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    area += ring[i * 2] * ring[j * 2 + 1] - ring[j * 2] * ring[i * 2 + 1];
  }
  const s = area > 0 ? -1 : 1, out = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ax = ring[i * 2], az = ring[i * 2 + 1], bx = ring[j * 2], bz = ring[j * 2 + 1];
    const L = Math.hypot(bx - ax, bz - az);
    if (L < 0.5) continue;
    const tx = (bx - ax) / L, tz = (bz - az) / L;
    out.push({ ax, az, L, tx, tz, nx: -tz * s, nz: tx * s });
  }
  return out.sort((a, b) => b.L - a.L);
}
// the longest wall facing (dx, dz)
const edgeFacing = (ring, dx, dz) => edgesOf(ring).find((e) => e.nx * dx + e.nz * dz > 0.8) || edgesOf(ring)[0];

// the ring moved in by d (each wall moved in, its corners where the moved walls meet)
function insetRing(ring, d) {
  const n = ring.length / 2;
  let area = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    area += ring[i * 2] * ring[j * 2 + 1] - ring[j * 2] * ring[i * 2 + 1];
  }
  const s = area > 0 ? 1 : -1, out = [];
  for (let i = 0; i < n; i++) {
    const p = (i + n - 1) % n, q = (i + 1) % n;
    const x = ring[i * 2], z = ring[i * 2 + 1];
    const e1 = [x - ring[p * 2], z - ring[p * 2 + 1]], e2 = [ring[q * 2] - x, ring[q * 2 + 1] - z];
    const l1 = Math.hypot(...e1) || 1, l2 = Math.hypot(...e2) || 1;
    // inward normals of the two walls
    const n1 = [-e1[1] / l1 * s, e1[0] / l1 * s], n2 = [-e2[1] / l2 * s, e2[0] / l2 * s];
    const bx = n1[0] + n2[0], bz = n1[1] + n2[1], bl = Math.hypot(bx, bz);
    if (bl < 1e-3) { out.push(x + n1[0] * d, z + n1[1] * d); continue; }
    const cos = (bx / bl) * n1[0] + (bz / bl) * n1[1];
    const k = d / Math.max(0.35, cos);
    out.push(x + (bx / bl) * k, z + (bz / bl) * k);
  }
  return out;
}
const scaleRing = (ring, k) => {
  let cx = 0, cz = 0;
  for (let i = 0; i < ring.length; i += 2) { cx += ring[i]; cz += ring[i + 1]; }
  cx /= ring.length / 2; cz /= ring.length / 2;
  return ring.map((v, i) => (i % 2 ? cz + (v - cz) * k : cx + (v - cx) * k));
};

function tools(B) {
  // a box on a wall: u along it, d out from it
  const ebox = (e, u0, u1, y0, y1, d0, d1, col, m = B.stone) => {
    const P = (u, y, d) => [e.ax + e.tx * u + e.nx * d, y, e.az + e.tz * u + e.nz * d];
    const a = P(u0, y0, d0), b = P(u1, y0, d0), c = P(u1, y0, d1), f = P(u0, y0, d1);
    const a2 = P(u0, y1, d0), b2 = P(u1, y1, d0), c2 = P(u1, y1, d1), f2 = P(u0, y1, d1);
    B.quad(m, a2, f2, c2, b2, col);
    B.quad(m, a, b, c, f, col);
    B.quad(m, f, c, c2, f2, col);
    B.quad(m, b, a, a2, b2, col);
    B.quad(m, c, b, b2, c2, col);
    B.quad(m, a, f, f2, a2, col);
  };
  // a round-topped opening on a wall
  const earch = (e, u, y0, y1, w, d, col, m = B.glass) => {
    const r = w / 2;
    ebox(e, u - r, u + r, y0, y1 - r, d, d + 0.05, col, m);
    // a big arch needs finer steps to read as a curve
    const n = Math.max(6, Math.round(w * 1.6));
    for (let k = 0; k < n; k++) {
      const a0 = (k / n) * (Math.PI / 2), a1 = ((k + 1) / n) * (Math.PI / 2), hw = Math.cos((a0 + a1) / 2) * r;
      ebox(e, u - hw, u + hw, y1 - r + Math.sin(a0) * r, y1 - r + Math.sin(a1) * r, d, d + 0.05, col, m);
    }
  };
  // a round column (octagonal) standing out from a wall
  const ecolumn = (e, u, y0, y1, r, d, col) => {
    const cx = e.ax + e.tx * u + e.nx * d, cz = e.az + e.tz * u + e.nz * d, ring = [];
    for (let k = 0; k < 10; k++) { const a = (k / 10) * Math.PI * 2; ring.push(cx + Math.cos(a) * r, cz + Math.sin(a) * r); }
    B.prism(ring, y0, y1, col);
  };
  // the ring's walls, with their windows: rows of [y0, y1], one every `every` m
  const walls = (ring, y0, y1, col, top = ROOF) => B.prism(ring, y0, y1, col, top);
  // a band around the ring, standing proud by d
  const band = (ring, y0, y1, col, d = 0.15) => B.prism(insetRing(ring, -d), y0, y1, col);
  // a roof sloping in from the ring at y0 by `inset` to y1, flat on top
  const slope = (ring, y0, inset, y1, col) => {
    const inner = insetRing(ring, inset), n = ring.length / 2;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      B.quad(B.stone, [ring[i * 2], y0, ring[i * 2 + 1]], [ring[j * 2], y0, ring[j * 2 + 1]],
        [inner[j * 2], y1, inner[j * 2 + 1]], [inner[i * 2], y1, inner[i * 2 + 1]], col);
    }
    B.prism(inner, y1 - 0.02, y1, col);
    return inner;
  };
  return { ebox, earch, ecolumn, walls, band, slope };
}

function michiganLeague(B, T) {
  const s = surveyAt(891, 37);
  if (!s) return null;
  const K = ktTools(B, T);
  const r = s.ring, g = groundOf(r) - 0.3, Y = (y) => g + y;
  const EAVE = 13.4, IN = 3, RIDGE = 19.2, SLOPE = (RIDGE - EAVE) / IN;
  B.prism(r, g - 2, Y(1.2), LIME_DARK);
  const fe = edgeFacing(r, -1, 0), isFront = (e) => Math.abs(e.ax - fe.ax) < 0.01 && Math.abs(e.az - fe.az) < 0.01;
  // brick walls, stone bands and a dentilled cornice; windows a floor at a time: round-arched with keystones on the
  // ground floor, tall ones under flat stone arches on the second (paired in every third bay), small square ones on
  // the third; a dormer over every other bay, on the slate roof
  edgesOf(r).forEach((e, ei) => {
    K.face(e, 0, e.L, Y(1.2), Y(EAVE), 0.01, BRICK_LEAGUE, B.brick);
    T.ebox(e, -0.05, e.L + 0.05, Y(1.1), Y(1.35), 0, 0.15, LIME);
    T.ebox(e, -0.05, e.L + 0.05, Y(4.8), Y(5.1), 0, 0.15, LIME);
    if (e.L > 3.2) {
      const [x, y, z] = K.P(e, e.L / 2, Y(4.95), .15);
      B.signBands.push({ x, y, z, nx: e.nx, nz: e.nz, continuous: true,
        height: .285, width: e.L - .4, light: true });
    }
    T.ebox(e, -0.15, e.L + 0.15, Y(12.6), Y(13.0), 0, 0.25, LIME);
    for (let u = 0.25; u < e.L - 0.1; u += 0.5) T.ebox(e, u - 0.09, u + 0.09, Y(12.4), Y(12.6), 0, 0.18, LIME);
    T.ebox(e, -0.3, e.L + 0.3, Y(13.0), Y(EAVE), 0, 0.45, LIME);
    if (e.L < 3.2) return;
    const n = Math.floor((e.L - 0.8) / 3.2), off = (e.L - n * 3.2) / 2 + 1.6;
    for (let k = 0; k < n; k++) {
      const u = off + k * 3.2;
      if (isFront(e) && Math.abs(u - e.L / 2) < 8.6) continue;
      T.earch(e, u, Y(2.0), Y(4.4), 1.5, 0.03, GLASS);
      T.ebox(e, u - 0.18, u + 0.18, Y(4.2), Y(4.75), 0, 0.12, LIME);
      T.ebox(e, u - 0.9, u + 0.9, Y(1.85), Y(2.0), 0, 0.14, LIME);
      const pair = (k + ei) % 3 === 1;
      for (const du of pair ? [-0.45, 0.45] : [0]) {
        const w = pair ? 0.7 : 1.3;
        K.face(e, u + du - w / 2, u + du + w / 2, Y(5.6), Y(7.9), 0.02, GLASS, B.glass);
        K.face(e, u + du - 0.03, u + du + 0.03, Y(5.6), Y(7.9), 0.04, KT_SASH);
        K.face(e, u + du - w / 2, u + du + w / 2, Y(6.9), Y(6.96), 0.04, KT_SASH);
      }
      T.ebox(e, u - 0.95, u + 0.95, Y(7.9), Y(8.3), 0, 0.1, LIME);
      T.ebox(e, u - 0.85, u + 0.85, Y(5.45), Y(5.6), 0, 0.14, LIME);
      K.face(e, u - 0.6, u + 0.6, Y(9.3), Y(10.7), 0.02, GLASS, B.glass);
      K.face(e, u - 0.03, u + 0.03, Y(9.3), Y(10.7), 0.04, KT_SASH);
      T.ebox(e, u - 0.75, u + 0.75, Y(9.15), Y(9.3), 0, 0.14, LIME);
      // a dormer over every other bay, its face a metre in from the wall, set in the slate
      if (k % 2 || e.L < 6) continue;
      const d0 = -0.9, d1 = -2.6, y0 = EAVE + 0.9 * SLOPE - 0.2, y1 = y0 + 2.2, top = y1 + 0.9, w = 0.85;
      T.ebox(e, u - w, u + w, Y(y0), Y(y1), d1, d0, SLATE);
      K.face(e, u - 0.5, u + 0.5, Y(y0 + 0.3), Y(y1 - 0.3), d0 + 0.02, GLASS, B.glass);
      T.ebox(e, u - 0.6, u + 0.6, Y(y0 + 0.2), Y(y0 + 0.3), d0, d0 + 0.08, LIME);
      K.face(e, u - 0.03, u + 0.03, Y(y0 + 0.3), Y(y1 - 0.3), d0 + 0.04, KT_SASH);
      const P = (uu, y, d) => K.P(e, uu, Y(y), d);
      B.quad(B.stone, P(u - w - 0.15, y1, d0 + 0.2), P(u, top, d0 + 0.2), P(u, top, d1), P(u - w - 0.15, y1, d1), SLATE);
      B.quad(B.stone, P(u, top, d0 + 0.2), P(u + w + 0.15, y1, d0 + 0.2), P(u + w + 0.15, y1, d1), P(u, top, d1), SLATE);
      B.tri(B.stone, P(u - w, y1, d0), P(u + w, y1, d0), P(u, top - 0.1, d0), LIME);
    }
  });
  // the slate roof, steeper than before, a ridge cap round its flat, and tall chimneys of the brick with stone caps
  const flat = T.slope(insetRing(r, -0.3), Y(EAVE), IN, Y(RIDGE), SLATE);
  B.prism(flat, Y(RIDGE), Y(RIDGE + 0.15), [0.2, 0.2, 0.22]);
  const es = edgesOf(r);
  for (const e of es.slice(0, 6)) {
    const p = K.P(e, e.L * 0.3, 0, -IN - 0.6);
    B.box(p[0] - 0.7, p[0] + 0.7, Y(RIDGE - 1), Y(RIDGE + 2.6), p[2] - 0.45, p[2] + 0.45, BRICK_LEAGUE);
    B.box(p[0] - 0.8, p[0] + 0.8, Y(RIDGE + 2.6), Y(RIDGE + 2.8), p[2] - 0.55, p[2] + 0.55, LIME);
    for (const dx of [-0.35, 0.35]) B.box(p[0] + dx - 0.12, p[0] + dx + 0.12, Y(RIDGE + 2.8), Y(RIDGE + 3.2), p[2] - 0.12, p[2] + 0.12, [0.5, 0.3, 0.22]);
  }
  // the frontispiece on the west wall: limestone, three tall arches, a balustrade
  const e = fe, c = e.L / 2;
  T.ebox(e, c - 8, c + 8, Y(0), Y(14.4), 0, 0.7, LIME);
  for (const du of [-5, 0, 5]) {
    T.earch(e, c + du, Y(0.3), Y(5.6), 2.6, 0.72, BRONZE, B.stone);
    T.earch(e, c + du, Y(6.6), Y(12.2), 2.4, 0.72, GLASS);
  }
  for (const du of [-7.5, -2.5, 2.5, 7.5]) T.ebox(e, c + du - 0.45, c + du + 0.45, Y(0), Y(13.6), 0.7, 1.0, LIME_DARK);
  T.ebox(e, c - 8.3, c + 8.3, Y(14.4), Y(15.4), -0.2, 0.9, LIME_DARK);
  for (let u = c - 7.8; u < c + 7.9; u += 0.4) T.ebox(e, u - 0.08, u + 0.08, Y(15.4), Y(16.2), 0.1, 0.3, LIME);
  T.ebox(e, c - 8.3, c + 8.3, Y(16.2), Y(16.45), 0, 0.4, LIME_DARK);
  return { s, maxY: Y(RIDGE + 0.15) };
}

// The Rackham Building (1938, William Kapp of Smith, Hinchman & Grylls): Art Deco in Indiana limestone on a pink-grey
// granite base under a green copper hipped roof. Two tall storeys of windows stacked in bays between shallow fluted
// stone piers, so each window sits deep in its reveal: bronze frames and mullions, a bronze spandrel panel with a
// stepped Deco pattern between the floors, and over each bay a carved stone panel in the frieze (a stepped chevron),
// under a stepped cornice. The south front on E Washington (the recess between its end pavilions): three tall bronze
// doors with grilles over them in a stepped stone surround, wide granite steps, bronze lanterns. The curved north wall
// round the lecture hall is blind but for its piers and carved panels.
const RK_LIME = [0.86, 0.83, 0.75];
const RK_LIME_DARK = [0.74, 0.71, 0.64];
const RK_GRANITE = [0.5, 0.4, 0.38];
const RK_BRONZE = [0.26, 0.19, 0.11];
const RK_BRONZE_LIGHT = [0.42, 0.32, 0.18];
const RK_COPPER = [0.36, 0.56, 0.48];
const RK_COPPER_DARK = [0.29, 0.47, 0.4];
function rackham(B, T) {
  const s = surveyAt(834, -132);
  if (!s) return null;
  const K = ktTools(B, T);
  const r = s.ring, g = groundOf(r) - 0.3, Y = (y) => g + y;
  const BASE = 1.6, TOP = 17, PITCH = 4.4;
  B.prism(r, g - 2, Y(BASE), RK_GRANITE);
  B.prism(r, Y(TOP) - 0.05, Y(TOP), [0.3, 0.3, 0.31]);
  const front = edgeFacing(r, 0, 1), isFront = (e) => Math.abs(e.ax - front.ax) < 0.01 && Math.abs(e.az - front.az) < 0.01;
  // a carved panel: a stepped chevron in relief on a sunk field
  const relief = (e, u, y0, y1, w) => {
    K.face(e, u - w / 2, u + w / 2, y0, y1, 0.36, RK_LIME_DARK);
    for (let k = 0; k < 4; k++) {
      const hw = (w / 2) * (1 - k * 0.22), y = y0 + 0.12 + k * ((y1 - y0 - 0.24) / 4);
      T.ebox(e, u - hw + 0.1, u + hw - 0.1, y, y + (y1 - y0) / 8, 0.36, 0.42, RK_LIME);
    }
    T.ebox(e, u - 0.06, u + 0.06, y0 + 0.1, y1 - 0.1, 0.36, 0.44, RK_LIME);
  };
  // a fluted pier from y0 to y1
  const pier = (e, u, y0, y1, w = 0.9) => {
    T.ebox(e, u - w / 2, u + w / 2, y0, y1, 0, 0.35, RK_LIME);
    for (const f of [-0.22, 0, 0.22]) K.face(e, u + f * w - 0.03, u + f * w + 0.03, y0 + 0.4, y1 - 0.3, 0.351, RK_LIME_DARK);
  };
  for (const e of edgesOf(r)) {
    K.face(e, 0, e.L, Y(BASE), Y(TOP), 0.01, RK_LIME);
    // the granite base's top course and the stepped cornice
    T.ebox(e, -0.1, e.L + 0.1, Y(BASE - 0.25), Y(BASE), 0, 0.45, RK_GRANITE);
    T.ebox(e, -0.1, e.L + 0.1, Y(TOP - 1.9), Y(TOP - 1.6), 0, 0.42, RK_LIME_DARK);
    T.ebox(e, -0.15, e.L + 0.15, Y(TOP - 0.6), Y(TOP - 0.3), 0, 0.5, RK_LIME);
    T.ebox(e, -0.25, e.L + 0.25, Y(TOP - 0.3), Y(TOP + 0.3), 0, 0.65, RK_LIME_DARK);
    if (e.L < 3) continue;
    const blind = e.nz < -0.4 && e.L < 12; // the curved hall's segments
    const n = Math.max(1, Math.round(e.L / PITCH)), w = e.L / n;
    for (let k = 0; k <= n; k++) pier(e, k * w, Y(BASE), Y(TOP - 1.9), k === 0 || k === n ? 1.2 : 0.9);
    for (let k = 0; k < n; k++) {
      const u = (k + 0.5) * w, ww = Math.min(2.4, w - 1.5);
      relief(e, u, Y(TOP - 1.55), Y(TOP - 0.65), Math.min(2.6, w - 1.1));
      if (blind || ww < 0.8) { relief(e, u, Y(6), Y(10), Math.min(2, w - 1.3)); continue; }
      if (isFront(e) && Math.abs(u - e.L / 2) < 9.5) continue;
      // the two windows, the bronze spandrel between, the frames and mullions
      for (const [y0, y1] of [[2.6, 8.2], [9.9, 14.9]]) {
        K.face(e, u - ww / 2, u + ww / 2, Y(y0), Y(y1), 0.02, GLASS, B.glass);
        for (const yy of [y0, y1 - 0.1]) T.ebox(e, u - ww / 2, u + ww / 2, Y(yy), Y(yy + 0.1), 0.02, 0.1, RK_BRONZE);
        for (const du of [-ww / 2, -ww / 6, ww / 6, ww / 2 - 0.08]) T.ebox(e, u + du, u + du + 0.08, Y(y0), Y(y1), 0.02, 0.1, RK_BRONZE);
        T.ebox(e, u - ww / 2, u + ww / 2, Y(y0 + (y1 - y0) * 0.7), Y(y0 + (y1 - y0) * 0.7 + 0.08), 0.02, 0.1, RK_BRONZE);
      }
      K.face(e, u - ww / 2, u + ww / 2, Y(8.3), Y(9.8), 0.04, RK_BRONZE);
      for (let j = 0; j < 3; j++) T.ebox(e, u - ww / 2 + 0.2 + j * 0.2, u + ww / 2 - 0.2 - j * 0.2, Y(8.5 + j * 0.4), Y(8.6 + j * 0.4), 0.04, 0.08, RK_BRONZE_LIGHT);
      // a stone sill under the lower window
      T.ebox(e, u - ww / 2 - 0.1, u + ww / 2 + 0.1, Y(2.45), Y(2.6), 0, 0.3, RK_LIME_DARK);
    }
  }
  // the copper roof: hipped in from the cornice, its standing seams, the ridge's flat
  const top = T.slope(insetRing(r, -0.2), Y(TOP + 0.3), 5, Y(24.5), RK_COPPER);
  const eaves = insetRing(r, -0.2), inner = insetRing(r, 4.8), m = eaves.length / 2;
  for (let i = 0; i < m; i++) {
    const j = (i + 1) % m, L = Math.hypot(eaves[j * 2] - eaves[i * 2], eaves[j * 2 + 1] - eaves[i * 2 + 1]);
    for (let t = 0.6 / L; t < 1; t += 1.2 / L) {
      const ax = eaves[i * 2] + (eaves[j * 2] - eaves[i * 2]) * t, az = eaves[i * 2 + 1] + (eaves[j * 2 + 1] - eaves[i * 2 + 1]) * t;
      const bx = inner[i * 2] + (inner[j * 2] - inner[i * 2]) * t, bz = inner[i * 2 + 1] + (inner[j * 2 + 1] - inner[i * 2 + 1]) * t;
      K.beam([ax, Y(TOP + 0.35), az], [bx, Y(24.45), bz], 0.06, RK_COPPER_DARK);
    }
  }
  B.prism(top, Y(24.5), Y(24.8), RK_COPPER_DARK);
  // the south front: a stepped stone surround round three tall bronze doors, grilles over them, steps and lanterns
  const e = front, c = e.L / 2;
  T.ebox(e, c - 9.5, c + 9.5, Y(BASE), Y(TOP - 1.9), 0, 0.5, RK_LIME);
  T.ebox(e, c - 8.5, c + 8.5, Y(BASE), Y(TOP - 1.2), 0.5, 0.9, RK_LIME);
  T.ebox(e, c - 7.6, c + 7.6, Y(TOP - 1.2), Y(TOP + 0.6), 0, 0.95, RK_LIME_DARK);
  for (const du of [-4.6, 0, 4.6]) {
    // the door's reveal (stone jambs), the bronze door leaves with their panels, the grille over them
    T.ebox(e, c + du - 2.05, c + du - 1.75, Y(0.6), Y(14.4), 0.5, 1.25, RK_LIME_DARK);
    T.ebox(e, c + du + 1.75, c + du + 2.05, Y(0.6), Y(14.4), 0.5, 1.25, RK_LIME_DARK);
    K.face(e, c + du - 1.75, c + du + 1.75, Y(0.6), Y(6.4), 0.92, RK_BRONZE);
    for (let y = 1.1; y < 6.2; y += 1.25) T.ebox(e, c + du - 1.6, c + du + 1.6, Y(y), Y(y + 0.08), 0.92, 0.97, RK_BRONZE_LIGHT);
    T.ebox(e, c + du - 0.04, c + du + 0.04, Y(0.6), Y(6.4), 0.92, 0.98, RK_BRONZE_LIGHT);
    T.ebox(e, c + du - 1.75, c + du + 1.75, Y(6.4), Y(7.1), 0.92, 1.0, RK_BRONZE);
    K.face(e, c + du - 1.75, c + du + 1.75, Y(7.1), Y(14.2), 0.92, GLASS, B.glass);
    for (let u = -1.5; u <= 1.51; u += 0.5) T.ebox(e, c + du + u - 0.04, c + du + u + 0.04, Y(7.1), Y(14.2), 0.93, 1.0, RK_BRONZE);
    for (const y of [9.5, 11.9]) T.ebox(e, c + du - 1.75, c + du + 1.75, Y(y), Y(y + 0.1), 0.93, 1.0, RK_BRONZE);
    relief(e, c + du, Y(14.5), Y(15.5), 3.2);
  }
  // the granite steps across the front, and a lantern at each end of them
  for (let k = 0; k < 4; k++) T.ebox(e, c - 11, c + 11, g - 1, Y(0.15 * (4 - k)), 0.9, 1.6 + k * 0.45, RK_GRANITE);
  for (const du of [-12, 12]) {
    T.ebox(e, c + du - 0.5, c + du + 0.5, g - 0.5, Y(1.2), 1.4, 2.4, RK_GRANITE);
    K.beam(K.P(e, c + du, Y(1.2), 1.9), K.P(e, c + du, Y(4.2), 1.9), 0.18, RK_BRONZE);
    T.ebox(e, c + du - 0.3, c + du + 0.3, Y(4.2), Y(5.0), 1.6, 2.2, [0.95, 0.85, 0.6], B.glass);
    T.ebox(e, c + du - 0.36, c + du + 0.36, Y(5.0), Y(5.15), 1.54, 2.26, RK_BRONZE);
  }
  return { s, maxY: Y(24.8) };
}

// The University of Michigan Museum of Art: Alumni Memorial Hall (1910, Donaldson & Meier), Beaux-Arts limestone, its
// Ionic colonnade between two end pavilions on State Street, and the Maxine and Stuart Frankel and Frankel Family Wing
// (2009, Allied Works) behind it to the south and east, toward S University. Laid out by hand inside the survey's one
// outline of both (found by a point inside it):
// - the hall: a banded base, windows in moulded stone surrounds (the ground floor's under cornice hoods, the upper
//   ones with keystones), the entablature with its dentils, and a balustrade round the roof over it; the colonnade's
//   columns with bases and volute capitals on a porch up a flight of steps; skylights on the flat roof;
// - the wing: pale limestone panels in a grid of joints, a full-height glass front along S University with the upper
//   floors cantilevered out over the walk as a stone box with a long window, its rounded glass corner to the east,
//   ribbons of windows elsewhere, a thin metal coping.
const MA_LIME = [0.86, 0.83, 0.76];
const MA_LIME_DARK = [0.74, 0.71, 0.64];
const MA_PANEL = [0.83, 0.82, 0.78];
const MA_JOINT = [0.66, 0.65, 0.62];
const MA_MULLION = [0.22, 0.23, 0.24];
const MA_ROOF = [0.42, 0.42, 0.43];
function museumOfArt(B, T) {
  const s = surveyAt(705, 450);
  if (!s) return null;
  const K = ktTools(B, T);
  const g = groundOf(s.ring) - 0.3, Y = (y) => g + y;
  // Alumni Memorial Hall: the north pavilion, the middle block behind the colonnade, the south pavilion
  const hall = [
    [678, 417.5, 713, 417.2, 713, 433.3, 678.5, 433.5],
    [696.5, 433.3, 713, 433.3, 713, 455, 696.5, 455],
    [681.5, 455, 713, 455, 713, 471, 677.6, 471, 677.5, 464, 681.6, 464]
  ];
  // the Frankel Wing: along S University with its rounded corner, and the strip on the north-east
  const wing = [
    [677.6, 471, 713, 471, 713, 456.5, 719.5, 456.5, 719.5, 466, 724, 467, 726, 469, 726.5, 472, 726, 476, 724, 477.5, 719, 478.5,
      719, 489.5, 684.5, 489.5, 684.5, 481, 678, 481.5],
    [713, 417.2, 738.5, 417, 739, 430.5, 713, 431]
  ];
  // a point a metre in front of a wall: is it inside another part of the museum?
  const parts = [...hall, ...wing];
  const polys = parts.map((p) => ({ ring: p, poly: { outer: ringPts(p), holes: [] } }));
  const inside = (x, z, own) => polys.some(({ ring, poly }) => ring !== own && polygonContains(poly, x, z));
  const H = 13.6, ATTIC = 15.2;
  // a window in a moulded stone surround
  const surround = (e, u, y0, y1, w, hood) => {
    K.face(e, u - w / 2, u + w / 2, Y(y0), Y(y1), 0.02, GLASS, B.glass);
    T.ebox(e, u - w / 2 - 0.25, u - w / 2, Y(y0 - 0.1), Y(y1 + 0.1), 0, 0.1, MA_LIME_DARK);
    T.ebox(e, u + w / 2, u + w / 2 + 0.25, Y(y0 - 0.1), Y(y1 + 0.1), 0, 0.1, MA_LIME_DARK);
    T.ebox(e, u - w / 2 - 0.25, u + w / 2 + 0.25, Y(y1), Y(y1 + 0.3), 0, 0.1, MA_LIME_DARK);
    T.ebox(e, u - w / 2 - 0.35, u + w / 2 + 0.35, Y(y0 - 0.3), Y(y0 - 0.1), 0, 0.2, MA_LIME_DARK);
    K.face(e, u - 0.04, u + 0.04, Y(y0), Y(y1), 0.05, MA_MULLION);
    K.face(e, u - w / 2, u + w / 2, Y(y0 + (y1 - y0) * 0.62), Y(y0 + (y1 - y0) * 0.62 + 0.07), 0.05, MA_MULLION);
    if (hood) {
      T.ebox(e, u - w / 2 - 0.5, u + w / 2 + 0.5, Y(y1 + 0.35), Y(y1 + 0.6), 0, 0.4, MA_LIME);
      for (const du of [-w / 2 - 0.4, w / 2 + 0.25]) T.ebox(e, u + du, u + du + 0.15, Y(y1 - 0.2), Y(y1 + 0.35), 0, 0.3, MA_LIME_DARK);
    } else {
      T.ebox(e, u - 0.25, u + 0.25, Y(y1 - 0.1), Y(y1 + 0.45), 0, 0.18, MA_LIME);
    }
  };
  for (const ring of hall) {
    B.prism(ring, g - 2, Y(1.4), MA_LIME_DARK);
    B.prism(ring, Y(H) - 0.05, Y(H), MA_ROOF);
    for (const e of edgesOf(ring)) {
      const front = (u) => !inside(e.ax + e.tx * u + e.nx * 0.8, e.az + e.tz * u + e.nz * 0.8, ring);
      if (!front(e.L / 2)) continue;
      K.face(e, 0, e.L, Y(1.4), Y(H), 0.01, MA_LIME);
      // the base's bands, the floor band, the entablature: architrave, frieze, dentils and the cornice
      for (let y = 0.45; y < 1.4; y += 0.45) K.face(e, 0, e.L, Y(y), Y(y + 0.05), 0.012, MA_JOINT);
      T.ebox(e, -0.05, e.L + 0.05, Y(1.3), Y(1.55), 0, 0.2, MA_LIME_DARK);
      T.ebox(e, -0.05, e.L + 0.05, Y(6.3), Y(6.6), 0, 0.15, MA_LIME_DARK);
      T.ebox(e, -0.1, e.L + 0.1, Y(11.9), Y(12.4), 0, 0.2, MA_LIME_DARK);
      for (let u = 0.2; u < e.L - 0.1; u += 0.5) T.ebox(e, u - 0.1, u + 0.1, Y(12.95), Y(13.15), 0, 0.3, MA_LIME_DARK);
      T.ebox(e, -0.4, e.L + 0.4, Y(13.15), Y(13.6), 0, 0.65, MA_LIME);
      // the balustrade: a plinth, balusters, a rail, pedestals at the ends
      T.ebox(e, 0, e.L, Y(H), Y(H + 0.3), -0.1, 0.25, MA_LIME_DARK);
      for (let u = 0.6; u < e.L - 0.5; u += 0.42) T.ebox(e, u - 0.08, u + 0.08, Y(H + 0.3), Y(ATTIC - 0.2), 0.02, 0.18, MA_LIME);
      T.ebox(e, -0.1, e.L + 0.1, Y(ATTIC - 0.2), Y(ATTIC), -0.12, 0.28, MA_LIME_DARK);
      for (const u of [0.2, e.L - 0.2]) T.ebox(e, u - 0.4, u + 0.4, Y(H), Y(ATTIC + 0.15), -0.1, 0.3, MA_LIME);
      if (e.L < 4) continue;
      // the windows in their surrounds
      const n = Math.max(1, Math.floor(e.L / 4.2)), w = e.L / n;
      for (let k = 0; k < n; k++) {
        const u = (k + 0.5) * w;
        if (!front(u)) continue;
        surround(e, u, 2.4, 5.3, 1.7, true);
        surround(e, u, 7.4, 11.0, 1.7, false);
      }
    }
  }
  // the colonnade in the recess facing State St: a porch up the steps, six Ionic columns, the entablature over them
  const recess = edgesOf(hall[1]).find((e) => e.nx < -0.8);
  if (recess) {
    const e = recess, c = e.L / 2, span = e.L - 3;
    T.ebox(e, -1.5, e.L + 1.5, g - 1, Y(1.4), 0, 4.6, MA_LIME_DARK);
    for (let k = 0; k < 4; k++) T.ebox(e, c - span / 2 - 1, c + span / 2 + 1, g - 1, Y(1.4 - 0.35 * (k + 1)), 4.6, 5.0 + k * 0.42, MA_LIME_DARK);
    for (let k = 0; k < 6; k++) {
      const u = c - span / 2 + (k * span) / 5;
      T.ebox(e, u - 0.65, u + 0.65, Y(1.4), Y(1.75), 2.35, 3.65, MA_LIME_DARK);
      T.ebox(e, u - 0.55, u + 0.55, Y(1.75), Y(2.0), 2.45, 3.55, MA_LIME);
      T.ecolumn(e, u, Y(2.0), Y(10.9), 0.48, 3, MA_LIME);
      // the capital: an echinus, the volutes either side, the abacus
      T.ebox(e, u - 0.55, u + 0.55, Y(10.9), Y(11.25), 2.45, 3.55, MA_LIME_DARK);
      for (const sg of [-1, 1]) T.ebox(e, u + sg * 0.62 - 0.14, u + sg * 0.62 + 0.14, Y(10.75), Y(11.25), 2.4, 3.6, MA_LIME);
      T.ebox(e, u - 0.7, u + 0.7, Y(11.25), Y(11.45), 2.3, 3.7, MA_LIME);
    }
    T.ebox(e, -0.5, e.L + 0.5, Y(11.45), Y(12.95), 0, 3.85, MA_LIME);
    for (let u = 0; u < e.L; u += 0.5) T.ebox(e, u - 0.1, u + 0.1, Y(12.95), Y(13.15), 3.6, 4.0, MA_LIME_DARK);
    T.ebox(e, -0.5, e.L + 0.5, Y(13.15), Y(13.6), 0, 4.3, MA_LIME);
    T.ebox(e, -0.5, e.L + 0.5, Y(H), Y(ATTIC + 0.4), 3.2, 3.9, MA_LIME);
    // the three doors behind the columns
    for (const du of [-4, 0, 4]) {
      K.face(e, c + du - 1.1, c + du + 1.1, Y(1.4), Y(5.4), 0.03, [0.24, 0.18, 0.11]);
      K.face(e, c + du - 1.1, c + du + 1.1, Y(5.6), Y(7.2), 0.03, GLASS, B.glass);
      T.ebox(e, c + du - 1.4, c + du + 1.4, Y(5.4), Y(5.6), 0, 0.25, MA_LIME_DARK);
    }
  }
  // skylights over the galleries
  for (const [x0, x1, z0, z1] of [[684, 708, 421, 430], [684, 708, 459, 468], [700, 710, 437, 452]]) {
    B.box(x0, x1, Y(H), Y(H + 0.6), z0, z1, MA_LIME_DARK);
    B.hip(x0 + 0.2, x1 - 0.2, z0 + 0.2, z1 - 0.2, Y(H + 0.6), Y(H + 2.0), [0.55, 0.6, 0.62]);
    for (let x = x0 + 1.5; x < x1 - 1; x += 1.5) K.beam([x, Y(H + 0.62), z0 + 0.2], [x, Y(H + 2.0), (z0 + z1) / 2], 0.06, MA_MULLION);
  }

  // the Frankel Wing
  const FH = 15.2;
  for (const ring of wing) {
    B.prism(ring, g - 2, Y(0.3), MA_LIME_DARK);
    B.prism(ring, Y(FH) - 0.05, Y(FH), MA_ROOF);
    for (const e of edgesOf(ring)) {
      const free = (u) => !inside(e.ax + e.tx * u + e.nx * 0.8, e.az + e.tz * u + e.nz * 0.8, ring);
      if (!free(e.L / 2)) continue;
      T.ebox(e, -0.05, e.L + 0.05, Y(FH), Y(FH + 0.25), -0.1, 0.12, [0.55, 0.56, 0.57]);
      const south = e.nz > 0.8 && e.L > 20, curved = e.L < 5.5;
      if (curved) {
        // the rounded corner: glass all the way up between slim fins
        K.face(e, 0, e.L, Y(0.3), Y(FH), 0.01, GLASS, B.glass);
        T.ebox(e, 0, 0.08, Y(0.3), Y(FH), 0, 0.3, MA_MULLION);
        for (const y of [4.8, 9.8]) T.ebox(e, 0, e.L, Y(y), Y(y + 0.25), 0, 0.2, MA_PANEL);
        continue;
      }
      if (south) {
        // the glass front at the foot, the cantilevered stone box over it with its long window
        K.face(e, 0.5, e.L - 0.5, Y(0.3), Y(5.0), 0.01, GLASS, B.glass);
        for (let u = 0.5; u <= e.L - 0.49; u += 1.6) T.ebox(e, u - 0.05, u + 0.05, Y(0.3), Y(5.0), 0, 0.12, MA_MULLION);
        T.ebox(e, 0.5, e.L - 0.5, Y(2.9), Y(3.0), 0, 0.12, MA_MULLION);
        const out = 3.2;
        T.ebox(e, 2, e.L - 6, Y(5.0), Y(FH - 0.2), 0, out, MA_PANEL);
        // The café is on the museum's south wing. Carry its name on
        // the cantilever, clear of the door and all the glass fins.
        if (e.az > 485) {
          const [x, y, z] = K.P(e, e.L * .5 - 2, Y(5.77), out + .012);
          B.signBands.push({ tenant: 'UMMA Cafe', x, y, z, nx: e.nx, nz: e.nz, height: .75, width: 6, light: true });
        }
        for (let y = 6.5; y < FH - 0.5; y += 1.5) K.face(e, 2, e.L - 6, Y(y), Y(y + 0.04), out + 0.01, MA_JOINT);
        for (let u = 2 + 3; u < e.L - 6; u += 3) K.face(e, u, u + 0.04, Y(5.0), Y(FH - 0.2), out + 0.01, MA_JOINT);
        K.face(e, 4, e.L - 8, Y(8.6), Y(11.0), out + 0.02, GLASS, B.glass);
        for (let u = 4; u <= e.L - 7.99; u += 2) T.ebox(e, u - 0.05, u + 0.05, Y(8.6), Y(11.0), out, out + 0.1, MA_MULLION);
        K.face(e, 0, e.L, Y(5.0), Y(FH), 0.01, MA_PANEL);
        continue;
      }
      // elsewhere: stone panels in their grid, ribbons of windows on the upper floors
      K.face(e, 0, e.L, Y(0.3), Y(FH), 0.01, MA_PANEL);
      for (let y = 1.8; y < FH; y += 1.5) K.face(e, 0, e.L, Y(y), Y(y + 0.04), 0.015, MA_JOINT);
      for (let u = 3; u < e.L; u += 3) K.face(e, u, u + 0.04, Y(0.3), Y(FH), 0.015, MA_JOINT);
      if (e.L > 6) {
        for (const [y0, y1] of [[1.0, 3.8], [6.2, 8.4], [10.6, 12.8]]) {
          if (y0 < 2 && e.nz < 0.5) continue; // the street doors and windows only toward S University
          K.face(e, 1.2, e.L - 1.2, Y(y0), Y(y1), 0.03, GLASS, B.glass);
          for (let u = 1.2; u <= e.L - 1.19; u += 1.8) T.ebox(e, u - 0.04, u + 0.04, Y(y0), Y(y1), 0.02, 0.1, MA_MULLION);
        }
      }
    }
  }
  return { s, maxY: Y(ATTIC + 0.4) };
}
const ringPts = (r) => { const out = []; for (let i = 0; i < r.length; i += 2) out.push({ x: r[i], z: r[i + 1] }); return out; };

function hatcher(B, T) {
  const front = surveyAt(840, 365), stacks = surveyAt(840, 410);
  if (!front) return null;
  const r = front.ring, g = groundOf(r) - 0.3, Y = (y) => g + y;
  B.prism(r, g - 2, Y(1.6), LIME_DARK);
  T.walls(r, Y(1.6), Y(15.6), BRICK_BUFF);
  B.ringWindows(r, [[2.8, 5.4], [6.8, 9.6], [11, 13.6]], 3.4, 1.5, GLASS, 0.03, g);
  T.band(r, Y(15.6), Y(17), LIME, 0.3);
  // The Diag side. Keep the existing footprint, roof height and shared
  // masonry, brick and window batches.
  const e = edgeFacing(r, 0, -1), c = e.L / 2;
  const K = ktTools(B, T);
  const stone = [0.79, 0.74, 0.64], reveal = [0.43, 0.39, 0.32], trim = [0.43, 0.34, 0.22];
  const panes = [[0.29, 0.39, 0.43], [0.38, 0.48, 0.53], [0.43, 0.55, 0.63], [0.49, 0.62, 0.71]];
  const box = (u, w, lo, hi, from, to, col) => T.ebox(e, u - w / 2, u + w / 2, Y(lo), Y(hi), from, to, col);
  const face = (u, w, lo, hi, d, col, m) => K.face(e, u - w / 2, u + w / 2, Y(lo), Y(hi), d, col, m);

  // Buff brick wings, with lintels and divided lights over the survey's
  // window openings. Use exactly the pitch and centres of ringWindows.
  face(c, e.L, 1.6, 15.6, 0.012, BRICK_BUFF, B.brick);
  const count = Math.floor(e.L / 3.4);
  for (let i = 0; i < count; i++) {
    const u = c + (i - (count - 1) / 2) * 3.4;
    if (Math.abs(u - c) < 15.6) continue;
    for (const [j, lo, hi] of [[0, 2.8, 5.4], [1, 6.8, 9.6], [2, 11, 13.6]]) {
      face(u, 1.77, lo - 0.04, hi + 0.1, 0.06, BRONZE);
      face(u, 1.43, lo + 0.07, hi - 0.09, 0.082, panes[j], B.glass);
      face(u, 0.068, lo, hi, 0.108, trim);
      face(u, 1.48, hi - 0.88, hi - 0.78, 0.11, trim);
      box(u, 1.98, hi + 0.1, hi + 0.35, 0.01, 0.21, stone);
    }
  }
  box(c, e.L + 0.3, 14.95, 15.12, 0, 0.39, LIME_DARK);
  box(c, e.L + 0.7, 15.37, 15.57, 0, 0.47, LIME);
  box(c, e.L + 0.6, 16.7, 17, 0.3, 0.53, stone);

  box(c, 30, 0, 16, 0, 0.6, LIME);
  for (let k = 0; k < 5; k++) {
    const u = c - 12 + k * 6;
    // The foundation follows the lowest corner, almost 3 m below the
    // plaza. Set each door on its own landing under a common lintel.
    const [x, , z] = K.P(e, u, 0, 0.8);
    const sill = groundHeight(x, z) + LIFT.slab - g;
    box(u, 2.86, sill - 0.24, 5.92, 0.59, 0.68, reveal);
    face(u, 2.52, sill - 0.16, 5.82, 0.706, BRONZE);
    face(u, 2.23, 5.37, 5.73, 0.73, panes[1], B.glass);
    for (const s of [-1, 1]) {
      box(u + s * 1.48, 0.25, sill - 0.3, 5.9, 0.59, 0.96, stone);
      const door = u + s * 0.58;
      face(door, 1.09, sill - 0.12, 5.25, 0.735, trim);
      face(door, 0.91, sill + 0.28, 5.16, 0.752, BRONZE);
      face(door, 0.8, sill + 0.75, 5.08, 0.77, panes[0], B.glass);
      face(door, 0.79, sill + 0.32, sill + 0.65, 0.77, trim);
      box(u + s * 0.15, 0.046, sill + 0.83, sill + 1.34, 0.77, 0.85, [0.82, 0.64, 0.35]);
    }
    box(u, 3.5, 5.82, 5.96, 0.6, 1.05, LIME_DARK);
    box(u, 4.36, 6.04, 6.23, 0.59, 1.07, stone);
    box(u, 4.53, 6.22, 6.36, 0.59, 1.17, LIME);

    // A fanlight of radial panes over four vertical lights. The stone
    // arch follows the same curve as the glass, with a deeper keystone.
    const spring = 12.45, rad = 1.75;
    const arc = (i, r, d) => {
      const a = i * Math.PI / 18;
      return K.P(e, u + r * Math.cos(a), Y(spring + r * Math.sin(a)), d);
    };
    for (let j = 0; j < 4; j++) {
      const lo = 6.32 + (spring - 6.32) * j / 4, hi = 6.32 + (spring - 6.32) * (j + 1) / 4;
      face(u, 2 * rad, lo, hi, 0.68, panes[j], B.glass);
      face(u, 2 * rad, hi - 0.065, hi + 0.065, 0.784, BRONZE);
    }
    for (const s of [-1, 1]) {
      box(u + s * 1.89, 0.34, 6.32, spring, 0.59, 0.84, reveal);
      box(u + s * 2.02, 0.24, 6.32, spring, 0.6, 0.95, stone);
      box(u + s * 1.985, 0.5, spring - 0.14, spring, 0.59, 1.02, LIME_DARK);
    }
    for (let j = -1; j <= 1; j++) box(u + j * rad / 2, 0.103, 6.34, spring, 0.67, 0.75, trim);
    for (let i = 0; i < 18; i++) {
      const key = i === 8 || i === 9;
      const outer = key ? 2.32 : 2.14, depth = key ? 1.04 : 0.95;
      B.tri(B.glass, arc(0, 0, 0.68), arc(i, rad, 0.68), arc(i + 1, rad, 0.68), panes[3]);
      const band = (r0, r1, d0, d1, col) => B.quad(B.stone,
        arc(i, r0, d0), arc(i, r1, d1), arc(i + 1, r1, d1), arc(i + 1, r0, d0), col);
      band(1.72, 1.9, 0.68, depth, reveal);
      band(1.9, outer, depth, depth, key || i % 2 ? LIME_DARK : stone);
      band(outer, outer, depth, 0.59, LIME_DARK);
      if (i && i % 3 === 0) K.beam(arc(i, 0, 0.74), arc(i, rad, 0.74), 0.086, trim);
    }
  }
  for (let k = 0; k <= 5; k++) {
    const u = c - 15 + k * 6;
    box(u, 1.18, 0, 15.38, 0.58, 0.86, LIME_DARK);
    box(u, 0.86, 4.08, 15.12, 0.85, 1.04, LIME);
    box(u, 1.34, 0, 4.12, 0.59, 1.08, stone);
    box(u, 1.46, 4.1, 4.26, 0.59, 1.2, LIME);
    box(u, 1.21, 14.85, 15.15, 0.58, 1.17, stone);
    box(u, 1.66, 15.11, 15.44, 0.58, 1.3, LIME);
  }
  box(c, 30.7, 15.4, 15.64, 0.5, 1.32, LIME_DARK);
  box(c, 30.4, 15.64, 17.17, -0.1, 1.04, stone);
  // Put the inscription on the stone frieze facing the Diag.
  const [x, y, z] = K.P(e, c, Y(16.16), 1.04);
  B.signBands.push({ tenant: 'Hatcher Graduate Library', x, y, z, nx: e.nx, nz: e.nz, height: .96, width: 21, light: true });
  box(c, 30.98, 16.7, 16.96, 0.6, 1.45, LIME);
  box(c, 30.55, 17.12, 17.4, -0.1, 1.22, LIME_DARK);
  const out = [{ s: front, maxY: Y(17.4) }];
  if (stacks) {
    const q = stacks.ring, h = stacks.height;
    B.prism(q, g - 2, Y(1.6), LIME_DARK);
    T.walls(q, Y(1.6), Y(h - 1), BRICK_BUFF);
    const rows = [];
    for (let y = 3; y < h - 3; y += 3) rows.push([y, y + 1.9]);
    B.ringWindows(q, rows, 2.4, 0.7, GLASS, 0.03, g);
    T.band(q, Y(h - 1), Y(h), LIME, 0.25);
    out.push({ s: stacks, maxY: Y(h) });
  }
  return out;
}

// a roof between rings scaled toward the middle: [scale, height] from the eaves up
function dome(B, ring, layers, col) {
  const n = ring.length / 2;
  for (let l = 0; l + 1 < layers.length; l++) {
    const a = scaleRing(ring, layers[l][0]), b = scaleRing(ring, layers[l + 1][0]), ya = layers[l][1], yb = layers[l + 1][1];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      B.quad(B.stone, [a[i * 2], ya, a[i * 2 + 1]], [a[j * 2], ya, a[j * 2 + 1]], [b[j * 2], yb, b[j * 2 + 1]], [b[i * 2], yb, b[i * 2 + 1]], col);
    }
  }
  const last = layers[layers.length - 1];
  B.prism(scaleRing(ring, last[0]), last[1] - 0.02, last[1], col);
}

// (Lamp: as it stands since its 2013 renovation: a red brick base with its glass entrances, a dark glass band under the
// original cream concrete crown ring, which overhangs it, and the low dome over that)
const CRISLER_CROWN = [0.84, 0.81, 0.72];
function crisler(B, T) {
  const s = surveyAt(140, 1620);
  if (!s) return null;
  const r = s.ring, g = groundOf(r) - 0.3, Y = (y) => g + y;
  // (the bowl is sunk into its site: the street outside stands about 4.5 m over the survey's lowest ground, so the
  // brick base runs from there 6 m up, the glass band over it, then the crown and the low dome)
  const st = 4.5;
  B.prism(r, g - 2, Y(st + 6), BRICK_RED);
  T.band(r, Y(st + 6), Y(st + 6.4), CONCRETE, 0.08);
  B.prism(insetRing(r, 1.2), Y(st + 6.4), Y(st + 8.2), GLASS);
  // the crown: overhanging the glass, its underside a shade darker
  B.prism(insetRing(r, -1.2), Y(st + 8.2), Y(st + 8.6), [0.62, 0.6, 0.54]);
  B.prism(insetRing(r, -1.6), Y(st + 8.6), Y(st + 14), CRISLER_CROWN);
  // glass doors in the brick at the street's level
  for (const e of edgesOf(r)) {
    for (let u = 3.25; u < e.L - 2; u += 4.5) T.ebox(e, u - 1.7, u + 1.7, Y(st + 0.3), Y(st + 3.4), 0.02, 0.06, GLASS, B.glass);
  }
  dome(B, r, [[1.0, Y(st + 14)], [0.8, Y(st + 16.5)], [0.5, Y(st + 18.6)], [0.12, Y(st + 19.5)]], [0.7, 0.7, 0.68]);
  return { s, maxY: Y(24) };
}

// Yost's own lettering: a plain geometric sans of single strokes, each glyph polylines in a box one unit tall, its
// advance after (curves as fine polylines, so a round letter is round)
const yostArc = (cx, cy, rx, ry, a0, a1, n = 14) => {
  const out = [];
  for (let k = 0; k <= n; k++) { const a = a0 + ((a1 - a0) * k) / n; out.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]); }
  return out;
};
const D = Math.PI / 180;
const YOST_GLYPHS = {
  Y: [0.62, [[[0, 1], [0.31, 0.5], [0.62, 1]], [[0.31, 0.5], [0.31, 0]]]],
  O: [0.66, [yostArc(0.33, 0.5, 0.33, 0.5, 0, Math.PI * 2, 28)]],
  S: [0.56, [[...yostArc(0.28, 0.75, 0.26, 0.25, 25 * D, 270 * D, 12), ...yostArc(0.28, 0.25, 0.26, 0.25, 90 * D, -155 * D, 12)]]],
  T: [0.6, [[[0, 1], [0.6, 1]], [[0.3, 1], [0.3, 0]]]],
  I: [0.16, [[[0.08, 0], [0.08, 1]]]],
  C: [0.6, [yostArc(0.33, 0.5, 0.33, 0.5, 45 * D, 315 * D, 22)]],
  E: [0.5, [[[0.5, 1], [0, 1], [0, 0], [0.5, 0]], [[0, 0.5], [0.42, 0.5]]]],
  A: [0.64, [[[0, 0], [0.32, 1], [0.64, 0]], [[0.11, 0.33], [0.53, 0.33]]]],
  R: [0.56, [[[0, 0], [0, 1], [0.3, 1], ...yostArc(0.3, 0.75, 0.24, 0.25, 90 * D, -90 * D, 10).slice(1), [0, 0.5]], [[0.26, 0.5], [0.56, 0]]]],
  N: [0.58, [[[0, 0], [0, 1], [0.58, 0], [0.58, 1]]]]
};

// Yost Ice Arena (1923, as Yost Field House; the ice since 1973): a long brick hall under a barrel vault on State
// Street, its great arched window in each end, tall round-arched windows between brick piers down both sides.
// - each window sits back in a deep reveal of darker brick round a true round arch, a limestone keystone at its crown,
//   impost blocks where the arch springs and a stone sill under it;
// - the side windows' sashes: a bold grid of four lights across, a heavy transom a storey up, the head a fanlight of
//   radiating bars round a hub; the panes under the transom look into the dark hall, the ones over it and in the head
//   give back the sky;
// - the ends' great windows: five lights between four strong mullions under a broad limestone transom lettered
//   YOST ICE ARENA (the cornice stops at the reveal, so the transom is the band across the window, not the cornice
//   running through it), a fanlight of eight sectors round a half-wheel over it;
// - the entrance on State: two bays' windows shortened over glass doors in bronze, a flat steel canopy on tie rods
//   across them at a person's height, its blue fascia carrying the name in maize letters that light at dusk;
// - at night the hall's lamps show through the bays in groups, a few dark, the end fanlights lit; the lobby doors are
//   warm.
// Its glass is a mesh of its own (yostGlass: its upper panes nearly a mirror, the lower rough and dark, each vertex
// saying how it lights at night), all of it one draw; the frames, bars and letters are in the landmarks' masonry.
const YOST_REVEAL = [0.4, 0.2, 0.15];
const YOST_SASH = [0.8, 0.78, 0.72];
const YOST_STEEL = [0.2, 0.22, 0.25];
const YOST_LETTER = [0.98, 0.77, 0.12];
const YOST_INK = [0.06, 0.13, 0.28];
const YOST_SKY = [[0.5, 0.6, 0.7], [0.44, 0.54, 0.65], [0.55, 0.64, 0.73]];
const YOST_DEEP = [[0.07, 0.08, 0.09], [0.09, 0.09, 0.1], [0.06, 0.07, 0.08]];
const YOST_SKY_LO = [0.3, 0.38, 0.47];

function yost(B, T) {
  const s = surveyAt(607, 1340);
  if (!s) return null;
  const x0 = s.b.minX + 0.5, x1 = s.b.maxX - 0.5, z0 = s.b.minZ + 0.5, z1 = s.b.maxZ - 0.5;
  const g = groundOf(s.ring) - 0.3, Y = (y) => g + y;
  const W = 12, cx = (x0 + x1) / 2, hw = (x1 - x0) / 2, wallH = 12, rise = 11;
  const cz = (z0 + z1) / 2, len = z1 - z0;
  B.box(x0, x1, g - 2, Y(1.2), z0, z1, LIME_DARK);
  B.box(x0, x1, Y(1.2), Y(wallH), z0, z1, BRICK_RED);
  // the cornice round the top of the walls, stopped either side of each end's great window
  const endR = 8, endOut = endR + 0.6;
  B.box(x0 - 0.2, x0, Y(wallH), Y(wallH + 0.6), z0 - 0.2, z1 + 0.2, LIME);
  B.box(x1, x1 + 0.2, Y(wallH), Y(wallH + 0.6), z0 - 0.2, z1 + 0.2, LIME);
  for (const [za, zb] of [[z0 - 0.2, z0], [z1, z1 + 0.2]]) {
    B.box(x0, cx - endOut, Y(wallH), Y(wallH + 0.6), za, zb, LIME);
    B.box(cx + endOut, x1, Y(wallH), Y(wallH + 0.6), za, zb, LIME);
  }
  // the barrel vault along the hall, its arch in segments
  const arc = (k) => { const a = Math.PI - (k / W) * Math.PI; return [cx + Math.cos(a) * hw, Y(wallH + 0.6) + Math.sin(a) * rise]; };
  for (let k = 0; k < W; k++) {
    const [ax, ay] = arc(k), [bx, by] = arc(k + 1);
    B.quad(B.stone, [ax, ay, z0 - 0.3], [ax, ay, z1 + 0.3], [bx, by, z1 + 0.3], [bx, by, z0 - 0.3], k % 2 ? ROOF : [0.3, 0.3, 0.32]);
  }

  // Yost's glass, with what each vertex does at night: [glow, sheen, hue] (hue 0 a warm room, 0.5 the hall's cool
  // lamps, 1 its own colour)
  const G = B.yost || (B.yost = { pos: [], col: [], yost: [] });
  const tag = (n0, a) => { for (let i = (G.pos.length - n0) / 3; i > 0; i--) G.yost.push(a[0], a[1], a[2]); };
  const gtri = (a, b, c, col, at) => { const n0 = G.pos.length; B.tri(G, a, b, c, col); tag(n0, at); };
  const gquad = (a, b, c, d, col, at) => { const n0 = G.pos.length; B.quad(G, a, b, c, d, col); tag(n0, at); };
  // a fixed hash, so the panes' tints and the lit bays are the same each time
  const hash = (a, b) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };

  // a face of the hall: u along it, d out from it
  const face = (side) => {
    const [nx, nz] = [[0, -1], [1, 0], [0, 1], [-1, 0]][side], tx = -nz, tz = nx;
    const half = side % 2 ? hw : len / 2;
    return (u, y, d) => [cx + nx * (half + d) + tx * u, y, cz + nz * (half + d) + tz * u];
  };
  // a box on a face
  const fbox = (P, u0, u1, y0, y1, d0, d1, col, m = B.stone) => {
    const a = P(u0, y0, d0), b = P(u1, y0, d0), c = P(u1, y0, d1), f = P(u0, y0, d1);
    const a2 = P(u0, y1, d0), b2 = P(u1, y1, d0), c2 = P(u1, y1, d1), f2 = P(u0, y1, d1);
    B.quad(m, a2, f2, c2, b2, col); B.quad(m, a, b, c, f, col); B.quad(m, f, c, c2, f2, col);
    B.quad(m, b, a, a2, b2, col); B.quad(m, c, b, b2, c2, col); B.quad(m, a, f, f2, a2, col);
  };
  // a bar of width w from (ua, ya) to (ub, yb) on a face, standing out from d0 to d1 (its ends run on by `run`)
  const fbar = (P, ua, ya, ub, yb, w, d0, d1, col, run = 0) => {
    const L = Math.hypot(ub - ua, yb - ya) || 1, du = (ub - ua) / L, dy = (yb - ya) / L, pu = -dy * w / 2, py = du * w / 2;
    ua -= du * run; ya -= dy * run; ub += du * run; yb += dy * run;
    const c = [[ua + pu, ya + py], [ub + pu, yb + py], [ub - pu, yb - py], [ua - pu, ya - py]];
    const F = c.map(([u, y]) => P(u, y, d1)), Bk = c.map(([u, y]) => P(u, y, d0));
    B.quad(B.stone, F[0], F[1], F[2], F[3], col);
    for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; B.quad(B.stone, Bk[i], Bk[j], F[j], F[i], col); }
  };
  // a round arch of masonry over (uc, ys): from radius r0 to r1, d0 to d1 out, and down its jambs to y0
  const reveal = (P, uc, y0, ys, r0, r1, d0, d1, col, n) => {
    for (let k = 0; k < n; k++) {
      const a0 = (k / n) * Math.PI, a1 = ((k + 1) / n) * Math.PI;
      const p = (a, r, d) => P(uc + Math.cos(a) * r, ys + Math.sin(a) * r, d);
      B.quad(B.stone, p(a0, r0, d1), p(a0, r1, d1), p(a1, r1, d1), p(a1, r0, d1), col);
      B.quad(B.stone, p(a0, r0, d0), p(a0, r0, d1), p(a1, r0, d1), p(a1, r0, d0), col);
      B.quad(B.stone, p(a0, r1, d1), p(a0, r1, d0), p(a1, r1, d0), p(a1, r1, d1), col);
    }
    fbox(P, uc - r1, uc - r0, y0, ys, d0, d1, col);
    fbox(P, uc + r0, uc + r1, y0, ys, d0, d1, col);
  };
  // the stone round a window: keystone at the crown, impost blocks at the springing, the sill under it
  const dress = (P, uc, y0, ys, r0, r1, d1, big) => {
    const k = big ? 1.4 : 0.5, kh = big ? 1.6 : 0.75;
    const top = ys + r0;
    const kq = [[uc - k * 0.32, top - 0.1], [uc + k * 0.32, top - 0.1], [uc + k * 0.5, top + kh], [uc - k * 0.5, top + kh]];
    const F = kq.map(([u, y]) => P(u, y, d1 + 0.06)), Bk = kq.map(([u, y]) => P(u, y, 0));
    B.quad(B.stone, F[0], F[1], F[2], F[3], LIME);
    for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; B.quad(B.stone, Bk[i], Bk[j], F[j], F[i], LIME); }
    const ih = big ? 0.6 : 0.3;
    fbox(P, uc - r1 - 0.06, uc - r0, ys - ih, ys, 0, d1 + 0.05, LIME);
    fbox(P, uc + r0, uc + r1 + 0.06, ys - ih, ys, 0, d1 + 0.05, LIME);
    const sw = big ? 0.5 : 0.22;
    fbox(P, uc - r1 - sw, uc + r1 + sw, y0 - (big ? 0.45 : 0.24), y0, 0, d1 + (big ? 0.25 : 0.16), LIME);
  };
  // one pane of glass (a quad, or a fan sector given as a triangle), its tint by where it is: a lit bay's panes glow,
  // the upper ones with the hall's cool lamps, the lower with a warmer, dimmer room
  const pane = (pts, upper, lit, seed) => {
    const t = hash(seed, pts.length), tint = upper ? YOST_SKY[Math.floor(t * 3)] : YOST_DEEP[Math.floor(t * 3)];
    const at = upper ? [lit * (0.5 + 0.5 * t), 1, 0.5] : [lit * (0.3 + 0.6 * t), 0, 0];
    if (pts.length === 3) { gtri(pts[0], pts[1], pts[2], tint, at); return; }
    // a quad's two lower corners: the sky paler toward the top of an upper pane
    const n0 = G.pos.length;
    B.quad(G, pts[0], pts[1], pts[2], pts[3], tint);
    if (upper) {
      const lo = YOST_SKY_LO.map((v) => v ** 2.2);
      [0, 1, 3].forEach((i) => { const o = n0 + i * 3; G.col[o] = lo[0]; G.col[o + 1] = lo[1]; G.col[o + 2] = lo[2]; });
    }
    tag(n0, at);
  };

  // A side window, centre uc: glass from y0 up to the springing ys, a half-round head of radius r over it
  const sideWindow = (P, uc, y0, ys, r, lit, seed) => {
    const dg = 0.05, n = 20;
    const rows = y0 + 2.6 < ys - 0.6 ? [y0, y0 + (ys - y0) * 0.42, ys] : [y0, ys];
    const transom = rows.length > 2 ? rows[1] : null;
    // the panes: four lights across, each storey split once more
    const cols = [-r, -r / 2, 0, r / 2, r];
    const ys2 = [];
    for (let i = 0; i < rows.length - 1; i++) { const a = rows[i], b = rows[i + 1]; ys2.push([a, (a + b) / 2], [(a + b) / 2, b]); }
    ys2.forEach(([a, b], j) => {
      for (let i = 0; i < 4; i++) {
        const upper = transom == null ? a >= y0 + 1.6 : a >= transom - 0.01;
        pane([P(uc + cols[i], a, dg), P(uc + cols[i + 1], a, dg), P(uc + cols[i + 1], b, dg), P(uc + cols[i], b, dg)], upper, lit, seed * 31 + j * 4 + i);
      }
    });
    // the head: a fan of panes round a small hub
    for (let k = 0; k < n; k++) {
      const a0 = (k / n) * Math.PI, a1 = ((k + 1) / n) * Math.PI;
      gtri(P(uc, ys, dg), P(uc + Math.cos(a0) * r, ys + Math.sin(a0) * r, dg), P(uc + Math.cos(a1) * r, ys + Math.sin(a1) * r, dg),
        YOST_SKY[Math.floor(hash(seed, Math.floor(k / 5)) * 3)], [lit * (0.6 + 0.4 * hash(seed, k >> 2)), 1, 0.5]);
    }
    // the sash: bold mullions, a heavier transom, the springing bar, the fan's bars and its hub
    const db = dg + 0.02, df = dg + 0.13;
    for (const u of [-r / 2, 0, r / 2]) fbar(P, uc + u, y0, uc + u, ys, 0.12, db, df, YOST_SASH);
    for (let i = 0; i < ys2.length; i++) if (i > 0) fbar(P, uc - r, ys2[i][0], uc + r, ys2[i][0], ys2[i][0] === transom ? 0.22 : 0.1, db, df, YOST_SASH);
    fbar(P, uc - r, ys, uc + r, ys, 0.16, db, df, YOST_SASH);
    const hub = r * 0.3;
    for (const a of [45, 90, 135]) fbar(P, uc + Math.cos(a * D) * hub, ys + Math.sin(a * D) * hub, uc + Math.cos(a * D) * r, ys + Math.sin(a * D) * r, 0.1, db, df, YOST_SASH);
    for (let k = 0; k < 8; k++) {
      const a0 = (k / 8) * Math.PI, a1 = ((k + 1) / 8) * Math.PI;
      fbar(P, uc + Math.cos(a0) * hub, ys + Math.sin(a0) * hub, uc + Math.cos(a1) * hub, ys + Math.sin(a1) * hub, 0.1, db, df, YOST_SASH, 0.04);
    }
    reveal(P, uc, y0, ys, r, r + 0.34, 0, 0.3, YOST_REVEAL, n);
    dress(P, uc, y0, ys, r, r + 0.34, 0.3, false);
  };

  // lettering on a face: `text` centred on uc, its baseline at y, letters h tall, standing from d0 to d1
  const letters = (Pf, text, uc, y, h, d0, d1, col, glass) => {
    // (a face's u runs to the left as you look at it: the letters run the other way, to read)
    const P = (q, w, d) => Pf(2 * uc - q, w, d);
    const sw = 0.15 * h, gap = 0.2 * h, space = 0.42 * h;
    let width = 0;
    for (const ch of text) width += ch === ' ' ? space : YOST_GLYPHS[ch][0] * h + sw + gap;
    width -= gap;
    let u = uc - width / 2 + sw / 2;
    for (const ch of text) {
      if (ch === ' ') { u += space; continue; }
      const [adv, strokes] = YOST_GLYPHS[ch];
      for (const line of strokes) {
        for (let i = 0; i + 1 < line.length; i++) {
          const [a, b] = [line[i], line[i + 1]];
          const ua = u + a[0] * h, ya = y + a[1] * h, ub = u + b[0] * h, yb = y + b[1] * h;
          const L = Math.hypot(ub - ua, yb - ya);
          if (L < 1e-4) continue;
          const du = (ub - ua) / L, dy = (yb - ya) / L, pu = -dy * sw / 2, py = du * sw / 2, run = line.length > 3 ? sw * 0.12 : sw / 2;
          const c = [[ua - du * run + pu, ya - dy * run + py], [ub + du * run + pu, yb + dy * run + py], [ub + du * run - pu, yb + dy * run - py], [ua - du * run - pu, ya - dy * run - py]];
          const F = c.map(([q, w]) => P(q, w, d1)), Bk = c.map(([q, w]) => P(q, w, d0));
          if (glass) gquad(F[0], F[1], F[2], F[3], col, [1.8, 0, 1]);
          else B.quad(B.stone, F[0], F[1], F[2], F[3], col);
          for (let k = 0; k < 4; k++) { const j = (k + 1) % 4; B.quad(B.stone, Bk[k], Bk[j], F[j], F[k], glass ? [0.5, 0.4, 0.12] : col); }
        }
      }
      u += adv * h + sw + gap;
    }
  };

  // the gable ends: brick filling the arch, the great window in each, and the doors below
  for (const [z, side] of [[z0, 0], [z1, 2]]) {
    for (let k = 0; k < W; k++) {
      const [ax, ay] = arc(k), [bx, by] = arc(k + 1);
      B.quad(B.stone, [ax, Y(wallH), z], [bx, Y(wallH), z], [bx, by, z], [ax, ay, z], BRICK_RED);
      B.quad(B.stone, [bx, Y(wallH), z], [ax, Y(wallH), z], [ax, ay, z], [bx, by, z], BRICK_RED);
    }
    const P = face(side), y0 = Y(5), tr0 = Y(11.7), ys = Y(12.9), r = endR, dg = 0.05, n = 40;
    // the lights under the transom: five between strong mullions, each in three by five panes
    const m = [-r, -r * 0.6, -r * 0.2, r * 0.2, r * 0.6, r];
    const rowsY = [0, 1, 2, 3, 4, 5].map((i) => y0 + ((tr0 - y0) * i) / 5);
    for (let i = 0; i < 5; i++) {
      // the middle three lights lit at night, the outer two dark
      const lit = i > 0 && i < 4 ? 1 : 0;
      for (let j = 0; j < 5; j++) for (let q = 0; q < 3; q++) {
        const ua = m[i] + ((m[i + 1] - m[i]) * q) / 3, ub = m[i] + ((m[i + 1] - m[i]) * (q + 1)) / 3;
        pane([P(ua, rowsY[j], dg), P(ub, rowsY[j], dg), P(ub, rowsY[j + 1], dg), P(ua, rowsY[j + 1], dg)], j >= 2, lit * (j >= 2 ? 1 : 0.8), side * 97 + i * 15 + j * 3 + q);
      }
    }
    // the fanlight: eight sectors round a half-wheel, each sector split by a ring of bars
    for (let k = 0; k < n; k++) {
      const a0 = (k / n) * Math.PI, a1 = ((k + 1) / n) * Math.PI, sector = Math.floor((k / n) * 8);
      gtri(P(0, ys, dg), P(Math.cos(a0) * r, ys + Math.sin(a0) * r, dg), P(Math.cos(a1) * r, ys + Math.sin(a1) * r, dg),
        YOST_SKY[Math.floor(hash(side, sector) * 3)], [0.65 + 0.35 * hash(sector, side + 5), 1, 0.5]);
    }
    const db = dg + 0.02, df = dg + 0.2;
    for (const u of m.slice(1, -1)) fbar(P, u, y0, u, tr0, 0.32, db, df + 0.08, YOST_SASH);
    for (let i = 0; i < 5; i++) {
      for (let q = 1; q < 3; q++) { const u = m[i] + ((m[i + 1] - m[i]) * q) / 3; fbar(P, u, y0, u, tr0, 0.1, db, df, YOST_SASH); }
    }
    for (let j = 1; j < 5; j++) fbar(P, -r, rowsY[j], r, rowsY[j], 0.1, db, df, YOST_SASH);
    const hub = 2.2;
    for (let k = 1; k < 8; k++) { const a = (k / 8) * Math.PI; fbar(P, Math.cos(a) * hub, ys + Math.sin(a) * hub, Math.cos(a) * r, ys + Math.sin(a) * r, k % 2 ? 0.12 : 0.26, db, df + (k % 2 ? 0 : 0.06), YOST_SASH); }
    for (const [rr, w] of [[hub, 0.24], [5.3, 0.12]]) {
      for (let k = 0; k < 24; k++) {
        const a0 = (k / 24) * Math.PI, a1 = ((k + 1) / 24) * Math.PI;
        fbar(P, Math.cos(a0) * rr, ys + Math.sin(a0) * rr, Math.cos(a1) * rr, ys + Math.sin(a1) * rr, w, db, df, YOST_SASH, 0.06);
      }
    }
    // the hub itself, solid stone
    for (let k = 0; k < 16; k++) {
      const a0 = (k / 16) * Math.PI, a1 = ((k + 1) / 16) * Math.PI;
      B.tri(B.stone, P(0, ys, df), P(Math.cos(a0) * (hub - 0.1), ys + Math.sin(a0) * (hub - 0.1), df), P(Math.cos(a1) * (hub - 0.1), ys + Math.sin(a1) * (hub - 0.1), df), LIME);
    }
    // the transom: a broad band of limestone across the window, lettered
    fbox(P, -r, r, tr0, ys, dg, 0.36, LIME);
    letters(P, 'YOST ICE ARENA', 0, tr0 + 0.22, 0.76, 0.36, 0.44, YOST_INK, false);
    reveal(P, 0, y0, ys, r, endOut, 0, 0.45, YOST_REVEAL, n);
    dress(P, 0, y0, ys, r, endOut, 0.45, true);
    fbox(P, -3, 3, Y(0.3), Y(3.6), 0.02, 0.06, BRONZE);
  }

  // down both sides, tall arched windows between brick piers; on State (the east side) the entrance in the middle two
  // bays, under the canopy
  const piers = [];
  for (let u = -len / 2 + 5; u < len / 2 - 3; u += 7) piers.push(u);
  const door = piers.reduce((b, u) => (Math.abs(u) < Math.abs(b) ? u : b), piers[0]);
  for (const side of [1, 3]) {
    const P = face(side);
    piers.forEach((u, i) => {
      // the lit bays come in threes, by a fixed pattern, a few groups dark; on the west side a different run
      const group = Math.floor(i / 3), lit = hash(group + side * 7, 3.3) < 0.62 ? 1 : 0;
      const entrance = side === 1 && (u === door || u === door - 7);
      const uc = (side === 1 ? u : -u - 7) + 3.5;
      sideWindow(P, uc, Y(entrance ? 5.4 : 3.3), Y(8.9), 1.7, lit, side * 100 + i);
      fbox(P, (side === 1 ? u : -u) - 0.5, (side === 1 ? u : -u) + 0.5, Y(1.2), Y(wallH), 0, 0.6, BRICK_RED);
      if (entrance) {
        // a glass front of four doors in bronze, a lit lobby behind
        const dg = 0.05;
        for (let k = 0; k < 4; k++) {
          const a = uc - 2 + k, b = a + 1;
          pane([P(a + 0.06, Y(0.35), dg), P(b - 0.06, Y(0.35), dg), P(b - 0.06, Y(2.5), dg), P(a + 0.06, Y(2.5), dg)], false, 1, i * 7 + k);
          pane([P(a + 0.06, Y(2.62), dg), P(b - 0.06, Y(2.62), dg), P(b - 0.06, Y(3.2), dg), P(a + 0.06, Y(3.2), dg)], false, 1, i * 7 + k + 3);
          fbar(P, a, Y(0.3), a, Y(3.3), 0.1, 0.04, 0.16, BRONZE);
          fbar(P, a + 0.5, Y(0.95), a + 0.5, Y(1.25), 0.05, 0.12, 0.2, [0.75, 0.7, 0.6]);
        }
        fbar(P, uc + 2, Y(0.3), uc + 2, Y(3.3), 0.1, 0.04, 0.16, BRONZE);
        fbar(P, uc - 2.05, Y(2.56), uc + 2.05, Y(2.56), 0.12, 0.04, 0.16, BRONZE);
        fbar(P, uc - 2.05, Y(3.3), uc + 2.05, Y(3.3), 0.14, 0.04, 0.16, BRONZE);
        fbox(P, uc - 2.1, uc + 2.1, Y(0.15), Y(0.3), 0, 0.5, CONCRETE);
        // brick between the doors' head and the window's sill
        fbox(P, uc - 2.3, uc + 2.3, Y(3.37), Y(5.0), 0, 0.04, BRICK_RED);
      }
    });
  }
  // the canopy over the doors: a flat steel deck at a person's height, a deep blue fascia lettered in maize, held to
  // the wall by tie rods, its soffit's lamps lit at night
  {
    const P = face(1), u0 = door - 7.2, u1 = door + 7.2, y0 = Y(3.55), out = 3.3;
    fbox(P, u0, u1, y0, y0 + 0.25, 0.6, out, YOST_STEEL);
    fbox(P, u0, u1, y0 - 0.12, y0 + 0.62, out, out + 0.12, YOST_INK);
    fbox(P, u0 - 0.12, u0, y0 - 0.12, y0 + 0.62, 0.6, out + 0.12, YOST_INK);
    fbox(P, u1, u1 + 0.12, y0 - 0.12, y0 + 0.62, 0.6, out + 0.12, YOST_INK);
    fbox(P, u0, u1, y0 + 0.25, y0 + 0.3, 0, 0.6, YOST_STEEL);
    // the soffit's lamps
    for (let u = u0 + 0.9; u < u1 - 0.5; u += 1.8) {
      for (const d of [1.4, 2.6]) {
        const a = P(u - 0.15, y0 - 0.02, d - 0.15), b = P(u + 0.15, y0 - 0.02, d - 0.15), c = P(u + 0.15, y0 - 0.02, d + 0.15), f = P(u - 0.15, y0 - 0.02, d + 0.15);
        gquad(a, b, c, f, [0.85, 0.83, 0.78], [3, 0, 0]);
      }
    }
    // tie rods up to the wall from the fascia
    const rod = (u) => {
      const a = P(u, y0 + 0.3, out - 0.2), b = P(u, Y(6.6), 0.6);
      // its square section: across the wall (along the face) and square to the rod in its plane
      const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], L = Math.hypot(...d), t = d.map((v) => v / L);
      const o = P(1, 0, 0), z = P(0, 0, 0), along = [o[0] - z[0], 0, o[2] - z[2]];
      const q = [t[1] * along[2] - t[2] * along[1], t[2] * along[0] - t[0] * along[2], t[0] * along[1] - t[1] * along[0]];
      const ql = Math.hypot(...q) || 1, w = 0.06, qq = q.map((v) => (v / ql) * w), ss = along.map((v) => v * w);
      const c = [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([i, j]) => [qq[0] * i + ss[0] * j, qq[1] * i + ss[1] * j, qq[2] * i + ss[2] * j]);
      const at = (p, k) => [p[0] + c[k][0], p[1] + c[k][1], p[2] + c[k][2]];
      for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; B.quad(B.stone, at(a, i), at(a, j), at(b, j), at(b, i), YOST_STEEL); }
      fbox(P, u - 0.15, u + 0.15, Y(6.45), Y(6.8), 0.6, 0.72, YOST_STEEL);
    };
    for (const u of [door - 7, door, door + 7]) rod(u);
    // the name, standing on the fascia's top
    letters(P, 'YOST ICE ARENA', door, y0 + 0.66, 0.95, out - 0.02, out + 0.1, YOST_LETTER, true);
  }
  const ring = [x0, z0, x1, z0, x1, z1, x0, z1];
  return { s: { ...s, ring }, maxY: Y(wallH + rise) };
}

// Kerrytown Market & Shops: three old brick commercial buildings on the block between N Fourth and N Fifth Aves south
// of E Kingsley, joined into one market of shops in 1969, each still its own height and brick, round a small courtyard,
// with the Farmers Market's sheds against its south side. On the survey's three outlines (found by a point inside each):
// - the corner building at Kingsley and Fifth: two storeys of whitewashed brick under a slate gable that runs along Kingsley,
//   its gable end to Fifth Ave;
// - the Fifth Ave building south of the courtyard: three storeys of warm orange-red brick under a corbelled parapet,
//   the Kerrytown Chime's little open timber belfry on its roof by Fifth;
// - the Fourth Ave building by the market: three tall storeys of darker brown brick, plain, its flat parapet higher.
// Segmental-arched windows (a shallow brick arch over each, a stone sill under) a floor at a time; wood-and-glass
// shopfronts with their doors along the streets (Fifth, and the sides toward the market and Detroit St; no awnings);
// back walls plainer, with fewer windows; and wooden loading-dock decks under shed roofs on posts facing each other
// across the courtyard, with steps down. The brick is brickMaterial's courses; the glass is the landmarks' (lit at night).
// (the corner building's brick is whitewashed, worn thin: an off-white with the brick's warmth coming through)
const KT_BRICK = { corner: [0.8, 0.76, 0.7], fifth: [0.6, 0.35, 0.24], fourth: [0.4, 0.26, 0.2] };
const KT_ARCH = [0.36, 0.17, 0.13];
const KT_STONE = [0.7, 0.66, 0.58];
const KT_BASE = [0.46, 0.43, 0.39];
const KT_WOOD = [[0.12, 0.22, 0.16], [0.3, 0.1, 0.08], [0.15, 0.11, 0.08], [0.1, 0.17, 0.2]];
const KT_SASH = [0.86, 0.83, 0.74];
const KT_DECK = [0.42, 0.31, 0.21];
const KT_DECK_DARK = [0.3, 0.22, 0.15];
const KT_TIMBER = [0.55, 0.47, 0.37];
const KT_BELL = [0.3, 0.22, 0.12];
const KT_GOLD = [0.7, 0.56, 0.26];
function ktTools(B, T) {
  // a point on a wall: u along it, y up, d out from it
  const P = (e, u, y, d) => [e.ax + e.tx * u + e.nx * d, y, e.az + e.tz * u + e.nz * d];
  // one face on a wall, facing out
  const face = (e, u0, u1, y0, y1, d, col, m = B.stone) => B.quad(m, P(e, u0, y0, d), P(e, u1, y0, d), P(e, u1, y1, d), P(e, u0, y1, d), col);
  // a square beam from p to q, s thick (its four sides)
  const beam = (p, q, s, col, m = B.stone) => {
    const dx = q[0] - p[0], dy = q[1] - p[1], dz = q[2] - p[2], L = Math.hypot(dx, dy, dz) || 1;
    const t = [dx / L, dy / L, dz / L];
    const up = Math.abs(t[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    const cr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    let u = cr(t, up); const ul = Math.hypot(...u); u = u.map((v) => (v / ul) * s / 2);
    let v = cr(t, u); const vl = Math.hypot(...v); v = v.map((w) => (w / vl) * s / 2);
    const c = (o, a, b) => [o[0] + a[0] + b[0], o[1] + a[1] + b[1], o[2] + a[2] + b[2]];
    const n = (a) => a.map((w) => -w);
    const k = [[u, v], [n(u), v], [n(u), n(v)], [u, n(v)]];
    for (let i = 0; i < 4; i++) {
      const [a1, b1] = k[i], [a2, b2] = k[(i + 1) % 4];
      B.quad(m, c(p, a1, b1), c(p, a2, b2), c(q, a2, b2), c(q, a1, b1), col);
    }
  };
  // a segmental-arched window: glass from y0 up to y1 and a shallow arch `rise` over that, a rowlock arch of darker
  // brick round its head, a stone sill, pale sash frames and a meeting rail
  const segWin = (e, u, y0, y1, w, rise = 0.3, sash = KT_SASH) => {
    const h = rise, R = (w * w / 4 + h * h) / (2 * h), cy = y1 + h - R, phi = Math.asin(Math.min(1, w / 2 / R)), n = 5;
    const arc = (k, r) => { const a = -phi * 1.12 + (k / n) * phi * 2.24; return [u + Math.sin(a) * r, cy + Math.cos(a) * r]; };
    face(e, u - w / 2, u + w / 2, y0, y1, 0.02, GLASS, B.glass);
    for (let k = 0; k < n; k++) {
      const a0 = -phi + (k / n) * phi * 2, a1 = -phi + ((k + 1) / n) * phi * 2;
      B.tri(B.glass, P(e, u, y1, 0.02), P(e, u + Math.sin(a0) * R, cy + Math.cos(a0) * R, 0.02), P(e, u + Math.sin(a1) * R, cy + Math.cos(a1) * R, 0.02), GLASS);
      const [p0u, p0y] = arc(k, R + 0.02), [p1u, p1y] = arc(k + 1, R + 0.02), [q0u, q0y] = arc(k, R + 0.3), [q1u, q1y] = arc(k + 1, R + 0.3);
      B.quad(B.brick, P(e, p0u, p0y, 0.035), P(e, p1u, p1y, 0.035), P(e, q1u, q1y, 0.035), P(e, q0u, q0y, 0.035), KT_ARCH);
    }
    T.ebox(e, u - w / 2 - 0.12, u + w / 2 + 0.12, y0 - 0.16, y0, 0, 0.14, KT_STONE);
    face(e, u - w / 2, u - w / 2 + 0.08, y0, y1, 0.04, sash);
    face(e, u + w / 2 - 0.08, u + w / 2, y0, y1, 0.04, sash);
    face(e, u - w / 2, u + w / 2, (y0 + y1) / 2 - 0.04, (y0 + y1) / 2 + 0.04, 0.04, sash);
    face(e, u - w / 2, u + w / 2, y1 - 0.06, y1, 0.04, sash);
  };
  // a wood-and-glass shopfront from u0 to u1 over a wall's ground y: bays of a panelled bulkhead, a big pane, a
  // transom of small lights and a sign band under a cornice, wood pilasters between, and a door in each bay, its own
  // colours per bay
  const shopfront = (e, u0, u1, y, k0 = 0) => {
    const n = Math.max(1, Math.round((u1 - u0) / 6)), bw = (u1 - u0) / n;
    for (let i = 0; i < n; i++) {
      const a = u0 + i * bw, b = a + bw, wood = KT_WOOD[(k0 + i) % KT_WOOD.length];
      const door = i % 2 ? a + 0.5 : b - 1.6; // the door at alternate ends, so pairs of shops share a pier
      T.ebox(e, a, a + 0.4, y, y + 4.3, 0, 0.22, wood);
      if (i === n - 1) T.ebox(e, b - 0.4, b, y, y + 4.3, 0, 0.22, wood);
      // the bulkhead and its panel, either side of the door
      for (const [p, q] of [[a + 0.4, door], [door + 1.1, b - (i === n - 1 ? 0.4 : 0)]]) {
        if (q - p < 0.3) continue;
        T.ebox(e, p, q, y, y + 0.75, 0, 0.12, wood);
        face(e, p + 0.15, q - 0.15, y + 0.15, y + 0.6, 0.13, KT_WOOD[(k0 + i + 2) % KT_WOOD.length]);
        face(e, p, q, y + 0.75, y + 3.1, 0.03, GLASS, B.glass);
        face(e, (p + q) / 2 - 0.04, (p + q) / 2 + 0.04, y + 0.75, y + 3.1, 0.06, wood);
      }
      // the door: glass over a wood panel, in a wood frame, a stone step
      face(e, door, door + 1.1, y + 1.0, y + 2.75, 0.02, GLASS, B.glass);
      face(e, door, door + 1.1, y, y + 1.0, 0.025, wood);
      T.ebox(e, door - 0.08, door, y, y + 3.1, 0, 0.1, wood);
      T.ebox(e, door + 1.1, door + 1.18, y, y + 3.1, 0, 0.1, wood);
      T.ebox(e, door - 0.1, door + 1.2, y - 0.3, y, 0, 0.45, KT_STONE);
      // the transom's small lights and the sign band under a moulded cornice
      face(e, a + 0.4, b, y + 3.25, y + 3.75, 0.03, GLASS, B.glass);
      T.ebox(e, a + 0.4, b, y + 3.1, y + 3.25, 0, 0.12, wood);
      for (let u = a + 1.2; u < b - 0.3; u += 0.8) face(e, u - 0.03, u + 0.03, y + 3.25, y + 3.75, 0.05, wood);
      T.ebox(e, a, b, y + 3.75, y + 4.35, 0, 0.16, wood);
      // The type sits on the wood above the transom lights, even
      // where the sidewalk climbs along the level shopfront.
      const [x, yy, z] = P(e, (a + b) / 2, y + 4.05, .16);
      B.signBands.push({ x, y: yy, z, nx: e.nx, nz: e.nz, width: bw - .7, height: .51 });
      T.ebox(e, a - 0.05, b + 0.05, y + 4.35, y + 4.5, 0, 0.3, wood);
    }
  };
  return { P, face, beam, segWin, shopfront };
}

// is (x, z) inside one of the survey's buildings other than `self` (the market's open sheds aside)?
function otherBuildingAt(x, z, self, open) {
  for (const b of REAL_BUILDINGS) {
    if (b === self || b === open || x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) continue;
    for (const p of b.polygons) if (polygonContains(p, x, z)) return true;
  }
  return false;
}

function kerrytown(B, T) {
  const K = ktTools(B, T), { face, beam, segWin, shopfront } = K;
  const out = [];
  // the street walls (shops along them) by the way they face: Fifth Ave east, Kingsley north, the market south,
  // Fourth Ave west
  const facing = (e, dx, dz) => e.nx * dx + e.nz * dz > 0.8;
  const market = surveyAt(168, -470)?.b;
  const building = ({ at, brick, floors, H, roof, shops, front }) => {
    const s = surveyAt(at[0], at[1]);
    if (!s) return null;
    const r = s.ring, g = groundOf(r) - 0.3, Y = (y) => g + y;
    const roofY = roof === 'gable' ? H : H - 0.9;
    B.prism(r, g - 2, Y(0.5), KT_BASE);
    // the walls: a stone base, then brick to the roof (a parapet's inner face over a flat roof), the roof itself
    B.prism(r, Y(roofY) - 0.05, Y(roofY), [0.25, 0.25, 0.27]);
    for (const e of edgesOf(r)) {
      face(e, 0, e.L, Y(0.5), Y(H), 0.012, brick, B.brick);
      if (roof !== 'gable') face(e, e.L, 0, Y(roofY), Y(H), -0.3, brick, B.brick);
      // the ground under this wall (the ground floor's doors and shopfronts stand on it)
      const gw = Math.min(groundHeight(e.ax, e.az), groundHeight(e.ax + e.tx * e.L, e.az + e.tz * e.L)) - 0.3;
      const lift = Math.min(Math.max(0, gw - g), floors[0][0] - 0.2);
      const street = shops.some(([dx, dz]) => facing(e, dx, dz));
      const back = !street && !front.some(([dx, dz]) => facing(e, dx, dz));
      // a party wall or one a metre from its neighbour gets no windows
      const free = (u) => !otherBuildingAt(e.ax + e.tx * u + e.nx * 1.2, e.az + e.tz * u + e.nz * 1.2, s.b, market);
      if (e.L < 2.6) continue;
      // the shopfronts, then each floor's windows
      if (street && e.L > 5.5 && free(e.L / 2)) shopfront(e, 0.6, e.L - 0.6, Y(lift + 0.15), Math.round(e.ax));
      if (!street && !back) {
        // Across the masonry between the arched heads and the next
        // storey's stone sills on Kingsley and Fourth.
        const bottom = floors[0][1] + lift + .6, top = floors[1][0] - .16;
        const [x, y, z] = K.P(e, e.L / 2, Y((bottom + top) / 2), .012);
        if (top - bottom > .24) B.signBands.push({ x, y, z, nx: e.nx, nz: e.nz,
          width: e.L - .6, height: Math.min(.54, top - bottom), light: brick === KT_BRICK.corner, continuous: true });
      }
      const pitch = back ? 4.2 : 2.9;
      const n = Math.max(1, Math.floor((e.L - 1.2) / pitch)), off = (e.L - n * pitch) / 2 + pitch / 2;
      for (let f = 0; f < floors.length; f++) {
        if (f === 0 && street && e.L > 5.5) continue;
        const [y0, y1, w] = floors[f];
        for (let k = 0; k < n; k++) {
          const u = off + k * pitch;
          if (!free(u)) continue;
          // the back's ground floor: every other window, a plain door at its middle
          if (f === 0 && back && k % 2) continue;
          segWin(e, u, Y(y0 + (f === 0 ? lift : 0)), Y(y1 + (f === 0 ? lift : 0)), w);
        }
      }
      // the stone base course and a stone belt course over the ground floor
      T.ebox(e, 0, e.L, Y(0.4), Y(0.6), 0, 0.06, KT_STONE);
      if (roof !== 'gable') {
        // a corbelled brick cornice: two stepped courses over a row of dentils, under a stone coping
        T.ebox(e, -0.05, e.L + 0.05, Y(H - 1.05), Y(H - 0.9), 0, 0.09, brick, B.brick);
        T.ebox(e, -0.1, e.L + 0.1, Y(H - 0.9), Y(H - 0.7), 0, 0.18, brick, B.brick);
        for (let u = 0.3; u < e.L - 0.2; u += 0.55) T.ebox(e, u - 0.12, u + 0.12, Y(H - 1.4), Y(H - 1.05), 0, 0.1, brick, B.brick);
        T.ebox(e, -0.1, e.L + 0.1, Y(H), Y(H + 0.15), -0.35, 0.1, KT_STONE);
      } else {
        T.ebox(e, -0.1, e.L + 0.1, Y(H - 0.35), Y(H), 0, 0.14, KT_STONE);
      }
    }
    return { s, r, g, Y, roofY };
  };

  // the corner building at Kingsley and Fifth
  const A = building({ at: [175, -556], brick: KT_BRICK.corner, H: 8.2, roof: 'gable', front: [[0, 1], [0, -1]],
    floors: [[1.0, 3.6, 1.5], [5.0, 7.0, 1.2]], shops: [[1, 0]] });
  if (A) {
    const { r, Y, s } = A;
    // its slate gable along Kingsley: the ridge between the middles of the two short walls, the eaves out over the
    // long ones, a brick gable end at each short wall (Fifth Ave's with a round window) under a stone rake
    const pts = []; for (let i = 0; i < r.length; i += 2) pts.push([r[i], r[i + 1]]);
    let i0 = 0, best = 0;
    for (let i = 0; i < pts.length; i++) { const j = (i + 1) % pts.length, L = Math.hypot(pts[j][0] - pts[i][0], pts[j][1] - pts[i][1]); if (L > best) { best = L; i0 = i; } }
    const c = (k) => pts[(i0 + k) % pts.length];
    const a0 = c(0), a1 = c(1), b1 = c(2), b0 = c(3);
    const mid = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    const m0 = mid(a0, b0), m1 = mid(a1, b1);
    const eaveY = Y(8.2), ridgeY = Y(12.6), o = 0.45;
    const away = (p, m, d) => { const dx = p[0] - m[0], dz = p[1] - m[1], l = Math.hypot(dx, dz); return [p[0] + (dx / l) * d, p[1] + (dz / l) * d]; };
    const ext = (p, q, d) => { const dx = p[0] - q[0], dz = p[1] - q[1], l = Math.hypot(dx, dz); return [p[0] + (dx / l) * d, p[1] + (dz / l) * d]; };
    // eave corners out by `o` from the walls and past the gable ends by 0.3
    const A0 = ext(away(a0, m0, o), a1, 0.3), A1 = ext(away(a1, m1, o), a0, 0.3), B0 = ext(away(b0, m0, o), b1, 0.3), B1 = ext(away(b1, m1, o), b0, 0.3);
    const R0 = ext(m0, m1, 0.3), R1 = ext(m1, m0, 0.3);
    const dropY = eaveY - o * (ridgeY - eaveY) / Math.hypot(a0[0] - m0[0], a0[1] - m0[1]);
    const v = (p, y) => [p[0], y, p[1]];
    B.quad(B.stone, v(A0, dropY), v(A1, dropY), v(R1, ridgeY), v(R0, ridgeY), SLATE);
    B.quad(B.stone, v(B1, dropY), v(B0, dropY), v(R0, ridgeY), v(R1, ridgeY), SLATE);
    // the fascia boards and the ridge's cap
    beam(v(A0, dropY - 0.1), v(A1, dropY - 0.1), 0.22, KT_STONE);
    beam(v(B0, dropY - 0.1), v(B1, dropY - 0.1), 0.22, KT_STONE);
    beam(v(R0, ridgeY + 0.05), v(R1, ridgeY + 0.05), 0.2, [0.2, 0.2, 0.22]);
    for (const [p, q, m] of [[a0, b0, m0], [a1, b1, m1]]) {
      B.tri(B.brick, v(p, eaveY), v(q, eaveY), v(m, ridgeY - 0.05), KT_BRICK.corner);
      beam(v(p, eaveY + 0.1), v(m, ridgeY + 0.15), 0.3, KT_STONE);
      beam(v(q, eaveY + 0.1), v(m, ridgeY + 0.15), 0.3, KT_STONE);
    }
    // a round window in the gable end on Fifth Ave (the short wall facing east)
    const gableEnd = edgesOf(r).find((e) => e.nx > 0.8);
    if (gableEnd) {
      const u = gableEnd.L / 2, cy = Y(10.0);
      for (let k = 0; k < 12; k++) {
        const t0 = (k / 12) * Math.PI * 2, t1 = ((k + 1) / 12) * Math.PI * 2;
        B.tri(B.glass, K.P(gableEnd, u, cy, 0.03), K.P(gableEnd, u + Math.cos(t0) * 0.75, cy + Math.sin(t0) * 0.75, 0.03), K.P(gableEnd, u + Math.cos(t1) * 0.75, cy + Math.sin(t1) * 0.75, 0.03), GLASS);
        B.quad(B.stone, K.P(gableEnd, u + Math.cos(t0) * 0.75, cy + Math.sin(t0) * 0.75, 0.05), K.P(gableEnd, u + Math.cos(t1) * 0.75, cy + Math.sin(t1) * 0.75, 0.05),
          K.P(gableEnd, u + Math.cos(t1) * 0.98, cy + Math.sin(t1) * 0.98, 0.05), K.P(gableEnd, u + Math.cos(t0) * 0.98, cy + Math.sin(t0) * 0.98, 0.05), KT_STONE);
      }
    }
    // two brick chimneys on the ridge
    for (const t of [0.25, 0.7]) {
      const x = m0[0] + (m1[0] - m0[0]) * t, z = m0[1] + (m1[1] - m0[1]) * t;
      B.box(x - 0.45, x + 0.45, ridgeY - 1.5, ridgeY + 1.3, z - 0.45, z + 0.45, KT_BRICK.corner);
      B.box(x - 0.55, x + 0.55, ridgeY + 1.3, ridgeY + 1.45, z - 0.55, z + 0.55, KT_STONE);
    }
    out.push({ s, maxY: ridgeY, decks: [] });
  }

  // the Fifth Ave building, south of the courtyard
  const C = building({ at: [175, -526], brick: KT_BRICK.fifth, H: 11.4, roof: 'flat', front: [[0, -1]],
    floors: [[1.0, 3.7, 1.5], [5.0, 7.1, 1.25], [8.3, 10.0, 1.25]], shops: [[1, 0], [0, 1]] });
  if (C) {
    const { r, Y, s, roofY } = C;
    // the Kerrytown Chime's belfry by Fifth Ave: four timber posts over a railed deck, a pyramid roof on them, a
    // finial, and its bells hung in the open
    const cx = 190.5, cz = -527, hw = 1.5, y0 = Y(roofY), y1 = y0 + 3.6;
    B.box(cx - hw - 0.2, cx + hw + 0.2, y0, y0 + 0.4, cz - hw - 0.2, cz + hw + 0.2, KT_TIMBER);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) beam([cx + sx * hw, y0 + 0.4, cz + sz * hw], [cx + sx * hw, y1, cz + sz * hw], 0.24, KT_TIMBER);
    for (const [p, q] of [[[-1, -1], [1, -1]], [[1, -1], [1, 1]], [[1, 1], [-1, 1]], [[-1, 1], [-1, -1]]]) {
      beam([cx + p[0] * hw, y0 + 1.3, cz + p[1] * hw], [cx + q[0] * hw, y0 + 1.3, cz + q[1] * hw], 0.12, KT_TIMBER);
      beam([cx + p[0] * hw, y1 - 0.1, cz + p[1] * hw], [cx + q[0] * hw, y1 - 0.1, cz + q[1] * hw], 0.2, KT_TIMBER);
      // a cross brace under each side's head
      beam([cx + p[0] * hw, y1 - 0.9, cz + p[1] * hw], [cx + (p[0] + q[0]) / 2 * hw, y1 - 0.1, cz + (p[1] + q[1]) / 2 * hw], 0.1, KT_TIMBER);
      beam([cx + q[0] * hw, y1 - 0.9, cz + q[1] * hw], [cx + (p[0] + q[0]) / 2 * hw, y1 - 0.1, cz + (p[1] + q[1]) / 2 * hw], 0.1, KT_TIMBER);
    }
    B.hip(cx - hw - 0.45, cx + hw + 0.45, cz - hw - 0.45, cz + hw + 0.45, y1, y1 + 2.2, [0.32, 0.5, 0.44]);
    beam([cx, y1 + 2.1, cz], [cx, y1 + 3.1, cz], 0.08, KT_GOLD);
    // the bells, smaller down the frame
    for (const [bx, bz, br] of [[-0.6, -0.5, 0.42], [0.55, -0.45, 0.36], [0, 0.55, 0.3], [-0.55, 0.5, 0.25], [0.6, 0.6, 0.22]]) {
      const top = y1 - 0.3, ring = [];
      for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; ring.push(cx + bx + Math.cos(a) * br, cz + bz + Math.sin(a) * br); }
      B.prism(ring, top - br * 1.6, top - br * 1.5, KT_BELL);
      for (let k = 0; k < 8; k++) {
        const j = (k + 1) % 8;
        B.quad(B.stone, [ring[k * 2], top - br * 1.5, ring[k * 2 + 1]], [ring[j * 2], top - br * 1.5, ring[j * 2 + 1]],
          [cx + bx + (ring[j * 2] - cx - bx) * 0.55, top, cz + bz + (ring[j * 2 + 1] - cz - bz) * 0.55],
          [cx + bx + (ring[k * 2] - cx - bx) * 0.55, top, cz + bz + (ring[k * 2 + 1] - cz - bz) * 0.55], KT_BELL);
      }
      beam([cx + bx, top, cz + bz], [cx + bx, y1 - 0.1, cz + bz], 0.05, [0.1, 0.1, 0.1]);
    }
    // rooftop units and a roof hatch, back from Fifth
    B.box(162, 165.5, Y(roofY), Y(roofY + 1.5), -531, -528.5, [0.6, 0.61, 0.61]);
    B.box(170, 172, Y(roofY), Y(roofY + 1.0), -523, -521, [0.55, 0.56, 0.56]);
    // its roof is the parapet's height; the belfry a solid of its own on it
    out.push({ s, maxY: Y(11.55), decks: [{ minX: cx - hw - 0.45, maxX: cx + hw + 0.45, minZ: cz - hw - 0.45, maxZ: cz + hw + 0.45,
      minY: y0, maxY: y1 + 2.2, keepsSurvey: true }] });
  }

  // the Fourth Ave building, by the market
  const D = building({ at: [130, -516], brick: KT_BRICK.fourth, H: 12.6, roof: 'flat', front: [[-1, 0]],
    floors: [[1.1, 3.9, 1.5], [5.4, 7.6, 1.3], [9.0, 11.0, 1.3]], shops: [[0, 1]] });
  if (D) {
    const { s, Y, r, roofY } = D;
    // its entrance on Fourth Ave: a door under a transom and a stone lintel
    const w = edgesOf(r).find((e) => e.nx < -0.8);
    if (w) {
      const u = w.L / 2;
      face(w, u - 0.9, u + 0.9, Y(0.5), Y(2.9), 0.02, GLASS, B.glass);
      face(w, u - 0.9, u + 0.9, Y(3.0), Y(3.6), 0.02, GLASS, B.glass);
      T.ebox(w, u - 1.05, u - 0.9, Y(0.5), Y(3.6), 0, 0.12, KT_WOOD[0]);
      T.ebox(w, u + 0.9, u + 1.05, Y(0.5), Y(3.6), 0, 0.12, KT_WOOD[0]);
      T.ebox(w, u - 0.9, u + 0.9, Y(2.9), Y(3.0), 0, 0.12, KT_WOOD[0]);
      T.ebox(w, u - 1.3, u + 1.3, Y(3.6), Y(3.95), 0, 0.2, KT_STONE);
      T.ebox(w, u - 1.4, u + 1.4, Y(0) - 0.3, Y(0.5), 0, 1.2, KT_STONE);
    }
    B.box(125, 128, Y(roofY), Y(roofY + 1.6), -520, -517.5, [0.6, 0.61, 0.61]);
    out.push({ s, maxY: Y(12.75), decks: [] });
  }

  // the loading-dock decks: wood on posts a metre up, a shed roof over them on posts, steps down at one end; solid to
  // walk into (a jump gets up on them), the posts left open
  const deck = (x0, x1, z0, z1, wallZ, gY, stepsAt, high = 0.95) => {
    const top = gY + high, out2 = wallZ < (z0 + z1) / 2 ? 1 : -1; // which way is away from the wall
    B.box(x0, x1, top - 0.12, top, z0, z1, KT_DECK);
    for (let x = x0; x < x1 + 0.01; x += 0.45) B.box(x - 0.01, x + 0.01, top, top + 0.005, z0, z1, KT_DECK_DARK);
    B.box(x0, x1, gY - 0.3, top - 0.12, out2 > 0 ? z1 - 0.08 : z0, out2 > 0 ? z1 : z0 + 0.08, KT_DECK_DARK);
    const outer = out2 > 0 ? z1 : z0, inner = out2 > 0 ? z0 : z1;
    const roofIn = gY + 4.75, roofOut = gY + 3.95;
    for (let x = x0 + 0.2; x <= x1 - 0.19; x += Math.max(2.5, (x1 - x0 - 0.4) / Math.round((x1 - x0 - 0.4) / 3))) {
      beam([x, gY - 0.3, outer - out2 * 0.15], [x, roofOut, outer - out2 * 0.15], 0.18, KT_DECK);
      // a railing between the posts
      beam([x, top + 0.95, outer - out2 * 0.15], [Math.min(x1 - 0.2, x + 3), top + 0.95, outer - out2 * 0.15], 0.07, KT_DECK);
    }
    // the shed roof: corrugated metal from the wall out past the posts
    B.quad(B.stone, [x0 - 0.3, roofIn, inner], [x1 + 0.3, roofIn, inner], [x1 + 0.3, roofOut - 0.1, outer + out2 * 0.5], [x0 - 0.3, roofOut - 0.1, outer + out2 * 0.5], [0.45, 0.47, 0.47]);
    beam([x0 - 0.3, roofOut - 0.1, outer + out2 * 0.5], [x1 + 0.3, roofOut - 0.1, outer + out2 * 0.5], 0.12, [0.38, 0.4, 0.4]);
    beam([x0, roofOut - 0.2, outer - out2 * 0.15], [x1, roofOut - 0.2, outer - out2 * 0.15], 0.2, KT_DECK);
    // the steps down at one end
    const sx = stepsAt < 0 ? x0 : x1, dir = stepsAt;
    for (let k = 0; k < 4; k++) {
      if (k * 0.24 >= high - 0.05) break;
      const y = gY + k * 0.24, d = (Math.ceil(high / 0.24) - k) * 0.3;
      const a = sx + dir * d, b = sx;
      B.box(Math.min(a, b), Math.max(a, b), y, y + 0.24, z0 + 0.2, z1 - 0.2, KT_DECK);
    }
    return { minX: x0, maxX: x1, minZ: z0, maxZ: z1, maxY: top, keepsSurvey: true };
  };
  const yAt = (x, z) => groundHeight(x, z) - 0.05;
  const level = (x0, x1, z) => Math.min(yAt(x0, z), yAt(x1, z));
  const byS = (q) => out.find((o) => o.s === q?.s);
  // in the courtyard: along the corner building's south wall and the Fifth Ave building's north wall (the alley on
  // the market side is the survey's parking lot, so none there)
  if (A) byS(A).decks.push(deck(165, 180, -546.3, -543.8, -546.6, level(165, 180, -545), -1));
  if (C) byS(C).decks.push(deck(164.2, 181.2, -539.6, -536.9, -536.5, level(164, 181, -538), 1));
  // colliders: each building's own strips, then its decks
  return out.map(({ s, maxY, decks }) => ({ s, maxY, colliders: [...strips(s.ring, maxY), ...decks] }));
}

// The Ann Arbor Farmers Market: long open sheds on the survey's outline of their roofs, each a gable along its own
// length on green steel trusses (a post each side, a tie, rafters to the ridge, a king post and braces) every 6 m or
// so, a pale standing-seam metal roof with its ridge cap, and the stalls' tables down both sides under the eaves, with
// produce crates on some. The north shed along the Kerrytown side, the long one along Detroit St and two short sheds
// off it, and the stub by Fifth Ave; laid out by hand on the outline (found by a point inside it). Open: only the posts
// stop anyone.
const MARKET_PAVERS = [0.56, 0.3, 0.24];
function farmersMarket(B, T) {
  const s = surveyAt(168, -470);
  if (!s) return null;
  const K = ktTools(B, T), { beam } = K;
  const g = groundOf(s.ring) - 0.2;
  // each shed: from a to b along its ridge, w wide
  const sheds = [
    { a: [115.5, -501.25], b: [184.5, -498.5], w: 8.6 },
    { a: [192.1, -501.6], b: [147.1, -442.1], w: 8.4 },
    { a: [144, -476], b: [172.5, -475.8], w: 8.6 },
    { a: [138, -452.25], b: [154.5, -452.1], w: 8.4 },
    { a: [191.75, -511.5], b: [191.75, -502.5], w: 8.5 }
  ];
  const ROOF_TOP = [0.72, 0.73, 0.71], ROOF_SEAM = [0.6, 0.61, 0.6], TABLE = [0.48, 0.35, 0.22], CLOTH = [[0.75, 0.2, 0.15], [0.2, 0.4, 0.6], [0.85, 0.8, 0.65]];
  const CROPS = [[0.85, 0.4, 0.1], [0.7, 0.12, 0.1], [0.4, 0.55, 0.15], [0.55, 0.3, 0.45], [0.9, 0.75, 0.2]];
  const colliders = [];
  let maxY = g;
  sheds.forEach(({ a, b, w }, si) => {
    const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz), tx = dx / L, tz = dz / L, nx = -tz, nz = tx;
    const at = (u, v, y) => [a[0] + tx * u + nx * v, y, a[1] + tz * u + nz * v];
    const gy = Math.min(groundHeight(...[a[0], a[1]]), groundHeight(b[0], b[1]), groundHeight((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)) - 0.15;
    const eave = gy + 3.5, ridge = gy + 5.6, hw = w / 2, o = 0.6;
    maxY = Math.max(maxY, ridge);
    // the floor: red brick pavers under the roof, out to its eaves, a hair over the ground at each corner (not the lawn
    // or the planting beds the yards put there, which stand LIFT.lawn up)
    const fl = (u, v) => { const p = at(u, v, 0); p[1] = groundHeight(p[0], p[2]) + LIFT.lawn + LIFT.over; return p; };
    B.quad(B.brick, fl(-0.4, -(hw + o)), fl(L + 0.4, -(hw + o)), fl(L + 0.4, hw + o), fl(-0.4, hw + o), MARKET_PAVERS);
    // the roof's two slopes, out past the posts, a seam every 0.6 m and the ridge's cap
    const ey = eave - (o * (ridge - eave)) / hw;
    for (const sg of [-1, 1]) {
      B.quad(B.stone, at(-0.4, sg * (hw + o), ey), at(L + 0.4, sg * (hw + o), ey), at(L + 0.4, 0, ridge), at(-0.4, 0, ridge), ROOF_TOP);
      // the underside, darker, a little below
      B.quad(B.stone, at(L + 0.4, sg * (hw + o), ey - 0.08), at(-0.4, sg * (hw + o), ey - 0.08), at(-0.4, 0, ridge - 0.08), at(L + 0.4, 0, ridge - 0.08), [0.36, 0.38, 0.36]);
      for (let u = 0.2; u < L + 0.3; u += 0.6) {
        B.quad(B.stone, at(u - 0.03, sg * (hw + o), ey + 0.025), at(u + 0.03, sg * (hw + o), ey + 0.025), at(u + 0.03, 0, ridge + 0.025), at(u - 0.03, 0, ridge + 0.025), ROOF_SEAM);
      }
      beam(at(-0.4, sg * (hw + o), ey - 0.04), at(L + 0.4, sg * (hw + o), ey - 0.04), 0.12, GREEN_STEEL);
    }
    beam(at(-0.45, 0, ridge + 0.04), at(L + 0.45, 0, ridge + 0.04), 0.22, ROOF_SEAM);
    // the trusses: a post each side, a tie across, rafters to the ridge, a king post, braces; purlins between them
    const n = Math.max(1, Math.round(L / 6)), step = L / n;
    for (let k = 0; k <= n; k++) {
      const u = k * step, pv = hw - 0.3;
      for (const sg of [-1, 1]) {
        beam(at(u, sg * pv, gy - 0.3), at(u, sg * pv, eave), 0.2, GREEN_STEEL);
        // a knee brace from the post to the tie
        beam(at(u, sg * pv, eave - 0.9), at(u, sg * (pv - 0.9), eave), 0.08, GREEN_STEEL);
        beam(at(u, sg * pv, eave), at(u, 0, ridge - 0.12), 0.14, GREEN_STEEL);
        beam(at(u, sg * pv * 0.5, eave), at(u, 0, ridge - 0.15), 0.07, GREEN_STEEL);
        const p = at(u, sg * pv, 0);
        colliders.push({ minX: p[0] - 0.15, maxX: p[0] + 0.15, minZ: p[2] - 0.15, maxZ: p[2] + 0.15, maxY: eave, keepsSurvey: true });
      }
      beam(at(u, -pv, eave), at(u, pv, eave), 0.12, GREEN_STEEL);
      beam(at(u, 0, eave), at(u, 0, ridge - 0.1), 0.08, GREEN_STEEL);
      if (k < n) {
        for (const v of [-pv, -pv * 0.5, 0, pv * 0.5, pv]) {
          const y = v === 0 ? ridge - 0.2 : eave + ((ridge - eave) * (1 - Math.abs(v) / pv)) - 0.12;
          beam(at(u, v, Math.abs(v) === pv ? eave : y), at(u + step, v, Math.abs(v) === pv ? eave : y), 0.08, GREEN_STEEL);
        }
        // the stalls in this bay, both sides: a table under a cloth, crates of produce on some
        for (const sg of [-1, 1]) {
          const c0 = u + 0.6, c1 = u + step - 0.6, v0 = sg * (pv - 2.0), v1 = sg * (pv - 1.0);
          const q = (uu, vv, yy) => at(uu, vv, yy);
          const box = (u0, u1, w0, w1, y0, y1, col) => {
            const A = q(u0, w0, y0), Bq = q(u1, w0, y0), C = q(u1, w1, y0), D = q(u0, w1, y0);
            const A2 = q(u0, w0, y1), B2 = q(u1, w0, y1), C2 = q(u1, w1, y1), D2 = q(u0, w1, y1);
            B.quad(B.stone, A2, B2, C2, D2, col);
            B.quad(B.stone, A, Bq, B2, A2, col); B.quad(B.stone, Bq, C, C2, B2, col);
            B.quad(B.stone, C, D, D2, C2, col); B.quad(B.stone, D, A, A2, D2, col);
          };
          const hash = (si * 31 + k * 7 + (sg > 0 ? 3 : 0)) % 10;
          if (hash === 9) continue; // an empty stall
          box(c0, c1, Math.min(v0, v1), Math.max(v0, v1), gy + 0.72, gy + 0.78, TABLE);
          box(c0 + 0.02, c1 - 0.02, Math.min(v0, v1) - 0.02, Math.max(v0, v1) + 0.02, gy + 0.3, gy + 0.72, CLOTH[hash % 3]);
          if (XBOX || TIER.name === 'phone' || hash % 3 === 0) continue; // (no produce on a phone or the Xbox)
          for (let cu = c0 + 0.3; cu < c1 - 0.5; cu += 0.75) {
            const crop = CROPS[(hash + Math.round(cu * 3)) % CROPS.length];
            box(cu, cu + 0.55, Math.min(v0, v1) + 0.15, Math.min(v0, v1) + 0.75, gy + 0.78, gy + 0.98, TABLE);
            box(cu + 0.04, cu + 0.51, Math.min(v0, v1) + 0.19, Math.min(v0, v1) + 0.71, gy + 0.98, gy + 1.05, crop);
          }
        }
      }
    }
  });
  return { s, maxY, colliders };
}

// The downtown library (Alden B. Dow's 1957 building, its 1974 and 1991 additions): tan brick and precast concrete,
// four floors over Library Lane in the main block and two in the front wing on Fifth Ave. Each floor a band of
// bronze-tinted windows in dark bronze frames between brick piers, a precast spandrel at each floor line, the corners
// left solid brick, a deep precast fascia at the top and the plant room set back on the roof. The front wing: a
// ribbon of tall windows on Fifth, its entrance a two-storey glass bay in bronze mullions under a thin flat canopy
// that reaches out over the walk on slim posts, a low limestone sign wall (no lettering) and a book drop.
const LIB_BRICK = [0.66, 0.54, 0.4];
const LIB_PRECAST = [0.78, 0.75, 0.68];
const LIB_BRONZE = [0.2, 0.15, 0.1];
const LIB_GLASS = [0.3, 0.27, 0.22];
const LIB_ROOF = [0.3, 0.3, 0.31];
// a band of windows along a wall between brick piers: floors [y0, y1] (over the ground y), a pier every `every` m,
// solid brick `end` m in from each corner; windows only where nothing stands a metre in front
function windowBands(B, T, K, e, Y, floors, { every = 3, pier = 0.55, end = 1.6, brick = LIB_BRICK, frame = LIB_BRONZE,
  glass = LIB_GLASS, spandrel = LIB_PRECAST, free = () => true, mullions = 1 } = {}) {
  const u0 = end, u1 = e.L - end;
  if (u1 - u0 < every) return;
  const n = Math.max(1, Math.round((u1 - u0) / every)), w = (u1 - u0) / n;
  for (const [y0, y1] of floors) {
    for (let k = 0; k < n; k++) {
      const a = u0 + k * w, b = a + w, mid = (a + b) / 2;
      if (!free(mid)) continue;
      K.face(e, a + pier / 2, b - pier / 2, Y(y0), Y(y1), 0.02, glass, B.glass);
      // the frame round it and its mullions
      T.ebox(e, a + pier / 2, b - pier / 2, Y(y0), Y(y0 + 0.08), 0, 0.08, frame);
      T.ebox(e, a + pier / 2, b - pier / 2, Y(y1 - 0.08), Y(y1), 0, 0.08, frame);
      for (let m = 1; m <= mullions; m++) {
        const u = a + pier / 2 + ((b - a - pier) * m) / (mullions + 1);
        T.ebox(e, u - 0.04, u + 0.04, Y(y0), Y(y1), 0, 0.08, frame);
      }
      // the brick pier at its left (and the last one's right), standing proud
      T.ebox(e, a - pier / 2, a + pier / 2, Y(y0 - 0.1), Y(y1 + 0.1), 0, 0.16, brick, B.brick);
      if (k === n - 1) T.ebox(e, b - pier / 2, b + pier / 2, Y(y0 - 0.1), Y(y1 + 0.1), 0, 0.16, brick, B.brick);
    }
    // the precast spandrel under the band
    T.ebox(e, u0 - pier, u1 + pier, Y(y0 - 0.75), Y(y0 - 0.1), 0, 0.2, spandrel);
  }
}

function districtLibrary(B, T) {
  const s = surveyAt(235, 160);
  if (!s) return null;
  const K = ktTools(B, T);
  const w = surveyAt(200, 160);
  const free = (self) => (e) => (u) => !otherBuildingAt(e.ax + e.tx * u + e.nx * 1.2, e.az + e.tz * u + e.nz * 1.2, self);
  // the main block: four floors
  const r = s.ring, g = groundOf(r) - 0.3, Y = (y) => g + y, H = Math.max(16, s.height - 0.5);
  B.prism(r, g - 2, Y(0.6), CONCRETE);
  B.prism(r, Y(H - 1.2) - 0.05, Y(H - 1.2), LIB_ROOF);
  for (const e of edgesOf(r)) {
    K.face(e, 0, e.L, Y(0.6), Y(H - 1.6), 0.01, LIB_BRICK, B.brick);
    if (e.L < 4) continue;
    windowBands(B, T, K, e, Y, [[1.3, 3.5], [5.0, 7.4], [8.8, 11.2], [12.4, 14.4]].filter(([, y1]) => y1 < H - 1.9), { free: free(s.b)(e), every: 3.2 });
    // the fascia: a deep precast band, its soffit and a thin coping; its back face over the roof
    T.ebox(e, -0.3, e.L + 0.3, Y(H - 1.6), Y(H), 0, 0.3, LIB_PRECAST);
    K.face(e, e.L, 0, Y(H - 1.2), Y(H), -0.25, LIB_PRECAST);
    T.ebox(e, -0.35, e.L + 0.35, Y(H), Y(H + 0.12), -0.3, 0.35, [0.62, 0.6, 0.55]);
    T.ebox(e, 0, e.L, Y(0.4), Y(0.6), 0, 0.08, LIB_PRECAST);
  }
  // the plant room and its louvres, set back on the roof, and two units
  const pr = scaleRing(r, 0.42);
  B.prism(pr, Y(H - 1.2), Y(H + 2.8), [0.58, 0.57, 0.54], LIB_ROOF);
  for (const e of edgesOf(pr)) for (let u = 0.6; u < e.L - 0.5; u += 0.35) K.face(e, u, u + 0.18, Y(H), Y(H + 2.2), 0.02, [0.36, 0.36, 0.35]);
  const out = [{ s, maxY: Y(H + 2.8) }];
  if (!w) return out;
  // the front wing on Fifth Ave: two floors
  const wr = w.ring, wg = groundOf(wr) - 0.3, WY = (y) => wg + y, wh = Math.max(8.4, w.height + 1.2);
  B.prism(wr, wg - 2, WY(0.5), CONCRETE);
  B.prism(wr, WY(wh - 1.1) - 0.05, WY(wh - 1.1), LIB_ROOF);
  const front = edgeFacing(wr, -1, 0), c = front.L / 2;
  for (const e of edgesOf(wr)) {
    K.face(e, 0, e.L, WY(0.5), WY(wh - 1.4), 0.01, LIB_BRICK, B.brick);
    T.ebox(e, -0.3, e.L + 0.3, WY(wh - 1.4), WY(wh), 0, 0.3, LIB_PRECAST);
    K.face(e, e.L, 0, WY(wh - 1.1), WY(wh), -0.25, LIB_PRECAST);
    T.ebox(e, -0.35, e.L + 0.35, WY(wh), WY(wh + 0.12), -0.3, 0.35, [0.62, 0.6, 0.55]);
    if (e.L < 4) continue;
    const f = free(w.b)(e);
    if (Math.abs(e.ax - front.ax) < 0.01 && Math.abs(e.az - front.az) < 0.01) {
      // tall windows down Fifth either side of the entrance, the upper floor's band over them
      const left = { ...e, L: c - 7 }, right = { ...e, ax: e.ax + e.tx * (c + 7), az: e.az + e.tz * (c + 7), L: e.L - c - 7 };
      for (const part of [left, right]) {
        windowBands(B, T, K, part, WY, [[0.9, 3.6]], { every: 2.6, end: 1.2, mullions: 0, free: () => true });
        windowBands(B, T, K, part, WY, [[4.6, 6.4]], { every: 2.6, end: 1.2, free: () => true });
      }
    } else {
      windowBands(B, T, K, e, WY, [[1.1, 3.4], [4.6, 6.4]], { every: 3.2, free: f });
    }
  }
  // the entrance: a two-storey glass bay standing out from the front between brick fins, bronze mullions and
  // transoms, the doors at its foot
  const e = front, bh = wh - 1.5;
  T.ebox(e, c - 6.4, c - 5.6, WY(0), WY(wh), 0, 2.2, LIB_BRICK, B.brick);
  T.ebox(e, c + 5.6, c + 6.4, WY(0), WY(wh), 0, 2.2, LIB_BRICK, B.brick);
  K.face(e, c - 5.6, c + 5.6, WY(0.4), WY(bh), 1.6, LIB_GLASS, B.glass);
  for (let u = c - 5.6; u <= c + 5.61; u += 1.4) T.ebox(e, u - 0.05, u + 0.05, WY(0.4), WY(bh), 1.6, 1.72, LIB_BRONZE);
  for (const y of [0.4, 3.0, 3.4, bh - 0.1]) T.ebox(e, c - 5.6, c + 5.6, WY(y), WY(y + 0.1), 1.6, 1.72, LIB_BRONZE);
  for (const du of [-2.1, -0.7, 0.7]) K.face(e, c + du + 0.05, c + du + 1.35, WY(0.45), WY(2.8), 1.73, [0.12, 0.1, 0.08]);
  T.ebox(e, c - 5.6, c + 5.6, WY(bh), WY(wh), 0, 1.75, LIB_PRECAST);
  // the canopy: a thin precast slab out over the walk on four slim posts
  T.ebox(e, c - 8, c + 8, WY(3.9), WY(4.25), 1.7, 6.5, LIB_PRECAST);
  for (const du of [-7.2, -2.4, 2.4, 7.2]) K.beam(K.P(e, c + du, WY(0), 6.0), K.P(e, c + du, WY(3.9), 6.0), 0.16, LIB_BRONZE);
  // a low limestone sign wall on the walk (no lettering) and the book drop beside the doors
  T.ebox(e, c - 13, c - 8.5, wg - 0.5, WY(1.3), 4.5, 5.1, [0.8, 0.77, 0.7]);
  T.ebox(e, c + 6.8, c + 7.6, WY(0.3), WY(1.4), 2.2, 2.9, [0.25, 0.28, 0.32]);
  const walls = strips(wr, WY(wh + 0.12));
  // the canopy's posts (the walk stays open under it)
  for (const du of [-7.2, -2.4, 2.4, 7.2]) {
    const p = K.P(e, c + du, 0, 6.0);
    walls.push({ minX: p[0] - 0.15, maxX: p[0] + 0.15, minZ: p[2] - 0.15, maxZ: p[2] + 0.15, maxY: WY(3.9), keepsSurvey: true });
  }
  const bay = [K.P(e, c - 6.4, 0, 0), K.P(e, c + 6.4, 0, 2.2)];
  walls.push({ minX: Math.min(bay[0][0], bay[1][0]), maxX: Math.max(bay[0][0], bay[1][0]), minZ: Math.min(bay[0][2], bay[1][2]),
    maxZ: Math.max(bay[0][2], bay[1][2]), maxY: WY(wh), keepsSurvey: true });
  out.push({ s: w, maxY: WY(wh + 0.12), colliders: walls });
  return out;
}

// (Lamp: re-clad since in a teal glass curtain wall, its grid of slim mullions and spandrel lines a floor apart, over the
// cream concrete base with its lobby glass and the deep cantilevered canopy over the entrance on William)
const TP_GLASS = [0.3, 0.55, 0.58];
const TP_MULL = [0.6, 0.64, 0.64];
// Continue the tower glazing through the lobby. Fit a whole number
// of panes between the piers, with the same seams in the reflected
// street, the lit rooms and the metalwork in front of the glass.
function plazaLobby(B, T, e, Y) {
  const inset = 1.5, length = e.L - 2 * inset, n = Math.round(length / 1.5);
  const along = Math.sign(Math.abs(e.tx) > Math.abs(e.tz) ? e.tx : e.tz);
  const u = k => inset + k * length / n;
  const P = (k, y) => [e.ax + e.tx * u(k) + e.nx * .055, y, e.az + e.tz * u(k) + e.nz * .055];
  const bottom = Y(.3), top = Y(3.8), frame = [.14, .16, .16];
  const glass = B.plaza;
  B.quad(glass, P(0, bottom), P(n, bottom), P(n, top), P(0, top), [.21, .35, .38]);
  for (const [k, y] of [[0, -1], [n, -1], [n, 0], [0, -1], [n, 0], [0, 0]])
    glass.windows.push(k * 1.5 * along, y * 3.05);

  const bar = (a, b, lo, hi, d = .118, color = frame) => T.ebox(e, a, b, lo, hi, .04, d, color);
  for (let k = 0; k <= n; k++) bar(u(k) - .042, u(k) + .042, bottom, top);
  bar(u(0), u(n), top - .074, top + .024, .145);
  bar(u(0), u(n), bottom - .07, bottom + .125, .155, SLATE);
  // The east shop and the William St entrance under the long canopy.
  // Fit the threshold to the sidewalk at each door on this sloping lot.
  const shop = e.nx > .96;
  if (!shop && e.nz < .96) return;
  const k = Math.round(n * (shop ? .36 : .5)), mid = u(k);
  const [x, , z] = P(k, 0), sill = groundHeight(x, z) + LIFT.slab;
  const head = Math.min(top - .23, sill + 2.31);
  if (head - sill < 1.98) return;
  bar(u(0), u(n), head, head + .088);
  bar(mid - 1.1, mid + 1.1, sill - .025, sill + .043, .18, TP_MULL);
  bar(mid - 1.06, mid + 1.06, sill + .045, sill + .27, .135, BRONZE);
  for (const side of [-1, 1]) {
    const jamb = mid + 1.06 * side;
    bar(jamb - .05, jamb + .05, sill, head, .14);
    const pull = mid + .145 * side;
    for (const y of [.82, 1.37])
      T.ebox(e, pull - .024, pull + .024, sill + y - .021, sill + y + .021, .054, .198, BRONZE);
    T.ebox(e, pull - .018, pull + .018, sill + .74, sill + 1.45, .18, .216, [.78, .63, .36]);
  }
  if (shop) {
    // The projecting lip carries two warm downlights over the threshold.
    bar(mid - 2.22, mid + 2.22, head + .09, head + .19, .88);
    bar(mid - 2.23, mid + 2.23, head + .15, head + .185, .89, BRONZE);
    for (const side of [-1, 1]) {
      const c = mid + side * .77;
      T.ebox(e, c - .1, c + .1, head + .081, head + .093, .49, .65, [1, .82, .57], B.lit);
    }
    B.signBands.push({ tenant: 'Jasmine', x: e.ax + e.tx * mid, z: e.az + e.tz * mid,
      y: Y(4.19), nx: e.nx, nz: e.nz, width: 4.16, height: .62, light: true });
  }
}

function towerPlaza(B, T) {
  const s = surveyAt(496, 182);
  if (!s) return null;
  const r = s.ring, g = groundOf(r) - 0.3, Y = (y) => g + y, h = s.height;
  B.prism(r, g - 2, Y(5), CONCRETE);
  // the curtain wall: the glass a hair inside the mullions, a spandrel line each floor
  B.prism(insetRing(r, 0.3), Y(5), Y(h - 1.2), [0.2, 0.25, 0.27]);
  // The room grid must follow the real mullions, including along the
  // walls running in reverse. One sheet per wall over the solid core.
  const panes = B.plaza = { pos: [], col: [], windows: [] };
  for (const e of edgesOf(r)) {
    const along = Math.sign(Math.abs(e.tx) > Math.abs(e.tz) ? e.tx : e.tz);
    const height = h - 6.2;
    const P = (x, y) => [e.ax + e.tx * x, Y(5 + y), e.az + e.tz * x];
    const a = [0, 0], b = [e.L, 0], c = [e.L, height], d = [0, height];
    B.quad(panes, P(...a), P(...b), P(...c), P(...d), TP_GLASS);
    for (const [x, y] of [a, b, c, a, c, d]) panes.windows.push(0.75 + x * along, y);
  }
  for (let y = 5 + 3.05; y < h - 1.5; y += 3.05) T.band(r, Y(y - 0.06), Y(y + 0.06), TP_MULL, 0.04);
  for (const e of edgesOf(r)) {
    for (let u = 0.75; u < e.L - 0.3; u += 1.5) T.ebox(e, u - 0.04, u + 0.04, Y(5), Y(h - 1.2), 0, 0.08, TP_MULL);
    if (e.L > 8) plazaLobby(B, T, e, Y);
  }
  T.band(r, Y(4.6), Y(5.1), CONCRETE, 0.4);
  T.walls(r, Y(h - 1.2), Y(h), CONCRETE);
  // the entrance canopy on the street (south) side: a deep slab out over the steps on square columns
  const e = edgeFacing(r, 0, 1);
  if (e) {
    const u0 = e.L * 0.2, u1 = e.L * 0.8;
    T.ebox(e, u0, u1, Y(3.9), Y(4.6), 0, 5.5, CONCRETE);
    for (const u of [u0 + 0.6, (u0 + u1) / 2, u1 - 0.6]) T.ebox(e, u - 0.3, u + 0.3, Y(0), Y(3.9), 4.6, 5.2, CONCRETE);
  }
  return { s, maxY: Y(h) };
}

// The Gandy Dancer: the 1886 Michigan Central depot, Richardsonian Romanesque in rough fieldstone with red sandstone
// arches and bands, under a broad hipped roof of red tile with deep eaves, its platform porch along the tracks (north)
// and a squat round tower with a cone roof on the street side. Laid out along its long wall (u) and across it (v,
// negative toward the tracks), from the survey's outline.
const FIELDSTONE = [[0.5, 0.46, 0.41], [0.44, 0.4, 0.37], [0.56, 0.5, 0.43], [0.4, 0.37, 0.35], [0.52, 0.44, 0.36]];
const SANDSTONE = [0.52, 0.27, 0.2];
const RED_TILE = [0.4, 0.19, 0.14];
const PORCH_WOOD = [0.3, 0.2, 0.14];
function gandyDancer(B, T) {
  const s = surveyAt(560, -840);
  if (!s) return null;
  const r = s.ring, g = groundOf(r) - 0.3, Y = (y) => g + y;
  // the long wall on the tracks' side sets the frame
  const e0 = edgeFacing(r, 0.44, -0.9);
  const tx = e0.tx * Math.sign(e0.tx || 1), tz = e0.tz * Math.sign(e0.tx || 1), nx = -tz, nz = tx;
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (let i = 0; i < r.length; i += 2) {
    const u = r[i] * tx + r[i + 1] * tz, v = r[i] * nx + r[i + 1] * nz;
    u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
  }
  // which way across is the tracks (north)
  const north = Math.sign(-nz) || 1;
  const P = (u, v, y) => [tx * u + nx * v, y, tz * u + nz * v];
  const rect = (a0, a1, b0, b1, y0, y1, col) => B.prism([...P(a0, b0, 0), ...P(a1, b0, 0), ...P(a1, b1, 0), ...P(a0, b1, 0)]
    .filter((_, i) => i % 3 !== 1), y0, y1, col);
  // an oriented hipped roof
  const hip = (a0, a1, b0, b1, y0, y1, col) => {
    const h = Math.min((b1 - b0) / 2, (a1 - a0) / 2), bc = (b0 + b1) / 2;
    const r0 = P(a0 + h, bc, y1), r1 = P(a1 - h, bc, y1);
    B.quad(B.stone, P(a0, b0, y0), r0, r1, P(a1, b0, y0), col);
    B.quad(B.stone, P(a1, b1, y0), r1, r0, P(a0, b1, y0), col);
    B.tri(B.stone, P(a0, b1, y0), r0, P(a0, b0, y0), col);
    B.tri(B.stone, P(a1, b0, y0), r1, P(a1, b1, y0), col);
  };

  B.prism(r, g - 2, Y(0.6), SANDSTONE);
  T.walls(r, Y(0.6), Y(5.6), FIELDSTONE[0]);
  // rough boulders standing a little proud of the walls, in a few tones (by a fixed hash, so it's the same each time)
  let seed = 7;
  const hash = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (const e of edgesOf(r)) {
    if (e.L < 1.5) continue;
    for (let y = 0.7; y < 5.2; y += 0.55) {
      for (let u = 0.2 + hash() * 0.5; u < e.L - 0.4; u += 0.6 + hash() * 0.7) {
        const w = 0.35 + hash() * 0.45, h = 0.3 + hash() * 0.22;
        T.ebox(e, u, Math.min(e.L - 0.1, u + w), Y(y), Y(y + h), 0, 0.04 + hash() * 0.05, FIELDSTONE[Math.floor(hash() * 5)]);
      }
    }
    // A narrow strip of fieldstone above the arches, below the
    // sandstone belt. The rock faces project by up to 9 cm.
    if (e.L > 3) B.signBands.push({ nx: e.nx, nz: e.nz,
      x: e.ax + e.tx * e.L / 2 + e.nx * .09, z: e.az + e.tz * e.L / 2 + e.nz * .09,
      y: Y(5), width: e.L - .6, height: .49, continuous: true });
    // tall round-arched windows and doors in red sandstone, a sandstone band at their sills and springing
    for (let u = 2; u < e.L - 1.6; u += 3.4) {
      T.earch(e, u, Y(0.9), Y(4.7), 2.2, 0.06, SANDSTONE, B.stone);
      T.earch(e, u, Y(1.1), Y(4.45), 1.6, 0.1, GLASS);
    }
    T.ebox(e, 0, e.L, Y(0.6), Y(0.95), 0, 0.12, SANDSTONE);
  }
  T.band(r, Y(5.3), Y(5.75), SANDSTONE, 0.18);
  // the broad red roofs with deep eaves: the depot's main hall, and the lower baggage wing at its east end
  const span = u1 - u0, split = u0 + span * 0.73, eave = 1.6;
  hip(u0 - eave, split + 0.5, v0 - eave, v1 + eave, Y(5.6), Y(13.2), RED_TILE);
  hip(split - 0.5, u1 + eave, v0 - eave * 0.8, v1 + eave * 0.8, Y(5.6), Y(10.6), RED_TILE);
  // a gabled dormer over the front door and two stone chimneys
  const vf = north < 0 ? v1 : v0, vb = north < 0 ? v0 : v1, out = north < 0 ? 1 : -1;
  const um = u0 + span * 0.42;
  rect(um - 3, um + 3, vf - out * 1.5, vf + out * 0.4, Y(5.6), Y(9.2), FIELDSTONE[2]);
  B.quad(B.stone, P(um - 3.4, vf + out * 0.6, Y(9.2)), P(um, vf + out * 0.6, Y(11.6)), P(um, vf - out * 5, Y(11.6)), P(um - 3.4, vf - out * 5, Y(9.2)), RED_TILE);
  B.quad(B.stone, P(um, vf + out * 0.6, Y(11.6)), P(um + 3.4, vf + out * 0.6, Y(9.2)), P(um + 3.4, vf - out * 5, Y(9.2)), P(um, vf - out * 5, Y(11.6)), RED_TILE);
  B.tri(B.stone, P(um - 3, vf + out * 0.42, Y(9.2)), P(um + 3, vf + out * 0.42, Y(9.2)), P(um, vf + out * 0.42, Y(11.2)), FIELDSTONE[2]);
  // its face: boulders like the walls below, a pair of arched windows in sandstone, a band at their sills
  const [dax, , daz] = P(um - 3, vf + out * 0.4, 0);
  const df = { ax: dax, az: daz, L: 6, tx, tz, nx: nx * out, nz: nz * out };
  for (let y = 5.8; y < 9; y += 0.55) {
    for (let u = 0.1 + hash() * 0.4; u < 5.6; u += 0.6 + hash() * 0.6) {
      T.ebox(df, u, Math.min(5.95, u + 0.35 + hash() * 0.4), Y(y), Y(y + 0.3 + hash() * 0.2), 0, 0.04 + hash() * 0.05, FIELDSTONE[Math.floor(hash() * 5)]);
    }
  }
  for (const u of [1.8, 4.2]) {
    T.earch(df, u, Y(6.3), Y(8.7), 1.6, 0.1, SANDSTONE, B.stone);
    T.earch(df, u, Y(6.45), Y(8.5), 1.1, 0.14, GLASS);
  }
  T.ebox(df, 0, 6, Y(6.1), Y(6.35), 0, 0.16, SANDSTONE);
  for (const uc of [u0 + span * 0.2, u0 + span * 0.6]) rect(uc - 0.7, uc + 0.7, -0.7 + (v0 + v1) / 2, 0.7 + (v0 + v1) / 2, Y(10), Y(15), FIELDSTONE[3]);
  // the round tower on the street side, its cone roof above the eaves
  const tu = u0 + span * 0.12, tv = vf + out * 1.2, tr = 2.8, tower = [];
  for (let k = 0; k < 14; k++) { const a = (k / 14) * Math.PI * 2; tower.push(...P(tu + Math.cos(a) * tr, tv + Math.sin(a) * tr, 0).filter((_, i) => i !== 1)); }
  B.prism(tower, g - 1, Y(9.5), FIELDSTONE[4]);
  B.prism(insetRing(tower, -0.2), Y(9.2), Y(9.7), SANDSTONE);
  const apex = P(tu, tv, Y(15.5));
  const ex = insetRing(tower, -0.5);
  for (let k = 0; k < 14; k++) {
    const j = (k + 1) % 14;
    B.tri(B.stone, [ex[k * 2], Y(9.7), ex[k * 2 + 1]], apex, [ex[j * 2], Y(9.7), ex[j * 2 + 1]], RED_TILE);
  }
  for (let k = 0; k < 14; k += 2) {
    const a = ((k + 0.5) / 14) * Math.PI * 2, c = P(tu + Math.cos(a) * (tr + 0.06), tv + Math.sin(a) * (tr + 0.06), 0);
    B.box(c[0] - 0.3, c[0] + 0.3, Y(6.4), Y(8.3), c[2] - 0.3, c[2] + 0.3, GLASS, B.glass);
  }
  // the platform porch along the tracks: a long low roof on timber posts
  const pv0 = vb, pv1 = vb - out * 4.2;
  const a = Math.min(pv0, pv1), b = Math.max(pv0, pv1);
  for (let u = u0 + 2; u < split; u += 4) rect(u - 0.13, u + 0.13, (north < 0 ? a + 0.2 : b - 0.46), (north < 0 ? a + 0.46 : b - 0.2), Y(0.3), Y(3.6), PORCH_WOOD);
  const lowV = north < 0 ? a : b;
  B.quad(B.stone, P(u0 + 0.5, lowV, Y(3.6)), P(split, lowV, Y(3.6)), P(split, vb, Y(4.6)), P(u0 + 0.5, vb, Y(4.6)), RED_TILE);
  B.quad(B.stone, P(u0 + 0.5, vb, Y(4.55)), P(split, vb, Y(4.55)), P(split, lowV, Y(3.55)), P(u0 + 0.5, lowV, Y(3.55)), PORCH_WOOD);
  return { s, maxY: Y(13.2) };
}

// The Amtrak station (1983), just west of the Gandy Dancer: one storey of variegated brown brick, the waiting room's
// floor-to-ceiling windows toward Depot St, a band of clerestory glass under a black metal roof that cantilevers out
// on deep eaves, and a long canopy along the platform on the tracks' side.
const DARK_FRAME = [0.12, 0.12, 0.13];
function amtrakStation(B, T, group) {
  const station = surveyAt(429, -903);
  if (!station) return null;
  return buildDepot(group, B, station, surveyAt(394, -934), {
    cityUniforms, seatAt, inShop, solidBox, wallColliders, polyCollider
  });
}

// Huron High School (1969) on Fuller Rd: the survey's one outline of its pods, spine and wings, three storeys of
// brown brick with ribbon windows following each wall at its own ground (the site falls toward the river), a concrete
// fascia standing proud of the roof, the taller gym block to the north, and a glass dome skylight on each round pod.
const HURON_BRICK = [[0.45, 0.28, 0.2], [0.4, 0.25, 0.18], [0.5, 0.32, 0.23]];
const HURON_CONCRETE = [0.66, 0.63, 0.58];
function huronHigh(B, T) {
  const s = surveyAt(3746, -205);
  if (!s) return null;
  const r = s.ring, n = r.length / 2;
  let low = Infinity, sum = 0;
  for (let i = 0; i < n; i++) { const h = groundHeight(r[i * 2], r[i * 2 + 1]); low = Math.min(low, h); sum += h; }
  const roof = sum / n + Math.min(12, Math.max(10, s.height)), top = roof + 0.5;
  B.prism(r, low - 2, roof, HURON_BRICK[0], ROOF);
  for (const e of edgesOf(r)) {
    const ge = groundHeight(e.ax + e.tx * e.L / 2 + e.nx * 2, e.az + e.tz * e.L / 2 + e.nz * 2) - 0.3;
    // a plinth of concrete where the wall meets the ground, the brick's courses in three tones
    T.ebox(e, 0, e.L, low - 1, ge + 0.6, 0, 0.05, HURON_CONCRETE);
    if (e.L > 6) for (let y = ge + 0.9, k = 0; y < roof - 1.6; y += 0.9, k++) T.ebox(e, 0, e.L, y, y + 0.12, 0, 0.02, HURON_BRICK[1 + (k % 2)]);
    // the ribbon windows, one band a storey, with their frames
    if (e.L > 2.4) {
      for (const [y0, y1] of [[1.1, 2.6], [4.7, 6.2], [8.3, 9.6]]) {
        if (ge + y1 > roof - 1.4) continue;
        T.ebox(e, 0.5, e.L - 0.5, ge + y0, ge + y1, 0.02, 0.07, GLASS, B.glass);
        T.ebox(e, 0.5, e.L - 0.5, ge + y0 - 0.25, ge + y0, 0.02, 0.2, HURON_CONCRETE);
        const count = Math.max(1, Math.round((e.L - 1) / 3.6));
        for (let k = 1; k < count; k++) { const u = 0.5 + (k * (e.L - 1)) / count; T.ebox(e, u - 0.08, u + 0.08, ge + y0, ge + y1, 0.02, 0.11, DARK_FRAME); }
      }
    }
    // the fascia: a deep concrete band standing proud of the wall and above the roof
    T.ebox(e, -0.3, e.L + 0.3, roof - 1.3, top, 0, 0.35, HURON_CONCRETE);
  }
  // the gym block to the north, a storey taller, blank brick with a band of clerestory glass under its fascia
  const gym = [3661, -366.5, 3698.5, -361.5, 3694.5, -293.3, 3649.8, -299];
  const gTop = roof + 4.5;
  B.prism(gym, roof - 0.5, gTop - 1.3, HURON_BRICK[1], ROOF);
  for (const e of edgesOf(gym)) {
    T.ebox(e, 1, e.L - 1, gTop - 2.9, gTop - 1.6, 0.02, 0.07, GLASS, B.glass);
    T.ebox(e, -0.3, e.L + 0.3, gTop - 1.3, gTop, 0, 0.35, HURON_CONCRETE);
  }
  B.prism(gym, gTop - 1.3, gTop - 1.25, ROOF);
  // a glass dome skylight on each round pod, on a concrete curb
  for (const [cx, cz, rad] of [[3664, -257, 6], [3802, -169, 8]]) {
    const ring = [], layers = 5;
    for (let k = 0; k < 16; k++) { const a = (k / 16) * Math.PI * 2; ring.push(cx + Math.cos(a) * rad, cz + Math.sin(a) * rad); }
    B.prism(scaleRing(ring, 1.12), roof, roof + 0.6, HURON_CONCRETE);
    for (let l = 0; l < layers; l++) {
      const a0 = (l / layers) * (Math.PI / 2), a1 = ((l + 1) / layers) * (Math.PI / 2);
      const ra = scaleRing(ring, Math.cos(a0)), rb = scaleRing(ring, Math.max(0.02, Math.cos(a1)));
      const ya = roof + 0.6 + Math.sin(a0) * rad * 0.45, yb = roof + 0.6 + Math.sin(a1) * rad * 0.45;
      for (let i = 0; i < 16; i++) {
        const j = (i + 1) % 16;
        B.quad(B.glass, [ra[i * 2], ya, ra[i * 2 + 1]], [ra[j * 2], ya, ra[j * 2 + 1]], [rb[j * 2], yb, rb[j * 2 + 1]], [rb[i * 2], yb, rb[i * 2 + 1]], GLASS);
      }
    }
    // the dome's ribs
    for (let i = 0; i < 16; i += 2) {
      const a = (i / 16) * Math.PI * 2;
      for (let l = 0; l < layers; l++) {
        const p0 = (l / layers) * (Math.PI / 2), p1 = ((l + 1) / layers) * (Math.PI / 2);
        const x0 = cx + Math.cos(a) * rad * Math.cos(p0), z0 = cz + Math.sin(a) * rad * Math.cos(p0);
        const x1 = cx + Math.cos(a) * rad * Math.cos(p1), z1 = cz + Math.sin(a) * rad * Math.cos(p1);
        const y0 = roof + 0.6 + Math.sin(p0) * rad * 0.45, y1 = roof + 0.6 + Math.sin(p1) * rad * 0.45;
        const ox = -Math.sin(a) * 0.07, oz = Math.cos(a) * 0.07;
        B.quad(B.stone, [x0 - ox, y0 + 0.04, z0 - oz], [x0 + ox, y0 + 0.04, z0 + oz], [x1 + ox, y1 + 0.04, z1 + oz], [x1 - ox, y1 + 0.04, z1 - oz], DARK_FRAME);
      }
    }
  }
  // rooftop units on the spine
  for (const [x, z] of [[3730, -225], [3752, -208], [3708, -238]]) B.box(x - 2.2, x + 2.2, roof, roof + 1.8, z - 1.5, z + 1.5, TIN);
  // the main doors on the spine's south side, under a flat concrete canopy on slim columns
  const e = edgeFacing(r, 0.6, 0.8), c = e.L / 2, ge = groundHeight(e.ax + e.tx * c + e.nx * 4, e.az + e.tz * c + e.nz * 4) - 0.3;
  T.ebox(e, c - 6, c + 6, ge, ge + 3, 0.02, 0.08, GLASS, B.glass);
  for (let u = c - 6; u <= c + 6.01; u += 2) T.ebox(e, u - 0.07, u + 0.07, ge, ge + 3, 0.02, 0.12, DARK_FRAME);
  T.ebox(e, c - 9, c + 9, ge + 3.4, ge + 4, 0, 5, HURON_CONCRETE);
  for (const du of [-8.4, -2.8, 2.8, 8.4]) T.ecolumn(e, c + du, ge - 0.3, ge + 3.4, 0.22, 4.4, HURON_CONCRETE);
  return { s, maxY: gTop };
}

// Atomic Object's Ann Arbor office: 123 N Ashley St, the Ashley Square building (1926, offices since; Duo Security's
// headquarters from 2014, Atomic Object's since 2025), on the south-west corner of Ashley and Ann, Ashley Terrace's
// ten storeys hard against its south wall. Modelled from the building's photo on atomicobject.com: cream brick to a
// flat roof about 12 m up, the parapet shaped over the south end (a low shoulder, a raking rise to a peak, a step and a
// raised flat block) with a corbelled dentil course under the coping; on Ashley three tall two-storey glass bays in
// black frames between broad brick piers (the middle one the recessed entrance, the north one the cafe's wide front),
// then two storeys of punched windows: wide four-light windows on the ground floor, squarer ones above. No sign on the
// front (the photo shows none). The Ann St and back walls carry on the same windows, as no photo shows them.
const AO_BRICK = [0.7, 0.66, 0.57];
const AO_PIER = [0.68, 0.64, 0.55];
const AO_TRIM = [0.75, 0.72, 0.64];
const AO_BASE = [0.46, 0.45, 0.42];
const AO_FRAME = [0.11, 0.1, 0.09];
const AO_ROOF = [0.32, 0.32, 0.33];
// a wall from a to b, its normal turned toward (ox, oz)
function wallFrame(ax, az, bx, bz, ox, oz) {
  const L = Math.hypot(bx - ax, bz - az), tx = (bx - ax) / L, tz = (bz - az) / L;
  let nx = -tz, nz = tx;
  if (nx * ox + nz * oz < 0) { nx = -nx; nz = -nz; }
  return { ax, az, L, tx, tz, nx, nz };
}
function atomicObject(B, T) {
  const s = surveyAt(-134, -280);
  if (!s) return null;
  const r = s.ring, g = groundOf(r) - 0.3, Y = (y) => g + y;
  const H = 9.6; // the wings' parapet; the centre's gable rises 2.3 m over it
  const R = H - 0.9; // the roof, behind the parapet
  // the brick (its courses and joints drawn by brickMaterial) is its own mesh: a skin over the walls, and the piers,
  // parapets and gable face made of it
  const brickOf = (col) => (col === AO_BRICK || col === AO_PIER ? B.brick : B.stone);
  B.prism(r, g - 2, Y(0.45), AO_BASE);
  T.walls(r, Y(0.45), Y(R), AO_BRICK, AO_ROOF);
  for (const e of edgesOf(r)) T.ebox(e, 0, e.L, Y(0.45), Y(R), 0, 0.012, AO_BRICK, B.brick);
  // the parapet and its coping round the roof (Ashley's shaped front has its own), and rooftop units back from the street
  for (const e of edgesOf(r)) {
    T.ebox(e, 0, e.L, Y(R), Y(H), -0.3, 0.012, AO_BRICK, B.brick);
    if (e.nx < 0.9) T.ebox(e, -0.06, e.L + 0.06, Y(H), Y(H + 0.16), -0.36, 0.08, AO_TRIM);
  }
  B.box(-142, -138, Y(R), Y(R + 1.8), -282, -278.5, [0.62, 0.63, 0.63]);
  B.box(-136, -133, Y(R), Y(R + 1.5), -266, -263.5, [0.62, 0.63, 0.63]);
  B.box(-152, -149.5, Y(R), Y(R + 1.1), -263, -260, [0.55, 0.56, 0.56]);

  // a flat shape on a wall: points [u, y] over the ground, between d0 and d1 out from it
  const slab = (e, pts, d0, d1, col, m = brickOf(col)) => {
    const P = (u, y, d) => [e.ax + e.tx * u + e.nx * d, g + y, e.az + e.tz * u + e.nz * d];
    const v = pts.map(([u, y]) => new THREE.Vector2(u, y));
    for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(v, [])) {
      B.tri(m, P(v[i].x, v[i].y, d1), P(v[j].x, v[j].y, d1), P(v[k].x, v[k].y, d1), col);
      B.tri(m, P(v[k].x, v[k].y, d0), P(v[j].x, v[j].y, d0), P(v[i].x, v[i].y, d0), col);
    }
    for (let i = 0; i < v.length; i++) {
      const a = v[i], b = v[(i + 1) % v.length];
      B.quad(m, P(a.x, a.y, d0), P(b.x, b.y, d0), P(b.x, b.y, d1), P(a.x, a.y, d1), col);
    }
  };
  const box = (e, u0, u1, y0, y1, d0, d1, col, m = brickOf(col)) => T.ebox(e, u0, u1, Y(y0), Y(y1), d0, d1, col, m);
  // a window in black frames: glass set in by `inset`, `cols` lights across and transoms at `bars` (heights over y0)
  // Set back in the brick: a brick reveal round it standing 0.2 m proud of the wall (the wall can't be cut, so the
  // window's depth is made by the reveal), the reflective glass at the back, slim dark frames and bars over it, and
  // `blinds` (the share of its height from the top) drawn just behind the glass as pale blinds half let down
  const win = (e, u0, u1, y0, y1, { cols = 1, bars = [], d = 0, inset = 0.2, f = 0.06, blinds = 0, reveal = true } = {}) => {
    if (reveal) {
      const r = 0.14;
      box(e, u0 - f - r, u1 + f + r, y1 + f, y1 + f + r, d, d + inset, AO_BRICK);
      box(e, u0 - f - r, u0 - f, y0 - f, y1 + f, d, d + inset, AO_BRICK);
      box(e, u1 + f, u1 + f + r, y0 - f, y1 + f, d, d + inset, AO_BRICK);
    }
    box(e, u0, u1, y0, y1, d + 0.01, d + 0.03, [0.42, 0.47, 0.52], B.aoGlass);
    if (blinds > 0) box(e, u0, u1, y1 - (y1 - y0) * blinds, y1, d + 0.03, d + 0.035, [0.82, 0.82, 0.8]);
    const fd = d + 0.03, fo = d + 0.075;
    box(e, u0 - f, u1 + f, y0 - f, y0, fd, fo, AO_FRAME);
    box(e, u0 - f, u1 + f, y1, y1 + f, fd, fo, AO_FRAME);
    box(e, u0 - f, u0, y0, y1, fd, fo, AO_FRAME);
    box(e, u1, u1 + f, y0, y1, fd, fo, AO_FRAME);
    for (let k = 1; k < cols; k++) { const u = u0 + ((u1 - u0) * k) / cols; box(e, u - 0.03, u + 0.03, y0, y1, fd, fo, AO_FRAME); }
    for (const b of bars) box(e, u0, u1, y0 + b - 0.03, y0 + b + 0.03, fd, fo, AO_FRAME);
  };
  // the corbelled dentils under a coping, from (u0, y0) to (u1, y1)
  const dentils = (e, u0, y0, u1, y1, d = 0) => {
    const n = Math.max(1, Math.round(Math.hypot(u1 - u0, y1 - y0) / 0.42));
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n, u = u0 + (u1 - u0) * t, y = y0 + (y1 - y0) * t;
      box(e, u - 0.1, u + 0.1, y - 0.42, y - 0.24, d, d + 0.1, AO_TRIM);
    }
    // a plain course over them
    slab(e, [[u0, y0 - 0.24], [u1, y1 - 0.24], [u1, y1 - 0.12], [u0, y0 - 0.12]], d, d + 0.06, AO_PIER);
  };

  // bays of a wide four-light window below and a squarer one above, brick pilasters between (the Ann St side)
  const bays = (e, from, to, every) => {
    const n = Math.max(1, Math.floor((to - from) / every)), w = (to - from) / n;
    for (let k = 0; k < n; k++) {
      const u0 = from + k * w, u1 = u0 + w;
      if (k > 0) box(e, u0 - 0.3, u0 + 0.3, 0.45, H - 0.6, 0, 0.12, AO_PIER);
      win(e, u0 + 0.5, u1 - 0.5, 0.75, 3.55, { cols: 4 });
      box(e, u0 + 0.35, u1 - 0.35, 0.55, 0.75, 0, 0.16, AO_TRIM);
      const c = (u0 + u1) / 2;
      win(e, c - 0.85, c + 0.85, 5.3, 7.4, { bars: [1.45] });
      box(e, c - 1, c + 1, 5.12, 5.3, 0, 0.14, AO_TRIM);
      // a soldier course over each upper window
      box(e, c - 1.05, c + 1.05, 7.5, 7.75, 0, 0.06, AO_PIER);
    }
    // the floor line between the storeys
    box(e, from, to, 4.3, 4.5, 0, 0.08, AO_PIER);
  };
  // Ashley St (east), south to north: u 0 at the corner by Ashley Terrace. As the street view shows it: a plain wing of
  // two bays by the tower; the raised centre (a glass bay, the recessed entrance and a glass bay between broad brick
  // piers under a stone band, the parapet stepping up into a low gable with dentils and stone accents); and the long,
  // lower north wing of wide ground-floor windows with small ones above
  const E = wallFrame(-121, -254, -119.5, -294.5, 1, 0), LE = E.L;
  box(E, 0, LE, 0, 0.45, 0, 0.08, AO_BASE);
  const P0 = 7.6, P1 = 22.9, PC = (P0 + P1) / 2, G0 = PC - 5.9, G1 = PC + 5.9;
  // the raised gable over the centre: a step at each end, a shoulder, a step, and the rake up to the middle
  const gable = [[G0, H], [G0, H + 0.6], [G0 + 1.3, H + 0.6], [G0 + 1.3, H + 0.85], [PC, H + 2.3], [G1 - 1.3, H + 0.85], [G1 - 1.3, H + 0.6], [G1, H + 0.6], [G1, H]];
  slab(E, gable, -0.35, 0.05, AO_BRICK);
  const cope = (u0, y0, u1, y1) => {
    const a = Math.atan2(y1 - y0, u1 - u0), oy = 0.16 / Math.cos(a);
    slab(E, [[u0 - 0.06, y0], [u1 + 0.06, y1], [u1 + 0.06, y1 + oy], [u0 - 0.06, y0 + oy]], -0.42, 0.1, AO_TRIM);
  };
  cope(0, H, G0, H); cope(G0, H + 0.6, G0 + 1.3, H + 0.6); cope(G0 + 1.3, H + 0.85, PC, H + 2.3);
  cope(PC, H + 2.3, G1 - 1.3, H + 0.85); cope(G1 - 1.3, H + 0.6, G1, H + 0.6); cope(G1, H, LE, H);
  for (const [u, y0, y1] of [[G0, H, H + 0.76], [G0 + 1.3, H + 0.6, H + 1.01], [G1 - 1.3, H + 0.6, H + 1.01], [G1, H, H + 0.76]]) box(E, u - 0.1, u + 0.1, y0, y1, -0.42, 0.1, AO_TRIM);
  dentils(E, 0.2, H, G0 - 0.15, H, 0.02);
  dentils(E, G0 + 0.1, H + 0.6, G0 + 1.2, H + 0.6, 0.02);
  dentils(E, G0 + 1.4, H + 0.87, PC - 0.05, H + 2.26, 0.02);
  dentils(E, PC + 0.05, H + 2.26, G1 - 1.4, H + 0.87, 0.02);
  dentils(E, G1 - 1.2, H + 0.6, G1 - 0.1, H + 0.6, 0.02);
  dentils(E, G1 + 0.15, H, LE - 0.2, H, 0.02);

  // the centre: broad brick piers, the two glass bays set in between them and the entrance set further back
  const PIER = 0.55, TOP = 7.2;
  for (const [u0, u1] of [[P0, 9.3], [12.7, 13.9], [17.3, 18.5], [21.9, P1]]) {
    box(E, u0, u1, 0, TOP, 0, PIER, AO_PIER);
    box(E, u0 - 0.05, u1 + 0.05, 0, 0.45, 0, PIER + 0.05, AO_BASE);
  }
  // the stone band over them, and the brick of the gable's face above it with a thin stone line and stone squares
  box(E, P0, P1, TOP, TOP + 0.35, 0, PIER + 0.08, AO_TRIM);
  box(E, P0, P1, TOP + 0.35, H, 0, 0.3, AO_BRICK);
  box(E, G0 + 0.6, G1 - 0.6, H - 0.75, H - 0.65, 0.3, 0.36, AO_TRIM);
  for (const u of [P0 + 1.5, P0 + 3.4, P1 - 3.4, P1 - 1.5]) box(E, u - 0.16, u + 0.16, TOP + 1.0, TOP + 1.32, 0.3, 0.37, AO_TRIM);
  win(E, 9.3, 12.7, 0.15, TOP, { cols: 3, bars: [2.4, 4.75], d: 0.32, reveal: false });
  win(E, 18.5, 21.9, 0.15, TOP, { cols: 3, bars: [2.4, 4.75], d: 0.32, reveal: false });
  win(E, 14.0, 17.2, 0.05, TOP - 0.25, { cols: 3, bars: [2.6, 4.9], d: 0.05, reveal: false });
  // the entrance's deep reveal: its soffit and the door in the middle light
  box(E, 13.9, 17.3, TOP - 0.25, TOP, 0, PIER, AO_PIER);
  box(E, PC - 0.55, PC - 0.47, 0.05, 2.6, 0.03, 0.16, AO_FRAME);
  box(E, PC + 0.47, PC + 0.55, 0.05, 2.6, 0.03, 0.16, AO_FRAME);
  box(E, PC - 0.55, PC + 0.55, 2.52, 2.6, 0.03, 0.16, AO_FRAME);
  // lamps on the piers either side of the entrance
  for (const u of [13.3, 17.9]) box(E, u - 0.08, u + 0.08, 2.6, 3.1, PIER, PIER + 0.14, [0.62, 0.63, 0.64]);

  // how far the sidewalk in front of u stands over the building's base (Ashley climbs to the north), so the ground-floor
  // windows sit their height over it rather than sunk in it
  const lift = (u) => Math.max(0, groundHeight(E.ax + E.tx * u + E.nx * 1.5, E.az + E.tz * u + E.nz * 1.5) + 0.15 - g);
  // the south wing by the tower: two bays, a wide four-light window on each floor, stone squares between them
  box(E, 0, 0.6, 0.45, H, 0, 0.14, AO_PIER);
  for (let k = 0; k < 2; k++) {
    const u0 = 0.6 + k * 3.5, u1 = u0 + 3.5, c = (u0 + u1) / 2;
    const l = lift(c);
    win(E, u0 + 0.3, u1 - 0.3, l + 0.6, l + 2.6, { cols: 4, blinds: 0.35 });
    box(E, u0 + 0.2, u1 - 0.2, l + 0.42, l + 0.6, 0, 0.16, AO_TRIM);
    win(E, u0 + 0.3, u1 - 0.3, 4.4, 6.9, { cols: 4, bars: [0.6] });
    box(E, u0 + 0.2, u1 - 0.2, 4.22, 4.4, 0, 0.16, AO_TRIM);
    box(E, c - 0.25, c + 0.25, 3.35, 3.75, 0, 0.06, AO_TRIM);
  }
  // the north wing: bays of a wide ground-floor window and two small windows above, stone squares under the parapet
  const nb = Math.max(1, Math.floor((LE - 0.7 - P1) / 4.4)), nw = (LE - 0.7 - P1) / nb;
  for (let k = 0; k < nb; k++) {
    const u0 = P1 + k * nw, u1 = u0 + nw, c = (u0 + u1) / 2;
    const l = lift(c);
    win(E, u0 + 0.35, u1 - 0.35, l + 0.4, l + 2.7, { cols: 4, blinds: 0.55 });
    box(E, u0 + 0.25, u1 - 0.25, l + 0.26, l + 0.4, 0, 0.16, AO_TRIM);
    for (const du of [-1, 1]) {
      win(E, c + du - 0.55, c + du + 0.55, l + 3.6, l + 5.3, { bars: [0.85] });
      box(E, c + du - 0.68, c + du + 0.68, l + 3.44, l + 3.6, 0, 0.14, AO_TRIM);
    }
    box(E, c - 0.14, c + 0.14, 7.2, 7.48, 0, 0.06, AO_TRIM);
  }
  box(E, LE - 0.7, LE, 0.45, H, 0, 0.14, AO_PIER);

  // Ann St (north), west to east, its corner pier meeting Ashley's
  const N = wallFrame(-148.5, -295.5, -119.5, -294.5, 0, -1);
  box(N, 0, N.L, 0, 0.45, 0, 0.08, AO_BASE);
  bays(N, 0.8, N.L - 0.8, 4.4);
  box(N, 0, 0.6, 0.45, H, 0, 0.14, AO_PIER);
  box(N, N.L - 0.6, N.L, 0.45, H, 0, 0.14, AO_PIER);
  dentils(N, 0.2, H, N.L - 0.2, H, 0.02);
  // the back walls: plain brick with the upper windows only
  for (const [ax, az, bx, bz, ox, oz] of [[-145, -267, -144, -285, -1, 0], [-161.5, -255.5, -161, -268, -1, 0], [-161, -268, -145, -267, 0, -1], [-149, -285, -148.5, -295.5, -1, 0]]) {
    const e = wallFrame(ax, az, bx, bz, ox, oz);
    for (let u = 2.2; u < e.L - 2; u += 4.4) win(e, u - 0.85, u + 0.85, 5.3, 7.4, { bars: [1.45] });
  }
  return { s, maxY: Y(H + 2.4) };
}

// Nickels Arcade (326-330 S State St, Herman Pipp, 1915-18; National Register 1987): a three-storey block with a
// 261 ft skylit gallery through it from State St to Maynard St. As Wikipedia and SAH Archipedia describe it: on State a
// three-bay front in buff glazed terra cotta, the middle bay the open portico (here its tall round arch between giant
// pilasters, shop and office windows in the flanking bays); on Maynard a plainer front of yellow brick with terra cotta
// trim; inside, a gable skylight of metal-framed wire-glass panels over the passage, shopfronts two storeys high (with
// a mezzanine) down both sides with office windows above, the gallery split into three by segmental arches (the State
// St third carrying on the front's terra cotta, the Maynard one a vestibule), and a floor of square red tiles in black
// borders. No shop names: the shopfronts are plain. Walkable: its colliders are the two shop ranges either side of the
// passage, the arches' piers and the roof over the gallery, so you can walk it end to end.
const NA_TERRA = [0.86, 0.8, 0.66];
const NA_TERRA_DARK = [0.74, 0.68, 0.55];
const NA_BRICK = [0.8, 0.67, 0.43];
const NA_PLASTER = [0.82, 0.78, 0.69];
const NA_WOOD = [0.16, 0.2, 0.17];
const NA_IRON = [0.13, 0.14, 0.14];
const NA_TILE = [0.52, 0.18, 0.13];
const NA_JOINT = [0.05, 0.05, 0.05];
const NA_SHOP = [0.42, 0.34, 0.24];
const NA_OFFICE = [0.3, 0.33, 0.36];
function nickelsArcade(B, T) {
  const s = surveyAt(576, 140.25);
  if (!s) return null;
  // u along the passage from Maynard (west, u 0) to State (east, u L); v across it, south positive
  const F = wallFrame(535.5, 141, 616.25, 139.75, 0, 1), L = F.L;
  const HW = 10.1, PW = 2.4; // the block's half width, the passage's (between the shopfronts' walls)
  const P = (u, v) => [F.ax + F.tx * u + F.nx * v, F.az + F.tz * u + F.nz * v];
  const gAt = (u, v = 0) => groundHeight(...P(u, v));
  const gW = gAt(-1.5), gE = gAt(L + 1.5);
  let gMin = Math.min(gW, gE);
  for (let u = 0; u <= L; u += 4) for (const v of [-HW, 0, HW]) gMin = Math.min(gMin, gAt(u, v));
  // the floors are level from the higher street; the shopfronts and fronts come down to the ground in front of them
  const gT = Math.max(gW, gE), H = (y) => gT + y;
  // (over the city's paved slab, which is drawn 0.16 m over the ground: ground-lifts.js)
  const floorAt = (u) => gAt(Math.max(0, Math.min(L, u))) + LIFT.lawn + 0.03;
  const bx = (u0, u1, y0, y1, v0, v1, col, m = B.stone) => T.ebox(F, u0, u1, y0, y1, v0, v1, col, m);
  const W3 = (u, y, v) => { const [x, z] = P(u, v); return [x, y, z]; };
  const ROOF_Y = 10.6, EAVE = 10.6, RIDGE = 12.0, TOP = 12.4;

  // the two ranges either side of the passage, the roof over them, parapets round the outside
  for (const sg of [-1, 1]) {
    bx(0, L, gMin - 1, H(ROOF_Y), sg * PW, sg * HW, NA_PLASTER);
    bx(0, L, H(ROOF_Y), H(ROOF_Y + 0.05), sg * PW, sg * HW, ROOF);
    bx(0, L, H(ROOF_Y), H(TOP - 0.9), sg * (HW - 0.3), sg * HW, NA_PLASTER);
    // the skylight's curb along the passage
    bx(0, L, H(ROOF_Y - 0.1), H(ROOF_Y + 0.3), sg * PW, sg * (PW + 0.35), NA_TERRA_DARK);
    // rooftop units back from the streets
    bx(30 + sg * 12, 34 + sg * 12, H(ROOF_Y), H(ROOF_Y + 1.4), sg * 5.5, sg * 8, [0.6, 0.61, 0.61]);
  }

  // the floor: red square tiles set in black, a row every 0.6 m following the ground (and a little out of each end)
  const TL = 0.6, TN = 8, tw = (2 * PW) / TN;
  const flat = (ua, ub, va, vb, yy, col) => B.quad(B.stone, W3(ua, yy, va), W3(ua, yy, vb), W3(ub, yy, vb), W3(ub, yy, va), col);
  for (let u = -0.6; u < L + 0.6; u += TL) {
    const y = floorAt(u + TL / 2);
    flat(u, u + TL, -PW, PW, y, NA_JOINT);
    for (let k = 0; k < TN; k++) flat(u + 0.035, u + TL - 0.035, -PW + k * tw + 0.035, -PW + (k + 1) * tw - 0.035, y + 0.012, NA_TILE);
  }

  // a box between two points in the (v, y) plane at u, w along u, t thick (a rafter or a bar)
  const beam = (u, va, ya, vb, yb, w, t, col) => {
    const dv = vb - va, dy = yb - ya, l = Math.hypot(dv, dy) || 1, ov = (-dy / l) * t, oy = (dv / l) * t;
    const c = [[va, ya], [vb, yb], [vb - ov, yb - oy], [va - ov, ya - oy]];
    const p = (k, du) => W3(u + du, c[k][1], c[k][0]);
    for (let k = 0; k < 4; k++) { const j = (k + 1) % 4; B.quad(B.stone, p(k, -w / 2), p(j, -w / 2), p(j, w / 2), p(k, w / 2), col); }
    B.quad(B.stone, p(0, -w / 2), p(3, -w / 2), p(2, -w / 2), p(1, -w / 2), col);
    B.quad(B.stone, p(0, w / 2), p(1, w / 2), p(2, w / 2), p(3, w / 2), col);
  };
  // the gable skylight: wire glass between iron rafters every 1.5 m, glazing bars, purlins, the ridge and eave bars
  const n = Math.round(L / 1.5), du = L / n;
  for (let k = 0; k < n; k++) {
    const u0 = k * du, u1 = u0 + du;
    for (const sg of [-1, 1]) {
      B.quad(B.skylight, W3(u0, H(EAVE), sg * PW), W3(u1, H(EAVE), sg * PW), W3(u1, H(RIDGE), 0), W3(u0, H(RIDGE), 0), [0.8, 0.86, 0.82]);
      beam(u0 + du / 2, sg * PW, H(EAVE) + 0.02, 0, H(RIDGE) + 0.02, 0.04, 0.05, NA_IRON);
      beam(u0, sg * PW, H(EAVE) - 0.02, 0, H(RIDGE) - 0.02, 0.09, 0.16, NA_IRON);
    }
  }
  for (const sg of [-1, 1]) beam(L, sg * PW, H(EAVE) - 0.02, 0, H(RIDGE) - 0.02, 0.09, 0.16, NA_IRON);
  bx(0, L, H(RIDGE) - 0.1, H(RIDGE) + 0.08, -0.08, 0.08, NA_IRON);
  for (const sg of [-1, 1]) {
    bx(0, L, H(EAVE) - 0.16, H(EAVE) + 0.02, sg * (PW - 0.1), sg * PW, NA_IRON);
    for (const f of [1 / 3, 2 / 3]) {
      const v = sg * PW * (1 - f), y = H(EAVE + (RIDGE - EAVE) * f);
      bx(0, L, y - 0.08, y - 0.02, v - 0.03, v + 0.03, NA_IRON);
    }
  }

  // an arch's soffit: segmental, half span hs rising `rise` from the spring at ys (round when rise = hs)
  const soffit = (hs, rise, ys) => {
    const R = (hs * hs + rise * rise) / (2 * rise), yc = ys + rise - R;
    return (v) => yc + Math.sqrt(Math.max(0, R * R - v * v));
  };
  // the wall over an arch, from its soffit (and a band `ring` deep round it) up to yt, in slices across it
  // (each slice's underside runs straight from one end's height on the curve to the other's, so the arch reads smooth)
  const vyPrism = (u0, u1, q, col, m = B.stone) => {
    const p = (k, u) => W3(u, q[k][1], q[k][0]);
    for (let k = 0; k < 4; k++) { const j = (k + 1) % 4; B.quad(m, p(k, u0), p(j, u0), p(j, u1), p(k, u1), col); }
    B.quad(m, p(0, u0), p(1, u0), p(2, u0), p(3, u0), col);
    B.quad(m, p(3, u1), p(2, u1), p(1, u1), p(0, u1), col);
  };
  const archFill = (u0, u1, hs, rise, ys, yt, col, m, ring, ringCol, ringU) => {
    const f = soffit(hs, rise, ys), N = Math.max(16, Math.round(hs * 8));
    for (let k = 0; k < N; k++) {
      const va = -hs + (2 * hs * k) / N, vb = va + (2 * hs) / N, ya = f(va), yb = f(vb);
      vyPrism(u0, u1, [[va, ya + ring], [vb, yb + ring], [vb, yt], [va, yt]], col, m);
      vyPrism(ringU[0], ringU[1], [[va, ya], [vb, yb], [vb, yb + ring], [va, ya + ring]], ringCol);
    }
  };

  // the segmental arches across the gallery: at the State St third, and the Maynard vestibule's
  const arches = [7.3, L - 26.7];
  for (const ua of arches) {
    const a0 = ua - 0.35, a1 = ua + 0.35;
    for (const sg of [-1, 1]) {
      bx(a0, a1, floorAt(ua) - 0.1, H(7.6), sg * PW, sg * (PW - 0.45), NA_TERRA);
      bx(a0 - 0.08, a1 + 0.08, floorAt(ua) - 0.1, floorAt(ua) + 0.5, sg * PW, sg * (PW - 0.52), NA_TERRA_DARK);
      bx(a0 - 0.08, a1 + 0.08, H(7.45), H(7.75), sg * PW, sg * (PW - 0.55), NA_TERRA_DARK);
    }
    archFill(a0, a1, PW - 0.45, 1.0, H(7.6), H(EAVE), NA_TERRA, B.stone, 0.3, NA_TERRA_DARK, [a0 - 0.06, a1 + 0.06]);
    bx(a0 - 0.1, a1 + 0.1, H(8.45), H(9.0), -0.25, 0.25, NA_TERRA_DARK);
  }

  // the shopfronts down each side, in bays of about 4.2 m between terra cotta piers, and the office windows over them
  const sections = [[0.6, 7.3 - 0.45], [7.3 + 0.45, L - 26.7 - 0.45], [L - 26.7 + 0.45, L - 0.6]];
  for (const sg of [-1, 1]) {
    const v = (d) => sg * (PW - d);
    for (const [si, [s0, s1]] of sections.entries()) {
      const face = si === 2 ? NA_TERRA : NA_PLASTER;
      // the gallery's wall over the shops, and its cornices
      bx(s0 - 0.3, s1 + 0.3, H(5.2), H(EAVE), v(0), v(0.02), face);
      bx(s0 - 0.3, s1 + 0.3, H(5.15), H(5.5), v(0), v(0.3), NA_TERRA_DARK);
      bx(s0 - 0.3, s1 + 0.3, H(9.0), H(9.4), v(0), v(0.38), NA_TERRA_DARK);
      const nb = Math.max(1, Math.round((s1 - s0) / 4.2)), w = (s1 - s0) / nb;
      for (let k = 0; k <= nb; k++) bx(s0 + k * w - 0.2, s0 + k * w + 0.2, floorAt(s0 + k * w) - 0.1, H(9.0), v(0), v(0.2), NA_TERRA);
      for (let k = 0; k < nb; k++) {
        const u0 = s0 + k * w + 0.2, u1 = u0 + w - 0.4, c = (u0 + u1) / 2, f = floorAt(c);
        const left = (k + (sg > 0 ? 1 : 0) + si) % 2 === 0, door = left ? [u0 + 0.1, u0 + 1.15] : [u1 - 1.15, u1 - 0.1];
        const g0 = left ? door[1] + 0.06 : u0 + 0.05, g1 = left ? u1 - 0.05 : door[0] - 0.06;
        // a dark-painted wooden front: bulkhead, display glass, the door, the transom lights, a fascia and the mezzanine
        bx(u0, u1, f - 0.06, H(5.2), v(0), v(0.02), NA_WOOD);
        bx(g0, g1, f - 0.06, f + 0.5, v(0), v(0.16), NA_WOOD);
        bx(g0, g1, f + 0.5, f + 2.7, v(0.1), v(0.12), NA_SHOP, B.glass);
        bx(door[0], door[1], f, f + 2.25, v(0.04), v(0.06), [0.25, 0.22, 0.18], B.glass);
        for (const ue of [door[0] - 0.06, door[1]]) bx(ue, ue + 0.06, f, f + 2.7, v(0), v(0.14), NA_WOOD);
        bx(door[0], door[1], f + 2.25, f + 2.32, v(0), v(0.14), NA_WOOD);
        bx(u0, u1, f + 2.7, f + 2.82, v(0), v(0.16), NA_WOOD);
        bx(u0, u1, f + 2.82, f + 3.4, v(0.1), v(0.12), [0.62, 0.6, 0.5], B.glass);
        for (let t = u0 + 0.45; t < u1 - 0.2; t += 0.45) bx(t - 0.02, t + 0.02, f + 2.82, f + 3.4, v(0.1), v(0.15), NA_WOOD);
        bx(u0, u1, f + 3.4, f + 3.95, v(0), v(0.22), NA_WOOD);
        bx(u0, u1, f + 3.95, H(4.95), v(0.1), v(0.12), NA_OFFICE, B.glass);
        for (const t of [u0 + (u1 - u0) / 3, u0 + (2 * (u1 - u0)) / 3]) bx(t - 0.04, t + 0.04, f + 3.95, H(4.95), v(0.1), v(0.16), NA_WOOD);
        bx(u0, u1, H(4.95), H(5.15), v(0), v(0.18), NA_WOOD);
        // two office windows above, a sash bar and a stone sill each
        for (const o of [-0.25, 0.25]) {
          const wc = c + o * (u1 - u0), a = wc - 0.6, b = wc + 0.6;
          bx(a, b, H(6.0), H(8.3), v(0.0), v(0.03), NA_OFFICE, B.glass);
          bx(a - 0.06, b + 0.06, H(5.9), H(6.0), v(0), v(0.12), NA_TERRA_DARK);
          bx(a - 0.06, b + 0.06, H(8.3), H(8.4), v(0), v(0.08), NA_WOOD);
          for (const e of [a - 0.06, b]) bx(e, e + 0.06, H(6.0), H(8.3), v(0), v(0.08), NA_WOOD);
          bx(a, b, H(7.12), H(7.18), v(0), v(0.06), NA_WOOD);
        }
      }
    }
  }
  // lamps hung down the middle on rods from the ridge
  for (let u = 4; u < L - 2; u += 6.5) {
    if (arches.some((a) => Math.abs(a - u) < 1.2)) continue;
    bx(u - 0.02, u + 0.02, H(7.7), H(RIDGE - 0.1), -0.02, 0.02, NA_IRON);
    bx(u - 0.2, u + 0.2, H(7.2), H(7.7), -0.2, 0.2, [1, 0.86, 0.62], B.glass);
    bx(u - 0.26, u + 0.26, H(7.65), H(7.75), -0.26, 0.26, NA_IRON);
  }

  // State St: buff terra cotta in three bays, giant pilasters, the round-arched portico in the middle, a cornice and
  // a raised parapet over the arch (no lettering)
  const fe = (u0, u1, y0, y1, v0, v1, col, m) => bx(L + u0, L + u1, y0, y1, v0, v1, col, m);
  fe(-0.02, 0.02, gE - 0.5, H(11.75), -HW, -2.5, NA_TERRA);
  fe(-0.02, 0.02, gE - 0.5, H(11.75), 2.5, HW, NA_TERRA);
  archFill(L - 0.6, L + 0.02, 2.5, 2.5, H(5.6), H(11.75), NA_TERRA, B.stone, 0.4, NA_TERRA_DARK, [L, L + 0.18]);
  fe(0, 0.3, H(7.85), H(8.6), -0.3, 0.3, NA_TERRA_DARK); // the keystone
  // a fanlight in the arch's head over an iron transom bar
  {
    const f = soffit(2.5, 2.5, H(5.6)), N = 16;
    fe(-0.3, -0.18, H(5.5), H(5.68), -2.5, 2.5, NA_IRON);
    for (let k = 0; k < N; k++) {
      const va = -2.5 + (5 * k) / N, vb = va + 5 / N;
      fe(-0.28, -0.26, H(5.68), f((va + vb) / 2), va, vb, [0.55, 0.6, 0.62], B.aoGlass);
    }
    for (const vv of [-1.25, 0, 1.25]) fe(-0.3, -0.24, H(5.68), f(vv), vv - 0.03, vv + 0.03, NA_IRON);
  }
  for (const sg of [-1, 1]) {
    // giant pilasters either side of the arch and at the corners, base blocks and capitals
    for (const [a, b] of [[2.5, 3.5], [HW - 0.8, HW]]) {
      fe(0, 0.4, gE - 0.4, H(10.5), sg * a, sg * b, NA_TERRA);
      fe(0, 0.5, gE - 0.4, H(0.9), sg * (a - 0.08), sg * (b + 0.08), NA_TERRA_DARK);
      fe(0, 0.55, H(10.2), H(10.6), sg * (a - 0.1), sg * (b + 0.1), NA_TERRA_DARK);
    }
    // the flanking bay: shop window and transom, a panel, then the second- and third-floor windows in threes
    const v0 = sg * 3.6, v1 = sg * (HW - 0.9), vm = (v0 + v1) / 2, hw = Math.abs(v1 - v0) / 2;
    const gs = gAt(L + 1.5, vm);
    fe(0, 0.16, gs - 0.3, gs + 0.5, v0, v1, NA_TERRA_DARK);
    fe(0.04, 0.06, gs + 0.5, H(3.4), v0, v1, NA_SHOP, B.glass);
    for (const t of [-hw / 3, hw / 3]) fe(0.04, 0.12, gs + 0.5, H(3.4), vm + t - 0.04, vm + t + 0.04, NA_WOOD);
    fe(0, 0.14, H(3.4), H(3.55), v0, v1, NA_WOOD);
    fe(0.04, 0.06, H(3.55), H(4.5), v0, v1, [0.62, 0.6, 0.5], B.glass);
    for (let t = -hw + 0.5; t < hw - 0.2; t += 0.5) fe(0.04, 0.1, H(3.55), H(4.5), vm + t - 0.02, vm + t + 0.02, NA_WOOD);
    fe(0, 0.2, H(4.5), H(4.7), v0, v1, NA_TERRA_DARK);
    fe(0, 0.12, H(4.9), H(5.6), vm - hw + 0.3, vm + hw - 0.3, NA_TERRA_DARK);
    const [x, z] = P(L + .12, vm);
    B.signBands.push({ x, y: H(5.25), z, nx: F.tx, nz: F.tz, width: 2 * hw - .8, height: .59, light: true });
    for (const [y0, y1] of [[6.0, 8.3], [8.9, 10.0]]) {
      fe(-0.2, -0.18, H(y0), H(y1), vm - hw + 0.25, vm + hw - 0.25, NA_OFFICE, B.aoGlass);
      for (const t of [-hw + 0.25, -hw / 3, hw / 3, hw - 0.25]) fe(-0.2, 0.02, H(y0), H(y1), vm + t - 0.18, vm + t + 0.18, NA_TERRA);
      fe(-0.2, 0.12, H(y0 - 0.15), H(y0), vm - hw + 0.1, vm + hw - 0.1, NA_TERRA_DARK);
      fe(-0.2, 0.02, H(y1), H(y1 + 0.15), vm - hw + 0.25, vm + hw - 0.25, NA_TERRA);
    }
  }
  // the entablature, cornice and parapet over all three bays, raised over the arch
  fe(0, 0.45, H(10.6), H(11.3), -HW, HW, NA_TERRA);
  fe(0, 0.75, H(11.3), H(11.55), -HW - 0.1, HW + 0.1, NA_TERRA_DARK);
  fe(-0.3, 0.3, H(11.55), H(TOP), -HW, HW, NA_TERRA);
  fe(-0.3, 0.35, H(TOP), H(TOP + 0.12), -HW, HW, NA_TERRA_DARK);
  fe(-0.3, 0.3, H(TOP), H(13.1), -3.5, 3.5, NA_TERRA);
  fe(-0.32, 0.36, H(13.1), H(13.25), -3.6, 3.6, NA_TERRA_DARK);
  fe(0.3, 0.36, H(11.8), H(12.9), -2.9, 2.9, NA_TERRA_DARK);

  // Maynard: yellow brick, terra cotta trim, a lower round arch into the vestibule, shop windows either side, two rows
  // of paired windows, a terra cotta cornice
  const fw = (u0, u1, y0, y1, v0, v1, col, m) => bx(-u1, -u0, y0, y1, v0, v1, col, m);
  fw(-0.02, 0.02, gW - 0.5, H(TOP - 0.3), -HW, -2.4, NA_BRICK, B.brick);
  fw(-0.02, 0.02, gW - 0.5, H(TOP - 0.3), 2.4, HW, NA_BRICK, B.brick);
  archFill(-0.02, 0.5, 2.4, 2.4, H(3.6), H(TOP - 0.3), NA_BRICK, B.brick, 0.35, NA_TERRA, [-0.15, 0]);
  fw(0, 0.22, H(5.65), H(6.3), -0.28, 0.28, NA_TERRA_DARK);
  for (const sg of [-1, 1]) {
    fw(0, 0.3, gW - 0.4, H(3.6), sg * 2.4, sg * 3.0, NA_TERRA);
    const v0 = sg * 3.6, v1 = sg * (HW - 0.8), vm = (v0 + v1) / 2, hw = Math.abs(v1 - v0) / 2;
    const gs = gAt(-1.5, vm);
    fw(0, 0.14, gs - 0.3, gs + 0.5, v0, v1, NA_TERRA_DARK);
    fw(0.03, 0.05, gs + 0.5, H(3.3), v0, v1, NA_SHOP, B.glass);
    fw(0, 0.12, H(3.3), H(3.5), v0 - sg * 0.1, v1 + sg * 0.1, NA_TERRA);
    const [x, z] = P(-.02, vm);
    B.signBands.push({ x, y: H(4.14), z, nx: -F.tx, nz: -F.tz, width: 2 * hw - .24, height: .63, light: true });
    for (const [y0, y1] of [[5.0, 7.3], [8.1, 10.0]]) {
      for (const o of [-0.5, 0.5]) {
        const c = vm + o * hw, a = c - 0.75, b = c + 0.75;
        fw(-0.18, -0.16, H(y0), H(y1), a, b, NA_OFFICE, B.aoGlass);
        fw(-0.18, 0.12, H(y0 - 0.15), H(y0), a - 0.1, b + 0.1, NA_TERRA);
        fw(-0.18, 0.06, H(y1), H(y1 + 0.25), a - 0.15, b + 0.15, NA_TERRA);
        for (const e of [a - 0.15, b]) fw(-0.18, 0.0, H(y0), H(y1), e, e + 0.15, NA_BRICK, B.brick);
        fw(-0.16, -0.12, H(y0 + (y1 - y0) * 0.55), H(y0 + (y1 - y0) * 0.55 + 0.05), a, b, NA_WOOD);
      }
    }
  }
  fw(0, 0.1, gW - 0.5, H(TOP - 0.3), -HW, -HW + 0.5, NA_BRICK, B.brick);
  fw(0, 0.1, gW - 0.5, H(TOP - 0.3), HW - 0.5, HW, NA_BRICK, B.brick);
  fw(0, 0.4, H(10.6), H(10.9), -HW - 0.05, HW + 0.05, NA_TERRA);
  fw(-0.3, 0.3, H(TOP - 0.3), H(TOP - 0.15), -HW, HW, NA_TERRA_DARK);

  // colliders: the two ranges (to their shopfronts' faces), the arches' piers, and the roof over the gallery
  const poly = (u0, u1, v0, v1, y0, y1) => {
    const outer = [P(u0, v0), P(u1, v0), P(u1, v1), P(u0, v1)].map(([x, z]) => ({ x, z }));
    const xs = outer.map((q) => q.x), zs = outer.map((q) => q.z);
    return { minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs), minY: y0, maxY: y1, polygon: { outer, holes: [] }, keepsSurvey: true };
  };
  const colliders = [poly(0, L, -HW, -(PW - 0.12), gMin - 1, H(TOP)), poly(0, L, PW - 0.12, HW, gMin - 1, H(TOP))];
  for (const ua of arches) for (const sg of [-1, 1]) colliders.push(poly(ua - 0.4, ua + 0.4, sg * PW, sg * (PW - 0.5), gMin - 1, H(EAVE)));
  colliders.push(poly(0, L, -PW, PW, H(9.6), H(RIDGE)));
  return { s, maxY: H(13.25), colliders };
}

// ---------------------------------------------------------------------------------------------------------------------
// Corner shops: Washtenaw Dairy (602 S Ashley) and Argus Farm Stop (325 W Liberty; the cafe at 1200 Packard). Small
// buildings seen close, so their walls are built round real openings (holedWall): the glass is a window into a lit room
// behind it, never a window painted on a solid wall with a room drawn somewhere behind it. Their signs are original
// lettering painted on a canvas (paintShopSigns), not the businesses' logos; the farm stop's say only Farm Stop (the
// person asked that they not carry the Argus name).

// a wall t thick (inward from its face) from y0 to y1, along u0..u1, built in solid pieces round its openings
// ([u0, u1, y0, y1], heights in world metres), so each opening is a hole through it; `lining` ({ col, m }) a skin on
// its inner face, cut round the same holes
function holedWall(T, e, u0, u1, y0, y1, holes, t, col, m, lining) {
  const us = [...new Set([u0, u1, ...holes.flatMap((h) => [Math.min(u1, Math.max(u0, h[0])), Math.min(u1, Math.max(u0, h[1]))])])].sort((a, b) => a - b);
  for (let i = 0; i + 1 < us.length; i++) {
    const a = us[i], b = us[i + 1];
    if (b - a < 1e-3) continue;
    const mid = (a + b) / 2;
    const gaps = holes.filter((h) => h[0] < mid && h[1] > mid).map((h) => [h[2], h[3]]).sort((p, q) => p[0] - q[0]);
    let y = y0;
    const solid = [];
    for (const [g0, g1] of gaps) { if (g0 > y) solid.push([y, g0]); y = Math.max(y, g1); }
    if (y < y1) solid.push([y, y1]);
    for (const [s0, s1] of solid) {
      T.ebox(e, a, b, s0, s1, -t, 0, col, m);
      if (lining) T.ebox(e, a, b, s0, s1, -t - 0.015, -t, lining.col, lining.m);
    }
  }
}

// a solid of revolution standing at (x, y, z): `prof` its [radius, height] from the bottom up, `sx`/`sz` stretching it
function lathe(B, m, x, y, z, prof, col, n = 20, sx = 1, sz = 1) {
  for (let i = 0; i + 1 < prof.length; i++) {
    const [r0, y0] = prof[i], [r1, y1] = prof[i + 1];
    for (let k = 0; k < n; k++) {
      const a0 = (k / n) * Math.PI * 2, a1 = ((k + 1) / n) * Math.PI * 2;
      const P = (r, h, a) => [x + Math.cos(a) * r * sx, y + h, z + Math.sin(a) * r * sz];
      B.quad(m, P(r0, y0, a0), P(r1, y1, a0), P(r1, y1, a1), P(r0, y0, a1), col);
    }
  }
}

// a round rod from a to b
function rod(B, m, a, b, r, col, n = 8) {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], L = Math.hypot(...d);
  if (L < 1e-4) return;
  const w = d.map((v) => v / L), up = Math.abs(w[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const cr = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
  let u = cr(w, up);
  const ul = Math.hypot(...u);
  u = u.map((v) => v / ul);
  const v = cr(w, u);
  const at = (p, k) => { const a = (k / n) * Math.PI * 2, c = Math.cos(a) * r, s = Math.sin(a) * r; return [p[0] + u[0] * c + v[0] * s, p[1] + u[1] * c + v[1] * s, p[2] + u[2] * c + v[2] * s]; };
  for (let k = 0; k < n; k++) B.quad(m, at(a, k), at(a, k + 1), at(b, k + 1), at(b, k), col);
}

// a polygon's flat face at height y (a floor, a ceiling)
function flatFace(B, m, ring, y, col) {
  const pts = [];
  for (let i = 0; i < ring.length; i += 2) pts.push(new THREE.Vector2(ring[i], ring[i + 1]));
  for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(pts, [])) B.tri(m, [pts[i].x, y, pts[i].y], [pts[j].x, y, pts[j].y], [pts[k].x, y, pts[k].y], col);
}
const inRing = (ring, x, z) => {
  let inside = false;
  for (let i = 0, n = ring.length / 2, j = n - 1; i < n; j = i++) {
    const xi = ring[i * 2], zi = ring[i * 2 + 1], xj = ring[j * 2], zj = ring[j * 2 + 1];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
};

// Light thrown on a wall or the ground by a lamp after dark (additive: the wall's own colour shows through it): a soft
// ellipse round c, its axes a and b, brightest at the middle
function lampWash(B, c, a, b, col, n = 20) {
  const W = B.wash, mid = col.map((v) => v * 0.4);
  const at = (t, r) => [0, 1, 2].map((i) => c[i] + (a[i] * Math.cos(t) + b[i] * Math.sin(t)) * r);
  for (let k = 0; k < n; k++) {
    const t0 = (k / n) * Math.PI * 2, t1 = ((k + 1) / n) * Math.PI * 2;
    W.pos.push(...c, ...at(t0, 0.45), ...at(t1, 0.45));
    W.col.push(...col, ...mid, ...mid);
    W.pos.push(...at(t0, 0.45), ...at(t0, 1), ...at(t1, 1), ...at(t0, 0.45), ...at(t1, 1), ...at(t1, 0.45));
    W.col.push(...mid, 0, 0, 0, 0, 0, 0, ...mid, 0, 0, 0, ...mid);
  }
}

// a sign's face: a rectangle of the sign atlas (`cell`) on the corners [bottom-left, bottom-right, top-right, top-left],
// lit by itself after dark as much as `glow` says (a neon tube 1, a painted board under a lamp a little)
// Furniture a model puts out that's solid and can be sat on. `solidBox` is a box turned to lie along (ax, az), centre
// (cx, cz), half-lengths hx along and hz across, from y0 to y1: the car crashes into it and the player walks round it
// (controllers.js, an oriented collider; `thin`, so the helicopter isn't stopped by a table). `seatAt` is a place to sit
// (seats.js: the prompt, the sit-down and the camera, and the town's people sit there too): the hips at (x, y, z),
// facing (fx, fz). buildMoreLandmarks hands both on, so a shop's interior can set out its own chairs the same way.
function solidBox(B, cx, cz, ax, az, hx, hz, y0, y1) {
  const l = Math.hypot(ax, az), cs = ax / l, sn = -az / l;
  const ex = Math.abs(cs) * hx + Math.abs(sn) * hz, ez = Math.abs(sn) * hx + Math.abs(cs) * hz;
  B.solids.push({ minX: cx - ex, maxX: cx + ex, minZ: cz - ez, maxZ: cz + ez, minY: y0, maxY: y1,
    obb: { cx, cz, cs, sn, hx, hz }, thin: true, keepsSurvey: true });
}
function seatAt(B, x, y, z, fx, fz, kind) {
  const seat = { x, z, y, yaw: Math.atan2(fx, fz), kind };
  B.seats.push(seat);
  return seat;
}
// Someone in a shop walked into, at (x, z) on its floor facing `yaw`, doing `pose` (shop-interiors.js poseOf: 'stand',
// 'counter', 'lean', 'browse', 'drink', 'sit', 'bar'); `seat` a place to sit of the player's they're sat in, which
// isn't offered while they're there; `roam` [metres, dx, dz]: up and down a counter; `hold`: what's in their right
// hand ('cone', 'donut' or 'cup': HELD below)
function inShop(x, z, yaw, pose, o = {}) {
  const sp = { x, z, yaw, pose, h: o.h, role: o.role, table: o.table, hold: o.hold, roam: o.roam ? o.roam[0] : 0, seat: o.seat || null };
  if (sp.seat) sp.seat.busy = () => sp.here === true;
  if (o.roam) { sp.rx = o.roam[1]; sp.rz = o.roam[2]; }
  return sp;
}

// A plate with something on it and a cup beside it on a table top at y, before someone sat at (x, z) facing (fx, fz):
// `food` 'donut', 'pastry' or 'ice' (a dish of ice cream), `cup` 'mug' or 'paper'
function tableFood(B, R, x, y, z, fx, fz, food, cup) {
  const cx = x + fx * 0.42, cz = z + fz * 0.42, sx = -fz, sz = fx;
  if (food) {
    const px = cx - sx * 0.06, pz = cz - sz * 0.06;
    lathe(B, R, px, y, pz, [[0, 0], [0.1, 0], [0.12, 0.015], [0.11, 0.018], [0, 0.008]], [0.95, 0.95, 0.93], 14);
    if (food === 'donut') {
      lathe(B, R, px, y + 0.01, pz, [[0.022, 0.015], [0.04, 0], [0.065, 0.008], [0.072, 0.024], [0.06, 0.04], [0.035, 0.04], [0.022, 0.03]], [0.78, 0.52, 0.28], 14);
      lathe(B, R, px, y + 0.045, pz, [[0.03, 0], [0.066, 0], [0.058, 0.006], [0.032, 0.006]], [0.92, 0.55, 0.65], 14);
    } else if (food === 'ice') {
      lathe(B, R, px, y + 0.01, pz, [[0, 0], [0.04, 0], [0.065, 0.05], [0.06, 0.055], [0, 0.02]], [0.85, 0.85, 0.88], 12);
      lathe(B, R, px, y + 0.05, pz, [[0, 0], [0.05, 0.005], [0.055, 0.03], [0.035, 0.06], [0, 0.07]], [0.96, 0.9, 0.78], 10);
    } else B.box(px - 0.07, px + 0.07, y + 0.01, y + 0.055, pz - 0.05, pz + 0.05, [0.82, 0.6, 0.32], R); // a scone, a slice of quiche
  }
  if (cup) {
    const qx = cx + sx * 0.14, qz = cz + sz * 0.14;
    if (cup === 'mug') lathe(B, R, qx, y, qz, [[0, 0], [0.04, 0], [0.042, 0.095], [0.036, 0.095], [0.034, 0.088], [0, 0.088]], [0.88, 0.86, 0.8], 12);
    else lathe(B, R, qx, y, qz, [[0, 0], [0.032, 0], [0.042, 0.12], [0.044, 0.13], [0.03, 0.135], [0, 0.135]], [0.9, 0.88, 0.84], 12);
  }
}

// The colliders of a shop that's walked into (buildWalkIns): a polygon from y0 to y1 (`deck`: one stood on whatever
// its height, a floor, a step or a roof; controllers.js personRoof), its corners [x, z]
function polyCollider(pts, y0, y1, extra = {}) {
  const outer = pts.map(([x, z]) => ({ x, z }));
  const xs = pts.map((q) => q[0]), zs = pts.map((q) => q[1]);
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs), minY: y0, maxY: y1, polygon: { outer, holes: [] }, keepsSurvey: true, ...extra };
}
const ringPairs = (ring) => { const out = []; for (let i = 0; i < ring.length; i += 2) out.push([ring[i], ring[i + 1]]); return out; };
// a wall's colliders along e from u0 to u1, t thick (inward), y0 to y1, open where `doors` ([u0, u1, top]) are: solid
// beside them, and a lintel over each from its top
function wallColliders(e, u0, u1, y0, y1, t, doors = []) {
  const box = (a, b, lo, hi) => polyCollider([[a, -t - 0.02], [b, -t - 0.02], [b, 0.03], [a, 0.03]].map(([u, d]) => [e.ax + e.tx * u + e.nx * d, e.az + e.tz * u + e.nz * d]), lo, hi);
  const out = [];
  let u = u0;
  for (const [a, b, top] of doors.slice().sort((p, q) => p[0] - q[0])) {
    if (a > u) out.push(box(u, a, y0, y1));
    out.push(box(a, b, top, y1));
    u = b;
  }
  if (u < u1) out.push(box(u, u1, y0, y1));
  return out;
}
// a flight of steps (as shopKit's `steps` draws them) as decks, each stood on
function stepColliders(e, u0, u1, y0, y1) {
  const n = Math.max(1, Math.round((y1 - y0) / 0.18)), h = (y1 - y0) / n, run = 0.3, out = [];
  for (let k = 1; k <= n; k++) {
    const d = (n - k + 1) * run;
    out.push(polyCollider([[u0 - 0.25, 0], [u1 + 0.25, 0], [u1 + 0.25, d], [u0 - 0.25, d]].map(([u, dd]) => [e.ax + e.tx * u + e.nx * dd, e.az + e.tz * u + e.nz * dd]), y0 - 0.6, y0 + h * k, { deck: true }));
  }
  return out;
}
// the same as decks to walk up (buildWalkIns top)
const stepDecks = (e, u0, u1, y0, y1) => stepColliders(e, u0, u1, y0, y1).map((c) => ({ ring: c.polygon.outer.flatMap((q) => [q.x, q.z]), top: c.maxY }));
// the part of a ring (flat [x, z, ...]) on the side x >= x0 of a line across it
function clipRingX(ring, x0) {
  const pts = ringPairs(ring), out = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length], ia = a[0] >= x0, ib = b[0] >= x0;
    if (ia) out.push(a);
    if (ia !== ib) { const t = (x0 - a[0]) / (b[0] - a[0]); out.push([x0, a[1] + (b[1] - a[1]) * t]); }
  }
  return out.flat();
}

// Signs lit only while the shop is open (a negative glow on their vertices: shopSignMaterial): dark outside its hours,
// by the game's clock and the time of year (street-life.js). Washtenaw Dairy is open every day from 5 in the morning,
// until 8 at night and in summer (June through August) until 10.
const dairyHours = (l) => l.hour >= 5 && l.hour < (l.month >= 6 && l.month <= 8 ? 22 : 20);
const uShopOpen = uniform(1);
onStreetLife((l) => { uShopOpen.value = dairyHours(l) ? 1 : 0; });

function signFace(B, corners, cell, glow) {
  const S = B.signs, [x, y, w, h] = SIGN_CELLS[cell];
  const u0 = x / SIGN_W, u1 = (x + w) / SIGN_W, v0 = 1 - (y + h) / SIGN_H, v1 = 1 - y / SIGN_H;
  const uv = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
  for (const k of [0, 1, 2, 0, 2, 3]) { S.pos.push(...corners[k]); S.uv.push(...uv[k]); S.glow.push(glow); }
}
// a sign flat on a wall, reading left to right to someone facing the wall
function wallSign(B, e, u0, u1, y0, y1, d, cell, glow) {
  if (e.tx * e.nz - e.tz * e.nx < 0) [u0, u1] = [u1, u0];
  const P = (u, y) => [e.ax + e.tx * u + e.nx * d, y, e.az + e.tz * u + e.nz * d];
  signFace(B, [P(u0, y0), P(u1, y0), P(u1, y1), P(u0, y1)], cell, glow);
}

// The signs' lettering, all on one canvas: [x, y, w, h] of each in it (each the shape of the face it goes on)
const SIGN_W = 2048, SIGN_H = 1024;
const SIGN_CELLS = {
  dairyBig: [0, 0, 1024, 320], dairySmall: [1024, 0, 1024, 160], num602: [1024, 160, 256, 128],
  neonShakes: [1280, 160, 384, 128], neonOpen: [1664, 160, 384, 128], neonIce: [0, 320, 640, 128],
  menu: [640, 320, 768, 384], chalk: [1408, 320, 640, 320], farmStop: [0, 704, 1024, 256], cafeMenu: [1024, 704, 640, 320],
  neonCoffee: [0, 448, 640, 128]
};
const PAINTED = '"Marker Felt", "Chalkboard SE", "Bradley Hand", cursive';
function paintShopSigns() {
  const canvas = document.createElement('canvas');
  canvas.width = SIGN_W;
  canvas.height = SIGN_H;
  const c = canvas.getContext('2d');
  const cell = (name, draw) => { const [x, y, w, h] = SIGN_CELLS[name]; c.save(); c.translate(x, y); c.beginPath(); c.rect(0, 0, w, h); c.clip(); draw(w, h); c.restore(); };
  // the lettering fitted to a width: its size shrunk until it fits
  const fit = (text, font, size, w) => { let s = size; c.font = font.replace('$', s); while (c.measureText(text).width > w && s > 8) c.font = font.replace('$', (s -= 2)); return s; };
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  // The Dairy's awnings: only the word DAIRY, in plain white serif capitals of our own (not the shop's name or its
  // script lettering), with a thin rule under it on the big one
  cell('dairyBig', (w, h) => {
    c.fillStyle = '#fbf8f0';
    fit('D A I R Y', '700 $px Georgia, serif', 170, w * 0.8);
    c.fillText('D A I R Y', w / 2, h * 0.48);
    c.fillRect(w * 0.3, h * 0.8, w * 0.4, 6);
  });
  cell('dairySmall', (w, h) => {
    c.fillStyle = '#fbf8f0';
    fit('D A I R Y', '700 $px Georgia, serif', 110, w * 0.7);
    c.fillText('D A I R Y', w / 2, h * 0.55);
  });
  cell('num602', (w, h) => { c.fillStyle = '#fbf8f0'; c.font = '700 96px Georgia, serif'; c.fillText('602', w / 2, h * 0.55); });
  // neon in the windows: a coloured glow round a pale tube
  const neon = (name, text, tube, glow) => cell(name, (w, h) => {
    const s = fit(text, '600 $px "Avenir Next", "Helvetica Neue", Arial, sans-serif', 92, w * 0.86);
    c.lineJoin = 'round';
    c.shadowColor = glow; c.shadowBlur = 22;
    c.strokeStyle = glow; c.lineWidth = s * 0.11;
    c.strokeText(text, w / 2, h / 2);
    c.shadowBlur = 0;
    c.strokeStyle = tube; c.lineWidth = s * 0.05;
    c.strokeText(text, w / 2, h / 2);
  });
  neon('neonShakes', 'SHAKES', '#eaffd8', '#4cff5a');
  neon('neonOpen', 'OPEN', '#ffe2dc', '#ff2a2a');
  neon('neonIce', 'ICE CREAM', '#e2ecff', '#3a7bff');
  neon('neonCoffee', 'COFFEE', '#fff2dc', '#ff9a2a');
  // a menu board: a dark board, its lines in cream and its heads in pink
  const board = (name, heads, lines, bg) => cell(name, (w, h) => {
    c.fillStyle = bg; c.fillRect(0, 0, w, h);
    c.strokeStyle = '#d9cfb8'; c.lineWidth = 6; c.strokeRect(10, 10, w - 20, h - 20);
    const cols = heads.length, cw = (w - 40) / cols;
    heads.forEach((head, k) => {
      const x = 20 + cw * (k + 0.5);
      c.fillStyle = '#f4a6c0'; c.font = 'italic 700 46px Georgia, serif'; c.fillText(head, x, 62);
      c.fillStyle = '#f3ead6'; c.font = '500 32px "Avenir Next", "Helvetica Neue", Arial, sans-serif';
      lines[k].forEach((line, i) => c.fillText(line, x, 122 + i * 44));
    });
  });
  board('menu', ['Ice Cream', 'Shakes'], [['Vanilla', 'Chocolate', 'Butter Pecan', 'Mint Chip', 'Black Cherry', 'Moose Tracks'],
    ['Malts', 'Sundaes', 'Floats', 'Cones', 'Donuts', 'Coffee']], '#2a2624');
  board('cafeMenu', ['Coffee', 'Bakery'], [['Drip', 'Latte', 'Cappuccino', 'Tea', 'Cider'], ['Scones', 'Muffins', 'Croissants', 'Pie']], '#23302a');
  // the farm stop's wall sign: Farm Stop painted on the yellow in brown hand lettering (a plain hand of its own: no
  // store name, no mark)
  cell('farmStop', (w, h) => {
    c.fillStyle = '#4a2a16';
    fit('Farm Stop', '700 $px ' + PAINTED, 200, w * 0.92);
    c.fillText('Farm Stop', w / 2, h * 0.56);
  });
  cell('chalk', (w, h) => {
    c.fillStyle = '#1f2421'; c.fillRect(0, 0, w, h);
    c.strokeStyle = '#6b4a2a'; c.lineWidth = 18; c.strokeRect(9, 9, w - 18, h - 18);
    c.fillStyle = '#f0efe6';
    c.font = '400 58px "Chalkboard SE", ' + PAINTED;
    c.fillText('Local farms', w / 2, h * 0.36);
    c.font = '400 46px "Chalkboard SE", ' + PAINTED;
    c.fillText('open every day', w / 2, h * 0.64);
  });
  const tex = uploadOnce(new THREE.CanvasTexture(phoneCanvas(canvas, 0.5)));
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}
function shopSignMaterial() {
  const tex = paintShopSigns();
  const m = new THREE.MeshStandardNodeMaterial({ map: tex, alphaTest: 0.35, roughness: 0.7, side: THREE.DoubleSide });
  // (a negative glow is a sign lit only in opening hours: its size, times whether the shop is open)
  const g = attribute('glow', 'float'), lit = mix(g, g.negate().mul(uShopOpen), step(g, float(0)));
  m.emissiveNode = texture(tex).rgb.mul(lit).mul(mix(float(0.25), float(2.4), smoothstep(0.35, 1.3, cityUniforms.uInteriorGlow)));
  return m;
}
// Lamps' bulbs, neon tubes, a cooler's lit front: their colour, faint by day and bright after dark
function lampMaterial() {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.5, side: THREE.DoubleSide });
  m.colorNode = vertexColor();
  m.emissiveNode = vertexColor().mul(mix(float(0.15), float(3), smoothstep(0.35, 1.3, cityUniforms.uInteriorGlow)));
  return m;
}
// A shop's lit room: its own light, the daylight in from the windows by day and the ceiling lights after dark
function roomMaterial() {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.8, side: THREE.DoubleSide });
  // (lit mostly by itself: the sun through the windows and doors only a little, as a room's own light is most of it,
  // so a low sun in at the door doesn't white out the far wall; its shading by the scene's light kept, faint)
  m.colorNode = vertexColor().mul(0.32);
  m.emissiveNode = vertexColor().mul(mix(float(0.42), float(0.5), smoothstep(0.35, 1.3, cityUniforms.uInteriorGlow)));
  return m;
}
// awnings, a flag: cloth, shaded smoothly round its curves
function clothMaterial() {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.85, side: THREE.DoubleSide });
  m.colorNode = vertexColor();
  return m;
}
// Keep the view through the doors on both sides, including on the Xbox.
function shopWindowGlass() {
  // Hinged leaves and the actual cut-out panes see the same street
  // as the painted shopfronts. Let the room show through when
  // looking straight in, with sky at the grazing angles.
  if (localReflections && !XBOX) {
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, side: THREE.DoubleSide, depthWrite: false });
    const view = cameraPosition.sub(positionWorld).normalize();
    const pane = positionWorld.x.mul(normalWorld.z).sub(positionWorld.z.mul(normalWorld.x)).div(1.52);
    const reflected = shopGlass(cityUniforms, positionWorld, normalWorld, view, pane, attribute('paneRise', 'float'));
    m.colorNode = reflected.rgb;
    m.opacityNode = reflected.a.mul(.796);
    m.forceSinglePass = true;
    return m;
  }
  // One unlit, single pass for the lower tiers. A little sky on the
  // glass near the frames and only a light tint looking straight in.
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, side: THREE.DoubleSide, depthWrite: false });
  const grazing = normalWorld.dot(cameraPosition.sub(positionWorld).normalize()).abs().clamp().oneMinus().pow(3);
  m.colorNode = mix(color(0x6a848d), cityUniforms.uSkyHorizonColor, .61);
  m.opacityNode = grazing.mul(.452).add(.091);
  m.forceSinglePass = true;
  return m;
}
function washMaterial() {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  m.colorNode = vertexColor().mul(smoothstep(0.45, 1.3, cityUniforms.uInteriorGlow));
  m.fog = false;
  return m;
}
// Masonry units in running bond, a course every `course` m and a unit every `unit`: rock-faced block (`rock` 1, its
// face lumpy and mottled, a shade off unit to unit) or painted block (`rock` 0: only its joints show). Like the brick,
// it settles to its plain colour with distance.
function blockMaterial(rock) {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.95, side: THREE.DoubleSide });
  const n = normalWorld;
  const along = mix(positionWorld.x, positionWorld.z, step(abs(n.z), abs(n.x)));
  const y = positionWorld.y.div(0.2032), row = floor(y);
  const u = along.div(0.4064).add(row.mul(0.5));
  const near = float(1).sub(smoothstep(12, 40, positionWorld.distance(cameraPosition))).mul(step(abs(n.y), 0.5));
  // Joint height and width, block variation and mortar contrast.
  const finish = uniform(rock ? new THREE.Vector4(0.06, 0.03, 0.08, 0.38) : new THREE.Vector4(0.04, 0.02, 0.025, 0.1));
  const joint = max(step(fract(y), finish.x), step(fract(u), finish.y)).mul(near);
  const tone = mx_noise_float(vec3(floor(u), row, 1.5)).mul(finish.z).mul(near).add(1);
  const lump = mx_noise_float(vec3(along.mul(8), positionWorld.y.mul(8), 2.5)).mul(0.13)
    .add(mx_noise_float(vec3(along.mul(26), positionWorld.y.mul(26), 7.5)).mul(0.07)).mul(uniform(rock)).mul(near).add(1);
  m.colorNode = vertexColor().mul(tone).mul(lump).mul(joint.mul(finish.w).oneMinus());
  return m;
}

// shop furniture and fittings, shared by the shops
function shopKit(B, T) {
  // a box on a wall from y0 to y1 (world heights)
  const box = (e, u0, u1, y0, y1, d0, d1, col, m = B.stone) => T.ebox(e, u0, u1, y0, y1, d0, d1, col, m);
  const P = (e, u, y, d) => [e.ax + e.tx * u + e.nx * d, y, e.az + e.tz * u + e.nz * d];
  // a window in a hole u0..u1, y0..y1: see-through glass set back in the wall, a frame and `cols` lights, a sill
  const win = (e, u0, u1, y0, y1, frame, { cols = 1, bars = [], d = -0.12, sill = [0.62, 0.61, 0.58], trim = frame } = {}) => {
    box(e, u0, u1, y0, y1, d - 0.01, d + 0.01, [0.6, 0.68, 0.72], B.see);
    const f = 0.07, fd = d - 0.04, fo = d + 0.04;
    box(e, u0, u1, y0, y0 + f, fd, fo, frame);
    box(e, u0, u1, y1 - f, y1, fd, fo, frame);
    box(e, u0, u0 + f, y0, y1, fd, fo, frame);
    box(e, u1 - f, u1, y0, y1, fd, fo, frame);
    for (let k = 1; k < cols; k++) { const u = u0 + ((u1 - u0) * k) / cols; box(e, u - 0.03, u + 0.03, y0, y1, fd, fo, frame); }
    for (const b of bars) box(e, u0, u1, y0 + b - 0.03, y0 + b + 0.03, fd, fo, frame);
    // the jambs and head lined in the frame's colour, a thin trim round the face
    box(e, u0 - 0.05, u0, y0, y1 + 0.05, -0.04, 0.025, trim);
    box(e, u1, u1 + 0.05, y0, y1 + 0.05, -0.04, 0.025, trim);
    box(e, u0 - 0.05, u1 + 0.05, y1, y1 + 0.05, -0.04, 0.025, trim);
    if (sill) box(e, u0 - 0.1, u1 + 0.1, y0 - 0.09, y0 + 0.01, -0.06, 0.07, sill);
  };
  // a door in a hole: a solid panel below, `lights` [cols, rows] of glass above in stiles and rails, a knob
  // (`part`: 'leaf' only the door itself, 'frame' only its casing and sill, for a door that swings: buildWalkIns)
  const door = (e, u0, u1, y0, y1, col, { lights = [2, 3], d = -0.2, knob = [0.78, 0.66, 0.36], panel = 0.95, part = 'all' } = {}) => {
    const f = 0.11, d0 = d - 0.03, d1 = d + 0.03;
    if (part !== 'frame') {
    box(e, u0, u1, y0, y0 + panel, d0, d1, col);
    box(e, u0, u0 + f, y0 + panel, y1, d0, d1, col);
    box(e, u1 - f, u1, y0 + panel, y1, d0, d1, col);
    box(e, u0, u1, y1 - f, y1, d0, d1, col);
    box(e, u0, u1, y0 + panel, y0 + panel + 0.1, d0, d1, col);
    const g0 = y0 + panel + 0.1, g1 = y1 - f, a = u0 + f, b = u1 - f;
    box(e, a, b, g0, g1, d - 0.005, d + 0.005, [0.6, 0.68, 0.72], B.see);
    for (let k = 1; k < lights[0]; k++) { const u = a + ((b - a) * k) / lights[0]; box(e, u - 0.018, u + 0.018, g0, g1, d - 0.015, d + 0.015, col); }
    for (let k = 1; k < lights[1]; k++) { const y = g0 + ((g1 - g0) * k) / lights[1]; box(e, a, b, y - 0.018, y + 0.018, d - 0.015, d + 0.015, col); }
    // a raised panel's moulding on the lower part
    box(e, u0 + 0.16, u1 - 0.16, y0 + 0.14, y0 + panel - 0.12, d1, d1 + 0.015, col);
    lathe(B, B.stone, ...P(e, u1 - 0.17, y0 + 1.0, d1), [[0.012, 0], [0.03, 0.01], [0.032, 0.03], [0.02, 0.05], [0, 0.05]].map(([r, h]) => [r, h - 0.025]), knob, 10);
    // and a knob inside
    lathe(B, B.stone, ...P(e, u1 - 0.17, y0 + 1.0, d0 - 0.05), [[0.012, 0], [0.03, 0.01], [0.032, 0.03], [0.02, 0.05], [0, 0.05]].map(([r, h]) => [r, h - 0.025]), knob, 10);
    }
    if (part === 'leaf') return;
    box(e, u0 - 0.05, u0, y0, y1 + 0.05, -0.04, 0.025, col);
    box(e, u1, u1 + 0.05, y0, y1 + 0.05, -0.04, 0.025, col);
    box(e, u0 - 0.05, u1 + 0.05, y1, y1 + 0.05, -0.04, 0.025, col);
    box(e, u0 - 0.02, u1 + 0.02, y0 - 0.02, y0 + 0.02, -0.3, 0.04, [0.5, 0.5, 0.48]);
  };
  // concrete steps up to a door from the sidewalk (at y0) to its sill (y1), and black pipe railings either side
  const steps = (e, u0, u1, y0, y1, rails = true) => {
    const n = Math.max(1, Math.round((y1 - y0) / 0.18)), h = (y1 - y0) / n, run = 0.3;
    for (let k = 1; k <= n; k++) {
      box(e, u0 - 0.25, u1 + 0.25, y0 - 0.3, y0 + h * k, 0, (n - k + 1) * run, [0.66, 0.65, 0.62]);
      box(e, u0 - 0.25, u1 + 0.25, y0 + h * k - 0.03, y0 + h * k, (n - k + 1) * run - 0.02, (n - k + 1) * run + 0.02, [0.58, 0.57, 0.55]);
    }
    if (!rails || n < 2) return;
    for (const u of [u0 - 0.18, u1 + 0.18]) {
      const top = (d) => y1 + 0.9 - ((d - 0.1) / (n * run)) * (y1 - y0);
      const a = P(e, u, top(0.1), 0.1), b = P(e, u, top(n * run + 0.1), n * run + 0.1);
      rod(B, B.stone, a, b, 0.022, [0.05, 0.05, 0.05]);
      for (const d of [0.1, n * run + 0.1]) rod(B, B.stone, P(e, u, top(d), d), P(e, u, d > 0.2 ? y0 : y1, d), 0.02, [0.05, 0.05, 0.05]);
      rod(B, B.stone, b, P(e, u, top(n * run + 0.1) , n * run + 0.35), 0.022, [0.05, 0.05, 0.05]);
    }
  };
  // a dome awning over u0..u1: its fabric a quarter ellipse from the wall at yTop out to `out` at yTop - h, closed at
  // both ends; `label` a sign cell lettered round its front
  const dome = (e, u0, u1, yTop, h, out, col, label, lh = 0.42) => {
    const n = 12, prof = [];
    for (let k = 0; k <= n; k++) { const a = (k / n) * (Math.PI / 2); prof.push([out * Math.sin(a), yTop - h + h * Math.cos(a)]); }
    for (let k = 0; k < n; k++) {
      const [d0, y0] = prof[k], [d1, y1] = prof[k + 1];
      B.quad(B.cloth, P(e, u0, y0, d0), P(e, u1, y0, d0), P(e, u1, y1, d1), P(e, u0, y1, d1), col);
      for (const u of [u0, u1]) B.tri(B.cloth, P(e, u, yTop - h, 0), P(e, u, y0, d0), P(e, u, y1, d1), col);
    }
    // its frame's bottom bar, and a hem
    rod(B, B.stone, P(e, u0, yTop - h, out), P(e, u1, yTop - h, out), 0.02, col.map((v) => v * 0.7));
    if (!label) return;
    // the letters follow the curve up from its bottom edge (lh high), just proud of the fabric
    const [, , w, hh] = SIGN_CELLS[label], lw = Math.min((u1 - u0) * 0.86, (lh * w) / hh), mid = (u0 + u1) / 2;
    let a0 = mid - lw / 2, a1 = mid + lw / 2;
    if (e.tx * e.nz - e.tz * e.nx < 0) [a0, a1] = [a1, a0];
    const yb = yTop - h + 0.06, yt = yb + (lw * hh) / w;
    const dAt = (y) => out * Math.sin(Math.acos(Math.min(1, Math.max(-1, (y - (yTop - h)) / h)))) + 0.012;
    const steps_ = 4;
    for (let k = 0; k < steps_; k++) {
      const ya = yb + ((yt - yb) * k) / steps_, yc = yb + ((yt - yb) * (k + 1)) / steps_;
      const [x, y, cw, ch] = SIGN_CELLS[label];
      const S = B.signs, u_0 = x / SIGN_W, u_1 = (x + cw) / SIGN_W;
      const va = 1 - (y + ch) / SIGN_H + (ch / SIGN_H) * (k / steps_), vc = 1 - (y + ch) / SIGN_H + (ch / SIGN_H) * ((k + 1) / steps_);
      const c = [P(e, a0, ya, dAt(ya)), P(e, a1, ya, dAt(ya)), P(e, a1, yc, dAt(yc)), P(e, a0, yc, dAt(yc))];
      const uv = [[u_0, va], [u_1, va], [u_1, vc], [u_0, vc]];
      for (const q of [0, 1, 2, 0, 2, 3]) { S.pos.push(...c[q]); S.uv.push(...uv[q]); S.glow.push(0.12); }
    }
  };
  // a shed awning over u0..u1: sloping from yTop at the wall down to yTop - drop at `out`, a valance at its front and
  // closed sides, on a slim frame
  const shed = (e, u0, u1, yTop, drop, out, col, val = 0.22) => {
    const n = 6;
    for (let k = 0; k < n; k++) {
      const t0 = k / n, t1 = (k + 1) / n, s = (t) => yTop - drop * t + Math.sin(t * Math.PI) * 0.02;
      B.quad(B.cloth, P(e, u0, s(t0), out * t0), P(e, u1, s(t0), out * t0), P(e, u1, s(t1), out * t1), P(e, u0, s(t1), out * t1), col);
      for (const u of [u0, u1]) B.tri(B.cloth, P(e, u, yTop, 0), P(e, u, s(t0), out * t0), P(e, u, s(t1), out * t1), col);
    }
    B.quad(B.cloth, P(e, u0, yTop - drop, out), P(e, u1, yTop - drop, out), P(e, u1, yTop - drop - val, out), P(e, u0, yTop - drop - val, out), col);
    const dark = [0.08, 0.09, 0.09];
    rod(B, B.stone, P(e, u0, yTop - drop - 0.01, out - 0.02), P(e, u1, yTop - drop - 0.01, out - 0.02), 0.018, dark);
    for (const u of [u0 + 0.05, u1 - 0.05]) rod(B, B.stone, P(e, u, yTop - 0.02, 0), P(e, u, yTop - drop - 0.02, out - 0.02), 0.015, dark);
  };
  // a gooseneck lamp from the wall at (u, y): its arm out and over, a shade (enamel `col`) and a bulb, and the light it
  // throws back on the wall after dark
  const gooseneck = (e, u, y, col, reach = 0.55, wash = true) => {
    const pts = [[0, 0], [0.12, 0.14], [0.3, 0.2], [reach - 0.08, 0.14], [reach, 0.02]];
    for (let k = 0; k + 1 < pts.length; k++) rod(B, B.stone, P(e, u, y + pts[k][1], pts[k][0]), P(e, u, y + pts[k + 1][1], pts[k + 1][0]), 0.018, col);
    box(e, u - 0.06, u + 0.06, y - 0.08, y + 0.08, 0, 0.03, col);
    const [x, yy, z] = P(e, u, y - 0.02, reach);
    lathe(B, B.stone, x, yy, z, [[0.24, -0.13], [0.2, -0.1], [0.13, -0.04], [0.06, 0.02], [0.03, 0.05], [0, 0.06]], col, 18);
    lathe(B, B.lit, x, yy, z, [[0, -0.12], [0.05, -0.1], [0.05, -0.04], [0, -0.03]], [1, 0.86, 0.6], 10);
    if (wash) lampWash(B, P(e, u, y - 0.55, 0.03), [e.tx * 1.5, 0, e.tz * 1.5], [0, 1.0, 0], [0.13, 0.095, 0.055]);
  };
  // lights strung between hooks (world points), sagging `sag` between each pair, a warm bulb every ~0.45 m
  const string = (hooks, sag = 0.22) => {
    for (let i = 0; i + 1 < hooks.length; i++) {
      const a = hooks[i], b = hooks[i + 1], L = Math.hypot(b[0] - a[0], b[2] - a[2]), n = Math.max(2, Math.round(L / 0.45));
      const at = (t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t), a[2] + (b[2] - a[2]) * t];
      for (let k = 0; k < n; k++) {
        rod(B, B.stone, at(k / n), at((k + 1) / n), 0.006, [0.05, 0.05, 0.05], 4);
        const [x, y, z] = at((k + 0.5) / n);
        lathe(B, B.lit, x, y - 0.09, z, [[0, 0], [0.028, 0.02], [0.03, 0.05], [0.015, 0.08], [0.015, 0.09], [0, 0.09]], [1, 0.78, 0.42], 8);
      }
    }
  };
  // a picnic table (its long axis along (ax, az)) on the ground at y
  const picnic = (x, z, ax, az, y, col, L = 1.8) => {
    const bx = -az, bz = ax, Q = (a, b, h) => [x + ax * a + bx * b, y + h, z + az * a + bz * b];
    const plank = (a0, a1, b0, b1, h0, h1) => {
      const c = [Q(a0, b0, h1), Q(a1, b0, h1), Q(a1, b1, h1), Q(a0, b1, h1), Q(a0, b0, h0), Q(a1, b0, h0), Q(a1, b1, h0), Q(a0, b1, h0)];
      for (const [p, q, r, s] of [[0, 1, 2, 3], [4, 7, 6, 5], [0, 4, 5, 1], [1, 5, 6, 2], [2, 6, 7, 3], [3, 7, 4, 0]]) B.quad(B.stone, c[p], c[q], c[r], c[s], col);
    };
    for (const b of [-0.3, -0.1, 0.1, 0.3]) plank(-L / 2, L / 2, b - 0.095, b + 0.095, 0.72, 0.76);
    for (const sb of [-0.62, 0.62]) for (const b of [-0.07, 0.07]) plank(-L / 2, L / 2, sb + b - 0.065, sb + b + 0.065, 0.42, 0.455);
    for (const a of [-L / 2 + 0.25, L / 2 - 0.25]) {
      for (const sb of [-1, 1]) rod(B, B.stone, Q(a, sb * 0.78, 0), Q(a, sb * 0.18, 0.72), 0.04, col, 4);
      plank(a - 0.04, a + 0.04, -0.85, 0.85, 0.38, 0.42);
      plank(a - 0.04, a + 0.04, -0.4, 0.4, 0.68, 0.72);
    }
    // solid to the car, and two places on each bench facing the table
    solidBox(B, x, z, ax, az, L / 2, 0.82, y - 0.3, y + 0.8);
    for (const sb of [-0.62, 0.62]) for (const a of [-0.45, 0.45]) {
      const [sx, , sz] = Q(a, sb, 0);
      seatAt(B, sx, y + 0.47, sz, -bx * Math.sign(sb), -bz * Math.sign(sb), 'picnic table');
    }
  };
  // a clay pot of plants at (x, y, z)
  const pot = (x, y, z, r, green = [0.2, 0.36, 0.14], flower = null) => {
    lathe(B, B.stone, x, y, z, [[0, 0], [r * 0.7, 0], [r, r * 1.1], [r * 1.08, r * 1.15], [r * 1.08, r * 1.3], [r * 0.95, r * 1.3], [0, r * 1.2]], [0.62, 0.3, 0.18], 14);
    lathe(B, B.stone, x, y + r * 1.2, z, [[r * 1.05, 0], [r * 1.2, r * 0.45], [r * 0.95, r * 0.95], [r * 0.4, r * 1.2], [0, r * 1.25]], green, 10);
    if (flower) for (let k = 0; k < 5; k++) { const a = k * 1.26 + r * 7; lathe(B, B.stone, x + Math.cos(a) * r * 0.6, y + r * 2.15, z + Math.sin(a) * r * 0.6, [[0, 0], [r * 0.22, r * 0.08], [r * 0.18, r * 0.2], [0, r * 0.24]], flower, 6); }
  };
  return { box, P, win, door, steps, dome, shed, gooseneck, string, picnic, pot };
}

// Washtenaw Dairy (602 S Ashley at W Madison; an ice cream and donut shop here since 1934 in a building of about
// 1910): one tall storey of rock-faced concrete block painted pale buff, a flat roof behind a low parapet with a metal
// coping, its corner cut on the diagonal for the front door up three steps between black pipe rails, "602" over it.
// Cobalt blue doors and window frames, every opening under a navy dome awning (lettered only DAIRY, in plain capitals of
// our own), neon in the windows (SHAKES, OPEN, ICE CREAM), old milk cans on brackets either side of the corner,
// blue barn lamps over the awnings and a string of lights round the parapet; a block ledge of
// potted plants under the Ashley window, white picnic tables on the Madison sidewalk. Inside, seen through its glass:
// the black and white tiled shop, the dipping cabinet of tubs, the donut case, the back counter and the menu boards,
// lit after dark. (As the reference photos show it; the survey's outline runs on west past the shop, a back room.)
const WD_BLOCK = [0.79, 0.76, 0.68];
const WD_BLUE = [0.06, 0.2, 0.58];
const WD_NAVY = [0.06, 0.09, 0.22];
const WD_COPING = [0.6, 0.61, 0.62];
const WD_PLASTER = [0.82, 0.76, 0.64];
const DARK_REG = [0.12, 0.12, 0.13];
function washtenawDairy(B, T) {
  const s = surveyAt(-166, 641);
  if (!s) return null;
  const K = shopKit(B, T), { box, P } = K;
  const g = groundOf(s.ring) - 0.3, Y = (y) => g + y;
  const NW = [-181, 633], NE = [-151.5, 632], SE = [-151, 648.5], SW = [-180.5, 649.5];
  const N = wallFrame(NE[0], NE[1], NW[0], NW[1], 0, -1), E = wallFrame(SE[0], SE[1], NE[0], NE[1], 1, 0);
  const S = wallFrame(SE[0], SE[1], SW[0], SW[1], 0, 1), W = wallFrame(SW[0], SW[1], NW[0], NW[1], -1, 0);
  const CUT = 1.9;
  const nc = [NE[0] + N.tx * CUT, NE[1] + N.tz * CUT], ec = [NE[0] - E.tx * CUT, NE[1] - E.tz * CUT];
  const C = wallFrame(ec[0], ec[1], nc[0], nc[1], 1, -1);
  const shell = [NW[0], NW[1], nc[0], nc[1], ec[0], ec[1], SE[0], SE[1], SW[0], SW[1]];
  // the sidewalk in front of a door, and the floor half a metre over the highest of them (three steps up)
  const walk = (e, u) => groundHeight(e.ax + e.tx * u + e.nx * 1.3, e.az + e.tz * u + e.nz * 1.3);
  const doors = [[E, 3.2, 4.25], [C, C.L / 2 - 0.6, C.L / 2 + 0.6], [N, 11.6, 12.6]];
  const FL = Math.max(...doors.map(([e, a, b]) => walk(e, (a + b) / 2))) + 0.52;
  const TOP = FL + 3.85, PAR = TOP + 0.4, DOOR = FL + 2.2;
  const WIN0 = FL + 0.75, WIN1 = FL + 2.45;

  // the walls, holed for the doors and windows, lined inside in plaster
  const lining = { col: WD_PLASTER, m: B.room };
  const wall = (e, u0, u1, holes) => holedWall(T, e, u0, u1, g - 0.4, PAR, holes, 0.3, WD_BLOCK, B.rock, lining);
  const EH = [[3.2, 4.25, FL, DOOR], [7.0, 11.2, WIN0, WIN1]];
  const NH = [[3.0, 6.4, WIN0, WIN1], [7.6, 10.0, WIN0, WIN1], [11.6, 12.6, FL, DOOR]];
  const CH = [[C.L / 2 - 0.6, C.L / 2 + 0.6, FL, DOOR + 0.05]];
  wall(E, 0, E.L - CUT, EH);
  wall(N, CUT, N.L, NH);
  wall(C, 0, C.L, CH);
  wall(S, 0, S.L, []);
  wall(W, 0, W.L, []);
  // the parapet's metal coping, and the roof behind it
  for (const [e, u0, u1] of [[E, 0, E.L - CUT], [N, CUT, N.L], [C, 0, C.L], [S, 0, S.L], [W, 0, W.L]]) {
    box(e, u0 - 0.04, u1 + 0.04, PAR, PAR + 0.06, -0.36, 0.05, WD_COPING);
    box(e, u0 - 0.04, u1 + 0.04, PAR - 0.12, PAR + 0.06, 0.03, 0.06, WD_COPING);
  }
  const inner = insetRing(shell, 0.3);
  B.prism(inner, TOP - 0.25, TOP, [0.3, 0.3, 0.31]);
  // rooftop: a condensing unit and vent stacks, back from the streets
  B.box(-174.5, -172.6, TOP, TOP + 0.95, 639, 640.4, [0.64, 0.65, 0.64]);
  lathe(B, B.stone, -173.55, TOP + 0.95, 639.7, [[0.5, 0], [0.5, 0.02], [0, 0.02]], [0.2, 0.2, 0.21], 16, 1, 1.2);
  for (const [x, z] of [[-168, 645], [-176, 636]]) lathe(B, B.stone, x, TOP, z, [[0.08, 0], [0.08, 0.6], [0.11, 0.62], [0.11, 0.7], [0, 0.7]], [0.45, 0.46, 0.47], 10);

  // the shop inside: plaster, a ceiling with its lights, a tiled floor, its back wall closing off the back room
  flatFace(B, B.room, inner, FL - 0.02, [0.86, 0.85, 0.82]);
  flatFace(B, B.room, inner, TOP - 0.3, [0.84, 0.81, 0.74]);
  const PX = -162;
  for (let x = PX; x < -151.2; x += 0.5) for (let z = 632; z < 649; z += 0.5) {
    if ((Math.round((x - PX) / 0.5) + Math.round(z / 0.5)) % 2) continue;
    if (![[x, z], [x + 0.5, z], [x, z + 0.5], [x + 0.5, z + 0.5]].every(([a, b]) => inRing(inner, a, b))) continue;
    B.box(x, x + 0.5, FL - 0.02, FL - 0.012, z, z + 0.5, [0.08, 0.08, 0.08], B.room);
  }
  B.box(PX - 0.15, PX, FL, TOP - 0.3, 632.5, 648.7, WD_PLASTER, B.room);
  for (const [x, z] of [[-155, 636], [-155, 641.5], [-155, 646], [-159, 638.5], [-159, 644]]) B.box(x - 0.6, x + 0.6, TOP - 0.32, TOP - 0.3, z - 0.3, z + 0.3, [1, 0.96, 0.86], B.lit);
  // (its fittings, made near the player in full and coarse from afar: furnish below)
  const STEEL = [0.7, 0.72, 0.74], WHITE = [0.93, 0.93, 0.91], WOOD = [0.44, 0.28, 0.16];
  // where its stools stand at the window counter, and its table and two chairs, by the Ashley side door
  const STOOLS = [7.6, 8.65, 9.7, 10.75].map((u) => P(E, u, FL, -1.1));
  const TBL = [-153.4, 647.3], CHAIRS = [[-154.05, 647.3, 1, 0], [-152.75, 647.3, -1, 0]];
  const furnish = (B, T, hi) => {
    const K = shopKit(B, T), { box } = K, R = B.room;
    const Ls = (x, y, z, prof, col, n) => lathe(B, R, x, y, z, prof, col, hi ? n : Math.max(5, n >> 2));
    // the dipping cabinet: white, a steel band, two rows of tubs under curved glass, steel rims; a dipper well behind
    B.box(-158.6, -157.7, FL, FL + 0.95, 636.2, 646, WHITE, R);
    B.box(-157.71, -157.69, FL + 0.08, FL + 0.18, 636.2, 646, [0.5, 0.5, 0.52], R);
    const TUBS = [[0.96, 0.92, 0.8], [0.36, 0.2, 0.12], [0.72, 0.92, 0.76], [0.96, 0.66, 0.74], [0.86, 0.62, 0.32], [0.6, 0.2, 0.34], [0.9, 0.84, 0.5], [0.98, 0.82, 0.86], [0.55, 0.34, 0.2]];
    for (let k = 0; k < 28; k++) {
      const z = 636.45 + (k % 14) * 0.68, x = k < 14 ? -158.35 : -157.98, c = TUBS[(k * 4 + (k >> 3)) % TUBS.length];
      if (!hi) { B.box(x - 0.16, x + 0.16, FL + 0.95, FL + 1.04, z - 0.27, z + 0.27, c, R); continue; }
      // a steel-rimmed tub sunk in the top, the ice cream in it worked into a rough mound by the scoop
      lathe(B, R, x, FL + 0.9, z, [[0.15, 0], [0.155, 0.08], [0.17, 0.085], [0.17, 0.095], [0, 0.095]], STEEL, 18, 1, 1.6);
      const w = (k * 7) % 5;
      lathe(B, R, x, FL + 0.97, z, [[0.15, 0], [0.145, 0.04], [0.13, 0.08 + w * 0.006], [0.1, 0.11], [0.07, 0.125 + w * 0.008], [0.04, 0.14], [0.015, 0.135 + w * 0.004], [0, 0.13]], c, 16, 1, 1.6);
      B.box(x - 0.08, x + 0.08, FL + 0.93, FL + 0.95, z - 0.3, z - 0.27, [0.95, 0.95, 0.95], R);
    }
    if (hi) {
      for (let z = 637.43; z < 646; z += 1.23) B.box(-157.7, -157.685, FL + 0.22, FL + 0.9, z - 0.008, z + 0.008, [0.78, 0.78, 0.78], R);
      rod(B, R, [-157.68, FL + 0.95, 636.2], [-157.68, FL + 0.95, 646], 0.018, STEEL, 8);
      rod(B, R, [-158.62, FL + 1.4, 636.2], [-158.62, FL + 1.4, 646], 0.018, STEEL, 8);
      // the dipper well: a steel basin of running water with three scoops standing in it
      lathe(B, R, -158.45, FL + 0.95, 635.95, [[0.09, 0], [0.09, 0.12], [0.1, 0.13], [0, 0.13]], STEEL, 16);
      for (const dz of [-0.04, 0, 0.04]) {
        rod(B, R, [-158.45 + dz, FL + 1.0, 635.95 + dz], [-158.45 + dz * 2, FL + 1.24, 635.95], 0.009, [0.2, 0.2, 0.22], 6);
        Ls(-158.45 + dz, FL + 0.99, 635.95 + dz, [[0, 0], [0.03, 0.01], [0.035, 0.03], [0, 0.03]], STEEL, 10);
      }
    }
    // the curved glass over the tubs, and the ends
    const arc = hi ? 6 : 1;
    for (let k = 0; k < arc; k++) {
      const a0 = (k / arc) * Math.PI / 2, a1 = ((k + 1) / arc) * Math.PI / 2;
      const p = (a) => [-157.7 - (1 - Math.cos(a)) * 0.65, FL + 0.95 + Math.sin(a) * 0.45];
      const [x0, y0] = p(a0), [x1, y1] = p(a1);
      B.quad(B.see, [x0, y0, 636.2], [x0, y0, 646], [x1, y1, 646], [x1, y1, 636.2], [0.6, 0.68, 0.72]);
      for (const z of [636.2, 646]) B.tri(R, [-158.6, FL + 0.95, z], [x0, y0, z], [x1, y1, z], [0.9, 0.9, 0.9]);
    }
    B.tri(R, [-158.6, FL + 0.95, 636.2], [-158.35, FL + 1.4, 636.2], [-158.6, FL + 1.4, 636.2], [0.9, 0.9, 0.9]);
    B.tri(R, [-158.6, FL + 0.95, 646], [-158.35, FL + 1.4, 646], [-158.6, FL + 1.4, 646], [0.9, 0.9, 0.9]);
    // the donut case on its wooden counter: glazed, frosted and chocolate rings on two shelves, sprinkles on some
    B.box(-158.6, -157.7, FL, FL + 0.95, 633.5, 635.6, WOOD, R);
    if (hi) for (const [z0, z1] of [[633.6, 634.5], [634.6, 635.5]]) {
      B.box(-157.7, -157.68, FL + 0.12, FL + 0.16, z0, z1, WOOD.map((v) => v * 1.3), R);
      B.box(-157.7, -157.68, FL + 0.8, FL + 0.84, z0, z1, WOOD.map((v) => v * 1.3), R);
      for (const z of [z0, z1 - 0.04]) B.box(-157.7, -157.68, FL + 0.16, FL + 0.8, z, z + 0.04, WOOD.map((v) => v * 1.3), R);
    }
    B.box(-158.55, -157.75, FL + 0.95, FL + 1.5, 633.55, 635.55, [0.6, 0.68, 0.72], B.see);
    if (hi) for (const [x, y] of [[-157.75, FL + 1.5], [-158.55, FL + 1.5], [-157.75, FL + 0.95]]) rod(B, R, [x, y, 633.55], [x, y, 635.55], 0.012, STEEL, 6);
    B.box(-158.5, -157.8, FL + 1.2, FL + 1.21, 633.6, 635.5, [0.85, 0.85, 0.85], R);
    const DONUT = [[0.62, 0.38, 0.18], [0.92, 0.56, 0.66], [0.3, 0.17, 0.1], [0.95, 0.9, 0.8]];
    const ring = [[0.03, 0.015], [0.045, 0], [0.065, 0.006], [0.075, 0.025], [0.065, 0.042], [0.045, 0.048], [0.03, 0.035], [0.03, 0.015]];
    const nd = hi ? 24 : 12;
    for (let k = 0; k < nd; k++) {
      const half = nd / 2, sh = k < half ? FL + 0.96 : FL + 1.215, i = k % half, rows = hi ? 6 : 3;
      const z = 633.75 + (i % rows) * (1.7 / rows), x = -158.35 + Math.floor(i / rows) * 0.3, c = DONUT[k % 4];
      Ls(x, sh, z, ring, [0.78, 0.52, 0.26], 14);
      if (!hi) continue;
      // the icing over its top half, and sprinkles on the pink
      Ls(x, sh + 0.024, z, [[0.032, 0.012], [0.047, 0.022], [0.066, 0.022], [0.077, 0.004], [0.077, 0.0], [0.07, 0.016], [0.05, 0.026], [0.034, 0.014]], c, 14);
      if (k % 4 === 1) for (let j = 0; j < 7; j++) {
        const a = j * 0.9 + k, r = 0.05;
        B.box(x + Math.cos(a) * r - 0.005, x + Math.cos(a) * r + 0.005, sh + 0.048, sh + 0.052, z + Math.sin(a) * r - 0.003, z + Math.sin(a) * r + 0.003, [[0.95, 0.2, 0.3], [0.2, 0.5, 0.9], [0.95, 0.85, 0.2]][j % 3], R);
      }
    }
    // the register's stand between them, and the register
    B.box(-158.6, -157.7, FL, FL + 0.95, 635.6, 636.2, [0.2, 0.2, 0.22], R);
    B.box(-158.45, -157.9, FL + 0.95, FL + 1.05, 635.65, 636.15, DARK_REG, R);
    if (hi) {
      B.box(-158.4, -158.0, FL + 1.05, FL + 1.09, 635.7, 636.1, [0.25, 0.25, 0.27], R);
      for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) B.box(-158.1 + j * 0.06 - 0.022, -158.1 + j * 0.06 + 0.022, FL + 1.09, FL + 1.1, 635.75 + i * 0.07 - 0.025, 635.75 + i * 0.07 + 0.025, [0.82, 0.82, 0.8], R);
      B.quad(B.lit, [-158.42, FL + 1.12, 635.75], [-158.42, FL + 1.12, 636.05], [-158.3, FL + 1.3, 636.05], [-158.3, FL + 1.3, 635.75], [0.25, 0.42, 0.4]);
      Ls(-158.2, FL + 1.09, 636.08, [[0, 0], [0.04, 0], [0.04, 0.06], [0, 0.06]], [0.95, 0.95, 0.92], 10);
    }
    // the low gates at either end of the counter, into the back
    for (const [z0, z1] of [[632.4, 633.5], [646, 648.2]]) {
      B.box(-158.6, -157.7, FL, FL + 0.95, z0, z1, WHITE, R);
      if (hi) { B.box(-157.7, -157.68, FL + 0.08, FL + 0.9, (z0 + z1) / 2 - 0.006, (z0 + z1) / 2 + 0.006, [0.6, 0.6, 0.6], R); rod(B, R, [-158.6, FL + 0.96, z0], [-158.6, FL + 0.96, z1], 0.015, STEEL, 6); }
    }
    // the back counter, its shake mixers, cones, coffee and cups, under the menu boards
    B.box(PX, PX + 0.65, FL, FL + 0.92, 633, 648, [0.62, 0.64, 0.66], R);
    if (hi) {
      B.box(PX, PX + 0.68, FL + 0.92, FL + 0.96, 633, 648, STEEL, R);
      for (let z = 633.6; z < 648; z += 0.6) B.box(PX + 0.65, PX + 0.665, FL + 0.08, FL + 0.86, z - 0.006, z + 0.006, [0.45, 0.46, 0.48], R);
      for (let z = 633.3; z < 648; z += 0.6) rod(B, R, [PX + 0.68, FL + 0.7, z], [PX + 0.68, FL + 0.7, z + 0.12], 0.008, STEEL, 6);
    }
    for (const z of [637.5, 638.1, 638.7]) {
      B.box(PX + 0.1, PX + 0.3, FL + 0.96, FL + 1.0, z - 0.1, z + 0.1, [0.82, 0.82, 0.8], R);
      B.box(PX + 0.1, PX + 0.18, FL + 1.0, FL + 1.38, z - 0.06, z + 0.06, [0.82, 0.82, 0.8], R);
      B.box(PX + 0.1, PX + 0.38, FL + 1.3, FL + 1.42, z - 0.07, z + 0.07, [0.82, 0.82, 0.8], R);
      if (hi) rod(B, R, [PX + 0.33, FL + 1.3, z], [PX + 0.33, FL + 1.1, z], 0.006, STEEL, 6);
      Ls(PX + 0.33, FL + 0.98, z, [[0.045, 0], [0.065, 0.2], [0.068, 0.205], [0, 0.205]], [0.78, 0.8, 0.82], 14);
    }
    // the cones, stood in clear tubes on the wall, and stacks of cups and lids
    for (const z of [640.2, 640.6, 641.0]) {
      Ls(PX + 0.18, FL + 1.1, z, [[0.06, 0], [0.06, 0.62], [0, 0.62]], [0.75, 0.82, 0.86], 12);
      if (hi) for (let j = 0; j < 8; j++) Ls(PX + 0.18, FL + 1.14 + j * 0.065, z, [[0.01, 0], [0.045, 0.12], [0.05, 0.13], [0, 0.13]], [0.82, 0.6, 0.32], 12);
    }
    for (const [z, c] of [[642, WHITE], [642.3, WHITE], [642.6, [0.2, 0.4, 0.75]]]) Ls(PX + 0.3, FL + 0.96, z, [[0.035, 0], [0.045, 0.32], [0, 0.32]], c, 12);
    // two coffee urns
    for (const z of [644.3, 645.1]) {
      Ls(PX + 0.32, FL + 0.96, z, [[0.16, 0], [0.16, 0.05], [0.13, 0.08], [0.13, 0.58], [0.14, 0.6], [0.1, 0.66], [0.03, 0.7], [0, 0.71]], STEEL, 18);
      if (hi) B.box(PX + 0.44, PX + 0.5, FL + 1.04, FL + 1.1, z - 0.02, z + 0.02, [0.1, 0.1, 0.1], R);
    }
    // a sink
    if (hi) {
      B.box(PX + 0.12, PX + 0.55, FL + 0.9, FL + 0.97, 646.3, 646.9, [0.5, 0.52, 0.55], R);
      rod(B, R, [PX + 0.08, FL + 0.96, 646.6], [PX + 0.08, FL + 1.3, 646.6], 0.014, STEEL, 8);
      rod(B, R, [PX + 0.08, FL + 1.3, 646.6], [PX + 0.3, FL + 1.25, 646.6], 0.012, STEEL, 8);
    }
    // the milk cooler on the south wall: lit inside, glass doors, shelves of gallon and half-gallon jugs
    const u0 = 4.0, u1 = 6.2;
    box(S, u0, u1, FL, FL + 0.12, -1.0, -0.3, [0.2, 0.2, 0.22], R);
    box(S, u0, u1, FL + 1.95, FL + 2.1, -1.0, -0.3, WHITE, R);
    for (const u of [u0, u1 - 0.06]) box(S, u, u + 0.06, FL, FL + 2.1, -1.0, -0.3, WHITE, R);
    box(S, u0 + 0.06, u1 - 0.06, FL + 0.12, FL + 1.95, -0.36, -0.3, [0.42, 0.46, 0.48], B.lit);
    for (let r = 0; r < 4; r++) {
      const y = FL + 0.14 + r * 0.45;
      box(S, u0 + 0.06, u1 - 0.06, y, y + 0.02, -0.95, -0.36, STEEL, R);
      for (let k = 0; k < 7; k++) {
        const u = u0 + 0.22 + k * 0.29, cap = [[0.85, 0.15, 0.12], [0.15, 0.35, 0.8], [0.2, 0.6, 0.25], [0.9, 0.6, 0.1]][(k + r) % 4];
        for (const d of [-0.5, -0.8]) {
          const [x, , z] = P(S, u, 0, d);
          if (!hi) { B.box(x - 0.08, x + 0.08, y + 0.02, y + 0.3, z - 0.08, z + 0.08, [0.95, 0.95, 0.93], R); continue; }
          const big = r < 2;
          lathe(B, R, x, y + 0.02, z, (big ? [[0, 0], [0.075, 0], [0.08, 0.02], [0.08, 0.2], [0.06, 0.25], [0.025, 0.28], [0.022, 0.3], [0, 0.3]]
            : [[0, 0], [0.06, 0], [0.064, 0.015], [0.064, 0.16], [0.045, 0.2], [0.02, 0.22], [0.018, 0.24], [0, 0.24]]), [0.96, 0.96, 0.94], 14, 1, 0.85);
          lathe(B, R, x, y + (big ? 0.3 : 0.24), z, [[0, 0], [0.025, 0], [0.025, 0.025], [0, 0.025]], cap, 10);
        }
      }
    }
    for (const [a, b] of [[u0 + 0.06, (u0 + u1) / 2], [(u0 + u1) / 2, u1 - 0.06]]) {
      box(S, a + 0.03, b - 0.03, FL + 0.18, FL + 1.9, -1.0, -0.99, [0.6, 0.68, 0.72], B.see);
      for (const [p, q, r0, r1] of [[a, a + 0.04, FL + 0.12, FL + 1.95], [b - 0.04, b, FL + 0.12, FL + 1.95], [a, b, FL + 0.12, FL + 0.18], [a, b, FL + 1.9, FL + 1.95]]) box(S, p, q, r0, r1, -1.02, -0.98, [0.12, 0.12, 0.13], R);
      if (hi) { const [x, , z] = P(S, b - 0.1, 0, -1.04); rod(B, R, [x, FL + 0.8, z], [x, FL + 1.3, z], 0.012, STEEL, 8); }
    }
    // a donut and a coffee before the one at the table, a dish of ice cream on the window counter
    tableFood(B, R, CHAIRS[1][0], FL + 0.76, CHAIRS[1][1], CHAIRS[1][2], CHAIRS[1][3], 'donut', 'paper');
    { const [x, , z] = P(E, 8.65, 0, -0.5); tableFood(B, R, x - E.nx * 0.42, FL + 1.05, z - E.nz * 0.42, E.nx, E.nz, 'ice', null); }
    // the window counter under the Ashley window, and its four stools
    box(E, 6.9, 11.3, FL + 1.0, FL + 1.05, -0.75, -0.3, WOOD.map((v) => v * 1.2), R);
    if (hi) for (const u of [7.2, 9.1, 11.0]) box(E, u - 0.02, u + 0.02, FL + 0.75, FL + 1.0, -0.5, -0.3, [0.15, 0.15, 0.16], R);
    for (const [x, , z] of STOOLS) {
      if (!hi) { B.box(x - 0.17, x + 0.17, FL, FL + 0.76, z - 0.17, z + 0.17, [0.2, 0.24, 0.5], R); continue; }
      lathe(B, R, x, FL, z, [[0, 0], [0.22, 0], [0.22, 0.02], [0.05, 0.04], [0, 0.04]], [0.15, 0.15, 0.16], 18);
      rod(B, R, [x, FL + 0.03, z], [x, FL + 0.7, z], 0.028, STEEL, 10);
      for (let j = 0; j < 12; j++) { const a0 = (j / 12) * Math.PI * 2, a1 = ((j + 1) / 12) * Math.PI * 2; rod(B, R, [x + Math.cos(a0) * 0.16, FL + 0.28, z + Math.sin(a0) * 0.16], [x + Math.cos(a1) * 0.16, FL + 0.28, z + Math.sin(a1) * 0.16], 0.01, STEEL, 5); }
      lathe(B, R, x, FL + 0.68, z, [[0, 0], [0.17, 0], [0.19, 0.03], [0.19, 0.07], [0.17, 0.09], [0, 0.095]], WD_BLUE, 20);
    }
    // a little round table and two chairs
    {
      const [x, z] = TBL;
      Ls(x, FL, z, [[0, 0], [0.24, 0], [0.24, 0.02], [0.04, 0.05], [0.03, 0.7], [0.36, 0.71], [0.37, 0.74], [0.36, 0.76], [0, 0.76]], [0.88, 0.88, 0.86], 24);
      for (const [cx, cz, fx, fz] of CHAIRS) {
        if (!hi) { B.box(cx - 0.2, cx + 0.2, FL, FL + 0.47, cz - 0.2, cz + 0.2, [0.25, 0.18, 0.12], R); continue; }
        lathe(B, R, cx, FL + 0.43, cz, [[0, 0], [0.2, 0], [0.21, 0.02], [0.2, 0.04], [0, 0.045]], [0.3, 0.2, 0.12], 20);
        for (const [lx, lz] of [[0.14, 0.14], [-0.14, 0.14], [0.14, -0.14], [-0.14, -0.14]]) rod(B, R, [cx + lx, FL + 0.43, cz + lz], [cx + lx * 1.2, FL, cz + lz * 1.2], 0.014, [0.25, 0.17, 0.1], 6);
        // its bentwood back, a hoop behind the sitter
        const bx = cx - fx * 0.19, bz = cz - fz * 0.19, sx = -fz, sz = fx;
        let prev = null;
        for (let j = 0; j <= 10; j++) {
          const a = (j / 10) * Math.PI, pt = [bx + sx * Math.cos(a) * 0.17 - fx * Math.sin(a) * 0.03, FL + 0.46 + Math.sin(a) * 0.42, bz + sz * Math.cos(a) * 0.17 - fz * Math.sin(a) * 0.03];
          if (prev) rod(B, R, prev, pt, 0.012, [0.3, 0.2, 0.12], 6);
          prev = pt;
        }
      }
    }
    // a waste bin by the side door
    { const [x, , z] = P(E, 5.9, FL, -0.55); Ls(x, FL, z, [[0, 0], [0.18, 0], [0.2, 0.7], [0.21, 0.72], [0.17, 0.74], [0, 0.74]], [0.32, 0.34, 0.36], 16); }
  };
  // Ashley St: the side door up its steps, the big window over a block ledge of pots, neon in it
  const swE = walk(E, 3.7) - g, swEw = walk(E, 9) - g;
  K.door(E, 3.2, 4.25, FL, DOOR, WD_BLUE, { part: 'frame' });
  K.steps(E, 3.2, 4.25, g + swE, FL);
  K.win(E, 7.0, 11.2, WIN0, WIN1, WD_BLUE, { cols: 2 });
  box(E, 6.6, 11.6, g + swEw - 0.2, g + swEw + 0.48, 0, 0.42, WD_BLOCK, B.rock);
  box(E, 6.56, 11.64, g + swEw + 0.48, g + swEw + 0.54, -0.02, 0.46, [0.68, 0.67, 0.64]);
  for (const [u, fl] of [[7.0, [0.9, 0.3, 0.4]], [8.6, null], [10.1, [0.95, 0.85, 0.3]], [11.2, [0.9, 0.5, 0.6]]]) K.pot(...P(E, u, g + swEw + 0.54, 0.22), 0.17, [0.22, 0.38, 0.15], fl);
  wallSign(B, E, 7.25, 8.95, WIN0 + 0.75, WIN0 + 1.32, -0.24, 'neonShakes', 1);
  wallSign(B, E, 9.35, 11.0, WIN0 + 0.75, WIN0 + 1.3, -0.24, 'neonOpen', -1); // lit only while it's open
  // Madison St: two windows (ICE CREAM in the first) and a door to the back room
  const swN = walk(N, 12.1) - g;
  K.win(N, 3.0, 6.4, WIN0, WIN1, WD_BLUE, { cols: 2 });
  K.win(N, 7.6, 10.0, WIN0, WIN1, WD_BLUE);
  K.door(N, 11.6, 12.6, FL, DOOR, WD_BLUE);
  K.steps(N, 11.6, 12.6, g + swN, FL);
  wallSign(B, N, 3.4, 6.0, WIN0 + 0.7, WIN0 + 1.22, -0.24, 'neonIce', 1);
  // the corner: its door up three steps, 602 over it on a blue panel
  const swC = walk(C, C.L / 2) - g;
  K.door(C, C.L / 2 - 0.6, C.L / 2 + 0.6, FL, DOOR + 0.05, WD_BLUE, { lights: [3, 3], part: 'frame' });
  K.steps(C, C.L / 2 - 0.6, C.L / 2 + 0.6, g + swC, FL);
  box(C, C.L / 2 - 0.62, C.L / 2 + 0.62, DOOR + 0.1, DOOR + 0.52, 0, 0.04, WD_BLUE);
  wallSign(B, C, C.L / 2 - 0.36, C.L / 2 + 0.36, DOOR + 0.14, DOOR + 0.5, 0.045, 'num602', 0.3);
  // navy dome awnings over every opening, lettered over the corner and the big windows
  K.dome(C, C.L / 2 - 0.95, C.L / 2 + 0.95, DOOR + 1.35, 0.8, 1.0, WD_NAVY, 'dairyBig', 0.62);
  K.dome(E, 3.0, 4.45, DOOR + 0.85, 0.7, 0.85, WD_NAVY, null);
  K.dome(E, 6.8, 11.4, WIN1 + 0.85, 0.75, 0.95, WD_NAVY, 'dairySmall', 0.36);
  K.dome(N, 2.8, 6.6, WIN1 + 0.85, 0.75, 0.95, WD_NAVY, 'dairySmall', 0.36);
  K.dome(N, 7.4, 10.2, WIN1 + 0.85, 0.75, 0.95, WD_NAVY, null);
  K.dome(N, 11.4, 12.8, DOOR + 0.85, 0.7, 0.85, WD_NAVY, null);
  // blue barn lamps over the awnings
  const LAMP = [0.1, 0.24, 0.55];
  for (const [e, u] of [[E, 3.72], [E, 8.0], [E, 10.2], [N, 4.7], [N, 8.8], [N, 12.1]]) K.gooseneck(e, u, TOP - 0.05, LAMP, 0.5);
  // old milk cans on brackets either side of the corner
  const can = [[0, 0], [0.15, 0], [0.165, 0.03], [0.165, 0.4], [0.15, 0.47], [0.09, 0.56], [0.08, 0.64], [0.105, 0.66], [0.105, 0.7], [0, 0.7]];
  for (const [e, u] of [[E, E.L - CUT - 0.55], [N, CUT + 0.55]]) {
    box(e, u - 0.22, u + 0.22, FL + 0.82, FL + 0.87, 0, 0.38, [0.1, 0.1, 0.1]);
    rod(B, B.stone, P(e, u, FL + 0.6, 0.01), P(e, u, FL + 0.84, 0.34), 0.015, [0.1, 0.1, 0.1]);
    lathe(B, B.stone, ...P(e, u, FL + 0.87, 0.2), can, [0.6, 0.62, 0.6], 18);
    lathe(B, B.stone, ...P(e, u, FL + 1.25, 0.2), [[0.166, 0], [0.17, 0.02], [0.166, 0.04]], [0.48, 0.5, 0.48], 18);
  }
  // a string of lights round the parapet on the two streets
  const hook = (e, u) => P(e, u, PAR - 0.15, 0.06);
  const hooks = [];
  for (let u = 15; u >= CUT; u -= 3.3) hooks.push(hook(N, u));
  hooks.push(hook(N, CUT), hook(C, C.L / 2), hook(E, E.L - CUT));
  for (let u = E.L - CUT - 3.2; u > 0; u -= 3.2) hooks.push(hook(E, u));
  K.string(hooks, 0.2);
  // white picnic tables on the Madison sidewalk by the back room, three in a row along the wall (each its own distance
  // out from it, as the wall runs a little off square)
  for (const x of [-166.4, -170.6, -174.8]) { const z = 630.75 + (x + 168.5) * -0.034; K.picnic(x, z, 1, -0.034, groundHeight(x, z), [0.92, 0.92, 0.9]); }
  // the ground between the shop and the sidewalks paved, not lawn: the sidewalk's own flags (B.pave, drawn in the
  // sidewalk's material by buildMoreLandmarks) laid over the town's lawn (LIFT.lawn) from
  // the walls out to the sidewalk's edge, along Ashley, round the corner and along Madison, a metre at a time so it
  // follows the ground
  {
    const cy = (x, z) => groundHeight(x, z) + LIFT.lawn + 0.012;
    const band = (i0, i1, o0, o1) => {
      const n = Math.max(1, Math.ceil(Math.hypot(i1[0] - i0[0], i1[1] - i0[1])));
      const at = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
      for (let k = 0; k < n; k++) {
        const a = at(i0, i1, k / n), b = at(i0, i1, (k + 1) / n), c = at(o0, o1, (k + 1) / n), d = at(o0, o1, k / n);
        for (const q of [a, b, c, a, c, d]) B.pave.push(q[0], cy(...q), q[1]);
      }
    };
    // (a hand's width over the sidewalk's edge, so no thread of lawn shows at the seam)
    const SEo = [-148.9, 649.5], NEo = [-149.0, 633.9], Co = [-149.8, 630.4], Mo = [nc[0], 630.4 + (nc[0] + 150) * -0.026], NWo = [NW[0], 630.4 + (NW[0] + 150) * -0.026];
    band([SE[0], SE[1] + 1], ec, SEo, NEo);
    band(ec, ec, NEo, Co);
    band(ec, nc, Co, Mo);
    band(nc, NW, Mo, NWo);
  }
  // and a picnic table out before each of the two side awnings, the Ashley window's and the ICE CREAM window's,
  // along the wall; knocked flying by a car
  for (const [e, u] of [[E, 9.1], [N, 4.7]]) {
    const [x, , z] = P(e, u, 0, 1.75), along = Math.abs(e.tx) > Math.abs(e.tz);
    const draw = (B, K) => K.picnic(x, z, e.tx, e.tz, groundHeight(x, z) + LIFT.lawn + 0.012, [0.92, 0.92, 0.9]);
    if (B.knocks) B.knocks.push({ kind: 'picnic', x, z, hx: along ? 0.95 : 0.85, hz: along ? 0.85 : 0.95, height: 0.8, draw });
    else draw(B, K);
  }

  // Walked into by the corner door and the Ashley side door (the Madison door is the back room's, kept shut): the shop
  // floor from the back counter to the street walls, its fittings, the doors' leaves that swing (buildWalkIns)
  B.walkIns.push({
    name: 'Washtenaw Dairy', key: 'Dairy', furnish,
    rooms: [{ ring: clipRingX(inner, PX), floor: FL, ceil: TOP - 0.3 }],
    decks: [{ ring: shell, top: FL }, ...stepDecks(E, 3.2, 4.25, g + swE, FL), ...stepDecks(C, C.L / 2 - 0.6, C.L / 2 + 0.6, g + swC, FL), ...stepDecks(N, 11.6, 12.6, g + swN, FL)],
    doors: [
      { e: C, u0: C.L / 2 - 0.6, u1: C.L / 2 + 0.6, y0: FL, d: -0.2, leaf: (B, T) => shopKit(B, T).door(C, C.L / 2 - 0.6, C.L / 2 + 0.6, FL, DOOR + 0.05, WD_BLUE, { lights: [3, 3], part: 'leaf' }) },
      { e: E, u0: 3.2, u1: 4.25, y0: FL, d: -0.2, leaf: (B, T) => shopKit(B, T).door(E, 3.2, 4.25, FL, DOOR, WD_BLUE, { part: 'leaf' }) }
    ]
  });
  // the places to sit: the stools at the window counter (facing the window) and the two chairs at the table
  const stools = STOOLS.map(([x, , z]) => seatAt(B, x, FL + 0.8, z, E.nx, E.nz, 'stool'));
  const chairs = CHAIRS.map(([x, z, fx, fz]) => seatAt(B, x, FL + 0.47, z, fx, fz, 'chair'));
  // who's there while it's open: one behind the dipping cabinet scooping, up and down it, one at the register; a
  // customer paying, one leaning over the glass choosing and one waiting behind, one with a cone by the door, one at
  // the window counter and one at the table
  const WEST = -Math.PI / 2, EAST = Math.PI / 2, wy = Math.atan2(E.nx, E.nz);
  const dairy = B.walkIns[B.walkIns.length - 1];
  dairy.open = () => dairyHours(LIFE);
  dairy.people = [
    inShop(-158.95, 640.6, EAST, 'counter', { h: 0.97, role: 'staff', roam: [2.6, 0, 1] }),
    inShop(-158.95, 635.9, EAST, 'counter', { h: 1.05, role: 'staff' }),
    inShop(-157.2, 635.9, WEST, 'counter', { h: 1.05 }),
    inShop(-157.15, 638.6, WEST, 'lean'),
    inShop(-156.2, 637.5, WEST - 0.35, 'stand', { hold: 'donut' }),
    inShop(-155.6, 643.8, -2.3, 'drink', { hold: 'cone' }),
    inShop(STOOLS[1][0], STOOLS[1][2], wy, 'bar', { h: 0.8, seat: stools[1] }),
    inShop(CHAIRS[1][0], CHAIRS[1][1], Math.atan2(CHAIRS[1][2], CHAIRS[1][3]), 'sit', { h: 0.47, table: true, seat: chairs[1] })
  ];
  for (const p of dairy.people) p.y = FL;
  // Its colliders: the walls (open at the two doors), the partition to the back room, the roof (a deck, stood on), the
  // counters, the cooler, the window counter and the table
  const cols = [
    ...wallColliders(E, 0, E.L - CUT, g - 1, PAR, 0.3, [[3.2, 4.25, DOOR]]),
    ...wallColliders(C, 0, C.L, g - 1, PAR, 0.3, [[C.L / 2 - 0.6, C.L / 2 + 0.6, DOOR + 0.05]]),
    ...wallColliders(N, CUT, N.L, g - 1, PAR, 0.3),
    ...wallColliders(S, 0, S.L, g - 1, PAR, 0.3),
    ...wallColliders(W, 0, W.L, g - 1, PAR, 0.3),
    polyCollider([[PX - 0.15, 632.3], [PX, 632.3], [PX, 649], [PX - 0.15, 649]], FL - 1, TOP),
    polyCollider(ringPairs(shell), TOP - 0.3, TOP, { deck: true }),
    polyCollider([[-158.65, 632.3], [-157.65, 632.3], [-157.65, 648.3], [-158.65, 648.3]], FL - 0.5, FL + 1.5),
    polyCollider([[4.0, -1.05], [6.2, -1.05], [6.2, -0.3], [4.0, -0.3]].map(([u, d]) => { const p = P(S, u, 0, d); return [p[0], p[2]]; }), FL - 0.5, FL + 2.1),
    polyCollider([[6.9, -0.78], [11.3, -0.78], [11.3, -0.3], [6.9, -0.3]].map(([u, d]) => { const p = P(E, u, 0, d); return [p[0], p[2]]; }), FL + 0.9, FL + 1.06),
    polyCollider([[TBL[0] - 0.38, TBL[1] - 0.38], [TBL[0] + 0.38, TBL[1] - 0.38], [TBL[0] + 0.38, TBL[1] + 0.38], [TBL[0] - 0.38, TBL[1] + 0.38]], FL - 0.5, FL + 0.76)
  ];
  return { s, maxY: PAR + 0.1, colliders: cols };
}

// Argus Farm Stop, 325 W Liberty (at Second St): a 1930s filling station (a Gulf, later a Sunoco, shut about 2007)
// made a year-round farmers' market in 2014. One storey of mustard-yellow painted block under a flat roof, its front on
// the old pump apron toward Liberty: Farm Stop painted in brown on the high front parapet under black gooseneck lamps,
// a long forest-green awning over the shop windows and red door, a square stack at the back. Beside it, to the east, a
// brick building of the same height, and out in front of its west part, long and narrow, jutting out toward Liberty
// well past the shop's front, the glass greenhouse room built over the old patio, a lean-to on slim black frames against the brick, with its own green
// awning and plants inside.
// Produce and flower tables on the apron, a chalkboard, yellow parking blocks. Up on the roof behind the sign stand
// the painted plywood cut-outs of a black and white cow, a pink pig and a white hen, side by side, all facing Second St, on
// wooden props. (As the reference photos show it, and the person's own photo for the cow and the pig.)
const AR_YELLOW = [0.86, 0.68, 0.2];
const AR_GREEN = [0.13, 0.26, 0.18];
const AR_RED = [0.62, 0.1, 0.08];
const AR_BLACK = [0.07, 0.075, 0.075];
const AR_WOOD = [0.5, 0.36, 0.22];
const PRODUCE = [[0.72, 0.1, 0.08], [0.9, 0.5, 0.08], [0.34, 0.55, 0.16], [0.9, 0.78, 0.2], [0.42, 0.14, 0.3], [0.5, 0.34, 0.16]];
// Argus Farm Stop's parking spaces on its apron (two, nosed in toward the shop): the one with a car parked in it
// (parked-cars.js: main.js)
const ARGUS_STALLS = [{ x: -313.07, z: 61.9, yaw: 0 }];
function argusLiberty(B, T) {
  const s = surveyAt(-311, 76);
  if (!s) return null;
  const K = shopKit(B, T), { box, P } = K;
  const g = groundOf(s.ring) - 0.3;
  const FL = groundHeight(-311, 68) + 0.18, TOP = FL + 3.7, PAR = TOP + 0.55, SIGN = TOP + 1.35;
  const lining = { col: [0.66, 0.78, 0.56], m: B.room }; // (painted a pale green inside)
  const wall = (e, u0, u1, y1, holes = [], col = AR_YELLOW) => holedWall(T, e, u0, u1, g - 0.4, y1, holes, 0.25, col, B.paint, lining);
  // the shop (the yellow block): x -314.5..-308.5 from the front (z 70.5) back. East of it the brick building, x
  // -308.5..-301 from z 71.5 back, the produce room; in front of its west part the greenhouse, x -308.5..-303.5, z
  // 63.5..71.5, jutting out 7 m past the shop's front. The shop opens wide into the produce room, its coffee bar running
  // on through the opening to end in the produce room's register. From the shop a doorway in its east wall, by the coffee bar, leads into the produce room, and from
  // that a doorway in its front wall into the greenhouse
  const BRICK = [0.62, 0.36, 0.26];
  const F = wallFrame(-314.5, 70.5, -308.5, 70.5, 0, -1);
  const Wst = wallFrame(-314.5, 81.5, -314.5, 70.5, -1, 0);
  const Bk = wallFrame(-301, 81.5, -314.5, 81.5, 0, 1);
  const Es = wallFrame(-301, 71.5, -301, 81.5, 1, 0);
  const Mid = wallFrame(-308.5, 71.5, -301, 71.5, 0, -1); // the brick building's front, into the greenhouse
  const Gs = wallFrame(-308.5, 70.5, -308.5, 81.5, 1, 0); // the shop's east wall, to the greenhouse and the produce room
  const FH = [[0.45, 3.2, FL + 0.55, FL + 2.55], [3.55, 4.55, FL, FL + 2.2], [4.85, 5.65, FL + 0.55, FL + 2.55]];
  const GSD = [1.25, 4.5]; // (the doorway from the shop into the produce room, along Gs)
  wall(F, 0, 6, SIGN, FH);
  wall(Wst, 0, 11, PAR);
  wall(Bk, 0, 7.5, PAR, [], BRICK);
  wall(Bk, 7.5, 13.5, PAR);
  wall(Es, 0, 10, PAR, [], BRICK);
  wall(Mid, 0, 7.5, PAR, [[1.5, 3.5, FL, FL + 2.4]], BRICK);
  wall(Gs, 0, 11, PAR, [[GSD[0], GSD[1], FL, FL + 2.4]]);
  // (the produce room's side of the shop's wall, painted as its own walls are)
  for (const [z0, z1, y0] of [[75.0, 81.25, FL], [71.75, 75.0, FL + 2.4]]) B.box(-308.26, -308.24, y0, TOP - 0.25, z0, z1, [0.66, 0.78, 0.56], B.room);
  // copings: green metal along the parapets, the front's raised to carry the sign
  box(F, -0.05, 6.05, SIGN, SIGN + 0.07, -0.3, 0.06, AR_GREEN);
  for (const e of [Wst, Bk, Es, Mid]) box(e, -0.05, e.L + 0.05, PAR, PAR + 0.06, -0.3, 0.06, AR_GREEN);
  box(Gs, 0, 3, PAR, PAR + 0.06, -0.3, 0.06, AR_GREEN);
  B.prism([-314.25, 70.75, -308.75, 70.75, -308.75, 71.75, -301.25, 71.75, -301.25, 81.25, -314.25, 81.25], TOP - 0.2, TOP, [0.3, 0.3, 0.31]);
  // the stack at the back of the shop
  B.box(-310.3, -309.6, TOP, TOP + 2.0, 75.4, 76.1, [0.1, 0.13, 0.11]);
  B.box(-310.36, -309.54, TOP + 1.9, TOP + 2.05, 75.34, 76.16, [0.16, 0.18, 0.17]);
  // The cow and the pig on the roof: flat plywood cut-outs 4 cm thick, painted both sides (the cow's black patches,
  // pink muzzle and udder; the pig's snout, eye and hooves), propped on posts behind. Drawn facing -u (toward Second
  // St) in their own [x, y] (x toward the head, y up from the hooves), centred on u = uc, d back from the sign's face.
  const cutout = (uc, d, y0, outline, col, paint) => {
    const W = (x, y, dd) => P(F, uc - x, y0 + y, dd);
    const face = (pts, c, off) => {
      const v = pts.map(([x, y]) => new THREE.Vector2(x, y));
      for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(v, [])) {
        for (const sd of [1, -1]) B.tri(B.stone, W(v[i].x, v[i].y, d + sd * off), W(v[j].x, v[j].y, d + sd * off), W(v[k].x, v[k].y, d + sd * off), c);
      }
    };
    face(outline, col, 0.02);
    for (let i = 0; i < outline.length; i++) {
      const [ax, ay] = outline[i], [bx, by] = outline[(i + 1) % outline.length];
      B.quad(B.stone, W(ax, ay, d - 0.02), W(bx, by, d - 0.02), W(bx, by, d + 0.02), W(ax, ay, d + 0.02), col.map((v) => v * 0.85));
    }
    for (const [pts, c] of paint) face(pts, c, 0.024);
    // two posts down to the roof behind it and a brace to each
    for (const x of [-0.5, 0.5]) {
      box(F, uc - x - 0.045, uc - x + 0.045, TOP, y0 + 0.9, d - 0.11, d - 0.02, [0.55, 0.42, 0.28]);
      rod(B, B.stone, W(x, 0.6, d - 0.07), P(F, uc - x, TOP, d - 1.0), 0.03, [0.55, 0.42, 0.28], 4);
    }
  };
  // a blob of paint: an uneven oval round (cx, cy)
  const blob = (cx, cy, rx, ry, seed, n = 14) => Array.from({ length: n }, (_, k) => {
    const a = (k / n) * Math.PI * 2, w = 1 + 0.22 * Math.sin(a * 3 + seed) + 0.12 * Math.sin(a * 5 + seed * 2.3);
    return [cx + Math.cos(a) * rx * w, cy + Math.sin(a) * ry * w];
  });
  const COW = [[-0.6, 1.48], [-1.15, 1.47], [-1.22, 1.43], [-1.29, 1.27], [-1.31, 0.8], [-1.36, 0.68], [-1.3, 0.62], [-1.25, 0.66],
    [-1.26, 0.8], [-1.25, 1.22], [-1.2, 1.15], [-1.18, 1.0], [-1.1, 0.8], [-1.05, 0.6], [-1.02, 0.1], [-1.04, 0], [-0.86, 0], [-0.88, 0.1],
    [-0.85, 0.55], [-0.72, 0.58], [-0.69, 0.08], [-0.71, 0], [-0.54, 0], [-0.56, 0.1], [-0.55, 0.62], [-0.42, 0.62], [-0.36, 0.5],
    [-0.2, 0.5], [-0.15, 0.6], [0.36, 0.6], [0.4, 0.55], [0.42, 0.1], [0.4, 0], [0.56, 0], [0.56, 0.1], [0.6, 0.58], [0.7, 0.56],
    [0.72, 0.1], [0.7, 0], [0.86, 0], [0.86, 0.1], [0.85, 0.66], [0.96, 0.85], [1.06, 0.98], [1.25, 0.96], [1.42, 0.94], [1.5, 1.01],
    [1.5, 1.14], [1.38, 1.32], [1.3, 1.42], [1.27, 1.47], [1.12, 1.53], [1.17, 1.42], [1.0, 1.4], [0.6, 1.47], [0, 1.44]];
  const BLACK = [0.05, 0.05, 0.05], COW_PINK = [0.9, 0.62, 0.6];
  cutout(3.55, -0.75, SIGN - 0.08, COW, [0.95, 0.94, 0.9], [
    [blob(-0.78, 1.12, 0.3, 0.24, 1), BLACK], [blob(-0.05, 1.2, 0.34, 0.17, 2.5), BLACK], [blob(0.55, 0.95, 0.2, 0.22, 4), BLACK],
    [blob(-0.35, 0.8, 0.14, 0.1, 5.5), BLACK], [blob(0.15, 0.78, 0.12, 0.09, 7), BLACK],
    [[[1.06, 1.0], [1.26, 0.98], [1.36, 1.04], [1.35, 1.3], [1.26, 1.44], [1.12, 1.44], [1.02, 1.3]], BLACK],
    [[[1.37, 0.96], [1.48, 1.02], [1.48, 1.13], [1.39, 1.13]], COW_PINK],
    [[[-0.4, 0.6], [-0.35, 0.52], [-0.21, 0.52], [-0.17, 0.6]], COW_PINK],
    [[[-1.34, 0.66], [-1.3, 0.63], [-1.26, 0.67], [-1.27, 0.76], [-1.31, 0.78]], BLACK],
    ...[-0.95, -0.62, 0.48, 0.78].map((x) => [[[x - 0.08, 0], [x + 0.08, 0], [x + 0.08, 0.08], [x - 0.08, 0.08]], BLACK]),
    [blob(1.28, 1.24, 0.03, 0.03, 0, 8), [0.95, 0.94, 0.9]]
  ]);
  const PIG = [[-0.3, 1.04], [-0.8, 0.95], [-0.86, 0.9], [-0.95, 0.96], [-0.99, 0.9], [-0.93, 0.84], [-0.86, 0.84], [-0.86, 0.7],
    [-0.73, 0.45], [-0.7, 0], [-0.55, 0], [-0.52, 0.4], [-0.4, 0.42], [-0.38, 0], [-0.24, 0], [-0.22, 0.38], [0.26, 0.36], [0.28, 0],
    [0.42, 0], [0.44, 0.36], [0.52, 0.36], [0.55, 0], [0.69, 0], [0.68, 0.42], [0.78, 0.5], [0.92, 0.57], [0.99, 0.6], [0.99, 0.8],
    [0.9, 0.83], [0.8, 0.95], [0.77, 1.05], [0.62, 1.13], [0.66, 0.98], [0.3, 1.05]];
  const PIG_DARK = [0.78, 0.42, 0.48];
  cutout(0.95, -0.95, SIGN - 0.08, PIG, [0.95, 0.64, 0.68], [
    [[[0.93, 0.6], [0.985, 0.62], [0.985, 0.79], [0.93, 0.8]], PIG_DARK],
    [blob(0.8, 0.82, 0.035, 0.035, 0, 8), BLACK],
    [[[0.64, 0.99], [0.75, 1.03], [0.63, 1.09]], PIG_DARK],
    ...[-0.62, -0.31, 0.35, 0.62].map((x) => [[[x - 0.075, 0], [x + 0.075, 0], [x + 0.075, 0.07], [x - 0.075, 0.07]], [0.45, 0.32, 0.32]])
  ]);
  // and the white hen to the left of them (seen from the front: east of the cow), red comb and wattle, yellow beak and
  // legs, her tail up behind
  const HEN = [[-0.08, 0.2], [-0.04, 0.19], [-0.05, 0], [0.03, 0], [0.02, 0.18], [0.1, 0.18], [0.11, 0], [0.19, 0], [0.18, 0.2],
    [0.32, 0.3], [0.4, 0.45], [0.42, 0.62], [0.45, 0.72], [0.56, 0.74], [0.6, 0.77], [0.52, 0.8], [0.5, 0.86], [0.48, 0.92],
    [0.45, 0.98], [0.42, 0.93], [0.39, 0.99], [0.36, 0.93], [0.33, 0.96], [0.31, 0.88], [0.3, 0.8], [0.24, 0.66], [0.05, 0.6],
    [-0.18, 0.62], [-0.3, 0.75], [-0.38, 0.92], [-0.46, 0.84], [-0.47, 0.62], [-0.4, 0.42], [-0.25, 0.26]];
  const COMB = [0.82, 0.1, 0.08], BEAK = [0.93, 0.7, 0.15];
  cutout(5.5, -0.6, SIGN - 0.08, HEN, [0.96, 0.95, 0.9], [
    [[[0.31, 0.88], [0.33, 0.96], [0.36, 0.93], [0.39, 0.99], [0.42, 0.93], [0.45, 0.98], [0.48, 0.92], [0.46, 0.87]], COMB],
    [blob(0.49, 0.69, 0.03, 0.045, 1, 8), COMB],
    [[[0.5, 0.75], [0.56, 0.74], [0.6, 0.77], [0.52, 0.8]], BEAK],
    [blob(0.42, 0.83, 0.018, 0.018, 0, 8), BLACK],
    [blob(-0.06, 0.42, 0.2, 0.09, 3), [0.84, 0.83, 0.78]],
    [[[-0.04, 0], [0.02, 0], [0.02, 0.18], [-0.04, 0.18]], BEAK],
    [[[0.12, 0], [0.18, 0], [0.18, 0.18], [0.12, 0.18]], BEAK]
  ]);
  // lamps over the front parapet (no lettering on the walls: the person asked for none)
  for (const u of [1.0, 3.0, 5.0]) K.gooseneck(F, u, SIGN - 0.05, AR_BLACK, 0.6, false);
  for (const u of [1.0, 3.0, 5.0]) lampWash(B, P(F, u, TOP + 0.6, 0.03), [F.tx * 1.4, 0, F.tz * 1.4], [0, 0.85, 0], [0.12, 0.09, 0.05]);
  // the shopfront under its long awning: green-framed windows, the red door, a kick plate
  K.win(F, 0.45, 3.2, FL + 0.55, FL + 2.55, AR_GREEN, { cols: 3, bars: [1.55], sill: AR_GREEN });
  K.win(F, 4.85, 5.65, FL + 0.55, FL + 2.55, AR_GREEN, { bars: [1.55], sill: AR_GREEN });
  K.door(F, 3.55, 4.55, FL, FL + 2.2, AR_RED, { lights: [1, 1], panel: 0.6, knob: [0.7, 0.7, 0.68], part: 'frame' });
  K.shed(F, -0.15, 6.15, FL + 2.95, 0.6, 1.65, AR_GREEN);
  // the greenhouse: a block knee wall, slim black posts and rails, glass all round and over, its roof leaning against
  // the brick building; glass too on its west end, where it juts out past the shop's front
  const GF = wallFrame(-308.5, 63.5, -303.5, 63.5, 0, -1), GE = wallFrame(-303.5, 63.5, -303.5, 71.5, 1, 0);
  const GW = wallFrame(-308.5, 70.5, -308.5, 63.5, -1, 0);
  const GD = [14 / 3, 35 / 6]; // (its glass door to the outside, in the west glass toward the street end)
  const KNEE = FL + 0.6, EAVE = FL + 2.85, HIGH = TOP - 0.35;
  for (const [e, n] of [[GF, 4], [GE, 6], [GW, 6]]) {
    for (const [a, b] of e === GW ? [[0, GD[0]], [GD[1], e.L]] : [[0, e.L]]) T.ebox(e, a, b, g - 0.4, KNEE, -0.22, 0, AR_YELLOW, B.paint);
    box(e, -0.02, e.L + 0.02, KNEE, KNEE + 0.05, -0.25, 0.04, [0.62, 0.6, 0.56]);
    const top = (u) => (e === GE ? EAVE + ((HIGH - EAVE) * u) / e.L : e === GW ? EAVE + ((HIGH - EAVE) * (7 - u)) / 8 : EAVE);
    for (let k = 0; k < n; k++) {
      const u0 = (e.L * k) / n, u1 = (e.L * (k + 1)) / n;
      const door = e === GW && k === 4;
      const y0 = door ? FL : KNEE + 0.05;
      // (the door's own glass and frame swing: ghDoor below; over it, a pane to the rail)
      if (door) { B.quad(B.see, P(e, u0, FL + 2.18, -0.1), P(e, u1, FL + 2.18, -0.1), P(e, u1, top(u1), -0.1), P(e, u0, top(u0), -0.1), [0.62, 0.7, 0.7]); continue; }
      const q = [P(e, u0, y0, -0.1), P(e, u1, y0, -0.1), P(e, u1, top(u1), -0.1), P(e, u0, top(u0), -0.1)];
      B.quad(B.see, q[0], q[1], q[2], q[3], [0.62, 0.7, 0.7]);
    }
    for (let k = 0; k <= n; k++) {
      const u = (e.L * k) / n;
      box(e, u - 0.04, u + 0.04, KNEE, top(u), -0.14, -0.06, AR_BLACK);
    }
    // (the rails a hair shallower than the posts, so their faces never lie in the same plane and shimmer)
    for (const y of [KNEE + 0.05, FL + 2.15]) box(e, 0, e.L, y - 0.03, y + 0.03, -0.135, -0.065, AR_BLACK);
    rod(B, B.stone, P(e, 0, top(0), -0.1), P(e, e.L, top(e.L), -0.1), 0.04, AR_BLACK, 4);
  }
  // the glass roof on its rafters, from the eave up to the brick building's wall
  const roofAt = (z) => EAVE + ((HIGH - EAVE) * (z - 63.4)) / 8.1;
  for (let k = 0; k < 4; k++) {
    const x0 = -308.5 + 1.25 * k, x1 = x0 + 1.25;
    B.quad(B.see, [x0, EAVE, 63.4], [x1, EAVE, 63.4], [x1, HIGH, 71.5], [x0, HIGH, 71.5], [0.62, 0.7, 0.7]);
  }
  for (let k = 0; k <= 4; k++) { const x = -308.5 + 1.25 * k; rod(B, B.stone, [x, EAVE + 0.03, 63.4], [x, HIGH + 0.03, 71.5], 0.035, AR_BLACK, 4); }
  for (const z of [66.1, 68.8]) rod(B, B.stone, [-308.5, roofAt(z) + 0.03, z], [-303.5, roofAt(z) + 0.03, z], 0.03, AR_BLACK, 4);
  K.shed(GF, 0.1, 4.9, FL + 2.75, 0.45, 1.25, AR_GREEN, 0.18);
  // inside the greenhouse: a floor of smooth tan concrete, baskets of flowers hung from the roof, lights strung under
  // the glass (its furniture: furnish); inside the shop a wood floor and a ceiling of lit panels
  flatFace(B, B.room, [-308.5, 63.6, -303.6, 63.6, -303.6, 71.4, -308.5, 71.4], FL - 0.02, [0.72, 0.6, 0.46]);
  for (const [x, z] of [[-307.3, 64.9], [-304.7, 66.4], [-307.4, 68.2], [-304.6, 69.6]]) {
    const top = roofAt(z);
    rod(B, B.stone, [x, top, z], [x, top - 0.7, z], 0.006, AR_BLACK, 4);
    K.pot(x, top - 1.05, z, 0.13, [0.2, 0.42, 0.16], [0.92, 0.35, 0.55]);
  }
  for (const z of [65.0, 67.5, 70.0]) K.string([[-308.3, roofAt(z) - 0.3, z], [-303.7, roofAt(z) - 0.3, z]], 0.25);
  flatFace(B, B.room, [-314.25, 70.75, -308.75, 70.75, -308.75, 75.05, -314.25, 75.05], FL - 0.02, [0.5, 0.36, 0.24]);
  flatFace(B, B.room, [-314.25, 75.05, -308.5, 75.05, -308.5, 81.25, -314.25, 81.25], FL - 0.02, [0.6, 0.58, 0.55]);
  flatFace(B, B.room, [-314.25, 70.75, -308.75, 70.75, -308.75, 81.25, -314.25, 81.25], TOP - 0.25, [0.92, 0.9, 0.84]);
  flatFace(B, B.room, [-308.25, 71.75, -301.25, 71.75, -301.25, 81.25, -308.25, 81.25], FL - 0.02, [0.6, 0.58, 0.55]);
  flatFace(B, B.room, [-308.25, 71.75, -301.25, 71.75, -301.25, 81.25, -308.25, 81.25], TOP - 0.25, [0.2, 0.2, 0.21]);
  // the wall behind the coffee bar, right across the shop: behind it the staff's room, closed, its door shut
  B.box(-314.25, -308.75, FL, TOP - 0.25, 75.0, 75.15, [0.66, 0.78, 0.56], B.room);
  B.box(-310.2, -309.4, FL, FL + 2.05, 74.97, 75.0, [0.85, 0.84, 0.8], B.room);
  B.box(-309.48, -309.44, FL + 0.95, FL + 1.05, 74.93, 74.97, [0.6, 0.6, 0.58], B.room);
  for (const z of [72.5, 75, 77.5]) B.box(-312.2, -310.8, TOP - 0.27, TOP - 0.25, z - 0.25, z + 0.25, [1, 0.95, 0.85], B.lit);
  // The apron, toward Liberty: the produce table, the flower stands along the greenhouse's front and east side, pots of flowers on the ground
  // and the chalkboard by the door. Each stands on its own and is solid; a car that hits one sends it flying, tumbling,
  // to come to rest where it lands (knockdowns.js, through B.knocks: buildMoreLandmarks makes each its own mesh).
  // Picnic tables out front between them and the parking (to sit at, and knocked flying too); and two parking spaces in front of the
  // shop, nosed in to concrete wheel stops between yellow lines, where cars park (ARGUS_STALLS, parked-cars.js)
  const knock = (kind, x, z, hx, hz, height, draw) => {
    if (B.knocks) B.knocks.push({ kind, x, z, hx, hz, height, draw });
    else draw(B, shopKit(B, T));
  };
  // (all of it standing on the apron's paving, a slab LIFT.slab over the ground)
  const pave = (x, z) => groundHeight(x, z) + LIFT.slab;
  const table = (B, x0, x1, z0, z1, h = 0.8) => {
    const y = pave((x0 + x1) / 2, (z0 + z1) / 2);
    B.box(x0, x1, y + h - 0.05, y + h, z0, z1, AR_WOOD);
    for (const [x, z] of [[x0 + 0.05, z0 + 0.05], [x1 - 0.05, z0 + 0.05], [x0 + 0.05, z1 - 0.05], [x1 - 0.05, z1 - 0.05]]) B.box(x - 0.04, x + 0.04, y - 0.1, y + h - 0.05, z - 0.04, z + 0.04, AR_WOOD.map((v) => v * 0.8));
    return y + h;
  };
  knock('table', -312.75, 68.9, 1.15, 0.5, 1.05, (B) => {
    const y = table(B, -313.9, -311.6, 68.4, 69.4);
    for (let k = 0; k < 4; k++) {
      const x = -313.75 + k * 0.56;
      B.box(x, x + 0.5, y, y + 0.22, 68.5, 69.3, [0.62, 0.48, 0.3]);
      for (let j = 0; j < 6; j++) lathe(B, B.stone, x + 0.1 + (j % 3) * 0.15, y + 0.2, 68.68 + (j >> 1 & 1) * 0.4 + (j % 2) * 0.05, [[0, 0], [0.06, 0.03], [0.065, 0.07], [0, 0.1]], PRODUCE[(k * 2 + (j % 2)) % PRODUCE.length], 8);
    }
  });
  // the flower stands along the greenhouse's front, either side of its door, pots of flowers on each
  const FLOWERS = [[0.92, 0.3, 0.55], [0.95, 0.85, 0.3], [0.6, 0.3, 0.8], [0.95, 0.5, 0.2]];
  knock('table', -306.7, 62.75, 1.5, 0.35, 1.0, (B, K) => {
    const y = table(B, -308.2, -305.2, 62.4, 63.1, 0.7);
    for (let k = 0; k < 4; k++) K.pot(-307.85 + k * 0.9, y, 62.75, 0.16, [0.2, 0.38 + (k % 2) * 0.06, 0.15], FLOWERS[k % 4]);
  });
  for (const [n, z0, z1] of [[1, 64.4, 66.9], [2, 67.3, 69.8]]) knock('table', -302.65, (z0 + z1) / 2, 0.35, (z1 - z0) / 2, 1.0, (B, K) => {
    const y = table(B, -303.0, -302.3, z0, z1, 0.7);
    for (let k = 0; k < 3; k++) K.pot(-302.65, y, z0 + 0.35 + k * ((z1 - z0 - 0.7) / 2), 0.16, [0.2, 0.38 + (k % 2) * 0.06, 0.15], FLOWERS[(k + n) % 4]);
  });
  for (const [k, x, z] of [[0, -305.0, 62.6], [1, -302.65, 63.7], [2, -302.65, 70.4], [3, -311.35, 69.95], [4, -302.65, 72.9]]) {
    knock('trash', x, z, 0.26, 0.26, 0.6, (B, K) => K.pot(x, pave(x, z), z, 0.22, [0.22, 0.4, 0.16], k % 2 ? [0.9, 0.2, 0.3] : [0.95, 0.9, 0.9]));
  }
  // the chalkboard by the window: an A-frame, scribbled on both faces
  knock('chair', -313.85, 69.95, 0.35, 0.3, 1.0, (B) => {
    const x = -313.85, z = 69.95, gy = pave(x, z);
    for (const sd of [-1, 1]) {
      const c = [[x - 0.32, gy, z + sd * 0.28], [x + 0.32, gy, z + sd * 0.28], [x + 0.32, gy + 1.0, z + sd * 0.03], [x - 0.32, gy + 1.0, z + sd * 0.03]];
      B.quad(B.stone, ...c, [0.42, 0.28, 0.16]);
      const at = (t, u, d) => [x - 0.26 + u * 0.52, gy + 0.08 + t * 0.84, z + sd * (0.28 - t * 0.25 + 0.012 + d)];
      B.quad(B.stone, at(0, 0, 0), at(0, 1, 0), at(1, 1, 0), at(1, 0, 0), [0.12, 0.14, 0.13]);
      for (let r = 0; r < 8; r++) {
        const t = 0.12 + r * 0.1, u0 = 0.08 + ((r * 0.37) % 0.2), u1 = 0.55 + ((r * 0.53) % 0.37);
        B.quad(B.stone, at(t, u0, 0.004), at(t, u1, 0.004), at(t + 0.025, u1, 0.004), at(t + 0.025, u0, 0.004), r % 3 === 1 ? [0.95, 0.75, 0.35] : [0.92, 0.92, 0.88]);
      }
    }
  });
  // picnic tables between the stands and the parking (to sit at; knocked flying by a car as the stands are, and not
  // sat at once they have been: seats.js)
  for (const x of [-313.35, -311.5]) for (const z of [65.4, 67.4]) knock('picnic', x, z, 0.95, 0.85, 0.8, (B, K) => K.picnic(x, z, 1, 0, pave(x, z), [0.55, 0.4, 0.26]));
  // the parking spaces: concrete wheel stops, yellow lines between
  for (let k = 0; k < 2; k++) { const x = -313.07 + k * 3.05, gy = pave(x, 63.6); B.box(x - 0.9, x + 0.9, gy - 0.05, gy + 0.13, 63.45, 63.75, [0.62, 0.61, 0.58]); }
  for (let k = 0; k <= 2; k++) {
    const x = -314.6 + k * 3.05;
    for (let z = 58.6; z < (k === 2 ? 63.2 : 64.3); z += 0.5) { const gy = pave(x, z + 0.25); B.box(x - 0.05, x + 0.05, gy + 0.008, gy + 0.016, z, z + 0.5, [0.9, 0.75, 0.15]); }
  }

  // Inside, walked into by the red front door and the greenhouse's glass door (in its west glass, toward the street end) (buildWalkIns), as photos from inside
  // show it. The shop's walls are painted a pale green. The coffee bar stands across the shop facing the red front
  // door: its counter with the espresso machine on it, two grinders at its east end and the register at its west end,
  // the barista behind it, a back bar against the wall behind, a big chalkboard menu in a wooden frame above that and
  // a narrower board beside it, a white bulkhead overhead and cage pendants hanging from it. Behind that wall is
  // the staff's room, shut. On the left the shop opens wide into the brick building, the produce room, the coffee bar's
  // counter running on into it to its register; from it a doorway leads into the greenhouse, out in front;
  // there is no way from the shop straight into the greenhouse. The
  // greenhouse, the old patio glassed in, is a long room of glass in dark steel, parts of it roll-up glass
  // garage doors, under a sloped glass roof with white industrial pendants: a full-height wooden wall of shelves
  // along the back (crafts, books, jars, cards), crates of cards and a dress on a stand at its west end, a
  // long farm table down each side, along the glass, grey metal bistro chairs along their inner sides, and
  // mismatched chairs at stump tables by the street glass, facing out. Made in full near the player,
  // coarse from afar.
  // (the greenhouse's two long tables, down its west and east glass, and the bistro chairs along their inner sides:
  // [x, z, facing x, facing z])
  const GH_TABLES = [[-308.0, -307.3, 66.15, 69.1], [-304.7, -304.0, 65.0, 69.8]];
  const GH_SEATS = [...[66.6, 67.6, 68.6].map((z) => [-306.95, z, -1, 0]), ...[65.5, 66.5, 67.5, 68.5, 69.4].map((z) => [-305.05, z, 1, 0])];
  const WIN = [[-307.6, 64.2, 0], [-306.7, 64.2, 1], [-305.2, 64.25, 2], [-304.3, 64.3, 0]];
  const furnish = (B, T, hi) => {
    const K = shopKit(B, T), R = B.room;
    const L = (x, y, z, prof, col, n, sx = 1, sz = 1) => lathe(B, R, x, y, z, prof, col, hi ? n : Math.max(5, n >> 2), sx, sz);
    const STEEL = [0.7, 0.72, 0.74];
    // THE PRODUCE ROOM (the brick building, behind the greenhouse): open wide to the shop on its left, the coffee bar's
    // counter running on into it and turning to end in its register, the cashier inside the turn facing the produce. A
    // long open refrigerated case of produce down the east wall (the wall ahead as you come in) under a light strip,
    // rustic decor on dark wood above it (a weathered picket gate, crates), the glass-door drinks coolers the whole length
    // of the back wall on the right, shelves of boxed dry goods down the west wall, and two low tables of wooden crates of what keeps
    // without cold and a Michigan winter market has: potatoes, onions, apples, butternut and acorn squash; silver ducts
    // and tube lights overhead
    // (the case and the decor over it are drawn as along the back wall, z = PZ, and turned onto the east wall; the coolers
    // as along the west wall, turned onto the back wall)
    const turned = (map) => {
      const P = (p) => { const [x, z] = map(p[0], p[2]); return [x, p[1], z]; };
      const o = Object.create(B);
      o.quad = (m, a, b, c, d, col) => B.quad(m, P(a), P(b), P(c), P(d), col);
      o.box = (x0, x1, y0, y1, z0, z1, col, m) => { const [ax, az] = map(x0, z0), [bx, bz] = map(x1, z1); return B.box(Math.min(ax, bx), Math.max(ax, bx), y0, y1, Math.min(az, bz), Math.max(az, bz), col, m); };
      o.L = (x, y, z, prof, col, n, sx = 1, sz = 1) => { const [a, b] = map(x, z); L(a, y, b, prof, col, n, sz, sx); };
      return o;
    };
    const Bc = turned((x, z) => [z - 382.5, -x - 228.25]), Bq = turned((x, z) => [z - 385.75, -x - 227]);
    const PZ = 81.25;
    const CA = -308.6, CB = -300.1;
    // the case, the whole length of the east wall: a dark base, four sloped tiers stepping back, the canopy and its light, ends
    Bc.box(CA, CB, FL, FL + 0.55, PZ - 0.8, PZ, [0.16, 0.16, 0.17], R);
    Bc.box(CA, CB, FL + 0.55, FL + 0.62, PZ - 0.85, PZ - 0.78, [0.75, 0.76, 0.77], R);
    for (const x of [CA - 0.02, CB]) Bc.box(x, x + 0.04, FL, FL + 2.0, PZ - 0.85, PZ, [0.2, 0.2, 0.21], R);
    Bc.box(CA, CB, FL + 1.92, FL + 2.0, PZ - 0.6, PZ, [0.75, 0.76, 0.77], R);
    Bc.box(CA, CB, FL + 1.9, FL + 1.92, PZ - 0.55, PZ - 0.5, [1, 0.97, 0.9], B.lit);
    Bc.box(CA, CB, FL + 0.6, FL + 1.9, PZ - 0.04, PZ, [0.12, 0.12, 0.13], R);
    const GREENS = [[0.3, 0.55, 0.18], [0.45, 0.68, 0.3], [0.9, 0.5, 0.1], [0.72, 0.12, 0.2], [0.55, 0.72, 0.4], [0.35, 0.2, 0.28], [0.88, 0.72, 0.22]];
    for (let t = 0; t < 4; t++) {
      const zf = PZ - 0.78 + t * 0.14, zb = PZ - 0.06, y = FL + 0.62 + t * 0.32;
      Bc.quad(R, [CA + 0.02, y, zf], [CB - 0.02, y, zf], [CB - 0.02, y + 0.12, zb], [CA + 0.02, y + 0.12, zb], [0.14, 0.14, 0.15]);
      Bc.box(CA + 0.02, CB - 0.02, y, y + 0.05, zf - 0.02, zf, [0.85, 0.85, 0.82], R);
      for (let k = 0, x = CA + 0.1; x < CB - 0.15; k++, x += 0.3) {
        const c = GREENS[(k * 3 + t * 2) % GREENS.length], yy = y + 0.04;
        if (!hi) { Bc.box(x, x + 0.26, yy, yy + 0.12, zf + 0.04, zb - 0.06, c, R); continue; }
        for (let j = 0; j < 4; j++) {
          const z = zf + 0.08 + j * ((zb - zf - 0.14) / 3), yj = yy + j * 0.12 * ((zb - zf) / (zb - zf)) * 0.3;
          const kind = (k + t) % 4;
          if (kind === 0) Bc.L(x + 0.13, yj, z, [[0, 0], [0.1, 0.02], [0.12, 0.08], [0.08, 0.13], [0, 0.14]], c, 8); // a head of lettuce
          else if (kind === 1) for (const dx of [0.05, 0.13, 0.21]) rod(Bc, R, [x + dx, yj + 0.03, z - 0.06], [x + dx, yj + 0.03 + (t > 1 ? 0.18 : 0.05), z + 0.08], 0.022, c, 5); // carrots, leeks
          else if (kind === 2) for (const dx of [0.06, 0.13, 0.2]) Bc.L(x + dx, yj, z, [[0, 0], [0.03, 0.01], [0.035, 0.035], [0, 0.06]], c, 6); // radishes, beets
          else Bc.box(x + 0.02, x + 0.26, yj, yj + 0.1, z - 0.06, z + 0.06, c, R); // a bunch of greens
        }
      }
    }
    // the drinks coolers along the whole back wall: ten glass doors on lit shelves of bottles
    Bq.box(-308.25, -307.55, FL, FL + 2.0, 77.5, 84.5, [0.45, 0.5, 0.52], B.lit);
    Bq.box(-308.25, -307.5, FL + 2.0, FL + 2.2, 77.5, 84.5, [0.12, 0.12, 0.13], R);
    for (let d = 0; d < 10; d++) {
      const z0 = 77.5 + d * 0.7, z1 = z0 + 0.7;
      Bq.box(-307.55, -307.53, FL + 0.08, FL + 1.95, z0 + 0.04, z1 - 0.04, [0.6, 0.68, 0.72], B.see);
      for (const [a, b, y0, y1] of [[z0, z0 + 0.05, FL, FL + 2.0], [z1 - 0.05, z1, FL, FL + 2.0], [z0, z1, FL, FL + 0.08], [z0, z1, FL + 1.95, FL + 2.0]]) Bq.box(-307.55, -307.51, y0, y1, a, b, [0.1, 0.1, 0.11], R);
      if (hi) {
        rod(Bq, R, [-307.49, FL + 0.8, z1 - 0.1], [-307.49, FL + 1.4, z1 - 0.1], 0.012, [0.7, 0.72, 0.74], 6);
        for (let r = 0; r < 4; r++) for (let j = 0; j < 5; j++) Bq.L(-307.85, FL + 0.15 + r * 0.45, z0 + 0.1 + j * 0.11, [[0, 0], [0.032, 0], [0.032, 0.14], [0.012, 0.2], [0, 0.2]], [[0.3, 0.5, 0.25], [0.85, 0.55, 0.15], [0.9, 0.9, 0.88], [0.6, 0.2, 0.15]][(j + r + d) % 4], 8);
      }
    }
    // shelves of chocolate, bread, jars and boxes along the front wall, east of the door to the greenhouse
    B.box(-304.8, -302.2, FL, FL + 0.05, 71.75, 72.2, [0.35, 0.28, 0.2], R);
    for (const x of [-304.8, -303.525, -302.25]) B.box(x, x + 0.05, FL, FL + 2.0, 71.75, 72.2, [0.5, 0.4, 0.28], R);
    for (let r = 0; r < 5; r++) {
      const y = FL + 0.1 + r * 0.42;
      B.box(-304.8, -302.2, y - 0.03, y, 71.75, 72.2, [0.55, 0.43, 0.3], R);
      if (r === 4) continue;
      for (let k = 0, x = -304.7; x < -302.35; k++) {
        if (r === 0) { // loaves of bread
          L(x + 0.14, y, 71.98, [[0, 0], [0.12, 0.01], [0.14, 0.06], [0.1, 0.12], [0, 0.14]], [[0.72, 0.5, 0.28], [0.6, 0.38, 0.2], [0.82, 0.65, 0.4]][k % 3], 7, 1, 1.4);
          x += 0.32;
        } else if (r === 1) { // bars of chocolate standing in rows
          B.box(x, x + 0.1, y, y + 0.17, 71.85, 72.1, [[0.35, 0.18, 0.12], [0.75, 0.2, 0.25], [0.2, 0.45, 0.55], [0.85, 0.7, 0.3], [0.3, 0.5, 0.3]][k % 5], R);
          x += 0.12;
        } else if (r === 2) { // jars of honey and jam
          L(x + 0.06, y, 71.98, [[0, 0], [0.055, 0], [0.06, 0.12], [0.04, 0.14], [0.04, 0.16], [0, 0.16]], [[0.85, 0.55, 0.12], [0.6, 0.1, 0.18], [0.9, 0.7, 0.2]][k % 3], 8);
          x += 0.14;
        } else { // boxed crackers, granola and tea
          B.box(x, x + 0.16, y, y + 0.24 + (k % 2) * 0.04, 71.85, 72.1, [[0.85, 0.75, 0.55], [0.7, 0.55, 0.35], [0.9, 0.85, 0.75], [0.75, 0.45, 0.3]][k % 4], R);
          x += 0.19;
        }
      }
    }
    // shelves of boxed dry goods down the west wall
    B.box(-308.25, -307.8, FL, FL + 0.05, 76.2, 80.3, [0.35, 0.28, 0.2], R);
    for (const z of [76.2, 77.55, 78.9, 80.25]) B.box(-308.25, -307.8, FL, FL + 2.0, z, z + 0.05, [0.5, 0.4, 0.28], R);
    for (let r = 0; r < 5; r++) {
      const y = FL + 0.1 + r * 0.42;
      B.box(-308.25, -307.8, y - 0.03, y, 76.2, 80.3, [0.55, 0.43, 0.3], R);
      if (r < 4) for (let k = 0; k < 21; k++) B.box(-308.2, -307.88, y, y + 0.22 + (k % 2) * 0.04, 76.28 + k * 0.19, 76.43 + k * 0.19, [[0.85, 0.75, 0.55], [0.7, 0.55, 0.35], [0.9, 0.85, 0.75], [0.75, 0.45, 0.3]][(k + r) % 4], R);
    }
    // the coffee bar's counter on through the opening, turning to end in the produce room's register: its cashier
    // inside the turn, facing the produce
    B.box(-310.4, -306.6, FL, FL + 0.95, 73.35, 74, [0.48, 0.35, 0.22], R);
    B.box(-310.45, -306.55, FL + 0.95, FL + 0.99, 73.3, 74.05, [0.2, 0.2, 0.2], R);
    B.box(-307.2, -306.6, FL, FL + 0.95, 74.0, 75.6, [0.48, 0.35, 0.22], R);
    B.box(-307.25, -306.55, FL + 0.95, FL + 0.99, 74.05, 75.65, [0.2, 0.2, 0.2], R);
    B.box(-307.1, -306.9, FL + 0.99, FL + 1.04, 74.6, 74.95, [0.12, 0.12, 0.13], R);
    B.quad(B.lit, [-307.15, FL + 1.09, 74.6], [-307.15, FL + 1.09, 74.95], [-307.03, FL + 1.3, 74.95], [-307.03, FL + 1.3, 74.6], [0.75, 0.8, 0.82]);
    B.box(-306.75, -306.65, FL + 0.99, FL + 1.11, 75.15, 75.25, [0.15, 0.15, 0.16], R);
    if (hi) for (let j = 0; j < 4; j++) B.box(-307.15, -306.95, FL + 0.99, FL + 1.03 + j * 0.02, 75.3 - j * 0.01, 75.5 - j * 0.01, [0.75, 0.68, 0.55], R); // paper bags
    // above the case: dark wood, a weathered picket gate, crates up on the canopy
    Bc.box(-308.25, -301.25, FL + 2.2, TOP - 0.25, PZ - 0.03, PZ, [0.2, 0.15, 0.1], R);
    for (let x = -307.6; x < -305.9; x += 0.16) Bc.box(x, x + 0.1, FL + 2.15, TOP - 0.45 + ((x * 7) % 1) * 0.05, PZ - 0.06, PZ - 0.03, [0.62, 0.58, 0.5], R);
    for (const y of [FL + 2.4, TOP - 0.7]) Bc.box(-307.65, -305.85, y, y + 0.08, PZ - 0.08, PZ - 0.06, [0.58, 0.54, 0.46], R);
    for (const [x0, w] of [[-305.3, 0.5], [-304.7, 0.4]]) Bc.box(x0, x0 + w, FL + 2.0, FL + 2.32, PZ - 0.5, PZ - 0.1, [0.62, 0.48, 0.32], R);
    // the low tables of crates, one beside the register and one in the middle of the room
    for (const [DX, DZ] of [[1.05, -2.45], [0, 0]]) {
    B.box(DX - 306.95, DX - 303.85, FL + 0.38, FL + 0.44, DZ + 78.45, DZ + 79.5, [0.28, 0.2, 0.13], R);
    for (const x of [DX - 306.85, DX - 303.95]) for (const z of [DZ + 78.55, DZ + 79.4]) B.box(x - 0.04, x + 0.04, FL, FL + 0.38, z - 0.04, z + 0.04, [0.12, 0.12, 0.12], R);
    for (let k = 0; k < 6; k++) {
      const x0 = DX - 306.92 + (k % 3) * 1.02, x1 = x0 + 0.98, z0 = k < 3 ? DZ + 78.47 : DZ + 78.99, z1 = z0 + 0.5, y = FL + 0.44;
      B.box(x0, x1, y, y + 0.26, z0, z0 + 0.02, [0.55, 0.47, 0.38], R);
      B.box(x0, x1, y, y + 0.26, z1 - 0.02, z1, [0.55, 0.47, 0.38], R);
      for (const x of [x0, x1 - 0.02]) B.box(x, x + 0.02, y, y + 0.26, z0, z1, [0.5, 0.42, 0.33], R);
      B.box(x0, x1, y + 0.18, y + 0.2, z0 + 0.02, z1 - 0.02, [0.5, 0.42, 0.33], R);
      if (!hi) continue;
      // potatoes, yellow onions, apples, butternut squash, acorn squash, red potatoes
      const kind = (k + (DZ ? 3 : 0)) % 6;
      for (let j = 0; j < (kind === 3 || kind === 4 ? 5 : 10); j++) {
        const u = (j * 0.618) % 1, v = (j * 0.382 + 0.2) % 1, x = x0 + 0.1 + u * (x1 - x0 - 0.2), z = z0 + 0.1 + v * 0.3, yy = y + 0.2;
        if (kind === 0 || kind === 5) L(x, yy, z, [[0, 0], [0.045, 0.01], [0.055, 0.035], [0.04, 0.06], [0, 0.065]], kind ? [0.62, 0.24, 0.22] : [0.62, 0.48, 0.3], 8, 1.3, 1);
        else if (kind === 1) L(x, yy, z, [[0, 0], [0.04, 0.01], [0.06, 0.05], [0.04, 0.09], [0.01, 0.12], [0, 0.13]], [0.78, 0.55, 0.25], 8);
        else if (kind === 2) L(x, yy, z, [[0, 0], [0.04, 0.005], [0.05, 0.04], [0.04, 0.08], [0, 0.075]], j % 3 ? [0.75, 0.12, 0.1] : [0.85, 0.65, 0.2], 8);
        else if (kind === 3) L(x, yy - 0.05, z, [[0, 0], [0.06, 0.01], [0.065, 0.08], [0.04, 0.13], [0.04, 0.2], [0, 0.22]], [0.85, 0.68, 0.42], 8);
        else L(x, yy - 0.04, z, [[0, 0], [0.07, 0.02], [0.08, 0.07], [0.05, 0.12], [0, 0.13]], [0.15, 0.25, 0.12], 8);
      }
    }
    }
    // overhead: a round silver duct, tube lights
    rod(B, R, [-308.2, TOP - 0.55, 79.6], [-301.3, TOP - 0.55, 79.6], 0.17, [0.72, 0.74, 0.76], hi ? 12 : 6);
    for (const z of [74.5, 76.5, 78.5, 80.5]) { B.box(-306.8, -305.6, TOP - 0.31, TOP - 0.25, z - 0.08, z + 0.08, [0.85, 0.85, 0.83], R); B.box(-306.75, -305.65, TOP - 0.34, TOP - 0.31, z - 0.04, z + 0.04, [1, 0.98, 0.92], B.lit); B.box(-304.2, -303.0, TOP - 0.31, TOP - 0.25, z - 0.08, z + 0.08, [0.85, 0.85, 0.83], R); B.box(-304.15, -303.05, TOP - 0.34, TOP - 0.31, z - 0.04, z + 0.04, [1, 0.98, 0.92], B.lit); }

    // the coffee bar, across the shop facing the front door: the counter, the back bar against the wall
    // behind it, the chalkboards above that, the bulkhead and its pendants
    const PALE = [0.95, 0.94, 0.9], hs = (n) => { const v = Math.sin(n * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); };
    const BZ = 75.0; // the face of the wall behind the bar
    B.box(-313.4, -310.6, FL, FL + 0.9, BZ - 0.42, BZ, [0.42, 0.31, 0.2], R);
    B.box(-313.42, -310.58, FL + 0.9, FL + 0.94, BZ - 0.45, BZ, [0.22, 0.22, 0.22], R);
    const board = (x0, x1, y0, y1) => {
      B.box(x0, x1, y0, y1, BZ - 0.06, BZ, [0.52, 0.36, 0.2], R);
      B.box(x0 + 0.06, x1 - 0.06, y0 + 0.06, y1 - 0.06, BZ - 0.08, BZ - 0.06, [0.1, 0.12, 0.11], R);
      if (!hi) return;
      // chalk: lines of scribble across it, in white and a little colour
      for (let r = 0, y = y1 - 0.16; y > y0 + 0.12; r++, y -= 0.075) {
        for (let k = 0, x = x0 + 0.12; k < 3 && x < x1 - 0.15; k++) {
          const len = Math.min(x1 - 0.12 - x, 0.12 + hs(r * 7.1 + k * 3.3 + x0) * 0.5);
          const c = hs(r * 1.7 + k + y0) < 0.75 ? [0.92, 0.92, 0.88] : [[0.95, 0.75, 0.3], [0.55, 0.85, 0.55], [0.95, 0.55, 0.6]][(r + k) % 3];
          B.box(x, x + len, y - 0.012, y + 0.012, BZ - 0.085, BZ - 0.08, c, B.lit);
          x += len + 0.08 + hs(r + k * 5.1) * 0.15;
        }
      }
    };
    board(-313, -310.7, FL + 1.45, FL + 2.75);
    board(-313.45, -313.12, FL + 1.3, FL + 2.75);
    B.box(-314.25, -310.3, TOP - 0.7, TOP - 0.25, 73.1, BZ, PALE, R);
    for (const x of [-313.2, -312.2, -311.2]) {
      rod(B, R, [x, TOP - 0.7, 73.67], [x, FL + 2.15, 73.67], 0.006, AR_BLACK, 4);
      L(x, FL + 1.85, 73.67, [[0, 0], [0.025, 0], [0.06, 0.06], [0.065, 0.2], [0.04, 0.26], [0.02, 0.3], [0, 0.3]], [1, 0.86, 0.6], hi ? 10 : 6);
      if (hi) for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2; rod(B, R, [x + Math.cos(a) * 0.08, FL + 1.83, 73.67 + Math.sin(a) * 0.08], [x + Math.cos(a) * 0.08, FL + 2.1, 73.67 + Math.sin(a) * 0.08], 0.004, [0.15, 0.12, 0.1], 3); }
    }
    // the counter: wood fronted toward the door, a dark top
    B.box(-314, -310.4, FL, FL + 0.95, 73.35, 74, [0.48, 0.35, 0.22], R);
    B.box(-314.05, -310.35, FL + 0.95, FL + 0.99, 73.3, 74.05, [0.2, 0.2, 0.2], R);
    // the espresso machine: a big steel box on the counter, its group heads toward the barista, a basket of honey on it
    const TOPY = FL + 0.99;
    B.box(-312.8, -311.65, TOPY, TOPY + 0.42, 73.43, 73.95, [0.58, 0.6, 0.63], R);
    B.box(-312.81, -311.64, TOPY, TOPY + 0.08, 73.42, 73.96, [0.12, 0.12, 0.13], R);
    B.box(-312.85, -311.6, TOPY + 0.42, TOPY + 0.45, 73.39, 73.99, [0.55, 0.57, 0.6], R);
    B.box(-312.5, -312, TOPY + 0.45, TOPY + 0.6, 73.53, 73.87, [0.85, 0.7, 0.45], R);
    if (hi) {
      for (const x of [-312.5, -311.95]) { L(x, TOPY + 0.2, 73.99, [[0, 0], [0.04, 0], [0.04, 0.08], [0, 0.08]], [0.6, 0.62, 0.64], 10); rod(B, R, [x, TOPY + 0.18, 74.01], [x, TOPY + 0.16, 74.17], 0.012, AR_BLACK, 6); }
      for (let j = 0; j < 8; j++) L(-312.42 + (j >> 1) * 0.11, TOPY + 0.6, 73.6 + (j % 2) * 0.2, [[0, 0], [0.025, 0], [0.025, 0.07], [0.012, 0.09], [0, 0.09]], [0.95, 0.75, 0.15], 8);
      for (let j = 0; j < 5; j++) L(-311.9 + (j >> 1) * 0.08, TOPY + 0.45, 73.6 + (j % 2) * 0.12, [[0, 0], [0.03, 0], [0.04, 0.07], [0, 0.07]], [0.45, 0.28, 0.18], 8);
    }
    // two grinders at its east end (the customer's left), the register at its west end
    for (const x of [-311.12, -310.77]) {
      B.box(x - 0.11, x + 0.11, TOPY, TOPY + 0.32, 73.59, 73.81, [0.1, 0.1, 0.1], R);
      L(x, TOPY + 0.32, 73.7, [[0.04, 0], [0.11, 0.08], [0.11, 0.22], [0, 0.22]], [0.28, 0.18, 0.11], hi ? 12 : 6);
    }
    B.box(-313.8, -313.45, TOPY, TOPY + 0.05, 73.65, 73.85, [0.12, 0.12, 0.13], R);
    B.quad(B.lit, [-313.45, TOPY + 0.1, 73.67], [-313.8, TOPY + 0.1, 73.67], [-313.8, TOPY + 0.32, 73.57], [-313.45, TOPY + 0.32, 73.57], [0.75, 0.8, 0.82]);
    B.box(-313.95, -313.85, TOPY, TOPY + 0.12, 73.45, 73.53, [0.15, 0.15, 0.16], R);
    if (hi) for (let j = 0; j < 3; j++) B.box(-313.35 + j * 0.08, -313.29 + j * 0.08, TOPY, TOPY + 0.2, 73.45, 73.57, [0.72, 0.58, 0.4], R);
    // on the back bar: canisters, a row of mugs
    if (hi) for (let j = 0; j < 9; j++) L(-313.2 + j * 0.3, FL + 0.94, BZ - 0.2, [[0, 0], [0.06, 0], [0.06, 0.2], [0, 0.2]], j % 3 ? [0.72, 0.73, 0.74] : [0.5, 0.3, 0.18], 10);

    // THE GREENHOUSE
    const GREY = [0.55, 0.57, 0.58], WOODG = [0.56, 0.4, 0.25];
    // the wall of shelves along the back (either side of the doorway into the produce room): crafts, books, jars and cards
    for (const [x0, x1] of [[-308.2, -307.0], [-305.0, -303.8]]) {
      B.box(x0, x1, FL, FL + 2.35, 71.36, 71.4, WOODG.map((v) => v * 0.8), R);
      for (let x = x0; x <= x1 + 0.01; x += (x1 - x0) / Math.round((x1 - x0) / 0.65)) B.box(x - 0.02, x + 0.02, FL, FL + 2.35, 70.98, 71.38, WOODG, R);
      for (let r = 0; r < 5; r++) {
        const y = FL + 0.08 + r * 0.5;
        B.box(x0, x1, y - 0.03, y, 70.98, 71.38, WOODG, R);
        if (!hi || r === 4) continue;
        for (let x = x0 + 0.08, k = 0; x < x1 - 0.12; k++) {
          const kind = (k + r * 3 + Math.floor(x0)) % 4, c = PRODUCE[(k * 3 + r) % PRODUCE.length].map((v) => v * 0.8 + 0.15);
          if (kind === 0) { for (let j = 0; j < 8; j++) B.box(x + j * 0.035, x + j * 0.035 + 0.03, y, y + 0.2 + (j % 3) * 0.02, 71.05, 71.25, [[0.6, 0.2, 0.15], [0.2, 0.35, 0.5], [0.85, 0.8, 0.65], [0.3, 0.45, 0.3]][(j + k) % 4], R); x += 0.34; } // books
          else if (kind === 1) { for (let j = 0; j < 3; j++) L(x + 0.05 + j * 0.1, y, 71.15, [[0, 0], [0.04, 0], [0.042, 0.1], [0.03, 0.12], [0, 0.12]], c, 10); x += 0.34; } // jars
          else if (kind === 2) { L(x + 0.08, y, 71.15, [[0, 0], [0.05, 0], [0.08, 0.08], [0.06, 0.16], [0.03, 0.2], [0, 0.2]], c, 10); x += 0.22; } // a pot
          else { B.box(x, x + 0.26, y, y + 0.18, 71.3, 71.34, c, R); x += 0.3; } // cards on a stand
        }
      }
    }
    // at its west end: crates stacked with cards, a rack of cards, a dress on a stand
    for (const [x0, z0, n] of [[-308.3, 69.5, 3], [-308.3, 70.0, 2], [-307.8, 70.6, 2]]) for (let k = 0; k < n; k++) {
      const y = FL + k * 0.32;
      B.box(x0, x0 + 0.5, y, y + 0.3, z0, z0 + 0.45, [0.68, 0.55, 0.38], R);
      if (hi) for (const yy of [0.09, 0.2]) B.box(x0 - 0.005, x0 + 0.505, y + yy, y + yy + 0.012, z0 - 0.005, z0 + 0.455, [0.5, 0.38, 0.25], R);
      if (k === n - 1) for (let j = 0; j < 4; j++) B.box(x0 + 0.06 + j * 0.1, x0 + 0.14 + j * 0.1, y + 0.3, y + 0.42, z0 + 0.1, z0 + 0.35, PRODUCE[(j + n) % PRODUCE.length].map((v) => v * 0.6 + 0.35), R);
    }
    rod(B, R, [-307.7, FL, 69.25], [-307.7, FL + 1.4, 69.25], 0.012, AR_BLACK, 6);
    for (let r = 0; r < 4; r++) for (const sd of [-1, 1]) B.box(-307.7 + sd * 0.02, -307.7 + sd * 0.14, FL + 0.6 + r * 0.22, FL + 0.78 + r * 0.22, 69.15, 69.35, PRODUCE[(r * 2 + (sd + 1) / 2) % PRODUCE.length].map((v) => v * 0.5 + 0.45), R);
    rod(B, R, [-307.15, FL, 70.4], [-307.15, FL + 0.9, 70.4], 0.012, AR_BLACK, 6);
    L(-307.15, FL + 0.9, 70.4, [[0, 0], [0.26, 0], [0.2, 0.3], [0.15, 0.55], [0.17, 0.62], [0.07, 0.68], [0, 0.7]], [0.2, 0.38, 0.62], hi ? 14 : 6, 1, 0.75);
    // the two long farm tables down the west and east glass, parallel to it
    for (const [x0, x1, z0, z1] of GH_TABLES) {
      B.box(x0, x1, FL + 0.7, FL + 0.76, z0, z1, [0.55, 0.38, 0.22], R);
      for (const x of [x0 + 0.08, x1 - 0.08]) for (const z of [z0 + 0.1, z1 - 0.1]) B.box(x - 0.04, x + 0.04, FL, FL + 0.7, z - 0.04, z + 0.04, [0.45, 0.3, 0.18], R);
    }
    const bistro = (x, z, fx, fz) => {
      if (!hi) { B.box(x - 0.2, x + 0.2, FL, FL + 0.46, z - 0.2, z + 0.2, GREY, R); return; }
      B.box(x - 0.2, x + 0.2, FL + 0.43, FL + 0.46, z - 0.2, z + 0.2, GREY, R);
      for (const [lx, lz] of [[0.18, 0.18], [-0.18, 0.18], [0.18, -0.18], [-0.18, -0.18]]) rod(B, R, [x + lx, FL + 0.44, z + lz], [x + lx * 1.15, FL, z + lz * 1.15], 0.012, GREY, 5);
      // its back, behind the sitter (away from where they face)
      const bx = x - fx * 0.19, bz = z - fz * 0.19, px = -fz, pz = fx;
      for (const sd of [-1, 1]) rod(B, R, [bx + px * sd * 0.18, FL + 0.45, bz + pz * sd * 0.18], [bx + px * sd * 0.17 - fx * 0.04, FL + 0.85, bz + pz * sd * 0.17 - fz * 0.04], 0.012, GREY, 5);
      for (const y of [0.62, 0.8]) B.box(Math.min(bx - px * 0.18, bx + px * 0.18) - 0.012 - fx * 0.03, Math.max(bx - px * 0.18, bx + px * 0.18) + 0.012 - fx * 0.03, FL + y, FL + y + 0.07, Math.min(bz - pz * 0.18, bz + pz * 0.18) - 0.012 - fz * 0.03, Math.max(bz - pz * 0.18, bz + pz * 0.18) + 0.012 - fz * 0.03, GREY, R);
    };
    for (const [x, z, fx, fz] of GH_SEATS) bistro(x, z, fx, fz);
    // lunch and coffee before those sat at the tables, and a cup or two left at the empty places
    for (const [i, food, cup] of [[1, 'pastry', 'mug'], [2, null, 'paper'], [5, 'pastry', 'mug'], [7, null, 'mug'], [4, null, 'paper']]) {
      const [x, z, fx, fz] = GH_SEATS[i];
      tableFood(B, R, x, FL + 0.76, z, fx, fz, food, cup);
    }
    L(-307.15, FL + 0.5, 64.2, [[0, 0], [0.04, 0], [0.042, 0.095], [0.036, 0.095], [0.034, 0.088], [0, 0.088]], [0.88, 0.86, 0.8], 12); // a mug left on a stump
    // by the street glass, facing out: mismatched chairs at slabs of tree stump
    for (const [x, z] of [[-307.15, 64.2], [-304.75, 64.2]]) L(x, FL, z, [[0, 0], [0.22, 0], [0.23, 0.04], [0.22, 0.48], [0.2, 0.5], [0, 0.5]], [0.55, 0.38, 0.22], hi ? 14 : 6);
    for (const [x, z, kind] of WIN) {
      if (kind === 2) { bistro(x, z, 0, -1); continue; }
      const c = kind ? [0.82, 0.78, 0.66] : [0.2, 0.32, 0.36];
      B.box(x - 0.24, x + 0.24, FL + 0.4, FL + 0.47, z - 0.22, z + 0.22, c, R);
      B.box(x - 0.24, x + 0.24, FL + 0.47, FL + 0.95, z + 0.18, z + 0.24, c.map((v) => v * 0.9), R);
      for (const [lx, lz] of [[0.21, 0.19], [-0.21, 0.19], [0.21, -0.19], [-0.21, -0.19]]) rod(B, R, [x + lx, FL + 0.41, z + lz], [x + lx * 1.05, FL, z + lz * 1.05], 0.014, kind ? [0.42, 0.3, 0.2] : c, 5);
    }
    // the roll-up glass garage doors in the street and east glass: rails across, tracks up the sides
    if (hi) {
      for (const [x0, x1] of [[-308.35, -303.65]]) {
        // (just inside the posts, clear of their faces)
        for (const k of [1, 2, 3]) B.box(x0, x1, FL + k * 0.55 - 0.02, FL + k * 0.55 + 0.02, 63.65, 63.68, [0.16, 0.17, 0.17], R);
        for (const x of [x0, x1]) B.box(x - 0.03, x + 0.03, FL, EAVE - 0.05, 63.65, 63.7, [0.16, 0.17, 0.17], R);
      }
      for (const k of [1, 2, 3]) B.box(-303.68, -303.65, FL + k * 0.55 - 0.02, FL + k * 0.55 + 0.02, 63.7, 71.3, [0.16, 0.17, 0.17], R);
    }
    // the white industrial pendants down the middle
    for (const z of [65.4, 67.6, 69.4]) {
      const x = -306.0, roof = EAVE + ((HIGH - EAVE) * (z - 63.4)) / 8.1;
      rod(B, R, [x, roof, z], [x, FL + 2.55, z], 0.006, AR_BLACK, 4);
      L(x, FL + 2.3, z, [[0.06, 0.25], [0.2, 0.06], [0.22, 0], [0.2, 0.02], [0.05, 0.22], [0.03, 0.26]].reverse().map(([r, h]) => [r, h]), [0.92, 0.93, 0.92], hi ? 16 : 6);
      L(x, FL + 2.28, z, [[0, 0], [0.04, 0.02], [0.04, 0.08], [0, 0.1]], [1, 0.92, 0.75], 8);
    }
  };
  // the greenhouse door's leaf: black frame and glass, a bar across, a pull
  const ghDoor = (B, T) => {
    const K = shopKit(B, T), [u0, u1] = GD;
    for (const [a, b, c, d] of [[u0 + 0.03, u0 + 0.12, FL, FL + 2.15], [u1 - 0.12, u1 - 0.03, FL, FL + 2.15], [u0 + 0.03, u1 - 0.03, FL + 2.06, FL + 2.15], [u0 + 0.03, u1 - 0.03, FL, FL + 0.12], [u0 + 0.03, u1 - 0.03, FL + 1.0, FL + 1.07]]) K.box(GW, a, b, c, d, -0.14, -0.06, AR_BLACK);
    K.box(GW, u0 + 0.12, u1 - 0.12, FL + 0.12, FL + 2.06, -0.105, -0.095, [0.62, 0.7, 0.7], B.see);
    K.box(GW, u1 - 0.2, u1 - 0.17, FL + 0.95, FL + 1.12, -0.06, -0.02, [0.7, 0.7, 0.68]);
    K.box(GW, u1 - 0.2, u1 - 0.17, FL + 0.95, FL + 1.12, -0.18, -0.14, [0.7, 0.7, 0.68]);
  };
  const shop = [-314.5, 70.5, -308.5, 70.5, -308.5, 81.5, -314.5, 81.5], gh = [-308.5, 63.5, -303.5, 63.5, -303.5, 71.5, -308.5, 71.5];
  B.walkIns.push({
    name: 'Argus Farm Stop', key: 'Liberty', furnish, arrive: { x: -309.75, z: 65.6 },
    rooms: [
      { ring: [-314.25, 70.75, -308.75, 70.75, -308.75, 75.0, -314.25, 75.0], floor: FL, ceil: TOP - 0.25 },
      { ring: [-308.45, 63.72, -303.72, 63.72, -303.72, 71.28, -308.45, 71.28], floor: FL, ceil: EAVE - 0.1 },
      // (the produce room, reaching through its doorways into the shop and the greenhouse)
      { ring: [-308.95, 71.2, -301.22, 71.2, -301.22, 81.25, -308.95, 81.25], floor: FL, ceil: TOP - 0.25 }
    ],
    decks: [{ ring: shop, top: FL }, { ring: gh, top: FL }, { ring: [-308.5, 71.5, -301, 71.5, -301, 81.5, -308.5, 81.5], top: FL }],
    doors: [
      { e: F, u0: 3.55, u1: 4.55, y0: FL, d: -0.2, leaf: (B, T) => shopKit(B, T).door(F, 3.55, 4.55, FL, FL + 2.2, AR_RED, { lights: [1, 1], panel: 0.6, knob: [0.7, 0.7, 0.68], part: 'leaf' }) },
      { e: GW, u0: GD[0], u1: GD[1], y0: FL, d: -0.1, leaf: ghDoor }
    ]
  });
  // the places to sit: the bench (facing the street through the glass), the bistro chairs across the table, the
  // sofa (facing the room), and the chairs by the street glass, facing out
  const chairs = GH_SEATS.map(([x, z, fx, fz]) => seatAt(B, x, FL + 0.46, z, fx, fz, 'chair'));
  const win = WIN.map(([x, z]) => seatAt(B, x, FL + 0.47, z, 0, -1, 'chair'));
  // who's there while it's open (8 till 8): the barista up and down the bar, a customer at the register and one
  // waiting; shoppers at the coolers, the produce and the shelves, and at the greenhouse's shelves; one on the bench,
  // one across the table, one on the sofa with a book, one by the glass watching the street
  const lib = B.walkIns[B.walkIns.length - 1];
  lib.open = (l) => l.hour >= 8 && l.hour < 20;
  lib.people = [
    inShop(-312.2, 74.35, Math.PI, 'counter', { h: 1.0, role: 'staff', roam: [1.5, 1, 0] }),
    inShop(-313.6, 72.9, 0, 'counter', { h: 1.0, hold: 'cup' }),
    inShop(-307.7, 74.85, Math.PI / 2, 'counter', { h: 1.0, role: 'staff' }),
    inShop(-306.0, 74.85, -Math.PI / 2, 'counter', { h: 1.0 }),
    inShop(-303.6, 79.9, 0, 'browse'),
    inShop(-305.3, 78.05, 0.1, 'browse'),
    inShop(-307.2, 78.5, -Math.PI / 2, 'browse'),
    inShop(-302.7, 77.6, Math.PI / 2, 'browse'),
    inShop(GH_SEATS[1][0], GH_SEATS[1][1], -Math.PI / 2, 'sit', { h: 0.46, table: true, seat: chairs[1] }),
    inShop(GH_SEATS[5][0], GH_SEATS[5][1], Math.PI / 2, 'sit', { h: 0.46, table: true, seat: chairs[5] }),
    inShop(GH_SEATS[7][0], GH_SEATS[7][1], Math.PI / 2, 'read', { h: 0.46, table: true, seat: chairs[7] }),
    inShop(WIN[1][0], WIN[1][1], Math.PI, 'sit', { h: 0.47, seat: win[1], hold: 'cup' })
  ];
  for (const p of lib.people) p.y = FL;
  const cols = [
    ...wallColliders(F, 0, 6, g - 1, SIGN, 0.25, [[3.55, 4.55, FL + 2.2]]),
    ...wallColliders(Wst, 0, 11, g - 1, PAR, 0.25),
    ...wallColliders(Bk, 0, 13.5, g - 1, PAR, 0.25),
    ...wallColliders(Gs, 0, 11, g - 1, PAR, 0.25, [[GSD[0], GSD[1], FL + 2.4]]),
    ...wallColliders(Mid, 0, 7.5, g - 1, PAR, 0.25, [[1.5, 3.5, FL + 2.4]]),
    ...wallColliders(Es, 0, 10, g - 1, PAR, 0.25),
    ...wallColliders(GF, 0, 5, g - 1, EAVE, 0.22),
    ...wallColliders(GE, 0, 8, g - 1, EAVE, 0.22),
    ...wallColliders(GW, 0, 7, g - 1, EAVE, 0.22, [[GD[0], GD[1], FL + 2.15]]),
    // the staff's room behind the coffee bar, shut (a block to its ceiling); the roofs (decks: stood on, landed on)
    polyCollider([[-314.5, 75.0], [-308.77, 75.0], [-308.77, 81.5], [-314.5, 81.5]], g - 1, TOP - 0.25),
    polyCollider(ringPairs(shop), TOP - 0.2, TOP, { deck: true }),
    polyCollider([[-308.5, 71.5], [-301, 71.5], [-301, 81.5], [-308.5, 81.5]], TOP - 0.2, TOP, { deck: true }),
    polyCollider(ringPairs(gh), HIGH - 0.4, (EAVE + HIGH) / 2, { deck: true }),
    // the coffee bar (its counter and back bar); in the produce room its register, the coolers and shelves down the west
    // wall, the produce case, the crate tables, the east shelf; in the greenhouse its wall of shelves, the crates, the
    // farm table and bench, the sofa and the stumps
    polyCollider([[-314.05, 73.3], [-306.55, 73.3], [-306.55, 74.05], [-314.05, 74.05]], FL - 0.5, FL + 1.0),
    polyCollider([[-307.25, 74.0], [-306.55, 74.0], [-306.55, 75.7], [-307.25, 75.7]], FL - 0.5, FL + 1.0),
    polyCollider([[-313.45, 74.55], [-310.55, 74.55], [-310.55, 75.0], [-313.45, 75.0]], FL - 0.5, FL + 0.95),
    polyCollider([[-308.3, 76.15], [-307.75, 76.15], [-307.75, 80.35], [-308.3, 80.35]], FL - 0.5, FL + 2.1),
    polyCollider([[-308.3, 80.45], [-301.2, 80.45], [-301.2, 81.3], [-308.3, 81.3]], FL - 0.5, FL + 2.2),
    polyCollider([[-302.2, 71.75], [-301.2, 71.75], [-301.2, 80.45], [-302.2, 80.45]], FL - 0.5, FL + 2.2),
    polyCollider([[-304.85, 71.7], [-302.15, 71.7], [-302.15, 72.25], [-304.85, 72.25]], FL - 0.5, FL + 2.1),
    polyCollider([[-305.95, 75.95], [-302.75, 75.95], [-302.75, 77.1], [-305.95, 77.1]], FL - 0.5, FL + 0.75),
    polyCollider([[-307.0, 78.4], [-303.8, 78.4], [-303.8, 79.55], [-307.0, 79.55]], FL - 0.5, FL + 0.75),
    polyCollider([[-308.25, 70.95], [-306.95, 70.95], [-306.95, 71.4], [-308.25, 71.4]], FL - 0.5, FL + 2.35),
    polyCollider([[-305.05, 70.95], [-303.75, 70.95], [-303.75, 71.4], [-305.05, 71.4]], FL - 0.5, FL + 2.35),
    polyCollider([[-308.35, 69.45], [-307.25, 69.45], [-307.25, 70.9], [-308.35, 70.9]], FL - 0.5, FL + 1.0),
    ...GH_TABLES.map(([x0, x1, z0, z1]) => polyCollider([[x0 - 0.05, z0 - 0.05], [x1 + 0.05, z0 - 0.05], [x1 + 0.05, z1 + 0.05], [x0 - 0.05, z1 + 0.05]], FL - 0.5, FL + 0.76)),
    ...[-307.15, -304.75].map((x) => polyCollider([[x - 0.22, 63.98], [x + 0.22, 63.98], [x + 0.22, 64.42], [x - 0.22, 64.42]], FL - 0.5, FL + 0.5))
  ];
  return { s, maxY: SIGN + 0.1, colliders: cols };
}

// Argus Farm Stop's cafe, 1200 Packard (Clague's grocery 1926-68, then a pet shop and a bike shop; the cafe since 2017,
// its market moved a few doors on to 1226 in 2022): a two-storey corner building, yellow all over, painted block below
// and stucco above, a front gable to Packard in grey shingles with green rakes and fascias. The ground floor a shopfront
// of green-framed glass under a green shed awning, a red door by the corner and stone pilasters on it; upstairs white
// double-hung sashes in green frames; Farm Stop painted in brown on the side toward Dewey, the side door under a little
// awning of its own; the one-storey yellow back wing behind. A bench by the door. Inside, through the glass: the cafe's
// counter, pastry case, tables and pendant lights, and its menu board. (As the reference photos show it; the market at
// 1226 is left as the survey has it: no photo of its outside to go by.)
const PK_STUCCO = [0.88, 0.71, 0.24];
const PK_SHINGLE = [0.21, 0.21, 0.22];
const PK_STONE = [0.72, 0.71, 0.67];
function argusPackard(B, T) {
  const s = surveyAt(1072, 1544);
  if (!s) return null;
  const K = shopKit(B, T), { box, P } = K;
  const g = groundOf(s.ring) - 0.3;
  const A = [1076, 1533.5], Bp = [1083.5, 1542.5], C = [1077.5, 1547.5];
  const inx = (C[0] - Bp[0]) / Math.hypot(C[0] - Bp[0], C[1] - Bp[1]), inz = (C[1] - Bp[1]) / Math.hypot(C[0] - Bp[0], C[1] - Bp[1]);
  const DEP = Math.hypot(C[0] - Bp[0], C[1] - Bp[1]), D = [A[0] + inx * DEP, A[1] + inz * DEP];
  const Pk = wallFrame(A[0], A[1], Bp[0], Bp[1], -inx, -inz); // Packard, u from the corner
  const Sd = wallFrame(A[0], A[1], D[0], D[1], -0.64, -0.77); // the side toward Dewey, u from the corner
  const Se = wallFrame(Bp[0], Bp[1], C[0], C[1], 0.64, 0.77);
  const Rr = wallFrame(D[0], D[1], C[0], C[1], inx, inz);
  const FL = groundHeight(...P(Pk, 1.2, 0, 1.5).filter((v, i) => i !== 1)) + 0.15;
  const ONE = FL + 3.5, EAVE = FL + 6.3, RIDGE = EAVE + (Pk.L / 2) * Math.tan((32 * Math.PI) / 180);
  const lining = { col: [0.9, 0.86, 0.76], m: B.room };
  // the walls: painted block on the ground floor (holed for the shopfront), stucco above; a green band between
  const lower = (e, holes) => holedWall(T, e, 0, e.L, g - 0.4, ONE, holes, 0.28, PK_STUCCO, B.paint, lining);
  lower(Pk, [[0.75, 1.75, FL, FL + 2.3], [2.2, 5.3, FL + 0.5, FL + 3.0], [5.8, 8.9, FL + 0.5, FL + 3.0], [9.4, 11.0, FL + 0.5, FL + 3.0]]);
  lower(Sd, [[6.55, 7.45, FL, FL + 2.2]]);
  lower(Se, [[2.5, 5.0, FL + 0.9, FL + 2.6]]);
  lower(Rr, []);
  for (const e of [Pk, Sd, Se, Rr]) {
    T.ebox(e, 0, e.L, ONE, EAVE, -0.28, 0, PK_STUCCO);
    box(e, -0.04, e.L + 0.04, ONE - 0.05, ONE + 0.22, 0, 0.07, AR_GREEN);
  }
  // the gables (Packard's and the back's) and the roof, its shingles in courses, green rakes and fascias
  for (const e of [Pk, Rr]) {
    const P0 = P(e, 0, EAVE, 0), P1 = P(e, e.L, EAVE, 0), Pt = P(e, e.L / 2, RIDGE, 0);
    B.tri(B.stone, P0, P1, Pt, PK_STUCCO);
    const I = (p) => [p[0] - e.nx * 0.28, p[1], p[2] - e.nz * 0.28];
    B.tri(B.stone, I(P0), I(Pt), I(P1), PK_STUCCO);
  }
  const OV = 0.4, tan = (RIDGE - EAVE) / (Pk.L / 2);
  const R = (u, dd, y) => P(Pk, u, y, dd); // u across Packard, dd from Packard's face (negative going back)
  const front = OV, back = -DEP - OV;
  for (const side of [-1, 1]) {
    const ue = side < 0 ? -OV : Pk.L + OV, ur = Pk.L / 2, ye = EAVE - OV * tan;
    // courses of shingles: strips each a shade off, a shadow line under each
    const n = 14;
    for (let k = 0; k < n; k++) {
      const t0 = k / n, t1 = (k + 1) / n;
      const ua = ue + (ur - ue) * t0, ub = ue + (ur - ue) * t1, ya = ye + (RIDGE + 0.03 - ye) * t0, yb = ye + (RIDGE + 0.03 - ye) * t1;
      const tone = 1 + ((k * 7) % 5 - 2) * 0.03;
      B.quad(B.stone, R(ua, front, ya), R(ua, back, ya), R(ub, back, yb), R(ub, front, yb), PK_SHINGLE.map((v) => v * tone));
      B.quad(B.stone, R(ua, front, ya - 0.025), R(ua, back, ya - 0.025), R(ua, back, ya), R(ua, front, ya), PK_SHINGLE.map((v) => v * 0.6));
    }
    // the rakes (green bargeboards) up each gable and the fascia along the eave
    for (const dd of [front, back]) {
      const a = R(ue, dd, ye), b = R(ur, dd, RIDGE + 0.03);
      const a2 = R(ue, dd, ye - 0.22), b2 = R(ur, dd, RIDGE - 0.19);
      B.quad(B.stone, a2, b2, b, a, AR_GREEN);
    }
    B.quad(B.stone, R(ue, front, ye - 0.2), R(ue, back, ye - 0.2), R(ue, back, ye), R(ue, front, ye), AR_GREEN);
    B.quad(B.stone, R(ue, front, ye - 0.2), R(ue, back, ye - 0.2), R(side < 0 ? 0 : Pk.L, back, EAVE - 0.05), R(side < 0 ? 0 : Pk.L, front, EAVE - 0.05), [0.8, 0.77, 0.7]);
  }
  rod(B, B.stone, R(Pk.L / 2, front, RIDGE + 0.05), R(Pk.L / 2, back, RIDGE + 0.05), 0.07, PK_SHINGLE.map((v) => v * 0.8), 6);
  // the stone pilasters on the corner, both faces
  for (const e of [Pk, Sd]) {
    box(e, 0, 0.5, g, ONE - 0.05, 0, 0.12, PK_STONE);
    box(e, -0.03, 0.53, ONE - 0.35, ONE - 0.05, 0, 0.17, PK_STONE.map((v) => v * 0.95));
  }
  // Packard's shopfront: the red door by the corner, three green-framed windows over a green kick plate, the awning
  K.door(Pk, 0.75, 1.75, FL, FL + 2.3, AR_RED, { lights: [1, 1], panel: 0.55, knob: [0.7, 0.7, 0.68] });
  for (const [a, b] of [[2.2, 5.3], [5.8, 8.9], [9.4, 11.0]]) {
    K.win(Pk, a, b, FL + 0.5, FL + 3.0, AR_GREEN, { cols: b - a > 2 ? 2 : 1, bars: [2.05], sill: AR_GREEN, d: -0.14 });
    box(Pk, a - 0.05, b + 0.05, g, FL + 0.5, 0, 0.05, AR_GREEN);
  }
  K.shed(Pk, 0.5, 11.4, FL + 3.35, 0.5, 1.5, AR_GREEN);
  // upstairs: white sashes in green frames (their glass the landmarks' own, lit in the rooms after dark)
  const sash = (e, u, y0, y1, w = 1.0) => {
    box(e, u - w / 2 - 0.1, u + w / 2 + 0.1, y0 - 0.1, y1 + 0.1, 0, 0.06, AR_GREEN);
    box(e, u - w / 2, u + w / 2, y0, y1, 0.06, 0.07, [0.2, 0.22, 0.24], B.glass);
    for (const [a, b] of [[y0, y0 + 0.06], [(y0 + y1) / 2 - 0.035, (y0 + y1) / 2 + 0.035], [y1 - 0.06, y1]]) box(e, u - w / 2, u + w / 2, a, b, 0.06, 0.1, [0.94, 0.93, 0.9]);
    for (const a of [u - w / 2, u + w / 2 - 0.06]) box(e, a, a + 0.06, y0, y1, 0.06, 0.1, [0.94, 0.93, 0.9]);
    box(e, u - w / 2 - 0.14, u + w / 2 + 0.14, y0 - 0.16, y0 - 0.1, 0, 0.12, AR_GREEN);
  };
  for (const u of [2.4, 5.85, 9.3]) sash(Pk, u, ONE + 0.75, ONE + 2.3);
  sash(Pk, Pk.L / 2, EAVE + 0.6, EAVE + 1.45, 0.75);
  for (const u of [2.3, 5.4]) sash(Sd, u, ONE + 0.75, ONE + 2.3);
  for (const u of [2.3, 5.4]) sash(Se, u, ONE + 0.75, ONE + 2.3);
  for (const u of [2.3, 5.4]) sash(Rr, u, ONE + 0.75, ONE + 2.3);
  // the side toward Dewey: the side door under its own awning; a window on the far side
  K.door(Sd, 6.55, 7.45, FL, FL + 2.2, AR_RED, { lights: [1, 1], panel: 0.6 });
  K.shed(Sd, 6.25, 7.75, FL + 2.75, 0.35, 0.9, AR_GREEN, 0.16);
  K.win(Se, 2.5, 5.0, FL + 0.9, FL + 2.6, AR_GREEN, { cols: 2, sill: AR_GREEN });
  // the back wing: one storey, flat roofed, a green coping
  const wing = [1057.5, 1548.5, D[0], D[1], C[0], C[1], 1068.5, 1551, 1057.5, 1551.5];
  const WH = FL + 3.4;
  for (const e of edgesOf(wing)) {
    if (Math.abs(e.ax - D[0]) + Math.abs(e.az - D[1]) < 0.1 && e.L > 7) continue; // (the main block's back wall)
    T.ebox(e, 0, e.L, g - 0.4, WH, -0.25, 0, PK_STUCCO, B.paint);
    box(e, -0.04, e.L + 0.04, WH, WH + 0.06, -0.3, 0.05, AR_GREEN);
  }
  B.prism(insetRing(wing, 0.25), WH - 0.25, WH - 0.1, [0.3, 0.3, 0.31]);
  // inside: the cafe behind the shopfront
  const room = [A[0], A[1], Bp[0], Bp[1], C[0], C[1], D[0], D[1]], ir = insetRing(room, 0.3);
  flatFace(B, B.room, ir, FL - 0.02, [0.46, 0.33, 0.22]);
  flatFace(B, B.room, ir, ONE - 0.2, [0.93, 0.9, 0.84]);
  const Q = (u, dd, y) => P(Pk, u, y, -dd); // dd metres in from Packard's face
  // the counter along the back, a pastry case on it, the menu board over it and pendant lamps
  T.ebox(Pk, 3.0, 9.8, FL, FL + 1.0, -6.6, -5.8, [0.42, 0.28, 0.18], B.room);
  T.ebox(Pk, 6.2, 8.4, FL + 1.0, FL + 1.45, -6.5, -5.9, [0.6, 0.68, 0.72], B.see);
  for (let k = 0; k < 6; k++) lathe(B, B.room, ...Q(6.45 + k * 0.33, 6.2, FL + 1.02), [[0, 0], [0.11, 0.01], [0.12, 0.05], [0.08, 0.08], [0, 0.09]], [0.82, 0.6, 0.32], 10);
  wallSign(B, Pk, 4.0, 7.4, FL + 1.55, FL + 2.95, -7.48, 'cafeMenu', 0.35);
  for (const u of [3.5, 6.0, 8.5]) {
    const [x, y, z] = Q(u, 5.0, ONE - 0.2);
    rod(B, B.stone, [x, y, z], [x, y - 0.8, z], 0.006, AR_BLACK, 4);
    lathe(B, B.lit, x, y - 0.95, z, [[0.17, 0], [0.12, 0.08], [0.05, 0.14], [0, 0.15]], [1, 0.82, 0.55], 14);
  }
  for (const u of [3.2, 6.3, 9.4]) {
    const [x, y, z] = Q(u, 2.4, FL);
    lathe(B, B.room, x, y, z, [[0.24, 0], [0.24, 0.03], [0.04, 0.05], [0.035, 0.73], [0.38, 0.73], [0.38, 0.76], [0, 0.77]], [0.18, 0.15, 0.12], 14);
  }
  wallSign(B, Pk, 9.55, 10.85, FL + 1.55, FL + 1.81, -0.25, 'neonCoffee', 1);
  // a bench by the door and an A-board, as in the photos
  {
    const gy = groundHeight(...P(Pk, 3.6, 0, 0.6).filter((v, i) => i !== 1));
    box(Pk, 2.6, 4.6, gy + 0.42, gy + 0.48, 0.3, 0.75, AR_WOOD);
    box(Pk, 2.6, 4.6, gy + 0.5, gy + 0.85, 0.22, 0.3, AR_WOOD);
    for (const u of [2.75, 4.45]) box(Pk, u - 0.05, u + 0.05, gy - 0.05, gy + 0.42, 0.32, 0.72, AR_WOOD.map((v) => v * 0.8));
    const [cx, , cz] = P(Pk, 3.6, gy, 0.485);
    solidBox(B, cx, cz, Pk.tx, Pk.tz, 1.0, 0.27, gy - 0.3, gy + 0.85);
    for (const u of [3.1, 4.1]) { const [sx, , sz] = P(Pk, u, gy, 0.55); seatAt(B, sx, gy + 0.47, sz, Pk.nx, Pk.nz, 'bench'); }
  }
  return { s, maxY: RIDGE + 0.2 };
}

const MODELS = [
  ['Michigan League', michiganLeague],
  ['Rackham Building', rackham],
  ['Museum of Art', museumOfArt],
  ['Hatcher Library', hatcher],
  ['Crisler Center', crisler],
  ['Yost Ice Arena', yost],
  ['Kerrytown', kerrytown],
  ['Farmers Market', farmersMarket],
  ['District Library', districtLibrary],
  ['Tower Plaza', towerPlaza],
  ['Gandy Dancer', gandyDancer],
  ['Amtrak Station', amtrakStation],
  ['Huron High School', huronHigh],
  ['Atomic Object', atomicObject],
  ['Nickels Arcade', nickelsArcade],
  ['Washtenaw Dairy', washtenawDairy],
  ['Argus Farm Stop (Liberty)', argusLiberty],
  ['Argus Farm Stop (Packard)', argusPackard]
];

// Face brick in running bond (modular courses 68 mm, bricks 203 mm), joints a little darker and each brick a shade off
// its neighbours; past 9-24 m it settles to the plain colour so it doesn't shimmer. The courses run along whichever of
// x and z the wall faces across; a top face is left plain.
function brickMaterial() {
  // (the colour attribute read in colorNode only: with vertexColors on as well it would be multiplied in twice)
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, side: THREE.DoubleSide });
  const n = normalWorld;
  const along = mix(positionWorld.x, positionWorld.z, step(abs(n.z), abs(n.x)));
  const y = positionWorld.y.div(0.0677), row = floor(y);
  const u = along.div(0.203).add(row.mul(0.5));
  const near = float(1).sub(smoothstep(9, 24, positionWorld.distance(cameraPosition))).mul(step(abs(n.y), 0.5));
  const joint = max(step(fract(y), 0.15), step(fract(u), 0.045)).mul(near);
  const tone = mx_noise_float(vec3(floor(u), row, 0.5)).mul(0.08).mul(near).add(1);
  // (Lamp: and a flat face, the Farmers Market's floor, is brick pavers laid in running bond, 100 by 200 mm, sanded
  // joints a little lighter)
  const flat = step(0.5, abs(n.y)).mul(float(1).sub(smoothstep(8, 22, positionWorld.distance(cameraPosition))));
  const py = positionWorld.z.div(0.1), prow = floor(py), pu = positionWorld.x.div(0.2).add(prow.mul(0.5));
  const pjoint = max(step(fract(py), 0.1), step(fract(pu), 0.05)).mul(flat);
  const ptone = mx_noise_float(vec3(floor(pu), prow, 3.5)).mul(0.14).mul(flat).add(1);
  m.colorNode = vertexColor().mul(tone).mul(ptone).mul(float(1).sub(joint.mul(0.28))).mul(pjoint.mul(0.25).add(1));
  return m;
}

// Plate glass that gives back the sky and the street (the landmarks' glass, nearly a mirror), still lit from inside at
// dusk and night as theirs is
function clearGlass() {
  const m = landmarkGlass();
  m.roughness = 0.04;
  m.metalness = 0.92;
  return m;
}

// Yost's glass: its colour the vertices', the upper panes (sheen 1) nearly a mirror and the lower rough and dark; lit at
// dusk and night as much as each vertex's glow says, in a warm room's light, the hall's cooler lamps or its own colour
// (the canopy's letters) by its hue
function yostGlass() {
  const m = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide });
  const a = attribute('yost', 'vec3'), vc = vertexColor();
  m.colorNode = vc;
  m.roughnessNode = mix(float(0.6), float(0.06), a.y);
  m.metalnessNode = mix(float(0.1), float(0.7), a.y);
  const light = mix(mix(color(0xffc98a), color(0xe4ecff), clamp(a.z.mul(2), 0, 1)), vc.mul(3), clamp(a.z.mul(2).sub(1), 0, 1));
  m.emissiveNode = light.mul(a.x).mul(mix(float(0.003), float(0.3), smoothstep(0.35, 1.3, cityUniforms.uInteriorGlow)));
  return m;
}

// Wire glass, one see-through material (on the Xbox a pale opaque tint): a little green, a little milky, and lit from
// below at dusk and night as the gallery's lamps come on
function skylightGlass() {
  const m = new THREE.MeshStandardNodeMaterial({ color: 0xd4e2dc, roughness: 0.35, metalness: 0.1, side: THREE.DoubleSide,
    transparent: !XBOX, opacity: XBOX ? 1 : 0.34, depthWrite: XBOX });
  m.emissiveNode = color(0xffd7a0).mul(mix(float(XBOX ? 0.05 : 0.01), float(0.55), smoothstep(0.35, 1.3, cityUniforms.uInteriorGlow)));
  return m;
}

// A builder with every channel the models draw into
function shopBuilder() {
  const B = builder();
  B.brick = { pos: [], col: [] };
  B.aoGlass = { pos: [], col: [] };
  B.skylight = { pos: [], col: [] };
  B.yost = { pos: [], col: [], yost: [] };
  // (the corner shops': rock-faced and painted block, their lit rooms, lamps and neon, awnings, see-through glass, the
  // light their lamps throw, and their signs' lettering)
  for (const k of ['rock', 'paint', 'room', 'lit', 'cloth', 'see', 'wash']) B[k] = { pos: [], col: [] };
  B.signs = { pos: [], uv: [], glow: [] };
  B.solids = [];
  B.seats = [];
  B.walkIns = [];
  return B;
}

// The materials, made once and shared by the town's landmarks and the walk-in shops' furniture and doors (made later,
// as the player comes near)
let MATS = null;
function shopMats() {
  if (MATS) return MATS;
  MATS = {
    stone: new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide, flatShading: true }),
    glass: landmarkGlass(), brick: brickMaterial(), aoGlass: clearGlass(), rock: blockMaterial(1), paint: blockMaterial(0),
    room: roomMaterial(), lit: lampMaterial(), cloth: clothMaterial(), see: shopWindowGlass(), wash: washMaterial(), signs: shopSignMaterial()
  };
  return MATS;
}

// The corner shops' channels as meshes into `group` (all but the landmarks' own: masonry and glass are drawn here too
// when `all`), each named `prefix` and its part
function shopMeshes(B, group, prefix, all = false) {
  const M = shopMats();
  const mesh = (m, mat, name, shadow = true) => {
    if (!m.pos.length) return null;
    const geo = new THREE.BufferGeometry();
    if (m === B.see && localReflections && !XBOX) {
      // While the pane is still in world space, before the door is hinged.
      const rise = new Float32Array(m.pos.length / 3);
      for (let i = 0; i < rise.length; i++) rise[i] = m.pos[3 * i + 1] - groundHeight(m.pos[3 * i], m.pos[3 * i + 2]);
      geo.setAttribute('paneRise', new THREE.BufferAttribute(rise, 1));
    }
    geo.setAttribute('position', new THREE.Float32BufferAttribute(m.pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(m.col, 3));
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    const out = new THREE.Mesh(geo, mat);
    out.name = prefix + name;
    out.castShadow = shadow;
    out.receiveShadow = true;
    group.add(out);
    return out;
  };
  if (all) { mesh(B.stone, M.stone, 'Masonry'); mesh(B.glass, M.glass, 'Glass'); }
  mesh(B.rock, M.rock, 'RockBlock');
  mesh(B.paint, M.paint, 'PaintedBlock');
  // (a room's inside is lit by itself, not the sun through its roof: no shadows on it)
  const room = mesh(B.room, M.room, 'Rooms', false);
  if (room) room.receiveShadow = false;
  mesh(B.lit, M.lit, 'Lamps', false);
  mesh(B.cloth, M.cloth, 'Awnings');
  const see = mesh(B.see, M.see, 'WindowGlass', false);
  if (see) { see.receiveShadow = false; see.renderOrder = 2; }
  if (B.wash.pos.length) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(B.wash.pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(B.wash.col, 3));
    geo.computeBoundingSphere();
    const w = new THREE.Mesh(geo, M.wash);
    w.name = prefix + 'LampLight';
    w.renderOrder = 3;
    group.add(w);
  }
  if (B.signs.pos.length) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(B.signs.pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(B.signs.uv, 2));
    geo.setAttribute('glow', new THREE.Float32BufferAttribute(B.signs.glow, 1));
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    const sg = new THREE.Mesh(geo, M.signs);
    sg.name = prefix + 'Signs';
    sg.receiveShadow = true;
    group.add(sg);
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Shops the player walks into on foot (Washtenaw Dairy, the farm stop on W Liberty). Each model gives (B.walkIns):
//   rooms: [{ ring: [x, z, ...], floor, ceil }] the floor the player walks inside, the ceiling the camera keeps under
//   decks: [{ ring, top }] what's walked on: the floor (out under the doors' sills) and the steps up to it
//   furnish(B, T, near): draws its fittings: coarse from afar (seen through the glass), and in full, high poly, only
//     while the player is within NEAR_IN (and dropped again past NEAR_OUT: it's made and let go as they come and go)
//   arrive: { x, z } (optional) where the Teleport list's Hangouts sets you down outside, facing the first door, when
//   the way out from it is taken up (main.js)
//   doors: [{ e, u0, u1, y0, d, leaf(B, T) }] each door's leaf (drawn as it stands shut), hinged at u0, d out from
//     the wall's face: it swings in as the player on foot comes up to it from either side, and shuts behind them
// Their walls, floors, steps and roofs are colliders of the model's own; the places to sit inside are seats.js's.
// rooms and doors are what the camera (cameras.js keepIndoors) and this file's update need; the rest is the model's.
const NEAR_IN = 30, NEAR_OUT = 42, DOOR_REACH = 2.4, DOOR_OPEN = 1.5;
function buildWalkIns(group, specs = []) {
  const built = (draw, name) => {
    const B = shopBuilder(), T = tools(B), g = new THREE.Group();
    draw(B, T);
    shopMeshes(B, g, name, true);
    g.name = name;
    return g;
  };
  const drop = (g) => { g.removeFromParent(); g.traverse((o) => o.geometry?.dispose()); };
  const shops = specs.map((sp) => {
    const far = built((B, T) => sp.furnish(B, T, false), 'WalkInFar' + sp.key);
    group.add(far);
    const doors = sp.doors.map((d) => {
      const e = d.e, hx = e.ax + e.tx * d.u0 + e.nx * d.d, hz = e.az + e.tz * d.u0 + e.nz * d.d;
      const leaf = built((B, T) => d.leaf(B, T), 'WalkInDoor' + sp.key);
      leaf.traverse((o) => o.geometry?.translate(-hx, 0, -hz));
      const pivot = new THREE.Group();
      pivot.position.set(hx, 0, hz);
      pivot.add(leaf);
      group.add(pivot);
      // which way round swings it in (away from the street, -n)
      const sign = -e.tz * e.nx + e.tx * e.nz > 0 ? 1 : -1;
      const w = d.u1 - d.u0;
      return { pivot, sign, t: 0, x: hx + e.tx * w / 2, z: hz + e.tz * w / 2, y: d.y0, nx: e.nx, nz: e.nz };
    });
    let cx = 0, cz = 0, n = 0;
    for (const r of sp.rooms) for (let i = 0; i < r.ring.length; i += 2) { cx += r.ring[i]; cz += r.ring[i + 1]; n++; }
    return { sp, far, near: null, doors, cx: cx / n, cz: cz / n };
  });
  log(`[walk-in shops] ${shops.map((s) => s.sp.name).join(', ')}`);

  // The people in them while they're open: the town's own (pedestrians.js), posed as the people seen in the shops
  // along the streets are (shop-interiors.js poseOf), and only while the shop's inside is built near the player;
  // lit by the room's own light, so one draw with no shadows (an Xbox's frame has room for it)
  const crowd = new PersonCrowd(12, { farDistance: 22, castShadow: false });
  const uPeopleLight = uniform(new THREE.Color(1, 0.93, 0.84));
  for (const m of crowd.meshes) {
    m.material.lights = false;
    m.material.colorNode = m.material.colorNode.mul(uPeopleLight).mul(normalWorld.y.mul(0.3).add(0.74));
    m.name = 'WalkIn' + m.name;
    m.receiveShadow = false;
    group.add(m);
  }
  const root = new THREE.Object3D();
  // what they hold (inShop's `hold`), in the right hand: a cone of ice cream, a donut, a paper cup of coffee
  const heldMat = (c) => new THREE.MeshBasicMaterial({ color: new THREE.Color(...c) });
  const lath = (prof, n = 10) => new THREE.LatheGeometry(prof.map(([r, h]) => new THREE.Vector2(r, h)), n);
  const HELD = {
    cone: [[lath([[0, -0.11], [0.035, 0.02], [0.033, 0.025], [0, 0.025]]), [0.8, 0.6, 0.32]], [new THREE.SphereGeometry(0.04, 10, 8).translate(0, 0.045, 0), [0.97, 0.86, 0.9]]],
    donut: [[new THREE.TorusGeometry(0.045, 0.022, 8, 14).rotateX(Math.PI / 2), [0.78, 0.52, 0.28]], [new THREE.TorusGeometry(0.045, 0.012, 6, 14).rotateX(Math.PI / 2).translate(0, 0.016, 0), [0.45, 0.28, 0.2]]],
    cup: [[lath([[0, -0.05], [0.032, -0.05], [0.042, 0.07], [0, 0.07]]), [0.9, 0.88, 0.84]], [lath([[0, 0.07], [0.045, 0.07], [0.04, 0.085], [0, 0.085]]), [0.3, 0.28, 0.27]]]
  };
  const _hand = new THREE.Vector3();
  const heldOf = (p) => {
    if (p.held !== undefined) return p.held;
    const parts = HELD[p.spot.hold];
    if (!parts) return (p.held = null);
    const g = new THREE.Group();
    g.name = 'WalkInHeld';
    for (const [geo, c] of parts) g.add(new THREE.Mesh(geo, heldMat(c)));
    group.add(g);
    return (p.held = g);
  };
  const hash1 = (n) => { const v = Math.sin(n * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); };
  let clock = 0;
  const peopleOf = (s) => s.folk || (s.folk = (s.sp.people || []).map((sp, i) => {
    const seed = hash1(s.cx * 0.37 + i * 13.7), female = hash1(seed * 9.1) < 0.5, hair = hash1(seed * 3.3);
    return { spot: sp, phase: hash1(seed * 5.5), rig: new PersonRig({ seed: seed * 977 + 0.13, female, scale: (female ? 0.91 : 0.97) + hash1(seed * 4.4) * 0.09,
      girth: 0.9 + hash1(seed * 6.6) * 0.22, hair: female ? (hair < 0.68 ? 1 : 0.3 + hair * 0.25) : hair < 0.08 ? 1 : hair * 0.35 }) };
  }));
  function pose(dt, x, z) {
    clock += dt;
    crowd.begin();
    for (const s of shops) {
      const open = Boolean(s.near && s.sp.open?.(LIFE));
      for (const sp of s.sp.people || []) sp.here = open;
      if (s.folk) for (const p of s.folk) if (p.held) p.held.visible = open;
      if (!open) continue;
      for (const p of peopleOf(s)) {
        const sp = p.spot;
        let off = 0;
        if (sp.roam) {
          // along the counter and back, stopping at each end
          const u = clock * 0.11 + p.phase * 7, k = u - Math.floor(u), sm = (v) => { v = Math.max(0, Math.min(1, v)); return v * v * (3 - 2 * v); };
          off = sp.roam * (k < 0.5 ? sm((k - 0.1) / 0.25) * 2 - 1 : 1 - sm((k - 0.6) / 0.25) * 2) * 0.5;
        }
        root.position.set(sp.x + (sp.rx || 0) * off, sp.y, sp.z + (sp.rz || 0) * off);
        root.rotation.set(0, sp.yaw, 0);
        root.updateMatrixWorld(true);
        const P = poseOf(p, clock);
        p.rig.perch(root, P);
        crowd.add(p.rig, Math.hypot(sp.x - x, sp.z - z));
        const held = sp.hold && heldOf(p);
        if (held) {
          const R = P.hands[1];
          held.position.copy(root.localToWorld(_hand.set(R[0], R[1] + 0.04, R[2] + 0.02)));
          held.rotation.set(0, sp.yaw, 0);
          held.updateMatrixWorld(true);
        }
      }
    }
    crowd.end();
  }

  // the player's position (x, y, z), on foot or not
  function update(dt, x, y, z, onFoot) {
    for (const s of shops) {
      const d = Math.hypot(x - s.cx, z - s.cz);
      if (!s.near && d < NEAR_IN) {
        s.near = built((B, T) => s.sp.furnish(B, T, true), 'WalkInNear' + s.sp.key);
        group.add(s.near);
        s.far.visible = false;
      } else if (s.near && d > NEAR_OUT) {
        drop(s.near);
        s.near = null;
        s.far.visible = true;
      }
      for (const dr of s.doors) {
        const near = onFoot && Math.hypot(x - dr.x, z - dr.z) < DOOR_REACH && Math.abs(y - dr.y) < 2;
        const t = Math.max(0, Math.min(1, dr.t + (near ? dt * 2.4 : -dt * 1.4)));
        if (t === dr.t) continue;
        dr.t = t;
        dr.pivot.rotation.y = dr.sign * DOOR_OPEN * t * t * (3 - 2 * t);
        // (the scene's matrices update only for what main.js lists as moving: this places itself)
        dr.pivot.updateMatrixWorld(true);
      }
    }
    pose(dt, x, z);
  }
  // The floor or step under (x, z) the player on foot stands on, coming from height y: the highest of a shop's decks
  // (its floor, the steps up to its doors) no more than a step above them, or -Infinity (controllers.js
  // getGroundHeight, as a parking structure's decks)
  function top(x, z, y) {
    let best = -Infinity;
    for (const s of shops) {
      if (Math.abs(x - s.cx) > 30 || Math.abs(z - s.cz) > 30) continue;
      for (const d of s.sp.decks) if (d.top > best && d.top <= y + 0.62 && inRing(d.ring, x, z)) best = d.top;
    }
    return best;
  }
  // the room the player at (x, y, z) is in, or null: { shop, room }
  function roomAt(x, y, z) {
    for (const s of shops) {
      if (Math.abs(x - s.cx) > 40 || Math.abs(z - s.cz) > 40) continue;
      for (const r of s.sp.rooms) if (y > r.floor - 0.6 && y < r.ceil && inRing(r.ring, x, z)) return { shop: s, room: r };
    }
    return null;
  }
  // Keeps a camera following the player indoors inside: drawn in along the line from them (head height) until every
  // point of the way is inside one of the shop's rooms, a hand's width from the walls, and kept under the ceiling.
  // How far out it may be is found to the centimetre, not in steps, so it doesn't tick in and out as they walk; it
  // comes in as far as it must at once (smoothly, as the walls near) and lets back out over a second or so
  let held = 1;
  function keepIndoors(cam, look, at, dt = 1 / 60) {
    const hit = roomAt(at.x, at.y, at.z);
    if (!hit) { held = 1; return false; }
    const rooms = hit.shop.sp.rooms;
    const inside = (x, z, m) => rooms.some((r) => inRing(r.ring, x, z) && inRing(r.ring, x + m, z) && inRing(r.ring, x - m, z) && inRing(r.ring, x, z + m) && inRing(r.ring, x, z - m));
    const ceilAt = (x, z) => { let c = hit.room.ceil; for (const r of rooms) if (inRing(r.ring, x, z)) c = r.ceil; return c; };
    // how far out it may be: up to a hand's width from the walls (`soft`), eased toward; never past a couple of
    // fingers' from them (`hard`), however fast the walls come at it
    const reach = (m) => {
      const ok = (t) => inside(at.x + (cam.x - at.x) * t, at.z + (cam.z - at.z) * t, m);
      for (let i = 1; i <= 24; i++) {
        if (ok(i / 24)) continue;
        let lo = (i - 1) / 24, hi = i / 24;
        for (let j = 0; j < 7; j++) { const mid = (lo + hi) / 2; if (ok(mid)) lo = mid; else hi = mid; }
        return lo;
      }
      return 1;
    };
    const soft = reach(0.45), hard = reach(0.08);
    held += (soft - held) * (1 - Math.exp(-dt * (soft < held ? 7 : 2.5)));
    held = Math.min(held, hard);
    let f = held;
    if (f < 1) { cam.x = at.x + (cam.x - at.x) * f; cam.z = at.z + (cam.z - at.z) * f; }
    cam.y = Math.max(hit.room.floor + 0.5, Math.min(cam.y, ceilAt(cam.x, cam.z) - 0.25));
    look.y = Math.min(look.y, hit.room.ceil - 0.3);
    return true;
  }
  // Each room as somewhere rain and snow don't fall (weather.js): its outline's convex hull, pushed out past the walls,
  // as the lines it lies inside of, { planes: [[nx, nz, d]] (inside where nx x + nz z <= d), y0, y1 }
  function shelters() {
    const out = [];
    for (const s of shops) for (const r of s.sp.awnings || s.sp.rooms) {
      const pts = [];
      for (let i = 0; i < r.ring.length; i += 2) pts.push([r.ring[i], r.ring[i + 1]]);
      pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
      const lo = [], hi = [];
      for (const p of pts) { while (lo.length > 1 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
      for (const p of pts.slice().reverse()) { while (hi.length > 1 && cross(hi[hi.length - 2], hi[hi.length - 1], p) <= 0) hi.pop(); hi.push(p); }
      const hull = lo.slice(0, -1).concat(hi.slice(0, -1));
      const cx = hull.reduce((a, p) => a + p[0], 0) / hull.length, cz = hull.reduce((a, p) => a + p[1], 0) / hull.length;
      const planes = hull.map((a, i) => {
        const b = hull[(i + 1) % hull.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        let nx = (b[1] - a[1]) / l, nz = -(b[0] - a[0]) / l;
        if (nx * (cx - a[0]) + nz * (cz - a[1]) > 0) { nx = -nx; nz = -nz; }
        return [nx, nz, nx * a[0] + nz * a[1] + 0.35];
      });
      const xs = pts.map(p => p[0]), zs = pts.map(p => p[1]);
      out.push({ planes, y0: r.floor - 1, y1: r.ceil + 0.6,
        x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) });
    }
    return out;
  }
  // each shop's first door and the middle of its rooms, for the Teleport list's Hangouts (main.js)
  const entrances = () => shops.map((s) => ({ key: s.sp.key, name: s.sp.name, door: s.doors[0], cx: s.cx, cz: s.cz, arrive: s.sp.arrive }));
  return { update, top, roomAt, keepIndoors, shelters, entrances, count: shops.length };
}

function buildMoreLandmarks(group, colliders, seats = [], walkIns = [], signBands = []) {
  const B = shopBuilder(), T = tools(B), built = [];
  B.seats = seats;
  B.walkIns = walkIns;
  B.signBands = signBands;
  B.knocks = [];
  B.pave = [];
  for (const [name, make] of MODELS) {
    const made = make(B, T, group);
    if (!made) continue;
    for (const { s, maxY, open, colliders: own } of [].concat(made)) {
      // the first strip carries the survey block it replaces (an open shed's strip is only a post's footprint; a model
      // with a way through it, as Nickels Arcade, gives its own walls)
      const c = own || (open ? [{ minX: s.b.cx - 0.2, maxX: s.b.cx + 0.2, minZ: s.b.cz - 0.2, maxZ: s.b.cz + 0.2, maxY, keepsSurvey: true }] : strips(s.ring, maxY));
      if (!c.length) continue;
      c[0].replaces = s.b;
      colliders.push(...c);
    }
    built.push(name);
  }
  // the paving laid over the lawn round a shop (the Dairy's), in the town's sidewalk material so its flags, joints and
  // stains run on from the sidewalk's; each triangle turned to face up
  if (B.pave.length) {
    const v = B.pave;
    for (let i = 0; i + 8 < v.length; i += 9) {
      const ax = v[i + 3] - v[i], az = v[i + 5] - v[i + 2], bx = v[i + 6] - v[i], bz = v[i + 8] - v[i + 2];
      if (az * bx - ax * bz < 0) for (let k = 0; k < 3; k++) [v[i + 3 + k], v[i + 6 + k]] = [v[i + 6 + k], v[i + 3 + k]];
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(v.length / 3 * 2), 2));
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, createSidewalkMaterial());
    mesh.name = 'ShopPaving';
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  // (their furniture: tables and benches solid to the car; the places to sit went straight into `seats`)
  colliders.push(...B.solids);
  const M = shopMats();
  // what a car sends flying (the farm stop's stands, pots and chalkboard): each its own mesh, one instance placed at its
  // foot, solid by itself, thrown and tumbled by knockdowns.js
  for (const k of B.knocks) {
    const B2 = shopBuilder(), g = groundHeight(k.x, k.z) + LIFT.slab; // (standing on paving)
    k.draw(B2, shopKit(B2, tools(B2)));
    B.seats.push(...B2.seats); // (a picnic table's places to sit; its own solid box is the collider below)
    const pos = B2.stone.pos;
    for (let i = 0; i < pos.length; i += 3) { pos[i] -= k.x; pos[i + 1] -= g; pos[i + 2] -= k.z; }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(B2.stone.col, 3));
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    const im = new THREE.InstancedMesh(geo, M.stone, 1);
    im.setMatrixAt(0, new THREE.Matrix4().makeTranslation(k.x, g, k.z));
    im.computeBoundingSphere();
    im.name = 'ShopKnockable';
    im.castShadow = true;
    im.receiveShadow = true;
    group.add(im);
    const c = { minX: k.x - k.hx, maxX: k.x + k.hx, minZ: k.z - k.hz, maxZ: k.z + k.hz, minY: g - 0.3, maxY: g + k.height };
    c.knock = { kind: k.kind, x: k.x, z: k.z, g, height: k.height, r: Math.max(k.hx, k.hz), parts: [im, 0], down: false };
    colliders.push(c);
  }
  const mesh = (m, mat, name) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(m.pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(m.col, 3));
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    const out = new THREE.Mesh(geo, mat);
    out.name = name;
    out.castShadow = true;
    out.receiveShadow = true;
    return out;
  };
  group.add(
    mesh(B.stone, M.stone, 'MoreLandmarksMasonry'),
    mesh(B.glass, M.glass, 'MoreLandmarksGlass'),
    mesh(B.brick, M.brick, 'MoreLandmarksBrick'),
    mesh(B.aoGlass, M.aoGlass, 'MoreLandmarksClearGlass'));
  if (B.plaza) {
    const tower = mesh(B.plaza, plazaGlass(), 'TowerPlazaGlass');
    tower.geometry.setAttribute('windowMeters', new THREE.Float32BufferAttribute(B.plaza.windows, 2));
    tower.castShadow = false;
    group.add(tower);
  }
  // Yost's glass, its night lighting in an attribute of its own (no shadow: the frames round it cast that)
  if (B.yost.pos.length) {
    const yg = mesh(B.yost, yostGlass(), 'YostGlass');
    yg.geometry.setAttribute('yost', new THREE.Float32BufferAttribute(B.yost.yost, 3));
    yg.castShadow = false;
    group.add(yg);
  }
  // the corner shops: their block, rooms, lamps and awnings; the glass you see into (drawn after what's behind it, no
  // shadow), the lamps' light on the walls, and the signs
  shopMeshes(B, group, 'Shops');
  // the arcade's wire-glass skylight lets the sun through (no shadow of its own, only its iron's) and glows at night
  if (B.skylight.pos.length) {
    const sky = mesh(B.skylight, skylightGlass(), 'MoreLandmarksSkylight');
    sky.castShadow = false;
    sky.receiveShadow = false;
    sky.renderOrder = 2;
    group.add(sky);
  }
  return built;
}

export { buildMoreLandmarks, buildWalkIns, ARGUS_STALLS };
