// Washtenaw Dairy, looking south from the diagonal door on Madison.
// The east wall is on the left, the dipping cases on the right.
// See the walk-in specification in more-landmarks.js for seats and doors.
import * as THREE from 'three/webgpu';
import { ORIGIN_X as X, ORIGIN_Z as Z, CEILING, FRONT, tables, chairs } from './dairy-layout.js';
import { chrome, dairyBatch, enamel, light } from './dairy-surface.js';
import { serviceCounter, prepWall, cooler, tableSnacks } from './dairy-display.js';

const oak = 0x814122, edge = 0x422119, red = 0xcb2826, steel = 0xbac2c2, cream = 0xfff1d2;

// Through the windows from across the road. No atlas or detailed stock
// needed until someone actually comes near this corner.
function distant(B, floor) {
  const box = (a, b, h, s, t, color, m = B.room, base = 0) =>
    B.box(X + a, X + b, floor + base, floor + h, Z + s, Z + t, color, m);
  const white = [.92, .89, .84], dark = [.22, .18, .14], ruby = [.76, .12, .09];
  box(3.38, FRONT, .91, .5, 16.3, white);
  box(3.5, FRONT, 1.36, 1.6, 11.99, white, B.see, .91);
  box(3.38, 3.7, 1.4, 1.6, 11.99, [.52, .5, .46], B.room, 1.34);
  box(.72, 1.52, .95, 2.3, 14, [.58, .48, .35]);
  box(.72, .88, 2.76, 3.52, 8.07, [.4, .32, .25], B.room, 1.54);
  box(5.42, 7.48, 2.26, 15.43, 16.3, dark);
  box(5.49, 7.41, 2.09, 15.41, 15.44, [.69, .71, .66], B.lit, .28);
  box(9.29, 10.45, 1.92, 9.57, 11.25, [.42, .28, .13]);
  for (const { x, z, w, d } of tables) box(x - w / 2, x + w / 2, .76, z - d / 2, z + d / 2, white, B.room, .7);
  for (const { x, z, booth } of chairs) {
    const d = booth ? .67 : .22;
    box(x - .21, x + .21, booth ? 1.1 : .87, z - d, z + d, ruby);
  }
  for (const z of [2, 5.5, 9.2, 12.9, 15.3]) box(5.8, 6.35, CEILING, z - .56, z + .56, white, B.lit, CEILING - .02);
}

// One continuous floor all the way into the cut corner. Ceiling lights
// sit just below the grid and have a shallow reveal.
function shell({ body, art, slab, west }, ring) {
  const pts = [];
  for (let i = 0; i < ring.length; i += 2) pts.push(new THREE.Vector2(ring[i] - X, ring[i + 1] - Z));
  for (const t of THREE.ShapeUtils.triangulateShape(pts, [])) {
    for (const [y, tile, face] of [[-.004, art.floor, enamel], [CEILING, art.ceiling, { metal: 0, shine: .16 }]]) {
      const p = t.map(i => pts[i]);
      const [u, v, w, h] = tile;
      body.triangle(...p.map(q => [q.x, y, q.y]), 0xffffff, face,
        ...p.map(q => [u + w * q.x / 11, v + h * q.y / 17]));
    }
  }
  for (const x of [2.185, 5.845, 9.505]) for (const z of [1.88, 5.54, 9.2, 12.86, 15.3]) {
    if (x > 9 && z < 2) continue; // cropped by the angled entrance
    slab(x - .3, x + .3, CEILING - .029, CEILING, z - .603, z + .603, 0xb1aaa0);
    const p = (dx, dz) => [x + dx, CEILING - .031, z + dz];
    body.face(p(-.276, -.57), p(.276, -.57), p(.276, .57), p(-.276, .57), 0xfffbee, light);
  }
  slab(0, .72, 0, CEILING, .73, 16.38, oak);
  for (let i = 0; i < 4; i++) west(.73, 2.55 + i * 3.97, 0, 3.97, CEILING, art.wood);
}

