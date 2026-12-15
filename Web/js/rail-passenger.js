// The Wolverine. Rolled stainless coaches and a paired set of
// streamlined diesel-electric engines. Local +Z points out of the cab.
import {
  INK, DARK, RIM, STEEL, POLISH, IRON, PAINT, CAB, GLASS,
  LETTERS, GRILLE, FLUTED, GLOW, GASKET, side, end, lamp,
  underframe, machinery, horns
} from './rail-parts.js';

const SILVER = 0xbec4c8, ALLOY = 0x909697, CREAM = 0xe3e6df;
const BLUE = 0x164475, LAKE = 0x1669a7, RED = 0xc42935, CHARCOAL = 0x383f48;
const RUBBER = 0x202329, SCREEN = 0x112739;
const sides = [-1, 1];

// The end frame of the flexible gangway extends past the car shell.
function vestibule(b, z) {
  const s = Math.sign(z);
  b.box(1.669, 2.684, .362, 0, 2.642, z + s * .175, RUBBER, GASKET);
  for (let i = 0; i < 4; i++) {
    const d = z + s * (.087 + .12 * i);
    b.box(1.764, 2.746, .071, 0, 2.633, d, i === 3 ? DARK : 0x363836, GASKET);
  }
  b.box(1.65, 2.67, .088, 0, 2.636, z + s * .504, INK, GASKET);
  b.box(1.998, .094, .91, 0, 1.313, z + s * .105, 0x625e55, IRON);
}

function coachWindow(b, s, z, art) {
  const h = 3.069;
  // Chamfered lower and upper corners, recessed seals, centre bar.
  const ring = (x, w, y, r) => [
    [-w + r, -y], [w - r, -y], [w, -y + r], [w, y - r],
    [w - r, y], [-w + r, y], [-w, y - r], [-w, -y + r]
  ].map(([d, a]) => [s * x, h + a, z - d * s]);
  const a = ring(1.554, .915, .451, .096);
  const c = ring(1.579, .889, .419, .088);
  const d = ring(1.563, .838, .374, .063);
  b.skin([a, c], 0x808487, STEEL);
  b.skin([c, d], INK, GASKET);
  b.cap(d, SCREEN, GLASS);
  side(b, 1.565 * s, h, z, 1.598, .674, SCREEN, GLASS, art);
  b.box(.015, .764, .036, s * 1.575, h, z, 0x252d31, STEEL);
}

