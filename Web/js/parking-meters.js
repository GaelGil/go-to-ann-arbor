// Downtown's parking meters. Ann Arbor's metered curbs (downtown, Kerrytown, State Street and South University: the
// parking lanes curb-parking.js marks in the middle of town) are paid at solar pay-by-space pay stations, one or two to
// a block face, with a few blocks still on the older single-space meters, a head on a pipe post at the end of each
// stall. Each stands at the curb edge of the sidewalk beside the parking lane, kept clear of driveways, hydrants, bus
// stops, poles, trees and benches; none on a block of houses. OpenStreetMap maps only a handful of pay stations, all of
// them in lots and on North Campus, so the curb ones are placed from the parking lanes themselves.
// A car knocks one off its base (knockdowns.js `meter`, `paystation`): it's thrown tumbling, bounces and comes to rest on
// its side where it can be knocked again, with a clank and its coins spilling over the pavement (createCoinSpill).
// Instanced: one draw per material and kind, cut into squares and culled by distance (scene-culling.js), with fewer
// facets and a shorter reach on the phone tier and the Xbox.
import * as THREE from 'three/webgpu';
import { color, mix, vec2, positionGeometry, normalGeometry, smoothstep, step, texture } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { random } from '../lamp-game.js';
import { groundHeight } from './terrain.js';
import { curbStalls } from './curb-parking.js';
import { curbCutTest } from './yards.js';
import { blockAt, nearestRoads, TOWN_BOUNDS } from './city-config.js';
import { landUseAt, LAND_USE } from './districts.js';
import { detailRange } from './scene-culling.js';
import { TIER, XBOX, MOBILE } from './device-tier.js';

// (the middle of town where curb-parking.js meters the curbs: build-annarbor.py PARK_TOWN, x east and z south of Main &
// Liberty, m)
const TOWN = [-480, 1500, -760, 820];
// the streets whose blocks all have pay stations; elsewhere in town about one block face in four is single meters
const KIOSK_STREETS = /^([NSEW] )?(Main St|Liberty St|Washington St|Huron St|Fourth Ave|Fifth Ave|State St|University Ave|William St|Ann St|Ashley St|Maynard St|Thayer St|Fletcher St|Church St|Forest Ave|East University Ave)$/;
const KIOSK_EVERY = 8; // stalls a pay station serves along a block face, at most
const hash = (x, z, k) => { const s = Math.sin(x * 12.9898 + z * 78.233 + k * 37.719) * 43758.5453; return s - Math.floor(s); };

// ---------------------------------------------------------------------------------------------------------------------
// Models: the foot at the origin, the front (screen, keypad, slots) toward +z. Built from parts, each with its shade in
// a vertex colour, merged into one geometry per material: painted steel and chrome in one, glass (the screen, the
// solar panel's cells) in the other.

function partsBuilder(seg) {
  const metal = [], glass = [];
  const add = (list, g, color, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => {
    if (rx || ry || rz) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)));
    g.translate(x, y, z);
    g.deleteAttribute('uv');
    if (g.index) g = g.toNonIndexed(); // (none indexed, for the merge: the rounded boxes come without)
    const c = new THREE.Color(color), n = g.attributes.position.count, col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    list.push(g);
  };
  // (a rounded box: its edges rounded in `s` steps, fewer on a small part, and a plain box for the smallest on the lighter
  // tiers, where a bevel of a few millimetres is never seen)
  const rbox = (w, h, d, r, s = Math.min(w, h, d) < 0.05 ? seg.fine : seg.box) => (s > 0
    ? new RoundedBoxGeometry(w, h, d, s, Math.min(r, w / 2 - 1e-3, h / 2 - 1e-3, d / 2 - 1e-3)) : new THREE.BoxGeometry(w, h, d));
  const cyl = (rt, rb, h, n = seg.round, open = false, t0 = 0, tl = Math.PI * 2) => new THREE.CylinderGeometry(rt, rb, h, n, 1, open, t0, tl);
  const done = () => [mergeGeometries(metal), mergeGeometries(glass)];
  return { metal, glass, add, rbox, cyl, done };
}

