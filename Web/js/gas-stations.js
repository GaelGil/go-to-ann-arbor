import * as THREE from 'three/webgpu';
import { attribute, color, float, smoothstep, texture } from 'three/tsl';
import { cityUniforms, createDrivewayMaterials } from './tsl-materials.js';
import { drawOver, groundHeight } from './terrain.js';
import { LIFT } from './ground-lifts.js';

// Ann Arbor's gas stations (data/gas-stations.json, Assets/Tools/build-gas-stations.py): a flat white canopy on
// columns over pump islands, a colored band round its edge (plain colors, no brand), downlights over each lane.
// The concrete is cut against CityGrid's ground. The rest stands at its own surveyed height.
// Where the city's survey drew the canopy as a building (`replaces`), buildings.js leaves that building out.

const BANDS = [0xc8372d, 0x2457a6, 0x2f8a4a, 0xe08a1e, 0xd0d3d6];
const WHITE = 0xeeeeea, POST = 0xdcdcd8, CONCRETE = 0xa9a8a2, PUMP = 0xd8dadb, SCREEN = 0x1d2329, HOSE = 0x202224;
const CLEAR = 4.9; // the canopy's underside, above the drive
const APRON = LIFT.paving + .006, PLINTH = APRON + .135;
const islandCount = length => Math.max(1, Math.round(length / 7.5));
const lampRow = width => Math.min(width * .275, 3.8);

// Cross-sections in the local pump row. Use the narrowest span under the
// fitting, including its corners on angled roofs and the edges of cutouts.
function section(outline, u, half = 0) {
  let lo = -Infinity, hi = Infinity;
  for (const s of [u - half, u, u + half]) {
    let low = Infinity, high = -Infinity;
    for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
      const [x, y] = outline[j], [a, b] = outline[i];
      if ((x > s) === (a > s)) continue;
      const v = y + (b - y) * (s - x) / (a - x);
      low = Math.min(low, v);
      high = Math.max(high, v);
    }
    lo = Math.max(lo, low);
    hi = Math.min(hi, high);
  }
  return { mid: (lo + hi) / 2, width: hi - lo };
}

function forecourt(f, profile) {
  const { cx, cz, ux, uz, hl, hw } = f;
  const world = (u, v) => [cx + ux * u - uz * v, cz + uz * u + ux * v];
  const a = hl - 1, b = hw - 1;
  const outline = profile || [[-a, -b], [a, -b], [a, b], [-a, b]];
  const us = outline.map(p => p[0]), vs = outline.map(p => p[1]);
  const start = Math.min(...us), end = Math.max(...us);
  const left = Math.min(start - 1, -hl), right = Math.max(end + 1, hl);
  const near = Math.min(Math.min(...vs) - 1, -hw), far = Math.max(Math.max(...vs) + 1, hw);
  const apron = [[left, near], [left, far], [right, far], [right, near]];
  const count = islandCount(a * 2), pitch = (end - start) / count;
  const islands = [], lanes = [];
  for (let i = 0; i < count; i++) {
    const u = start + pitch * (i + .5);
    const { mid, width } = section(outline, u, .625);
    const [x, z] = world(u, mid);
    islands.push({ u, mid, ...islandDeck(x, z, -uz, ux, Math.min(5.4, width - 1)) });
  }
  for (let i = 0; i <= count; i++) {
    const u = Math.max(start + 1.05, Math.min(end - 1.05, start + i * pitch));
    const { mid, width } = section(outline, u, .4);
    lanes.push({ u, mid, width, spread: width < 2 ? 0 : lampRow(width) });
  }
  // Distance to the octagonal curb. The tyre starts climbing when
  // its circumference reaches the lip, before the axle passes over.
  function lift(x, z, radius) {
    const u = (x - cx) * ux + (z - cz) * uz, v = (z - cz) * ux - (x - cx) * uz;
    for (const island of islands) {
      const a = Math.abs(u - island.u) - .625, b = Math.abs(v - island.mid) - island.length / 2;
      const d = Math.max(a, b, (a + b + .24) * Math.SQRT1_2, 0);
      if (d > radius) continue;
      return island.top(v - island.mid) - groundHeight(x, z) + Math.sqrt(radius * radius - d * d) - radius;
    }
    return 0;
  }
  return { ...f, world, outline, apron, islands, lanes, start, pitch, lift };
}