export function coach(b, a, full) {
  const L = 25.9, h = L / 2;
  underframe(b, L, full);
  machinery(b, L, true);
  const profile = [
    [1.349, 1.25], [1.5, 1.429], [1.548, 1.821],
    [1.548, 3.752], [1.499, 3.961], [1.337, 4.162],
    [1.067, 4.328], [.759, 4.427], [.352, 4.484]
  ];
  const shell = (z, k) => [...profile, ...profile.map(([x, y]) => [-x, y]).reverse()]
    .map(([x, y]) => [x * k, y, z]);
  const left = shell(-h, .98), right = shell(h, .98);
  b.skin([left, shell(-h + .18, 1), shell(h - .18, 1), right], SILVER, STEEL);
  b.cap(left, ALLOY, STEEL, true);
  b.cap(right, ALLOY, STEEL);
  for (const s of sides) {
    vestibule(b, h * s);
    // Pressed car sides and the blue belt on the stainless skirt.
    side(b, 1.557 * s, 1.952, 0, 21.49, .673, 0x989fa1, FLUTED);
    side(b, 1.553 * s, 3.085, 0, 21.6, 1.061, BLUE, PAINT);
    side(b, 1.555 * s, 2.429, 0, 21.6, .142, RED, PAINT);
    side(b, 1.558 * s, 2.311, 0, 21.6, .046, BLUE, PAINT);
    b.box(.094, .101, L - .37, s * 1.462, 1.474, 0, 0x777a7b, STEEL);
    b.box(.085, .05, L - .51, s * 1.508, 3.792, 0, 0x757a7d, POLISH);
    for (let k = -4; k <= 4; k++) coachWindow(b, s, k * 2.218, a.panes[[0, 4, 1, 3, 2, 2, 0, 3, 4][s * k + 4]]);
    for (const t of sides) {
      const z = t * 11.688;
      b.box(.049, 2.41, 1.39, s * 1.552, 2.544, z, INK, IRON);
      b.box(.048, 2.323, 1.287, s * 1.579, 2.558, z, SILVER, STEEL);
      for (const k of sides) {
        b.box(.038, .801, .445, s * 1.609, 3.024, z + k * .302, 0x44494d, GASKET);
        side(b, 1.632 * s, 3.024, z + k * .302, .384, .732, SCREEN, GLASS);
        if (full) b.rod([s * 1.621, 1.55, z + k * .753], [s * 1.621, 2.481, z + k * .753], .023, RIM, POLISH);
      }
      b.box(.032, 2.286, .022, s * 1.612, 2.552, z, INK, GASKET);
      b.box(.25, .069, 1.355, s * 1.477, 1.355, z, 0xe2b449, STEEL);
      b.box(.266, .219, 1.35, s * 1.437, 1.201, z, DARK, IRON);
      for (const y of [.61, .894, 1.162]) b.box(.255, .065, 1.311, s * 1.442, y, z, 0x827a68, STEEL);
      for (const k of sides) b.box(.103, .73, .053, 1.332 * s, .919, z + k * .66, 0x726c63);
      side(b, 1.56 * s, 3.035, 10.355 * t, .781, .19, BLUE, LETTERS, a.label('COACH'));
      side(b, s * 1.56, 3.334, 10.355 * t, .669, .168, INK, GLOW, a.label('ANN ARBOR', '#ffa737'));
      b.box(.542, .32, .067, s * 1.126, 3.627, t * h, 0x323637, GRILLE);
      b.box(.36, .339, .073, s * 1.214, 1.432, t * h, INK, IRON);
    }
    // Longitudinal seams and recessed rooftop air conditioning.
    for (const [x, y] of [[.44, 4.48], [.742, 4.43], [1.026, 4.347]]) {
      b.box(.064, .049, L - .85, x * s, y, 0, 0x8b8e8d, STEEL);
    }
    b.box(1.77, .228, 2.788, 0, 4.467, s * 8.488, 0x818789, STEEL);
    for (let i = -1; i <= 1; i++) {
      const z = s * 8.488 + i * .835;
      b.rod([0, 4.576, z], [0, 4.605, z], .368, DARK, IRON, 14);
      b.rod([0, 4.605, z], [0, 4.622, z], .125, RIM, STEEL, 10);
      if (full) for (const x of [-.202, 0, .202]) b.box(.037, .027, .699, x, 4.626, z, ALLOY);
    }
  }
  return L;
}

