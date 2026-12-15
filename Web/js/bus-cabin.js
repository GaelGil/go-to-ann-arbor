// Fittings shared by parked, driven and timetable buses. One opaque
// mesh, one set of real panes. Moving parts are tagged for the vertex
// stage so the entire fleet can keep sharing those two draws.
import { metalwork } from './metalwork.js';
import { BUS_DOORS, DRIVER, RIDER, WHEEL } from './bus-layout.js';

export const TRIM = {
  PAPER: 1, LIGHT: 2, CLOTH: 3, DIAL: 4, NEEDLE: 5, RIM: 6, ARM: 7,
  BLADE: 8, DOOR: 9, DIGIT: 10, WINDSCREEN: 11, MIRROR: 12, SCREEN: 13, AD: 14,
  UNIT: 15, GEAR: 16
};
const tyre = 0x22252a, charcoal = 0x31363c, chrome = 0xb4c0c3, steel = 0x72787a;
const yellow = 0xffbf20, shell = 0x6c797c, cream = 0xd7d6c9, navy = 0x274563;
const fabric = { rough: .92, metal: 0, kind: TRIM.CLOTH };
const rubber = { rough: .82, metal: 0 }, metal = { rough: .287, metal: .71 };
const soft = { rough: .62, metal: .03 }, dark = { rough: .57, metal: .36 };
const painted = { rough: .349, metal: .14 }, lit = { rough: .33, kind: TRIM.LIGHT };
const paper = { kind: TRIM.PAPER }, ad = { kind: TRIM.AD }, screen = { kind: TRIM.SCREEN };
const tau = Math.PI * 2, signs = [-1, 1];

// Outward normals for the glazing and the lettering are important:
// the outside reflects the street and the inside is nearly clear.
function end(b, side, x, y, z, w, h, hex, f, rect, rake = 0) {
  const at = (a, c) => [x + side * a * w / 2, y + c * h / 2, z - c * h * rake / 2];
  b.face(at(-1, -1), at(1, -1), at(1, 1), at(-1, 1), hex, f, rect);
}
function side(b, s, x, y, z, w, h, hex, f, rect, slope = 0) {
  const at = (a, c) => [x - s * c * h * slope / 2, y + c * h / 2, z - s * a * w / 2];
  b.face(at(-1, -1), at(1, -1), at(1, 1), at(-1, 1), hex, f, rect);
}

// All four copies (sides, registration and console) read the same
// unit number. The last byte selects its place, right to left.
function number(b, art, x, y, z, pitch, h, hex, s = 0) {
  for (let i = 0; i < 4; ++i) {
    const face = { kind: TRIM.UNIT, shine: i / 255 }, dx = (i - 1.5) * pitch;
    if (s) side(b, s, x, y, z + s * dx, pitch, h, hex, face, art.zero);
    else end(b, -1, x + dx, y, z, pitch, h, hex, face, art.zero);
  }
}