// Only the old enclosing box identifies which surveyed building to
// suppress. The visible roof, pumps, parked cars, refuelling and ground
// use the more precise plan, even where the shop cuts into that box.
export function canopyFootprints(data, all = false) {
  const list = data?.canopies || [];
  const out = [];
  for (let i = 0; i < list.length; i += 6) {
    if (!all && !list[i + 5]) continue;
    const f = { cx: list[i], cz: list[i + 1], ux: Math.cos(list[i + 2]), uz: Math.sin(list[i + 2]),
      hl: list[i + 3] / 2 + 1, hw: list[i + 4] / 2 + 1, replaces: list[i + 5] };
    out.push(all ? forecourt(f, data.profiles?.[i / 6]) : f);
  }
  return out;
}

/** Cars filling up: a spot either side of each pump island, about two in five taken. */
export function pumpSpots(data) {
  const spots = [];
  for (const { cx, cz, ux, uz, hl, islands, pitch, world } of canopyFootprints(data, true)) {
    for (const [k, { u, mid }] of islands.entries()) {
      // Seed by the original pump slot so refining a roof doesn't reshuffle the cars in town.
      const s = (k + .5) / islands.length * (hl - 1) * 2 - (hl - 1);
      for (const side of [-1, 1]) {
        if (side < 0 && k > 0 && pitch < 6.2) continue;
        const x = cx + ux * (s + side * 1.95), z = cz + uz * (s + side * 1.95);
        const h = Math.abs(Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1;
        if (h > .42) continue;
        const [px, pz] = world(u + side * 1.95, mid + (h * 7 % 1 - .5) * 1.2);
        spots.push({ x: px, z: pz, yaw: Math.atan2(-uz, ux) + (h * 13 % 1 < .5 ? Math.PI : 0), pump: true });
      }
    }
  }
  return spots;
}

export function insideCanopy(footprints, x, z) {
  return footprints.some(f => {
    const dx = x - f.cx, dz = z - f.cz, u = dx * f.ux + dz * f.uz, v = -dx * f.uz + dz * f.ux;
    if (!f.outline) return Math.abs(u) < f.hl && Math.abs(v) < f.hw;
    if (u < f.apron[0][0] || u > f.apron[2][0] || v < f.apron[0][1] || v > f.apron[2][1]) return false;
    const { mid, width } = section(f.outline, u);
    return Math.abs(v - mid) <= width / 2;
  });
}

// Before the ground is draped, carry the concrete a metre beyond the drip
// line. Local metres survive the terrain cuts, so every expansion joint,
// tyre track and pool of light stays registered to its row of pumps.
export function addForecourts(grid, footprints) {
  if (!footprints.length) return;
  const { concrete } = createDrivewayMaterials();
  const p = attribute('lane', 'vec4');
  const post = p.x.div(p.z).fract().sub(.5).abs().mul(p.z);
  const wear = smoothstep(.03, .37, post.sub(1.96).abs().sub(.76).abs()).oneMinus();
  const stain = smoothstep(.38, 1.55, post).oneMinus().mul(smoothstep(2.1, 3.65, p.y.abs()).oneMinus());
  const lateral = p.z.mul(.5).sub(post), across = p.y.abs().sub(p.w);
  const falloff = float(1).div(lateral.mul(lateral).add(across.mul(across)).mul(.155).add(1));
  const glow = smoothstep(.35, 1.3, cityUniforms.uInteriorGlow);
  const paint = concrete.colorNode.mul(float(.94).sub(wear.mul(.19)).sub(stain.mul(.39)));
  concrete.colorNode = paint;
  concrete.emissiveNode = paint.mul(color(0xe5efff)).mul(falloff).mul(glow).mul(.72);
  delete concrete.userData.snowSurface;
  const mat = drawOver(concrete);
  // The surface belongs to the station. Splitting by site keeps the
  // little pads with the buildings even on a long-distance teleport.
  for (const { world, apron, start, pitch, lanes } of footprints) {
    const position = [], normal = [], drive = [], lane = [];
    const [[left, near], , [right, far]] = apron;
    const scale = 2.7 * Math.round((far - near) / 3.1) / (far - near);
    const corner = (u, v, row) => {
      const [x, z] = world(u, v);
      position.push(x, APRON, z);
      normal.push(0, 1, 0);
      drive.push(u, (v - near) * scale, left - right);
      lane.push(u - start, v - row.mid, pitch, row.spread);
    };
    for (let k = 1; k < lanes.length; k++) {
      const a = lanes[k - 1], b = lanes[k];
      const u = k === 1 ? left : a.u, v = k === lanes.length - 1 ? right : b.u;
      corner(u, near, a); corner(u, far, a); corner(v, far, b);
      corner(u, near, a); corner(v, far, b); corner(v, near, b);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
    geo.setAttribute('drive', new THREE.Float32BufferAttribute(drive, 3));
    geo.setAttribute('lane', new THREE.Float32BufferAttribute(lane, 4));
    const pad = new THREE.Mesh(geo, mat);
    pad.name = 'GasStationPaving';
    pad.receiveShadow = true;
    grid.add(pad);
  }
}

function parts() {
  return { pos: [], nor: [], col: [], glow: [], idx: [] };
}

// A box centred at (x, z), its length along (ux, uz), from y0 to y1
function addBox(p, x, z, ux, uz, len, wid, y0, y1, hex, light = 0) {
  const c = new THREE.Color(hex); // already linear: three converts a hex color as it's set
  const vx = -uz, vz = ux, hl = len / 2, hw = wid / 2;
  const corner = (a, b) => [x + ux * a * hl + vx * b * hw, z + uz * a * hl + vz * b * hw];
  const q = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)];
  const face = (pts, n) => {
    const o = p.pos.length / 3;
    for (const v of pts) { p.pos.push(...v); p.nor.push(...n); p.col.push(c.r, c.g, c.b); p.glow.push(light); }
    p.idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
  };
  face(q.map(([a, b]) => [a, y1, b]).reverse(), [0, 1, 0]);
  face(q.map(([a, b]) => [a, y0, b]), [0, -1, 0]);
  for (let i = 0; i < 4; i++) {
    const [ax, az] = q[i], [bx, bz] = q[(i + 1) % 4];
    const ex = bx - ax, ez = bz - az, L = Math.hypot(ex, ez) || 1;
    face([[ax, y0, az], [ax, y1, az], [bx, y1, bz], [bx, y0, bz]], [ez / L, 0, -ex / L]);
  }
}

