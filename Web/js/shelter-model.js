import { metalwork } from './metalwork.js';
import { ROOF_X, ROOF_Z, PAD_X, PAD_Z, SIDE, FRONT, REAR, SEAT_X, SEAT_Z, HIP } from './transit-shelter.js';

export const K = { ROOF: 1, WOOD: 2, LIGHT: 3, POSTER: 4, SASH: 5, DISPLAY: 6, PAD: 7, PANEL: 8 };
const black = 0x152127, graphite = 0x29414d, silver = 0xbcc2be, grey = 0x788587;
const zinc = { metal: .61, rough: .32 }, enamel = { metal: .25, rough: .39 };
const lamp = { kind: K.LIGHT, rough: .32, metal: 0 };
const sheet = { kind: K.ROOF, rough: .39, metal: .4 };
const slat = { kind: K.WOOD, rough: .54, metal: 0 };
const stone = { kind: K.PAD, rough: .86, metal: 0 };
const seal = { rough: .7, metal: 0 };
const flag = { kind: K.SASH, rough: .38, metal: .1 };
const poster = { kind: K.POSTER, rough: .41, metal: .06 };
const screen = { kind: K.DISPLAY, rough: .34, metal: .04 };
const back = { kind: K.PANEL, rough: .54, metal: .16 };

function roof(b, fine, art) {
  const { box, skin, face, rod } = b;
  // Rolled vault with standing seams, a recessed soffit, gutters at
  // the eaves and a thin folded lip on each end of the shell.
  function arch(x, y, z) { return [x, 2.796 - .342 * (z / ROOF_Z) ** 2 + y, z]; }
  function shell(cx, half, hi, lo, col, f) {
    const n = fine ? 12 : 7;
    const row = x => Array.from({ length: n + 1 }, (_, i) => {
      const z = ROOF_Z * (2 * i / n - 1);
      return arch(x, hi, z);
    }).concat(Array.from({ length: n + 1 }, (_, i) => arch(x, lo, ROOF_Z * (1 - 2 * i / n))));
    const a = row(cx - half), d = row(cx + half);
    skin([a, d], col, f);
    for (let i = 0; i < n; i++) {
      const j = a.length - 1 - i;
      face(a[i + 1], a[i], a[j], a[j - 1], col, f);
      face(d[i], d[i + 1], d[j - 1], d[j], col, f);
    }
  }
  shell(0, ROOF_X, 0, -.043, 0x547b83, sheet);
  for (const side of [-1, 1]) {
    const z = side * ROOF_Z;
    box(3.96, .19, .099, 0, 2.368, z, graphite, enamel);
    box(3.97, .024, .116, 0, 2.455, z, silver, zinc);
    box(3.94, .021, .108, 0, 2.288, z, grey, zinc);
    shell(side * ROOF_X, .027, .018, -.145, graphite, sheet);
  }
  if (fine) for (const x of [-1.3, -.65, 0, .65, 1.3]) shell(x, .011, .013, .002, 0x6d8588, sheet);
  // Route-name band and light bars with curved steel braces.
  box(2.664, .326, .114, 0, 2.386, .93, black, enamel);
  face([-1.3, 2.24, .992], [1.3, 2.24, .992], [1.3, 2.53, .992], [-1.3, 2.53, .992], 0xffffff, flag, art.banner);
  for (const x of [-SIDE, 0, SIDE]) {
    box(.092, .098, 1.79, x, 2.357, 0, graphite, enamel);
    if (fine) for (const s of [-1, 1]) {
      rod([x, 2.38, s * .76], [x, 2.727, 0], .018, grey, zinc, 6, .018, false);
    }
  }
  for (const x of [-.88, .88]) {
    box(1.56, .074, .167, x, 2.382, .084, grey, zinc);
    box(1.49, .034, .12, x, 2.339, .084, 0xfff8e1, lamp);
  }
}

