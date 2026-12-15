// Metres above the mounting feet, with the front facing +Z.
// One shared, indexed shape for each kind across the whole map.
import { metalwork } from './metalwork.js';
import { parkArt } from './park-art.js';
import { parkFinish, cast, enamel, zinc, brass, flat, satin, board, post, badge } from './park-finish.js';

const iron = 0x263333, dark = 0x171c1e, silver = 0xa6aaab, pine = 0x234e42;
const cedar = [0x98643e, 0xad7347, 0xa06b41, 0xb77d4f, 0x986341];
const sides = [-1, 1];
const tau = 2 * Math.PI;

function plate(b, w, h, x, y, z, hex, tile) {
  const l = x - w / 2, r = x + w / 2, a = y - h / 2, d = y + h / 2;
  b.face([l, a, z], [r, a, z], [r, d, z], [l, d, z], hex, badge, tile);
}

// Extrude a convex profile in the plane of two axes. Keep the long
// edges sharp so a chamfer catches light independently of the face.
export function beam(b, front, back, hex, finish) {
  b.cap(front, hex, finish, true);
  b.cap(back, hex, finish);
  for (let i = 0; i < front.length; i++) {
    const j = (i + 1) % front.length;
    b.face(front[i], front[j], back[j], back[i], hex, finish);
  }
}

// Sweep a continuous tube along a side elevation. The common ring
// through each bend means the hand rail has no overlapping end caps.
function bend(b, x, path, r, hex, finish, n = 8) {
  const rings = path.map(([y, z], j) => {
    const [a, c] = path[Math.max(0, j - 1)], [d, e] = path[Math.min(j + 1, path.length - 1)];
    const k = r / Math.hypot(d - a, e - c);
    return Array.from({ length: n }, (_, i) => {
      const a0 = i * tau / n, w = Math.sin(a0) * k;
      return [x + r * Math.cos(a0), y + w * (e - c), z - w * (d - a)];
    });
  });
  b.skin(rings, hex, finish);
  b.cap(rings[0], hex, finish, true);
  b.cap(rings.at(-1), hex, finish);
}

function slat(b, half, h, d, y, z, hex, fine, anchor, tilt = 0) {
  if (!fine && !tilt) { b.box(2 * half, h, d, 0, y, z, hex, board); return; }
  const c = Math.cos(tilt), s = Math.sin(tilt);
  const p = (x, a, e) => [x, y + a * c - e * s, z + a * s + e * c];
  const a = h / 2, e = d / 2, k = .0055;
  const profile = fine ?
    [[-a, -e + k], [-a + k, -e], [a - k, -e], [a, -e + k], [a, e - k], [a - k, e], [-a + k, e], [-a, e - k]] :
    [[-a, -e], [a, -e], [a, e], [-a, e]];
  const end = x => profile.map(([u, v]) => p(x, u, v));
  beam(b, end(-half), end(half), hex, board);
  if (!fine) return;
  // Washer and the domed head of the carriage bolt.
  for (const x of [-anchor, anchor]) {
    const at = q => tilt ? p(x, 0, e + q) : p(x, a + q, 0);
    b.rod(at(0), at(.0032), .0118, 0x8e9089, zinc, 6, .0081, false);
    const ring = Array.from({ length: 6 }, (_, i) => {
      const u = .0081 * Math.sin(i * tau / 6), v = .0081 * Math.cos(i * tau / 6);
      return tilt ? p(x + v, u, e + .0032) : p(x + v, a + .0032, -u);
    });
    b.cap(ring, 0xb6b5ac, zinc);
  }
}

