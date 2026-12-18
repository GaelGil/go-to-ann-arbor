import * as THREE from 'three/webgpu';
import { spillwayPlan, buildDam } from './argo-dam.js';
import { color, normalViewGeometry, positionLocal, time, vec3, mix, smoothstep, positionGeometry, positionWorld, mx_noise_float } from 'three/tsl';

// The Argo Cascades: the old millrace beside Argo Dam, rebuilt in 2012 as a channel of nine drops of about a foot each
// between rock weirs and pools, carrying paddlers from Argo Pond down to the Huron below the dam (OpenStreetMap's
// "Argo Cascades" stream and its weirs). Here the channel's water steps down weir by weir instead of following the
// river's 10 m level grid, white water pours through each weir's chute and over its rocks, and the current runs fast
// through the chutes (terrain.js takes the levels, river.js cuts the water fine at the drops, controllers.js the kayak).

// The channel's middle, from the pond to the river, in the city's metres
const LINE = [[225.2, -1257.4], [297.0, -1228.5], [419.0, -1228.5], [506.5, -1205.2], [563.4, -1151.9],
  [622.8, -1106.3], [622.8, -1089.7], [611.2, -1064.1]];
const SEGS = [];
{
  let s = 0;
  for (let i = 0; i + 1 < LINE.length; i++) {
    const [ax, az] = LINE[i], [bx, bz] = LINE[i + 1], len = Math.hypot(bx - ax, bz - az);
    SEGS.push({ ax, az, tx: (bx - ax) / len, tz: (bz - az) / len, len, s });
    s += len;
  }
}
const LENGTH = SEGS.at(-1).s + SEGS.at(-1).len;
const hit = { s: 0, d: 0, tx: 0, tz: 0, dist: Infinity }; // what locate() found last
const POND = 7.21, OUTLET = 4.35; // the water's level at the top and the bottom
const HALF = 12.5; // half the channel's width

// Each drop: where it is along the channel, its weir's two ends and its chute (the gap in the rocks) where the map has
// them, else straight across with the chute in the middle
const MAPPED = [[361.3, -1217.4, 362.1, -1231.3, 363.8, -1245.2], [414.1, -1214.1, 417.8, -1227.4, 419.0, -1241.9],
  [461.9, -1204.1, 470.2, -1218.0, 476.0, -1233.0], [496.6, -1189.7, 505.6, -1205.2, 513.1, -1227.4],
  [513.1, -1177.4, 525.9, -1190.2, 537.0, -1197.4], [556.8, -1145.2, 563.0, -1152.4, 573.3, -1166.3],
  [607.9, -1108.6, 613.7, -1115.2, 624.4, -1128.6]];
const DROPS = [85, 115].map((s) => {
  const p = along(s), seg = segAt(s);
  return { s, gap: 0, a: [p[0] + seg.tz * HALF, p[1] - seg.tx * HALF], b: [p[0] - seg.tz * HALF, p[1] + seg.tx * HALF] };
}).concat(MAPPED.map((w) => {
  const c = locate(w[2], w[3]);
  return { s: c.s, gap: c.d, a: [w[0], w[1]], b: [w[4], w[5]] };
}));
DROPS.sort((p, q) => p.s - q.s);
const STEP = (POND - OUTLET) / DROPS.length;

function segAt(s) {
  for (const g of SEGS) if (s <= g.s + g.len) return g;
  return SEGS.at(-1);
}
function along(s) {
  const g = segAt(s), t = Math.max(-20, Math.min(g.len + 20, s - g.s));
  return [g.ax + g.tx * t, g.az + g.tz * t];
}

// Where (x, z) is by the channel: how far along it (s), how far to its right (d), and which way it runs there
function locate(x, z) {
  // Terrain and water sample level, depth and current at the same
  // coordinates. The channel and its dam never move.
  if (hit.x === x && hit.z === z) return hit;
  hit.x = x; hit.z = z;
  hit.dist = Infinity;
  for (const g of SEGS) {
    const rx = x - g.ax, rz = z - g.az, t = rx * g.tx + rz * g.tz;
    const tc = Math.max(0, Math.min(g.len, t));
    const px = rx - g.tx * tc, pz = rz - g.tz * tc;
    if (Math.abs(px) >= hit.dist || Math.abs(pz) >= hit.dist) continue;
    const dist = Math.hypot(px, pz);
    if (dist < hit.dist) {
      hit.dist = dist;
      hit.s = g.s + (g === SEGS[0] ? Math.min(t, g.len) : g === SEGS.at(-1) ? Math.max(t, 0) : tc);
      hit.d = -g.tz * rx + g.tx * rz;
      hit.tx = g.tx; hit.tz = g.tz;
    }
  }
  return hit;
}

