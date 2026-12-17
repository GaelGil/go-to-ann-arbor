// Individually surveyed traffic calming, in metres. See Assets/Tools/speed-humps.csv.
// Includes © OpenStreetMap contributors, ODbL. See Assets/Tools/speed-humps.md.
// Use the same footprint for the road surface and for each passing axle.
import * as THREE from 'three/webgpu';
import { raisedJunctions, paintJunction, addJunction } from './raised-junctions.js';
import { nearestRoads } from './city-config.js';
import { drapeGeometry, drawOver } from './terrain.js';
import { phoneCanvas, uploadOnce } from './device-tier.js';
import { LIFT, ROAD_LAYER_PULL } from './ground-lifts.js';

const CELL = 30;
const cellKey = (i, j) => i * 100000 + j;
// Ann Arbor details, ITB 4753 sheet 17. A 10 ft flat deck with two 6 ft ramps,
// 3 inches high. A residential hump is a continuous swell over 14 ft.
const FT = 0.3048, HEIGHT = FT / 4, DECK = 5 * FT, RAMP = 6 * FT;
const WHITE = '#e4e2d7', YELLOW = '#eeba36';
const TILE_W = 384, TILE_H = 208, GUTTER = 8, COLS = 3;

// GEO.roads includes drives without through traffic. Require the actual named
// way, even when another street or a parallel service road is very close.
function streetAt(street, x, z, edges, span) {
  const road = nearestRoads(x, z, 5).find(n => n.road.raw === street && !n.road.highway)?.road;
  if (!road) return null;
  let best = Infinity, cx, cz, ux, uz;
  for (let i = 1; i < road.pts.length; i++) {
    const a = road.pts[i - 1], b = road.pts[i], dx = b.x - a.x, dz = b.z - a.z;
    const length = Math.hypot(dx, dz);
    if (!length) continue;
    const f = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (length * length)));
    const px = a.x + dx * f, pz = a.z + dz * f, d = Math.hypot(x - px, z - pz);
    if (d >= best) continue;
    const scale = (road.dir < 0 ? -1 : 1) / length;
    best = d; cx = px; cz = pz; ux = dx * scale; uz = dz * scale;
  }
  if (!Number.isFinite(best)) return null;

  // Surveyed centre and tangent for the first Larchmont hump. The game
  // keeps the two approaches separate for 18 m after the real median ends.
  if (street === 'Larchmont Dr' && road.dir) {
    const length = Math.hypot(90, 1.6);
    return { street, x, z, ux: 90 / length, uz: -1.6 / length, width: 10.6, oneWay: false, line: null };
  }

  // Reuse the lane boundaries road-paint.js uses. On a two-way edge its
  // opposite side belongs to the reverse direction. Divided ways can share a
  // traffic edge, but each individual carriageway has its own centreline.
  let edge = null, distance = Infinity;
  for (const e of edges) {
    const alignment = ux * e.dx + uz * e.dz;
    if (Math.abs(alignment) < .9 || (road.dir && alignment < 0)) continue;
    const dx = cx - e.x0, dz = cz - e.z0;
    const t = Math.max(0, Math.min(e.span, dx * e.dx + dz * e.dz));
    const d = Math.hypot(dx - t * e.dx, dz - t * e.dz);
    if (d < distance && d < (e.divided ? e.half : 3)) { edge = e; distance = d; }
  }
  let left = 0, right = 0, line = null;
  if (edge) {
    const back = edge.reverse;
    const same = ux * edge.dx + uz * edge.dz > 0;
    const a = edge.bikeR ? edge.bikeR + edge.parkR : 0;
    const b = edge.divided ? 0 : (back?.bikeR ?? edge.bikeL);
    const opposite = b ? b + edge.parkL : 0;
    left = same ? opposite : a;
    right = same ? a : opposite;
    if (!road.dir && !edge.divided && (left || right)) {
      // The network may straighten a short bend. Match the actual bike stripe.
      const t = (cx - edge.x0) * edge.dx + (cz - edge.z0) * edge.dz;
      cx = edge.x0 + edge.dx * t; cz = edge.z0 + edge.dz * t;
      ux = same ? edge.dx : -edge.dx; uz = same ? edge.dz : -edge.dz;
    }
    if (!road.dir && back && edge.cls <= 3 && !edge.turn && !(edge.bk & 128)) {
      line = (edge.lanes[0] - back.lanes[0]) * (same ? .5 : -.5);
    }
  }
  // A split approach to a roundabout can have separate decks on either
  // side of a refuge, much narrower than the traffic graph's shared edge.
  if (span && road.dir) left = right = 0;
  const shift = (left - right) / 2, width = Math.min(span ?? road.w, road.w - left - right - .3);
  if (width < 2) return null;
  return { street, x: cx - uz * shift, z: cz + ux * shift, ux, uz, width, oneWay: !!road.dir,
    line: line === null ? null : Math.max(-width / 4, Math.min(width / 4, line - shift)) };
}

