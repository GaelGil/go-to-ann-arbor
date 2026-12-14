import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BODY_SPECS } from './cars.js';
import { groundHeight, riverDepth, waterLevel } from './terrain.js';
import { random } from '../lamp-game.js';

// Lamp: what parked cars carry, as car-bikes.js does their bikes: now and then an SUV, a minivan or a wagon has a kayak
// or a canoe (upside down) strapped to crossbars on its roof, and a pickup lumber, a ladder or a few boxes on its bed's
// cover, sticking out past the tailgate. A hard enough hit (CARGO_OFF_DV) throws it off: each piece (the boat, every
// board, the ladder, each box) flies tumbling, bounces and slides to rest where it lands, and lies there; a kayak that
// comes down in the Huron floats, and can be got into and paddled as a beached one is (kayak-launches.js adopt).

// (a jolt of more than this, m/s, about 11 mph, throws it: strapped on, but only so well)
const CARGO_OFF_DV = 5;
const ROOF = new Set(['suv', 'evsuv', 'minivan', 'wagon']);
const BED = new Set(['pickup', 'evpickup']);
const BOATS = [0xd9342b, 0xf2b705, 0x1f6fb2, 0x2f9e55, 0xee6a1f, 0x16a6a6, 0x8a2f2f, 0x2c5a3a];
// what's carried: 1 a kayak, 2 a canoe (on the roof); 3 lumber, 4 a ladder, 5 boxes (on a pickup's bed)
const KAYAK = 1, CANOE = 2, LUMBER = 3, LADDER = 4, BOXES = 5;

// what car `h` (0..1) of a kind carries, and the boat's color from `h2`
function cargoOf(kind, h) {
  if (ROOF.has(kind) && BODY_SPECS[kind]?.cabin?.roofY) return h < 0.018 ? KAYAK : h < 0.03 ? CANOE : 0;
  if (BED.has(kind) && BODY_SPECS[kind]) return h < 0.025 ? LUMBER : h < 0.04 ? LADDER : h < 0.06 ? BOXES : 0;
  return 0;
}
const cargoHexOf = (h) => BOATS[Math.floor(h * 997) % BOATS.length];