const smooth = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const inBox = (x, z) => x > 90 && x < 660 && z > -1300 && z < -1030;

// How much (x, z) belongs to the channel, 0 to 1: its whole width, fading off its sides and past its ends
// (from its head, where it leaves the pond, at the pond's own level: on its pond side, along the dam, it reaches out to
// the pond's water, and on the other a wall keeps it from the river below the dam)
const HEAD = 0;
// The dam's wall: along the top of the dam from the pond's west shore to the channel's head, then down the channel's
// side to below the trail's bridge, between the pond's water (to its north, at the pond's level) and the river below.
const WALL_END = 54;
const sidePoint = s => {
  const [x, z] = along(s), { tx, tz } = segAt(s);
  return [x - tz * (HALF + .2), z + tx * (HALF + .2)];
};
const DAM = [[156, -1251], sidePoint(HEAD), sidePoint(WALL_END)];
export const ARGO = spillwayPlan(DAM);

// Both short mapped trail bridges end in the widened channel. Extend
// the decks onto their approach paths without extending the excavation
// under them (terrain.js digs only along the original bridge spans).
export function cascadeCrossing(points) {
  if (points.length !== 2) return null;
  const match = (x, z, u, v) => {
    const a = Math.hypot(points[0][0] - x, points[0][1] - z) < .25 ? 0 : 1;
    const b = points[1 - a];
    return Math.hypot(points[a][0] - x, points[a][1] - z) < .25 && Math.hypot(b[0] - u, b[1] - v) < .25;
  };
  if (match(280.7, -1232.9, 283.2, -1238.2)) {
    return { seat: .315, pts: [[275.1, -1220.05], [280.7, -1232.9], [283.2, -1238.2], [285.3, -1242.3], [287.76, -1250.48]] };
  }
  if (match(610.94, -1094.89, 629.69, -1081.1)) {
    return { b2b: true, seat: .287, pts: [[605.83, -1098.25], [616.58, -1090.74], [624.05, -1085.25],
      [631.08, -1080.57], [634.68, -1078.57], [637.08, -1077.45]] };
  }
  return null;
}

const damHit = { side: 0, dist: Infinity };
// how far south of the wall's line (x, z) is (negative to its north), and how far from its ends' span
function damSide(x, z) {
  if (damHit.x === x && damHit.z === z) return damHit;
  damHit.x = x; damHit.z = z;
  damHit.dist = Infinity;
  for (let i = 0; i + 1 < DAM.length; i++) {
    const [ax, az] = DAM[i], [bx, bz] = DAM[i + 1], dx = bx - ax, dz = bz - az, l = Math.hypot(dx, dz);
    const t = ((x - ax) * dx + (z - az) * dz) / (l * l), tc = Math.max(0, Math.min(1, t));
    const dist = Math.hypot(x - ax - dx * tc, z - az - dz * tc);
    if (dist < damHit.dist) {
      // The outside of the elbow belongs to the pond too. Clamping
      // both segments there used to cut a narrow trough in the water.
      damHit.dist = dist;
      damHit.side = Math.sign((z - az) * dx - (x - ax) * dz) * dist;
      damHit.off = (i === 0 && t < 0) || (i === DAM.length - 2 && t > 1);
    }
  }
  return damHit;
}
const nearDam = (x, z) => x > 150 && x < 300 && z > -1310 && z < -1215;
export function nearDamWall(x, z, r, downstream = 0) {
  const pad = r + downstream;
  if (x < DAM[0][0] - pad || x > DAM.at(-1)[0] + pad || z < DAM[0][1] - pad || z > DAM.at(-1)[1] + pad) return false;
  const d = damSide(x, z);
  return d.dist < (d.side > 0 ? pad : r);
}
const onWall = (x, z) => { if (!nearDam(x, z)) return false; const d = damSide(x, z); return !d.off && d.side > 0 && d.side < 2.0; };
// how much (x, z) is the pond's, north of the wall (0-1)
function pondSide(x, z) {
  if (!nearDam(x, z)) return 0;
  const d = damSide(x, z);
  // Let the blend die on the dry west bank, rather than cutting
  // straight across the water at the end of the wall's projection.
  if (d.off && x > 162) return 0;
  return smooth(1.48, .42, d.side) * smooth(45, 30, -d.side) * smooth(150, 156, x);
}
function weightOf(h) {
  return smooth(HALF + 3, HALF + 0.5, h.dist) * smooth(HEAD - 10, HEAD - 3, h.s) * smooth(LENGTH + 14, LENGTH + 2, h.s);
}

// The water's level along the channel: a flat pool between weirs, falling a step over the metre and a half past each
function profile(s) {
  let lv = OUTLET;
  for (const p of DROPS) lv += STEP * (1 - smooth(p.s - 0.3, p.s + 1.5, s));
  return lv;
}