// A white "P" on a blue square, the plain sign for parking (no maker's name or mark): its outline as a flat shape
function pShape(h) {
  const s = new THREE.Shape(), w = h * 0.62, stem = h * 0.2, bowl = h * 0.56;
  s.moveTo(-w / 2, -h / 2);
  s.lineTo(-w / 2 + stem, -h / 2);
  s.lineTo(-w / 2 + stem, h / 2 - bowl);
  s.lineTo(w / 2 - bowl / 2, h / 2 - bowl);
  s.absarc(w / 2 - bowl / 2, h / 2 - bowl / 2, bowl / 2, -Math.PI / 2, Math.PI / 2, false);
  s.lineTo(-w / 2, h / 2);
  s.closePath();
  const hole = new THREE.Path(), r = bowl / 2 - stem * 0.85;
  hole.moveTo(-w / 2 + stem, h / 2 - bowl / 2 - r);
  hole.lineTo(w / 2 - bowl / 2, h / 2 - bowl / 2 - r);
  hole.absarc(w / 2 - bowl / 2, h / 2 - bowl / 2, r, -Math.PI / 2, Math.PI / 2, false);
  hole.lineTo(-w / 2 + stem, h / 2 - bowl / 2 + r);
  hole.closePath();
  s.holes.push(hole);
  return s;
}