// ---- the models: in their own frame, vertex colored (the boats white, tinted by their instance's color) -------------
const colored = (geo, hex) => {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'color'].includes(k)) g.deleteAttribute(k);
  return g;
};
// a hull `L` long (half), `B` wide (half) and `D` deep, keel at y 0, its ends drawn in and swept up
function hull(L, B, D, top, segs = 28) {
  const g = new THREE.SphereGeometry(1, segs, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const t = Math.min(1, Math.abs(pos.getZ(i)));
    pos.setXYZ(i, pos.getX(i) * B * (1 - 0.6 * t * t), D + pos.getY(i) * D * (1 - 0.3 * t * t) + 0.08 * t ** 3, pos.getZ(i) * L);
  }
  g.computeVertexNormals();
  if (!top) return g;
  const d = new THREE.SphereGeometry(1, segs, 4, 0, Math.PI * 2, 0, Math.PI / 2), dp = d.attributes.position;
  for (let i = 0; i < dp.count; i++) {
    const t = Math.min(1, Math.abs(dp.getZ(i)));
    dp.setXYZ(i, dp.getX(i) * B * (1 - 0.6 * t * t), D + dp.getY(i) * top * (1 - 0.3 * t * t) + 0.08 * t ** 3, dp.getZ(i) * L);
  }
  d.computeVertexNormals();
  return mergeGeometries([g, d]);
}
const SHAPES = {};
const shape = (name) => SHAPES[name] ??= ({
  // a sit-on-top touring kayak, 3.7 m, its cockpit and seat dark (as the beached ones: kayak-launches.js)
  kayak: () => mergeGeometries([colored(hull(1.85, 0.36, 0.2, 0.12), 0xffffff),
    colored(new THREE.CircleGeometry(1, 20).rotateX(-Math.PI / 2).scale(0.23, 1, 0.37).translate(0, 0.33, -0.12), 0x15171a)]),
  // an open canoe, 4.8 m, its gunwales and thwarts dark: carried upside down
  canoe: () => {
    const shell = hull(2.4, 0.45, 0.34, 0, 32);
    const inner = shell.clone().scale(0.94, 0.92, 0.985).translate(0, 0.03, 0);
    const idx = inner.index.array;
    for (let i = 0; i < idx.length; i += 3) { const t = idx[i]; idx[i] = idx[i + 2]; idx[i + 2] = t; } // (facing in)
    inner.computeVertexNormals();
    const parts = [colored(shell, 0xffffff), colored(inner, 0xe8e8e8)];
    for (const z of [-0.9, 0, 0.9]) parts.push(colored(new THREE.BoxGeometry(0.82 * (1 - 0.6 * (z / 2.4) ** 2), 0.025, 0.07).translate(0, 0.3, z), 0x3a2a1c));
    for (const s of [-1, 1]) parts.push(colored(new THREE.BoxGeometry(0.035, 0.035, 4.2).translate(s * 0.43, 0.335, 0), 0x2a2a2a));
    return mergeGeometries(parts);
  },
  // a pine 2x4, 3.6 m
  board: () => colored(new THREE.BoxGeometry(0.09, 0.04, 3.6, 1, 1, 6), 0xd9b98a),
  // an aluminium extension ladder, 3.6 m: two rails and rungs every 30 cm
  ladder: () => {
    const parts = [];
    for (const s of [-1, 1]) parts.push(colored(new THREE.BoxGeometry(0.03, 0.08, 3.6).translate(s * 0.21, 0.04, 0), 0xb8bec4));
    for (let z = -1.65; z <= 1.66; z += 0.3) parts.push(colored(new THREE.CylinderGeometry(0.016, 0.016, 0.42, 8).rotateZ(Math.PI / 2).translate(0, 0.05, z), 0xa9afb5));
    // (its feet, black rubber)
    for (const s of [-1, 1]) parts.push(colored(new THREE.BoxGeometry(0.05, 0.09, 0.08).translate(s * 0.21, 0.04, -1.79), 0x1a1a1a));
    return mergeGeometries(parts);
  },
  // a cardboard moving box (taped across its top), 0.5 x 0.4 x 0.45 m
  box: () => mergeGeometries([colored(new THREE.BoxGeometry(0.5, 0.4, 0.45).translate(0, 0.2, 0), 0xb08a5a),
    colored(new THREE.BoxGeometry(0.06, 0.004, 0.452).translate(0, 0.401, 0), 0x8a7a5e)]),
  // a roof's two crossbars, a pair of straps' black, 1.2 m apart (laid on by the boat)
  bars: () => mergeGeometries([-0.6, 0.6].map((z) => colored(new THREE.BoxGeometry(1.3, 0.035, 0.06).translate(0, 0, z), 0x17181a)))
}[name]());
// each model's half thickness lying flat, for coming to rest on the ground
const REST = { kayak: 0.0, canoe: 0.0, board: 0.02, ladder: 0.0, box: 0.0 };

