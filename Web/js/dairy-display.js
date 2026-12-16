// The working side of the Dairy. Cabinet fronts, stock, printed matter
// and food share the room batch. Only the clear lids and the mirror
// use its second draw.
import { TIER } from './device-tier.js';
import { LIFE } from './street-life.js';
import { FRONT, TILL, flavors } from './dairy-layout.js';
import { bright, chrome, enamel, light, pane, silvered } from './dairy-surface.js';

const steel = 0xbac0c2, brass = 0xcba96a, dark = 0x292222, oak = 0x97572d;
const ivory = 0xf6eee1, white = 0xf3f4f5, red = 0xb92220, navy = 0x163857;
const tau = 2 * Math.PI;

export function cooler({ body, windows, cylinder, art }, x, z, bays, south = false) {
  // The south refrigerator holds dairy, the bank behind the counter
  // holds drinks. u runs to the right and d into the case.
  const P = (u, y, d) => south ? [x - u, y, z + d] : [x - d, y, z - u];
  const box = (u, y, d, w, h, depth, col, f = enamel) =>
    body.box(south ? w : depth, h, south ? depth : w, ...P(u, y, d), col, f);
  const face = (u, y, d, w, h, tile, f, batch = body) => {
    const a = u - w / 2, b = u + w / 2;
    batch.face(P(a, y, d), P(b, y, d), P(b, y + h, d), P(a, y + h, d), 0xffffff, f, tile);
  };
  const step = south ? 1 : .91, span = bays * step;
  box(0, 1.11, .636, span + .08, 2.22, .128, dark);
  box(0, .124, .35, span + .085, .248, .698, 0x7f4229);
  box(0, 2.18, .35, span + .085, .121, .698, oak);
  for (const s of [-1, 1]) box(s * (span / 2 + .018), 1.15, .35, .054, 2.04, .7, oak);
  for (let i = 0; i < bays; i++) {
    const u = step * (i + .5 - bays / 2);
    face(u, .25, .56, step, 1.86, art.stock[south ? i : 2 + i % 2], bright);
    const n = south ? 5 : 6;
    for (let k = 0; k < n; k++) {
      const y = .25 + k * 1.86 / n;
      box(u, y, .306, step - .06, .015, .49, 0xd9d5bb);
      if (k > 2 && !south || TIER.name === 'phone' && (south ? k % 2 === 0 : k > 0)) continue;
      const count = south ? 5 : 7;
      for (let j = 0; j < count; j++) {
        const at = u + (j - count / 2 + .5) * (step - .126) / count;
        const [xx, yy, zz] = P(at, y + .008, .187);
        const milk = south;
        const size = milk && i === 0 ? 1 : .84;
        const r = (south ? .077 : .043) * size, h = (south ? .198 : .149) * size;
        const kind = milk ? (i + k + (j >> 2)) % 3 : 3;
        const col = [0xbc211f, 0x1c4692, 0x27774a, 0x8b211a][kind];
        const fill = milk ? (i && k === 2 ? 0x9a674a : 0xe6e4db) : (k % 2 ? 0x4d802c : 0x6a3619);
        const collar = .022 * size;
        // The shoulders taper into the neck. On gallons the handle
        // runs down one side with daylight showing through the grip.
        cylinder(xx, yy, zz, r * .87, r, .012, fill, enamel, 12);
        cylinder(xx, yy + .012, zz, r, r, h - .012, fill, enamel, 12);
        cylinder(xx, yy + h, zz, r, collar, .062, fill, enamel, 12);
        cylinder(xx, yy + h + .062, zz, collar, collar, milk ? .016 : .056, fill, enamel, 8);
        cylinder(xx, yy + h + (milk ? .078 : .118), zz, collar + .003, collar + .002, .018, col, enamel, 8);
        if (milk) {
          const grip = P(at + .059, yy + h + .064, .182);
          body.rod(P(at, yy + h + .065, .187), grip, .009, fill);
          body.rod(grip, P(at + r * .94, yy + h, .182), .01, fill);
        }
        const band = art.bands[kind];
        const point = (a, h) => P(at + Math.sin(a) * (r + .002), yy + h, .187 - Math.cos(a) * (r + .002));
        for (let s = 0; s < 4; s++) {
          const a = (s - 2) * tau / 12, b = a + tau / 12;
          const tile = [band[0] + band[2] * s / 4, band[1], band[2] / 4, band[3]];
          body.face(point(a, h * .28), point(b, h * .28), point(b, h * .74), point(a, h * .74), white, enamel, tile);
        }
      }
    }
    for (const a of [-1, 1]) {
      box(u + a * (step / 2 - .05), 1.18, .05, .019, 1.8, .025, 0xfffcd8, light);
      box(u + a * (step / 2 - .022), 1.18, 0, .041, 1.9, .063, brass, chrome);
    }
    for (const y of [.25, 2.121]) box(u, y, -.004, step - .006, .052, .07, brass, chrome);
    box(u + step * .40, 1.097, -.062, .03, .55, .04, dark);
    face(u, .27, -.006, step - .08, 1.833, null, pane, windows);
  }
  // Old returnable milk bottles lined up above the cases.
  for (let i = 0; i < bays * 4; i++) {
    const [xx, y, zz] = P(.214 * (i - 2 * bays + .5), 2.241, .195);
    const r = i % 3 ? .067 : .053, h = i % 3 ? .198 : .135;
    cylinder(xx, y, zz, r, r, h, 0xb3cec4, chrome);
    cylinder(xx, y + h, zz, r, .034, .071, 0x91aca6, chrome);
    cylinder(xx, y + h + .071, zz, .034, .034, .055, 0xc6d2bd, chrome);
    cylinder(xx, y + h + .126, zz, .043, .042, .02, 0xe5e5d9, chrome);
    cylinder(xx, y + h * .26, zz, r + .001, r + .001, .06, i % 2 ? 0xe5dbbd : 0x8a4334);
  }
}