function materialGeometry(p) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(p.pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(p.nor, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(p.col, 3));
  geo.setAttribute('stationLight', new THREE.Float32BufferAttribute(p.glow, 1));
  geo.setIndex(p.idx);
  return geo;
}

// A rubber delivery hose makes a continuous low loop and comes back
// to the holster. It's part of the dispenser, even after a collision.
function hose(p, side) {
  const path = [[.45, 1.45, .018], [.579, 1.35, .065], [.59, .42, .143],
    [.55, .21, .216], [.477, .195, .305], [.409, .32, .347], [.394, .92, .344]];
  const curve = new THREE.CatmullRomCurve3(path.map(([x, y, z]) => new THREE.Vector3(side * x, y, side * z)));
  const g = new THREE.TubeGeometry(curve, 15, .022, 6);
  const c = new THREE.Color(HOSE), offset = p.pos.length / 3;
  p.pos.push(...g.attributes.position.array);
  p.nor.push(...g.attributes.normal.array);
  for (let i = 0; i < g.attributes.position.count; i++) {
    p.col.push(c.r, c.g, c.b);
    p.glow.push(.11);
  }
  for (const j of g.index.array) p.idx.push(offset + j);
}

// One small print sheet for all dispensers. Only the front face of each
// inset samples a label. The unprinted shell samples the white margin.
function pumpLabels() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const fill = (x, y, w, h, c) => { ctx.fillStyle = c; ctx.fillRect(x, y, w, h); };
  const type = (x, y, ink, font, text) => {
    ctx.font = font;
    ctx.fillStyle = ink;
    ctx.fillText(text, x, y);
  };
  fill(0, 0, 512, 256, '#fff');
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  for (const [i, label] of ['SALE  $', 'GALLONS'].entries()) {
    const y = 4 + i * 48;
    fill(4, y, 312, 41, '#b6c7bd');
    fill(4, y, 312, 3, '#839590');
    type(61, y + 22, '#35403d', 'bold 18px Arial', label);
    type(243, y + 23, '#141c1b', 'bold 36px monospace', i ? '0.000' : '0.00');
  }
  fill(326, 4, 180, 119, '#172d42');
  fill(326, 4, 180, 12, '#3985ab');
  type(416, 50, '#eef7fc', 'bold 23px Arial', 'WELCOME');
  type(416, 82, '#a8d8ee', 'bold 15px Arial', 'SELECT GRADE');
  fill(326, 132, 111, 115, '#33383a');
  for (let i = 0; i < 12; i++) {
    const x = 332 + i % 3 * 34, y = 136 + Math.floor(i / 3) * 28;
    fill(x, y, 30, 23, i === 9 ? '#d24c37' : i === 11 ? '#4a9a70' : '#c1c3be');
    type(x + 15, y + 12, '#171e24', 'bold 17px Arial', '123456789×0›'[i]);
  }
  for (const [i, grade] of ['87', '89', '93'].entries()) {
    const x = 4 + 106 * i;
    fill(x, 106, 98, 57, ['#f1c248', '#dd8e33', '#76b27b'][i]);
    fill(x + 5, 109, 88, 16, '#1b1c1c');
    type(x + 49, 118, '#ffffff', 'bold 12px Arial', ['REGULAR', 'PLUS', 'PREMIUM'][i]);
    type(x + 49, 145, '#201f1d', 'bold 36px Arial', grade);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function pumpGeometry(band) {
  const p = parts();
  const box = (x, z, w, d, low, high, c, light = .14) => addBox(p, x, z, 1, 0, w, d, low, high, c, light);
  if (band) {
    // Instance colour follows the canopy. Keep it with the housing
    // when a pump is knocked over (knockdowns.js).
    box(0, 0, 1, .59, 1.48, 1.635, 0xffffff, .012);
    box(0, 0, .923, .518, .12, .58, 0xffffff, .012);
    return materialGeometry(p);
  }
  const prints = [];
  box(0, 0, .94, .54, 0, .115, 0x393e42);
  box(0, 0, .906, .51, .114, .795, PUMP);
  box(0, 0, .94, .535, .735, .79, 0x878a8a);
  box(0, 0, .963, .554, .79, 1.48, PUMP);
  box(0, 0, 1, .59, 1.635, 1.676, 0x808384);
  box(0, 0, .98, .575, 1.676, 1.702, WHITE);
  for (const side of [-1, 1]) {
    const face = (x, z, w, d, y, h, c, light, print) => {
      // addBox emits the top, bottom, -z, +x, +z and -x, in that order.
      if (print) prints.push([p.pos.length / 3 + (side > 0 ? 16 : 8), ...print]);
      box(x * side, z * side, w, d, y, y + h, c, light);
    };
    face(-.065, .279, .66, .022, .805, .62, SCREEN);
    face(-.065, .294, .604, .016, 1.19, .197, 0x484e52);
    for (let i = 0; i < 2; i++)
      face(-.065, .304, .518, .007, 1.301 - .089 * i, .068, 0xffffff, .68, [4, 4 + 48 * i, 312, 41]);
    face(-.216, .296, .29, .015, .964, .194, 0xffffff, 1.15, [326, 4, 180, 119]);
    face(.077, .3, .182, .027, 1.092, .067, 0x84898b);
    face(.077, .317, .144, .018, 1.115, .022, SCREEN);
    face(.077, .301, .129, .02, .945, .136, 0xffffff, .28, [326, 132, 111, 115]);
    for (let k = 0; k < 3; k++)
      face(-.26 + k * .193, .302, .148, .029, .84, .085, 0xffffff, .32, [4 + k * 106, 106, 98, 57]);
    for (let i = 0; i < 4; i++) face(-.24, .256, .30, .005, .607 + i * .025, .011, 0x626667);
    face(.387, .277, .15, .025, .838, .44, SCREEN);
    face(.387, .32, .078, .094, 1.061, .164, HOSE);
    face(.387, .338, .062, .06, .888, .19, 0x303a38);
    face(.387, .336, .086, .076, 1.108, .048, 0x66866f);
    hose(p, side);
  }
  const geo = materialGeometry(p), uv = new Float32Array(p.pos.length / 3 * 2).fill(.14);
  for (const [i, x, y, w, h] of prints) {
    const l = x / 512, r = (x + w) / 512, t = 1 - y / 256, b = 1 - (y + h) / 256;
    uv.set([r, b, r, t, l, t, l, b], i * 2);
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geo;
}

// The deck is level across a single island, sloping gently from one
// end to the other. Pumps stay vertical. Match the same plane for
// their feet, collision boxes and the pivot of a breakaway pump.
function islandDeck(x, z, vx, vz, length) {
  const h = length / 2;
  const end = s => groundHeight(x + vx * s, z + vz * s);
  const a = end(-h), b = end(h);
  const grade = (b - a) / length, centre = Math.max((a + b) / 2, end(0)) + PLINTH;
  const top = s => centre + grade * s;
  return { length, top, grade };
}

function platform(p, x, z, vx, vz, { length, top, grade }) {
  const h = length / 2;
  const edge = [[-h, -.37], [.24 - h, -.625], [h - .24, -.625], [h, -.37],
    [h, .37], [h - .24, .625], [.24 - h, .625], [-h, .37]];
  const poly = edge.map(([s, t]) => ({ x: x + vx * s - vz * t, z: z + vz * s + vx * t }));
  const scale = Math.hypot(1, grade);
  const vert = (x, y, z, nx, ny, nz, c) => {
    p.pos.push(x, y, z); p.nor.push(nx, ny, nz);
    p.col.push(c.r, c.g, c.b); p.glow.push(.102);
  };
  const material = new THREE.Color(CONCRETE);
  const o = p.pos.length / 3;
  for (const [i, v] of poly.entries()) {
    vert(v.x, top(edge[i][0]), v.z, -vx * grade / scale, 1 / scale, -vz * grade / scale, material);
    if (i > 1) p.idx.push(o, o + i, o + i - 1);
  }
  // A contrasting concrete edge with worn, safety-yellow end caps.
  for (let i = 0; i < poly.length; i++) {
    const j = (i + 1) % poly.length, u = poly[i], v = poly[j];
    const dx = v.x - u.x, dz = v.z - u.z, n = Math.hypot(dx, dz);
    const c = material.setHex(i === 1 || i === 5 ? 0x746e64 : 0xd6a638);
    const k = p.pos.length / 3;
    for (const [index, drop] of [[i, .38], [i, 0], [j, 0], [j, .38]]) {
      const q = poly[index];
      vert(q.x, top(edge[index][0]) - drop, q.z, dz / n, 0, -dx / n, c);
    }
    p.idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  return poly;
}

// Follow the measured perimeter even at the V-shaped forecourt and
// notched shop fronts. Soffit, fascia and flashing share a watertight edge.
function canopy(p, site, band, signBands) {
  const { world, outline, lanes, ux, uz } = site;
  const pts = outline.map(([u, v]) => world(u, v));
  const roof = Math.max(...pts.map(([x, z]) => groundHeight(x, z)),
    ...site.islands.map(({ u, mid }) => groundHeight(...world(u, mid)))) + APRON + CLEAR;
  const c = new THREE.Color();
  const vert = ([x, z], y, nx, ny, nz, hex, light) => {
    p.pos.push(x, roof + y, z); p.nor.push(nx, ny, nz);
    c.setHex(hex);
    p.col.push(c.r, c.g, c.b); p.glow.push(light);
  };
  const tris = THREE.ShapeUtils.triangulateShape(outline.map(([u, v]) => new THREE.Vector2(u, v)), []);
  const base = p.pos.length / 3;
  for (const v of pts) vert(v, -.035, 0, -1, 0, 0xbfc2c2, .18);
  for (const v of pts) vert(v, .85, 0, 1, 0, 0xb0b2af, 0);
  const cap = base + pts.length;
  for (const [i, j, k] of tris) p.idx.push(base + i, base + j, base + k, cap + i, cap + k, cap + j);
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
    const nx = dz / len, nz = -dx / len;
    let low = -.035;
    for (const [high, tint, light] of [[.092, WHITE, .047], [.148, band, .09], [.22, WHITE, .047],
      [.60, band, .19], [.74, WHITE, .047], [.765, 0x747679, 0], [.85, 0xb4b5b3, .01]]) {
      const o = p.pos.length / 3;
      vert(a, low, nx, 0, nz, tint, light); vert(a, high, nx, 0, nz, tint, light);
      vert(b, high, nx, 0, nz, tint, light); vert(b, low, nx, 0, nz, tint, light);
      p.idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
      low = high;
    }
    if (site.replaces && len > 3 && Math.abs(nx * ux + nz * uz) > .92) {
      signBands.push({ nx, nz, x: (a[0] + b[0]) * .5, z: (a[1] + b[1]) * .5,
        y: roof + .41, width: len - .8, height: .36, tolerance: 1.05, light: band === 0xd0d3d6 });
    }
  }
  // Recessed downlights over the lanes. Use a single lamp at a narrow tip.
  for (const { u, mid, width, spread } of lanes) {
    const [x, z] = world(u, mid);
    addBox(p, x, z, ux, uz, .075, width - .4, roof - .074, roof - .034, 0x818689, .15);
    for (const d of spread ? [-spread, spread] : [0]) {
      const [lx, lz] = world(u, mid + d);
      addBox(p, lx, lz, ux, uz, .79, .58, roof - .123, roof - .035, 0x444948);
      addBox(p, lx, lz, ux, uz, .66, .45, roof - .135, roof - .122, 0xeef5ff, 2.4);
    }
  }
  return roof;
}

export function buildGasStations(data, signBands = []) {
  const group = new THREE.Group();
  group.name = 'GasStations';
  const colliders = [];
  const solid = parts();
  const pumps = [], pumpColliders = [];

  for (const site of canopyFootprints(data, true)) {
    const { cx, cz, ux, uz, world, islands } = site, vx = -uz, vz = ux;
    const band = BANDS[Math.floor(Math.abs(Math.sin(cx * 12.9898 + cz * 78.233) * 43758.5453) % BANDS.length)];
    const roof = canopy(solid, site, band, signBands);
    for (const island of islands) {
      const { u, mid, length: islandLen, top } = island;
      const [x, z] = world(u, mid);
      const outer = platform(solid, x, z, vx, vz, island);
      const foot = top(0);
      const post = (w, low, high, hex) => addBox(solid, x, z, ux, uz, w, w, low, high, hex, .19);
      post(.42, foot, roof, POST);
      post(.49, foot - .04, foot + .3, 0x55595b);
      post(.435, foot + .36, foot + .45, band);
      post(.435, foot + 2.1, foot + 2.25, band);
      post(.59, roof - .2, roof, 0x838889);
      // The pumps shear off their islands in a fast hit.
      for (const side of [-1, 1]) {
        const d = side * islandLen * .27, y = top(d);
        const px = x + vx * d, pz = z + vz * d;
        pumps.push({ x: px, y, z: pz, vx, vz, band });
        const cs = vx, sn = -vz, hx = .5, hz = .3;
        const ex = Math.abs(cs) * hx + Math.abs(sn) * hz, ez = Math.abs(sn) * hx + Math.abs(cs) * hz;
        const pump = { minX: px - ex, maxX: px + ex, minZ: pz - ez, maxZ: pz + ez, minY: y - .08, maxY: y + 1.70,
          obb: { cx: px, cz: pz, hx, hz, cs, sn }, thin: true };
        pump.knock = { kind: 'pump', x: px, z: pz, g: y, height: 1.7, r: .5, parts: [], down: false };
        pumpColliders.push(pump);
        colliders.push(pump);
      }
      // A slow car stops at the curb, one already on the island can
      // roll off. The support column remains solid at any speed.
      const hx = islandLen / 2, hz = .625;
      const xs = outer.map(v => v.x), zs = outer.map(v => v.z);
      colliders.push({ minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs),
        minY: Math.min(top(-hx), top(hx)) - .38, maxY: Math.max(top(-hx), top(hx)), polygon: { outer, holes: [] },
        stepOn: (px, pz, py, mode, climb) => mode === 'car' && (climb > .6 + .055 * 7
          || (Math.abs((px - x) * vx + (pz - z) * vz) < hx && Math.abs((px - x) * ux + (pz - z) * uz) < hz)) });
      const col = .21 * (Math.abs(ux) + Math.abs(uz));
      colliders.push({ minX: x - col, maxX: x + col, minZ: z - col, maxZ: z + col, minY: foot - .13, maxY: roof,
        obb: { cx: x, cz: z, hx: .21, hz: .21, cs: ux, sn: -uz } });
    }
  }
  if (!solid.idx.length) return { group, colliders };

  const solidMat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: .57, metalness: .08 });
  const glow = smoothstep(.35, 1.3, cityUniforms.uInteriorGlow);
  solidMat.emissiveNode = attribute('color', 'vec3').mul(attribute('stationLight', 'float')).mul(glow);
  // the pumps: one instanced mesh of cabinets and one of their bands, each band its station's color, hidden with the
  // town's other small things beyond a few hundred metres (scene-culling.js cuts them up by square)
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), at = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
  const tint = new THREE.Color();
  const cabinetMat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, map: pumpLabels(), roughness: .49, metalness: .1 });
  cabinetMat.emissiveNode = solidMat.emissiveNode.mul(texture(cabinetMat.map).rgb);
  const cabinets = new THREE.InstancedMesh(pumpGeometry(false), cabinetMat, pumps.length);
  cabinets.userData.keepArrays = true; // contact points for a loose dispenser (cart-rest.js)
  const bands = new THREE.InstancedMesh(pumpGeometry(true), solidMat, pumps.length);
  pumps.forEach((p, i) => {
    m4.compose(at.set(p.x, p.y, p.z), q.setFromAxisAngle(up, Math.atan2(-p.vz, p.vx)), one);
    cabinets.setMatrixAt(i, m4);
    bands.setMatrixAt(i, m4);
    bands.setColorAt(i, tint.setHex(p.band));
    p.parts = [cabinets, i, bands, i];
  });
  for (const pm of [cabinets, bands]) {
    pm.instanceMatrix.needsUpdate = true;
    pm.computeBoundingSphere();
    pm.castShadow = pm.receiveShadow = true;
    pm.name = 'GasPumps';
    pm.userData.terrain = 'set';
    pm.userData.cullDistance = 400;
    group.add(pm);
  }
  pumps.forEach((p, i) => { pumpColliders[i].knock.parts = p.parts; });
  const body = new THREE.Mesh(materialGeometry(solid), solidMat);
  body.name = 'GasStationCanopies';
  body.userData.terrain = 'set';
  body.castShadow = body.receiveShadow = true;
  group.add(body);
  return { group, colliders };
}