// The pieces car `kind` carries as `cargo`: [shape, matrix in the car's frame]; and its roof's bars (or null)
const PLACES = {};
const _e = new THREE.Euler();
const at = (x, y, z, rx = 0, ry = 0, rz = 0) => new THREE.Matrix4().makeRotationFromEuler(_e.set(rx, ry, rz)).setPosition(x, y, z);
function placeOf(kind, cargo) {
  return PLACES[`${kind}${cargo}`] ??= (() => {
    const s = BODY_SPECS[kind];
    if (!s || !cargo) return null;
    if (cargo <= CANOE) {
      const c = s.cabin, top = Math.max(...c.roofY.map((p) => p[1]));
      const front = c.roofFront ?? c.roofY[0][0], rear = c.roofRear ?? c.roofY[c.roofY.length - 1][0];
      const z = (front + rear) / 2, y = top + 0.1;
      const pieces = cargo === KAYAK ? [['kayak', at(0, y + 0.03, z)]]
        // (upside down: its gunwales on the bars)
        : [['canoe', at(0, y + 0.37, z, 0, 0, Math.PI)]];
      return { pieces, bars: at(0, y, z) };
    }
    // on a pickup's bed cover, from just behind the cab, out past the tailgate
    const edge = s.edge, deck = s.cabin.deck;
    const topAt = (z) => {
      for (let i = 1; i < edge.length; i++) if (edge[i][0] <= z) {
        const [z0, y0] = edge[i - 1], [z1, y1] = edge[i];
        return y0 + (y1 - y0) * (z - z0) / (z1 - z0 || 1);
      }
      return edge[edge.length - 1][1];
    };
    const y = topAt((deck + s.zRear) / 2) + 0.06;
    if (cargo === LUMBER) {
      const pieces = [], zc = deck - 0.05 - 1.8;
      for (let row = 0; row < 2; row++) for (let k = 0; k < (row ? 3 : 4); k++) {
        pieces.push(['board', at((k - (row ? 1 : 1.5)) * 0.1, y + 0.02 + row * 0.04, zc + (random() - 0.5) * 0.06)]);
      }
      return { pieces, bars: null };
    }
    if (cargo === LADDER) return { pieces: [['ladder', at(0.3, y, deck - 0.05 - 1.8)]], bars: null };
    return { pieces: [['box', at(-0.35, y, deck - 0.45, 0, 0.1)], ['box', at(0.3, y, deck - 0.5, 0, -0.06)], ['box', at(0, y, deck - 1.05, 0, 0.3)],
      ['box', at(-0.3, y + 0.4, deck - 0.5, 0, 0.5)]], bars: null };
  })();
}

const material = () => new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.05, side: THREE.DoubleSide });
let mat = null;
const meshOf = (group, name, room, list) => {
  const m = new THREE.InstancedMesh(shape(name), mat ??= material(), room);
  m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(room * 3).fill(1), 3);
  Object.assign(m, { count: 0, visible: false, frustumCulled: false, name: `Cargo_${name}` });
  m.castShadow = true;
  m.receiveShadow = true;
  group.add(m);
  list.push(m);
  return m;
};
const SHAPE_NAMES = ['kayak', 'canoe', 'board', 'ladder', 'box', 'bars'];

// Many cars' cargo, drawn again each time their cars are: begin, add each, end
function createCarCargo(group, room) {
  const all = [], meshes = {};
  for (const n of SHAPE_NAMES) meshes[n] = meshOf(group, n, n === 'board' ? room * 4 : n === 'box' ? room * 3 : room, all);
  const m4 = new THREE.Matrix4(), col = new THREE.Color();
  return {
    begin() { for (const m of all) m.count = 0; },
    // (`on`: still carried; false, thrown off, the roof's bars alone)
    add(kind, cargo, hex, matrix, on = true) {
      const p = placeOf(kind, cargo);
      if (!p) return;
      if (p.bars && meshes.bars.count < room) meshes.bars.setMatrixAt(meshes.bars.count++, m4.multiplyMatrices(matrix, p.bars));
      if (!on) return;
      for (const [n, local] of p.pieces) {
        const m = meshes[n];
        if (m.count >= m.instanceMatrix.count) continue;
        m.setMatrixAt(m.count, m4.multiplyMatrices(matrix, local));
        m.setColorAt(m.count++, col.setHex(n === 'kayak' || n === 'canoe' ? hex : 0xffffff));
      }
    },
    end() {
      for (const m of all) {
        m.visible = m.count > 0;
        if (m.count) { m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true; }
      }
    }
  };
}