// Two hands on the clock beside the cooler. Only the eight hand
// vertices change when the town clock ticks or a sky preset changes.
function clockHands(m) {
  const x = .798, y = 2.4225, z = 15.34;
  m.west(.777, z, y - .46, .92, .92, m.art.clock);
  const first = m.body.count;
  function points(hour, i) {
    const a = hour * tau / (i ? 1 : 12), r = i ? .28 : .187, w = i ? .01 : .018;
    const p = (u, d) => [x + i * .002, y + d * Math.cos(a) - u * Math.sin(a), z - d * Math.sin(a) - u * Math.cos(a)];
    return [p(-w, -.047), p(w, -.047), p(w, r), p(-w, r)];
  }
  let shown = LIFE.hour;
  for (const i of [0, 1]) m.body.face(...points(shown, i), dark, enamel);
  return mesh => {
    mesh.onBeforeRender = () => {
      if (shown === LIFE.hour) return;
      shown = LIFE.hour;
      const attr = mesh.geometry.attributes.position;
      let k = first;
      for (const i of [0, 1]) for (const p of points(shown, i)) attr.setXYZ(k++, ...p);
      attr.addUpdateRange(first * 3, 8 * 3);
      attr.needsUpdate = true;
    };
  };
}

export function prepWall(m) {
  const { slab, west, body, cylinder, art, windows } = m;
  // The staff door and purple tube sign in the corner by Madison.
  slab(.74, .81, .006, 2.22, 1.01, 2.19, 0x482318);
  west(.818, 1.6, .02, 1.02, 2.1, art.wood, 0xc09b82);
  cylinder(.88, .93, 1.24, .042, .042, .08, brass, chrome);
  west(.85, 1.6, 2.36, 1.69, .43, art.neon, 0xffffff, light);
  west(.78, 2.88, 1.75, .73, .99, art.posters[1]);
  slab(.72, 1.52, .04, .921, 2.35, 10.66, 0xaca699, chrome);
  slab(.72, 1.556, .919, .973, 2.31, 10.69, ivory);
  for (let z = 2.52; z < 10.5; z += .58) {
    slab(1.515, 1.527, .151, .84, z, z + .013, 0x3b3733);
    body.rod([1.555, .75, z + .2], [1.555, .75, z + .38], .013, steel, chrome);
  }
  const center = 5.91;
  // Mirrored menu framed by two wooden flavor racks.
  slab(.736, .814, 1.611, 2.963, 3.50, 8.32, 0x442719);
  west(.835, center, 1.681, 3.505, 1.236, art.menu, 0xffffff, silvered, windows);
  for (const s of [-1, 1]) {
    const z = center + 2.107 * s;
    slab(.808, .934, 1.588, 2.964, z - .336, z + .336, 0xb26f39);
    west(.938, z, 1.607, .607, 1.339, art.boards[s < 0 ? 1 : 0]);
  }
  west(.774, 8.959, 1.944, .866, .975, art.posters[2]);
  west(.774, 9.984, 1.944, .86, .975, art.posters[3]);
  // Three-compartment soda fountain, condiment pumps and the recessed
  // shelves of paper cups behind it.
  slab(.749, .8, .97, 1.629, 4.05, 7.73, 0xe5d4b9);
  slab(.8, 1.082, 1.22, 1.256, 4.09, 7.71, 0xb3814e);
  slab(.79, 1.651, .93, 1.025, 4.58, 7.34, steel, chrome);
  for (let j = 0; j < 3; j++) {
    const z = 4.96 + j * .483;
    slab(1.23, 1.56, 1.023, 1.031, z - .196, z + .196, 0x443d39);
    slab(1.255, 1.535, 1.031, 1.035, z - .17, z + .17, 0x665e57, chrome);
    body.rod([1.184, 1.02, z], [1.184, 1.172, z], .017, steel, chrome);
    body.rod([1.184, 1.167, z], [1.356, 1.155, z], .017, steel, chrome);
  }
  for (let i = 0; i < 6; i++) {
    const z = 6.359 + i * .155;
    cylinder(1.34, 1.024, z, .065, .065, .047, 0x635a4a, chrome);
    cylinder(1.34, 1.069, z, .013, .013, .125, steel, chrome);
    body.rod([1.34, 1.19, z], [1.411, 1.19, z], .017, dark);
  }
  for (let i = 0; i < 15; i++) {
    const z = 4.39 + i * .208, col = [ivory, white, navy, red, ivory][i % 5];
    const h = .15 + (i % 4) * .036;
    cylinder(.934, 1.256, z, .062, .079, h, col);
    for (let k = 1; k <= 4; k++) cylinder(.934, 1.256 + h - k * .019, z, .081, .081, .005, ivory);
  }
  // Malt mixers, fluted drink dispensers and the drip coffee station.
  for (let i = 0; i < 3; i++) {
    const z = 2.642 + .438 * i;
    cylinder(1.26, .978, z, .157, .136, .05, steel, chrome);
    cylinder(1.148, 1.02, z, .054, .054, .453, steel, chrome);
    slab(1.075, 1.424, 1.431, 1.572, z - .096, z + .096, ivory);
    cylinder(1.324, 1.024, z, .063, .083, .226, steel, chrome);
    cylinder(1.324, 1.249, z, .008, .008, .195, steel, chrome, 6);
  }
  for (const z of [7.7, 8.03]) {
    cylinder(1.196, .974, z, .155, .114, .05, steel, chrome);
    cylinder(1.196, 1.02, z, .089, .089, .825, steel, chrome);
    cylinder(1.196, 1.061, z, .092, .092, .157, ivory);
  }
  slab(.953, 1.26, .974, 1.658, 8.6, 9.49, dark);
  slab(1.22, 1.486, 1.368, 1.604, 8.6, 9.49, 0x595556, chrome);
  for (const z of [8.804, 9.284]) {
    cylinder(1.35, .979, z, .094, .136, .181, 0x362019, chrome);
    cylinder(1.35, 1.16, z, .136, .073, .083, 0x492a19, chrome);
    cylinder(1.35, 1.24, z, .079, .078, .037, red);
    cylinder(1.148, 1.661, z, .105, .076, .122, dark, chrome);
  }
  cooler(m, 1.51, 12.663, 4);
  west(.763, 15.33, .88, 1.29, .905, art.notices);
  for (let i = 0; i < 4; i++) west(.758, 11.198 + i * .936, 2.614, .74, .368, art.photos[i + 2]);
  return clockHands(m);
}

