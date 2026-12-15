// Freight locomotives, grain hoppers, tanks and sliding door boxcars.
import {
  INK, DARK, CAST, RIM, STEEL, POLISH, PAINT, IRON, GASKET, CAB,
  LETTERS, GRILLE, GLOW, side, end, lamp, horns, underframe, machinery
} from './rail-parts.js';

const BLUE = 0x1a4074, GOLD = 0xe6b836, EDGE = 0x415772, GLASS = 0x142733;
const OXIDE = { kind: 10, metal: .19, rough: .71, shine: .073 };
const sides = [-1, 1];

function railing(b, x, start, stop, y, hex = GOLD) {
  const n = Math.max(1, Math.ceil((stop - start) / 1.366));
  for (let i = 0; i <= n; i++) {
    const z = start + i * (stop - start) / n;
    b.rod([x, y, z], [x, y + 1, z], .027, hex, PAINT, 5);
    b.box(.082, .144, .082, x, y + .067, z, DARK, IRON);
  }
  for (const up of [.48, 1]) b.rod([x, y + up, start], [x, y + up, stop], .023, hex, PAINT);
}

function fan(b, z, full) {
  b.rod([0, 4.107, z], [0, 4.316, z], .832, 0x39424a, STEEL, 18);
  b.rod([0, 4.315, z], [0, 4.344, z], .758, INK, IRON, 20);
  b.rod([0, 4.345, z], [0, 4.399, z], .238, 0x726d62, STEEL, 12);
  for (let i = 0; i < 8; i++) {
    const t = Math.PI * i / 4;
    const p = (r, a) => [Math.cos(a) * r, 4.351, z + Math.sin(a) * r];
    b.face(p(.2, t), p(.2, t + .24), p(.72, t + .41), p(.677, t + .06), 0x464541, IRON);
  }
  if (full) for (let i = -6; i <= 6; i++) {
    const x = i * .118;
    b.box(.028, .024, 2 * Math.sqrt(.592 - x * x), x, 4.393, z, 0x55595b, STEEL);
  }
}

