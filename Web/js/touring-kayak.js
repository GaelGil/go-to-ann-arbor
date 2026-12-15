// The player boat, in metres with +Z towards the bow, water at y = 0.
// The cockpit is an opening in the deck. Its coaming, the cords and
// all the deck fittings share the same profile as the moulded shell.
import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import { grid, line, pad, ringPoints, shape, mesh, coating } from './watercraft.js';

export const PADDLE_AT = new THREE.Vector3(0, .609, .166);
const TAU = 2 * Math.PI;
const LENGTH = 1.85;
const WELL = -.106, OPEN = .468;
const INK = 0x14191e, GRIP = 0x282c30, RUBBER = 0x191b1e, SEAL = 0x444b51;
const BONE = 0xf4efdc, SUN = 0xffbd1c, ORANGE = 0xed4e17;
const STEEL = 0xb5bdc0;
const ALLOY = { metal: .82, rough: .24 }, MATTE = { rough: .79 };
const GEL = { paint: 1, rough: .255, metal: .055 }, SATIN = { rough: .34 };
const bell = t => Math.exp(-t * t);
const width = z => .365 * (1 - .96 * Math.abs(z / LENGTH) ** 1.88);
const edge = z => .122 + (z > 0 ? .124 : .085) * (z / LENGTH) ** 4;

function deckY(x, z) {
  const a = Math.abs(z / LENGTH), u = Math.min(1, Math.abs(x) / width(z));
  const rise = (.082 + .123 * bell((z - .68) / .62)) * (1 - .91 * a ** 4);
  return edge(z) + rise * (1 - .34 * u * u - .66 * u ** 6);
}
const lipWidth = t => .249 * Math.sqrt(Math.max(0, 1 - t * t)) * (1 - t * .108);
const onDeck = (x, z, h = 0) => [x, deckY(x, z) + h, z];

function rim(a, h = 0) {
  const t = Math.cos(a), x = Math.sign(Math.sin(a)) * lipWidth(t);
  return onDeck(x, WELL + OPEN * t, .022 + h);
}

function shell(b) {
  // Soft chines below the waterline, a long keel, sheer rising
  // towards each handle. The two halves meet at a dark rub strip.
  const section = [[0, 0], [.18, .045], [.47, .151], [.71, .29], [.78, .35], [.89, .54],
    [.955, .75], [.978, .94], [1, 1]];
  const stations = [];
  for (let i = 0; i < 17; i++) stations.push(-LENGTH + (LENGTH + WELL - OPEN) * i / 17);
  for (let i = 0; i <= 24; i++) stations.push(WELL - OPEN * Math.cos(i * Math.PI / 24));
  for (let i = 1; i <= 22; i++) stations.push(WELL + OPEN + (LENGTH - WELL - OPEN) * i / 22);
  for (const side of [-1, 1]) {
    b.add(grid(section.length - 1, 42, (u, v, i) => {
      const z = LENGTH * (v * 2 - 1), t = z / LENGTH;
      const keel = -.157 + .192 * t ** 2 + .129 * t ** 8;
      const [x, h] = section[i];
      return [side * width(z) * x, keel + (edge(z) - keel) * h, z];
    }, side > 0), 0xc6c7c6, GEL);
    b.add(grid(10, stations.length - 1, (u, v, i, j) => {
      const z = stations[j], hole = lipWidth((z - WELL) / OPEN);
      return onDeck(side * (hole + (width(z) - hole) * u), z);
    }, side < 0), 0xffffff, GEL);
    const seam = stations.map(z => [side * width(z), edge(z), z]);
    line(b, seam, .008, INK, SATIN, false, 70);
    const stripe = stations.map(z => [side * (width(z) * .994 + .001), edge(z) - .011, z]);
    line(b, stripe, .0037, BONE, SATIN, false, 70);
    // Inlaid darts along the bow flank.
    for (let k = 0; k < 2; k++) {
      b.add(grid(1, 14, (u, v) => {
        const z = .475 + v * (k ? .68 : .87);
        const a = .89 - .065 * k - .13 * v + (u - .5) * (k ? .036 : .078) * (1 - .96 * v);
        return onDeck(side * width(z) * a, z, .004);
      }, side < 0), k ? INK : BONE, SATIN);
    }
  }
  for (const end of [-1, 1]) {
    const z = end * LENGTH;
    b.blob(.027, (edge(z) - .14) * .5 + .016, .067, 0, (edge(z) + .16) / 2, z - end * .023, GRIP);
  }
  // Sloped walls and a recessed seat visible when left behind.
  b.add(grid(48, 1, (u, v) => {
    const [x, y, z] = rim(u * TAU);
    return [x, y * (1 - v) + .077 * v, z];
  }, true, true), INK, MATTE);
  b.blob(.268, .035, .49, 0, .078, WELL, RUBBER, MATTE);
  b.blob(.19, .04, .205, 0, .106, -.15, GRIP, MATTE);
  pad(b, .345, .158, .084, 0, .174, -.37, GRIP, MATTE, .024);
  for (const [dy, r, tint] of [[-.016, .018, RUBBER], [.003, .017, INK], [.015, .004, SEAL]]) {
    line(b, ringPoints(48, a => rim(a, dy)), r, tint, MATTE, true, 58);
  }
}