// A solar pay-by-space pay station: a charcoal steel cabinet on a narrower pedestal, bolted to a plate on the sidewalk,
// with a hood over its screen, a keypad to key in the space's number, card and coin slots, a receipt and coin-return
// cup, a lock, a blue parking sign on its face and a tilted solar panel on top. About 1.75 m to the panel's top.
function payStationGeometry(seg) {
  const P = partsBuilder(seg), { metal, glass, add, rbox, cyl } = P;
  const BODY = 0x30353a, DARK = 0x16191c, STEEL = 0x9aa0a6, CHROME = 0xc8ccd0, BLUE = 0x1d4f9c, WHITE = 0xf2f2ee;
  // the plate and its four anchor bolts
  add(metal, rbox(0.42, 0.024, 0.36, 0.008), STEEL, 0, 0.012, 0);
  for (const [x, z] of [[-0.17, -0.14], [0.17, -0.14], [-0.17, 0.14], [0.17, 0.14]]) {
    add(metal, cyl(0.016, 0.018, 0.018, seg.small), CHROME, x, 0.03, z);
    add(metal, cyl(0.007, 0.007, 0.03, seg.small), CHROME, x, 0.045, z);
  }
  // the pedestal, a little apron where it meets the cabinet
  add(metal, rbox(0.3, 0.64, 0.24, 0.025), BODY, 0, 0.024 + 0.32, -0.01);
  add(metal, rbox(0.34, 0.03, 0.28, 0.01), DARK, 0, 0.67, -0.01);
  // the cabinet: its back half and its door, a seam between
  add(metal, rbox(0.46, 0.94, 0.17, 0.035), BODY, 0, 0.685 + 0.47, -0.075);
  add(metal, rbox(0.455, 0.93, 0.17, 0.035), BODY, 0, 0.685 + 0.47, 0.085);
  add(metal, new THREE.BoxGeometry(0.462, 0.935, 0.01), DARK, 0, 0.685 + 0.47, 0.005);
  // the hood over the screen, sloping forward
  add(metal, rbox(0.43, 0.022, 0.13, 0.008), BODY, 0, 1.55, 0.19, 0.32, 0, 0);
  for (const x of [-0.205, 0.205]) add(metal, rbox(0.016, 0.12, 0.11, 0.005), BODY, x, 1.5, 0.2);
  // the screen in its bezel
  add(metal, rbox(0.28, 0.2, 0.02, 0.012), DARK, 0, 1.42, 0.172);
  add(glass, rbox(0.23, 0.15, 0.008, 0.004), 0x3c4a44, 0, 1.425, 0.183);
  // the keypad: twelve keys for the space number, under the screen on the left, and a green and a red key beside them
  add(metal, rbox(0.17, 0.2, 0.012, 0.01), DARK, -0.07, 1.18, 0.172);
  for (let r = 0; r < 4; r++) for (let c = 0; c < 3; c++) add(metal, rbox(0.038, 0.032, 0.014, 0.006, seg.key), CHROME, -0.12 + c * 0.05, 1.255 - r * 0.045, 0.18);
  add(metal, rbox(0.05, 0.032, 0.014, 0.006, seg.key), 0x2e8f4a, 0.035, 1.255, 0.18);
  add(metal, rbox(0.05, 0.032, 0.014, 0.006, seg.key), 0xb3322b, 0.035, 1.21, 0.18);
  // the card slot and the coin slot on the right, each in a chrome plate
  add(metal, rbox(0.1, 0.05, 0.014, 0.008), CHROME, 0.135, 1.27, 0.176);
  add(metal, new THREE.BoxGeometry(0.075, 0.008, 0.01), DARK, 0.135, 1.27, 0.182);
  add(metal, cyl(0.03, 0.03, 0.014, seg.round), CHROME, 0.135, 1.18, 0.176, Math.PI / 2, 0, 0);
  add(metal, new THREE.BoxGeometry(0.006, 0.03, 0.01), DARK, 0.135, 1.18, 0.184);
  // the parking sign on the door's face: a blue square with a white P
  add(metal, rbox(0.15, 0.15, 0.006, 0.012), BLUE, 0, 0.98, 0.172);
  add(metal, new THREE.ShapeGeometry(pShape(0.1), seg.curve), WHITE, 0.002, 0.98, 0.176);
  // the receipt and coin-return cup, recessed, and the door's lock
  add(metal, rbox(0.2, 0.08, 0.02, 0.012), CHROME, 0, 0.8, 0.172);
  add(metal, rbox(0.17, 0.05, 0.012, 0.008), DARK, 0, 0.8, 0.18);
  add(metal, cyl(0.016, 0.016, 0.016, seg.small), CHROME, 0.17, 0.85, 0.176, Math.PI / 2, 0, 0);
  // the cap and the solar panel on it, tilted up toward the front
  add(metal, rbox(0.47, 0.03, 0.34, 0.012), DARK, 0, 1.635, 0.005);
  add(metal, cyl(0.035, 0.045, 0.08, seg.small), DARK, 0, 1.68, -0.02);
  const tilt = -0.42;
  add(metal, rbox(0.5, 0.03, 0.38, 0.008), STEEL, 0, 1.74, 0.01, tilt, 0, 0);
  // its cells: a 4 by 6 grid of dark blue glass between thin silver lines
  const c0 = Math.cos(tilt), s0 = Math.sin(tilt);
  for (let r = 0; r < 4; r++) for (let c = 0; c < 6; c++) {
    const lx = -0.2 + c * 0.08, lz = -0.135 + r * 0.09; // on the panel's face, before it's tilted
    add(glass, new THREE.BoxGeometry(0.074, 0.006, 0.084), 0x1a2a4a, lx, 1.74 + 0.016 * c0 - lz * s0, 0.01 + lz * c0 + 0.016 * s0, tilt, 0, 0);
  }
  return P.done();
}

