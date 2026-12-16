import { metalwork } from './metalwork.js';

const TAU = Math.PI * 2;
const black = 0x11151a, graphite = 0x2c2e32, coal = 0x1d1f23, satin = 0x82898d;
const leather = { rough: .68, metal: 0 }, rubber = { rough: .78, metal: .02 };
const cloth = { rough: .86, metal: 0, kind: 1 };
const polished = { rough: .24, metal: .81 }, brushed = { rough: .42, metal: .54 };
const luminous = { rough: .52, metal: .04, kind: 2 };
const print = { rough: .38, metal: .04, kind: 3 };
export const TRIM = {
  FABRIC: 1, LIGHT: 2, PRINT: 3, MAP: 4, GEAR: 5, DIGIT: 6, MPH: 7, REV: 8, ACCENT: 9, REST: 10,
  RIM: 11, BRAKE: 12, HORN: 13
};
const accent = { rough: .45, metal: .12, kind: TRIM.ACCENT };
const rimRadius = .0575;

// The front of a control faces the occupant (-Z). Roll the lip and
// the corners into its sides, with a flatter front for the printing.
function panel(a, x, y, z, w, h, l, rad, hex, f, tilt = 0, inset = false) {
  const cs = Math.cos(tilt), sn = Math.sin(tilt);
  const depth = Math.min(l * .47, rad * .52, .024);
  const corners = rad > .05 ? 4 : 2;
  const ring = (d, pad) => {
    const r = Math.max(.0004, rad - pad), pts = [];
    for (let i = 0; i < 4; i++) {
      const sx = (i === 0 || i === 3 ? 1 : -1) * (w * .5 - rad);
      const sy = (i < 2 ? 1 : -1) * (h * .5 - rad);
      for (let j = 0; j <= corners; j++) {
        const u = (i + j / corners) * TAU / 4;
        const b = sy + Math.sin(u) * r;
        pts.push([x + sx + Math.cos(u) * r, y + cs * b - sn * d, z + sn * b + cs * d]);
      }
    }
    return pts;
  };
  const front = ring(-l / 2, depth);
  const wall = ring(-l / 2 + depth, 0);
  if (inset) {
    // Recessed controls and upholstery can end inside the support.
    a.skin([front, wall, ring(l / 2, 0)], hex, f);
  } else {
    const back = ring(l / 2, depth);
    a.skin([front, wall, ring(l / 2 - depth, 0), back], hex, f);
    a.cap(back, hex, f);
  }
  a.cap(front, hex, f, true);
}

function label(a, x, y, z, w, h, rect, f = print, tilt = 0, hex = 0xffffff) {
  const hw = w * .5, hh = h * .5, b = hh * Math.cos(tilt), d = hh * Math.sin(tilt);
  a.face([x + hw, y - b, z - d], [x - hw, y - b, z - d], [x - hw, y + b, z + d],
    [x + hw, y + b, z + d], hex, f, rect);
}

// Sculpt the horn pad and spokes in wheel space. The edge rolls into
// a recessed seam, then into the casing on the back of the wheel.
function boss(a, fine) {
  const ring = (scale, z) => Array.from({ length: fine ? 28 : 16 }, (_, i) => {
    const t = i * TAU / (fine ? 28 : 16);
    const corner = u => Math.sign(u) * Math.pow(Math.abs(u), .71);
    const v = corner(Math.sin(t));
    return [.076 * scale * corner(Math.cos(t)) * (1 + .14 * v),
      -.009 + .061 * scale * v, z + .002 * v];
  });
  const flat = ring(.34, -.05);
  const cover = { ...leather, kind: TRIM.HORN };
  a.cap(flat, 0x26282c, cover, true);
  a.skin([flat, ring(.76, -.0475), ring(.946, -.042), ring(.994, -.036),
    ring(1, -.028)], 0x26282c, cover);
  a.skin([ring(1, -.028), ring(.987, -.025), ring(1, -.024)], 0x07080b, rubber);
  a.skin([ring(1, -.024), ring(1.026, -.019), ring(.85, .01), ring(.71, .02)], black, leather);
  // Double chevron. Folded faces catch two different reflections.
  for (const s of [-1, 1]) {
    for (const [y, size] of [[-.022, .021], [-.0135, .015]]) {
      const edge = [s * size, .003, -.051];
      const p = [0, y, -.052], q = [0, y + .0027, -.054], b = [0, y + .006, -.052];
      const tip = [s * size, .008, -.051];
      a.face(p, edge, tip, q, 0x7e858b, { ...polished, kind: TRIM.HORN });
      a.face(q, tip, [s * (size - .003), .008, -.051], b, 0xc2c5c7, { ...brushed, kind: TRIM.HORN });
    }
  }
}