function windowWalls({ b, panes, fine, art }) {
  // Thin bronze tint in a deep rubber rebate. The interior panels stop
  // short of the two doorways and clear the travelling door leaves.
  for (const s of signs) {
    const parts = s > 0 ? [[-5.733, 4.174]] : [[-5.733, -2.068], [-1.012, 4.174]];
    for (const [a, c] of parts) {
      side(panes, s, s * 1.246, 1.82, (a + c) * .5, c - a, 1.246, 0xffffff, soft, null, .025);
      if (fine) b.rod([s * 1.167, 1.659, a], [s * 1.167, 1.659, c], .0045, yellow, soft, 5);
    }
    for (const y of [1.214, 2.08, 2.419]) {
      const w = y === 2.08 ? .027 : .052;
      for (const [a, c] of parts) b.box(.085, w, c - a, s * (1.261 - .027 * (y - 1.22)), y, (a + c) / 2, tyre, rubber);
    }
    for (let i = 0; i <= 8; i++) {
      const z = -5.69 + i * 1.228;
      if (s < 0 && Math.abs(z + 1.54) < .54) continue;
      b.box(.089, 1.24, .077, s * 1.243, 1.82, z, 0x1b2023, rubber, s * .029);
      if (fine && i < 8) {
        b.box(.017, 1.162, .011, s * 1.281, 1.844, z + .031, steel, dark, s * .029);
        b.box(.04, .028, .182, s * 1.215, 2.115, z + .568, charcoal, soft);
      }
    }
    // Stop the liners on either side of each arch. A continuous
    // side panel would come straight through the wheel rim.
    const runs = s > 0 ? [[-5.96, -4.25], [-2.95, 2.95], [4.25, 5.55]] :
      [[-5.96, -4.25], [-2.95, -2.065], [-1.015, 2.95], [4.25, 4.365], [5.415, 5.55]];
    for (const [a, c] of runs) {
      b.box(.052, .768, c - a, s * 1.213, .812, (c + a) / 2, shell, soft);
      b.box(.109, .044, c - a, s * 1.202, 1.192, (c + a) / 2, charcoal, rubber);
      if (fine) b.box(.055, .112, c - a, s * 1.21, .488, (c + a) / 2, charcoal, rubber);
    }
    // Vertical interior trim around the driver, rear and entries.
    for (const [z, w] of [[5.481, .078], [4.25, .211], [-5.839, .266]]) {
      b.box(.067, 1.313, w, s * 1.207, 1.829, z, charcoal, rubber);
    }
    b.box(.119, .276, 11.514, s * 1.156, 2.537, -.161, cream, soft);
    b.box(.253, .153, 11.493, s * 1.076, 2.616, -.161, shell, soft);
    // Recessed strips down the aisle.
    b.box(.136, .048, 10.888, s * .816, 2.643, -.327, steel, dark);
    b.box(.107, .054, 10.816, s * .816, 2.634, -.327, 0xfff0d9, lit);
    for (const z of [-4, -1.57, 1.14, 3.789]) {
      b.box(.134, .026, .085, s * .816, 2.607, z, charcoal, dark);
      if (fine) side(b, -s, s * 1.094, 2.531, z, 1.03, .183, 0xffffff, paper, art.interior);
    }
  }
  side(panes, 1, 1.242, 1.838, 4.92, 1.123, 1.273, 0xffffff, soft, null, .03);
  b.box(.095, 1.223, .032, 1.242, 1.837, 4.889, tyre, rubber);
  b.box(.102, .057, 1.148, 1.24, 1.24, 4.92, tyre, rubber);

  // Entry steps and plug doors. The frame, bars, lettering and glass
  // travel outward together before sliding away from each other.
  for (const centre of BUS_DOORS) {
    const door = { ...rubber, kind: TRIM.DOOR };
    b.box(.287, .047, 1.108, -1.159, .398, centre, yellow, painted);
    b.box(.16, .118, 1.152, -1.147, 2.419, centre, charcoal, rubber);
    b.box(.049, .042, .832, -1.239, 2.485, centre, 0xffdd92, lit);
    for (const s of signs) {
      const z = centre + s * .258;
      b.box(.086, 2.052, .06, -1.252, 1.426, z + .238 * s, tyre, door);
      b.box(.087, 2.052, .046, -1.252, 1.426, z - .233 * s, tyre, door);
      for (const [y, h] of [[.525, .216], [1.18, .046], [2.377, .117]])
        b.box(.074, h, .511, -1.254, y, z, tyre, door);
      side(panes, -1, -1.243, 1.474, z, .486, 1.8, 0xffffff, door);
      b.rod([-1.191, .761, z - s * .203], [-1.191, 1.818, z - s * .203], .017, yellow, door, 6);
      for (const y of [.761, 1.818])
        b.box(.098, .042, .036, -1.227, y, z - s * .203, charcoal, door);
      if (fine) {
        b.box(.024, .021, .427, -1.292, .487, z, chrome, door);
        b.box(.017, .013, .326, -1.293, 2.373, z, yellow, door);
      }
    }
    for (const s of signs) {
      const z = centre + s * .557;
      b.box(.112, 2.05, .065, -1.205, 1.426, z, tyre, rubber);
      b.rod([-.952, .43, z], [-.952, 2.435, z], .019, yellow, painted, 7);
      for (const y of [.795, 1.916]) b.rod([-1.204, y, z], [-.944, y, z], .017, yellow, painted, 6);
    }
  }
}