// The water's level at (x, z) given the river's own there: the channel's steps where it is
function cascadeLevel(x, z, level) {
  if (!inBox(x, z)) return level;
  const h = locate(x, z);
  let w = weightOf(h);
  // Confine the whole change in level to the concrete. Previously
  // the channel's bank blend continued a metre out beyond its face.
  if (nearDam(x, z)) {
    const d = damSide(x, z);
    if (!d.off && d.dist < 3.2 && d.side > .15) w *= smooth(1.48, .42, d.side);
  }
  if (w > 0) level += (profile(h.s) - level) * w;
  const p = pondSide(x, z) * (1 - w); // the channel keeps its own steps
  return p > 0 ? level + (POND - level) * p : level;
}

// How deep the channel's bed lies under its water (shallower than the river's 1.8 m), or `depth` off it
function cascadeDepth(x, z, depth) {
  if (!inBox(x, z)) return depth;
  const w = weightOf(locate(x, z));
  return depth + (1.0 - depth) * w;
}

// Where people on the water line up for the next chute: how far to move across (along (-tz, tx), metres) to be in
// it, how much to (0 far from a drop, 1 at it) and which way the channel runs (tx, tz); null off the channel
const chuteOut = { across: 0, pull: 0, tx: 0, tz: 0 };
function chuteNear(x, z) {
  if (!inBox(x, z)) return null;
  const h = locate(x, z);
  if (weightOf(h) < 0.5) return null;
  chuteOut.across = 0; chuteOut.pull = 0; chuteOut.tx = h.tx; chuteOut.tz = h.tz;
  for (const p of DROPS) {
    const ds = h.s - p.s, pull = smooth(-14, -5, ds) * smooth(5, 1.5, ds);
    if (pull > chuteOut.pull) { chuteOut.pull = pull; chuteOut.across = p.gap - h.d; }
  }
  return chuteOut;
}

// Where the channel's paddlers put in: at its head, off the pond, and which way it runs there
const CASCADE_ENTRY = (() => { const g = segAt(HEAD + 2), [x, z] = along(HEAD + 2); return { x, z, tx: g.tx, tz: g.tz }; })();

// Where a paddler starts (main.js SCENIC_STARTS): in the channel a little above its first drop, facing down it
// The foot of the run, a little below where the channel's last drop meets the river again (the heron fishes here)
const CASCADE_FOOT = (() => { const g = segAt(LENGTH), [x, z] = along(LENGTH + 10); return { x, z, tx: g.tx, tz: g.tz }; })();
const CASCADE_START = (() => {
  const s = Math.max(HEAD + 4, Math.min(...DROPS.map((d) => d.s)) - 14), g = segAt(s), [x, z] = along(s);
  return { x, z, heading: Math.atan2(g.tx, g.tz) };
})();

// On the pond above the channel's head the water barely moves but for a slow draw into the channel: into `out`
// (m/s) and how much it takes over from the river's own current there (weight); false away from it
const HEAD_AT = along(HEAD), DRAW = 110;
function pondDraw(x, z, out) {
  const dx = HEAD_AT[0] - x, dz = HEAD_AT[1] - z, dist = Math.hypot(dx, dz);
  if (dist > DRAW || !inBox(x, z)) return false;
  const h = locate(x, z);
  if (h.s > HEAD + 2) return false;
  const speed = 0.12 + 0.45 * smooth(60, 4, dist);
  out.x = dx / (dist || 1) * speed; out.z = dz / (dist || 1) * speed;
  out.weight = smooth(DRAW, DRAW - 40, dist) * smooth(HEAD + 2, HEAD - 3, h.s);
  return true;
}

// Whether (x, z) is in the channel at all
function inCascades(x, z) {
  return inBox(x, z) && weightOf(locate(x, z)) > 0;
}

// The terrain blend reaches up onto the towpath, including the Argo
// landmark. Keep a clear put-in (and its heading) where it was picked.
// From a bank or weir, face downstream in the pool or the nearest chute.
export function cascadePutIn(x, z, heading, half = 1.55) {
  if (!inBox(x, z)) return null;
  const h = locate(x, z);
  if (!weightOf(h)) return null;
  const { s, dist, tx, tz } = h;
  const dx = Math.sin(heading) * half, dz = Math.cos(heading) * half;
  if (dist <= HALF - 1.5 && !onWeirRocks(x, z) &&
      !onWeirRocks(x + dx, z + dz) && !onWeirRocks(x - dx, z - dz)) return { x, z, heading };
  const [cx, cz] = along(s);
  const gap = DROPS.find(p => Math.abs(p.s - s) < half + 1.5)?.gap ?? 0;
  return { x: cx - tz * gap, z: cz + tx * gap, heading: Math.atan2(tx, tz) };
}

