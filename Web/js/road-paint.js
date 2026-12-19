import * as THREE from 'three/webgpu';
import { CROSSWALK } from './road-network.js';
import { GEO } from './world-geodata.js';
import { createRoadPaintMaterial } from './tsl-materials.js';
import { curbStalls } from './curb-parking.js';
import { curbCutTest } from './yards.js';
import { bridgeDecks, groundHeight, drawOver, fingerprint, STREAM_TILE, tileKeyOf, streamFromSquares } from './terrain.js';
import { streetDeckY } from './ground-core.js';
import { TIER, MOBILE, phoneCanvas, uploadOnce } from './device-tier.js';
import { reflectedPaint } from './reflected-paint.js';
import { frameAt, paintFrameInputs } from './brick-streets.js';
import { streetEdges } from './street-plan.js';

// Road markings generated from the drivable road network (js/road-network.js), so the paint matches where traffic
// actually drives and stops: dashed lane lines, double yellow centre lines on two-way roads (Lamp: not on residential
// streets, as in Ann Arbor), a centre turn lane's yellow lines, a one-way's yellow left edge, stop bars at the stop
// lines, continental crosswalks where OpenStreetMap maps a painted crossing (and at traffic lights where it says nothing),
// and the city's bike lanes (its Non-Motorized Routes over OpenStreetMap's tags, build-annarbor.py): a solid white
// line with a bike and an arrow every so often; buffered ones with a hatched buffer of two lines; protected ones the
// same with flex posts in the buffer, or a low curb (bike-routes.js); two-way ones with a dashed yellow centre;
// advisory ones dashed on both sides of a street with no centre line; and shared-lane arrows (a bike under two
// chevrons) in the travel lane every 50 m.

const WHITE = new THREE.Color(0xe6e2d6);
const YELLOW = new THREE.Color(0xe8ad22);
const GREEN = new THREE.Color(0x2f9e57); // Lamp: the bike lanes' green at conflict zones
// Lamp: metres between a strip's vertices along it, so it follows the ground (further apart on a phone, short of memory)
const STEP = TIER.name === 'phone' ? 10 : 6;
const WEATHER_EDGES = TIER.name === 'full' || TIER.name === 'light';
const HEIGHT = LIFT.paint; // above the asphalt (ground-lifts.js)
import { LIFT, ROAD_LAYER_PULL } from './ground-lifts.js';
import { TURN_LANES } from './turn-lanes-data.js';
import { ROUNDABOUTS } from './roundabout-data.js';
import { islandOf } from './roundabouts.js';
const PAINT_CELL_SIZE = 900;
const PAINT_CULL_DISTANCE = 1150;
const WIDEN_SPHERE_PAD = 16; // createRoadPaintMaterial widens thin distant strips up to 16x in screen space

// Each cell uses the same strip subdivision and dash phase, whether drawn as a fixed
// chunk or made on demand for a square of streamed ground.
class PaintCell {
  constructor() {
    this.position = [];
    this.side = [];
    this.paint = [];
    this.colors = [];
    this.index = [];
  }

  strip3D(ax, ay, az, bx, by, bz, w, col, period = 1, duty = 1, phase = 0, flow = 1, wEnd = w) {
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 0.05) return;
    const sx = ((az - bz) / len) * w * 0.5;
    const sz = ((bx - ax) / len) * w * 0.5;
    const end = phase + len * flow;
    // Keep the bends short for the bridge decks. The ground mesh can
    // split a strip even with zero drape tolerance. Carry half-width as
    // well as signed offset through those cuts, including the taper.
    const pieces = Math.max(1, Math.ceil(len / STEP));
    const { position, side, paint, colors, index } = this;
    const first = position.length / 3;
    for (let k = 0; k <= pieces; k++) {
      const t = k / pieces;
      const x = ax + (bx - ax) * t, y = ay + (by - ay) * t, z = az + (bz - az) * t, u = phase + (end - phase) * t;
      const f = w > 0 ? (w + (wEnd - w) * t) / w : 1;
      for (const s of [-1, 1]) {
        position.push(x + sx * f * s, y, z + sz * f * s);
        side.push(sx * f * s, sz * f * s);
        if (WEATHER_EDGES) side.push(w * f * 0.5);
        paint.push(u, period, duty);
        colors.push(col.r, col.g, col.b);
      }
    }
    for (let k = 0; k < pieces; k++) {
      const i = first + k * 2;
      index.push(i, i + 1, i + 3, i, i + 3, i + 2);
    }
  }

  geometry() {
    const vertCount = this.position.length / 3;
    const normal = new Float32Array(this.position.length);
    for (let i = 1; i < normal.length; i += 3) normal[i] = 1;

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    geometry.setAttribute('side', new THREE.Float32BufferAttribute(this.side, WEATHER_EDGES ? 3 : 2));
    geometry.setAttribute('paint', new THREE.Float32BufferAttribute(this.paint, 3));
    // where it lies on a brick or concrete street, its place across it (createRoadPaintMaterial, snow-cover.js)
    const frame = new Float32Array(vertCount * 4);
    for (let v = 0; v < vertCount; v++) frame.set(frameAt(this.position[v * 3], this.position[v * 3 + 2]), v * 4);
    geometry.setAttribute('roadFrame', new THREE.BufferAttribute(frame, 4));
    geometry.setIndex(
      vertCount <= 65535
        ? new THREE.Uint16BufferAttribute(this.index, 1)
        : new THREE.Uint32BufferAttribute(this.index, 1)
    );
    return geometry;
  }
}

// Spatial chunk builder shared by the town's street markings and perimeter highway markings (js/city-grid.js), so
// off-screen and distant (> 1.65 km) road paint is culled instead of transforming all 12.5 km of vertices every frame.
function createRoadPaintChunkBuilder(name, { cellSize = PAINT_CELL_SIZE, cullDistance = PAINT_CULL_DISTANCE } = {}) {
  const cells = new Map();

  function cellAt(mx, mz) {
    const key = (Math.floor(mx / cellSize) << 16) ^ (Math.floor(mz / cellSize) & 0xffff);
    let cell = cells.get(key);
    if (!cell) cells.set(key, (cell = new PaintCell()));
    return cell;
  }

  // (Lamp: wEnd, the width at b where it tapers: an arrowhead's sides)
  function strip3D(ax, ay, az, bx, by, bz, w, col, period = 1, duty = 1, phase = 0, flow = 1, wEnd = w) {
    const cell = cellAt((ax + bx) * 0.5, (az + bz) * 0.5);
    cell.strip3D(ax, ay, az, bx, by, bz, w, col, period, duty, phase, flow, wEnd);
  }

  function build() {
    const group = new THREE.Group();
    group.name = name;
    const material = createRoadPaintMaterial(WEATHER_EDGES);
    let first = null;

    for (const cell of cells.values()) {
      if (!cell.index.length) continue;
      const geometry = cell.geometry();
      geometry.computeBoundingSphere();
      if (geometry.boundingSphere) geometry.boundingSphere.radius += WIDEN_SPHERE_PAD;

      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = `${name}Chunk`;
      mesh.receiveShadow = true;
      mesh.renderOrder = -1; // under the other see-through ground effects (contact shadows, headlight beams)
      mesh.userData.cullDistance = cullDistance;
      if (first) mesh.userData.sharesPipelineWith = first;
      else first = mesh;
      group.add(mesh);
    }
    return group;
  }

  return { strip3D, build };
}

// On a phone, keep endpoints and expand them into painted strips near the
// player. Give each square every strip it touches. buildTiles keeps
// only triangles centred in that square, so a dash across a seam appears once
// with the same phase and width on both sides.
function streamedPaintBuilder(layers) {
  const cells = new Map();
  const colors = [];
  function strip3D(ax, _ay, az, bx, _by, bz, w, col, period, duty, phase, flow) {
    let color = colors.indexOf(col);
    if (color < 0) color = colors.push(col) - 1;
    const pad = w * 0.5 + 0.001; // include any edge rounded onto the seam by Float32
    const x0 = Math.floor((Math.min(ax, bx) - pad) / STREAM_TILE), x1 = Math.floor((Math.max(ax, bx) + pad) / STREAM_TILE);
    const z0 = Math.floor((Math.min(az, bz) - pad) / STREAM_TILE), z1 = Math.floor((Math.max(az, bz) + pad) / STREAM_TILE);
    for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) {
      const key = tileKeyOf(x * STREAM_TILE, z * STREAM_TILE);
      let lines = cells.get(key);
      if (!lines) cells.set(key, (lines = []));
      lines.push(ax, az, bx, bz, w, color, period, duty, phase, flow);
    }
  }
  function make(k) {
    const cell = new PaintCell(), a = cells.get(k);
    for (let i = 0; i < a.length; i += 10) {
      cell.strip3D(a[i], HEIGHT, a[i + 1], a[i + 2], HEIGHT, a[i + 3], a[i + 4], colors[a[i + 5]], a[i + 6], a[i + 7], a[i + 8], a[i + 9]);
    }
    return cell.index.length ? cell.geometry() : null;
  }
  function build() {
    for (const [k, lines] of cells) cells.set(k, Float64Array.from(lines));
    const squares = [...cells.keys()];
    const sourceBytes = squares.reduce((sum, key) => sum + cells.get(key).byteLength, 0);
    // A change in the painted lines or in the streets carrying slush invalidates the saved cuts.
    const palette = Float32Array.from(colors.flatMap(c => [c.r, c.g, c.b]));
    const stamp = fingerprint([Int32Array.from(squares), palette, ...cells.values(), ...paintFrameInputs()]);
    const layer = streamFromSquares('RoadMarkings', {
      name: 'RoadMarkings', key: `paint1.${STEP}.${HEIGHT}.${stamp}`, squares, make, sourceBytes, tolerance: 0,
      look: { material: createRoadPaintMaterial(WEATHER_EDGES), renderOrder: -1, boundsPad: WIDEN_SPHERE_PAD }
    });
    layers.push(layer);
    return layer.group;
  }
  return { strip3D, build };
}