export function diesel(b, a, full, unit) {
  const L = 19.8, h = L / 2, short = unit === '391';
  const road = short ? 'CENTRAL' : 'ANN ARBOR';
  const paint = short ? 0x185579 : BLUE;
  underframe(b, L, full);
  machinery(b, L);
  // The full width cab sits between the machinery hood and a short
  // nose. Keep the forward and side windows clear of the engine room.
  b.box(3.122, .154, L - .142, 0, 1.441, 0, paint, PAINT);
  b.box(2.04, 2.443, 12.973, 0, 2.734, -2.503, paint, PAINT);
  b.box(2.288, .247, 12.798, 0, 4.008, -2.506, 0x2a4362, PAINT);
  // Hollow below the windscreen. A filled plinth here sliced through
  // the seats, instrument housing and controls at the driver's eye.
  b.box(2.936, 2.486, .105, 0, 2.737, 4.018, paint, PAINT);
  b.box(2.936, 1.492, .152, 0, 2.254, 7.136, paint, PAINT);
  for (const s of sides) b.box(.09, 1.492, 3.252, s * 1.423, 2.254, 5.586, paint, PAINT);
  b.box(2.929, .266, 3.26, 0, 4.091, 5.593, paint, PAINT);
  const roof = z => [[-1.585, 4.19, z], [-1.035, 4.556, z], [1.035, 4.556, z], [1.585, 4.19, z]];
  const rear = roof(3.69), front = roof(7.464);
  b.skin([rear, front], 0x464d54, STEEL, false);
  b.cap(front, paint, PAINT);
  b.cap(rear, paint, PAINT, true);
  b.box(3.133, .081, 3.796, 0, 4.196, 5.572, DARK, STEEL);
  // Forward hood narrows on both corners.
  const nose = h => [[-1.062, h, 7.189], [-1.062, h, 8.73], [-.754, h, 9.064],
    [.754, h, 9.064], [1.062, h, 8.73], [1.062, h, 7.189]];
  b.skin([nose(1.5), nose(2.715)], paint, PAINT);
  b.cap(nose(2.715), 0x243a55, PAINT);
  b.skin([nose(2.244), nose(2.422)].map(row => row.map(([x, y, z]) => [x * 1.004, y, z + .007])), GOLD, PAINT);
  b.box(.116, 1.113, .148, 0, 3.487, 7.202, EDGE, PAINT);
  b.box(2.915, .306, .14, 0, 2.928, 7.207, paint, PAINT);
  b.box(.44, .418, .227, 0, 4.263, 7.434, INK, IRON);
  lamp(b, 0, 4.376, 7.561, .083);
  lamp(b, 0, 4.166, 7.561, .083);
  for (const s of sides) {
    // Three posts at the side of the cab, sliding panes, sun shade and wipers.
    for (const z of [4.019, 4.659, 5.929, 7.153]) b.box(.115, 1.101, .128, s * 1.415, 3.485, z, paint, PAINT);
    end(b, .725 * s, 3.513, 7.198, 1.355, .94, GLASS, CAB);
    b.box(.173, .057, 2.722, s * 1.486, 3.99, 5.903, DARK, STEEL, s * -.117);
    side(b, s * 1.437, 3.491, 5.59, 3.214, .979, GLASS, CAB);
    b.box(.96, .287, .098, s * .795, 4.135, 7.466, INK, IRON);
    end(b, s * .795, 4.135, 7.517, .81, .231, INK, GLOW, a.label(unit));
    b.rod([s * .162, 3.048, 7.256], [s * .797, 3.181, 7.241], .014, INK);
    b.rod([s * .403, 3.15, 7.229], [s * 1.203, 3.209, 7.229], .019, INK);
    b.rod([s * .157, 3.05, 7.18], [s * .162, 3.05, 7.269], .035, DARK);
    b.box(.12, .72, .056, s * 1.511, 2.52, 6.711, RIM, STEEL);
    side(b, s * 1.474, 2.329, 5.627, 1.927, .528, paint, LETTERS, a.label(unit, '#f9c444', 128, 64));
    // High, screened cooling bank, access hatches and sill stripe.
    b.box(.09, .134, 19.608, s * 1.531, 1.35, 0, GOLD, PAINT);
    b.box(.052, .926, 5.661, s * 1.047, 3.449, -5.899, EDGE, PAINT);
    side(b, s * 1.076, 3.441, -5.899, 5.513, .859, 0x161c23, GRILLE);
    for (let j = 0; j < 8; j++) b.box(.044, .916, .061, s * 1.087, 3.437, -8.569 + .761 * j, paint, PAINT);
    side(b, s * 1.027, 3.229, .589, 5.102, .69, paint, LETTERS, a.label(road, '#f2c34c', 512, 80));
    for (let j = 0; j < 13; j++) {
      const z = j * .964 - 8.387;
      b.box(.022, 1.259, .932, s * 1.035, 2.232, z, 0x253855, IRON);
      b.box(.039, 1.206, .886, s * 1.045, 2.234, z, paint, PAINT);
      if (full) {
        b.box(.057, .132, .034, s * 1.076, 2.357, z + .37, RIM);
        side(b, s * 1.069, 2.008, z, .81, .487, 0x162944, GRILLE);
      }
    }
    railing(b, 1.511 * s, -9.035, 3.782, 1.52);
    railing(b, 1.511 * s, 7.415, 9.076, 1.52);
    // End rail, reflective step edges, wear plate, boarding ladders.
    b.box(2.556, .783, .211, 0, .875, s * 9.526, 0x24262a, IRON);
    b.box(2.476, .097, .235, 0, .482, s * 9.552, 0x56493e, IRON, .017);
    for (const t of sides) {
      b.rod([t * 1.19, 1.477, s * 9.675], [t * 1.19, 2.497, s * 9.675], .031, GOLD, PAINT);
      b.rod([t * .282, 2.5, s * 9.675], [t * 1.21, 2.5, s * 9.675], .032, GOLD, PAINT);
      b.rod([t * .286, 1.49, s * 9.675], [t * .286, 2.5, s * 9.675], .029, GOLD, PAINT);
      b.rod([t * 1.51, 1.039, s * 9.554], [t * 1.51, 2.513, s * 9.065], .034, GOLD, PAINT);
      b.rod([t * 1.491, 2.516, s * 9.053], [t * 1.19, 2.505, s * 9.679], .025, GOLD, PAINT);
      for (let j = 0; j < 4; j++) {
        const y = .477 + .264 * j;
        b.box(.328, .065, .71, 1.418 * t, y, s * 9.373, 0x544e45, IRON);
        b.box(.033, .056, .695, 1.583 * t, y, s * 9.373, GOLD, PAINT);
      }
      b.box(.311, .295, .136, t * .971, 1.655, s * 9.731, DARK, IRON);
    }
    lamp(b, s * .971, 1.662, 9.795, .096);
    lamp(b, s * 1.058, 1.659, -9.792, .072, true);
    b.box(.103, .313, 1.085, s * .684, 4.257, -1.593, DARK);
  }
  for (const z of [-7.722, -5.837, -3.969]) fan(b, z, full);
  b.box(1.026, .276, .752, 0, 4.231, -.627, 0x37383a);
  b.box(.52, .244, .532, 0, 4.472, -.627, INK, IRON);
  horns(b, 0, 4.188, 2.715);
  end(b, 0, 3.091, -8.992, 1.41, .641, paint, LETTERS, a.label(unit, '#f9c444', 128, 64));
  return L;
}

