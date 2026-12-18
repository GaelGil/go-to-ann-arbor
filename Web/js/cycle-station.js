// The three campus e-bike stations. The screen is a surface of the
// kiosk. The row, solar unit and screen use a single material.
import * as THREE from 'three/webgpu';
import { attribute, mix, texture } from 'three/tsl';
import { metalwork, lettering } from './metalwork.js';
import { MOBILE } from './device-tier.js';

const midnight = 0x172d42, enamel = 0x244f67, edge = 0xaab5b8, black = 0x12191e;
const mint = 0x5be5c2;
const coat = { rough: .44, metal: .25 }, rubber = { rough: .74, metal: .02 };
const trim = { rough: .33, metal: .69 }, marker = { rough: .29, metal: .08, shine: .39 };
const lcd = { rough: .19, metal: .22, shine: .76, kind: 255 };

// One continuous tube, quarter-circle bends into a flat link. Both
// collars weld to a broad, slightly bevelled plate on the paving.
export function standGeometry() {
  const steel = 0xb9c5ca, a = metalwork();
  const ring = (x, y, t) => Array.from({ length: 8 }, (_, i) => {
    const r = .027 * Math.cos(i * Math.PI / 4);
    return [x + r * Math.cos(t), y + r * Math.sin(t), .027 * Math.sin(i * Math.PI / 4)];
  });
  const rows = [ring(-.34, .027, Math.PI)];
  for (let i = 0; i <= 8; ++i) {
    const t = (8 - i) * Math.PI / 8;
    const corner = x => ring(x + .13 * Math.cos(t), .71 + .13 * Math.sin(t), t);
    if (i <= 4) rows.push(corner(-.21));
    if (i >= 4) rows.push(corner(.21));
  }
  rows.push(ring(.34, .027, 0));
  a.skin(rows, steel);
  for (const x of [-.34, .34]) {
    a.rod([x,-.016,0], [x,.025,0], .084, 0x74838a, trim, 8, .077);
    a.rod([x,.025,0], [x,.048,0], .047, 0x94a3ab, trim, 8, .029, false);
    a.rod([x,.608,0], [x,.659,0], .028, 0x2e5876, coat, 8, .028, false);
  }
  return a.geometry();
}

// A bent U can twist almost a quarter turn under the bumper.
// Let the tube lie flat instead of balancing on a foot plate.
const fallen = new THREE.Matrix4(), twist = new THREE.Matrix4();
function poseStand(turn, log, place) {
  const [mesh, index] = this.parts;
  fallen.multiplyMatrices(turn, this.start);
  if (!log) {
    const t = Math.min(1, this.angle / this.rest);
    fallen.multiply(twist.makeRotationY(this.twist * t * t * (3 - 2 * t)));
    // Either shoe or a wheel clamp may touch first. Find the bottom
    // of the actual outline as it rolls over.
    const e = fallen.elements, p = mesh.geometry.attributes.position.array;
    let lowest = Infinity;
    for (let i = 0; i < p.length; i += 3) {
      lowest = Math.min(lowest, e[1] * p[i] + e[5] * p[i + 1] + e[9] * p[i + 2]);
    }
    e[13] = this.g - lowest * Math.sin(this.angle);
  }
  place(mesh, index, fallen);
}

function releaseStand(speed) {
  this.start = new THREE.Matrix4();
  this.parts[0].getMatrixAt(this.parts[1], this.start);
  this.spin = Math.min(13, 3.2 + .71 * speed / this.height);
  if (!this.log) {
    const turn = Math.atan2(this.dx, this.dz) - this.yaw;
    this.twist = Math.atan(Math.tan(this.kind === 'rack' ? turn : turn - Math.PI / 2));
    this.rest = Math.PI / 2;
  }
  this.release?.(this.dx, this.dz, speed);
}

// The terminal is taller than a car. The bumper follows the case
// while it falls, then the tread rides over the case and solar mast.
// Share the same pivot, twist and contact points as the visible part.
function tipKiosk() {
  const { x, z, g, dx, dz, yaw } = this;
  const stem = [[0, .21], [1.49, .21], [1.61, .05], [2.67, .05]].map(([h, r]) =>
    Object.assign(new THREE.Vector3(x, g + h, z), { r }));
  const twist = Math.atan(Math.tan(Math.atan2(dx, dz) - yaw));
  return { stem, points: stem.map(p => Object.assign(p.clone(), { r: p.r })), clear: false, slide: 0,
    rise: .225, rest: Math.PI / 2 - .045, twist, reach: 2.76, width: .54 };
}