// Texture a continuous surface in plan. The same sheet can follow the
// rounded icing on a ring or an uneven scoop without seams at sector 0.
function dipped(body, rows, col, tile, x, z, r, angle) {
  const ca = Math.cos(angle) / r * .47, sa = Math.sin(angle) / r * .47;
  const [u, v, w, h] = tile;
  body.skin(rows, col, enamel, true, false, ([a, , b]) => [
    u + w * (.5 + ca * (a - x) - sa * (b - z)),
    v + h * (.5 + sa * (a - x) + ca * (b - z))
  ]);
}

function tub({ art, body }, x, z, k) {
  const [, tile, tint = 0xffffff] = flavors[k];
  const n = TIER.name === 'phone' ? 14 : 24;
  const circle = (r, height) => Array.from({ length: n }, (_, i) => {
    const a = i * tau / n, dx = r * Math.cos(a), dz = r * Math.sin(a);
    return [x + dx, typeof height === 'number' ? height : height(dx, dz), z + dz];
  });
  body.skin([circle(.174, .841), circle(.201, .938), circle(.205, .947), circle(.203, .957),
    circle(.194, .96), circle(.189, .952), circle(.184, .86)], 0xd8d0be, enamel);
  // The last bite taken by the scoop sits below the rolled rim.
  const rows = [];
  for (let i = 0; i <= 6; i++) {
    const t = i / 6;
    rows.push(circle(t * .192, (a, b) => {
      const cut = Math.sin(a * 32 + k + 8 * b) * .017 + Math.cos(26 * b + k) * .011;
      const depth = (k % 5 - 2) * .012;
      return .927 + (1 - t * t) * (.051 + depth) + cut * (1 - t * .73);
    }));
  }
  dipped(body, rows, tint, art.food[tile], x, z, .192, k * 1.71);
}
function dipping(m, a, b, k) {
  const { slab, west, windows, art } = m;
  const mid = (a + b) / 2, w = b - a;
  slab(3.41, FRONT, .066, .843, a, b, white);
  slab(3.425, 4.275, .836, .866, a + .03, b - .03, 0x625a4d);
  slab(4.272, 4.319, .771, .91, a, b, steel, chrome);
  slab(3.39, 3.75, 1.327, 1.37, a, b, steel, chrome);
  slab(3.74, 3.785, 1.281, 1.37, a, b, steel, chrome);
  west(4.322, mid, .852, w - .045, .087, art.lips[k], 0xffffff, bright);
  west(4.303, a + .356, .158, .507, .21, art.vent);
  for (let j = 0; j < 10; j++) tub(m, j < 5 ? 3.632 : 4.061, b - (.5 + j % 5) * w / 5, 10 * k + j);
  // Two flat glass lids and the stainless lip the cones rest on.
  const lower = z => [4.29, .932, z], upper = z => [3.763, 1.329, z];
  for (const [s, t] of [[a, mid], [mid, b]]) {
    windows.face(lower(t), lower(s), upper(s), upper(t), 0xffffff, pane);
  }
  for (const pos of [a, mid, b]) m.body.rod(lower(pos), upper(pos), .014, steel, chrome, 6);
  for (const pos of [a, b]) {
    slab(3.41, FRONT, .84, .943, pos - .016, pos + .016, white);
    slab(3.406, 3.47, .841, 1.336, pos - .017, pos + .017, steel, chrome);
    windows.face([3.43, .929, pos], lower(pos), upper(pos), [3.43, 1.339, pos], 0xffffff, pane);
  }
}

