// The city's short steel rails. Each contact box owns the beam and posts in
// its length, including around a bend or across the edge of a render tile.
import * as THREE from 'three/webgpu';
import { groundHeight } from './terrain.js';
import { TIER } from './device-tier.js';
import { STREET_RAILS } from './street-rails.js';

const LEAN = TIER.name === 'phone';
const TILE = 320;
const section = LEAN
  ? [[0, 0], [-.074, -.067], [0, -.15], [-.074, -.233], [0, -.30]]
  : [[.025, -.018], [0, 0], [-.078, -.062], [-.08, -.088], [0, -.15],
    [-.08, -.212], [-.078, -.238], [0, -.30], [.025, -.282]];

// A hard side hit folds one span about its footing. The two vertices at a
// joint are deliberately independent. The next section remains standing.
function fold(vx, vz) {
  if (this.broken) return;
  this.broken = true;
  this.maxY = -Infinity;
  const { geometry, first, limit } = this.panel;
  const [ax, ay, az, bx, by, bz] = this.ends;
  const dx = bx - ax, dz = bz - az, l = Math.hypot(dx, dz);
  const side = dx * vz - dz * vx >= 0 ? 1 : -1;
  const nx = -dz / l * side, nz = dx / l * side;
  const p = geometry.attributes.position;
  for (let i = first; i < limit; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (l * l)));
    const base = ay + (by - ay) * t, h = Math.max(0, y - base);
    const d = (x - ax) * nx + (z - az) * nz;
    const xx = x + nx * (.94 * h - .78 * d), zz = z + nz * (.94 * h - .78 * d);
    const floor = groundHeight(xx, zz) + .155;
    p.setXYZ(i, xx, Math.max(floor, base + .066 + .11 * h - .48 * d), zz);
  }
  p.needsUpdate = true;
  geometry.computeVertexNormals();
}

function stations(points, height) {
  const run = [];
  let s = 0;
  const add = (x, z) => {
    const prev = run.at(-1);
    if (prev) {
      const d = Math.hypot(x - prev.x, z - prev.z);
      if (d < .21) return;
      const xm = (x + prev.x) / 2, zm = (z + prev.z) / 2;
      const mid = (prev.y + groundHeight(x, z) + .145) / 2;
      if (d > 1.45 && Math.abs(groundHeight(xm, zm) + .145 - mid) > .082) {
        add(xm, zm);
        add(x, z);
        return;
      }
      s += d;
    }
    run.push({ x, z, s, y: groundHeight(x, z) + .145 });
  };
  add(points[0], points[1]);
  for (let i = 2; i < points.length; i += 2) {
    const x = points[i - 2], z = points[i - 1];
    const dx = points[i] - x, dz = points[i + 1] - z;
    const steps = Math.ceil(Math.hypot(dx, dz) / 5.3);
    for (let j = 1; j <= steps; j++) add(x + dx * j / steps, z + dz * j / steps);
  }
  for (let i = 0; i < run.length; i++) {
    const a = run[i - 1] || run[i], p = run[i], b = run[i + 1] || p;
    const az = Math.atan2(p.z - a.z, p.x - a.x), bz = Math.atan2(b.z - p.z, b.x - p.x);
    const ux = (a !== p ? Math.cos(az) : 0) + (b !== p ? Math.cos(bz) : 0);
    const uz = (a !== p ? Math.sin(az) : 0) + (b !== p ? Math.sin(bz) : 0);
    const inv = 1 / Math.hypot(ux, uz);
    p.nx = -uz * inv;
    p.nz = ux * inv;
    // Keep the top steady on a sloping verge and the post feet in the soil.
    const road = groundHeight(p.x - .42 * p.nx, p.z - .42 * p.nz) + .145;
    p.y += Math.max(-.09, Math.min(.14, road - p.y));
    p.top = p.y + height;
  }
  return run;
}

// Colours are linear RGB bytes. One material covers galvanized steel, the
// timber blocks, bolt heads, reflectors and the black-on-yellow end tabs.
const steel = [87, 98, 102], silver = [156, 168, 172], shadow = [42, 47, 51];
const wood = [69, 44, 26], endGrain = [98, 72, 49], amber = [248, 135, 5], black = [5, 6, 7];