function hatch(b, z, w, d) {
  const at = (a, r, h) => onDeck(w * Math.sin(a) * r, z + d * Math.cos(a) * r, h);
  b.add(grid(36, 5, (u, v) => at(u * TAU, .001 + v, .028 - .007 * v * v), false, true), GRIP, MATTE);
  for (const [r, y, tube, tint] of [[1, .012, .014, RUBBER], [.93, .024, .007, INK], [.82, .025, .0035, SEAL]]) {
    line(b, ringPoints(36, a => at(a, r, y)), tube, tint, MATTE, true, 40);
  }
  for (let i = -2; i <= 2; i++) {
    const x = w * .232 * i;
    const extent = d * (.6 - .035 * i * i);
    line(b, [-1, 0, 1].map(t => onDeck(x, z + t * extent, .028)), .0038, INK);
  }
  const y = deckY(0, z);
  pad(b, .095, .019, .028, 0, y + .039, z, INK);
  b.box(.053, .006, .016, 0, y + .049, z, SEAL, SATIN);
}

function rigging(b) {
  hatch(b, -1.265, .137, .165);
  hatch(b, 1.211, .122, .145);
  // Carry loops, moulded pad eyes, static perimeter line and elastic
  // deck rigging. Each fitting is set against the deck at its own Z.
  for (const end of [-1, 1]) {
    const ring = end * 1.625, y = deckY(0, ring);
    for (const side of [-1, 1]) {
      const x = .022 * side;
      b.blob(.014, .011, .022, x, y + .004, ring, INK);
      line(b, [[x, y + .014, ring], [x * .93, y + .042, 1.66 * end],
        [x * 1.34, y + .049, 1.714 * end]], .004, GRIP);
    }
    b.tube([-.058, y + .049, 1.714 * end], [.058, y + .049, 1.714 * end], .015, INK);
    b.tube([-.039, y + .049, 1.714 * end], [.039, y + .049, 1.714 * end], .0162, SEAL);
  }
  for (const side of [-1, 1]) {
    for (const stations of [[-1.58, -1.29, -1.05, -.81, -.61], [.43, .67, .92, 1.18, 1.56]]) {
      const cord = [];
      for (const z of stations) {
        const x = side * width(z) * .82, y = deckY(x, z);
        b.blob(.019, .014, .028, x, y + .006, z, INK);
        b.blob(.006, .005, .006, x, y + .019, z + .011, STEEL, ALLOY);
        cord.push([x, y + .018, z]);
      }
      line(b, cord, .004, 0xffb420, SATIN, false, 26);
    }
    // Two criss-crossed elastic runs in front of the cockpit.
    for (const [from, to] of [[.47, .71], [.71, .947]]) {
      const knots = [];
      for (let i = 0; i <= 10; i++) {
        const t = i / 10, z = from + (to - from) * t;
        const x = side * (.63 * width(from) * (1 - t) - .63 * width(to) * t);
        if (i === 0 || i === 10) b.blob(.018, .013, .02, ...onDeck(x, z, .005), INK);
        knots.push(onDeck(x, z, .012 + side * .004));
      }
      line(b, knots, .0057, INK, MATTE, false, 14);
    }
  }
}