// Freight steps and the handbrake at the B end.
function fittings(b, h, y, full) {
  for (const s of sides) {
    for (const t of sides) {
      const x = s * 1.395, z = t * (h - .446);
      b.box(.136, .112, .725, x, .617, z, CAST, IRON);
      for (const a of [-.29, .29]) b.rod([x, .614, z + a], [x, 1.229, z + a], .035, CAST);
    }
    if (!full) continue;
    const x = s * 1.016, z = s * (h - .071);
    for (const dx of [-.245, .245]) b.rod([x + dx, 1.214, z], [x + dx, y, z], .029, DARK, IRON);
    for (let v = 1.488; v < y; v += .408) b.rod([x - .255, v, z], [x + .255, v, z], .029, 0x736b5d, STEEL);
  }
  if (!full) return;
  b.box(.22, .319, .18, .281, 2.122, -h + .098, CAST, IRON);
  const p = i => [.281 + .228 * Math.sin(i * Math.PI / 6), 2.122 + .228 * Math.cos(i * Math.PI / 6), -h - .022];
  for (let i = 0; i < 12; i++) {
    b.rod(p(i), p(i + 1), .022, 0xbfc4bb, STEEL, 5, .022, false);
    if (!(i % 3)) b.rod([.281, 2.122, -h + .036], p(i), .018, RIM, STEEL);
  }
}

function stencils(b, a, hex, x, z, y, text) {
  side(b, x, y, z, 2.109, .3, hex, LETTERS, a.label(text, '#ece8d9', 256));
  side(b, x, y - .409, z + Math.sign(x) * .278, 1.437, .134, hex, LETTERS, a.label('LD LMT   201500'));
  side(b, x, y - .594, z + Math.sign(x) * .278, 1.437, .134, hex, LETTERS, a.label('LT WT     61500'));
}

export function boxcar(b, a, full, hex = 0x874631, id) {
  const L = 17.4, h = L / 2;
  underframe(b, L, full, true);
  b.box(2.939, 3.449, L - .544, 0, 3.04, 0, hex, { ...OXIDE, kind: 11 });
  b.box(3.108, .081, L - .387, 0, 4.77, 0, 0x78746e, STEEL);
  if (full) for (let i = -10; i <= 10; i++) b.box(3.022, .065, .058, 0, 4.831, i * .806, 0x625e5b, OXIDE);
  for (const s of sides) {
    for (const y of [1.405, 4.685]) b.box(.107, .176, L - .426, s * 1.504, y, 0, hex, OXIDE);
    for (const t of sides) for (let j = 0; j < 9; j++) {
      const z = (2.043 + .786 * j) * t;
      b.box(.098, 3.199, .108, s * 1.506, 3.031, z, hex, OXIDE);
      if (!(j % 3)) b.box(.021, .097, .31, s * 1.564, 1.387, z, 0xf0bb46, PAINT);
    }
    // Ribbed sliding doors, upper track, lock bar and latch.
    b.box(.078, 3.14, 3.99, 1.506 * s, 3.019, 0, INK, GASKET);
    b.box(.084, 3.044, 3.788, 1.545 * s, 3.011, 0, 0x6b3a2e, OXIDE);
    for (let i = -3; i <= 3; i++) b.box(.043, .127, 3.699, 1.599 * s, 3.011 + i * .398, 0, 0x784738, OXIDE);
    for (const t of sides) {
      b.box(.103, 3.092, .077, 1.575 * s, 3.021, t * 1.873, hex, IRON);
      b.box(.101, .074, 7.963, 1.558 * s, 3.001 + t * 1.585, -s * 1.921, CAST);
    }
    b.rod([1.639 * s, 1.586, .578], [1.639 * s, 4.509, .578], .043, RIM, IRON);
    b.box(.076, .093, 1.292, 1.643 * s, 2.627, .006, 0xb39056, IRON);
    stencils(b, a, hex, 1.56 * s, 6.625 * s, 3.826, (id > 30 ? 'GLC   ' : 'A A   ') + (8353 + id * 87));
    side(b, 1.564 * s, 3.626, -6.716 * s, .998, .563, 0x151615, LETTERS, a.label('AB   74'));
    b.box(2.908, 3.162, .097, 0, 3.047, (h - .22) * s, 0x64453b, GRILLE);
  }
  fittings(b, h, 4.697, full);
  return L;
}

