// Open timber shelters built to the park roof footprints. The
// concrete stays in place if a car knocks over the superstructure.
import { cutToGround } from './ground-core.js';
import { PAD_LIFT, LAMP_PITCH } from './pavilion-sites.js';
import { metalwork } from './metalwork.js';
import { beam } from './park-fixtures.js';
import { board, post, zinc, cast, badge, shade, slab, sheet } from './park-finish.js';

const beamWood = 0x855b3a, endWood = 0xa16f43, shoe = 0x414641, stone = 0x9d9583;
const sides = [-1, 1];
const mix = (a, b, t) => a.map((p, i) => p + (b[i] - p) * t);
const at = ([x, z], y) => [x, y, z];
const lift = ([x, y, z], d) => [x, y + d, z];

// Square stock, with its vertical dimension in the slope of the
// timber. Roof chords, blocking and diagonal braces meet at the ends.
function joist(b, p, q, w, h, hex = beamWood, finish = board) {
  const dx = q[0] - p[0], dy = q[1] - p[1], dz = q[2] - p[2];
  const r = Math.hypot(dx, dz), l = Math.hypot(r, dy);
  const u = dx / r, v = dz / r;
  const end = ([x, y, z]) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, e]) => [
    x + (a * w * v - e * h * dy * u / l) / 2,
    y + e * h * r / (2 * l),
    z - (a * w * u + e * h * dy * v / l) / 2
  ]);
  beam(b, end(p), end(q), hex, finish);
}

function foundation(site, floor, fine, core, base) {
  const b = metalwork(), { apron, a } = site;
  const concrete = 0xab9f8c;
  if (core) {
    // Cut the slab and fascia on the same triangles as the lawn.
    // A regular grid can cut through the grass beside a sharp bank.
    const c = Math.cos(site.angle), s = Math.sin(site.angle);
    const vertex = ([u, v], y) => {
      const [x, z] = site.world(u, v);
      return [x, PAD_LIFT + y, z];
    };
    function lay(triangles, hex) {
      const array = Float64Array.from(triangles.flat());
      const part = cutToGround(core, { attrs: [{ name: 'position', array, itemSize: 3 }], count: triangles.length });
      const data = part.attrs[0].array;
      function local(i) {
        const x = data[i] - site.x, z = data[i + 2] - site.z;
        return [x * c - z * s, data[i + 1] - base, x * s + z * c];
      }
      for (let i = 0; i < data.length; i += 9) b.cap([local(i), local(i + 3), local(i + 6)], hex, slab);
    }
    const top = [], skirt = [];
    for (let i = 0; i < apron.length; i++) {
      const p = apron[i], q = apron[(i + 1) % apron.length];
      const l = vertex(p, 0), r = vertex(q, 0), u = vertex(p, -.12), v = vertex(q, -.12);
      top.push(l, r, vertex([0, 0], 0));
      skirt.push(v, u, l, v, l, r);
    }
    lay(top, concrete);
    lay(skirt, stone);
    return b.geometry();
  }
  // Without the terrain triangulation fall back to short strips.
  const n = Math.ceil(a / (fine ? .68 : 1.02));
  const on = ([x, z]) => [x, floor(x, z), z];
  for (let i = 0; i < apron.length; i++) {
    const p = apron[i], q = apron[(i + 1) % apron.length];
    const k = Math.ceil(Math.hypot(p[0] - q[0], p[1] - q[1]) / (fine ? .77 : 1.15));
    for (let j = 0; j < k; j++) {
      const u = mix(p, q, j / k), v = mix(p, q, (j + 1) / k);
      const left = on(u), right = on(v);
      b.face(lift(right, -.12), lift(left, -.12), left, right, stone, slab);
      let x = left, z = right;
      for (let m = n - 1; m > 0; m--) {
        const l = on([u[0] * m / n, u[1] * m / n]), r = on([v[0] * m / n, v[1] * m / n]);
        b.face(x, z, r, l, concrete, slab);
        x = l; z = r;
      }
      b.cap([x, z, on([0, 0])], concrete, slab);
    }
  }
  return b.geometry();
}

function support(b, p, prev, next, floor, sill, fine) {
  const [x, z] = p, y = floor(x, z);
  const h = sill - y;
  b.box(.354, .259, .354, x, y + .09, z, stone, slab);
  b.box(.296, .098, .296, x, y + .259, z, shoe, cast);
  b.box(.227, h - .233, .227, x, y + (h + .244) / 2, z, beamWood, post);
  b.box(.288, .19, .288, x, sill - .115, z, 0x603c29, board);
  for (const q of [prev, next]) {
    const dist = Math.hypot(q[0] - x, q[1] - z);
    const span = Math.min(.875, dist * .312);
    joist(b, at(p, sill - span + .018), at(mix(p, q, span / dist), sill), .138, .15, endWood);
  }
  if (!fine) return;
  // U-shaped column shoes, anchor bolts and truss straps.
  for (const s of sides) {
    b.box(.24, .238, .016, x, y + .36, z + s * .119, shoe, zinc);
    b.box(.24, .047, .016, x, sill - .283, z + s * .119, shoe, zinc);
  }
  for (const h0 of [y + .34, y + .436, sill - .283]) {
    b.rod([x, h0, z - .142], [x, h0, z + .142], .019, 0x86826f, zinc);
  }
}