function luggage(b) {
  // A rolled, waterproof bag secured behind the seat.
  const z = -.832, y = deckY(0, z) + .065, bag = 0x157480;
  b.add(grid(16, 23, (u, v) => {
    const a = TAU * u, q = 2 * v - 1;
    const radius = (.99 + .036 * Math.cos(24 * q + a) - .21 * Math.abs(q) ** 8)
      * (1 - .085 * bell((Math.abs(q) - .51) * 17));
    return [.185 * q, y + Math.cos(a) * .084 * radius, z + Math.sin(a) * .12 * radius];
  }, true, true), bag);
  for (const sign of [-1, 1]) {
    b.blob(.029, .068, .097, sign * .175, y, z, bag);
    b.add(new THREE.TorusGeometry(.08, .005, 6, 20).rotateY(Math.PI / 2).scale(1, .86, 1.23)
      .translate(sign * .178, y, z), INK);
    const x = .096 * sign;
    // Flat webbing over the two compressed grooves.
    b.add(grid(1, 14, (u, v) => {
      const a = (v - .5) * Math.PI * 1.42;
      return [x + (u - .5) * .026, y + .084 * Math.cos(a), z + .115 * Math.sin(a)];
    }), INK, MATTE);
    pad(b, .039, .013, .052, x, y + .089, z, GRIP);
    b.box(.024, .006, .017, x, y + .096, z, SEAL);
    for (const end of [-1, 1]) {
      const point = onDeck(sign * .21, z + end * .165, .009);
      b.blob(.02, .013, .023, ...point, INK);
      line(b, [point, [sign * .155, y - .005, z + end * .133], [x, y + .04, z + end * .1]], .008, INK);
    }
  }
  pad(b, .119, .008, .054, 0, y + .086, z, 0x0d4650);
  b.box(.077, .004, .014, 0, y + .091, z, BONE);
}

function skirt(b) {
  b.add(grid(48, 5, (u, v) => {
    const a = TAU * u, [x, y, z] = rim(a);
    const scale = 1 - .91 * v;
    return [x * scale, y + (.252 - y) * v + .005 * Math.sin(a * 9) * v,
      z * scale - .14 * (1 - scale)];
  }, true, true), 0x202327, MATTE);
  line(b, [[-.046, .316, .342], [-.026, .348, .315], [.026, .348, .315], [.046, .316, .342]], .0075, ORANGE);
}