// Whether (x, z) is within `reach` metres of a drop, along the channel (where the water's cut fine)
function nearDrop(x, z, reach) {
  if (!inBox(x, z)) return false;
  const h = locate(x, z);
  if (h.dist > HALF + 6 + reach) return false;
  return DROPS.some((p) => h.s - p.s > -1.5 - reach && h.s - p.s < 11 + reach);
}

// The channel dug out of the river's bed grid (terrain.js's `r.dig`, 0-255 a cell) all along its length, so its water
// runs on under the trail's bridge at its head and on to the river at its foot where the map leaves gaps
function carveCascades(r) {
  for (let w = 0; w < r.drows; w++) {
    const z = r.dz0 + w * r.dstep;
    if (z < -1300 || z > -1030) continue;
    for (let c = 0; c < r.dcols; c++) {
      const x = r.dx0 + c * r.dstep;
      if (!inBox(x, z)) continue;
      const h = locate(x, z);
      const v = smooth(HALF + 0.5, HALF - 2.5, h.dist) * smooth(HEAD - 10, HEAD - 5, h.s) * smooth(LENGTH + 6, LENGTH + 1, h.s);
      const i = w * r.dcols + c;
      if (v > 0) r.dig[i] = Math.max(r.dig[i], Math.round(v * 255));
    }
  }
}

// The water over those gaps, as outlines like the map's water's ({x, z} rings)
function cascadeGaps() {
  return [[HEAD - 8, 74], [436, LENGTH + 4]].map(([s0, s1]) => {
    const left = [], right = [];
    for (let s = s0; s <= s1 + 0.01; s += 3) {
      const g = segAt(s), [x, z] = along(s), half = HALF + 0.5;
      left.push({ x: x + g.tz * half, z: z - g.tx * half });
      right.push({ x: x - g.tz * half, z: z + g.tx * half });
    }
    return [left.concat(right.reverse())];
  });
}

// Where the mapped water meets the carved channel the dry edge can be 6–22 m
// from the centreline, well outside the nominal 12.5 m half width. Lay a
// continuous apron across both edges, cut to the same terrain as the streets.
// Its UVs carry the local pool height and a fade to ordinary park grass.
function cascadeBanks(lift, waterLevel, riverbedHeight, water, woods) {
  const pos = [], uv = [], step = 2;
  const key = (x, z) => x * 10000 + z;
  // The mapped water can end partway down the bank, short of its nominal
  // level. Keep the ground visible there too, e.g. beside the B2B trail.
  const edges = new Set(), shallows = [];
  for (const rings of water) for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[j], b = ring[i];
      if (!inBox(a.x, a.z) && !inBox(b.x, b.z)) continue;
      const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / step));
      for (let k = 0; k <= n; k++) {
        const px = a.x + (b.x - a.x) * k / n, pz = a.z + (b.z - a.z) * k / n;
        const x = Math.round(px / step) * step, z = Math.round(pz / step) * step;
        const { s, dist, d, tx, tz } = locate(px, pz);
        // Between the two stretches filled by cascadeGaps, keep the exposed shore for planting.
        if (k < n && s > 74 && s < 436 && dist > 9 && dist < 22 && riverbedHeight(px, pz) + lift < waterLevel(px, pz) - 0.14) {
          shallows.push([px, pz, -tz * Math.sign(d), tx * Math.sign(d)]);
        }
        for (let u = x - step; u <= x + step; u += step)
          for (let v = z - step; v <= z + step; v += step) edges.add(key(u, v));
      }
    }
  }
  // A soft patch of leaf mould at each tree, part of the ground itself
  // so even on the steep bank it can't float above or cut into the slope.
  const roots = new Map(), trees = [];
  for (let i = 0; i < woods.length; i += 3) {
    const x = woods[i], z = woods[i + 1];
    if (!inBox(x, z)) continue;
    const { s, dist } = locate(x, z);
    if (dist > 34) continue;
    if (s >= WALL_END + 3 && s <= LENGTH - 15 && dist <= 32 && dist >= 10) trees.push([x, z]);
    for (let u = Math.ceil((x - 5) / step) * step; u < x + 5; u += step) {
      for (let v = Math.ceil((z - 5) / step) * step; v < z + 5; v += step) {
        const k = key(u, v);
        roots.set(k, Math.max(roots.get(k) || 0, smooth(4.6, 0, Math.hypot(u - x, v - z))));
      }
    }
  }
  const shade = [];
  const vertex = (x, z) => {
    const { s, dist } = locate(x, z);
    const weight = smooth(28, 20, dist) * smooth(WALL_END - 8, WALL_END + 12, s) * smooth(LENGTH, LENGTH - 15, s);
    pos.push(x, lift, z);
    const pool = waterLevel(x, z) ?? profile(s);
    uv.push(edges.has(key(x, z)) ? Math.min(pool, riverbedHeight(x, z)) : pool, weight);
    shade.push(roots.get(key(x, z)) || 0);
  };
  // Channel bounds padded by the bank width, on the 2 m grid.
  for (let z = -1290; z < -1030; z += step) for (let x = 194; x < 660; x += step) {
    const { s, dist } = locate(x + step / 2, z + step / 2);
    if (s < HEAD - 5 || s > LENGTH + 5 || dist < 4 || dist > 30) continue;
    // The face below the dam is bare riprap. Keep the lawn on the
    // high side and leave the bank material exposed at its toe.
    if (s < WALL_END - 2 && nearDamWall(x + 1, z + 1, 7) && damSide(x + 1, z + 1).side > 0) continue;
    vertex(x, z); vertex(x, z + step); vertex(x + step, z);
    vertex(x + step, z); vertex(x, z + step); vertex(x + step, z + step);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('rootShade', new THREE.Float32BufferAttribute(shade, 1));
  g.computeVertexNormals();
  return { ground: g, trees, shallows };
}