// Labels registered to the cabinet, including the raised keys. Black
// is unprinted, red the ink, green the lettering and blue the LCD.
function printStation(metal, glass) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 1024;
  const g = c.getContext('2d');
  g.fillStyle = 'black';
  g.fillRect(0, 0, c.width, c.height);
  const cx = x => 256 + x * 1024, cy = y => (1.67 - y) * 1024;
  g.textBaseline = 'middle'; g.textAlign = 'center';
  function label(text, x, y, size, tint) {
    g.fillStyle = tint;
    g.font = 'bold ' + size + 'px sans-serif';
    g.fillText(text, cx(x), cy(y));
  }
  for (let i = 0; i < 12; i++) {
    label('123456789*0#'[i], -0.12 + i % 3 * 0.05, 1.255 - Math.floor(i / 3) * 0.045, 21, '#f00');
  }
  label('OK', 0.035, 1.255, 15, '#0f0');
  label('×', 0.035, 1.21, 26, '#0f0');
  label('CARD', 0.135, 1.316, 17, '#0f0');
  label('COINS', 0.135, 1.127, 16, '#0f0');
  label('RECEIPT', 0, 0.869, 16, '#0f0');
  g.fillStyle = '#0000df';
  g.fillRect(cx(-0.115), cy(1.50), 236, 154);
  g.fillStyle = '#00002a';
  g.fillRect(cx(-0.115), cy(1.50), 236, 39);
  label('ANN ARBOR', 0, 1.48, 21, '#00f');
  label('ENTER SPACE', 0, 1.425, 25, '#000013');
  label('_ _ _ _', 0, 1.39, 26, '#000013');
  const map = new THREE.CanvasTexture(c);
  map.flipY = false;
  map.anisotropy = 4;
  const p = positionGeometry;
  const ink = texture(map, vec2(p.x.add(0.25), p.y.negate().add(1.67)).mul(vec2(2, 1)));
  const front = smoothstep(0.5, 0.94, normalGeometry.z);
  const face = front.mul(step(0.162, p.z)).mul(step(p.z, 0.193));
  metal.colorNode = mix(color(0xffffff), color(0x191c21), ink.r.mul(face));
  metal.emissiveNode = color(0xe9eced).mul(ink.g.mul(face).mul(0.5));
  const lcd = ink.b.mul(face).mul(step(p.y, 1.51));
  const meter = smoothstep(0.070, 0.075, p.z).mul(step(p.z, 0.081)).mul(front);
  glass.emissiveNode = color(0xc3f8ce).mul(lcd.mul(0.64).add(meter.mul(0.15)));
}

// Beyond reading distance only the silhouette, display, sign and
// reflection off the solar glass survive. This also casts the shadow.
function distantStation(kiosk) {
  const { metal, glass, add, rbox, cyl, done } = partsBuilder({ fine: 0, box: 0, round: 7 });
  if (kiosk) {
    add(metal, rbox(0.3, 0.685, 0.24), 0x30353a, 0, 0.34, -0.01);
    add(metal, rbox(0.46, 0.95, 0.34), 0x30353a, 0, 1.155, 0.005);
    add(metal, rbox(0.43, 0.024, 0.13), 0x30353a, 0, 1.55, 0.19, 0.32);
    add(metal, rbox(0.15, 0.15, 0.007), 0x345d99, 0, 0.98, 0.177);
    add(metal, rbox(0.5, 0.03, 0.38), 0x9aa0a6, 0, 1.74, 0.01, -0.42);
    add(glass, rbox(0.23, 0.15, 0.009), 0x3c4a44, 0, 1.425, 0.183);
    add(glass, rbox(0.47, 0.006, 0.35), 0x2c3b57, 0, 1.757, 0.003, -0.42);
  } else {
    add(metal, cyl(0.03, 0.03, 1.13, 6, true), 0x8e9499, 0, 0.565);
    add(metal, rbox(0.204, 0.292, 0.15), 0x7d858c, 0, 1.27);
    add(metal, cyl(0.1, 0.1, 0.15, 6, false, 0, Math.PI), 0x1d2023, 0, 1.415, 0, Math.PI / 2, Math.PI / 2);
    add(glass, rbox(0.14, 0.064, 0.006), 0x3c4a44, 0, 1.45, 0.076);
  }
  return done();
}