function bench(b, fine, art) {
  for (let i = 0; i < 4; i++) slat(b, .91, .043, .094, .4485, -.162 + i * .108, cedar[i], fine, .778);
  for (let i = 0; i < 3; i++) slat(b, .91, .106, .04, .595 + i * .119, -.208 - i * .0192, cedar[2 - i], fine, .778, -.16);
  // Keep all three seats clear. The return of each arm turns back
  // into the side of its support below the lip of the seat.
  b.box(1.558, .05, .044, 0, .369, -.132, iron, cast);
  for (const s of sides) {
    const x = s * .778;
    b.box(.06, .053, .463, x, .401, -.016, iron, cast);
    for (const q of sides) {
      const p = q * .179;
      b.box(.102, .029, .105, x, .0145, p, iron, cast);
      if (fine) {
        bend(b, x, [[.018, p], [.113, p - q * .009], [.307, q * .111], [.392, q * .107]], .031, iron, cast);
        b.rod([x, .032, p], [x, .059, p], .044, 0x36433e, cast, 8, .035, false);
      } else b.rod([x, .02, p], [x, .405, q * .118], .038, iron, cast, 5, .029, false);
    }
    const n = fine ? 8 : 5;
    b.rod([x, .393, -.217], [x, .868, -.301], .031, iron, cast, n);
    bend(b, x, fine ? [[.406, .155], [.595, .168], [.633, .159], [.655, .136], [.665, .105], [.663, -.249]]
      : [[.42, .153], [.647, .153], [.647, -.219]], .022, iron, cast, n);
    if (fine) {
      b.rod([x - .044, .4, -.216], [x + .044, .4, -.216], .016, 0x797972, zinc);
      b.rod([x - .044, .4, .154], [x + .044, .4, .154], .016, 0x797972, zinc);
      bend(b, x, [[.042, -.177], [.211, -.114], [.272, -.071], [.298, -.006], [.27, .078], [.213, .117], [.042, .177]],
        .014, iron, cast, 6);
    }
  }
  if (fine) {
    const p = (x, y, z) => [x, .833 + y * .987 + z * .159, -.2464 - y * .159 + z * .987];
    b.face(p(-.148, -.036, .022), p(.148, -.036, .022), p(.148, .036, .022), p(-.148, .036, .022), 0x24342e, badge, art.bench);
  }
}

function table(b, fine) {
  // Two places on each side at z = ±.62. Narrow braces leave room
  // for knees under the top and for feet either side of each trestle.
  const count = fine ? 5 : 3, pitch = .78 / count;
  for (let i = 0; i < count; i++) slat(b, .943, .05, pitch - .009, .745, -.39 + (i + .5) * pitch, cedar[i], fine, .697);
  for (const s of sides) {
    const x = s * .697;
    if (fine) {
      for (const t of sides) slat(b, .943, .046, .125, .437, s * .62 + t * .068, cedar[t + 1], fine, .697);
      b.rod([x, .374, 0], [.011 * s, .691, 0], .021, 0x67675d, zinc, 7);
    } else slat(b, .943, .046, .258, .437, s * .62, cedar[1], false);
    b.box(.071, .062, 1.46, x, .383, 0, 0x354b43, cast);
    b.box(.071, .054, .721, x, .694, 0, 0x354b43, cast);
    for (const t of sides) {
      const z = t * .53;
      b.rod([x, .025, z], [x, .705, t * .192], .036, 0x3e5549, cast, fine ? 9 : 5, .036, false);
      b.box(.108, .034, .121, x, .017, z, 0x37453d, cast);
      if (fine) {
        b.box(.091, .102, .105, x, .382, .351 * t, 0x2d423b, cast);
        b.rod([x, .383, t * .35], [x + s * .053, .383, t * .35], .0131, silver, zinc, 6);
      }
    }
  }
  b.box(.085, .054, .727, 0, .694, 0, 0x745338, board);
  b.box(1.44, .04, .04, 0, .676, 0, iron, cast);
}

// From bottom to top, optionally turning back into the inside of
// an opening. A fresh profile at a crease gives the lip a hard edge.
function turn(b, n, profile, hex, finish, bottom = false, top = false) {
  const rings = profile.map(([y, r]) => Array.from({ length: n }, (_, i) =>
    [r * Math.cos(tau * i / n), y, -r * Math.sin(tau * i / n)]));
  b.skin(rings, hex, finish);
  if (bottom) b.cap(rings[0], hex, finish, true);
  if (top) b.cap(rings.at(-1), hex, finish);
}