// Sedges on the wet margin and smaller tussocks higher up. Use a separate
// seed so adding plants never moves the existing rocks.
export function bankClumps(rand, dormant, wind) {
  // A tapered blade turns out from its root, then bows at the tip. Shade
  // the tuft as a whole, with dark bases and pale backlit tips on both faces.
  const tuft = (tall) => {
    const pos = [], norm = [], colors = [], index = [];
    const point = (x, y, z, nx, nz, light) => {
      pos.push(x, y, z);
      norm.push(nx * 0.6, 0.8, nz * 0.6);
      colors.push(light, light, light * 0.92);
    };
    for (let i = 0; i < (tall ? 13 : 12); i++) {
      const head = tall && i < 3;
      const a = i * 2.4 + rand() * 0.5, x = Math.cos(a), z = Math.sin(a);
      const reach = head ? 0.1 + rand() * 0.19 : 0.23 + rand() * 0.49;
      const h = head ? 0.86 + rand() * 0.42 : 0.93 - reach + rand() * 0.22;
      const width = head ? 0.012 : 0.033 + rand() * 0.026;
      const light = 0.58 + rand() * 0.65;
      const k = pos.length / 3;
      const blade = (d, y, w, l) => point(x * d - z * w, y, z * d + x * w, x, z, l * light);
      for (const side of [-1, 1]) blade(0.065, -0.12, width * side, 0.17);
      if (!tall && i >= 4) {
        blade(reach, h, 0, 1.1);
        index.push(k, k + 1, k + 2);
        continue;
      }
      for (const side of [-1, 1]) blade(reach * 0.43, h * 0.78, width * side * 0.65, 0.6);
      blade(reach, h, 0, 1.24);
      index.push(k, k + 1, k + 2, k + 1, k + 3, k + 2, k + 2, k + 3, k + 4);
      if (head) {
        for (const side of [-1, 1]) blade(reach * 1.1, h + 0.065, 0.028 * side, 1.24);
        blade(reach * 1.3, h + 0.19, 0, 1.9);
        index.push(k + 4, k + 5, k + 6, k + 5, k + 7, k + 6);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(index);
    return geo;
  };
  const mat = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, roughness: 0.94, vertexColors: true });
  mat.colorNode = mix(color(0x839447), color(0xbe9053), dormant);
  mat.normalNode = normalViewGeometry;
  const tip = positionGeometry.y.max(0);
  const gust = time.mul(1.8).sub(positionLocal.xz.dot(wind.dir).mul(0.82)).sin();
  const sway = gust.mul(wind.strength).mul(tip).mul(tip).mul(0.042);
  mat.positionNode = positionLocal.add(vec3(sway.mul(wind.dir.x), 0, sway.mul(wind.dir.y)));
  return { tuft, mat };
}