// One car's, as a group in its frame (the player's, a parked car taken with it on): its roof's bars and what it carries,
// less the pieces in `lost` (a bit for each, in placeOf's order: already thrown off). Each piece's mesh keeps where it
// has slid to on the bed since (stepCarried), from where it was put
function carCargoGroup(kind, cargo, hex, lost = 0) {
  const grp = new THREE.Group();
  grp.name = 'CarCargo';
  const p = placeOf(kind, cargo);
  if (!p) return grp;
  const s = BODY_SPECS[kind], load = { kind, cargo, hex, pieces: [], prev: null, jolt: 0, af: 0, as: 0, ay: 0 };
  const top = Math.max(...p.pieces.map(([, m]) => m.elements[13]));
  p.pieces.forEach(([n, local], i) => {
    const m = new THREE.Mesh(shape(n), mat ??= material());
    if (n === 'kayak' || n === 'canoe') {
      // (the boat's own color, where the instanced ones take it from their instance's)
      m.material = material();
      m.material.color.setHex(hex ?? 0xd9342b);
    }
    m.matrixAutoUpdate = false;
    m.matrix.copy(local);
    m.castShadow = m.receiveShadow = true;
    const gone = !!(lost & (1 << i));
    m.visible = !gone;
    grp.add(m);
    const x0 = local.elements[12], y0 = local.elements[13], z0 = local.elements[14];
    // (how far it can slide forward before it's against the cab, and back before it tips off the end of the bed)
    const half = n === 'box' ? 0.3 : 1.82;
    load.pieces.push({ i, n, mesh: m, base: local, x0, z0, strap: cargo <= CANOE, top: y0 >= top - 0.01, gone,
      fwd: cargo <= CANOE ? 0 : Math.max(0, s.cabin.deck - 0.02 - (z0 + half)), back: n === 'box' ? s.zRear - z0 : -0.9,
      dx: 0, dy: 0, dz: 0, vx: 0, vy: 0, vz: 0, yaw: 0, turn: random() < 0.5 ? -1 : 1 });
  });
  if (p.bars) {
    const b = new THREE.Mesh(shape('bars'), mat ??= material());
    b.applyMatrix4(p.bars);
    b.castShadow = b.receiveShadow = true;
    grp.add(b);
  }
  grp.userData.load = load;
  return grp;
}