// Reuse the actual jambs, sills and lintels. Inset is measured inward
// from each surveyed facade, so no panel spans a window or moving leaf.
function paneling({ body, art }, floor, [e, start, end, holes]) {
  const P = (u, y, d) => [e.ax - X + u * e.tx - e.nx * d, y, e.az - Z + u * e.tz - e.nz * d];
  const right = e.tz * e.nx - e.tx * e.nz > 0 ? 1 : -1;
  function face(a, b, y, top, d, col, tile, f = enamel) {
    if (right < 0) [a, b] = [b, a];
    body.face(P(a, y, d), P(b, y, d), P(b, top, d), P(a, top, d), col, f, tile);
  }
  const trim = (a, b, y, top) => {
    face(a, b, y, top, .365, edge);
    face(a, b, y + .009, top - .009, .369, oak);
  };
  function panel(a, b, y, top) {
    if (a >= b || y >= top) return;
    const [u, v, w, h] = art.wood;
    for (let s = a; s < b; s += 4) {
      const span = Math.min(b - s, 4);
      face(s, s + span, y, top, .334, 0xffffff, [u, v + h * (1 - top / CEILING), w * span / 4, h * (top - y) / CEILING]);
    }
    if (y === 0) trim(a, b, 0, .135);
  }
  let prev = start;
  for (const [a, b, low, high] of holes) {
    if (a >= end) continue;
    const y = low - floor, top = high - floor;
    panel(prev, a, 0, CEILING);
    panel(a, b, 0, y);
    panel(a, b, top, CEILING);
    trim(a - .073, a, y, top); trim(b, b + .073, y, top);
    trim(a - .073, b + .073, top, top + .074);
    if (y > 0) trim(a - .073, b + .073, y - .085, y);
    else face((a + b) / 2 - .21, (a + b) / 2 + .21, top + .16, top + .342, .363, 0xffffff, art.exit, light);
    prev = b;
  }
  panel(prev, end, 0, CEILING);
  trim(start, end, CEILING - .048, CEILING);
  return (u, y, w, h, tile, f = enamel) => {
    face(u - w / 2 - .025, u + w / 2 + .025, y - .025, y + h + .025, .378, 0x342018);
    face(u - w / 2, u + w / 2, y, y + h, .384, 0xffffff, tile, f);
  };
}

function dining({ art, body, slab, cylinder }) {
  for (const { x, z, w, d, booth } of tables) {
    cylinder(x, 0, z, .29, .25, .04, 0x29231e, enamel, 24);
    cylinder(x, .04, z, .055, .055, .68, steel, chrome);
    slab(x - w / 2, x + w / 2, .694, .756, z - d / 2, z + d / 2, booth ? steel : oak, chrome);
    const p = (a, b) => [x + a * w, .76, z + b * d];
    body.face(p(-.5, .5), p(.5, .5), p(.5, -.5), p(-.5, -.5), booth ? cream : 0xe3b37b, enamel);
    // Napkin dispenser and its little chrome lip.
    slab(x - .09, x + .09, .76, .91, z - .072, z + .072, steel, chrome);
    slab(x - .07, x + .07, .78, .884, z - .076, z + .076, 0x30261c);
    slab(x - .062, x + .062, .79, .873, z - .079, z + .079, 0xfffdf2);
  }
  for (const { x, z, fx, fz, booth } of chairs) {
    if (booth) {
      slab(x - .248, x + .248, .02, .38, z - .637, z + .637, 0x4a1916);
      // Rounded waterfall edge on the seat, piping on the vinyl back.
      const roll = (a, h, r, col) => body.rod([x + fx * a, h, z - .65], [x + fx * a, h, z + .65], r, col, enamel, 14);
      slab(x - .225, x + .225, .346, .47, z - .65, z + .65, red);
      roll(.223, .407, .063, red);
      const back = x - fx * .221;
      slab(back - .074, back + .074, .07, 1.067, z - .65, z + .65, 0xa21a19);
      for (let j = 0; j < 10; j++) cylinder(x - fx * .164, .46, z - .585 + j * .13, .071, .066, .59, red, enamel, 10);
      roll(-.215, 1.042, .083, red);
      roll(-.14, 1.058, .012, 0xf5c89c);
      continue;
    }
    const rod = (a, b, r = .017) => body.rod(a, b, r, red, enamel, 8);
    for (const s of [-1, 1]) {
      for (const d of [-1, 1]) {
        const leg = [x + s * .18, .024, z + d * .18];
        rod(leg, [x + s * .15, .44, z + d * .15]);
        cylinder(leg[0], 0, leg[2], .021, .021, .04, 0x292320);
      }
      rod([x + s * .15, .44, z - fz * .15], [x + s * .182, .84, z - fz * .222], .022);
      rod([x + s * .15, .18, z - .166], [x + s * .15, .18, z + .166]);
    }
    cylinder(x, .421, z, .219, .219, .036, red, enamel, 20);
    cylinder(x, .457, z, .219, .19, .013, 0xec4533, enamel, 20);
    for (let i = -2; i <= 2; i++) {
      const xx = x + .061 * i;
      rod([xx, .47, z - fz * .17], [xx, .855, z - fz * .22], .013);
    }
    let prev = [x - .182, .84, z - fz * .222];
    for (let i = 1; i <= 8; i++) {
      const a = Math.PI * i / 8, pt = [x - .182 * Math.cos(a), .84 + .068 * Math.sin(a), z - fz * .222];
      rod(prev, pt, .022); prev = pt;
    }
  }
}