function plantCascadeBanks(group, { waterLevel, riverbedHeight, onTrail, dormant, wind, bank, lift, otherBanks = [] }) {
  let seed = 12127;
  const rand = () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const turn = Math.PI * 2;
  const { mat, tuft } = bankClumps(rand, dormant, wind);

  // Find each waterline on the carved ground; the outside bends widen
  // considerably. Leave openings at weirs, walls and along the B2B tread.
  const clumps = [[], []];
  for (const side of [-1, 1]) for (let s = WALL_END + 7; s < LENGTH - 13; s += 2 + rand() * 7) {
    const g = segAt(s), [cx, cz] = along(s), nx = -g.tz * side, nz = g.tx * side;
    let d = 6;
    for (; d < 24; d += 0.35) {
      const x = cx + nx * d, z = cz + nz * d;
      if (riverbedHeight(x, z) + lift - 0.02 > waterLevel(x, z)) break;
    }
    if (d >= 24) continue;
    const spread = 1.8 + rand() * 4.2, size = 0.62 + rand() * 0.58, dry = rand() < 0.18;
    for (let i = 0; i < spread * 9; i++) {
      const v = (rand() - rand()) * spread, u = d + (dry ? 1.9 + rand() * 4 : rand() * rand() * 3.1) + Math.sin(v) * 0.32;
      const x = cx + nx * u + g.tx * v, z = cz + nz * u + g.tz * v;
      const y = riverbedHeight(x, z) + lift, rise = y - waterLevel(x, z);
      if (rise < -0.13 || rise > 4.4 || onTrail(x, z, 0.85) || onWeirRocks(x, z)) continue;
      const tall = !dry && rise < 1.3 && rand() < 0.28;
      const r = size * (0.65 + 0.49 * rand()) * (dry ? 0.72 : 1) * (1 - 0.35 * Math.abs(v) / spread);
      clumps[tall ? 1 : 0].push({ x, y, z, r });
    }
  }
  // Smaller patches of dry grass collect under the trunks above the waterline.
  for (const [cx, cz] of bank.trees) {
    const a = rand() * turn;
    for (let j = 0; j < 12; j++) {
      const angle = a + (rand() - rand()) * 4, d = 0.46 + rand() * rand() * 2.9;
      const x = cx + Math.cos(angle) * d, z = cz + Math.sin(angle) * d;
      const y = riverbedHeight(x, z) + lift;
      if (y - waterLevel(x, z) < 0.5 || onTrail(x, z, 0.85) || onWeirRocks(x, z)) continue;
      clumps[0].push({ x, y, z, r: 0.36 + rand() * 0.52 });
    }
  }
  // Short, irregular runs on exposed silt below the nominal pool level.
  for (const [px, pz, nx, nz] of bank.shallows) {
    if (rand() < 0.33) continue;
    for (let j = 0; j < 11; j++) {
      const u = 0.08 + rand() * 1.12, v = (rand() - rand()) * 2.1;
      const x = px + nx * u - nz * v, z = pz + nz * u + nx * v;
      const y = riverbedHeight(x, z) + lift;
      if (y - waterLevel(x, z) > -0.13 || onTrail(x, z, 0.85) || onWeirRocks(x, z)) continue;
      clumps[rand() < 0.17 ? 1 : 0].push({ x, y, z, r: 0.32 + rand() * 0.44 });
    }
  }
  const m = new THREE.Object3D(), tint = new THREE.Color();
  // Keep each reach independently culled. Finish both Argo meshes first
  // so additional banks never change their random colours or placement.
  for (const [name, sites] of [['Argo', clumps], ...otherBanks]) for (const [type, spots] of sites.entries()) {
    if (!spots.length) continue;
    const plants = new THREE.InstancedMesh(tuft(type), mat, spots.length);
    plants.name = name + (type ? ' sedges' : ' grass');
    plants.userData.terrain = 'set';
    plants.userData.cullDistance = 210;
    plants.receiveShadow = true;
    spots.forEach(({ x, y, z, r }, i) => {
      m.position.set(x, y, z);
      m.rotation.y = rand() * turn;
      m.scale.set(r, r * (type ? 1.06 : 0.47 + rand() * 0.49), r);
      m.updateMatrix();
      plants.setMatrixAt(i, m.matrix);
      const cool = rand();
      tint.setRGB(1 - cool * 0.65, 0.8 + cool * 0.22, 0.64);
      plants.setColorAt(i, tint.multiplyScalar(0.52 + rand() * 0.62));
    });
    group.add(plants);
  }
}

// Each drop for the water's shader (tsl-materials.js): where its chute is, which way the channel runs there, and how
// far its rocks reach either side of the chute
const CASCADE_WAVES = DROPS.map((p) => {
  const g = segAt(p.s), [x, z] = along(p.s);
  return { x: x - g.tz * p.gap, z: z + g.tx * p.gap, tx: g.tx, tz: g.tz, gap: p.gap, half: HALF };
});