function seating({ b, fine, art }) {
  // A raised rear floor over the power unit. Keep the front aisle
  // open for boarding and mobility devices.
  b.box(1.611, .064, 11.487, 0, .389, -.138, 0x485157, rubber);
  for (const s of signs) for (const [a, c] of [[-5.879, -4.23], [-2.97, 2.97], [4.23, 5.611]]) {
    b.box(.393, .064, c - a, s * 1.002, .389, (c + a) / 2, 0x485157, rubber);
  }
  for (const [z, d, y] of [[-2.218, .288, .579], [-3.046, 1.37, .745], [-4.779, 2.1, .834]]) {
    b.box(1.6, y - .422, d, 0, (y + .422) / 2, z, 0x485157, rubber);
    b.box(1.59, .029, .044, 0, y, z + d * .5, yellow, rubber);
  }
  b.box(2.373, .075, 11.58, 0, 2.699, -.179, 0xc0c2bd, soft);
  b.box(2.334, 2.195, .128, 0, 1.553, -5.879, shell, soft);
  b.box(1.496, .503, .063, 0, 2.137, -5.789, charcoal, soft);
  end(b, 1, 0, 2.137, -5.755, 1.421, .436, 0xffffff, paper, art.river);
  for (const s of signs) {
    for (const z of [-3.59, 3.6]) {
      b.box(.073, .714, 1.295, .794 * s, .765, z, charcoal, rubber);
      for (const sign of signs) b.box(.494, .714, .063, .943 * s, .765, z + sign * .648, charcoal, rubber);
      b.box(.511, .073, 1.353, .967 * s, 1.133, z, shell, soft);
      b.box(.083, .058, 1.38, s * 1.204, 1.189, z, charcoal, rubber);
    }
    const x = s * .434;
    b.rod([x, 2.227, -4.542], [x, 2.227, 4.047], .017, chrome, metal, 7);
    for (const z of [-4.52, -2.249, -.882, 1.526, 3.998]) {
      const y = z < -2.5 ? .84 : z < -2.1 ? .58 : .42;
      b.rod([x, y, z], [x, 2.667, z], .018, yellow, painted, 7);
      b.rod([x, 2.192, z], [x, 2.254, z], .024, charcoal, rubber);
      if (fine) b.rod([x, y, z], [x, y + .067, z], .033, chrome, metal);
    }
    // Webbing loops and triangular grips above the standing area.
    if (fine) for (const z of [-1.989, -1.52, -.412, .034, .48, .926, 2.064, 2.514]) {
      b.box(.034, .153, .032, x, 2.157, z, tyre, rubber);
      const a = [x, 2.084, z], l = [x, 1.977, z - .074], r = [x, 1.977, z + .074];
      b.rod(a, l, .011, yellow, painted, 5, .011, false);
      b.rod(a, r, .011, yellow, painted, 5, .011, false);
      b.rod(l, r, .015, yellow, painted);
    }
  }

  // Pressed plastic shells with upholstered inserts, a rim curving
  // around the shoulders and a stainless stanchion under each pair.
  function cushion(x, y, z, w, driver) {
    const top = driver ? .704 : .564, half = w / 2;
    const seat = driver ? 0x454b51 : navy;
    b.box(w, .105, .428, x, y - .066, z + .062, charcoal, soft);
    b.box(w - .046, .055, .394, x, y - .018, z + .081, seat, fabric);
    if (fine || driver) {
      const bow = (h, dz, a) => [
        [x - a, y + h, z + dz + .018], [x - a + .056, y + h, z + dz - .013],
        [x + a - .056, y + h, z + dz - .013], [x + a, y + h, z + dz + .018],
        [x + a, y + h, z + dz + .066], [x + a - .058, y + h, z + dz + .041],
        [x - a + .058, y + h, z + dz + .041], [x - a, y + h, z + dz + .066]
      ];
      const a = bow(-.058, -.156, half), c = bow(top - .064, -.226, half - .012);
      const d = bow(top, -.23, half - .057);
      b.skin([a, bow(.174, -.171, half), c, d], driver ? tyre : shell, soft, true, true);
      b.cap(d, driver ? tyre : shell, soft, true);
      b.box(w - .086, top - .118, .057, x, y + top * .468, z - .139, seat, fabric);
      if (!driver) {
        for (const s of signs) b.rod([x + s * .12, y + top - .019, z - .207],
          [x + s * .12, y + top + .081, z - .221], .013, yellow, painted, 6, .013, false);
        b.rod([x - .131, y + top + .08, z - .221], [x + .131, y + top + .08, z - .221], .014, yellow, painted, 7);
      }
    } else b.box(w, top, .076, x, y + top * .448, z - .158, seat, soft);
  }
  for (const z of [RIDER.z, .268, -2.689, -4.614, -5.412]) {
    const y = z < -4 ? 1.279 : z < -2 ? 1.186 : .877;
    for (const s of signs) {
      b.box(.856, .078, .074, s * .739, y - .15, z + .064, steel, metal);
      b.box(.094, .286, .192, s * .741, y - .303, z + .064, charcoal, dark);
      for (const x of [.537, .977]) cushion(s * x, y, z, .43, false);
    }
  }
  // A fold-up seat opposite the second exit and over each front arch.
  b.box(.381, .094, 1.134, .947, .817, -1.503, navy, fabric);
  b.box(.085, .55, 1.153, 1.123, 1.081, -1.503, charcoal, soft);
  for (const s of signs) {
    b.box(.378, .109, 1.032, s * .927, 1.19, 3.563, navy, fabric);
    b.box(.095, .44, 1.046, s * 1.112, 1.431, 3.563, charcoal, soft);
  }
  b.box(.386, .424, .342, DRIVER.x, .782, DRIVER.z, tyre, rubber);
  cushion(DRIVER.x, DRIVER.y + .466, DRIVER.z, .498, true);
}