export function hopper(b, a, full, hex = 0xa2a199, id) {
  const L = 16, h = L / 2;
  underframe(b, L, full, true);
  // Three tapered discharge bays and a recessed bin opening.
  for (const z of [-4.62, 0, 4.62]) {
    const mouth = (y, x, u) => [[-x, y, z - u], [-x, y, z + u], [x, y, z + u], [x, y, z - u]];
    const low = z ? .976 : .602;
    b.skin([mouth(low, .751, .579), mouth(1.934, 1.409, 2.294)], hex, OXIDE);
    b.box(1.827, .206, 1.316, 0, low, z, CAST, IRON);
    b.rod([-1.217, low, z], [1.217, low, z], .069, 0x979489);
  }
  b.box(2.964, 2.694, 14.018, 0, 3.063, 0, hex, { ...OXIDE, kind: 12 });
  b.box(2.748, .132, 13.803, 0, 4.407, 0, 0x3b3732, IRON);
  for (const s of sides) {
    for (const y of [1.789, 4.419]) b.box(.145, .131, 14.324, s * 1.497, y, 0, 0x66655c, IRON);
    for (let i = -6; i <= 6; i++) {
      b.box(.111, 2.567, .11, s * 1.523, 3.103, i * 1.139, hex, OXIDE);
      if (!(i % 2)) b.box(.034, .1, .343, s * 1.567, 1.798, i * 1.139, 0xf5b724, PAINT);
    }
    stencils(b, a, 0x363331, 1.583 * s, 4.455 * s, 3.556, 'G L C    ' + (53767 + id * 49));
    b.box(2.892, .854, .218, 0, 1.697, 7.258 * s, hex, IRON);
    for (const x of [-1.357, 1.357]) {
      b.rod([x, 1.297, 7.681 * s], [x, 4.295, 7.098 * s], .053, RIM, IRON);
      b.rod([x, 1.324, 7.618 * s], [x, 2.31, 7.618 * s], .046, RIM, IRON);
    }
    b.rod([-1.352, 2.312, 7.618 * s], [1.356, 2.312, 7.618 * s], .046, RIM, IRON);
  }
  fittings(b, h, 2.482, full);
  return L;
}

export function tank(b, a, full, hex = 0x292d30, id) {
  const L = 17.8, h = L / 2, skin = hex;
  underframe(b, L, full);
  const ring = (z, r) => Array.from({ length: full ? 28 : 16 }, (_, i) => {
    const t = i * 2 * Math.PI / (full ? 28 : 16);
    return [r * Math.cos(t), 2.744 + r * Math.sin(t), z];
  });
  const half = [[7.061, 1.481], [7.443, 1.435], [7.792, 1.269], [8.052, .987], [8.197, .565], [8.255, .19]];
  const rows = [...half.map(([z, r]) => ring(-z, r)).reverse(), ...half.map(([z, r]) => ring(z, r))];
  b.skin(rows, skin, { kind: 10, metal: .294, rough: .456, shine: .251 });
  b.cap(rows[0], skin, STEEL, true);
  b.cap(rows.at(-1), skin, STEEL);
  b.box(1.366, .119, 2.419, 0, 4.202, 0, DARK, IRON);
  b.rod([0, 4.212, 0], [0, 4.506, 0], .438, DARK, IRON, 16);
  b.rod([0, 4.505, 0], [0, 4.586, 0], .499, 0x504d45, STEEL, 16);
  for (const s of sides) {
    for (const z of [3.117, 6.477]) {
      b.skin([ring((z - .053) * s, 1.498), ring((z + .053) * s, 1.498)], 0x464540, STEEL);
    }
    const x = s * 1.45;
    b.rod([x, 1.441, -8.039], [x, 1.441, 8.039], .038, CAST, IRON);
    b.box(.335, .122, 16.441, 1.267 * s, 1.286, 0, DARK, IRON);
    for (const t of sides) {
      const z = .254 * t;
      b.rod([s * 1.539, .675, z], [s * 1.539, 3.684, z], .028, 0x747167);
      b.rod([s * 1.539, 3.684, z], [s * .642, 4.378, z], .028, 0x747167);
      b.rod([x, 1.408, t * 8.035], [x, 2.369, t * 8.035], .029, GOLD, PAINT);
      b.rod([x, 2.369, t * 8.035], [x, 2.369, t * 8.641], .029, GOLD, PAINT);
      b.box(.179, .48, .121, 1.419 * s, 2.786, 5.618 * t, 0xe9b536, PAINT);
    }
    for (let i = 0; i < 9; i++) b.rod([s * 1.552, .71 + .357 * i, -.264], [s * 1.552, .71 + .357 * i, .264], .025, RIM);
    railing(b, .599 * s, -1.16, 1.16, 4.212, 0x676155);
    stencils(b, a, skin, s * 1.484, 4.316 * s, 3.114, 'UTLX   ' + (19775 + id * 153));
    b.rod([-1.45, 2.368, s * 8.641], [1.45, 2.368, s * 8.641], .031, GOLD, PAINT);
    b.box(2.9, .107, .819, 0, 1.282, 8.357 * s, INK, IRON);
  }
  return L;
}