// The current through the channel at (x, z), into `out` (m/s, downstream), and how rough the water is there (0-1);
// false off the channel. Steady through the pools (still brisker than the Huron's own lazy half a metre a second), and
// punching through each chute and the tongue below it at five or so (the pool funnelling in to it), with the hole just under the drop pushing back
// where the water pours over the rocks beside the chute. Also into `out`: the nearest drop (drop, its index; ds, how
// far past it along the channel; chute, how lined up on its chute, 0-1; lat, how far right of the chute's middle),
// for the kayak's lurch at each.
function cascadeCurrent(x, z, out) {
  if (!inBox(x, z)) return false;
  const h = locate(x, z), w = weightOf(h);
  if (w <= 0) return false;
  let fast = 0, rough = 0, hole = 0, near = -1, nearDs = Infinity, nearChute = 0, nearLat = 0, funnel = 0;
  for (let i = 0; i < DROPS.length; i++) {
    const p = DROPS[i], ds = h.s - p.s, lat = Math.abs(h.d - p.gap);
    if (ds < -6 || ds > 12) continue;
    const chute = smooth(5, 1.5, lat);
    fast = Math.max(fast, chute * smooth(-6, -0.5, ds) * smooth(8, 2, ds));
    rough = Math.max(rough, smooth(-0.5, 0.8, ds) * smooth(10, 3, ds) * (0.55 + 0.45 * chute));
    hole = Math.max(hole, smooth(0.3, 0.9, ds) * smooth(2.8, 1.6, ds) * (1 - 0.7 * chute));
    if (Math.abs(ds) < Math.abs(nearDs)) { near = i; nearDs = ds; nearChute = chute; nearLat = h.d - p.gap; }
    // the pool's water funnelling into the chute's V on its way to the drop
    const f = Math.max(-1.2, Math.min(1.2, (p.gap - h.d) * 0.4)) * smooth(-14, -3, ds) * smooth(0.5, -0.5, ds);
    if (Math.abs(f) > Math.abs(funnel)) funnel = f;
  }
  const speed = (1.0 + 4.2 * fast) * (1 - 0.6 * hole) * w;
  out.x = h.tx * speed - h.tz * funnel * w; out.z = h.tz * speed + h.tx * funnel * w; out.rough = rough * w; out.weight = w;
  out.drop = near; out.ds = nearDs; out.chute = nearChute; out.lat = nearLat; out.tx = h.tx; out.tz = h.tz;
  return true;
}

// The standing waves of each chute's tongue at (x, z), as the water's shader draws them (rapidsField in
// tsl-materials.js: about 1.8 m apart, a little surge in time): how far the surface stands over the water's level there
const WAVE_K = 2 * Math.PI / 1.8, WAVE_A = 0.22;
function cascadeWaveLift(x, z, time) {
  if (!(x > 250 && x < 650 && z > -1260 && z < -1040)) return 0;
  let lift = 0;
  for (const w of CASCADE_WAVES) {
    const dx = x - w.x, dz = z - w.z, ds = dx * w.tx + dz * w.tz, lat = -dx * w.tz + dz * w.tx;
    if (ds < -1.4 || ds > 13 || Math.abs(lat + w.gap) > w.half) continue;
    const inside = (1 - smooth(w.half - 1.5, w.half, Math.abs(lat + w.gap))) * smooth(-1.4, -0.5, ds) * (1 - smooth(7, 13, ds));
    const chute = 1 - smooth(1.2, 4.0, Math.abs(lat));
    const after = smooth(0.2, 1.2, ds) * Math.exp(-Math.max(0, ds - 1) * 0.2);
    const A = chute * after * WAVE_A * (Math.cos(lat * 2.4) * 0.25 + 0.75) * inside;
    lift += A * Math.cos(ds * WAVE_K + Math.sin(time * 1.3) * 0.35);
  }
  return lift;
}

// Whether (x, z) is on a weir's rocks (the chute is open)
function onWeirRocks(x, z) {
  if (onWall(x, z)) return true;
  if (!inBox(x, z)) return false;
  const h = locate(x, z);
  if (h.dist > HALF + 2) return false;
  return DROPS.some((p) => Math.abs(h.s - p.s) < 0.9 && Math.abs(h.d - p.gap) > 1.9);
}

// ---------------------------------------------------------------------------------------------------------------------
// What's drawn: the weirs' rocks (the white water and its waves are the water's own, tsl-materials.js). `waterLevel` is terrain.js's, with the steps in it.
// ---------------------------------------------------------------------------------------------------------------------