function surface(h) {
  const table = h.kind === 'table' || h.kind === 'crossing';
  const short = !table && h.kind !== 'hump';
  const half = table ? DECK + RAMP : h.kind === 'arrows' ? 1.55 : short ? .52 : 7 * FT;
  const rise = d => {
    const a = Math.abs(d);
    if (a >= half) return 0;
    if (table) return HEIGHT * (1 - (Math.max(0, a - DECK) / RAMP) ** 2);
    return HEIGHT * Math.cos(a * Math.PI / (2 * half)) ** 2;
  };
  return { table, short, half, rise };
}

// Paint the markings into the deck so they wrap around the crest even on a hill.
// One small, mipmapped sheet shared across the city, including the different
// painted bars on the private drives. No extra meshes for the arrows or stripes.
function paintSheet(tiles) {
  const canvas = document.createElement('canvas');
  canvas.width = COLS * TILE_W;
  canvas.height = Math.ceil(tiles.length / COLS) * TILE_H;
  const c = canvas.getContext('2d');
  const w = TILE_W - 2 * GUTTER, h = TILE_H - 2 * GUTTER;
  const rect = (x, y, width, height, color) => {
    c.fillStyle = color; c.fillRect(x, y, width, height);
  };
  const arrow = (x, y, dir, color, breadth, depth) => {
    c.strokeStyle = color; c.lineWidth = 11;
    c.beginPath();
    for (const sign of [-1, 1]) {
      c.moveTo(x + 4 * sign, y - dir * depth / 2);
      c.lineTo(x + breadth * sign, y + dir * depth / 2);
    }
    c.stroke();
  };
  tiles.forEach((site, i) => {
    const { kind, oneWay, line, table, short, asphalt } = site;
    c.save();
    c.translate((i % COLS) * TILE_W + GUTTER, Math.floor(i / COLS) * TILE_H + GUTTER);
    rect(-GUTTER, -GUTTER, TILE_W, TILE_H, short ? '#444449' : asphalt ? '#515258' : '#8e8d87');
    if (kind === 'junction') {
      paintJunction(c, site, w, h, WHITE);
    } else if (short) {
      if (kind === 'hatched') {
        c.fillStyle = YELLOW;
        for (let x = 0; x + 42 < w; x += 54) {
          c.beginPath(); c.moveTo(x, h); c.lineTo(x + 22, h);
          c.lineTo(x + 44, 0); c.lineTo(x + 22, 0); c.fill();
        }
      } else {
        rect(0, 9, w, h - 18, kind === 'white' ? WHITE : YELLOW);
      }
    } else {
      for (const y of [1, h - 3]) rect(0, y, w, 2, asphalt ? '#38393d' : '#625f59');
      for (const x of [w * .25, w * .75]) for (const s of [-1, 1]) {
        const start = x + s * 35 - 23;
        const wear = c.createLinearGradient(start, 0, start + 46, 0);
        wear.addColorStop(0, '#28231f00'); wear.addColorStop(.5, '#28231f32'); wear.addColorStop(1, '#28231f00');
        rect(start, 0, 46, h, wear);
      }
      if (kind === 'crossing') {
        for (let x = 8; x < w - 14; x += 45) rect(x, 55, 19, 82, WHITE);
      } else if (line !== null) {
        for (const d of [-1, 1]) rect(w / 2 + d * 6 - 2.5, 0, 5, h, YELLOW);
      } else if (!oneWay && !asphalt) rect(w / 2, 2, 1.5, h - 4, '#736e66');
      for (const dir of oneWay ? [1] : [-1, 1]) {
        for (const slope of [-1, 1]) {
          arrow(w * (oneWay ? .5 : .5 + .25 * dir), h / 2 + slope * (table ? 70 : 48),
            dir, WHITE, oneWay ? 90 : 65, table ? 34 : 59);
        }
      }
    }
    c.restore();
  });
  // Fine aggregate in both concrete and road paint. Stable across reloads.
  const sheet = phoneCanvas(canvas);
  const ctx = sheet.getContext('2d');
  const pixels = ctx.getImageData(0, 0, sheet.width, sheet.height), data = pixels.data;
  let seed = 4753;
  for (let i = 0; i < data.length; i += 4) {
    seed = Math.imul(seed, 1664525) + 1013904223 | 0;
    const grit = (seed >> 27) - ((seed & 127) === 0 ? 47 : 0);
    data[i] += grit; data[i + 1] += grit; data[i + 2] += grit;
  }
  ctx.putImageData(pixels, 0, 0);
  const map = new THREE.CanvasTexture(sheet);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return uploadOnce(map);
}