// Each stand has its own oriented footprint. One long wall around
// the whole row would keep players from riding between the stands.
export function fixture(mesh, index, m, yaw, kind, hx, hz, height, release) {
  mesh.setMatrixAt(index, m);
  const cs = Math.cos(yaw), sn = Math.sin(yaw);
  const ex = Math.abs(cs) * hx + Math.abs(sn) * hz, ez = Math.abs(sn) * hx + Math.abs(cs) * hz;
  const x = m.elements[12], g = m.elements[13], z = m.elements[14];
  const knock = { kind, x, g, z, yaw, height, r: Math.max(hx, hz), down: false,
    parts: [mesh, index], pose: poseStand, out: releaseStand, release };
  if (kind === 'cycleKiosk') { knock.trunk = .236; knock.fall = tipKiosk; }
  return { minX: x - ex, maxX: x + ex, minZ: z - ez, maxZ: z + ez, minY: g - .04, maxY: g + height,
    obb: { cx: x, cz: z, cs, sn, hx, hz }, thin: true, cycleStand: true, knock };
}

function artwork() {
  const { map, tile } = lettering('Campus e-bike share', 1024, 512);
  // Only update one tile, when a bike leaves its dock or power goes out.
  function display(name) {
    const cells = tile(336, 288, () => {});
    let last = null;
    function paint(status) {
      if (status === last) return;
      last = status;
      const g = map.image.getContext('2d'), w = 328, h = 280;
      g.save();
      g.translate(cells[0] * 1024, cells[1] * 512);
      g.fillStyle = '#09141e';
      g.fillRect(0, 0, w, h);
      if (status) {
        g.fillStyle = '#13354b';
        g.fillRect(0, 0, w, 53);
        g.fillStyle = '#f0fbff';
        g.font = 'bold 23px Arial';
        g.fillText(name, 17, 35);
        g.font = 'bold 22px Arial';
        g.fillStyle = '#7deed3';
        const ready = status.split('1').length - 1;
        g.fillText('E-BIKES', 19, 101);
        g.font = 'bold 76px Arial';
        g.fillStyle = '#f3faff';
        g.fillText(ready.toString(), 16, 175);
        // A bicycle pictogram, drawn at the screen's own resolution.
        g.strokeStyle = '#88ebd1';
        g.lineWidth = 6;
        g.lineJoin = g.lineCap = 'round';
        for (const x of [183, 275]) {
          g.beginPath();
          g.arc(x, 145, 29, 0, Math.PI * 2);
          g.stroke();
        }
        g.beginPath();
        g.moveTo(183, 145);
        for (const [x, y] of [[210, 102], [259, 102], [225, 145], [183, 145], [225, 145],
          [204, 87], [191, 87], [215, 87]]) g.lineTo(x, y);
        g.moveTo(275, 145);
        g.lineTo(254, 81);
        g.lineTo(269, 81);
        g.stroke();
        g.font = 'bold 16px Arial';
        g.fillStyle = '#c1d7df';
        g.fillText(ready ? 'READY TO RIDE' : 'NO BIKES AVAILABLE', 19, 215);
        const u = (w - 32) / status.length;
        for (let i = 0; i < status.length; i++) {
          g.fillStyle = status[i] === '1' ? '#72eaca' : '#284257';
          g.fillRect(18 + u * i, 231, u - 5, 26);
        }
        // Battery and charge indicator above the bike.
        g.fillStyle = '#76d9c4';
        g.fillRect(286, 20, 23, 13);
        g.fillRect(310, 24, 3, 5);
      }
      g.restore();
      map.needsUpdate = true;
    }
    return { cells, paint };
  }
  return { map, display, tile };
}

// A folded sheet with rolled corners. Use separate end faces so
// the bevel catches sunlight without rounding off the flat panels.
function casework(a, x, y, z, w, h, d, c, finish, bevel = .02) {
  const r = Math.min(w * .28, d * .28, bevel);
  const u = w / 2, v = d / 2;
  const loop = [[u, v-r], [u-r, v], [-u+r, v], [-u, v-r], [-u, -v+r], [-u+r, -v], [u-r, -v], [u, -v+r]];
  const rows = [y - h/2, y + h/2].map(level => loop.map(([i, j]) => [x+i, level, z+j]));
  for (let i = 0; i < 8; i++) {
    const j = (i + 1) % 8;
    a.face(rows[0][i], rows[1][i], rows[1][j], rows[0][j], c, finish);
  }
  a.cap(rows[0], c, finish);
  a.cap(rows[1], c, finish, true);
}