// A single-space meter: a galvanized pipe post set in the sidewalk, a collar at its foot, and on top a grey cast
// housing with a black dome over its screen, a small solar cell, buttons and a coin and a card slot, facing the curb.
function singleMeterGeometry(seg) {
  const P = partsBuilder(seg), { metal, glass, add, rbox, cyl } = P;
  const POST = 0x8e9499, HEAD = 0x7d858c, DARK = 0x1a1d20, CHROME = 0xc8ccd0, YELLOW = 0xd9b23a;
  add(metal, cyl(0.06, 0.07, 0.05, seg.round), POST, 0, 0.025, 0);
  add(metal, cyl(0.03, 0.03, 1.02, seg.round), POST, 0, 0.05 + 0.51, 0);
  // the mounting cup the head is bolted into
  add(metal, cyl(0.06, 0.04, 0.07, seg.round), HEAD, 0, 1.1, 0);
  // the housing: a vault below, the mechanism above, a yellow band at the seam
  add(metal, rbox(0.2, 0.16, 0.15, 0.03), HEAD, 0, 1.2, 0);
  add(metal, rbox(0.205, 0.022, 0.155, 0.008), YELLOW, 0, 1.285, 0);
  add(metal, rbox(0.2, 0.12, 0.15, 0.03), HEAD, 0, 1.355, 0);
  // the dome: a half cylinder lying across, its front a black window
  const dome = cyl(0.1, 0.1, 0.15, seg.round, false, 0, Math.PI);
  add(metal, dome, DARK, 0, 1.415, 0, Math.PI / 2, Math.PI / 2, 0);
  add(glass, cyl(0.092, 0.092, 0.006, seg.round, false, 0, Math.PI), 0x3c4a44, 0, 1.418, 0.074, Math.PI / 2, 0, -Math.PI / 2);
  // a little solar cell on top of the dome
  add(glass, new THREE.BoxGeometry(0.1, 0.006, 0.08), 0x1a2a4a, 0, 1.516, -0.005);
  // the buttons, the coin slot and the card slot on the face below the window
  for (let k = 0; k < 4; k++) add(metal, cyl(0.011, 0.011, 0.01, seg.small), CHROME, -0.06 + k * 0.04, 1.37, 0.077, Math.PI / 2, 0, 0);
  add(metal, rbox(0.05, 0.03, 0.01, 0.006), CHROME, -0.04, 1.32, 0.077);
  add(metal, new THREE.BoxGeometry(0.004, 0.022, 0.01), DARK, -0.04, 1.32, 0.082);
  add(metal, rbox(0.07, 0.03, 0.01, 0.006), CHROME, 0.045, 1.32, 0.077);
  add(metal, new THREE.BoxGeometry(0.055, 0.005, 0.01), DARK, 0.045, 1.32, 0.082);
  // the vault's lock
  add(metal, cyl(0.014, 0.014, 0.012, seg.small), CHROME, 0, 1.2, 0.077, Math.PI / 2, 0, 0);
  return P.done();
}

// ---------------------------------------------------------------------------------------------------------------------
// Where they stand

// The curb edge beside a stall: out from the lane's middle toward the curb, the first point on the sidewalk's block
function curbEdge(st) {
  for (let d = st.lane / 2 - 0.4; d < st.lane / 2 + 2.2; d += 0.1) {
    const x = st.x + st.nx * d, z = st.z + st.nz * d, b = blockAt(x, z);
    if (b && !b.median && !(b.park > 0.6)) return { x, z };
  }
  return null;
}