function bench(b, fine) {
  const { box, rod } = b;
  for (const x of [SEAT_X - .772, SEAT_X + .772]) {
    box(.148, .041, .406, x, .026, SEAT_Z, graphite, enamel);
    box(.076, .365, .176, x, .202, SEAT_Z, grey, zinc);
    box(.095, .072, .534, x, .382, SEAT_Z, graphite, enamel);
    rod([x, .355, -.54], [x, .915, -.627], .031, graphite, enamel);
    if (fine) for (const s of [1, -1]) rod([x, .038, SEAT_Z + s * .155], [x, .062, SEAT_Z + s * .155], .019, silver, zinc);
  }
  const tones = [0xab6033, 0x9a5430, 0xbf7949, 0x995330, 0xb47542];
  for (let k = 0; k < 5; ++k) box(2, .055, .087, SEAT_X, HIP - .0275, SEAT_Z + (k - 2) * .098, tones[k], slat);
  for (let k = 0; k < 3; ++k) {
    const y = .64 + .104 * k, z = -.511 - .015 * k;
    box(2, .093, .061, SEAT_X, y, z, tones[k], slat);
    if (fine) for (const x of [SEAT_X - .772, SEAT_X + .772]) rod([x, y, z + .025], [x, y, z + .034], .009, grey, zinc);
  }
  for (const x of [SEAT_X - .954, SEAT_X + .954]) {
    rod([x, .448, -.186], [x, .658, -.231], .019, silver, zinc);
    rod([x, .662, -.221], [x, .675, -.487], .027, graphite, enamel);
  }
}

export function shelterModel(art, fine) {
  const b = metalwork(), glass = metalwork();
  const { box, face, rod } = b;
  box(PAD_X * 2, .177, PAD_Z * 2, 0, -.0885, 0, 0xaaa597, stone);
  for (const x of [-SIDE, SIDE]) {
    for (const z of [REAR, FRONT]) {
      box(.107, 2.372, .107, x, 1.192, z, graphite, enamel);
      box(.18, .132, .18, x, .066, z, grey, zinc);
      box(.146, .038, .146, x, .145, z, black, seal);
      if (fine) {
        box(.024, 2.127, .011, x + .024, 1.232, z + .055, grey, zinc);
        box(.135, .089, .135, x, 2.271, z, black, enamel);
        for (const v of [.195, 2.26]) rod([x - .067, v, z], [x + .067, v, z], .015, silver, zinc);
      }
    }
    for (const y of [.18, 2.248]) box(.086, .076, 1.25, x, y, (FRONT + REAR) / 2, graphite, enamel);
  }
  for (const x of [-.578, .578]) box(.058, 2.12, .082, x, 1.213, REAR, graphite, enamel);
  for (const y of [.18, 2.248]) box(3.5, .076, .091, 0, y, REAR, graphite, enamel);
  glass.face([SIDE, .205, FRONT], [SIDE, .205, REAR], [SIDE, 2.23, REAR], [SIDE, 2.23, FRONT], 0xffffff);
  glass.face([SIDE, .205, REAR], [-SIDE, .205, REAR], [-SIDE, 2.23, REAR], [SIDE, 2.23, REAR], 0xffffff);

  // The display frame hangs on the right-hand mullions. Gaskets and a
  // folded lip stand proud of the glass, clear of a seated passenger.
  box(1.094, .736, .12, 1.148, 1.563, -.61, black, back);
  box(1.063, .705, .024, 1.148, 1.563, -.55, grey, zinc);
  face([.63, 1.246, -.532], [1.666, 1.246, -.532], [1.666, 1.88, -.532], [.63, 1.88, -.532], 0xffffff, screen, art.times);
  box(1.136, .039, .214, 1.148, 1.949, -.583, graphite, enamel);
  for (const x of [.668, 1.628]) box(.027, .33, .03, x, 2.082, -.635, grey, zinc);

  // An illuminated travel print on the end facing down the street.
  // Both sides are readable, including from the bench.
  box(.085, 2.02, 1.101, -SIDE, 1.213, -.055, graphite, back);
  for (const side of [-1, 1]) {
    const x = -SIDE + side * .052;
    box(.024, 1.656, 1.046, x - side * .012, 1.268, -.055, silver, zinc);
    const p = (s, y) => [x + side * .006, y, -.055 - s * side * .506];
    face(p(-1, .474), p(1, .474), p(1, 2.063), p(-1, 2.063), 0xffffff, poster, art.poster);
    box(.018, .021, 1.02, x, 2.145, -.055, 0xd0b362, enamel);
  }
  bench(b, fine);
  roof(b, fine, art);
  return { fixtures: b.geometry(), glass: glass.geometry() };
}