function addSurfaces(group, sites) {
  if (!sites.length) return;
  const tiles = [], byKind = new Map();
  const tileKey = s => s.id || [s.kind, s.oneWay, s.line !== null, s.asphalt].join('/');
  for (const s of sites) {
    const type = tileKey(s);
    if (!byKind.has(type)) byKind.set(type, tiles.push(s) - 1);
  }
  const mat = new THREE.MeshStandardNodeMaterial({ map: paintSheet(tiles), roughness: .84 });
  mat.userData.snow = .18;
  mat.userData.plowed = true;
  drawOver(mat, ROAD_LAYER_PULL.paint);
  // One draw for the group of nearby streets. Sample the terrain across the
  // width too, so the low edges follow the pavement on sloping blocks.
  const cells = new Map();
  for (const s of sites) {
    const tile = byKind.get(tileKey(s));
    const gx = Math.floor(s.x / 1400), gz = Math.floor(s.z / 1400);
    const id = gx * 1000 + gz;
    if (!cells.has(id)) cells.set(id, { pos: [], uv: [], idx: [] });
    const { pos, uv, idx } = cells.get(id);
    const tileRow = Math.floor(tile / COLS), tileRows = Math.ceil(tiles.length / COLS);
    const tex = (u, v) => {
      uv.push(((tile % COLS) + (GUTTER + (TILE_W - 2 * GUTTER) * u) / TILE_W) / COLS,
        1 - (tileRow + (GUTTER + (TILE_H - 2 * GUTTER) * (1 - v)) / TILE_H) / tileRows);
    };
    if (s.kind === 'junction') {
      addJunction(s, pos, idx, tex, HEIGHT);
      continue;
    }
    const halfW = s.width / 2, center = s.line ?? 0;
    const cols = 2 * Math.ceil(halfW / 1.4), rows = s.short ? 8 : 14, stride = cols + 3;
    const vertex = (d, offset, rise, u, v) => {
      pos.push(s.x + s.ux * d - s.uz * offset, LIFT.paint + rise, s.z + s.uz * d + s.ux * offset);
      tex(u, v);
    };
    // Turn the last 20 cm down to the asphalt at both ends. Keep the
    // centreline vertex on the painted lane divider even on asymmetric roads.
    for (let i = 0; i <= rows; i++) {
      const d = (2 * i / rows - 1) * s.half, height = s.rise(d);
      for (let j = -1; j <= cols + 1; j++) {
        const edge = j < 0 || j > cols;
        const t = edge ? Math.sign(j) : 2 * j / cols - 1;
        const offset = edge ? t * halfW : t * (halfW - .2) + center * (1 - Math.abs(t));
        const n = pos.length / 3;
        vertex(d, offset, edge ? 0 : height, .5 + t * (edge ? .5 : .5 - .1 / halfW), i / rows);
        if (j <= cols && i < rows) idx.push(n, n + 1, n + stride, n + 1, n + stride + 1, n + stride);
      }
    }
    // Burbank's two pairs of yellow chevrons precede each bump on the
    // original pavement. Sample the yellow centre of the same paint tile.
    if (s.kind === 'arrows') {
      for (const dir of [-1, 1]) for (const dist of [2.75, 7.6]) for (const gap of [0, .71]) {
        const n = pos.length / 3;
        for (const dz of [-.14, .14]) for (const wing of [-1, 0, 1]) {
          const d = -dir * (dist + gap + Math.abs(wing) * .81) + dz;
          vertex(d, dir * halfW / 2 + wing * 1.05, 0, .5, .5);
        }
        idx.push(n, n + 1, n + 3, n + 1, n + 4, n + 3, n + 1, n + 2, n + 4, n + 2, n + 5, n + 4);
      }
    }
  }
  for (const { pos, uv, idx } of cells.values()) {
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geom.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geom.setIndex(idx);
    drapeGeometry(geom, 0);
    geom.computeVertexNormals();
    const mesh = new THREE.Mesh(geom, mat);
    mesh.name = 'SpeedHumps';
    mesh.userData.cullDistance = 550;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
}

function buildSpeedHumps(group, data, network) {
  group.name = 'SpeedHumps';
  const streets = data?.streets || {};
  const roads = new Map(Object.keys(streets).map(name => [name, []]));
  for (const e of network?.edges || []) roads.get(e.street)?.push(e);

  const sites = [], cells = new Map();
  for (const [name, measures] of Object.entries(streets)) {
    for (const [x, z, kind, material, span] of measures) {
      const h = streetAt(name, x, z, roads.get(name), span);
      if (!h) continue;
      h.kind = kind;
      h.asphalt = material === 'asphalt';
      Object.assign(h, surface(h));
      sites.push(h);
    }
  }
  const junctions = raisedJunctions(data?.junctions);
  addSurfaces(group, [...sites, ...junctions]);
  const decks = new Map();
  function index(map, item, x0, z0, x1, z1) {
    for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) {
      for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) {
        const k = cellKey(i, j);
        if (!map.has(k)) map.set(k, []);
        map.get(k).push(item);
      }
    }
  }
  for (const j of junctions) index(decks, j, j.x0, j.z0, j.x0 + j.w, j.z0 + j.h);
  for (const h of [...sites, ...junctions.flatMap(j => j.entrances)]) {
    // Include the longest allowed frame step beyond each end of a crest.
    // Then each axle or parking spot only has to visit its own cell.
    const r = h.width / 2 + (h.oneWay && h.kind === 'crossing' ? 10 : 6);
    index(cells, h, h.x - r, h.z - r, h.x + r, h.z + r);
  }
  const near = (x, z) => cells.get(cellKey(Math.floor(x / CELL), Math.floor(z / CELL)));

  // A stop line and its zebra can sit well inside a wide junction. Test
  // the actual deck so we don't remove a nearby crossing outside it.
  function onDeck(x, z) {
    const nearby = decks.get(cellKey(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!nearby) return false;
    for (const { corners } of nearby) {
      let inside = false, a = corners[corners.length - 1];
      for (const b of corners) {
        if ((a.z > z) !== (b.z > z) && x < a.x + (b.x - a.x) * (z - a.z) / (b.z - a.z)) inside = !inside;
        a = b;
      }
      if (inside) return true;
    }
    return false;
  }

  function over(x0, z0, x1, z1) {
    const nearby = near(x1, z1);
    if (!nearby) return null;
    for (const h of nearby) {
      const a = (x0 - h.x) * h.ux + (z0 - h.z) * h.uz;
      const b = (x1 - h.x) * h.ux + (z1 - h.z) * h.uz;
      // Count an axle that reaches the crest once, including an exact landing.
      if (!(a < 0 && b >= 0 || !h.entry && a > 0 && b <= 0)) continue;
      const t = a / (a - b);
      const dx = x0 - h.x + t * (x1 - x0), dz = z0 - h.z + t * (z1 - z0);
      if (Math.abs(dx * h.uz - dz * h.ux) < h.width / 2) return h;
    }
    return null;
  }

  return {
    count: sites.length + junctions.length, sites, junctions,
    // Keep both parked cars and vacant stalls clear of the raised deck.
    keepOut(x, z) {
      if (onDeck(x, z)) return true;
      const spots = near(x, z);
      if (!spots) return false;
      for (const h of spots) {
        const dx = x - h.x, dz = z - h.z;
        if (Math.abs(dx * h.ux + dz * h.uz) < (h.entry ? 6 : h.half + 2.6) &&
            Math.abs(dx * h.uz - dz * h.ux) < h.width / 2 + .6) return true;
      }
      return false;
    },
    // The paint network omits street names and moves some stripes to
    // stop lines (up to 9 m around the divided entries at Nixon & Traver).
    // Test position and direction to keep the crossing on
    // the other arm intact when a raised deck supplies its own zebra.
    raisedCrossing(e, distance) {
      const x = e.sx + e.dx * distance, z = e.sz + e.dz * distance;
      if (onDeck(x, z)) return true;
      return near(x, z)?.some(h => (h.kind === 'crossing' || h.entry) && Math.abs(e.dx * h.ux + e.dz * h.uz) > .9 &&
        Math.abs((x - h.x) * h.ux + (z - h.z) * h.uz) < (h.oneWay ? 10 : 4.5) &&
        Math.abs((x - h.x) * h.uz - (z - h.z) * h.ux) < h.width / 2 + 2) ?? false;
    },
    cross(c, px, pz, bike = false) {
      const x = c.position.x, z = c.position.z;
      if ((x - px) ** 2 + (z - pz) ** 2 > 36) return null;
      const f = bike ? .55 : 1.35, dx = Math.sin(c.heading) * f, dz = Math.cos(c.heading) * f;
      const front = over(px + dx, pz + dz, x + dx, z + dz);
      const hit = front || over(px - dx, pz - dz, x - dx, z - dz);
      return hit && { x: hit.x, z: hit.z, front: !!front, table: hit.table };
    }
  };
}

export { buildSpeedHumps };