function spoke(a, r, side, keys, fine) {
  const x = side * .107;
  const rows = [[.054, .032, -.053, -.024], [.077, .023, -.041, -.025],
    [.132, .0185, -.034, -.023], [r - .031, .019, -.031, -.018], [r - .009, .022, -.03, -.015]];
  a.skin(rows.map(([u, t, b, z]) => {
    const k = u * side;
    return [[k, t, z + .006], [k, t - .006, z], [k, b + .005, z], [k, b, z + .006],
      [k, b, .009], [k, b + .008, .021], [k, t - .006, .019], [k, t, .01]];
  }), 0x22252a, leather, true, side > 0);
  const blade = rows.map(([u, , b, z]) => [[side * u, b + .008, z - .0015],
    [side * u, b + .004, z - .002], [side * u, b + .001, z + .002]]);
  a.skin(blade, 0x81878c, brushed, false, side > 0);

  // Two inset switches around a knurled aluminium thumbwheel.
  panel(a, x, -.005, -.024, .0485, .045, .012, .006, 0x08090c, polished, 0, true);
  for (let i = 0; i < 2; i++) {
    const y = i ? -.019 : .009;
    a.box(.041, .0125, .002, x, y, -.031, 0x313237, rubber);
    label(a, x, y, -.0322, .04, .012, keys[(side < 0 ? 2 : 0) + i]);
  }
  const y = -.005, z = -.029;
  a.rod([x - .012, y, z], [x + .012, y, z], .0058, 0x939699, brushed, 10);
  if (fine) for (let i = -4; i <= 4; i++) {
    a.box(.0009, .008, .001, x + i * .0024, y, z - .0053, 0x45484d, brushed);
  }
  for (const s of [-1, 1]) a.box(.0055, .0012, .001, x + s * .017, y, z - .002, satin, luminous);
  a.box(.0012, .0055, .001, x - .017, y, z - .002, satin, luminous);

  // The lower fork curves in toward the centre, leaving the column
  // visible through the gap rather than using round support bars.
  const fork = [[.045, -.042, .019, -.017], [.039, -.084, .012, -.012],
    [.031, -r + .052, .009, -.012], [.033, -r + .019, .013, -.013]];
  a.skin(fork.map(([u, h, w, front]) => [
    [side * (u - w), h, front + .004], [side * (u - w + .004), h, front],
    [side * (u + w * .67), h, front], [side * (u + w), h, front + .005],
    [side * (u + w), h, .014], [side * (u - w), h, .016]
  ]), coal, leather, true, side < 0);
  a.skin(fork.map(([u, h, w, front]) => [
    [side * (u - w), h, front + .003], [side * (u - w + .004), h, front - .001],
    [side * (u - w + .009), h, front - .001]
  ]), 0x959da1, brushed, false, side < 0);
}