function trash(b, fine, art) {
  const n = fine ? 24 : 12;
  turn(b, n, [[-.041, .24], [.056, .258], [.112, .265]], iron, cast, true);
  turn(b, n, [[.095, .254], [.796, .266]], dark, flat);
  const nr = fine ? 24 : 12;
  for (let i = 0; i < nr; i++) {
    const theta = i * tau / nr;
    const p = (h, r, a) => [Math.sin(a) * r, h, Math.cos(a) * r];
    const span = .407 * tau / nr;
    const l = theta - span, r = theta + span;
    const section = (h, d) => [p(h, d, l), p(h, d, r), p(h, d - .021, r), p(h, d - .021, l)];
    const a = section(.087, .275), z = section(.824, .287);
    for (let j = 0; j < 4; j++) {
      if (j === 2 || (!fine && j)) continue;
      const k = (j + 1) % 4;
      b.face(a[j], a[k], z[k], z[j], i % 3 === 0 ? 0x295143 : pine, cast);
    }
  }
  for (const y of [.092, .739]) {
    const r = y === .092 ? .281 : .293;
    turn(b, n, [[y, r - .007], [y + .006, r], [y + .045, r], [y + .051, r - .007]], 0x26473e, cast);
  }
  turn(b, n, [[.797, .295], [.844, .308], [.898, .31], [.934, .279], [.939, .188], [.925, .17]], 0x34483f, satin);
  turn(b, n, [[.926, .171], [.904, .159], [.703, .161]], 0x101313, flat, false, true);
  b.box(.16, .16, .03, 0, .605, .276, 0x18312d, cast);
  plate(b, .15, .15, 0, .605, .292, 0x18312d, art.bin);
}

function recycling(b, fine, art) {
  const blue = 0x265c94;
  const section = (y, u, v, r) => [[-u + r, y, v], [u - r, y, v], [u, y, v - r], [u, y, -v + r],
    [u - r, y, -v], [-u + r, y, -v], [-u, y, -v + r], [-u, y, v - r]];
  beam(b, section(.079, .205, .279, .036), section(.937, .288, .342, .042), blue, satin);
  b.box(.58, .051, .688, 0, .913, 0, 0x215183, satin);
  beam(b, section(.942, .306, .369, .034), section(1, .299, .364, .036), 0x1a4778, satin);
  b.box(.204, .038, .057, 0, .955, .364, 0x244f85, satin);
  for (const s of sides) {
    const x = s * .219;
    b.rod([x - .032, .102, -.267], [x + .032, .102, -.267], .108, dark, flat, fine ? 16 : 8);
    b.rod([x, .102, -.267], [x + s * .044, .102, -.267], .057, 0x414447, satin, 9);
    b.box(.076, .098, .083, s * .149, .036, .205, blue, satin);
    b.box(.058, .089, .15, x, .942, -.35, 0x1d4a7c, satin);
    if (fine) {
      for (let i = 0; i < 2; i++) b.box(.027, .012, .48, s * (.099 + .085 * i), 1.005, -.011, 0x1f5088, satin);
    }
  }
  b.rod([-.255, .954, -.407], [.255, .954, -.407], .019, 0x204569, satin);
  b.face([-.119, .492, .311], [.119, .492, .311], [.119, .73, .329], [-.119, .73, .329], blue, badge, art.recycle);
}

function rack(b, fine) {
  for (const x of [-.6, 0, .6]) {
    const path = [];
    for (const s of sides) {
      const n = fine ? 5 : 2;
      const half = [[.021, s * .29]];
      for (let i = 0; i <= n; i++) {
        const a = i * Math.PI / (2 * n);
        half.push([.659 + .145 * Math.sin(a), s * (.145 + .145 * Math.cos(a))]);
      }
      path.push(...(s === -1 ? half : half.reverse()));
      b.rod([x, -.008, s * .29], [x, .032, s * .29], .067, 0x818586, zinc, fine ? 9 : 5, .056);
    }
    bend(b, x, path, .026, 0xa1a6a8, zinc, fine ? 8 : 5);
    if (fine) {
      b.rod([x, .311, -.29], [x, .311, .29], .017, 0x868987, zinc, 7);
      for (const s of sides) b.rod([x, .704, s * .074], [x, .802, s * .074], .008, iron, cast, 5);
      b.box(.041, .064, .205, x, .725, 0, pine, enamel);
    }
  }
}