function buildParkingMeters(group, { avoid = [], trees = [], stops = [], busBays = null } = {}) {
  group.name = 'ParkingMeters';
  // what already stands on the sidewalk by the curb (main.js: the hydrants, signs, lamp and signal poles, trees,
  // benches, bins and carts), in 10 m cells, each with how far a meter keeps from it
  const cells = new Map();
  const put = (x, z, r) => {
    const k = Math.floor(x / 10) * 100000 + Math.floor(z / 10);
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k).push(x, z, r);
  };
  for (const o of avoid) put(o.x, o.z, (o.kind === 'hydrant' ? 2.5 : 0.9) + (o.r || 0.2));
  for (const st of stops) put(st.x, st.z, 11);
  // and the street trees in their pits along the curb (all of them: the field near the player streams in and out),
  // a pit running about 1.3 m either way of its trunk
  for (const t of trees) if (t.x > TOWN[0] - 20 && t.x < TOWN[1] + 20 && t.z > TOWN[2] - 20 && t.z < TOWN[3] + 20) put(t.x, t.z, 1.7);
  const clearAt = (x, z, pad = 0) => {
    const gx = Math.floor(x / 10), gz = Math.floor(z / 10);
    for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) {
      const c = cells.get((gx + a) * 100000 + gz + b);
      if (c) for (let k = 0; k < c.length; k += 3) if (Math.hypot(c[k] - x, c[k + 1] - z) < c[k + 2] + pad) return false;
    }
    return true;
  };
  const nearCut = curbCutTest();

  // the metered stalls, in runs along each block face: consecutive stalls on one side of one street
  const runs = [];
  const last = { 1: null, '-1': null }; // each side's last stall and its run
  for (const st of curbStalls()) {
    const inTown = st.marked && st.x > TOWN[0] && st.x < TOWN[1] && st.z > TOWN[2] && st.z < TOWN[3];
    if (!inTown || busBays?.has(st)) { last[st.side] = null; continue; }
    const prev = last[st.side];
    let run = prev && Math.hypot(st.x - prev.st.x, st.z - prev.st.z) < st.length + 1.5 && prev.st.tx * st.tx + prev.st.tz * st.tz > 0.9 ? prev.run : null;
    if (!run) runs.push(run = []);
    run.push(st);
    last[st.side] = { st, run };
  }

  const kiosks = [], meters = [];
  const taken = []; // every meter placed, kept 1.5 m apart (a street split in two links can put two runs side by side)
  const spaced = (x, z) => !taken.some((p) => Math.hypot(p[0] - x, p[1] - z) < 1.5);
  for (const run of runs) {
    const a = run[0], mid = run[run.length >> 1];
    // a block of houses keeps its curb unmetered
    const use = landUseAt(mid.x + mid.nx * 8, mid.z + mid.nz * 8);
    if (use === LAND_USE.SINGLE_FAMILY || use === LAND_USE.TWO_FAMILY) continue;
    const name = nearestRoads(mid.x, mid.z, 15)[0]?.road?.name || '';
    const single = !KIOSK_STREETS.test(name) && hash(Math.round(mid.x / 50), Math.round(mid.z / 50), 7) < 0.28;
    // (the way the cars in this lane face: a stall's front end is that way)
    const fx = a.side > 0 ? a.tx : -a.tx, fz = a.side > 0 ? a.tz : -a.tz;
    // where a meter may stand at a point along the run: on the sidewalk at the curb edge, clear of things and driveways
    const spot = (st, along, inset) => {
      const x0 = st.x + st.tx * along, z0 = st.z + st.tz * along;
      const e = curbEdge({ ...st, x: x0, z: z0 });
      if (!e) return null;
      const x = e.x + st.nx * inset, z = e.z + st.nz * inset;
      if (nearCut(x, z, 3.4) || !clearAt(x, z) || !spaced(x, z)) return null;
      // (and on the block itself, the post's own foot not over its edge)
      const b = blockAt(x + st.nx * 0.25, z + st.nz * 0.25);
      if (!b || b.median) return null;
      return { x, z };
    };
    if (single) {
      // a head at the front end of each stall (and past the run's last, its back end), facing the curb
      for (const st of run) {
        const p = spot(st, (st.length / 2 - 0.4) * (fx * st.tx + fz * st.tz), 0.45);
        if (!p) continue;
        taken.push([p.x, p.z]);
        meters.push({ ...p, yaw: Math.atan2(-st.nx, -st.nz) });
      }
      continue;
    }
    // pay stations: one for every eight stalls, evenly along the run, each at the line between two stalls (where no
    // car door opens onto it), tried a stall either way if the line it would take isn't clear
    const n = Math.max(1, Math.ceil(run.length / KIOSK_EVERY));
    for (let k = 0; k < n; k++) {
      const want = Math.min(run.length - 1, Math.floor((k + 0.5) * run.length / n));
      for (const off of [0, 1, -1, 2, -2]) {
        const st = run[want + off];
        if (!st) continue;
        const p = spot(st, st.length / 2 * (want + off === run.length - 1 && run.length > 1 ? -1 : 1), 0.55);
        if (!p) continue;
        taken.push([p.x, p.z]);
        // its front toward the sidewalk, to be read standing on it
        kiosks.push({ ...p, yaw: Math.atan2(st.nx, st.nz) });
        break;
      }
    }
  }

  // Fewer facets on the phone tier and the Xbox; they're culled sooner there too
  const low = XBOX || TIER.name === 'phone' || TIER.name === 'slow';
  // (a pay station is about 4,000 triangles in full, 1,300 on the lighter tiers; a single meter about 1,500 and 600)
  const seg = low ? { box: 1, fine: 0, round: 12, small: 6, key: 0, curve: 4 } : { box: 2, fine: 1, round: 28, small: 12, key: 0, curve: 8 };
  // drawn within 260 m (scaled down with the tier's far things on the lighter Mac tiers), and within 110 m on the phone
  // tier and the Xbox, whose far cut (scene-culling.js multiplies by it) would otherwise leave them only 30 m
  const reach = low ? 110 / Math.max(0.1, TIER.farCut) : 260;
  const obstacles = [];
  const metalMat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.55 });
  metalMat.name = 'MeterMetal';
  const glassMat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.12, metalness: 0.3 });
  glassMat.name = 'MeterGlass';
  if (!low) printStation(metalMat, glassMat);
  // (snow lies on the cabinets' tops in winter, snow-cover.js, but is kept off the screens and the solar cells: the
  // panel's warmth and its tilt shed it)
  metalMat.userData.snow = 0.6;
  glassMat.userData.snow = 0;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0);
  // The desktop and phone batches gather nearby copies for both materials.
  // Xbox and the slow tier keep their original 250 m cells.
  const CELL = 250;
  const lay = (list, geos, kind, r, height, label) => {
    const far = low && !MOBILE ? null : distantStation(kind === 'paystation');
    const cellsOf = new Map();
    for (const s of list) {
      const k = far ? 0 : Math.floor(s.x / CELL) * 1000 + Math.floor(s.z / CELL);
      if (!cellsOf.has(k)) cellsOf.set(k, []);
      cellsOf.get(k).push(s);
    }
    for (const cell of cellsOf.values()) {
      const meshes = geos.map((g, i) => {
        const mesh = new THREE.InstancedMesh(g, i ? glassMat : metalMat, cell.length);
        mesh.name = label + (i ? 'Glass' : '');
        mesh.castShadow = !low && i === 0;
        mesh.receiveShadow = true;
        mesh.userData.cullDistance = reach;
        if (far) detailRange(mesh, far[i], 35);
        return mesh;
      });
      cell.forEach((s, i) => {
        // on the sidewalk's top, a hair down so the plate never floats over its slope
        p.set(s.x, groundHeight(s.x, s.z) + TOWN_BOUNDS.sidewalkHeight - 0.01, s.z);
        m.compose(p, q.setFromAxisAngle(up, s.yaw + (hash(s.x, s.z, 3) - 0.5) * 0.04), one);
        for (const mesh of meshes) mesh.setMatrixAt(i, m);
        obstacles.push({ x: s.x, z: s.z, r, kind, height, parts: meshes.flatMap((mesh) => [mesh, i]) });
      });
      for (const mesh of meshes) {
        mesh.instanceMatrix.needsUpdate = true;
        mesh.computeBoundingSphere();
        group.add(mesh);
      }
    }
  };
  lay(kiosks, payStationGeometry(seg), 'paystation', 0.28, 1.75, 'PayStations');
  lay(meters, singleMeterGeometry(seg), 'meter', 0.12, 1.5, 'ParkingMeters');
  return { kiosks: kiosks.length, meters: meters.length, runs: runs.length, obstacles };
}