function lantern(b, x, top, fine) {
  const y = top - .364;
  b.rod([x, top, 0], [x, y, 0], .019, shoe, zinc);
  b.rod([x, y, 0], [x, y - .118, 0], .074, 0x334a42, cast, 12, .238);
  b.rod([x, y - .11, 0], [x, y - .164, 0], .243, 0x3d5348, cast, 12);
  b.rod([x, y - .165, 0], [x, y - .246, 0], .192, 0xf4d193, shade, 12, .134);
  if (fine) for (const a of [0, Math.PI / 2]) {
    const u = Math.cos(a) * .17, v = Math.sin(a) * .17;
    b.rod([x - u, y - .251, -v], [x + u, y - .251, v], .006, shoe, cast, 5);
  }
}

// A folded metal roof, continuous hip caps, soffit and exposed rafters.
function cover(b, site, fine) {
  const { a, b: d, roof, eave, rise } = site;
  const run = roof.length === 4 && a - d > .08 ? a - d : 0;
  const high = eave + rise;
  const cap = ([x]) => [Math.sign(x) * run, high, 0];
  const finish = [0x37594f, 0x4e5857, 0x765042][Math.abs(Math.round(site.x * .13)) % 3];
  for (let i = 0; i < roof.length; i++) {
    const left = roof[i], right = roof[(i + 1) % roof.length];
    const p = at(left, eave), q = at(right, eave), u = cap(left), v = cap(right);
    const face = u[0] === v[0] ? [p, q, u] : [p, q, v, u];
    b.cap(face, finish, sheet);
    b.cap(face.map(p => lift(p, -.087)), 0x94663c, board, true);
    joist(b, lift(p, -.086), lift(q, -.086), .135, .197, 0x523824);
    joist(b, lift(p, .008), lift(q, .008), .166, .054, finish, sheet);
    joist(b, lift(p, -.176), lift(u, -.176), .129, .176, endWood);
    b.rod(lift(p, .022), lift(u, .022), .055, finish, sheet, 7);
    const length = Math.hypot(p[0] - q[0], p[2] - q[2]);
    const n = Math.max(2, Math.round(length / (fine ? .48 : .96)));
    for (let j = 1; j < n; j++) {
      const foot = mix(p, q, j / n), head = mix(u, v, j / n);
      if (fine) b.rod(lift(foot, .015), lift(head, .015), .018, finish, sheet, 5, .018, false);
      if (fine ? j % 2 : true) joist(b, lift(foot, -.134), lift(head, -.134), .083, .128, beamWood);
    }
  }
  if (run > .001) {
    b.rod([-run, high + .021, 0], [run, high + .021, 0], .097, finish, sheet, 8);
    b.box(2 * run, .196, .171, 0, high - .19, 0, beamWood, board);
  } else {
    b.rod([0, high - .045, 0], [0, high + .178, 0], .269, finish, sheet, 10, .067);
  }
}

function truss(b, site, fine, art, lamps) {
  const { a, b: d, eave, rise, roof } = site;
  const ridge = eave + rise, base = eave - .176;
  const end = a - Math.min(.67, d * .21);
  const up = roof.length === 4 && a - d > .08 ? a - d : 0;
  b.box(end * 2, .167, .139, 0, base, 0, endWood, board);
  const spans = Math.floor((end - .3) / LAMP_PITCH);
  for (let i = -spans; i <= spans; i++) {
    const x = i * LAMP_PITCH, z = d - Math.min(.67, d * .21);
    const y = ridge - .19 - Math.max(0, Math.abs(x) - up) / (a - up) * rise;
    const wide = roof.length === 4 ? z : z * (1 - Math.abs(x) / a);
    b.box(.151, .215, wide * 2 + .116, x, base, 0, 0x77492e, board);
    b.box(.162, y - base + .08, .162, x, (base + y) / 2, 0, beamWood, post);
    for (const s of sides) joist(b, [x, base, s * wide * .59], [x, y - .02, 0], .112, .113, endWood);
    lantern(b, x, base - .076, fine);
    lamps.push([x, base - .704]);
  }
  // A two-sided marker hung on the longest faces of the pavilion.
  for (const s of sides) {
    const y = eave - .291, z = s * (d - .154), w = Math.min(.757, a * .45);
    for (const q of sides) b.box(.042, .247, .159, q * w * .72, eave - .17, z, shoe, zinc);
    b.box(2 * w + .054, .423, .084, 0, y, z, 0x63462d, board);
    const l = -w * s, r = w * s, t = z + s * .043;
    b.face([l, y - .185, t], [r, y - .185, t], [r, y + .185, t], [l, y + .185, t], 0x1e4638, badge, art.sign);
  }
}

export function pavilionModel(site, ground, fine, art, core = null) {
  const b = metalwork(), { posts, world, eave } = site;
  const lamps = [], base = ground(site.x, site.z) + PAD_LIFT;
  const floor = (x, z) => ground(...world(x, z)) + PAD_LIFT - base;
  const pad = foundation(site, floor, fine, core, base), sill = eave - .264;
  for (let i = 0; i < posts.length; i++) {
    const prev = posts[(i + posts.length - 1) % posts.length], next = posts[(i + 1) % posts.length];
    support(b, posts[i], prev, next, floor, sill, fine);
    joist(b, at(posts[i], sill + .124), at(next, sill + .124), .209, .253, beamWood);
  }
  cover(b, site, fine);
  truss(b, site, fine, art, lamps);
  return { pad, canopy: b.geometry(), base, lamps };
}