// The waist and two shoulder yokes are in the paddler's bind pose.
// A low cut under the arms leaves room for alternate high strokes.
function vest(b) {
  const amber = 0xff6719, red = 0xbe3213, reflector = 0xfbf4db;
  const body = (a, t, lift = 0) => {
    const c = Math.cos(a), s = Math.sin(a);
    const h = Math.sin(t * Math.PI);
    const wide = .193 + .024 * t + .006 * h + lift;
    const depth = (c > 0 ? .161 : .142) + .017 * h + lift;
    return [s * wide, 1.128 + t * .29 - s * s * .089 * t, c * depth - .014 * t];
  };
  // Bound mesh at the sides, two front panels and a full back pad.
  b.add(grid(32, 6, (u, v) => body(u * TAU, v, -.007), true, true), GRIP, MATTE);
  for (const side of [-1, 1]) {
    const panel = (u, t, dy = 0) => {
      const a = .051 + (1.085 - .21 * t) * u;
      return body(side * a, t, dy + .004 * Math.sin(Math.PI * u));
    };
    b.add(grid(10, 8, (u, v) => panel(u, v), side > 0), amber, MATTE);
    for (const u of [0, 1]) {
      line(b, Array.from({ length: 8 }, (_, k) => panel(u, k / 7)), .0075, INK, MATTE, false, 10);
    }
    line(b, Array.from({ length: 8 }, (_, k) => panel(k / 7, 1)), .007, INK, MATTE, false, 10);
    // High-visibility striped binding and the low relief of a pocket.
    b.add(grid(9, 2, (u, v) => panel(.17 + .71 * u, .8 + .076 * v - .054 * u, .003), side > 0), reflector, SATIN);
    b.add(grid(9, 4, (u, v) => panel(.17 + .64 * u, .34 + .315 * v, .006), side > 0), red, MATTE);
    for (const [v, r, tint] of [[.65, .005, INK], [.62, .003, reflector]]) {
      line(b, Array.from({ length: 6 }, (_, k) => panel(.16 + .13 * k, v, .009)), r, tint, SATIN, false, 7);
    }
    const arch = [[.103, 1.354, .129], [.111, 1.405, .119], [.116, 1.464, .074],
      [.123, 1.502, .024], [.122, 1.511, -.03], [.121, 1.49, -.087],
      [.116, 1.454, -.125], [.109, 1.387, -.137]];
    const at = (u, j, f = 0) => {
      const [x, y, z] = arch[j];
      return [side * (x + (u - .5) * .079), y - (u - .5) * .019 + f,
        z * (1.12 - .245 * u + f * 5)];
    };
    b.add(grid(3, 7, (u, v, i, j) => at(u, j), side > 0), INK, MATTE);
    b.add(grid(3, 6, (u, v, i, j) => at(.115 + .77 * u, j, .003), side > 0), amber, MATTE);
    b.add(grid(2, 1, (u, v, i, j) => at(.206 + .58 * u, j + 1, .005), side > 0), reflector, SATIN);
    for (const u of [0, 1]) line(b, arch.map((p, j) => at(u, j)), .0055, INK, MATTE, false, 10);
  }
  const back = (u, t, h = 0) => body(Math.PI + (u - .5) * (2.2 - .38 * t), t, h);
  b.add(grid(18, 7, (u, v) => back(u, v), true), amber, MATTE);
  for (const u of [0, 1]) line(b, Array.from({ length: 7 }, (_, k) => back(u, k / 6)), .008, INK, MATTE, false, 8);
  line(b, Array.from({ length: 14 }, (_, k) => back(k / 13, 1)), .008, INK, MATTE, false, 17);
  b.add(grid(15, 1, (u, v) => back(.06 + .88 * u, .79 + v * .09, .003), true), reflector, SATIN);
  b.add(grid(9, 3, (u, v) => back(.29 + .42 * u, .34 + v * .32, .003), true), GRIP, MATTE);
  for (let k = 0; k < 2; k++) {
    b.add(grid(8, 1, (u, v) => back(.39 + .22 * u, .43 + .098 * k + v * .042 + .085 * Math.abs(u - .5), .005), true), k ? reflector : SUN, SATIN);
  }
  for (const h of [0, .18]) {
    b.add(grid(40, 2, (u, v) => body(u * TAU, h + v * .113, .009), true, true), INK, MATTE);
    const [, y, z] = body(0, h + .0565, .016);
    b.box(.073, .038, .019, 0, y, z, GRIP);
    b.box(.037, .017, .005, 0, y, z + .01, SEAL);
  }
  line(b, Array.from({ length: 8 }, (_, i) => body(0, i / 7, .003)), .004, SEAL, SATIN);
  b.box(.013, .035, .009, 0, 1.394, .159, SUN);
}