function post() {
  const a = metalwork();
  casework(a, 0, .045, 0, .334, .094, .34, black, rubber);
  casework(a, 0, .485, -.06, .25, .806, .142, midnight, coat);
  // Two jaws either side of the wheel, with an open channel
  // through the middle. The tyre reaches the stop at z = .04.
  for (const side of [-1, 1]) {
    const x = .086 * side;
    casework(a, x, .485, .038, .095, .77, .181, enamel, coat);
    casework(a, x, .421, .18, .086, .179, .217, black, rubber);
    a.box(.062, .107, .025, x, .421, .288, 0x586c72, coat);
    a.box(.013, .735, .018, side * .128, .484, .085, edge, trim);
  }
  casework(a, 0, .844, .004, .269, .15, .285, midnight, coat);
  casework(a, 0, .924, .004, .269, .016, .285, mint, marker);
  casework(a, 0, .959, .004, .281, .054, .299, black, rubber);
  casework(a, 0, .991, .004, .26, .018, .275, 0x737f86, trim);
  a.box(.09, .065, .014, 0, .852, .151, 0x061214, rubber);
  a.box(.048, .012, .008, 0, .857, .16, mint, marker);
  return a.geometry();
}

function terminal(screen) {
  const a = metalwork();
  casework(a, 0, .05, 0, .624, .115, .44, black, rubber, .04);
  casework(a, 0, .466, 0, .526, .731, .33, midnight, coat, .036);
  casework(a, 0, .817, 0, .538, .026, .353, edge, trim);
  casework(a, 0, 1.177, 0, .574, .695, .36, enamel, coat, .041);
  casework(a, 0, 1.517, 0, .578, .022, .364, mint, coat);
  casework(a, 0, 1.558, .029, .6, .061, .429, midnight, coat);
  // The service door, small air vents and security screws.
  a.box(.403, .549, .019, 0, .448, .166, black, rubber);
  a.box(.383, .529, .022, 0, .448, .17, 0x254150, coat);
  for (let i = 0; i < 6; i++) a.box(.24, .009, .018, 0, .309 + .028 * i, .181, 0x0f2028, rubber);
  for (const x of [-.161, .161]) for (const y of [.218, .679]) {
    a.rod([x, y, .179], [x, y, .19], .007, edge, trim);
  }
  // A dark glass recess and a shallow rain lip above the readout.
  a.box(.478, .437, .034, 0, 1.238, .183, 0x627179, trim);
  a.box(.464, .419, .032, 0, 1.238, .192, black, rubber);
  a.box(.491, .019, .093, 0, 1.458, .203, midnight, coat);
  a.face([-.209, 1.06, .209], [.209, 1.06, .209], [.209, 1.416, .209], [-.209, 1.416, .209],
    0xffffff, lcd, screen);
  casework(a, 0, .929, .192, .15, .112, .048, black, rubber);
  a.box(.076, .011, .009, 0, .956, .217, mint, marker);
  for (const x of [-.207, .207]) a.rod([x, .927, .183], [x, .927, .202], .017, edge, trim, 10);
  // Tilted photovoltaic cells, rim and two braces to the mast.
  a.rod([0, 1.58, -.027], [0, 2.627, -.027], .047, 0x6d7a84, trim, 12);
  for (const s of [-1, 1]) a.rod([0, 2.344, -.027], [s*.289, 2.616, -.027], .018, edge, trim);
  const p = (x, z, h = 0) => [x, 2.65 - .31 * z + h, z + .31 * h];
  const corners = [[-.532, .327], [.532, .327], [.532, -.327], [-.532, -.327]];
  const frame = h => corners.map(([x,z]) => p(x,z,h));
  a.skin([frame(-.046), frame(0)], edge, trim, true, true);
  a.cap(frame(-.046), 0x39434a, coat, true);
  a.cap(frame(0), 0x7d8994, trim);
  for (let i = 0; i < 8; ++i) for (let j = 0; j < 4; ++j) {
    const x = -.511 + i * .128, z = .304 - j * .153;
    a.face(p(x,z,.002), p(x+.124,z,.002), p(x+.124,z-.149,.002), p(x,z-.149,.002), 0x142542, { metal: .39, rough: .2 });
  }
  return a.geometry();
}

// Precast bays, following the grade. Paint the wheels' soft contact
// stains and grit once in the spare part of the screen atlas.
function concrete(tile, track) {
  return tile(208, 216, (g, w, h) => {
    g.fillStyle = '#b3b2a9';
    g.fillRect(0, 0, w, h);
    let seed = track ? 5417 : 723;
    const noise = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    for (let i = 0; i < 5300; ++i) {
      g.fillStyle = i & 1 ? 'rgba(54,42,28,.105)' : 'rgba(255,255,253,.215)';
      g.fillRect(noise() * w, noise() * h, 1 + noise() * 2, 1 + noise() * 1.4);
    }
    g.strokeStyle = '#827f76';
    g.lineWidth = 3;
    g.strokeRect(0, 0, w, h);
    g.strokeStyle = '#cccac1';
    g.lineWidth = 1.6;
    g.strokeRect(2.4, 2.4, w - 4.8, h - 4.8);
    if (!track) return;
    const stain = g.createLinearGradient(w * .35, 0, w * .65, 0);
    stain.addColorStop(0, 'rgba(54,43,33,0)');
    stain.addColorStop(.5, 'rgba(54,43,33,.16)');
    stain.addColorStop(1, 'rgba(54,43,33,0)');
    g.fillStyle = stain;
    g.fillRect(w * .35, 0, w * .3, h);
  });
}