function wheelRim(l, art, fine) {
  const a = metalwork(), r = l.wheel.r, fat = l.pickup ? .0218 : .0198;
  const n = fine ? 72 : 40;
  function section(t, radius) {
    const cs = Math.cos(t), sn = Math.sin(t);
    const flat = l.low || l.electric ? Math.max(-.884, sn) : sn;
    const palm = 1 + .17 * Math.exp(-(((Math.abs(cs) - .94) * 17) ** 2));
    return Array.from({ length: fine ? 12 : 8 }, (_, i) => {
      const v = i * TAU / (fine ? 12 : 8), d = radius * Math.cos(v) * palm;
      return [cs * (r + d), flat * r + sn * d, radius * Math.sin(v) * 1.07];
    });
  }
  const path = Array.from({ length: n + 1 }, (_, i) => section(i * TAU / n, fat));
  a.skin(path, 0x24262b, { rough: .55, metal: 0, kind: TRIM.RIM }, true, true);
  if (l.low) {
    a.skin([section(Math.PI / 2 - .052, fat + .001), section(Math.PI / 2 + .052, fat + .001)],
      0xfec746, leather, true, true);
  }
  // Interrupted thread just inside the grip. Preserve
  // the flatted bottom and the swelling at each palm.
  if (fine) {
    const stitch = (t, h) => {
      const sn = Math.sin(t), cs = Math.cos(t);
      const palm = 1 + .17 * Math.exp(-(((Math.abs(cs) - .94) * 17) ** 2));
      const d = h * palm * fat;
      return [cs * (r - d), (l.low || l.electric ? Math.max(-.884, sn) : sn) * r - sn * d,
        -Math.sqrt(1 - h * h) * fat * 1.08];
    };
    for (let i = 0; i < 168; i++) {
      const t = i * TAU / 168;
      a.face(stitch(t, .59), stitch(t, .648), stitch(t + .025, .724), stitch(t + .025, .666),
        l.low ? 0xb97d43 : 0x656363, cloth);
    }
  }
  a.rod([0, 0, -.008], [0, 0, .121], .052, 0x181a1e, rubber, 20, .036, false);
  for (const side of [-1, 1]) {
    spoke(a, r, side, art.keys, fine);
    if (l.low) {
      panel(a, side * .111, .009, .043, .026, .093, .015, .009, satin, brushed);
      a.box(.016, .003, .001, side * .111, .038, .035, black, rubber);
      if (side < 0) a.box(.003, .016, .001, side * .111, .038, .035, black, rubber);
    }
  }
  boss(a, fine);
  return a.geometry();
}

function gauge(a, x, y, z, rect, tach) {
  const r = rimRadius, n = 40;
  const ring = (radius, depth) => Array.from({ length: n }, (_, i) => {
    const t = i * TAU / n;
    return [x + radius * Math.cos(t), y + radius * Math.sin(t), z + depth];
  });
  // A turned bezel with a brushed chamfer and a dark return down
  // to the dial. Only the lip should catch a bright reflection.
  a.skin([ring(r, 0), ring(r + .001, -.008)], 0x27282b, rubber);
  a.skin([ring(r + .001, -.008), ring(r + .0024, -.009), ring(r + .0036, -.008)], satin, brushed);
  a.skin([ring(r + .0036, -.008), ring(r + .006, .012)], black, rubber);
  const edge = ring(r, 0), centre = [x, y, z];
  const uv = (u, v) => [rect[0] + u * rect[2], rect[1] + v * rect[3]];
  const corner = i => uv(.5 - .5 * Math.cos(i * TAU / n), .5 - .5 * Math.sin(i * TAU / n));
  for (let i = 0; i < n; i++) {
    a.triangle(centre, edge[(i + 1) % n], edge[i], 0xffffff, print, uv(.5, .5), corner(i + 1), corner(i));
  }
  a.rod([x, y, z], [x, y, z - .007], .0086, satin, brushed, 14, .0079, false);
  a.rod([x, y, z - .007], [x, y, z - .009], .0079, coal, rubber, 16, .0067);
  // The vertex shader turns each tip and counterweight about the hub.
  // UVs describe the offset in the needle's own 4 x 65 mm rectangle.
  const pointer = { ...luminous, kind: tach ? TRIM.REV : TRIM.MPH };
  const h = [x + .002, y - .012, z - .005], j = [x - .002, y - .012, z - .005];
  const k = [x - .0007, y + .053, z - .005], l = [x + .0007, y + .053, z - .005];
  a.triangle(h, j, k, 0xff542f, pointer, [0, 1], [1, 1], [.675, 0]);
  a.triangle(h, k, l, 0xff542f, pointer, [0, 1], [.675, 0], [.325, 0]);
}