const glazes = [[13, white], [12, 0xfff8cf], [14, 0xffdee4], [0, ivory], [15, 0xefd6ba], [13, 0xe2baa3]];
function donut({ art, body }, x, y, z, kind, phase, n, paper = ivory) {
  const [tile, color] = glazes[kind], r = .068 + .004 * Math.cos(phase);
  const ring = (radius, h, wobble = 0) => Array.from({ length: n }, (_, k) => {
    const a = k * tau / n, wave = Math.sin(a * 3 + phase);
    const d = r * radius * (1 + .039 * wave);
    return [x + d * Math.cos(a), y + h + wave * wobble, z + d * Math.sin(a)];
  });
  // The hole and the edge of the pastry both shade the tray beneath.
  const p = (u, v) => [x + .081 * u, y + .0008, z + .081 * v];
  body.face(p(-1, 1), p(1, 1), p(1, -1), p(-1, -1), paper, enamel, art.contact);
  const join = ring(.986, .035, .009);
  dipped(body, [ring(.75, .001), ring(1, .018), join], 0xe9c08d, art.food[12], x, z, r, phase);
  dipped(body, [join, ring(.89, .049, .005), ring(.65, .057, .002), ring(.43, .052), ring(.291, .038), ring(.27, .008)],
    color, art.food[tile], x, z, r, phase);
}