export const GAUGE = { x: WHEEL.x + .115, y: 1.419, z: 5.465, r: .098, rake: .321 };
function cab({ b, panes, fine, art }) {
  end(panes, 1, 0, 1.78, 5.762, 2.36, 1.247, 0xffffff, { kind: TRIM.WINDSCREEN }, null, .125);
  // Raked screen pillars and a black-out header behind the route sign.
  for (const x of [-1.139, 0, 1.139]) {
    const r = x === 0 ? .017 : .04;
    b.rod([x, 1.156, 5.844], [x, 2.413, 5.693], r, charcoal, rubber, 8);
  }
  b.box(2.349, .374, .207, 0, 2.526, 5.509, tyre, rubber);
  b.box(2.362, .746, .109, 0, .826, 5.716, charcoal, soft);
  for (const s of signs) {
    b.box(.081, 1.97, .169, 1.178 * s, 1.488, 5.602, charcoal, rubber);
    b.box(.038, 1.27, .031, 1.137 * s, 1.738, 5.537, steel, soft);
    b.box(.087, 1.996, .114, 1.144 * s, 1.488, 5.681, tyre, rubber);
    end(b, -1, 1.364 * s, s > 0 ? 1.98 : 2.28, 5.938, .125, .349, 0x8592a2, { kind: TRIM.MIRROR });
  }
  b.box(1.253, .164, 1.398, .544, .505, 4.917, charcoal, rubber);
  b.box(1.365, .426, .422, .502, .976, 5.46, tyre, soft);
  b.box(2.214, .104, .369, 0, 1.202, 5.532, 0x383c3d, rubber);
  b.box(2.272, .044, .054, 0, 1.245, 5.714, tyre, rubber);
  b.box(.693, .276, .184, WHEEL.x, 1.356, 5.583, 0x171c1d, rubber);
  b.box(.712, .033, .153, WHEEL.x, 1.543, 5.56, charcoal, rubber);
  b.box(.709, .009, .014, WHEEL.x, 1.534, 5.481, steel, soft);
  for (const s of signs) {
    b.box(.027, .263, .139, WHEEL.x + .337 * s, 1.4, 5.546, 0x272e32, rubber);
    b.box(.032, .232, .029, WHEEL.x + .337 * s, 1.398, 5.47, charcoal, soft);
  }
  b.box(.657, .019, .079, WHEEL.x, 1.29, 5.434, charcoal, rubber);
  const dial = { kind: TRIM.DIAL };
  for (const s of signs) {
    const x = WHEEL.x + s * .115;
    end(b, -1, x, GAUGE.y, GAUGE.z, .217, .209, 0xffffff, dial, s > 0 ? art.mph : art.readout, -GAUGE.rake);
  }
  for (const s of signs) {
    end(b, -1, WHEEL.x - .115 + s * .031, GAUGE.y + .004, GAUGE.z - .003, .056, .093, 0xffffff,
      { kind: TRIM.DIGIT }, art.zero, -GAUGE.rake);
  }
  const needle = { ...painted, kind: TRIM.NEEDLE };
  b.rod([GAUGE.x, GAUGE.y, GAUGE.z - .011], [GAUGE.x, GAUGE.y + .075, GAUGE.z + .013],
    .0047, 0xff7637, needle, 5, .0019);
  b.rod([GAUGE.x, GAUGE.y, GAUGE.z - .017], [GAUGE.x, GAUGE.y, GAUGE.z], .014, steel, metal, 12);
  // A backlit gear indicator and auxiliary switch banks, either side.
  for (const s of signs) {
    const x = WHEEL.x + s * .281;
    end(b, -1, x, 1.407, 5.461, .086, .172, 0xffffff, s > 0 ? { kind: TRIM.GEAR } : dial, s > 0 ? art.drive : art.telltales, -GAUGE.rake);
    for (const j of [-1, 0, 1]) {
      b.box(.037, .041, .035, x + j * .048, 1.266, 5.414, j === 1 && s < 0 ? 0x9a2c20 : charcoal, rubber);
    }
  }
  b.box(.244, .376, .914, 1.057, 1.03, 4.978, tyre, rubber);
  b.box(.317, .416, .289, .081, 1.061, 5.468, charcoal, soft);
  b.box(.286, .188, .068, .082, 1.322, 5.372, tyre, rubber);
  end(b, -1, .082, 1.321, 5.336, .257, .157, 0xffffff, screen, art.console);
  number(b, art, .079, 1.334, 5.335, .014, .022, 0x101920);
  for (let j = 0; j < 7; j++) {
    const x = -.866 + j * .086;
    b.box(.035, .021, .125, x, 1.258, 5.427, tyre, rubber);
    b.box(.042, .053, .059, x, 1.272, 5.406, j === 5 ? yellow : charcoal, painted);
  }
  // Contactless fare pedestal and handrail along the edge of the dais.
  b.box(.249, .744, .284, -.226, .791, 4.879, charcoal, soft);
  b.box(.301, .164, .331, -.226, 1.206, 4.891, tyre, soft);
  b.box(.229, .048, .214, -.226, 1.302, 4.922, 0x54aec9, lit);
  b.rod([-.099, .43, 4.292], [-.099, 2.604, 4.292], .02, yellow, painted);
  b.rod([-.099, 1.129, 4.29], [-.099, 1.129, 4.735], .019, yellow, painted);
  // Driver's wheel turns with the front tyres. The horn pad, three
  // spokes and chrome ring rotate about the tilted steering column.
  const rim = { ...rubber, kind: TRIM.RIM };
  const hub = { ...metal, kind: TRIM.RIM };
  const { x, y, z, sin, cos, r } = WHEEL;
  const p = (a, c, d = 0) => [x + a, y + c * sin + d * cos, z + c * cos - d * sin];
  b.rod(p(0, 0, -.398), p(0, 0), .061, tyre, rubber, 9, .043);
  b.rod(p(0, 0, -.026), p(0, 0, .031), .083, charcoal, rim, 18, .071);
  b.rod(p(0, 0, .029), p(0, 0, .033), .027, steel, hub, 12);
  for (const angle of [.137, Math.PI - .137, 1.5 * Math.PI]) {
    const a = Math.cos(angle), c = Math.sin(angle);
    b.rod(p(a * .056, c * .056), p(a * r, c * r), .032, charcoal, rim, 7, .013);
    b.rod(p(a * .076, c * .076, .029), p(a * .204, c * .204, .016), .008, chrome, hub, 6, .005);
  }
  const n = fine ? 40 : 22;
  const ring = Array.from({ length: n + 1 }, (_, i) => {
    const a = tau * i / n;
    return Array.from({ length: 8 }, (_, j) => {
      const t = tau * j / 8, h = r + .018 * Math.cos(t);
      return p(Math.cos(a) * h, Math.sin(a) * h, .018 * Math.sin(t));
    });
  });
  b.skin(ring, 0x181b1d, rim);
  if (fine) for (const s of signs) {
    b.rod(p(.06 * s, 0, -.091), p(.263 * s, .046, -.05), .009, tyre, rubber, 7, .014);
    b.rod(p(.263 * s, .046, -.05), p(.303 * s, .048, -.048), .014, charcoal, soft);
    for (let i = 0; i < 5; i++) b.box(.026, .027, .03, 1.02, 1.227, 4.924 + .072 * i, tyre, rubber);
  }
  // Each blade hangs from two parallel links. The pivot-to-pivot
  // length is constant throughout the stroke, set in bus-finish.js.
  const arm = { ...dark, kind: TRIM.ARM }, blade = { ...rubber, kind: TRIM.BLADE };
  for (const x of [-.57, .57]) {
    const link = (u, y, d = 0) => [x + u, y, 5.918 - (y - 1.162) * .133 + d];
    for (const s of signs) {
      const u = s * .024;
      b.rod(link(u, 1.162, -.051), link(u, 1.162, .024), .022, charcoal, dark, 8);
      b.rod(link(u, 1.162, .017), link(u, 1.854, .017), .008, tyre, arm, 5, .006);
    }
    b.rod(link(-.034, 1.854, .017), link(.05, 1.854, .017), .013, charcoal, blade, 7);
    b.rod(link(.046, 1.401), link(.046, 2.298), .012, tyre, blade, 5);
  }
}