function cluster(a, l, art) {
  const { x, y, z } = l.eye;
  const d = z + .614, h = y - .282;
  panel(a, x, h - .012, d + .047, .422, .191, .092, .052, coal, leather, 0, true);
  panel(a, x, h - .012, d, .395, .159, .011, .044, 0x090b0e, rubber, 0, true);
  // The edge of the padded visor sweeps forward at its shoulders.
  const hood = [];
  for (let i = -12; i <= 12; i++) {
    const t = i / 12, u = t * t, side = u ** 4;
    const xx = x + .216 * t, yy = h + .087 - u * .012 - side * .073;
    const zz = d - .047 + u * .025;
    hood.push([[xx, yy - .011, d + .013], [xx, yy - .01, zz + .004], [xx, yy - .007, zz],
      [xx, yy - .002, zz], [xx, yy, zz + .006], [xx, yy - .001, d + .039], [xx, yy - .024, d + .069]]);
  }
  a.skin(hood, 0x1d1e21, leather, false, true);
  gauge(a, x + .109, h - .005, d - .008, l.electric ? art.power : art.rev, true);
  gauge(a, x - .109, h - .005, d - .008, art.speed, false);
  // A narrow centre screen between the two instruments. The leading
  // blank cells collapse in the shader, keeping the speed centred.
  panel(a, x, h + .014, d - .007, .096, .076, .004, .006, 0x0a0f15, rubber, 0, true);
  label(a, x, h + .014, d - .0098, .091, .068, art.glass);
  const unit = .017;
  for (let i = 0; i < 3; i++) label(a, x + (i - 1) * unit, h + .025, d - .011,
    unit, .028, art.digits, { ...print, kind: TRIM.DIGIT, shine: i / 255 });
  label(a, x, h + .004, d - .011, .028, .012, art.units);
  label(a, x - .035, h + .018, d - .012, .019, .024, art.gears, { ...print, kind: TRIM.GEAR });
  label(a, x + .035, h + .018, d - .012, .02, .017, art.brake, { ...print, kind: TRIM.BRAKE });
  for (const side of [-1, 1]) {
    a.rod([x + side * .04, h - .075, d - .043], [x + side * .211, h - .042, d - .059], .01, graphite, rubber, 10);
    a.rod([x + side * .169, h - .05, d - .055], [x + side * .219, h - .041, d - .061], .015, coal, rubber, 12, .018);
  }
  a.rod([x, h - .068, d + .018], [x, l.wheel.y - .024, l.wheel.z + .049], .06, black, rubber, 16);
}

// Local +Z runs from the hinge to the thumb button. The grip and
// the driver's hand follow the same pivot through the whole pull.
function handbrake(l, fine) {
  const a = metalwork(), n = fine ? 16 : 10;
  const section = (z, r) => Array.from({ length: n }, (_, i) =>
    [r * Math.cos(i * TAU / n), r * Math.sin(i * TAU / n) * 1.06, z]);
  const c = l.brake.grip;
  a.rod([-.022, 0, 0], [.022, 0, 0], .024, black, rubber, 12);
  a.skin([section(0, .022), section(.042, .018), section(.098, .012)], graphite, rubber);
  a.skin([section(.084, .014), section(.097, .018), section(.1, .018)], satin, brushed);
  a.skin([section(.098, .017), section(.106, .02), section(c - .04, .019),
    section(c + .037, .019), section(c + .05, .02), section(c + .056, .016)], coal, leather);
  a.rod([0, 0, c + .055], [0, 0, c + .059], .016, black, rubber, n);
  a.rod([0, 0, c + .059], [0, 0, c + .069], .011, satin, brushed, n, .009);
  return a.geometry();
}