// Lamp: the bike lane's bicycle and rider (as the MUTCD draws it, upright to the rider coming up to it: wheels across
// the lane, the rider's head ahead) and its arrow beyond, and the shared-lane marking's bicycle under two chevrons, as
// strips [u ahead, v to the right, u, v, width] in metres
function ring(cu, cv, r, w, n = 8) {
  const out = [];
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2, b = ((k + 1) / n) * Math.PI * 2;
    out.push([cu + Math.cos(a) * r, cv + Math.sin(a) * r, cu + Math.cos(b) * r, cv + Math.sin(b) * r, w]);
  }
  return out;
}
const BICYCLE = [
  ...ring(0, -0.5, 0.3, 0.08), ...ring(0, 0.5, 0.3, 0.08),
  [0, -0.5, 0, -0.05, 0.08], [0, -0.05, 0.45, -0.2, 0.08], [0.45, -0.2, 0.45, 0.35, 0.08], [0, -0.05, 0.45, 0.35, 0.08],
  [0.45, 0.35, 0, 0.5, 0.08], [0.45, 0.35, 0.6, 0.3, 0.08], // fork and bars
  [0.5, -0.2, 1.0, 0.05, 0.14], [1.0, 0.05, 0.6, 0.32, 0.08], [0.5, -0.2, 0, -0.05, 0.1], // body, arm, leg
  [1.12, 0.08, 1.34, 0.08, 0.22], // head
];
const BIKE = [...BICYCLE, [1.9, 0, 2.8, 0, 0.15], [3.15, 0, 2.75, -0.32, 0.15], [3.15, 0, 2.75, 0.32, 0.15]];
const SHARROW = [...BICYCLE,
  [1.7, -0.5, 2.15, 0, 0.22], [2.15, 0, 1.7, 0.5, 0.22], [2.3, -0.5, 2.75, 0, 0.22], [2.75, 0, 2.3, 0.5, 0.22]];

// Lamp: the freeways' overpasses (terrain.js, overpass-data.js) as pieces of their decks [deck, a, b] (a and b its
// points), and where a strip from (ax, az) to (bx, bz) runs along one up off the ground: its top there, or null. The
// road on an overpass is painted on its deck (not laid on the ground under it, across the road below), and the road
// under it runs on painted under it
// (in 50 m cells: { cells, near(ax, az, bx, bz) whether a strip's box meets any }, so the rest of the town's paint
// costs nothing)
const DECK_CELL = 50;
function overpassPieces() {
  const cells = new Map();
  for (const deck of bridgeDecks()) {
    // (and the streets' bridges over the river, kind 0: their lanes carry on across the deck as on the street)
    if (!deck.overpass && deck.kind !== 0) continue;
    for (let i = 0; i + 1 < deck.points.length; i++) {
      const piece = [deck, deck.points[i], deck.points[i + 1]], [, a, b] = piece, r = deck.half;
      for (let cx = Math.floor((Math.min(a[0], b[0]) - r) / DECK_CELL); cx <= Math.floor((Math.max(a[0], b[0]) + r) / DECK_CELL); cx++) {
        for (let cz = Math.floor((Math.min(a[1], b[1]) - r) / DECK_CELL); cz <= Math.floor((Math.max(a[1], b[1]) + r) / DECK_CELL); cz++) {
          const k = cx * 65536 + cz;
          if (!cells.has(k)) cells.set(k, []);
          cells.get(k).push(piece);
        }
      }
    }
  }
  const near = (ax, az, bx, bz) => {
    for (let cx = Math.floor(Math.min(ax, bx) / DECK_CELL); cx <= Math.floor(Math.max(ax, bx) / DECK_CELL); cx++) {
      for (let cz = Math.floor(Math.min(az, bz) / DECK_CELL); cz <= Math.floor(Math.max(az, bz) / DECK_CELL); cz++) if (cells.has(cx * 65536 + cz)) return true;
    }
    return false;
  };
  return { cells, near, size: cells.size };
}
function deckUnder(decks, x, z, dx, dz) {
  for (const [deck, a, b] of decks.cells.get(Math.floor(x / DECK_CELL) * 65536 + Math.floor(z / DECK_CELL)) || []) {
    const ex = b[0] - a[0], ez = b[1] - a[1], l2 = ex * ex + ez * ez || 1;
    const t = ((x - a[0]) * ex + (z - a[1]) * ez) / l2;
    if (t < 0 || t > 1) continue;
    if (Math.hypot(x - a[0] - ex * t, z - a[1] - ez * t) > deck.half) continue;
    // (across it, the road under it: even at a sharp angle, I-94 under E Ellsworth Rd at 25°)
    if (dx !== undefined && Math.abs(dx * ex + dz * ez) / Math.sqrt(l2) < 0.96) continue;
    // Match the actual asphalt pieces, including the last one over
    // the bank where the centre is dry before the outer lanes are.
    const ya = streetDeckY(deck, a), yb = streetDeckY(deck, b);
    if (!a[4] && !b[4] && Math.max(ya - a[7], yb - b[7]) <= .1) continue;
    return ya + (yb - ya) * t;
  }
  return null;
}