export function tableSnacks(m) {
  const { art, body, cylinder } = m;
  // Coffee and cake donut in the booth. A double with a spoon at the window.
  cylinder(9.476, .764, 15.408, .111, .134, .014, white, enamel, 24);
  donut(m, 9.466, .778, 15.41, 2, 1.19, 20, white);
  cylinder(9.502, .76, 15.174, .043, .058, .119, ivory, enamel, 18);
  cylinder(9.502, .789, 15.174, .052, .056, .064, 0xb78050, enamel, 18);
  cylinder(9.502, .877, 15.174, .063, .059, .012, white, enamel, 18);
  cylinder(9.25, .76, 4.48, .051, .08, .081, white);
  cylinder(9.25, .813, 4.48, .08, .081, .023, red);
  for (const [x, tile] of [[9.213, 3], [9.292, 4]]) {
    const rows = Array.from({ length: 6 }, (_, j) => Array.from({ length: 12 }, (_, i) => {
      const t = i * tau / 12, a = j * Math.PI / 10;
      const r = .052 * Math.sin(a);
      return [x + r * Math.cos(t), .843 + .062 * Math.cos(a), 4.48 + r * Math.sin(t)];
    }));
    dipped(body, rows, white, art.food[tile], x, 4.48, .052, tile);
  }
  body.rod([9.25, .821, 4.46], [9.239, .978, 4.412], .007, 0xd02621, enamel);
}

function pastryCase(m, a, b) {
  const { art, body, slab, west, windows } = m;
  slab(3.406, FRONT, .086, .773, a, b, white);
  for (const pos of [a, b]) for (const x of [3.454, 4.28]) slab(x - .018, x + .018, .767, 1.573, pos - .019, pos + .019, steel, chrome);
  for (const h of [.782, 1.548]) slab(3.421, 4.308, h, h + .039, a, b, steel, chrome);
  west(4.298, (a + b) / 2, .82, b - a, .73, null, 0xffffff, pane, windows);
  for (const z of [a, b]) {
    windows.face([3.451, .81, z], [4.28, .81, z], [4.28, 1.555, z], [3.451, 1.555, z], 0xffffff, pane);
  }
  const small = TIER.name === 'phone';
  for (let row = 0; row < 4; row++) {
    const y = .833 + row * .187;
    slab(3.504, 4.233, y - .02, y, a + .016, b - .016, ivory);
    for (let i = 0; i < 3; i++) {
      const z = a + .016 + i * (b - a - .032) / 3;
      const rim = (i + row) % 3 ? 0xe6c275 : 0xd1cbc1;
      slab(4.216, 4.238, y, y + .017, z, z + (b - a - .032) / 3 - .006, rim);
      if (i) slab(3.51, 4.217, y, y + .018, z - .004, z + .004, rim);
    }
    for (let i = 0; i < 12; i++) for (let j = 0; j < (small ? 2 : 3); j++) {
      const phase = i * 2.28 + row * 4.73 + j * 13;
      if (j && Math.cos(phase) > .56) continue;
      const x = 4.129 - j * .211 + .017 * Math.sin(phase), z = a + (.5 + i) * (b - a) / 12 + .021 * Math.cos(phase);
      donut(m, x, y, z, (row * 2 + (i >> 2)) % glazes.length, phase, small ? 9 : 14);
    }
  }
  // Dailies stacked on top of the case.
  slab(3.754, 4.185, 1.587, 1.634, b - .641, b - .142, 0xd6cbb5);
  body.face([4.188, 1.636, b - .643], [4.188, 1.636, b - .14], [3.754, 1.636, b - .14], [3.754, 1.636, b - .643], white, enamel, art.news);
}