function landing(r, floor, bay, end) {
  const a = metalwork(), sn = Math.sin(r.yaw), cs = Math.cos(r.yaw);
  const p = (u, d, h = 0) => {
    const x = r.x + u * sn + d * cs, z = r.z + u * cs - d * sn;
    return [x - r.x, floor(x, z) - r.g + h, z - r.z];
  };
  const edge = (u, d, v, b) => a.face(p(u,d,-.06), p(v,b,-.06), p(v,b), p(u,d), 0x898984, rubber);
  for (let i = -1; i < r.n; ++i) {
    const u = i - r.n / 2 + (i < 0 ? -.18 : 0), v = i + 1 - r.n / 2;
    for (const d of [-.355, .525, 1.405]) {
      const b = d + .88;
      a.face(p(v,b), p(u,b), p(u,d), p(v,d), 0xffffff,
        { kind: 255, rough: .89, metal: .01 }, i < 0 || d < 0 ? end : bay);
      if (i < 0) edge(u,b,u,d);
      if (i === r.n - 1) edge(v,d,v,b);
    }
    edge(v,2.285,u,2.285);
    edge(u,-.355,v,-.355);
    // Guide rails stay bolted to the pavement if a post is broken.
    if (i >= 0) for (const side of [-1, 1]) {
      const at = (u + v) / 2 + side * .079;
      a.rod(p(at,.12,.028), p(at,.907,.028), .029, 0x576268, trim, 6);
    }
  }
  return a.geometry();
}

export function cycleStations(group, racks, floor, obstacles, dislodge) {
  const stations = racks.filter(r => r.dock);
  if (!stations.length) return;
  const { map, display, tile } = artwork();
  const mat = new THREE.MeshStandardNodeMaterial();
  const f = attribute('finish', 'vec4');
  const albedo = mix(attribute('color', 'vec3'), texture(map).rgb, f.b);
  mat.colorNode = albedo;
  mat.roughnessNode = f.r;
  mat.metalnessNode = f.g;
  mat.emissiveNode = albedo.mul(f.a);
  const create = (g, n, name) => {
    const mesh = new THREE.InstancedMesh(g, mat, n);
    mesh.name = name;
    if (MOBILE) mesh.userData.cullDistance = 1500;
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };
  const docks = create(post(), stations.reduce((n, r) => n + r.n, 0), 'Cycle docks');
  const screens = stations.map((r, i) => display(['EAST DIAG', 'WEST DIAG', 'HATCHER'][i] ?? 'ANN ARBOR'));
  const bay = concrete(tile, true), end = concrete(tile, false);
  docks.userData.keepArrays = true; // support as a clamp tips
  const m = new THREE.Matrix4();
  let index = 0;
  for (const [i, r] of stations.entries()) {
    const face = r.yaw + Math.PI / 2;
    const panel = screens[i];
    const pad = create(landing(r, floor, bay, end), 1, 'Dock landing');
    pad.setMatrixAt(0, m.makeTranslation(r.x, r.g, r.z));
    pad.castShadow = false;
    const kiosk = create(terminal(panel.cells), 1, 'E-bike share');
    const pose = d => {
      const x = r.x + Math.sin(r.yaw) * d, z = r.z + Math.cos(r.yaw) * d;
      return m.makeRotationY(face).setPosition(x, floor(x, z), z);
    };
    let powered = true;
    obstacles.push(fixture(kiosk, 0, pose(-(r.n - 1) * .5 - 1.2), face, 'cycleKiosk', .29, .21, 2.75, () => {
      powered = false;
      panel.paint('');
    }));
    for (let k = 0; k < r.n; k++) {
      const s = r.slots.find(b => b.dock === k);
      obstacles.push(fixture(docks, index++, pose(k - (r.n - 1) * .5), face, 'cycleDock', .14, .145, 1,
        s && ((dx, dz, v) => dislodge(s, dx, dz, v))));
    }
    const occupied = Array(r.n).fill('0');
    for (const s of r.slots) {
      occupied[s.dock] = '1';
      s.release = () => {
        occupied[s.dock] = '0';
        if (powered) panel.paint(occupied.join(''));
      };
    }
    panel.paint(occupied.join(''));
  }
}