function consoleStack(a, l, art) {
  const { dashZ, dashY, eye, electric, pickup, seat } = l;
  const w = electric ? .322 : pickup ? .286 : .252;
  const h = w * .59, z = dashZ - .077;
  const y = Math.min(eye.y - .263, Math.max(eye.y - .346, dashY + .028)) - h * .46;
  const t = .174, cs = Math.cos(t), sn = Math.sin(t);
  const sheet = (v, x, width, height, rect, f) =>
    label(a, x, y + v * cs, z + sn * v, width, height, rect, f, t);
  panel(a, 0, y - .13, dashZ + .03, w + .035, .416, .117, .027, 0x212327, leather, .069, true);
  // Stack each bezel in screen space. Translating the canted element
  // along world Z alone used to bury an edge in the layers behind it.
  const frame = (v, gap, width, height, depth, r, col, finish) => {
    const q = gap + depth / 2;
    panel(a, 0, y + v * cs - q * sn, z + v * sn + q * cs, width, height, depth, r, col, finish, t, true);
  };
  frame(-.009, .01, w + .04, h + .056, .079, .018, black, leather);
  frame(-.009, .004, w + .029, h + .046, .017, .012, 0x676b6e, brushed);
  frame(-.009, .001, w + .024, h + .042, .012, .009, 0x080b0e, { rough: .27, metal: .15 });
  sheet(0, 0, w, h, [0, 0, 1, 1], { ...print, kind: TRIM.MAP });
  sheet(-h * .5 - .011, 0, w, .019, art.bar);
  const climateY = y - h * .5 - .071;
  panel(a, 0, climateY, z + .025, w + .019, .073, .048, .014, 0x181b1e, rubber, 0, true);
  label(a, 0, climateY, z, .132, .038, art.climate);
  for (const s of [-1, 1]) {
    const x = s * .103;
    a.rod([x, climateY, z + .004], [x, climateY, z - .013], .024, 0x424649, brushed, 22, .022, false);
    a.rod([x, climateY, z - .013], [x, climateY, z - .016], .022, satin, brushed, 22, .02, false);
    a.rod([x, climateY, z - .016], [x, climateY, z - .018], .02, black, rubber, 22, .018);
    a.box(.0017, .007, .001, x, climateY + .014, z - .018, 0xd9efea, luminous);
  }
  const height = seat.y + .142;
  panel(a, 0, height - .117, seat.z + .115, .249, .224, .92, .039, coal, rubber);
  panel(a, 0, height, seat.z + .227, .215, .022, .596, .01, black, polished);
  panel(a, 0, height + .05, seat.z - .123, .202, .103, .264, .042, graphite, leather, 0, true);
  panel(a, l.brake.x, height + .012, l.brake.z + .025, .057, .045, .102, .021, black, rubber);
  if (electric) {
    a.rod([0, height, seat.z + .261], [0, height + .054, seat.z + .261], .042, satin, polished, 18);
    a.rod([0, height + .05, seat.z + .261], [0, height + .058, seat.z + .261], .036, black, rubber, 18);
  } else {
    a.rod([0, height, seat.z + .303], [0, height + .12, seat.z + .287], .024, satin, polished, 12, .016);
    panel(a, 0, height + .131, seat.z + .283, .055, .066, .082, .026, coal, leather, .23);
  }
}

function vent(a, x, y, z, round) {
  if (round) {
    a.rod([x, y, z + .024], [x, y, z], .052, satin, brushed, 24);
    a.rod([x, y, z], [x, y, z - .002], .046, black, rubber, 24);
  } else {
    panel(a, x, y, z + .012, .143, .079, .026, .014, satin, brushed, 0, true);
    panel(a, x, y, z + .003, .135, .068, .011, .009, black, rubber, 0, true);
  }
  for (let i = -2; i <= 2; i++) {
    const w = round ? Math.sqrt(.042 ** 2 - (.014 * i) ** 2) * 2 : .125;
    a.box(w, .004, .01, x, y + .012 * i, z - .004, 0x454e53, leather);
  }
  a.box(.03, .009, .013, x, y, z - .009, satin, brushed);
}