function fittings({ b, fine, art }) {
  // A rear poster in a framed case, fluted service panels, bumper
  // reflectors, plate lights and louvres over the engine.
  b.box(1.339, .499, .046, 0, 1.844, -6.223, charcoal, dark);
  end(b, -1, 0, 1.844, -6.247, 1.275, .44, 0xffffff, ad, art.river);
  end(b, -1, 0, .764, -6.236, .296, .139, 0xffffff, paper, art.plate);
  number(b, art, -.036, .764, -6.238, .044, .071, 0xf1f4e9);
  b.box(.357, .031, .047, 0, .858, -6.232, steel, metal);
  b.box(.136, .011, .038, 0, .841, -6.23, 0xffefcd, lit);
  b.box(1.769, .446, .014, 0, 1.158, -6.22, 0x21282c, rubber);
  const n = fine ? 10 : 6;
  for (let i = 0; i < n; i++) {
    const y = .943 + (i + .5) * .421 / n;
    b.box(1.744, .165 / n, .028, 0, y, -6.234, 0x607074, dark);
  }
  for (const x of [-.879, -.473, .473, .879]) b.box(.017, .446, .046, x, 1.158, -6.242, charcoal, painted);
  b.box(.96, .304, .032, .43, 2.556, -6.188, 0x181e22, dark);
  for (let i = 0; i < 6; i++) b.box(.914, .022, .048, .43, 2.438 + i * .046, -6.198, steel, dark);
  for (const s of signs) {
    b.box(.371, .094, .019, s * .611, .692, -6.232, charcoal, dark);
    for (let i = 0; i < 4; i++)
      b.box(.078, .053, .013, s * (.475 + i * .09), .693, -6.247, i % 2 ? 0xeeeeec : 0xcc1813, painted);
    b.box(.144, .037, .037, s * .757, .826, -6.236, chrome, metal);
    b.box(.061, .177, .023, s * .866, 1.708, -6.23, steel, dark);
    // Painted transit fleet cards, unit numbers and reflector tape.
    side(b, s, s * 1.312, .948, .794, 2.267, .332, 0xffffff, ad, art.fleet);
    side(b, s, s * 1.314, .957, -4.694, .776, .277, 0xffffff, paper, art.number);
    number(b, art, s * 1.317, .957, -4.694, .141, .21, 0x14344d, s);
    for (const z of [-5.172, -4.254, -2.883, -.734, 2.799, 4.263]) {
      b.box(.025, .037, .178, 1.295 * s, .516, z, 0xffb333, painted);
      if (!fine) continue;
      b.box(.025, .72, .013, 1.289 * s, .811, z, charcoal, dark);
      b.box(.034, .035, .088, 1.298 * s, 1.057, z + .093, steel, metal);
    }
    for (const z of [-4.21, 2.988]) b.box(.336, .32, .028, s * 1.104, .344, z, tyre, rubber);
    b.box(.034, .036, 9.891, 1.265 * s, 2.469, -.775, charcoal, soft);
    if (fine) {
      b.box(.027, .017, 9.89, 1.277 * s, 2.452, -.775, steel, metal);
      // Door-height passenger stop request buttons.
      for (const z of [-2.289, -.884, 1.52]) {
        b.box(.068, .111, .046, .433 * s, 1.216, z, 0xe36b17, soft);
        b.box(.016, .067, .034, .397 * s, 1.216, z, 0xad1525, rubber);
      }
    }
  }
  side(b, -1, -1.305, .964, 5.543, .183, .183, 0xffffff, paper, art.access);
  // Hinges, latch handle and two tyre channels on the folded rack.
  for (const s of signs) {
    b.rod([s * .468, .584, 5.989], [s * .468, .688, 6.067], .026, steel, metal, 8);
    b.rod([s * .484, .679, 6.064], [s * .484, .963, 6.083], .017, charcoal, dark);
    b.box(.972, .037, .064, 0, .808 + .062 * s, 6.092, steel, metal);
    b.box(.222, .025, .021, s * .325, .871, 6.132, yellow, painted);
  }
  b.box(.218, .059, .107, 0, .982, 6.094, charcoal, rubber);
  b.box(.087, .026, .024, 0, 1.011, 6.129, yellow, painted);
  // The chase camera looks directly down on the roof. Recess two
  // condenser grilles and the fan guards into the equipment shroud.
  for (const [z, y, d] of [[1.415, 3.316, 2.362], [-3.396, 3.26, 1.879]]) {
    b.box(1.458, .039, d, 0, y, z, shell, soft);
    b.box(1.384, .025, d - .071, 0, y + .026, z, 0x22292d, dark);
    for (const s of signs) {
      const x = .324 * s;
      b.rod([x, y + .034, z], [x, y + .065, z], .292, 0x13191d, rubber, fine ? 24 : 12);
      b.rod([x, y + .061, z], [x, y + .08, z], .077, steel, dark, 10);
      if (fine) for (let j = 0; j < 9; j++) {
        const a = tau * j / 9;
        b.rod([x, y + .074, z], [x + Math.cos(a) * .286, y + .074, z + Math.sin(a) * .286], .011, steel, dark, 4, .008, false);
      }
      const rows = fine ? 12 : 6;
      for (let j = 0; j < rows; j++) {
        const dz = .346 + (d * .5 - .391) * (j + .5) / rows;
        b.box(1.317, .021, (d * .5 - .391) * .466 / rows, 0, y + .063, z + s * dz, steel, metal);
      }
    }
    for (const x of [-.775, .775]) b.box(.043, .062, d, x, y - .021, z, steel, metal);
  }
}

export function busCabin(fine, art) {
  const b = metalwork(), panes = metalwork();
  const env = { b, panes, fine, art };
  windowWalls(env);
  seating(env);
  cab(env);
  fittings(env);
  return { trim: b.geometry(), glass: panes.geometry() };
}