export function serviceCounter(m) {
  const { body, slab, cylinder, south, west, art } = m;
  slab(3.405, 4.234, 0, .137, .49, 16.314, 0x29292a);
  slab(3.42, FRONT, .107, .92, .49, 1.541, ivory);
  for (let k = 0; k < 3; k++) dipping(m, 1.548 + k * 2.516, 4.054 + k * 2.516, k);
  pastryCase(m, 10.01, 12.465);
  // The checkout, reader, coffee and counter bell.
  slab(3.4, FRONT, .06, .967, 9.09, 10.003, white);
  slab(3.384, 4.321, .967, .996, 9.09, 10.003, steel, chrome);
  slab(3.536, 3.901, .996, 1.103, TILL - .23, TILL + .23, 0x272324);
  slab(3.778, 3.811, 1.103, 1.38, TILL - .048, TILL + .048, 0x141312);
  body.box(.058, .292, .443, 3.783, 1.332, TILL, 0x252123, enamel, -.224);
  body.box(.163, .066, .117, 4.134, 1.058, 9.51, 0x211e1e, enamel, -.26);
  body.box(.082, .014, .096, 4.093, 1.092, 9.51, 0x5b968f, bright, -.26);
  cylinder(4.14, .995, 9.871, .082, .078, .026, dark);
  cylinder(4.14, 1.021, 9.871, .062, .024, .047, brass, chrome);
  cylinder(4.14, 1.068, 9.871, .014, .014, .024, steel, chrome);
  // Original blue checkout board hung above the grocery end. Face the
  // queue, leaving the menu unobstructed from the corner entrance.
  for (const x of [3.58, 4.24]) {
    body.rod([x, 2.53, 11.936], [x, 3.078, 11.936], .006, steel, chrome);
  }
  slab(3.428, 4.392, 2.186, 2.54, 11.921, 11.952, 0x213653);
  south(3.91, 11.919, 2.197, .942, .332, art.checkout);
  south(3.91, 11.954, 2.197, -.942, .332, art.checkout);
  // A cone caddy with a pair of waffle cones and a fan of paper sleeves.
  slab(3.894, 4.073, 1.007, 1.142, 9.126, 9.376, 0x72523d);
  for (let i = 0; i < 3; i++) {
    const x = i === 1 ? 3.938 : 4.018, z = 9.17 + .078 * i;
    const y = 1.108 + .03 * (i % 2);
    cylinder(x, y, z, .009, .061, .179, 0xd89d50, enamel, 12);
    cylinder(x, y + .177, z, .055, .054, .003, 0x935326);
  }
  for (let i = 0; i < 5; i++) body.box(.006, .169, .085, 3.91 - i * .01, 1.149, 9.289, ivory, enamel, i * .066);
  // Stacks of portion cups along the serving rail.
  for (let i = 0; i < 3; i++) {
    const z = 7.96 + .184 * i, h = .08 + .019 * i;
    cylinder(3.565, 1.37, z, .048, .071, h, ivory);
    for (let j = 0; j < 3; j++) cylinder(3.565, 1.37 + h - .015 * j, z, .072, .072, .005, j ? white : navy);
  }
  // Low grocery counter and bag shelves, then the swing gate.
  slab(3.416, 4.191, .09, .955, 12.475, 15.125, 0x544233);
  for (const y of [.13, .53, .963]) slab(3.4, FRONT, y, y + .044, 12.482, 15.135, ivory);
  for (let j = 0; j < 7; j++) {
    const z = 12.721 + j * .353;
    slab(4.138, 4.27, .197, .517, z - .164, z + .164, 0xbd9057);
    west(4.272, z, .197, .285, .315, art.packets[j % 4]);
    slab(4.181, 4.268, .575, .819, z - .126, z + .126, 0xb68d5d);
  }
  slab(4.086, 4.224, .112, .943, 15.144, 16.33, oak);
}