function frontSeat(a, l, x, fine) {
  const { seat, low, pickup, floor } = l;
  const z = seat.z, y = seat.y;
  const back = low ? -.178 : -.127;
  const seatZ = z - (low ? .193 : .165);
  const inset = pickup ? 0x63483a : low ? 0x393b41 : 0x494e54;
  // Padded head restraint over the shoulder roll and two side bolsters.
  const rest = x > 0 ? { ...leather, kind: TRIM.REST } : leather;
  const pins = x > 0 ? { ...brushed, kind: TRIM.REST } : brushed;
  for (const side of [-1, 1]) {
    a.rod([x + side * .071, y + .44, seatZ], [x + side * .071, y + .64, seatZ - .024], .008, satin, pins, 8);
    panel(a, x + side * .192, y + .218, seatZ + .036, .082, .562, .18, .04, coal, leather, back);
    panel(a, x + side * .188, y - .063, z + .149, .087, .13, .446, .042, coal, leather);
    if (fine) {
      const seam = x + side * .159;
      a.rod([seam, y + .044, seatZ + .095], [seam, y + .463, seatZ + .095 + .445 * back],
        .0026, low ? 0xd09352 : 0x737479, cloth, 5, .0026, false);
    }
  }
  panel(a, x, y + .211, seatZ, .421, .64, .136, .058, graphite, leather, back);
  panel(a, x, y + .263, seatZ + .05, .32, .462, .071, .051, inset, cloth, back, true);
  panel(a, x, y - .11, z + .12, .428, .139, .496, .059, inset, cloth);
  panel(a, x, y + .657, seatZ - .025, .25, .208, .147, .054, graphite, rest, -.077);
  const height = y - .089 - floor;
  if (height > .032) a.box(.385, height, .392, x, floor + height * .5, z + .073, black, rubber);
  if (fine) for (let i = 0; i < 6; i++) {
    const v = .091 + i * .066;
    a.rod([x - .159, y + v, seatZ + .085 + (v - .26) * back],
      [x + .159, y + v, seatZ + .085 + (v - .26) * back], .0017, coal, leather, 5, .0017, false);
  }
}