function grill(b, fine) {
  const soot = 0x262424, rim = 0x4b433b;
  turn(b, 10, [[-.051, .117], [.028, .112], [.057, .061], [.797, .053]], 0x39383a, cast, true);
  b.box(.592, .061, .456, 0, .801, 0, soot, cast);
  b.box(.55, .009, .41, 0, .835, 0, 0x4c4844, flat);
  b.box(.59, .237, .019, 0, .932, -.218, 0x373333, cast);
  b.box(.59, .061, .019, 0, .852, .218, rim, cast);
  for (const s of sides) {
    const x = s * .289;
    b.box(.018, .227, .443, x, .933, 0, 0x373333, cast);
    b.box(.032, .016, .464, x, 1.046, 0, rim, cast);
    b.rod([x * .899, .962, -.193], [x * .899, .962, .299], .011, 0x51483e, zinc);
    b.rod([x * .899, .962, .25], [x * .899, .962, .381], .024, 0x766657, zinc);
    if (fine) {
      for (let j = 0; j < 5; j++) b.box(.022, .013, .051, x, .889, -.156 + j * .078, 0x131414, flat);
      b.box(.027, .044, .452, x * .896, .937, .008, rim, cast);
    }
  }
  const n = fine ? 15 : 8;
  for (let j = 0; j < n; j++) {
    const z = -.181 + .38 * j / (n - 1);
    b.rod([-.277, .97, z], [.277, .97, z], .007, j % 4 === 2 ? 0x777069 : 0x524f4c, zinc, 5, .007, false);
  }
}

function fountain(b, fine, art) {
  const n = fine ? 20 : 10;
  turn(b, n, [[-.044, .212], [.04, .219], [.071, .201], [.084, .157], [.776, .153]], pine, enamel, true);
  turn(b, n, [[.75, .158], [.81, .171], [.856, .245], [.898, .263]], pine, enamel);
  turn(b, n, [[.892, .264], [.921, .269], [.94, .251], [.937, .22], [.908, .201], [.876, .17], [.835, .049]], 0xafb3b1, zinc);
  turn(b, n, [[.835, .05], [.824, .042]], 0x272f31, cast, false, true);
  if (fine) {
    for (let i = -2; i <= 2; i++) b.box(.006, .003, .075, .014 * i, .834, 0, silver, zinc);
    for (const y of [.116, .702]) turn(b, n, [[y, .164], [y + .018, .164]], 0x315d4c, cast);
  }
  // Push button and the return curve of a hooded bubbler.
  b.rod([0, .755, .126], [0, .755, .185], .068, silver, zinc, 12);
  b.rod([0, .755, .182], [0, .755, .199], .048, dark, satin, 12);
  b.rod([0, .755, .196], [0, .755, .206], .038, 0x85928d, zinc, 10);
  bend(b, 0, [[.908, -.233], [1.001, -.229], [1.014, -.199], [.99, -.164]], .027, silver, zinc);
  b.rod([0, .966, -.194], [0, .989, -.132], .014, 0x465154, zinc);
  b.rod([0, .987, -.135], [0, .994, -.127], .008, dark, cast);
  b.box(.091, .107, .014, 0, .545, .152, 0x1e4036, cast);
  plate(b, .084, .099, 0, .545, .16, pine, art.drink);
}