// Three planes across the windscreen. Keep the side posts on the
// cowl's exact stations so they don't open against a bright sky.
function nose(b, a, unit) {
  const ring = (y, z, w, nose, inset) => [
    [-w, y, 6.881], [-w, y, z - inset], [-nose, y, z - .121],
    [0, y, z], [nose, y, z - .121], [w, y, z - inset], [w, y, 6.881]
  ];
  const low = ring(1.299, 10.24, 1.383, 1.156, .647);
  const mid = ring(1.664, 10.585, 1.514, 1.193, .825);
  const band = ring(2.411, 10.722, 1.538, 1.233, .718);
  const lip = ring(2.596, 10.717, 1.538, 1.238, .726);
  const cowl = ring(2.792, 10.522, 1.538, 1.241, .654);
  const roof = ring(3.949, 9.632, 1.501, 1.144, .696);
  const brow = ring(4.079, 9.605, 1.498, 1.152, .674);
  const top = ring(4.33, 9.236, 1.238, 1.007, .681);
  const seal = (q, r, hex, f) => b.skin([q, r], hex, f, false);
  seal(low, mid, RUBBER, IRON);
  seal(mid, band, BLUE, PAINT);
  seal(band, lip, LAKE, PAINT);
  seal(lip, cowl, ALLOY, STEEL);
  seal(cowl, roof, SCREEN, CAB);
  seal(roof, brow, RUBBER, PAINT);
  seal(brow, top, SILVER, PAINT);
  b.cap(top, 0xa0a3a1, STEEL);
  b.cap(low, DARK, IRON, true);

  for (const k of [1, 2, 3, 4, 5]) {
    b.rod(cowl[k], roof[k], k === 3 ? .049 : .065, k === 3 ? INK : SILVER, PAINT);
  }
  // Wipers, route board, centre lamps and ditch lights.
  b.box(1.185, .278, .112, 0, 2.287, 10.695, DARK, GASKET);
  end(b, 0, 2.287, 10.753, 1.052, .222, INK, GLOW, a.label('WOLVERINE', '#ffcb74', 256));
  for (const s of sides) {
    const foot = [s * .236, 2.782, 10.545], joint = [s * .896, 3.032, 10.265];
    b.rod(foot, joint, .017, DARK, IRON);
    b.rod([s * .516, 3.028, 10.33], [s * 1.154, 3.048, 10.228], .024, INK, GASKET);
    b.box(.37, .217, .102, s * .911, 2.245, 10.601, RUBBER, PAINT);
    lamp(b, s * .839, 2.247, 10.646, .075);
    lamp(b, s * 1.005, 2.247, 10.645, .055, true);
    lamp(b, s * .132, 1.956, 10.658, .088);
    b.box(.289, .235, .119, s * 1.055, 1.444, 10.382, INK, PAINT);
    lamp(b, s * 1.055, 1.445, 10.433, .083);
    b.box(.415, .178, .092, s * .743, 2.612, 10.625, INK, GASKET);
    end(b, s * .743, 2.612, 10.673, .342, .147, INK, GLOW, a.label(unit, '#ffecd3'));
    // Cab pillars, mirror stalk, gasket, recessed access door.
    b.box(.112, 1.169, .133, s * 1.505, 3.358, 7.726, SILVER, PAINT);
    b.box(.115, 2.75, .925, s * 1.496, 2.737, 7.303, INK, GASKET);
    b.box(.072, 2.629, .812, s * 1.541, 2.741, 7.303, 0x686e75, STEEL);
    side(b, s * 1.583, 3.316, 7.305, .68, .887, SCREEN, GLASS);
    b.box(.079, .055, .242, s * 1.593, 2.488, 7.36, RIM, POLISH);
    b.box(.128, .081, .929, s * 1.489, 1.29, 7.301, 0xd5ad52, IRON);
    b.rod([s * 1.596, 1.419, 7.817], [s * 1.596, 2.571, 7.817], .025, RIM, POLISH);
    b.rod([s * 1.504, 3.496, 9.196], [s * 1.715, 3.54, 9.301], .031, DARK);
    b.box(.155, .354, .09, 1.726 * s, 3.511, 9.326, DARK, PAINT);
    b.box(.129, .312, .019, 1.726 * s, 3.511, 9.28, RIM, POLISH);
    // The plow sweeps back on either side of the coupler opening.
    b.face([s * .23, .185, 10.664], [s * 1.419, .273, 10.306],
      [s * 1.379, 1.218, 10.17], [s * .23, 1.223, 10.426], 0x3a4147, IRON);
    b.rod([s * .185, .196, 10.669], [s * 1.432, .279, 10.308], .043, 0x79726c, STEEL);
    b.rod([s * .293, .586, 10.564], [s * 1.343, .661, 10.261], .029, DARK, IRON);
  }
  b.box(.68, .816, .13, 0, .697, 10.422, DARK, IRON);
}