// The player's own car's cargo, one step (`c` the car as it's driven): what's on a pickup's bed isn't tied down, so
// it rides the car's moves as loose things do. Shoved forward and back and side to side by its braking, its pulling
// away and its turns harder than it grips the bed cover (sliding up against the cab, or back over the tailgate and off
// the side), hopping on a bump, a crash or a landing, lifted and dragged back by the wind at highway speed. A boat on
// the roof is strapped down: only a hard crash or the car going over takes it. A piece that goes off the bed (or over
// the cab) is `off`'s (its index, its shape, its matrix in the world and its velocity), and lies where it lands.
const GRIP = 0.65, SLIDE = 0.55; // (pine on a bed cover: as much as it grips before it slides, and as it slides)
const _w = new THREE.Matrix4(), _t = new THREE.Matrix4(), _r = new THREE.Matrix4();
function stepCarried(grp, c, dt, off) {
  const L = grp?.userData.load;
  if (!L || dt <= 0) return;
  const sn = Math.sin(c.heading), cs = Math.cos(c.heading), y = c.position.y;
  const Vx = sn * c.speed + (c.vx || 0), Vz = cs * c.speed + (c.vz || 0);
  const pv = L.prev;
  const Vy = pv ? (y - pv.y) / dt : 0;
  // (nothing learnt from a car put somewhere new: a teleport, getting in)
  if (!pv || Math.hypot(c.position.x - pv.x, c.position.z - pv.z) > (Math.hypot(Vx, Vz) + Math.hypot(pv.vx, pv.vz)) * dt + 1.5) {
    L.prev = { x: c.position.x, y, z: c.position.z, vx: Vx, vy: 0, vz: Vz, heave: c.heaveVel || 0 };
    return;
  }
  // the car's change of speed this step, in its own frame (forward, to its right, up): the load feels it backwards
  let ax = (Vx - pv.vx) / dt, az = (Vz - pv.vz) / dt, ay = c.airborne && !c.tumble ? -9.8 : (Vy - pv.vy) / dt;
  ay = Math.max(-9.8, Math.min(200, ay));
  // (eased over a tenth of a second, as the springs pass it on: a crash's whole shove still gets through)
  const ease = Math.min(1, dt / 0.1);
  L.af += (ax * sn + az * cs - L.af) * ease;
  L.as += (ax * cs - az * sn - L.as) * ease;
  L.ay += (ay - L.ay) * ease;
  const af = L.af, as = L.as;
  ay = L.ay;
  const press = Math.max(0, 9.8 + ay); // (how hard the bed holds it down: nothing in the air)
  const bump = Math.max(0, (c.heaveVel || 0) - pv.heave);
  const fast = Math.max(0, c.speed - 27); // (past 60 mph the wind gets under it)
  // over on its side or its roof, everything goes
  const over = c.tumble && Math.cos(c.airRoll || 0) * Math.cos(c.airPitch || 0) < 0.45;
  const jolt = L.jolt;
  L.jolt = 0;
  for (const P of L.pieces) {
    if (P.gone) continue;
    let gone = over;
    if (P.strap) gone ||= jolt > CARGO_OFF_DV;
    else {
      // up off the bed: a bump, a jolt, a hard landing (the bed coming up under it fast) or the wind
      if (P.dy === 0) {
        let hop = bump > 0.2 ? bump * (0.5 + random() * 0.8) : 0;
        if (jolt > 2) hop += jolt * (0.08 + random() * 0.1);
        if (ay > 40) hop += Math.min(3, ay * 0.012) * (0.4 + random() * 0.8);
        if (fast > 0 && random() < fast * fast * (P.top ? 0.004 : 0.0012) * (P.n === 'box' ? 2.5 : 1) * dt) { hop += 0.3 + random() * 0.6 + fast * 0.03; P.vz -= 0.2 + fast * 0.03; }
        if (hop > 0.15) P.vy = hop;
      }
      // pushed by the car's change of speed, as far as it slides (held while it grips)
      let rx = -as, rz = -af - (P.dy > 0 ? 0.0025 : 0.0004) * c.speed * Math.abs(c.speed) * (P.n === 'box' ? 2 : 1);
      if (P.dy > 0 || P.vy > 0) {
        P.vy -= (9.8 + ay) * dt;
      } else {
        const v = Math.hypot(P.vx, P.vz), r = Math.hypot(rx, rz);
        // (held where it is while the bed grips it; sliding, slowed by it, never turned round by it)
        if (v < 0.05 && r < GRIP * press) { rx = rz = 0; P.vx = P.vz = 0; }
        else {
          const ux = v >= 0.05 ? P.vx / v : rx / r, uz = v >= 0.05 ? P.vz / v : rz / r, f = SLIDE * press;
          if (v >= 0.05 && v < f * dt && r < GRIP * press) { rx = rz = 0; P.vx = P.vz = 0; }
          else { rx -= ux * f; rz -= uz * f; }
        }
      }
      P.vx += rx * dt; P.vz += rz * dt;
      const k = Math.hypot(P.vx, P.vz);
      if (k > 30) { P.vx *= 30 / k; P.vz *= 30 / k; }
      P.dx += P.vx * dt; P.dz += P.vz * dt; P.dy += P.vy * dt;
      if (P.dy <= 0) { P.dy = 0; P.vy = P.vy < -1.2 ? -P.vy * 0.3 : 0; }
      // (a long board slewing a little as it slides)
      P.yaw = Math.max(-0.35, Math.min(0.35, P.yaw + P.turn * (Math.abs(P.vx) + Math.abs(P.vz) * 0.3) * dt * (P.n === 'box' ? 1.2 : 0.25)));
      // against the cab: stopped there, or thrown up over it if it hit hard
      if (P.dz > P.fwd) {
        if (P.vz > 6) { P.vy = Math.max(P.vy, P.vz * 0.45); gone = true; }
        else { P.dz = P.fwd; P.vz = -P.vz * 0.2; }
      }
      // off the back (past where it tips) or a side
      gone ||= P.dz < P.back || Math.abs(P.x0 + P.dx) > 0.9 || P.dy > 1.2;
    }
    const m = P.mesh;
    m.matrix.copy(_t.makeTranslation(P.dx, P.dy, P.dz)).multiply(P.base).multiply(_r.makeRotationY(P.yaw));
    if (!gone) continue;
    P.gone = true;
    m.visible = false;
    m.updateWorldMatrix(true, false);
    _w.copy(m.matrixWorld);
    // its own way across the bed added to the car's
    off?.(P.i, P.n, L.hex, _w, Vx + P.vx * cs + P.vz * sn, Vy + P.vy + (over ? 1.5 : 0), Vz - P.vx * sn + P.vz * cs);
  }
  L.prev = { x: c.position.x, y, z: c.position.z, vx: Vx, vy: Vy, vz: Vz, heave: c.heaveVel || 0 };
}
// how many pieces are still on
const carriedLeft = (grp) => grp?.userData.load?.pieces.filter((p) => !p.gone).length ?? 0;