function mailbox(b, fine, art) {
  const blue = 0x204878, lip = 0x123153;
  // A rolled hood, with a double fold along the ends of the sheet.
  const profile = (z, r) => {
    const top = [[-r, .151, z], [r, .151, z]], n = fine ? 12 : 6;
    for (let i = 0; i <= n; i++) {
      const a = Math.PI * i / n;
      top.push([r * Math.cos(a), 1.024 + .179 * Math.sin(a), z]);
    }
    return top;
  };
  beam(b, profile(-.238, .279), profile(.24, .279), blue, enamel);
  for (const s of sides) {
    const x = s * .238;
    for (const d of sides) {
      const z = d * .196;
      b.box(.065, .187, .062, x, .088, z, lip, enamel);
      b.box(.092, .018, .073, x, .009, z, 0x343d48, zinc);
      if (fine) b.box(.025, .88, .017, s * .263, .585, .243 * d, 0x1a3b66, enamel);
    }
    b.box(.021, .303, .016, s * .207, .567, .249, lip, enamel);
    b.box(.051, .049, .03, s * .195, .403, .264, 0x1f3a60, enamel);
    b.box(.012, .1, .073, s * .201, .919, .265, silver, zinc);
    if (fine) {
      b.rod([s * .184, .944, .286], [s * .184, 1.007, .345], .012, silver, zinc, 7);
      for (const y of [.209, .629, 1.007]) b.rod([s * .262, y, .244], [s * .262, y, .259], .008, silver, zinc);
    }
  }
  b.box(.565, .042, .49, 0, .164, 0, lip, enamel);
  b.box(.423, .022, .021, 0, .712, .247, lip, enamel);
  b.box(.423, .022, .021, 0, .401, .247, lip, enamel);
  b.box(.377, .272, .016, 0, .555, .24, 0x214b7d, enamel);
  b.box(.239, .188, .025, 0, .561, .255, 0x233a52, enamel);
  plate(b, .219, .177, 0, .56, .269, blue, art.mail);
  b.box(.423, .146, .036, 0, .916, .245, 0x131c28, flat);
  b.box(.395, .077, .032, 0, .9, .278, 0x738391, zinc);
  b.box(.398, .018, .07, 0, .942, .28, 0xc4ccca, zinc);
  if (!fine) b.box(.328, .072, .023, 0, .974, .311, 0x596674, zinc);
  b.rod([-.203, 1, .342], [.203, 1, .342], .013, silver, zinc, 8);
  plate(b, .187, .084, 0, 1.084, .242, blue, art.envelope);
}

function library(b, fine, art) {
  const red = 0x983c30, trim = 0xe7daba, roof = 0x413f3b;
  b.box(.106, 1.128, .106, 0, .503, 0, 0x825f41, post);
  b.box(.277, .074, .27, 0, .986, 0, 0x654934, board);
  b.box(.665, .046, .489, 0, 1.036, 0, trim, board);
  b.box(.57, .453, .031, 0, 1.281, -.188, 0x422f27, flat);
  b.box(.558, .027, .407, 0, 1.069, -.01, 0x81583a, board);
  const gable = z => [[-.307, 1.483, z], [.307, 1.483, z], [0, 1.718, z]];
  beam(b, gable(-.205), gable(.208), red, enamel);
  for (const s of sides) {
    b.box(.039, .446, .418, s * .274, 1.273, 0, red, enamel);
    b.box(.05, .392, .039, s * .239, 1.266, .218, trim, satin);
    b.box(.475, .03, .568, s * .179, 1.608, .012, roof, cast, -s * .666);
    b.box(.451, .032, .022, s * .171, 1.585, .255, trim, satin, -s * .666);
    if (fine) {
      b.box(.041, .447, .046, s * .282, 1.273, -.198, trim, satin);
      for (let i = 1; i <= 6; i++) b.box(.009, .015, .408, s * .295, 1.053 + i * .06, 0, 0x853426, satin);
      b.box(.189, .039, .077, s * .076, .935, 0, 0x73533a, board, s * .789);
    }
  }
  const colors = [0x304652, 0x9c4738, 0xe0ca96, 0x60806e, 0xc28f49, 0x604855, 0x2c3845, 0xc7b685, 0x678da2];
  for (let i = 0; i < 13; i++) {
    const w = .032 - (i % 3) * .0018, h = .202 + ((i * 7) % 9) * .014;
    const x = -.202 + i * .0337, z = .129 - (i % 4) * .006, y = 1.082;
    b.box(w, h, .164, x, y + h / 2, z - .082, colors[i % colors.length], flat);
    if (fine) {
      b.box(w - .006, .003, .146, x, y + h, z - .083, 0xe4d7b0, flat);
      b.box(w - .003, .007, .003, x, y + .04, z, 0xd8b97e, satin);
      b.box(w - .008, .038, .003, x, y + h - .053, z, i % 2 ? 0xa5ab9d : 0x8b7750, satin);
    }
  }
  for (const y of [1.088, 1.441]) b.box(.469, .045, .039, 0, y, .218, trim, satin);
  for (const y of [1.163, 1.37]) b.box(.064, .029, .025, -.25, y, .238, 0x765735, brass);
  b.box(.054, .102, .008, .239, 1.25, .241, 0x835732, brass);
  b.rod([.239, 1.25, .237], [.239, 1.25, .287], .019, 0xd8a456, brass, 9, .028);
  plate(b, .289, .069, 0, 1.532, .211, red, art.books);
  b.box(.048, .049, .581, 0, 1.742, .012, roof, zinc);
}