function paddleParts(b) {
  b.disc(.0158, 1.75, 0, 0, 0, INK, SATIN, 12);
  b.disc(.0185, .112, 0, 0, 0, SEAL, ALLOY, 12);
  b.blob(.007, .007, .006, .012, .018, 0, STEEL, ALLOY);
  for (const side of [-1, 1]) {
    b.disc(.017, .187, .34 * side, 0, 0, RUBBER, MATTE, 12);
    for (const x of [.055, .244, .434]) b.disc(.0189, .008, x * side, 0, 0, x < .12 ? STEEL : SUN, SATIN, 12);
    b.disc(.023, .028, .659 * side, 0, 0, INK, MATTE, 12);
    b.disc(.036, .009, .666 * side, 0, 0, GRIP, MATTE, 16);
    // Airfoil section: a rounded outer edge, a slight spoon and
    // more area above the shaft. Water sheds below the drip ring.
    const blade = (u, v) => {
      const a = u * TAU, f = Math.cos(a), h = Math.sin(a);
      const curve = Math.sqrt(Math.max(.001, 1 - v ** 5));
      const span = (.021 + .084 * Math.sin(v * 2.46)) * curve;
      const y = span * (f + .17 * v);
      const z = h * (.014 - .011 * v) * curve + .017 * (1 - f * f) * v;
      return [side * (.781 + .489 * v), y, z];
    };
    b.add(grid(16, 18, blade, side > 0, true), SUN, SATIN);
    // Reinforced throat fading into a central spine on the reverse.
    const spine = (u, v) => {
      const f = 1 - .99 * v, a = u * TAU;
      return [side * (.767 + .398 * v), Math.cos(a) * .016 * f,
        Math.sin(a) * .015 * f - .012 * (1 - v * v)];
    };
    b.add(grid(9, 7, spine, side > 0, true), INK, SATIN);
    for (const [v, w, tint] of [[.63, .045, ORANGE], [.715, .018, BONE]]) {
      b.add(grid(16, 3, (u, t) => {
        const [x, y, z] = blade(u, v + w * t);
        return [x, y + .002 * Math.cos(u * TAU), z + .002 * Math.sin(u * TAU)];
      }, side > 0, true), tint, SATIN);
    }
  }
}

export function touringKayak() {
  const group = new THREE.Group();
  const paint = uniform(new THREE.Color(0xec4025));
  const mat = coating(paint);
  const boat = mesh(b => { shell(b); rigging(b); luggage(b); }, 'Touring kayak', mat);
  const paddle = mesh(paddleParts, 'Two-piece paddle', mat);
  const sprayDeck = mesh(skirt, 'Spray skirt', mat);
  const jacket = mesh(vest, 'Buoyancy vest', mat);
  jacket.matrixAutoUpdate = false;
  const local = new THREE.Matrix4();
  paddle.position.copy(PADDLE_AT);
  group.add(boat, paddle, sprayDeck, jacket);
  function occupied(on) {
    sprayDeck.visible = paddle.visible = on;
    jacket.visible = false;
  }
  // Rig poses take bind vertices directly to world space. Undo the
  // boat pose once so the vest rocks with it like the rest of the rig.
  function fit(pose, chest) {
    const i = chest * 8;
    jacket.position.fromArray(pose, i + 4);
    jacket.quaternion.fromArray(pose, i);
    jacket.scale.setScalar(pose[i + 7]);
    jacket.updateMatrix();
    jacket.matrix.premultiply(local.copy(group.parent.matrixWorld).invert());
    jacket.visible = true;
  }
  occupied(false);
  return { group, paddle, occupied, fit, recolor(hex) { paint.value.setHex(hex ?? 0xec4025); } };
}

// Lower tessellation and two draws for the entire fleet, using the same
// hull lines. Only the shell takes the per-instance paint colour.
function clubHull(b) {
  const stations = [-1.85, -1.71, -1.52, -1.34, -1.12, -.92, -.72];
  for (let i = 0; i <= 10; i++) stations.push(WELL - OPEN * Math.cos(Math.PI * i / 10));
  stations.push(.48, .61, .77, .92, 1.11, 1.29, 1.5, 1.65, 1.77, LENGTH);
  for (const side of [-1, 1]) {
    b.add(grid(5, 20, (u, v) => {
      const z = (v * 2 - 1) * LENGTH, t = z / LENGTH;
      const y = -.157 + .192 * t ** 2 + .129 * t ** 8;
      return [side * width(z) * Math.sin(u * 1.46), y + (edge(z) - y) * u ** 1.63, z];
    }, side > 0), 0xc9c9c9);
    b.add(grid(5, stations.length - 1, (u, v, i, j) => {
      const z = stations[j], hole = lipWidth((z - WELL) / OPEN);
      const x = side * (hole + (width(z) - hole) * u);
      return onDeck(x, z, .038 * (1 - u ** 5) * bell((z - .828) / .35));
    }, side < 0), 0xffffff);
  }
}