// A couple of hand-drawn, fading pieces on the lower half of some
// freight cars. Project across the flanges and ribs in the car's own
// coordinates. No alpha decals, extra surfaces or separate draw.
export function freightPaint(geo, atlas, kind, id) {
  if (kind === 'tank' || (id !== 2 && id !== 3 && id !== 9)) return;
  const which = kind === 'hopper';
  const art = atlas.pieces ??= [];
  if (!art[which]) art[which] = atlas.tile(944, 144, (c, w, h) => {
    c.translate(which ? w * .61 : w * .785, h * .728);
    c.scale(which ? 1.26 : .942, .753);
    const dot = (x, y, r) => {
      c.beginPath(); c.arc(x, y, r, 0, 2 * Math.PI); c.fill();
    };
    const accent = which ? '#d47c47' : '#60a0b3';
    c.fillStyle = accent;
    for (let i = -8; i <= 8; i++) dot(i * 15, 1 - Math.cos(i) * 11, 19 + (i * i % 16));
    c.lineJoin = c.lineCap = 'round';
    for (const [dy, ink, line] of [[6, '#171621', 28], [0, '#282633', 26], [0, which ? '#92b2b2' : '#d4cab1', 17], [-3, '#ece4d2', 3]]) {
      c.strokeStyle = ink;
      c.lineWidth = line;
      c.beginPath();
      if (which) {
        c.moveTo(-134, dy - 21);
        c.lineTo(-57, dy - 39); c.lineTo(-117, dy + 15); c.lineTo(-28, dy + 3);
        c.lineTo(-16, dy - 34); c.lineTo(-64, dy - 9); c.lineTo(-16, dy + 9);
        c.lineTo(27, dy - 24); c.lineTo(6, dy + 21); c.lineTo(52, dy - 6);
        c.moveTo(50, dy - 35); c.lineTo(47, dy - 14);
        c.bezierCurveTo(139, dy - 74, 112, dy + 2, 61, dy + 10);
        c.lineTo(139, dy - 6);
      } else {
        c.moveTo(-135, dy + 8);
        c.lineTo(-67, dy - 27); c.lineTo(-104, dy + 14); c.lineTo(-41, dy - 8);
        c.bezierCurveTo(-33, dy - 49, -82, dy - 4, -40, dy + 8);
        c.lineTo(-28, dy + 12); c.lineTo(-3, dy - 40); c.lineTo(-7, dy + 8);
        c.lineTo(43, dy - 31); c.lineTo(19, dy + 21); c.lineTo(76, dy - 21);
        c.bezierCurveTo(97, dy - 33, 89, dy - 1, 58, dy + 18);
        c.lineTo(121, dy - 13);
      }
      c.stroke();
    }
    c.fillStyle = '#20222b';
    dot(-123, -17, 8); dot(-141, -29, 4); dot(113, 12, 7);
    c.fillStyle = '#f7dfc5';
    dot(-100, -42, 4); dot(92, -46, 7); dot(110, -54, 3);
    c.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 184; i++) c.fillRect(148 * Math.sin(i * 357), (i * 13 % 87) - 48, i % 6, 1);
  });
  const [u, v, w, h] = art[which];
  const { position: p, normal: n, finish: f, uv } = geo.attributes;
  const box = kind === 'boxcar';
  const L = box ? 17.4 : 16, bottom = box ? 1.3 : 1.72, top = box ? 4.78 : 4.45;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    // The long sides are separate flat-shaded faces. Do not wrap
    // the piece onto the ends, roof or the tapered hopper bottoms.
    if (Math.abs(x) < 1.41 || Math.abs(n.getX(i)) < .97 || Math.round(f.getZ(i) * 255) < 10) continue;
    if (id === 9 && x < 0) continue;
    const t = Math.max(0, Math.min(1, (top - p.getY(i)) / (top - bottom)));
    uv.setXY(i, u + w * (.5 - Math.sign(x) * p.getZ(i) / L), v + h * t);
  }
}