// The cloth is a separate, wind-driven mesh attached at 9.1 m.
function flagpole(b, fine) {
  const n = fine ? 12 : 7;
  turn(b, n, [[-.052, .26], [.089, .26], [.187, .19]], 0x938e86, flat, true, true);
  turn(b, n, [[.176, .147], [.213, .139], [.306, .073]], 0x8f8d80, zinc);
  b.rod([0, .25, 0], [0, 9.229, 0], .073, 0xe6e5dc, zinc, n, .041, false);
  turn(b, n, [[9.18, .031], [9.224, .068], [9.266, .085], [9.312, .065], [9.34, .023]], 0xd0a450, brass, false, true);
  if (fine) {
    b.box(.047, .213, .093, .087, 1.196, 0, 0xa5a89d, zinc);
    for (const s of sides) b.rod([.092, 1.251, s * .018], [.045, 9.156, s * .015], .005, 0xc4bfa9, flat, 4, .005, false);
  }
}

function hydrant(b, fine, art) {
  // A cast barrel with bolted flanges and a three-way head. Share
  // rings across each taper on the several thousand small hydrants.
  const paint = 0xb63023, cream = 0xd0cabe, thread = 0x5a4e42;
  const n = fine ? 10 : 7;
  turn(b, n, [[-.054, .157], [.062, .169], [.09, .13], [.281, .114], [.616, .118]], paint, cast, true);
  turn(b, n, [[.591, .128], [.605, .157], [.65, .157], [.667, .129]], 0x9d291f, enamel);
  turn(b, n, [[.656, .141], [.739, .093], [.761, .055]], cream, enamel, false, true);
  b.rod([0, .751, 0], [0, .802, 0], .036, 0x9d9380, zinc, 5);
  b.rod([-.182, .455, 0], [.182, .455, 0], .054, 0x98291e, cast, 7, .054, false);
  b.rod([0, .419, .076], [0, .419, .177], .091, 0x972921, cast, 8, .079, false);
  for (const s of [-1, 0, 1]) {
    const tip = v => s ? [v * s, .455, 0] : [0, .419, v];
    const r = s ? .063 : .088;
    b.rod(tip(.158), tip(.208), r, cream, enamel, fine ? 8 : 6, r * .862);
    b.rod(tip(.205), tip(.237), .027, 0xaaa496, zinc, 5);
    if (fine) b.rod(tip(.139), tip(.151), r, thread, cast, 7, r, false);
  }
  if (fine) {
    for (let i = 0; i < 6; i++) {
      const x = Math.sin(tau * i / 6) * .138, z = Math.cos(tau * i / 6) * .138;
      b.rod([x, .648, z], [x, .679, z], .015, 0x958b78, zinc, 5, .013, false);
    }
    // The two retaining chains loop from the cap to the barrel.
    for (const s of sides) {
      const p = t => [s * (.198 - .145 * t), .427 - .103 * t - .108 * Math.sin(Math.PI * t), .025 + .104 * t];
      for (let i = 0; i < 5; i++) b.rod(p(i / 5), p((i + 1) / 5), .005, i % 2 ? 0xa49882 : thread, cast, 4, .005, false);
    }
    plate(b, .09, .045, 0, .234, .12, paint, art.valve);
  }
}