// ---------------------------------------------------------------------------------------------------------------------
// The coins out of a meter knocked off its base: a scatter of quarters, dimes, nickels and pennies flung out with it,
// spinning and bouncing on the pavement, lying there a while and then gone. One instanced mesh for all of them.
function createCoinSpill(scene) {
  const MAX = XBOX || TIER.name === 'phone' ? 60 : 160;
  const geo = new THREE.CylinderGeometry(0.012, 0.012, 0.0018, XBOX ? 8 : 14);
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.3, metalness: 0.9 });
  const mesh = new THREE.InstancedMesh(geo, mat, MAX);
  mesh.name = 'MeterCoins';
  mesh.frustumCulled = false;
  mesh.count = 0;
  const silver = new THREE.Color(0xc9cdd1), copper = new THREE.Color(0xb06a3c);
  for (let i = 0; i < MAX; i++) mesh.setColorAt(i, i % 4 === 3 ? copper : silver);
  scene.add(mesh);
  const coins = [];
  let next = 0;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), dq = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), ax = new THREE.Vector3();
  // from (x, y, z), flung along (dx, dz) at about the car's speed
  function spill(x, y, z, dx, dz, speed, n = 14) {
    for (let k = 0; k < n; k++) {
      const c = coins[next] ??= { q: new THREE.Quaternion(), ax: new THREE.Vector3() };
      Object.assign(c, {
        x: x + (random() - 0.5) * 0.2, y: y + random() * 0.2, z: z + (random() - 0.5) * 0.2,
        vx: dx * speed * (0.2 + random() * 0.5) + (random() - 0.5) * 4, vy: 1.5 + random() * 3.5, vz: dz * speed * (0.2 + random() * 0.5) + (random() - 0.5) * 4,
        w: 10 + random() * 30, age: 0, life: 25 + random() * 10, still: false, i: next
      });
      c.q.setFromEuler(new THREE.Euler(random() * 6, random() * 6, random() * 6));
      c.ax.set(random() - 0.5, random() - 0.5, random() - 0.5).normalize();
      next = (next + 1) % MAX;
    }
    mesh.count = Math.min(MAX, coins.length);
  }
  function update(dt) {
    if (!coins.length) return;
    let live = 0;
    for (const c of coins) {
      c.age += dt;
      if (c.age > c.life) { mesh.setMatrixAt(c.i, m.makeScale(0, 0, 0)); continue; }
      live++;
      if (!c.still) {
        c.vy -= 9.8 * dt;
        c.x += c.vx * dt; c.y += c.vy * dt; c.z += c.vz * dt;
        c.q.premultiply(dq.setFromAxisAngle(c.ax, c.w * dt));
        const b = blockAt(c.x, c.z);
        const floor = groundHeight(c.x, c.z) + (b && !b.median && !(b.park > 0.6) ? TOWN_BOUNDS.sidewalkHeight : 0) + 0.001;
        if (c.y < floor) {
          c.y = floor;
          if (c.vy < -0.8) { c.vy *= -0.35; c.vx *= 0.6; c.vz *= 0.6; c.w *= 0.6; }
          else {
            // flat on the pavement
            c.vy = 0; c.vx *= Math.exp(-6 * dt); c.vz *= Math.exp(-6 * dt);
            ax.set(0, 1, 0).applyQuaternion(c.q);
            q.setFromUnitVectors(ax, ax.y < 0 ? p.set(0, -1, 0) : p.set(0, 1, 0)).multiply(c.q);
            c.q.slerp(q, 1 - Math.exp(-12 * dt));
            c.w *= Math.exp(-8 * dt);
            if (Math.hypot(c.vx, c.vz) < 0.05 && c.w < 0.2) c.still = true;
          }
        }
      }
      // shrinking away in its last second
      const k = Math.min(1, c.life - c.age);
      mesh.setMatrixAt(c.i, m.compose(p.set(c.x, c.y, c.z), c.q, s.set(k, k, k)));
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (!live) { coins.length = 0; next = 0; mesh.count = 0; }
  }
  return { spill, update };
}

export { buildParkingMeters, createCoinSpill };