// Lamp: the lane-use arrows and BUS painted as real road markings, crisp, from pictures on one canvas: a cell for
// each arrow (left, ahead, right and their pairs; drawn elongated, 4.2 m along the lane and 2.4 m across, a 36 cm
// shaft, a smooth bend into a turn, a pointed head) and one for BUS, read from behind. Each is laid on a small grid, all
// one mesh. `spots`: [x, z, along x, along z, picture], from the picture's near end
const MARK_W = 256, MARK_H = 512, ARROW_L = 4.2, ARROW_W = 2.4, WORD_L = 2.65, WORD_W = 1.94;
function laneMarkCanvas() {
  const c = document.createElement('canvas');
  c.width = MARK_W * 8; c.height = MARK_H;
  const ctx = c.getContext('2d');
  ctx.fillStyle = ctx.strokeStyle = '#ece8dc';
  const px = MARK_W / ARROW_W, py = MARK_H / ARROW_L; // pixels a metre across, along
  for (let code = 1; code < 8; code++) {
    const x0 = code * MARK_W, cx = x0 + MARK_W / 2, sw = 0.36 * px, yOf = (u) => MARK_H - u * py; // u: metres from the near end
    const ahead = code & 2, turns = [code & 1 ? -1 : 0, code & 4 ? 1 : 0].filter(Boolean);
    ctx.lineWidth = sw;
    ctx.lineCap = 'butt';
    // the shaft, up to the ahead head or the bend
    const top = ahead ? 2.85 : turns.length ? 2.2 : 2.85;
    ctx.beginPath(); ctx.moveTo(cx, yOf(0)); ctx.lineTo(cx, yOf(top)); ctx.stroke();
    if (ahead) {
      ctx.beginPath(); ctx.moveTo(cx - 0.55 * px, yOf(2.8)); ctx.lineTo(cx + 0.55 * px, yOf(2.8)); ctx.lineTo(cx, yOf(4.15)); ctx.closePath(); ctx.fill();
    }
    for (const sg of turns) {
      // off the shaft lower down where it goes ahead too, in a quarter bend 0.55 m across into a head pointing across
      const u0 = ahead ? 1.2 : 2.2, rv = 0.42 * px, ru = 0.8 * py;
      ctx.beginPath();
      ctx.moveTo(cx, yOf(u0));
      ctx.ellipse(cx + sg * rv, yOf(u0), rv, ru, 0, sg < 0 ? 0 : Math.PI, sg < 0 ? -Math.PI / 2 : -Math.PI / 2, sg < 0);
      ctx.stroke();
      const hy = yOf(u0 + 0.8), hx = cx + sg * rv;
      ctx.beginPath();
      ctx.moveTo(hx, hy - 0.5 * py); ctx.lineTo(hx, hy + 0.5 * py); ctx.lineTo(hx + sg * 0.55 * px, hy); ctx.closePath(); ctx.fill(); // (its tip 25 px inside the cell's edge)
    }
  }
  // Cell zero is free. The stamped bus bays use it on the same draw.
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '900 120px "Arial Narrow", Arial, Helvetica, sans-serif';
  ctx.translate(MARK_W / 2, MARK_H / 2);
  ctx.scale(1, 5.2);
  ctx.fillText('BUS', 0, 4, MARK_W - 40);
  ctx.restore();
  return c;
}
function laneWords(spots) {
  const tex = uploadOnce(new THREE.CanvasTexture(phoneCanvas(laneMarkCanvas()))); // (half its size on a phone)
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const mat = drawOver(new THREE.MeshStandardNodeMaterial({ map: tex, alphaTest: 0.5, roughness: 0.7, side: THREE.DoubleSide }), ROAD_LAYER_PULL.paint);
  if (!MOBILE) return laneWordMesh(spots, mat);
  // Keep the draped arrows and lettering, but cull distant streets independently.
  const cells = new Map(), group = new THREE.Group();
  for (const spot of spots) {
    const key = Math.floor(spot[0] / 400) * 100000 + Math.floor(spot[1] / 400);
    let cell = cells.get(key);
    if (!cell) cells.set(key, cell = []);
    cell.push(spot);
  }
  for (const cell of cells.values()) group.add(laneWordMesh(cell, mat));
  return group;
}
function laneWordMesh(spots, mat) {
  const NU = 8, NV = 4;
  const pos = [], uv = [], idx = [];
  for (const [x0, z0, dx, dz, pic] of spots) {
    const L = pic ? ARROW_L : WORD_L, Wd = pic ? ARROW_W : WORD_W;
    const rx = -dz, rz = dx, base = pos.length / 3;
    for (let i = 0; i <= NU; i++) {
      for (let j = 0; j <= NV; j++) {
        const u = (L * i) / NU, v = Wd * (j / NV - 0.5);
        const x = x0 + dx * u + rx * v, z = z0 + dz * u + rz * v;
        pos.push(x, groundHeight(x, z) + HEIGHT + 0.004, z);
        uv.push((pic + 0.03 + (0.94 * j) / NV) / 8, i / NU); // (inset: the next picture never bleeds in as it blurs with distance)
      }
    }
    for (let i = 0; i < NU; i++) {
      for (let j = 0; j < NV; j++) {
        const a = base + i * (NV + 1) + j, b = a + NV + 1;
        idx.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  // (over the asphalt and any paving on it, as the lines are: ROAD_LAYER_PULL)
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'RoadLaneMarks';
  mesh.receiveShadow = true;
  mesh.userData.terrain = 'set';
  mesh.userData.cullDistance = MOBILE ? 850 : 220;
  return mesh;
}

// Lamp: the crosswalks of buildRoadPaint ({ e, s, o0, o1, mapped, end }), settled before they're painted: none on a
// roundabout's apron, and no two painted over each other.
// - One that reaches onto a roundabout's island (its truck apron and a little more) slides back along its street,
//   away from the ring, until all of it, both its ends and its bars' width, is clear; one that can't goes.
// - Two nearly in line (within 25°: a divided road's two roadways drawn as two streets, two of the map's points a
//   step apart on one crossing) are one crosswalk: the first keeps its place and reaches across both.
// - Two that cross at an angle (the legs of a junction too tight for both, a fan of them at a corner) are both kept,
//   the second cut back at the end where it runs into the first, so each keeps its landing on its own curb; one
//   that would lose most of itself to that goes.
// The first is the one a painted crossing on the map put there, then the one across the wider street.
const WALK_W = CROSSWALK - 0.3;
const APRON_CLEAR = 0.5;
function walkCorners(w) {
  const { e, s, o0, o1 } = w;
  const P = (ds, o) => [e.sx + e.dx * (s + ds) + e.rx * o, e.sz + e.dz * (s + ds) + e.rz * o];
  return [P(-WALK_W / 2, o0), P(-WALK_W / 2, o1), P(WALK_W / 2, o1), P(WALK_W / 2, o0)];
}
function polyArea(p) {
  let a = 0;
  for (let i = 0; i < p.length; i++) { const q = p[(i + p.length - 1) % p.length]; a += q[0] * p[i][1] - p[i][0] * q[1]; }
  return a / 2;
}
// the area two convex quadrilaterals share (Sutherland-Hodgman)
function overlapArea(a, b) {
  if (polyArea(b) < 0) b = [...b].reverse();
  let out = polyArea(a) < 0 ? [...a].reverse() : a;
  for (let i = 0; i < b.length && out.length; i++) {
    const A = b[(i + b.length - 1) % b.length], B = b[i];
    const side = (p) => (B[0] - A[0]) * (p[1] - A[1]) - (B[1] - A[1]) * (p[0] - A[0]);
    const inp = out;
    out = [];
    for (let j = 0; j < inp.length; j++) {
      const p = inp[(j + inp.length - 1) % inp.length], q = inp[j], sp = side(p), sq = side(q);
      if (sq >= 0) {
        if (sp < 0) { const t = sp / (sp - sq); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
        out.push(q);
      } else if (sp >= 0) { const t = sp / (sp - sq); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
    }
  }
  return out.length > 2 ? Math.abs(polyArea(out)) : 0;
}
// how far a quadrilateral is from a point (0 inside it)
function distanceTo(p, x, z) {
  let d = Infinity, inside = true;
  const turn = Math.sign(polyArea(p));
  for (let i = 0; i < p.length; i++) {
    const [ax, az] = p[(i + p.length - 1) % p.length], [bx, bz] = p[i];
    const L2 = (bx - ax) ** 2 + (bz - az) ** 2;
    const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / L2));
    d = Math.min(d, Math.hypot(ax + (bx - ax) * t - x, az + (bz - az) * t - z));
    if (((bx - ax) * (z - az) - (bz - az) * (x - ax)) * turn < 0) inside = false;
  }
  return inside ? 0 : d;
}
function settleCrosswalks(walks, islandsNear) {
  // how far into the nearest island's apron (and its margin) w reaches, 0 if it's clear
  const intrusion = (w) => {
    const p = walkCorners(w);
    const cx = (p[0][0] + p[2][0]) / 2, cz = (p[0][1] + p[2][1]) / 2;
    let worst = 0;
    for (const o of islandsNear(cx, cz, Math.abs(w.o1 - w.o0) / 2 + 4)) worst = Math.max(worst, o.apron + APRON_CLEAR - distanceTo(p, o.x, o.z));
    return worst;
  };
  const clear = [];
  for (const w of walks) {
    if (intrusion(w) > 0) {
      // back along the street away from the ring: an intersection's from its end, one mid-block from the island
      const p = walkCorners(w), cx = (p[0][0] + p[2][0]) / 2, cz = (p[0][1] + p[2][1]) / 2;
      const o = islandsNear(cx, cz, Math.abs(w.o1 - w.o0) / 2 + 4)[0];
      const away = w.end === 0 ? 1 : w.end === 1 ? -1 : -Math.sign((o.x - cx) * w.e.dx + (o.z - cz) * w.e.dz) || 1;
      const s0 = w.s, lo = CROSSWALK / 2, hi = w.e.len - CROSSWALK / 2;
      let moved = false;
      for (let d = 0.25; d <= 12; d += 0.25) {
        w.s = s0 + away * d;
        if (w.s < Math.min(lo, s0) || w.s > Math.max(hi, s0)) break;
        if (intrusion(w) <= 0) { moved = true; break; }
      }
      if (!moved) continue;
    }
    clear.push(w);
  }
  // one approach to a roundabout has one crosswalk: two nearly in line and a few metres apart there (a divided
  // approach's two halves, whose stop lines are at different places, the map's crossing a car's length up it) are
  // one, the one further from the ring, reaching across the other's curbs too
  const centre = (w) => { const p = walkCorners(w); return [(p[0][0] + p[2][0]) / 2, (p[0][1] + p[2][1]) / 2]; };
  for (const w of clear) {
    const [wx, wz] = centre(w);
    const o = islandsNear(wx, wz, 20)[0];
    if (!o) continue;
    for (const k of clear) {
      if (k === w || k.gone || w.gone || Math.abs(w.e.rx * k.e.rx + w.e.rz * k.e.rz) < Math.cos(25 * Math.PI / 180)) continue;
      const [kx, kz] = centre(k);
      if (Math.abs((wx - kx) * k.e.dx + (wz - kz) * k.e.dz) > 8) continue;
      const lateral = (q, s0, oo) => (q.e.sx + q.e.dx * s0 + q.e.rx * oo - k.e.sx) * k.e.rx + (q.e.sz + q.e.dz * s0 + q.e.rz * oo - k.e.sz) * k.e.rz;
      const a = [lateral(w, w.s, w.o0), lateral(w, w.s, w.o1)].sort((p, q) => p - q);
      if (Math.min(a[1], k.o1) - Math.max(a[0], k.o0) < 2) continue;
      const [near, far] = Math.hypot(wx - o.x, wz - o.z) < Math.hypot(kx - o.x, kz - o.z) ? [w, k] : [k, w];
      near.gone = true;
      const [fx, fz] = centre(far);
      const side = (q, oo) => (q.e.sx + q.e.dx * q.s + q.e.rx * oo - fx) * far.e.rx + (q.e.sz + q.e.dz * q.s + q.e.rz * oo - fz) * far.e.rz;
      const fo = (far.e.sx + far.e.dx * far.s - fx) * far.e.rx + (far.e.sz + far.e.dz * far.s - fz) * far.e.rz; // (0: far's own line)
      const b = [side(near, near.o0) - fo, side(near, near.o1) - fo];
      const o0 = far.o0, o1 = far.o1;
      far.o0 = Math.max(o0 - 3, Math.min(o0, ...b));
      far.o1 = Math.min(o1 + 3, Math.max(o1, ...b));
      if (intrusion(far) > 0) { far.o0 = o0; far.o1 = o1; }
    }
  }
  for (let i = clear.length - 1; i >= 0; i--) if (clear[i].gone) clear.splice(i, 1);
  clear.sort((a, b) => (b.mapped - a.mapped) || (b.o1 - b.o0) - (a.o1 - a.o0));
  // There are over a million pairs citywide, almost all on different
  // blocks. Cache each footprint and only clip polygons that can touch.
  // A merge or trim below changes the footprint for subsequent pairs.
  function footprint(walk) {
    const corners = walkCorners(walk);
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const [x, z] of corners) {
      x0 = Math.min(x0, x); x1 = Math.max(x1, x);
      z0 = Math.min(z0, z); z1 = Math.max(z1, z);
    }
    return { walk, corners, x0, x1, z0, z1 };
  }
  const kept = [];
  for (const w of clear) {
    let keep = true, box = footprint(w);
    for (let i = 0; i < kept.length; i++) {
      const other = kept[i];
      if (box.x0 >= other.x1 || box.x1 <= other.x0 || box.z0 >= other.z1 || box.z1 <= other.z0) continue;
      if (overlapArea(box.corners, other.corners) < 0.05) continue;
      const k = other.walk;
      const cos = Math.abs(w.e.rx * k.e.rx + w.e.rz * k.e.rz);
      if (cos > Math.cos(25 * Math.PI / 180)) {
        // in line: k reaches across w's curbs too (by no more than 3 m a side, and not onto an island)
        const lateral = (o) => (w.e.sx + w.e.dx * w.s + w.e.rx * o - k.e.sx) * k.e.rx + (w.e.sz + w.e.dz * w.s + w.e.rz * o - k.e.sz) * k.e.rz;
        const a = lateral(w.o0), b = lateral(w.o1), o0 = k.o0, o1 = k.o1;
        k.o0 = Math.max(o0 - 3, Math.min(o0, a, b));
        k.o1 = Math.min(o1 + 3, Math.max(o1, a, b));
        if (intrusion(k) > 0) { k.o0 = o0; k.o1 = o1; }
        else kept[i] = footprint(k);
        keep = false;
        break;
      }
      // across: w cut back from whichever end runs into k, the least that clears it
      const len = w.o1 - w.o0;
      let best = null;
      for (const side of [0, 1]) {
        const t = { ...w };
        for (let cut = 0.25; cut < len; cut += 0.25) {
          if (side) t.o1 = w.o1 - cut; else t.o0 = w.o0 + cut;
          if (overlapArea(walkCorners(t), other.corners) < 0.05) { if (!best || cut < best.cut) best = { cut, o0: t.o0, o1: t.o1 }; break; }
        }
      }
      if (!best || best.cut > len * 0.6 || len - best.cut < 2.5) { keep = false; break; }
      w.o0 = best.o0;
      w.o1 = best.o1;
      box = footprint(w);
    }
    if (keep) kept.push(box);
  }
  return kept.map(b => b.walk);
}

function buildRoadPaint(scene, network, sharedBuilder = null, humps = null, layers = null) {
  const builder = sharedBuilder || (layers ? streamedPaintBuilder(layers) : createRoadPaintChunkBuilder('RoadMarkings'));
  const mirror = TIER.ao && !sharedBuilder ? reflectedPaint() : null;
  const lines = [];
  const bends = new Map();
  // Lamp: the paint on the overpasses' decks, at their height (not laid on the ground: terrain.js setOnTerrain)
  const decks = sharedBuilder ? null : overpassPieces();
  const deckBuilder = decks?.size ? createRoadPaintChunkBuilder('RoadMarkingsOnDecks') : null;
  const DECK_STEP = 2;

  // Flat strip w wide from a to b, with a dash pattern (period, duty cycle) running along it
  function strip(ax, az, bx, bz, w, col, period = 1, duty = 1, phase = 0, flow = 1) {
    if (mirror && col !== GREEN) mirror.add(ax, az, bx, bz, w, col === YELLOW, period, duty, phase, flow);
    // (Lamp) where it runs along an overpass up off the ground, in short pieces on its deck
    if (deckBuilder && decks.near(ax, az, bx, bz)) {
      const len = Math.hypot(bx - ax, bz - az);
      if (len > 0.05) {
        const ux = (bx - ax) / len, uz = (bz - az) / len, n = Math.max(1, Math.ceil(len / DECK_STEP));
        const P = (k) => [ax + (bx - ax) * k / n, az + (bz - az) * k / n];
        const on = [];
        for (let k = 0; k < n; k++) { const [x, z] = P(k + 0.5); on.push(deckUnder(decks, x, z, ux, uz) !== null); }
        if (on.some(Boolean)) {
          for (let k0 = 0; k0 < n;) {
            let k1 = k0 + 1;
            while (k1 < n && on[k1] === on[k0]) k1++;
            const [x0, z0] = P(k0), [x1, z1] = P(k1), ph = phase + (len * k0 / n) * flow;
            if (!on[k0]) builder.strip3D(x0, HEIGHT, z0, x1, HEIGHT, z1, w, col, period, duty, ph, flow);
            else {
              for (let k = k0; k < k1; k++) {
                const [xa, za] = P(k), [xb, zb] = P(k + 1);
                const ya = deckUnder(decks, xa, za, ux, uz) ?? deckUnder(decks, (xa + xb) / 2, (za + zb) / 2, ux, uz);
                const yb = deckUnder(decks, xb, zb, ux, uz) ?? ya;
                deckBuilder.strip3D(xa, ya + HEIGHT, za, xb, yb + HEIGHT, zb, w, col, period, duty, phase + (len * k / n) * flow, flow);
              }
            }
            k0 = k1;
          }
          return;
        }
      }
    }
    builder.strip3D(ax, HEIGHT, az, bx, HEIGHT, bz, w, col, period, duty, phase, flow);
  }

  // Edges run between stop lines; s is measured from the start one and o to the right of the centre line
  const at = (e, s, o) => [e.sx + e.dx * s + e.rx * o, e.sz + e.dz * s + e.rz * o];
  const along = (e, o, w, col, period = 1, duty = 1, kind = null) => {
    const start = (e.sx - e.x0) * e.dx + (e.sz - e.z0) * e.dz;
    const ends = [at(e, e.from.shape ? -start : 0.9, o), at(e, e.to.shape ? e.span - start : e.len - 0.9, o)];
    lines.push({ e, o, w, col, period, duty, ends, joins: [], kind });
  };
  const across = (e, s, o0, o1, w, col, period, duty) => strip(...at(e, s, o0), ...at(e, s, o1), w, col, period, duty);
  const clearCentre = (e, o) => {
    if (!network.isRoadClear) return false;
    const steps = Math.max(1, Math.ceil((e.len - 1.8) / 2.5));
    for (let i = 0; i <= steps; i++) {
      const s = 0.9 + (e.len - 1.8) * i / steps;
      for (const offset of [o - 0.12, o + 0.12]) if (!network.isRoadClear(...at(e, s, offset), 0.15)) return false;
    }
    return true;
  };

  // Lamp: OpenStreetMap's crossings ([x, z, marked: 0 no, 1 yes, 2 not said]) in 20 m cells
  const CELL = 20;
  const crossingCells = new Map();
  {
    const list = (GEO.controls && GEO.controls.crossings) || [];
    for (let i = 0; i + 2 < list.length; i += 3) {
      const key = Math.floor(list[i] / CELL) + ',' + Math.floor(list[i + 1] / CELL);
      if (!crossingCells.has(key)) crossingCells.set(key, []);
      crossingCells.get(key).push({ x: list[i], z: list[i + 1], marked: list[i + 2], used: false });
    }
  }
  const crossingsNear = (x, z, r) => {
    const out = [];
    for (let i = Math.floor((x - r) / CELL); i <= Math.floor((x + r) / CELL); i++) {
      for (let j = Math.floor((z - r) / CELL); j <= Math.floor((z + r) / CELL); j++) {
        for (const c of crossingCells.get(i + ',' + j) || []) if (Math.hypot(c.x - x, c.z - z) < r) out.push(c);
      }
    }
    return out;
  };
  // Lamp: the paint's streets are a snapshot taken before the network's lights and signs were placed (road-network.js,
  // its step 10), so what makes traffic stop is read from the finished network's junction at the same place: whether
  // it's signalised, and which approaches to it have a stop sign
  const placeKey = (x, z) => Math.round(x * 4) + ',' + Math.round(z * 4);
  const liveNodes = new Map();
  for (const n of network.nodes || []) liveNodes.set(placeKey(n.x, n.z), n);
  const liveNode = (node) => liveNodes.get(placeKey(node.x, node.z)) || null;
  const signalled = (node) => !!(node.signal || liveNode(node)?.signal);
  // whether traffic coming along f stops at its end: a light there, or a stop sign on the approach from f's way
  const stopsAt = (f) => {
    const n = liveNode(f.to);
    if (!n) return false;
    if (n.signal) return true;
    return (n.in || []).some((e) => e.control === 'stop' && e.dx * f.dx + e.dz * f.dz > 0.9);
  };

  // Lamp: the crosswalks are gathered first ({ e, s, o0, o1, mapped }: across e at s, from o0 to o1 to the right of
  // its centre line, and whether a painted crossing on the map is what put it there) and painted once they're settled
  // with each other and with the roundabouts' islands (settleCrosswalks, below)
  const walks = [];
  const ends = []; // the intersections' ends that might have one: { e, s, node, near: the map's crossings by it, mine }
  // Lamp: at a roundabout a crossing is set back from the ring, a car's length or so up its approach, where the
  // map has it (Nixon at Meade, at Traver): one mapped more than 4 m back from where the approach's crosswalk would be,
  // and where one between junctions could be painted, is left to be painted there (mid-block, below), not pulled
  // forward onto the ring
  const setBack = (e, s, node, c) => {
    if (!islandsNear(node.x, node.z, 6).length || e.len < CROSSWALK * 2 + 4) return false;
    const sc = (c.x - e.sx) * e.dx + (c.z - e.sz) * e.dz, oc = (c.x - e.sx) * e.rx + (c.z - e.sz) * e.rz;
    return Math.abs(sc - s) > 4 && sc >= CROSSWALK + 2 && sc <= e.len - CROSSWALK - 2 && Math.abs(oc) <= e.half + 1;
  };
  const endCandidate = (e, s, node) => {
    const [x, z] = at(e, s, 0);
    const near = crossingsNear(x, z, e.half + 5).filter((c) => !setBack(e, s, node, c));
    for (const c of near) c.used = true;
    ends.push({ e, s, node, near, mine: [] });
  };
  // Lamp: a roundabout's ring is no place for a crosswalk: an edge both of whose junctions are on the ring (Traver
  // Blvd's chords round Nixon's island) gets none, its crossings are its approaches'
  const islands = [];
  for (let i = 0; i < ROUNDABOUTS.length; i += 3) islands.push({ x: ROUNDABOUTS[i], z: ROUNDABOUTS[i + 1], r: ROUNDABOUTS[i + 2], apron: islandOf(ROUNDABOUTS[i + 2]).apron });
  const islandsNear = (x, z, d) => islands.filter((o) => Math.hypot(o.x - x, o.z - z) < o.r + d);
  const onRing = (e) => islandsNear(e.from.x, e.from.z, 4).some((o) => Math.hypot(o.x - e.to.x, o.z - e.to.z) < o.r + 4);

  // The one or two directed edges of each road between a pair of intersections
  const roads = new Map();
  for (const e of network.paintEdges || network.edges) {
    const key = Math.min(e.from.id, e.to.id) * 65536 + Math.max(e.from.id, e.to.id);
    if (roads.has(key)) roads.get(key).push(e);
    else roads.set(key, [e]);
  }
  for (const [e, back] of roads.values()) {
    const firstLine = lines.length;
    // Lanes of both directions, measured to the right of e, left to right
    const lanes = e.lanes.map((o) => ({ o, dir: 1 }));
    if (back) for (const o of back.lanes) lanes.push({ o: -o, dir: -1 });
    lanes.sort((p, q) => p.o - q.o);

    // Dashed white between lanes going the same way, double yellow between opposing ones
    // (nothing across a median or a lane closed off by an obstacle). Lamp: a residential street (class 4) or one marked
    // without lines (6) has no centre line, a street with a centre turn lane its solid and dashed yellow either side
    const lined = ((e.cls ?? 4) <= 3 || e.cls === 5 || lanes.length > 2) && !(e.bk & 128);
    for (let k = 0; k + 1 < lanes.length; k++) {
      const p = lanes[k];
      const q = lanes[k + 1];
      const mid = (p.o + q.o) / 2;
      if (p.dir !== q.dir && e.turn && q.o - p.o > 4.5 && q.o - p.o < 9 && clearCentre(e, mid)) {
        for (const sgn of [-1, 1]) {
          along(e, mid + sgn * 1.65, 0.12, YELLOW, 1, 1, { turn: sgn });
          along(e, mid + sgn * 1.4, 0.12, YELLOW, 6, 0.5, { turn: sgn, dashed: true });
        }
        continue;
      }
      if (q.o - p.o > 4.5 && (p.dir === q.dir || !clearCentre(e, mid))) continue;
      if (p.dir === q.dir) {
        if (e.cls !== 6) along(e, mid, 0.13, WHITE, 12, 0.25);
      } else if (lined) {
        along(e, mid - 0.12, 0.11, YELLOW, 1, 1, { centre: -1 });
        along(e, mid + 0.12, 0.11, YELLOW, 1, 1, { centre: 1 });
      }
    }

    // Lamp: a one-way main street's left edge, solid yellow
    if (!back && lanes.length >= 2 && (e.cls ?? 4) <= 3 && !e.divided && !e.freeway) along(e, lanes[0].o - 1.75, 0.12, YELLOW);
    // Lamp: a freeway's carriageway and its ramps, edge lines both sides: solid yellow on the left (the median's side),
    // solid white on the right (the shoulder's), the dashed white lane lines between
    if (e.freeway && !back && lanes.length) {
      along(e, lanes[0].o - 1.75, 0.15, YELLOW, 1, 1, { edge: -1 });
      along(e, lanes[lanes.length - 1].o + 1.75, 0.15, WHITE, 1, 1, { edge: 1 });
    }

    // Lamp: a picture painted on the street at e's s, o, facing f (1 along e, -1 against it), from strips given in
    // metres as [u ahead, v to the right, u, v, width]
    const picture = (s, o, f, parts) => {
      for (const [u0, v0, u1, v1, w] of parts) strip(...at(e, s + f * u0, o + f * v0), ...at(e, s + f * u1, o + f * v1), w, WHITE);
    };
    // pictures every `every` m along e (from 10 m in), where the edge is long enough to hold one clear of its ends
    const pictures = (o, f, every, parts) => {
      if (e.len < 22) return;
      const n = Math.max(1, Math.floor((e.len - 20) / every) + 1);
      const gap = n > 1 ? (e.len - 20) / (n - 1) : 0;
      for (let k = 0; k < n; k++) {
        const s = n > 1 ? 10 + gap * k : e.len / 2;
        picture(f > 0 ? s - 1.6 : s + 1.6, o, f, parts);
      }
    };

    // Lamp: bike lanes along the curb (offsets in e's frame), `width` the lane and any buffer, `bk` its kind:
    // a solid white line on the traffic side; a buffer's second line and hatching (16, 32), or a curb's line (64);
    // a two-way lane's dashed yellow centre (512); and the bike and arrow in each direction it's ridden
    // Lamp: and, as Ann Arbor paints them, the lane green for its last and first 15 m at a traffic light, where
    // turning cars cross it (Dexter at Maple, Miller, S Industrial), the bike and arrow white on the green
    const bikeLane = (curb, width, bk, f) => {
      const sgn = Math.sign(curb);
      const lane = bk & 512 ? 3 : 1.7;
      const inner = curb - sgn * lane;
      const G = Math.min(15, e.len / 2 - 1);
      if (G > 4) {
        const mid = curb - sgn * lane / 2;
        if (!e.from.shape && signalled(e.from)) strip(...at(e, 0.2, mid), ...at(e, G, mid), lane - 0.2, GREEN);
        if (!e.to.shape && signalled(e.to)) strip(...at(e, e.len - G, mid), ...at(e, e.len - 0.2, mid), lane - 0.2, GREEN);
      }
      // Only a plain lane continues around a widening. Buffered lanes
      // have separate boundaries and hatching, and parking can end here.
      const plain = lane === 1.7 && width <= lane + 0.3 && !(sgn > 0 ? pR : pL);
      along(e, inner, 0.15, WHITE, 1, 1, plain ? { bike: sgn } : null);
      if (width > lane + 0.3) {
        const outer = curb - sgn * width;
        along(e, outer, 0.15, WHITE);
        if (bk & 48) { // 45° hatching every 3 m, between the two lines
          const B = width - lane;
          for (let s = 3; s + B < e.len - 2; s += 3) strip(...at(e, s, inner - sgn * 0.08), ...at(e, s + B, outer + sgn * 0.08), 0.12, WHITE);
        }
      }
      if (bk & 512) {
        along(e, curb - sgn * lane / 2, 0.1, YELLOW, 6, 0.5);
        pictures(curb - sgn * lane * 0.25, f, 130, BIKE);
        pictures(curb - sgn * lane * 0.75, -f, 130, BIKE);
      } else pictures(curb - sgn * lane / 2, f, 130, BIKE);
    };
    // (not on a divided road's two halves, whose half-width spans both: their curbs aren't known here)
    // Lamp: a parking lane along each curb (curb-parking.js) ends in a solid white line, any bike lane beside it
    const pR = e.divided ? 0 : e.parkR || 0, pL = e.divided ? 0 : e.parkL || 0;
    // (a residential street's unmarked curbside parking has no line: curb-parking.js `marked`)
    if (pR && e.parkMarked !== false) along(e, e.half - pR, 0.12, WHITE);
    if (pL && e.parkMarked !== false) along(e, -e.half + pL, 0.12, WHITE);
    const bk = e.bk || 0;
    if (!e.divided) {
      if (bk & 128) { // advisory lanes: dashed, inside the street's width, either side
        for (const sgn of [1, -1]) {
          const curb = sgn > 0 ? e.half - pR : -e.half + pL;
          if (e.half - pR - pL < 4.5) continue;
          along(e, curb - sgn * 1.5, 0.15, WHITE, 6, 0.5);
          pictures(curb - sgn * 0.8, back ? sgn : 1, 130, BIKE);
        }
      }
      if (e.bikeR) bikeLane(e.half - pR, e.bikeR, bk, 1);
      if (!back && e.bikeL) bikeLane(-e.half + pL, e.bikeL, bk, 1);
      if (back && back.bikeR) bikeLane(-e.half + pL, back.bikeR, back.bk || 0, -1);
      // shared-lane arrows in the outermost travel lane, a little toward the curb: Lamp: as the MUTCD places them, one
      // just past the intersection the rider comes from and then every 75 m (250 ft), none in the last 25 m before
      // the next, so a street's approach to a corner is bare (E Washington at Fourth, Fourth at Ann), not one at
      // each end of every block
      const sharrows = (o, f) => {
        if (e.len < 30) return;
        for (let d = 12; d <= e.len - 25 || d === 12; d += 75) picture(f > 0 ? d - 1.6 : e.len - d + 1.6, o, f, SHARROW);
      };
      const rightLane = (f) => f.lanes.length ? f.lanes[f.lanes.length - 1] : null;
      if (e.share && rightLane(e) != null) sharrows(Math.min(rightLane(e) + 0.3, e.half - pR - 1.2), 1);
      if (!back && e.shareL && e.lanes.length) sharrows(Math.max(e.lanes[0] - 0.3, -e.half + pL + 1.2), 1);
      if (back && back.share && rightLane(back) != null) sharrows(-Math.min(rightLane(back) + 0.3, back.half - pL - 1.2), -1);
    }

    // Stop bars across the lanes arriving at each stop line, from the centre line (or median) to the curb, only where
    // traffic is made to stop: at a light or a stop sign (none at a through street's side streets, nor where a street
    // merely bends: a shape node of the centreline streets)
    for (const f of back ? [e, back] : [e]) {
      if (f.to.shape || !stopsAt(f) || f.cls === 0) continue;
      const left = back ? Math.max(0, f.lanes[0] - 1.8) : -f.half;
      across(f, f.len - 0.35, left + 0.1, f.half - 0.1, 0.45, WHITE);
    }

    // Continental crosswalks curb to curb, between the stop lines and the intersections at both ends (which of them
    // are painted is settled below, once every end's been seen)
    if (e.cls !== 0 && !onRing(e)) {
      if (!e.from.shape) endCandidate(e, -CROSSWALK / 2, e.from);
      if (!e.to.shape) endCandidate(e, e.len + CROSSWALK / 2, e.to);
    }

    for (const [end, node] of [[0, e.from], [1, e.to]]) {
      if (!node.shape) continue;
      if (!bends.has(node.id)) bends.set(node.id, []);
      bends.get(node.id).push({ e, end, lines: lines.slice(firstLine) });
    }
  }

  const arrowSpots = []; // [x, z, heading x, heading z, picture: turn bits or zero for BUS]
  // Lamp: lane-use arrows on the approaches OpenStreetMap gives turn lanes (turn-lanes-data.js): one in each lane 8 m
  // before the stop line and, on a long approach, another 30 m back, where the map's lanes and the street's agree in
  // number: left, through and right arrows and their pairs (State at Huron, Scio Church at Main)
  {
    const arrowCells = new Map();
    for (const a of TURN_LANES) {
      const k = Math.floor(a[0] / 40) + ',' + Math.floor(a[1] / 40);
      if (!arrowCells.has(k)) arrowCells.set(k, []);
      arrowCells.get(k).push(a);
    }
    const TAIL = -2.6; // (an arrow's near end, back from its spot)
    let painted = 0, unmatched = 0;
    for (const f of network.paintEdges || network.edges) {
      if (f.to.shape || f.cls === 0 || f.len < 14 || !f.lanes.length) continue;
      const ex = f.sx + f.dx * f.len, ez = f.sz + f.dz * f.len;
      let best = null, bestD = 22;
      for (let i = Math.floor((ex - 22) / 40); i <= Math.floor((ex + 22) / 40); i++) {
        for (let j = Math.floor((ez - 22) / 40); j <= Math.floor((ez + 22) / 40); j++) {
          for (const a of arrowCells.get(i + ',' + j) || []) {
            const d = Math.hypot(a[0] - ex, a[1] - ez);
            if (d < bestD && a[2] * f.dx + a[3] * f.dz > 0.9) { best = a; bestD = d; }
          }
        }
      }
      if (!best) continue;
      // the map's lanes onto the street's: the same number, or one more where the map's leftmost is a left-turn lane
      // (into the street's centre turn lane, where it has one: S Main, Stadium; else left out) or its rightmost a
      // right-turn lane (left out)
      let codes = best.slice(4);
      const lanes = [...f.lanes].sort((p, q) => p - q);
      if (codes.length === lanes.length + 1 && codes[0] === 1) {
        codes = codes.slice(1);
        if (f.turn) { lanes.unshift(0); codes.unshift(1); }
      } else if (codes.length === lanes.length + 1 && codes[codes.length - 1] === 4) codes = codes.slice(0, -1);
      if (codes.length !== lanes.length) { unmatched++; continue; }
      for (const s of f.len > 60 ? [f.len - 12, f.len - 42] : [f.len - 12]) {
        lanes.forEach((o, k) => {
          const c = codes[k];
          if (c & 7) arrowSpots.push([...at(f, s + TAIL, o), f.dx, f.dz, c & 7]);
        });
      }
      painted++;
    }
    console.info(`[road paint] lane-use arrows on ${painted} approaches (${unmatched} tagged ones whose lanes don't match the street's)`);
  }

  // A crosswalk at an intersection's end: where a painted crossing is mapped there, not where an unpainted one is,
  // and where nothing is said, only at traffic lights. Lamp: and not on a leg with no crossing mapped at a light whose
  // other legs have theirs: there the map's crossings are the junction's, and the bare leg is one people don't cross
  // (Fuller Rd, Stadium Blvd: the arterial's own legs left bare where the side street's are painted). Lamp: each of
  // the map's crossings is one end's, the end whose crosswalk it's nearest (along the street from the crosswalk's
  // line, and out past its curbs), not every end it's near: one at a corner painted both legs, one by a divided
  // road's two roadways both of them (E Medical Center Dr at Simpson, Eisenhower at Stone School)
  {
    const strayFrom = (w, c) => {
      const ds = (c.x - w.e.sx) * w.e.dx + (c.z - w.e.sz) * w.e.dz - w.s;
      const o = (c.x - w.e.sx) * w.e.rx + (c.z - w.e.sz) * w.e.rz;
      return Math.hypot(ds, Math.max(0, Math.abs(o) - w.e.half));
    };
    const owner = new Map();
    for (const w of ends) for (const c of w.near) if (!owner.has(c) || strayFrom(w, c) < strayFrom(owner.get(c), c)) owner.set(c, w);
    for (const [c, w] of owner) w.mine.push(c);
    for (const w of ends) {
      let paint;
      if (w.mine.some((c) => c.marked === 1)) paint = true;
      else if (w.mine.some((c) => c.marked === 0)) paint = false;
      else if (!w.mine.length && crossingsNear(w.node.x, w.node.z, 40).length >= 2) paint = false;
      else paint = signalled(w.node);
      if (paint) walks.push({ e: w.e, s: w.s, o0: -w.e.half, o1: w.e.half, mapped: w.mine.length > 0, end: w.s < 0 ? 0 : 1 });
    }
  }

  // Lamp: painted crossings mid-block (by a school, a park path, a campus walk), wherever one wasn't an intersection's
  for (const [e] of roads.values()) {
    if (e.len < CROSSWALK * 2 + 4 || onRing(e)) continue;
    const [mx, mz] = at(e, e.len / 2, 0);
    for (const c of crossingsNear(mx, mz, e.len / 2 + e.half)) {
      if (c.used || c.marked !== 1) continue;
      const s = (c.x - e.sx) * e.dx + (c.z - e.sz) * e.dz;
      const o = (c.x - e.sx) * e.rx + (c.z - e.sz) * e.rz;
      if (s < CROSSWALK + 2 || s > e.len - CROSSWALK - 2 || Math.abs(o) > e.half + 1) continue;
      c.used = true;
      walks.push({ e, s, o0: -e.half, o1: e.half, mapped: true, end: -1 });
    }
  }
  const settled = settleCrosswalks(walks, islandsNear);
  for (const [x, z, bx, bz, w] of streetEdges.outlines) strip(x, z, bx, bz, w, WHITE);
  for (const w of settled) {
    const { e, s, o0, o1 } = w;
    if (humps?.raisedCrossing(e, s) || streetEdges.replacesWalk(e, s)) continue;
    across(e, s, o0, o1, CROSSWALK - 0.3, WHITE, 1.2, 0.5);
  }
  // Stop the zebra at each edge of the island. The path between them
  // stays at street level, with its own tactile panels.
  for (const p of streetEdges.crossings) {
    if (!p.lo) continue;
    for (const [a, b] of [[p.lo, -p.width * .5], [p.width * .5, p.hi]]) {
      strip(p.x - a * p.dz, p.z + a * p.dx, p.x - b * p.dz, p.z + b * p.dx, CROSSWALK - .3, WHITE, 1.2, .5);
    }
  }
  if (!sharedBuilder) console.info(`[road paint] ${settled.length} crosswalks (${walks.length} before settling them with each other and the roundabouts)`);

  // At a simple bend, corresponding offset lines meet at a bounded miter, without an intersection-sized gap.
  for (const roadsAtBend of bends.values()) {
    if (roadsAtBend.length !== 2) continue;
    const [a, b] = roadsAtBend;
    const sign = a.end === b.end ? -1 : 1;
    if ((a.e.dx * b.e.dx + a.e.dz * b.e.dz) * sign < 0.5) continue;
    for (const p of a.lines) {
      let q = null;
      let distance = 0.5;
      for (const line of b.lines) {
        const d = Math.abs(p.o - line.o * sign);
        // Match the physical sides of a double yellow. On a widening
        // the nearest stripe can be the wrong one, even for a small shift.
        if (p.kind?.centre && (line.kind?.centre !== p.kind.centre * sign || d > 0.2)) continue;
        if (!line.joins[b.end] && line.col === p.col && line.w === p.w && line.period === p.period &&
          line.duty === p.duty && d < distance) {
          q = line;
          distance = d;
        }
      }
      if (!q) continue;
      const A = p.ends[a.end];
      const B = q.ends[b.end];
      const dx = B[0] - A[0];
      const dz = B[1] - A[1];
      const cross = a.e.dx * b.e.dz - a.e.dz * b.e.dx;
      let join;
      // A few centimetres of change between almost parallel centrelines
      // can put their intersection many metres away. Split the difference.
      if (Math.abs(cross) < 0.001 || (p.kind && Math.abs(cross) < 0.03 && distance <= 0.2)) {
        if (Math.hypot(dx, dz) > 0.5) continue;
        join = [(A[0] + B[0]) * 0.5, (A[1] + B[1]) * 0.5];
      } else {
        const t = (dx * b.e.dz - dz * b.e.dx) / cross;
        const u = (dx * a.e.dz - dz * a.e.dx) / cross;
        const limit = Math.min(6, a.e.span * 0.25, b.e.span * 0.25);
        if (Math.abs(t) > limit || Math.abs(u) > limit) continue;
        join = [A[0] + a.e.dx * t, A[1] + a.e.dz * t];
      }
      p.ends[a.end] = q.ends[b.end] = join;
      p.joins[a.end] = [q, b.end];
      q.joins[b.end] = [p, a.end];
    }
  }

  // Pull back any unmatched markings before trying longer transitions.
  for (const line of lines) {
    // An unmatched marking keeps its original gap instead of extending towards a curb at a sharp bend.
    for (const end of [0, 1]) {
      if (!line.joins[end]) line.ends[end] = at(line.e, end ? line.e.len - 0.9 : 0.9, line.o);
    }
  }
  // A through street can gain a lane partway along a block. Use a short
  // Hermite curve tangent to the two straights. Keep the double yellow
  // together and take at most 40% of either run, leaving room at both ends.
  function taper(a, b, incoming, outgoing, sign) {
    if (!network.isRoadClear || a.e.freeway || b.e.freeway) return;
    const bike = incoming[0].kind.bike;
    const mate = side => outgoing[sign < 0 ? outgoing.length - 1 - side : side];
    const shift = Math.abs(incoming[0].o - mate(0).o * sign);
    const run = Math.min(15, Math.max(2, shift * 4));
    const station = ({ e, end }, other) => {
      // Follow a flared curb on the wider side of the seam, keeping
      // the line clear of the sidewalk on the narrow approach.
      const inset = bike && e.half < other.half ? 0.9 : Math.min(run, e.len * 0.4);
      return end ? e.len - inset : inset;
    };
    const s = station(a, b.e), t = station(b, a.e);
    const steps = Math.min(10, Math.ceil(2 + shift * 2));
    const paths = [];
    for (let side = 0; side < incoming.length; side++) {
      const p = incoming[side], q = mate(side);
      const [x, z] = at(a.e, s, p.o), [bx, bz] = at(b.e, t, q.o);
      const dx = bx - x, dz = bz - z, length = Math.hypot(dx, dz);
      if (length < 3 * shift) return;
      const points = [];
      for (let i = 0; i <= steps; i++) {
        const u = i / steps, v = 1 - u, mix = u * u * (3 - 2 * u);
        const k = length * u * v * (a.end ? 1 : -1);
        const px = x + dx * mix + k * (v * a.e.dx - u * b.e.dx * sign);
        const pz = z + dz * mix + k * (v * a.e.dz - u * b.e.dz * sign);
        if (!network.isRoadClear(px, pz, 0.15) || streetEdges.occupied(px, pz, 0.15)) return;
        if (i && length / steps > 1.6) {
          const mx = (px + points[i - 1][0]) / 2, mz = (pz + points[i - 1][1]) / 2;
          if (!network.isRoadClear(mx, mz, 0.15) || streetEdges.occupied(mx, mz, 0.15)) return;
        }
        points.push([px, pz]);
      }
      paths.push({ p, q, points });
    }
    // Only trim the old lines once both paths fit. Use the normal paint
    // pipeline so the same crossing cuts, deck heights and tile edges apply.
    for (const { p, q, points } of paths) {
      p.ends[a.end] = points[0];
      q.ends[b.end] = points[steps];
      for (let i = 0; i < steps; i++) {
        lines.push({ e: i < steps / 2 ? a.e : b.e, w: p.w, col: p.col, period: 1, duty: 1,
          ends: [points[i], points[i + 1]], joins: [] });
      }
    }
  }

  // Lamp: where a centre turn lane ends at a bend and the street goes on with a plain double yellow, the turn lane's
  // solid edges taper in to meet the double yellow (its dashed ones stop where the taper starts), rather than both
  // stopping short with a gap and the double yellow starting between them
  for (const roadsAtBend of bends.values()) {
    if (roadsAtBend.length !== 2) continue;
    const [a, b] = roadsAtBend;
    const sign = a.end === b.end ? -1 : 1;
    const dot = (a.e.dx * b.e.dx + a.e.dz * b.e.dz) * sign;
    if (dot < 0.5) continue;
    if (dot > 0.94) {
      for (const p of a.lines) {
        if (!p.kind?.bike || p.joins[a.end]) continue;
        const q = b.lines.find(l => l.kind?.bike === p.kind.bike * sign && !l.joins[b.end]);
        if (q) taper(a, b, [p], [q], sign);
      }
    }
    const ca = a.lines.filter(l => l.kind?.centre && !l.joins[a.end]);
    const cb = b.lines.filter(l => l.kind?.centre && !l.joins[b.end]);
    if (ca.length === 2 && cb.length === 2) {
      // The map also describes two directions on a single paved road as
      // divided. Only continue there if the median is physically clear.
      if (dot > 0.94 && (!a.e.divided || clearCentre(a.e, (ca[0].o + ca[1].o) / 2)) &&
        (!b.e.divided || clearCentre(b.e, (cb[0].o + cb[1].o) / 2))) taper(a, b, ca, cb, sign);
      continue;
    }
    for (const [A, B] of [roadsAtBend, [...roadsAtBend].reverse()]) {
      const centre = B === b ? cb : ca;
      if (centre.length !== 2) continue;
      const turnLines = A.lines.filter((l) => l.kind?.turn && !l.joins[A.end]);
      if (!turnLines.length) continue;
      const T = Math.min(18, A.e.len * 0.4);
      const sT = A.end ? A.e.len - 0.9 - T : 0.9 + T;
      for (const l of turnLines) {
        l.ends[A.end] = at(l.e, sT, l.o);
        if (l.kind.dashed) continue;
        // the double yellow line on the same side, in A's frame
        const q = centre.reduce((m, c) => ((c.o - m.o) * sign * l.kind.turn > 0 ? c : m));
        strip(...l.ends[A.end], ...q.ends[B.end], l.w, l.col);
      }
    }
  }
  for (const line of lines) {
    line.len = Math.hypot(line.ends[1][0] - line.ends[0][0], line.ends[1][1] - line.ends[0][1]);
  }
  // Lamp: a street's lines stop at a freeway's carriageway it crosses (where the map has it cross on a bridge, the game
  // has it at grade: Geddes Rd over US-23), so the freeway's own paint runs on unbroken across it. The carriageways in
  // 50 m cells: [edge, its paint's half width]
  const FW_CELL = 50;
  const fwCells = new Map();
  for (const f of network.paintEdges || network.edges) {
    if (f.cls !== 0 || !f.lanes.length) continue;
    const half = Math.max(Math.abs(f.lanes[0]), Math.abs(f.lanes[f.lanes.length - 1])) + 2.2;
    const x0 = f.sx, z0 = f.sz, x1 = f.sx + f.dx * f.len, z1 = f.sz + f.dz * f.len;
    for (let i = Math.floor((Math.min(x0, x1) - half) / FW_CELL); i <= Math.floor((Math.max(x0, x1) + half) / FW_CELL); i++) {
      for (let j = Math.floor((Math.min(z0, z1) - half) / FW_CELL); j <= Math.floor((Math.max(z0, z1) + half) / FW_CELL); j++) {
        const k = i * 65536 + j;
        if (!fwCells.has(k)) fwCells.set(k, []);
        fwCells.get(k).push(f);
      }
    }
  }
  // the stretches [t0, t1] (0 to 1 along a to b) over a carriageway
  const overFreeway = (ax, az, bx, bz) => {
    const out = [];
    // (Lamp: not where it crosses on an overpass or under one: a grade separation, terrain.js)
    const seen = new Set();
    for (const [x, z] of [[ax, az], [(ax + bx) / 2, (az + bz) / 2], [bx, bz]]) {
      for (const f of fwCells.get(Math.floor(x / FW_CELL) * 65536 + Math.floor(z / FW_CELL)) || []) {
        if (seen.has(f)) continue;
        seen.add(f);
        // the segment clipped to the carriageway's rectangle (along 0..len, across its paint's width)
        const half = Math.max(Math.abs(f.lanes[0]), Math.abs(f.lanes[f.lanes.length - 1])) + 2.2;
        const mid = (f.lanes[0] + f.lanes[f.lanes.length - 1]) / 2;
        let t0 = 0, t1 = 1;
        const clip = (p, q, lo, hi) => {
          if (Math.abs(q - p) < 1e-9) return p >= lo && p <= hi;
          let u = (lo - p) / (q - p), v = (hi - p) / (q - p);
          if (u > v) [u, v] = [v, u];
          t0 = Math.max(t0, u);
          t1 = Math.min(t1, v);
          return t0 < t1;
        };
        const sa = (ax - f.sx) * f.dx + (az - f.sz) * f.dz, sb = (bx - f.sx) * f.dx + (bz - f.sz) * f.dz;
        const oa = (ax - f.sx) * f.rx + (az - f.sz) * f.rz, ob = (bx - f.sx) * f.rx + (bz - f.sz) * f.rz;
        if (clip(sa, sb, -2, f.len + 2) && clip(oa, ob, mid - half, mid + half)) {
          const tm = (t0 + t1) / 2, cx = ax + (bx - ax) * tm, cz = az + (bz - az) * tm;
          if (deckBuilder && deckUnder(decks, cx, cz) !== null) continue;
          out.push([t0, t1]);
        }
      }
    }
    return out.sort((p, q) => p[0] - q[0]);
  };
  function paintLine(line) {
    const [A, B] = line.ends;
    const cuts = line.e.cls === 0 || line.e.freeway ? [] : overFreeway(A[0], A[1], B[0], B[1]);
    if (!line.e.freeway) streetEdges.clearCrossingPaint(line, cuts);
    if (!cuts.length) {
      strip(...A, ...B, line.w, line.col, line.period, line.duty, line.phase, line.flow);
      return;
    }
    let t = 0;
    for (const [t0, t1] of cuts) {
      if (t0 > t + 1e-3) {
        strip(A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[0] + (B[0] - A[0]) * t0, A[1] + (B[1] - A[1]) * t0,
          line.w, line.col, line.period, line.duty, line.phase + t * line.len * line.flow, line.flow);
      }
      t = Math.max(t, t1);
    }
    if (t < 1 - 1e-3) {
      strip(A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, ...B, line.w, line.col, line.period, line.duty,
        line.phase + t * line.len * line.flow, line.flow);
    }
  }
  // Continue the same dash phase around bends even when adjacent road edges run in opposite directions.
  for (const root of lines) {
    if (root.phase !== undefined) continue;
    root.phase = 0;
    root.flow = 1;
    const stack = [root];
    while (stack.length) {
      const line = stack.pop();
      for (let end = 0; end < 2; end++) {
        if (!line.joins[end]) continue;
        const [next, nextEnd] = line.joins[end];
        if (next.phase !== undefined) continue;
        next.flow = line.flow * (end === nextEnd ? -1 : 1);
        next.phase = line.phase + end * line.len * line.flow - nextEnd * next.len * next.flow;
        next.phase = ((next.phase % next.period) + next.period) % next.period;
        stack.push(next);
      }
      paintLine(line);
    }
  }

  // A painted boarding zone replaces the parking ticks only on
  // marked curbs. No stripe through a crossing or driveway. Stamp
  // the lane once per stretch, reading in the direction of arrival.
  const stamped = [], nearCut = network.busBays?.size && curbCutTest();
  function paintBay(st) {
    if (nearCut(st.x, st.z, 6.4)) return;
    for (const { e, s, o0, o1 } of settled) {
      const x = st.x - e.sx, z = st.z - e.sz;
      if (Math.abs(x * e.dx + z * e.dz - s) > st.length * .5 + WALK_W * .5 + .5) continue;
      const offset = x * e.rx + z * e.rz;
      if (offset > o0 - 2 && offset < o1 + 2) return;
    }
    const dx = st.nz, dz = -st.nx, h = st.lane * .5 - .25;
    const x = st.x + st.nx * h, z = st.z + st.nz * h, r = st.length * .5 - .08;
    strip(x - dx * r, z - dz * r, x + dx * r, z + dz * r, .16, YELLOW);
    if (stamped.some(q => (q.x - st.x) ** 2 + (q.z - st.z) ** 2 < 16 ** 2 && q.nx * st.nx + q.nz * st.nz > .8)) return;
    stamped.push(st);
    arrowSpots.push([st.x - dx * WORD_L * .5, st.z - dz * WORD_L * .5, dx, dz, 0]);
  }
  for (const st of curbStalls()) {
    if (st.marked === false) continue;
    if (network.busBays?.has(st)) { paintBay(st); continue; }
    for (const end of [-0.5, 0.5]) {
      const cx = st.x + st.tx * st.length * end, cz = st.z + st.tz * st.length * end;
      const h = st.lane / 2;
      strip(cx - st.nx * h, cz - st.nz * h, cx + st.nx * (h - 0.35), cz + st.nz * (h - 0.35), 0.12, WHITE);
    }
  }

  if (arrowSpots.length) scene.add(laneWords(arrowSpots));
  const group = builder.build();
  if (mirror) group.userData.reflectedPaint = mirror.finish();
  scene.add(group);
  if (deckBuilder) {
    const onDecks = deckBuilder.build();
    onDecks.userData.terrain = 'set';
    let tris = 0;
    onDecks.traverse((o) => { o.userData.terrain = 'set'; if (o.isMesh) tris += o.geometry.index.count / 3; });
    scene.add(onDecks);
    console.log(`[paint] on the overpasses' decks: ${onDecks.children.length} draws, ${tris} triangles`);
  }
  return group;
}

export { buildRoadPaint, createRoadPaintChunkBuilder };