// Keep only the silhouettes beyond about forty metres. They double
// as the shadow casters, so the little fittings never enter a cascade.
function silhouette(name) {
  const b = metalwork();
  switch (name) {
    case 'bench':
      b.box(1.82, .049, .414, 0, .445, 0, cedar[1], board);
      b.box(1.82, .323, .042, 0, .718, -.228, cedar[2], board);
      for (const x of [-.778, .778]) {
        b.box(.066, .501, .052, x, .613, -.255, iron, cast);
        b.box(.055, .045, .418, x, .399, 0, iron, cast);
        for (const s of sides) b.box(.064, .416, .062, x, .198, s * .156, iron, cast);
      }
      break;
    case 'table':
      b.box(1.887, .052, .781, 0, .744, 0, cedar[1], board);
      for (const s of sides) {
        const x = s * .697;
        b.box(1.887, .048, .267, 0, .436, s * .62, cedar[2], board);
        b.box(.076, .073, 1.47, x, .381, 0, iron, cast);
        for (const t of sides) b.rod([x, -.006, .53 * t], [x, .728, .192 * t], .045, iron, cast, 4, .045, false);
      }
      break;
    case 'flagpole':
      b.rod([0, 0, 0], [0, 9.27, 0], .077, 0xdadbd4, zinc, 6, .048);
      break;
    case 'hydrant':
      turn(b, 7, [[-.043, .156], [.083, .121], [.574, .119], [.658, .149]], 0xaf3228, cast, true);
      turn(b, 7, [[.655, .142], [.787, .054]], 0xd0cabe, enamel, false, true);
      b.rod([-.218, .445, 0], [.218, .445, 0], .065, 0xc5bfb2, enamel, 5);
      b.rod([0, .419, .082], [0, .419, .206], .08, 0xc5bfb2, enamel, 5);
      break;
    case 'trash':
      turn(b, 9, [[-.027, .239], [.103, .279], [.773, .285]], 0x244036, cast, true);
      turn(b, 9, [[.77, .284], [.91, .302], [.935, .155]], iron, cast);
      turn(b, 9, [[.935, .155], [.79, .159]], dark, flat, false, true);
      break;
    case 'mailbox':
      b.box(.559, .999, .494, 0, .641, 0, 0x204878, enamel);
      b.box(.42, .092, .072, 0, .917, .249, 0x969ea2, zinc);
      b.box(.207, .178, .026, 0, .563, .249, 0xccc8af, satin);
      for (const s of sides) b.box(.067, .16, .42, s * .237, .077, 0, iron, cast);
      break;
    case 'library':
      b.box(.106, 1.122, .106, 0, .526, 0, 0x7b6042, post);
      b.box(.585, .495, .413, 0, 1.275, 0, 0x963e30, satin);
      b.box(.489, .389, .024, 0, 1.267, .217, 0xc6bda6, satin);
      for (const s of sides) b.box(.47, .057, .564, s * .18, 1.603, .012, 0x413f3b, cast, -s * .666);
      break;
    case 'recycling':
      b.box(.541, .898, .622, 0, .504, 0, 0x265c94, satin);
      b.box(.611, .092, .728, 0, .954, 0, 0x1a4778, satin);
      b.rod([-.265, .107, -.268], [.265, .107, -.268], .105, dark, flat);
      break;
    case 'fountain':
      turn(b, 8, [[-.03, .2], [.092, .158], [.776, .158], [.912, .265]], pine, enamel, true);
      turn(b, 8, [[.908, .268], [.942, .253], [.875, .084]], silver, zinc, false, true);
      break;
    case 'grill':
      b.rod([0, -.03, 0], [0, .813, 0], .06, 0x39383a, cast);
      b.box(.59, .192, .465, 0, .876, 0, 0x292526, cast);
      b.box(.59, .108, .021, 0, .996, -.22, iron, cast);
      break;
    case 'rack':
      for (const x of [-.6, 0, .6]) {
        b.box(.047, .052, .607, x, .783, 0, silver, zinc);
        for (const s of sides) b.box(.051, .801, .051, x, .391, s * .281, silver, zinc);
      }
      break;
  }
  return b.geometry();
}

export function parkFixtures(city, fine) {
  const art = parkArt(), shapes = {}, far = {};
  const models = { bench, table, trash, recycling, grill, rack, hydrant, fountain, mailbox, library, flagpole };
  for (const [name, model] of Object.entries(models)) {
    const b = metalwork();
    model(b, fine, art);
    shapes[name] = b.geometry();
    far[name] = silhouette(name);
  }
  return { shapes, far, art, material: parkFinish(city, art.map, fine) };
}