export function addStreetRails(group, solid) {
  const tiles = new Map();
  let tile;
  const face = (color, a, b, c, d) => {
    const i = tile.pos.length / 3;
    tile.pos.push(...a, ...b, ...c, ...d);
    tile.col.push(...color, 255, ...color, 255, ...color, 255, ...color, 255);
    tile.idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
  };
  // On a station, u is distance along the rail and d is depth away from traffic.
  const at = (p, u, d, y) => [p.x + p.nz * u + p.nx * d, y, p.z - p.nx * u + p.nz * d];
  function box(p, width, near, far, bottom, top, color, lid) {
    const r = width * .5;
    const a = at(p, -r, near, bottom), b = at(p, r, near, bottom);
    const c = at(p, r, far, bottom), d = at(p, -r, far, bottom);
    const e = at(p, -r, near, top), f = at(p, r, near, top);
    const g = at(p, r, far, top), h = at(p, -r, far, top);
    face(color, a, e, f, b);
    face(color, b, f, g, c);
    face(color, c, g, h, d);
    face(color, d, h, e, a);
    face(lid || color, e, h, g, f);
  }
  function beam(a, b, rear, seam) {
    const edge = (p, [o, y]) => at(p, 0, rear ? .30 - o : o, p.top + y);
    // At a lap the upstream sheet casts a dark line on the next panel.
    const lip = (p, [o, y]) => at(p, .028, rear ? .307 - o : o - .007, p.top + y);
    let A = edge(a, section[0]), B = edge(b, section[0]);
    for (let i = 1; i < section.length; i++) {
      const C = edge(b, section[i]), D = edge(a, section[i]);
      face(i === 1 || i === section.length - 1 ? shadow : steel, A, B, C, D);
      if (seam && !LEAN && !rear) {
        const a1 = lip(a, section[i - 1]), a2 = lip(a, section[i]);
        const a0 = at(a, 0, section[i - 1][0] - .007, a.top + section[i - 1][1]);
        const a3 = at(a, 0, section[i][0] - .007, a.top + section[i][1]);
        face(shadow, a0, a1, a2, a3);
      }
      A = D; B = C;
    }
  }
  function terminal(p, sign, kind) {
    if (kind === 'BC') {
      box(p, .17, -.105, .26, p.y - .13, p.top + .078, shadow, steel);
      return;
    }
    const head = kind === '2SKT' || kind === '2ET' || kind === 'XL';
    const w = head ? .29 : .106, near = head ? -.172 : -.093;
    const far = head ? .207 : .115, top = p.top + (head ? .07 : .006);
    const base = p.top - (head ? .365 : .307);
    box(p, w, near, far, base, top, steel, silver);
    if (!kind) return;
    const end = (d, h) => at(p, sign * (w * .5 + .004), d, h);
    const x = near + .022, y = far - .022;
    face(amber, end(x, base + .02), end(y, base + .02), end(y, top - .02), end(x, top - .02));
    for (const t of [.23, .57]) {
      const h = base + t * (top - base);
      const point = (d, v) => at(p, sign * (w * .5 + .008), d, v);
      face(black, point(x, h), point(y, h - .045), point(y, h + .011), point(x, h + .056));
    }
  }
  function post(p, support, reflector) {
    const timber = support === 'timber', inset = .165;
    const foot = at(p, 0, inset, 0);
    const low = Math.min(p.y - .2, groundHeight(foot[0], foot[2]) - .07);
    const top = p.top - .018;
    box(p, timber ? .167 : .114, .085, .257, low, top, timber ? wood : shadow, timber ? endGrain : steel);
    if (!LEAN) {
      box(p, .153, -.006, .09, p.top - .31, top, support === 'steel' ? shadow : wood);
      // The carriage bolt sits in the hollow between the rolled faces.
      const stud = (u, v) => at(p, u, -.029, p.top - .15 + v);
      face(silver, stud(-.016, -.016), stud(-.016, .016), stud(.016, .016), stud(.016, -.016));
    }
    if (reflector) {
      const light = (u, h) => at(p, u, -.091, p.top + h);
      face(shadow, light(-.061, -.105), light(.061, -.105), light(.061, .064), light(-.061, .064));
      const tag = (u, h) => at(p, u, -.096, p.top + h);
      face(amber, tag(-.045, -.068), tag(.045, -.068), tag(.045, .049), tag(-.045, .049));
    }
  }

  for (const [id, height, pitch, support, backed, reflectors, start, end, points] of STREET_RAILS) {
    const run = stations(points, height), length = run.at(-1).s;
    const span = Math.max(1, Math.round((length - .65) / (pitch * (LEAN ? 2 : 1))));
    const interval = (length - .65) / span;
    let next = 0;
    for (let i = 1; i < run.length; i++) {
      const a = run[i - 1], b = run[i], s = b.s - a.s;
      const key = Math.floor(a.x / TILE) * 100003 + Math.floor(a.z / TILE);
      if (!tiles.has(key)) tiles.set(key, { pos: [], col: [], idx: [], geometry: new THREE.BufferGeometry() });
      tile = tiles.get(key);
      const first = tile.pos.length / 3;
      beam(a, b, false, i > 1 && s > 2.5);
      if (backed) beam(a, b, true);
      if (i === 1) terminal(a, -1, start);
      if (i === run.length - 1) terminal(b, 1, end);
      while (next <= span && .325 + next * interval <= b.s) {
        const f = (.325 + next * interval - a.s) / s;
        const y = a.y + (b.y - a.y) * f;
        post({ x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f, y, top: y + height,
          nx: (a.z - b.z) / s, nz: (b.x - a.x) / s }, support, reflectors && next % 3 === 0);
        next++;
      }
      const offset = backed ? .15 : .082;
      const center = p => ({ x: p.x + p.nx * offset, y: p.y, z: p.z + p.nz * offset });
      const c = solid(center(a), center(b), backed ? .52 : .4, height + .045, 'guard');
      c.railId = id;
      c.breach = fold;
      c.panel = { geometry: tile.geometry, first, limit: tile.pos.length / 3 };
    }
  }

  const mat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, metalness: .34, roughness: .53, side: THREE.DoubleSide });
  for (const { geometry, pos, col, idx } of tiles.values()) {
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geometry.setAttribute('color', new THREE.Uint8BufferAttribute(col, 4, true));
    geometry.setIndex(idx);
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
    geometry.boundingSphere.radius += 1.25;
    const mesh = new THREE.Mesh(geometry, mat);
    mesh.name = 'StreetGuardrails';
    mesh.userData.cullDistance = LEAN ? 205 : 440;
    mesh.userData.terrain = 'set';
    mesh.userData.keepArrays = true; // panel ranges survive culling, batching and a second hit
    mesh.castShadow = !LEAN;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
}

// The utility line must stay on one side of a guardrail. Search the
// street panels in short cells only while placing poles.
export function railClearance(colliders) {
  const cells = new Map();
  const key = (x, z) => Math.floor(x / 24) * 100003 + Math.floor(z / 24);
  for (const c of colliders) {
    if (!c.railId) continue;
    for (let x = Math.floor((c.minX - 1) / 24); x <= Math.floor((c.maxX + 1) / 24); x++) {
      for (let z = Math.floor((c.minZ - 1) / 24); z <= Math.floor((c.maxZ + 1) / 24); z++) {
        const k = x * 100003 + z;
        if (!cells.has(k)) cells.set(k, []);
        cells.get(k).push(c.obb);
      }
    }
  }
  return (x, z) => {
    const near = cells.get(key(x, z));
    if (!near) return false;
    for (const { cx, cz, hx, cs, sn } of near) {
      const dx = x - cx, dz = z - cz;
      if (Math.abs(dx * cs - dz * sn) < hx + .59 && Math.abs(dz * cs + dx * sn) < .59) return true;
    }
    return false;
  };
}