// Pieces thrown off cars: each flies tumbling as a ball does, bounces off the ground and slides, settles flat and lies
// there (the oldest let go past MAX_LOOSE). One that comes down on the river floats; a kayak there is `onFloat`'s
// (kayak-launches.js adopt: from then on drawn and taken as a beached one).
const MAX_LOOSE = 48;
function createLooseCargo(scene, { onFloat = null } = {}) {
  // (made again with a change of the code: the last one's let go of, its shapes shared with the parked cars' kept)
  for (const old of scene.children.filter((c) => c.name === 'LooseCargo')) {
    scene.remove(old);
    old.traverse((o) => { if (o.isInstancedMesh) o.dispose(); });
  }
  const group = new THREE.Group();
  group.name = 'LooseCargo';
  scene.add(group);
  const all = [], meshes = {};
  for (const n of SHAPE_NAMES) if (n !== 'bars') meshes[n] = meshOf(group, n, MAX_LOOSE, all);
  const loose = [];
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), dq = new THREE.Quaternion(), ax = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(), flat = new THREE.Quaternion(), col = new THREE.Color();
  const p3 = new THREE.Vector3(), s3 = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), fw = new THREE.Vector3();
  let dirty = false;

  // one piece (`n`, a boat's `hex`) at `matrix` in the world, going (vx, vy, vz)
  function tossOne(n, hex, matrix, vx, vy, vz, spread = 0) {
    matrix.decompose(p3, q, s3);
    loose.push({ n, hex, x: p3.x, y: p3.y, z: p3.z, q: q.clone(),
      vx: vx * (0.85 + random() * 0.3) + (random() - 0.5) * spread, vy: vy * (0.8 + random() * 0.4), vz: vz * (0.85 + random() * 0.3) + (random() - 0.5) * spread,
      ax: random() - 0.5, ay: (random() - 0.5) * 0.6, az: random() - 0.5, w: (n === 'kayak' || n === 'canoe' ? 2 : 5) + random() * 4,
      still: false, float: false, bounces: 0 });
    while (loose.length > MAX_LOOSE) loose.shift();
    dirty = true;
  }

  // car `kind`'s `cargo` (its boat `hex`) off it, drawn at `carMatrix`, going (vx, vy, vz)
  function toss(kind, cargo, hex, carMatrix, vx, vy, vz) {
    const p = placeOf(kind, cargo);
    if (!p) return 0;
    for (const [n, local] of p.pieces) tossOne(n, hex, m4.multiplyMatrices(carMatrix, local), vx, vy, vz, n === 'board' || n === 'box' ? 1.6 : 0.6);
    return p.pieces.length;
  }

  function update(dt) {
    let moving = false;
    for (let i = loose.length - 1; i >= 0; i--) {
      const L = loose[i];
      if (L.still) continue;
      moving = true;
      const wet = riverDepth(L.x, L.z) > 0.25, water = wet ? waterLevel(L.x, L.z) : null;
      // (a canoe over on its gunwales stands as high as it's deep, rising onto them as it turns over, not at a jump;
      // one afloat sits a little down in the water)
      const over = L.n === 'canoe' ? 0.36 * Math.min(1, Math.max(0, -up.set(0, 1, 0).applyQuaternion(L.q).y)) : 0;
      const floor = (wet && water != null ? water - 0.07 : groundHeight(L.x, L.z)) + REST[L.n] + over;
      L.vy -= 9.8 * dt;
      L.x += L.vx * dt; L.y += L.vy * dt; L.z += L.vz * dt;
      if (L.w > 0.05) { ax.set(L.ax, L.ay, L.az).normalize(); L.q.premultiply(dq.setFromAxisAngle(ax, L.w * dt)); }
      if (L.y > floor) continue;
      L.y = floor;
      if (wet) {
        // on the water: it settles, rocking to rest the right way up, its way through the water dying away
        const k = Math.exp(-2.2 * dt);
        L.vx *= k; L.vz *= k; L.vy = 0; L.w *= Math.exp(-4 * dt);
        if (!L.float) { L.float = true; L.bounces = 9; }
      } else if (L.vy < -1.5 && L.bounces < 3) {
        L.bounces++;
        L.vy = -L.vy * 0.3;
        L.vx *= 0.6; L.vz *= 0.6; L.w *= 0.6;
        continue;
      } else {
        // sliding to a stop
        L.vy = 0;
        const k = Math.exp(-4 * dt);
        L.vx *= k; L.vz *= k; L.w *= Math.exp(-6 * dt);
      }
      // laid flat (a canoe on its gunwales or its keel, whichever it's nearer), its heading kept
      up.set(0, 1, 0).applyQuaternion(L.q);
      fw.set(0, 0, 1).applyQuaternion(L.q);
      const yaw = Math.atan2(fw.x, fw.z);
      flat.setFromAxisAngle(Y, yaw);
      if (L.n === 'canoe' && up.y < 0 && !L.float) flat.multiply(dq.setFromAxisAngle(fw.set(0, 0, 1), Math.PI));
      L.q.slerp(flat, 1 - Math.exp(-6 * dt));
      if (Math.hypot(L.vx, L.vz) < 0.12 && L.w < 0.3 && L.q.angleTo(flat) < 0.02) {
        L.q.copy(flat);
        L.still = true;
        L.yaw = yaw;
        if (L.float && L.n === 'kayak' && onFloat?.(L.x, L.z, yaw, L.hex)) { loose.splice(i, 1); }
      }
    }
    if (moving || dirty) draw();
    dirty = false;
  }

  function draw() {
    for (const m of all) m.count = 0;
    for (const L of loose) {
      const m = meshes[L.n];
      m.setMatrixAt(m.count, m4.compose(p3.set(L.x, L.y, L.z), L.q, one));
      m.setColorAt(m.count++, col.setHex(L.n === 'kayak' || L.n === 'canoe' ? L.hex : 0xffffff));
    }
    for (const m of all) {
      m.visible = m.count > 0;
      if (m.count) { m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true; m.boundingSphere = null; }
    }
  }

  function reset() { loose.length = 0; dirty = true; draw(); }

  return { toss, tossOne, update, reset, loose };
}

export { CARGO_OFF_DV, cargoOf, cargoHexOf, createCarCargo, createLooseCargo, carCargoGroup, stepCarried, carriedLeft };