function clubTrim(b) {
  // The dark well, still recessed in the empty boats on shore.
  b.add(grid(20, 2, (u, v) => {
    const [x, y, z] = rim(TAU * u), k = 1 - .999 * v;
    return [x * k, y - .126 * Math.min(1, v * 2), WELL + (z - WELL) * k];
  }, true, true), INK);
  line(b, ringPoints(20, a => rim(a, -.005)), .024, GRIP, MATTE, true, 24);
  for (const end of [-1, 1]) {
    const z = end * 1.24;
    b.add(grid(14, 2, (u, v) => {
      const r = .125 * (v + .001);
      return onDeck(Math.sin(u * TAU) * r, z + Math.cos(u * TAU) * r, .03 - v ** 4 * .01);
    }, false, true), GRIP);
    line(b, ringPoints(14, a => onDeck(.13 * Math.sin(a), z + .13 * Math.cos(a), .015)), .012, INK, MATTE, true, 15);
    line(b, Array.from({ length: 16 }, (_, i) => {
      const pos = (i / 7.5 - 1) * LENGTH;
      return [end * width(pos), edge(pos), pos];
    }), .012, INK, MATTE, false, 22);
    const x = .04 * end;
    b.blob(.027, .046, .059, 0, edge(LENGTH * end) - .025, end * 1.83, RUBBER);
    b.tube([x, deckY(x, end * 1.65) + .013, end * 1.65],
      [-x, deckY(x, end * 1.65) + .013, end * 1.65], .015, INK);
    for (const z of [.51, -.98]) {
      line(b, Array.from({ length: 7 }, (_, i) => {
        const q = z + i * .044;
        return onDeck(end * (.21 - i * .07), q, (q > 0 ? .057 : .012) + end * .004);
      }), .008, INK, MATTE, false, 7);
    }
  }
}

export function kayakGeometry() {
  return { hull: shape(clubHull, 'Club hull'), cockpit: shape(clubTrim, 'Club trim') };
}

function clubPaddle(b) {
  b.disc(.017, 1.68, 0, 0, 0, INK, MATTE, 7);
  for (const side of [-1, 1]) {
    b.disc(.035, .014, .69 * side, 0, 0, SEAL, MATTE, 7);
    b.add(grid(6, 8, (u, v) => {
      const a = u * TAU, w = (.02 + .085 * Math.sin(2.46 * v)) * Math.sqrt(1 - .998 * v ** 5);
      return [side * (.79 + .48 * v), w * Math.cos(a), .012 * Math.sin(a) * (1 - .9 * v)];
    }, side > 0, true), SUN);
    b.tube([.73 * side, 0, -.003], [1.047 * side, 0, -.013], .011, INK);
  }
}
export const paddleGeometry = () => shape(clubPaddle, 'Club paddle');

// Pack only visible paddlers. Their computed chest matrices already
// include the leaning, scale, heading and roll of each boat.
export function fleetVests(group, name, capacity, chest) {
  const mat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: .78, side: THREE.DoubleSide });
  const jackets = new THREE.InstancedMesh(shape(vest, 'Buoyancy vest'), mat, capacity);
  jackets.name = name + 'Vests';
  jackets.frustumCulled = jackets.visible = false;
  jackets.castShadow = jackets.receiveShadow = true;
  jackets.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  group.add(jackets);
  const q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), m = new THREE.Matrix4();
  const i = chest * 8;
  return {
    begin() { jackets.count = 0; },
    add(rig) {
      const a = rig.pose;
      jackets.setMatrixAt(jackets.count++, m.compose(p.fromArray(a, i + 4), q.fromArray(a, i), s.setScalar(a[i + 7])));
    },
    end() {
      jackets.visible = jackets.count > 0;
      if (jackets.visible) jackets.instanceMatrix.needsUpdate = true;
    }
  };
}