export function charger(b, a, full, unit) {
  const L = 21.5;
  underframe(b, L, full);
  machinery(b, L);
  // Rear machine room, bevelled roof shoulder and the intake band.
  b.box(3.074, 2.564, 17.503, 0, 2.619, -1.87, CHARCOAL, PAINT);
  b.box(2.58, .432, 17.51, 0, 4.096, -1.87, 0x787e83, STEEL);
  b.box(3.038, .188, 17.574, 0, 1.356, -1.871, 0x272c32, IRON);
  for (const s of sides) {
    b.face([s * 1.54, 3.883, -10.624], [s * 1.54, 3.883, 6.886],
      [s * 1.291, 4.318, 6.886], [s * 1.291, 4.318, -10.624], 0x666c73, STEEL);
    const band = (y, h, x, hex) => side(b, s * x, y, -1.87, 17.485, h, hex, PAINT);
    band(1.853, .678, 1.542, BLUE);
    band(2.201, .156, 1.545, LAKE);
    band(2.386, .124, 1.544, RED);
    band(2.487, .047, 1.544, CREAM);
    for (const [z, width] of [[-8.5, 3.69], [-4.98, 2.752], [3.858, 1.094], [5.315, 1.489]]) {
      b.box(.041, 1.216, width, s * 1.547, 3.146, z, ALLOY, STEEL);
      side(b, s * 1.572, 3.15, z, width - .067, 1.14, 0x111619, GRILLE);
      for (let j = .496; j < width; j += .559) {
        b.box(.043, 1.141, .028, s * 1.578, 3.15, z - width / 2 + j, 0x454b52, STEEL);
      }
    }
    // Main body script, fleet numbers and the swept sill flash.
    side(b, s * 1.543, 3.199, -.558, 4.37, .54, CHARCOAL, LETTERS, a.label('M I C H I G A N', '#c8cfd2', 512, 80));
    side(b, s * 1.55, 1.84, -5.687, 1.49, .371, BLUE, LETTERS, a.label(unit, '#f0efe7'));
    b.face([s * 1.549, 2.111, 1.88], [s * 1.549, 2.111, 3.25],
      [s * 1.549, 1.516, 6.878], [s * 1.549, 1.516, 5.422], CREAM, PAINT);
    b.box(.069, 2.69, .075, s * 1.527, 2.684, -10.354, 0x838992, STEEL);
    for (const z of [-9.96, -6.857, -4.364, -2.837, -.372, 2.134, 4.306, 6.648]) {
      b.box(.048, .074, .37, s * 1.54, 1.393, z, 0xe9d2ae, STEEL);
      if (full) b.box(.049, .858, .016, s * 1.535, 1.879, z, 0x252830, GASKET);
    }
    // Roof access covers and two recessed, screened cooling fans.
    const z = -7.597 + s * 1.255;
    b.rod([0, 4.264, z], [0, 4.399, z], 1.089, 0x3b3e40, STEEL, 20);
    b.rod([0, 4.4, z], [0, 4.454, z], .983, INK, IRON, 24);
    b.rod([0, 4.454, z], [0, 4.506, z], .252, 0x777d7e, STEEL, 12);
    if (full) for (let j = -7; j <= 7; j++) {
      const x = j * .133;
      b.box(.032, .031, 2 * Math.sqrt(1 - x * x), x, 4.49, z, ALLOY, STEEL);
    }
    b.box(.105, .058, 10.377, 1.066 * s, 4.335, .909, RIM, STEEL);
  }
  for (const z of [-3.121, .214, 3.613, 5.211]) b.box(1.949, .092, 1.344, 0, 4.35, z, 0x686c70, STEEL);
  b.box(1.467, .216, 1.101, 0, 4.413, -3.121, DARK);
  b.box(1.139, .091, .786, 0, 4.518, -3.121, INK, IRON);
  nose(b, a, unit);
  horns(b, 0, 4.372, 7.603);
  vestibule(b, -10.741);
  return L;
}