function cabin(a, l, spec, shape, fine, doors) {
  const { dashZ, dashY, eye, floor, width, seat } = l;
  const cab = spec.cabin;
  const rear = cab.deck, end = cab.cowl;
  const row = (z, side) => {
    const c = shape.cabin(z), x = c.beltX, y = c.beltY;
    const h = Math.max(floor, shape.body(z).ySill + .012);
    return [[side * (x + .002), y - .005, z], [side * (x - .027), y + Math.min(.008, c.railY - y - .006), z],
      [side * (x - .076), y - .031, z], [side * (x - .083), y - .172, z],
      [side * (x - .113), y - .341, z], [side * (x - .086), h, z], [0, h, z]];
  };
  for (const side of [-1, 1]) {
    const rows = Array.from({ length: 19 }, (_, i) => row(rear + i * (end - rear) / 18, side));
    const start = a.count;
    a.skin(rows, graphite, leather, false, side < 0);
    const handle = a.count;
    const left = side * (width - .101);
    const belt = shape.cabin(eye.z).beltY;
    const z = eye.z + .14;
    panel(a, left, belt - .259, z, .098, .075, .56, .03, coal, leather);
    a.rod([left - side * .011, belt - .125, z + .073],
      [left - side * .011, belt - .114, z + .193], .012, satin, polished, 10);
    a.rod([left - side * .027, belt - .247, z + .084],
      [left - side * .007, belt - .161, z + .198], .022, graphite, leather, 8);
    // Only this liner and armrest move. The seats and B pillars stay put.
    doors[side] = { start, handle, end: a.count };
    const beltRail = cab.pillars[0];
    if (beltRail !== undefined && beltRail > rear && beltRail < cab.roofFront) {
      const pillar = shape.cabin(beltRail);
      a.rod([side * (pillar.beltX - .042), pillar.beltY - .046, beltRail],
        [side * (pillar.railX - .051), pillar.railY - .01, beltRail], .032, coal, rubber);
    }
    frontSeat(a, l, side * seat.x, fine);
  }
  // Below the glass, close off the engine and luggage compartments.
  for (const z of [end - .021, rear + .028]) {
    const c = shape.cabin(z), y = c.beltY - .006;
    a.box(c.beltX * 2, y - floor, .056, 0, floor + (y - floor) / 2, z, black, cloth);
  }
  if (spec.cargo) {
    a.box(width * 1.96, l.top - floor, .038, 0, (floor + l.top) / 2, rear, graphite, leather);
    for (let i = -3; i <= 3; i++) a.box(.043, l.top - floor - .212, .08, i * .174,
      (l.top + floor) / 2, rear, coal, rubber);
  } else if (eye.z - rear > 1.205 && !l.low) {
    // Rear bench and head restraints just inside the backlight.
    const z = Math.max(cab.roofRear + .107, eye.z - 1.081);
    const y = Math.min(shape.cabin(z).beltY + .037, seat.y + .53);
    panel(a, 0, y - .29, z, width * 1.69, .58, .137, .064, graphite, cloth, -.112);
    for (const s of [-1, 1]) panel(a, s * seat.x, y + .074, z - .029, .228, .189, .12, .051, coal, leather);
    panel(a, 0, seat.y - .064, z + .262, width * 1.71, .167, .493, .068, graphite, cloth);
  }
  // Roll the dash down to the cowl at the foot of the windshield.
  const sill = shape.body(end);
  const cross = (x, s) => {
    const y = dashY - .024 * s * s;
    return [[x, y - .244, dashZ + .05], [x, y - .081, dashZ + .009], [x, y - .028, dashZ],
      [x, y + .003, dashZ + .022], [x, y + .006, dashZ + .071],
      [x, sill.yT - (sill.yT - sill.yE) * s * s - .004, end]];
  };
  a.skin(Array.from({ length: 13 }, (_, i) => cross((i - 6) * width / 6, (i - 6) / 6)), coal, leather, false, true);
  panel(a, 0, dashY - .212, dashZ + .064, width * 1.89, .362, .114, .042, graphite, leather, 0, true);
  const trim = l.pickup ? 0x935838 : l.electric ? 0x53bdcf : l.low ? 0xde9736 : satin;
  for (const s of [-1, 1]) {
    vent(a, s * (width - .114), dashY - .088, dashZ - .006, l.low);
    const y = dashY - .118;
    a.rod([s * .112, y, dashZ], [s * (width - .195), y, dashZ], .008, trim, brushed, 7);
    a.rod([s * .148, y + .011, dashZ], [s * (width - .193), y + .011, dashZ], .002, trim, accent, 5);
    if (fine) for (let i = 0; i < 74; i++) {
      const x = (i + .38) * width / 75;
      const y = dashY + .0053 - .024 * (x / width) ** 2;
      const p = (u, v) => [s * (x + u), y, dashZ + .036 + v];
      a.face(p(0, 0), p(.006, .0004), p(.006, .0018), p(0, .0014), 0x746b61, cloth);
    }
  }
  // Adjustable interior mirror tucked into the windshield header.
  if (l.mirror) {
    const { y, z } = l.mirror;
    const support = [0, shape.cabinTop(shape.cabin(cab.roofFront), 0) - .015, cab.roofFront];
    a.rod([0, y + .028, z + .007], support, .009, black, rubber, 8);
    a.rod([0, support[1] - .006, support[2]], [0, support[1] + .009, support[2]], .016, coal, rubber, 12, .018);
    panel(a, 0, y, z, .242, .07, .026, .015, coal, leather);
  }
}

export function cockpitModel(spec, shape, l, art, fine) {
  const a = metalwork(), doors = {};
  cabin(a, l, spec, shape, fine, doors);
  cluster(a, l, art);
  consoleStack(a, l, art);
  const fittings = a.geometry();
  fittings.userData.doors = doors;
  const p = fittings.attributes.position;
  // Low sports frames recess the seat and console right to the
  // floorpan. Stop the upholstery at the metal on those cars.
  for (let i = 0; i < p.count; i++) {
    if (p.getY(i) > l.floor + .15) continue;
    const h = shape.body(p.getZ(i)).ySill + .01;
    if (p.getY(i) < h) p.setY(i, h);
  }
  return { fittings, rim: wheelRim(l, art, fine), lever: handbrake(l, fine) };
}