function grocery({ art, body, west, slab, cylinder }) {
  slab(10.28, 10.45, .03, 1.94, 9.56, 11.25, edge);
  for (let r = 0; r < 5; r++) {
    const y = .13 + .346 * r, a = 9.29 + r * .116;
    slab(a, 10.36, y, y + .042, 9.57, 11.25, 0x4b4237);
    slab(a - .015, a + .01, y, y + .046, 9.57, 11.25, 0xe2d8bd);
    for (let i = 0; i < 9; i++) {
      const z = 9.68 + i * .181, col = [0xc22920, 0x223357, 0xef8a22, 0x327344][(r + (i >> 1)) % 4];
      const p = (dx, h, dz) => [a + dx, y + .042 + h, z + dz];
      const h = .296 - .018 * ((i + r) % 3);
      body.face(p(.05, 0, -.078), p(.05, 0, .078), p(.119, h, .078), p(.119, h, -.078), 0xffffff, enamel, art.packets[(r + (i >> 1)) % 4]);
      slab(a + .126, a + .255, y + .045, y + h + .025, z - .077, z + .077, col);
    }
  }
  slab(9.29, 10.4, .08, 1.88, 9.55, 9.59, oak);
  const p = (x, y) => [x, y, 9.54];
  body.face(p(10.39, .44), p(9.3, .44), p(9.3, 1.83), p(10.39, 1.83), 0xffffff, enamel, art.notices);
  west(10.456, 10.41, .12, 1.69, 1.82, art.wood);
  cylinder(10.16, 0, 11.58, .245, .263, .84, 0x49352a, enamel, 18);
  cylinder(10.16, .84, 11.58, .279, .203, .104, steel, chrome, 18);
  cylinder(10.16, .943, 11.58, .155, .15, .005, 0x160d09);
}

// Local souvenir shirts strung above the Madison window. The sleeves
// hang free of the paneling and the hems gather into a small knot.
function souvenirs({ art, body, cylinder }) {
  body.rod([3.87, 2.96, .87], [8.34, 2.96, .81], .008, edge);
  for (const [i, col] of [0x65b538, 0xe42a3d, 0xece4cc, 0xf67020].entries()) {
    const x = 4.89 + i * .794, y = 2.97 - (i === 1 ? .07 : 0);
    const p = (a, d, dz = 0) => [x + a, y - d, .875 + dz];
    const face = (a, b, c, d, tile) => body.face(a, b, c, d, col, enamel, tile);
    face(p(-.2, .42), p(.2, .42), p(.22, .026), p(-.22, .026), art.shirt);
    face(p(-.045, .603, .07), p(.045, .603, .07), p(.2, .42), p(-.2, .42));
    for (const s of [-1, 1]) face(p(s * .215, .202), p(s * .31, .29, .045), p(s * .38, .097), p(s * .22, .026));
    cylinder(x, y - .68, .945, .064, .038, .09, col);
    body.rod(p(-.064, .029), p(.064, .029), .02, edge);
  }
}

export function furnishDairy(B, group, near, floor, ring, walls, open) {
  if (!near) return distant(B, floor);
  const m = dairyBatch(group, X, floor, Z, open), { art } = m;
  shell(m, ring);
  const [ashley, corner, madison, back] = walls.map(wall => paneling(m, floor, wall));
  for (const [u, y, w, h, i] of [
    [1.34, 1.33, 1.39, .85, 0], [2.56, 1.54, .68, .47, 6],
    [4.88, 1.35, .67, .42, 2], [4.88, 1.9, .67, .46, 7],
    [12.1, 1.39, 1.11, .72, 1], [13.33, 1.85, .89, .59, 5], [13.33, 1.12, .89, .56, 3]
  ]) ashley(u, y, w, h, art.photos[i]);
  ashley(5.92, 2.034, 1.12, .84, art.notices);
  ashley(11.93, 2.57, 1.38, .35, art.photos[4]);
  corner(.46, 1.35, .32, .48, art.posters[1]);
  madison(7.01, 1.24, .77, .51, art.photos[0]);
  madison(7.01, 1.88, .61, .74, art.posters[0]);
  back(1.83, 1.49, 1.69, .97, art.photos[4]);
  back(.51, 1.48, .66, .49, art.photos[1]);
  back(.51, 2.11, .66, .47, art.photos[6]);
  back(2.95, 1.28, .41, .66, art.posters[2]);
  back(6.05, 1.15, .84, 1.06, art.posters[5]);
  back(6.06, 2.31, .85, .53, art.photos[5]);
  dining(m);
  tableSnacks(m);
  grocery(m);
  souvenirs(m);
  cooler(m, 6.45, 15.43, 2, true);
  const mountClock = prepWall(m);
  serviceCounter(m);
  mountClock(m.finish());
}