function buildCascades(group, waterLevel, riverbedHeight, onTrail, weather) {
  let seed = 20120525; // the same rocks every time
  const random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const root = new THREE.Group();
  root.name = 'ArgoCascades';

  // The rocks: rough limestone boulders across the channel at each weir, the chute left open between them
  const rockGeo = new THREE.IcosahedronGeometry(1, 1);
  {
    const p = rockGeo.attributes.position, v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      const k = 0.82 + 0.3 * Math.abs(Math.sin(v.x * 3.1 + v.y * 5.3) * Math.cos(v.z * 4.7 - v.y * 2.3));
      p.setXYZ(i, v.x * k, v.y * k * 0.7, v.z * k);
    }
    rockGeo.computeVertexNormals();
  }
  const places = [];
  for (const p of DROPS) {
    const [ax, az] = p.a, [bx, bz] = p.b, len = Math.hypot(bx - ax, bz - az);
    const n = Math.round(len / 1.05);
    const up = waterLevel(...along(p.s - 2));
    for (let i = 0; i <= n; i++) {
      const t = i / n, x = ax + (bx - ax) * t + (random() - 0.5) * 0.5, z = az + (bz - az) * t + (random() - 0.5) * 0.5;
      const h = locate(x, z);
      if (Math.abs(h.d - p.gap) < 1.7) continue;
      const r = 0.42 + random() * 0.32;
      places.push([x, up - 0.42 * r + random() * 0.18, z, r, random() * Math.PI * 2]);
      // a second, lower row just below, which the water pours over
      if (random() < 0.6) places.push([x + h.tx * 0.9, up - STEP - 0.5 * r, z + h.tz * 0.9, r * 0.85, random() * Math.PI * 2]);
    }
  }
  // Low clusters of riprap at the actual waterline. Reuse the weir instances
  // and stay outside the navigable centre, including on the inside of bends.
  for (const side of [-1, 1]) {
    for (let s = 8; s < LENGTH - 4; s += 1 + random() * 2.5) {
      const [cx, cz] = along(s), g = segAt(s), level = profile(s);
      const nx = -side * g.tz, nz = side * g.tx;
      let d = HALF - 3;
      while (d < HALF + 2 && riverbedHeight(cx + nx * d, cz + nz * d) < level - 0.12) d += 0.4;
      for (let j = 0; j < 3; j++) {
        const u = d + random() - 0.45, v = j * 0.48;
        const x = cx + nx * u + g.tx * v, z = cz + nz * u + g.tz * v;
        const y = riverbedHeight(x, z);
        if (y < level - 0.35 || y > level + 0.55 || onTrail(x, z, 0.8)) continue;
        places.push([x, y + 0.08, z, 0.18 + random() * 0.42, random() * Math.PI * 2]);
      }
    }
  }
  // Break up the scoured banks that poke above the low pool at the
  // foot of the training wall. Leave the navigable water clear.
  const oldSeed = seed;
  for (let s = .5; s < WALL_END; s += .64) {
    for (let d = 2.15; d < 8; d += .66) {
      const [x, , z] = ARGO.wing.at(s + .42 * random(), 0, d + .43 * random());
      const y = riverbedHeight(x, z), rise = y - waterLevel(x, z);
      if (rise < -.22 || rise > 1.11 || onTrail(x, z, .65)) continue;
      const size = .31 + random() * .36;
      places.push([x, y + .015, z, size, random() * Math.PI * 2]);
    }
  }
  seed = oldSeed;
  const rockMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.92 });
  // Darker wet stone near the water, with a paler, rough limestone cap.
  const dry = smoothstep(0.05, 0.54, positionGeometry.y);
  const flecks = mx_noise_float(positionWorld.mul(18)).mul(0.34);
  const bands = mx_noise_float(positionWorld.mul(3.1)).mul(0.45);
  rockMat.colorNode = flecks.add(bands).add(1).mul(mix(0.36, 1.0, dry));
  rockMat.roughnessNode = mix(0.32, 0.92, dry);
  const rocks = new THREE.InstancedMesh(rockGeo, rockMat, places.length);
  rocks.name = 'CascadeRocks';
  rocks.userData.cullDistance = 1500;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), c = new THREE.Color();
  places.forEach(([x, y, z, r, yaw], i) => {
    q.setFromEuler(e.set((random() - 0.5) * 0.4, yaw, (random() - 0.5) * 0.4));
    m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(r * (1 + random() * 0.4), r, r));
    rocks.setMatrixAt(i, m);
    rocks.setColorAt(i, c.setHSL(0.09 + random() * 0.03, 0.08 + random() * 0.08, 0.085 + random() * 0.082));
  });
  rocks.castShadow = rocks.receiveShadow = true;
  root.add(rocks);

  buildDam(root, ARGO, POND, waterLevel, weather);
  group.add(root);
  return { rocks: places.length, wall: ARGO.spans.length };
}

export { plantCascadeBanks, cascadeBanks, buildCascades, carveCascades, inCascades, pondDraw, chuteNear, CASCADE_ENTRY, CASCADE_START, CASCADE_FOOT, cascadeGaps, cascadeLevel, cascadeDepth, cascadeCurrent, cascadeWaveLift, nearDrop, onWeirRocks, DROPS as CASCADE_DROPS, CASCADE_WAVES };
