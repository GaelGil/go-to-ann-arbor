// The blue bicycle you can take anywhere. One mesh for the frame, one
// for each spinning wheel and pedal, one for the cranks. The saddle,
// hands and feet use the same attachment points as PersonRig.ride.
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { bikeParts, createMotoMaterial } from './motorcycles.js';

export const RADIUS = .35;
export const HALF_BASE = .58;
const PAINT = { paint: 1, rough: .21, metal: .21 };
const ALLOY = { metal: .81, rough: .26 };
const SATIN = { metal: .47, rough: .36 };
const SOFT = { rough: .82 };
const BLACK = 0x16191d, TIRE = 0x141416, SLATE = 0x414850;
const SILVER = 0xbcc2c5, COPPER = 0xc38841, IVORY = 0xe9e6da;
const TAU = Math.PI * 2;
const V = (x, y, z) => new THREE.Vector3(x, y, z);

function mesh(b, name, material) {
  const part = new THREE.Mesh(mergeGeometries(b.parts), material);
  part.name = name;
  part.castShadow = part.receiveShadow = true;
  return part;
}

function hoop(b, radius, width, x, color, material, sections = 48) {
  const g = new THREE.TorusGeometry(radius, width, 6, sections);
  b.add(g.rotateY(Math.PI / 2).translate(x, 0, 0), color, material);
}

function cable(b, radius, color, ...points) {
  const line = new THREE.CatmullRomCurve3(points.map(p => V(...p)));
  b.add(new THREE.TubeGeometry(line, (points.length - 1) * 5, radius, 5), color, SOFT);
}

function wheel(material, front) {
  const b = bikeParts(true);
  const rim = RADIUS - .038;
  const spoke = (x, r, a) => [x, Math.cos(a) * r, Math.sin(a) * r];
  const tire = new THREE.TorusGeometry(RADIUS - .020, .020, 12, 64);
  b.add(tire.rotateY(Math.PI / 2), TIRE, SOFT);
  hoop(b, rim, .011, 0, BLACK, SATIN);
  // A tan sidewall and fine reflective stripe on each face.
  for (const x of [-1, 1]) {
    hoop(b, rim + .010, .0058, x * .0134, 0x896441, SOFT);
    hoop(b, rim + .004, .0019, x * .0146, IVORY, SATIN);
    hoop(b, rim - .008, .0036, x * .005, SLATE, ALLOY);
    b.disc(.027, .008, x * .035, 0, 0, BLACK, ALLOY, 16);
    b.disc(.011, .015, x * .059, 0, 0, SILVER, ALLOY, 10);
  }
  b.disc(.017, .074, 0, 0, 0, SLATE, ALLOY);
  // Crossed pairs alternating left and right flanges. At speed the
  // narrow shafts resolve to coverage through the game's multisampling.
  for (let j = 0; j < 28; j++) {
    const a = j * TAU / 28, x = j % 2 ? 1 : -1, t = a + (j & 2 ? 1 : -1) * 1.05;
    b.tube(spoke(x * .034, .024, t), spoke(0, rim - .008, a), .00105, 0x878d95, ALLOY);
    b.tube(spoke(0, rim - .024, a), spoke(0, rim - .008, a), .002, SILVER, ALLOY);
  }
  b.tube([0, -.28, 0], [0, -.311, 0], .0034, BLACK);
  b.box(.014, .055, .023, 0, .22, 0, 0xffb446, SATIN);
  // Disc brake with a spider on the left, cassette on the drive side.
  hoop(b, .075, .0074, .046, SILVER, ALLOY, 32);
  for (let i = 0; i < 6; i++) {
    const a = TAU * i / 6;
    b.tube(spoke(.046, .018, a), spoke(.046, .072, a + .48), .0046, SLATE, ALLOY);
  }
  if (!front) for (let i = 0; i < 6; i++) {
    b.disc(.078 - i * .009, .004, -.038 - i * .005, 0, 0, i === 1 ? COPPER : SILVER, ALLOY, 20);
  }
  const out = mesh(b, front ? 'Front wheel' : 'Rear wheel', material);
  out.position.set(0, RADIUS, front ? HALF_BASE : -HALF_BASE);
  return out;
}

function transmission(b, material, bracket, crankLength) {
  const x = -.071;
  // Chain around the driven cog and through the rear tensioner.
  const upper = [x, bracket.y + .092, bracket.z], lower = [x, bracket.y - .092, bracket.z];
  b.tube(upper, [-.052, RADIUS + .052, -HALF_BASE], .0045, SLATE, SATIN);
  b.tube(lower, [-.058, .218, -.488], .0045, SLATE, SATIN, [-.057, .281, -.604], [-.053, RADIUS, -.632]);
  b.tube([-.062, RADIUS, -HALF_BASE], [-.07, .277, -.598], .012, BLACK, SATIN, [-.071, .232, -.488]);
  b.disc(.022, .016, -.063, .23, -.488, BLACK, SATIN, 14);
  return crankSet(material, bracket, crankLength, x);
}

export function crankSet(material, bracket, crankLength, x = -.055) {
  const crank = bikeParts(true), pedal = bikeParts(true);
  crank.disc(.024, .165, 0, 0, 0, SLATE, SATIN);
  hoop(crank, .09, .0062, x, BLACK, SATIN, 36);
  hoop(crank, .087, .003, x - .005, SILVER, ALLOY, 36);
  for (let i = 0; i < 5; i++) {
    const a = TAU * i / 5;
    crank.tube([x, 0, 0], [x, Math.cos(a) * .088, Math.sin(a) * .088], .008, BLACK, SATIN);
  }
  // The near and far pedals stay level even as the crank rotates.
  pedal.box(.086, .015, .081, 0, 0, 0, BLACK, SOFT);
  for (const s of [-1, 1]) {
    pedal.box(.053, .010, .004, 0, 0, s * .041, 0xffad36, SATIN);
    crank.tube([s * .079, 0, 0], [s * .086, -s * crankLength, 0], .0125, SLATE, SATIN);
    crank.disc(.008, .028, s * .091, -s * crankLength, 0, SILVER, ALLOY, 10);
    crank.disc(.011, .013, s * .086, 0, 0, SILVER, ALLOY, 10);
  }
  const crankPivot = mesh(crank, 'Crank arms and chainring', material);
  crankPivot.position.copy(bracket);
  const left = mesh(pedal, 'Pedal', material), right = left.clone();
  left.position.set(.1, -crankLength, 0);
  right.position.set(-.1, crankLength, 0);
  crankPivot.add(left, right);
  return { crankPivot, pedals: [left, right] };
}

// Braze-ons, bottle cage and the paint bands on the down tube.
function bottle(b) {
  const base = V(0, .47, -.105), dir = V(0, .674, .739);
  const point = (d, offset = 0, x = 0) => [x, base.y + d * dir.y + offset * dir.z, base.z + d * dir.z - offset * dir.y];
  b.tube(point(.044), point(.210), .037, IVORY, SOFT);
  b.tube(point(.081), point(.138), .0377, 0x123252, SATIN);
  b.tube(point(.218), point(.245), .033, 0x255685, SATIN);
  b.tube(point(.243), point(.259), .011, 0x26292d, SOFT);
  b.blob(.036, .031, .036, ...point(.205), IVORY, SOFT);
  for (const side of [-1, 1]) {
    b.tube(point(.052, -.095, side * .006), point(.052, -.009, side * .036), .003, BLACK,
      SATIN, point(.142, .003, side * .037), point(.146, .035, side * .012));
  }
}

function cockpit(b) {
  const rubber = 0x242326;
  b.tube([0, .805, .4], [0, .946, .365], .021, BLACK, SATIN);
  b.tube([0, .946, .365], [0, .98, .477], .021, BLACK, SATIN);
  b.tube([-.086, .98, .46], [0, .98, .477], .012, SLATE, SATIN, [.086, .98, .46]);
  for (const s of [-1, 1]) {
    b.tube([s * .165, .98, .4], [s * .276, .98, .4], .018, rubber, SOFT);
    b.tube([s * .086, .98, .46], [s * .172, .98, .4], .013, SLATE, SATIN);
    b.disc(.019, .009, s * .169, .98, .4, 0x485665, ALLOY, 12);
    b.disc(.019, .004, s * .275, .98, .4, SILVER, SATIN, 12);
    b.tube([s * .155, .978, .412], [s * .164, .95, .452], .0085, BLACK, SATIN, [s * .237, .944, .456]);
    // Bowden housings arch under the levers and round the head tube.
    cable(b, .003, BLACK, [s * .156, .961, .444], [s * .13, .892, .564],
      [-s * .039, .741, .54], [-s * .044, .676, .372], [s * -.022, .627, .212]);
  }
  b.tube([.105, .983, .456], [.105, 1.011, .456], .009, BLACK, SATIN);
  b.blob(.021, .015, .021, .105, 1.009, .456, COPPER, ALLOY);
  b.box(.066, .054, .069, 0, .988, .509, BLACK, SATIN);
  b.box(.057, .043, .008, 0, .988, .544, SILVER, ALLOY);
  b.box(.05, .032, .008, 0, .988, .549, 0xf0f6fb, { lamp: 1, rough: .13, metal: .35 });
}

export function playerBicycle(parent) {
  const material = createMotoMaterial(0x106ec2);
  const b = bikeParts(true);
  const bikeFrame = {
    seat: V(0, .98, -.28), bars: V(0, .98, .4), gripHalf: .22,
    bracket: V(0, .34, -.145), crankLength: .17
  };
  const bb = bikeFrame.bracket.toArray(), seat = [0, .805, -.244], head = [0, .857, .388];
  b.tube(bb, seat, .020, 0, PAINT);
  b.tube([0, .756, -.233], head, .021, 0, PAINT);
  b.tube(bb, [0, .732, .421], .029, 0, PAINT);
  b.tube([0, .711, .427], head, .031, 0, PAINT);
  b.tube([0, .723, .424], [0, .737, .42], .032, SLATE, ALLOY);
  b.tube([0, .822, .399], [0, .837, .393], .032, IVORY, SATIN);
  b.disc(.033, .123, ...bb, 0, PAINT);
  const stripe = (from, to, lo, hi, r, hex) => {
    const at = t => from.map((u, i) => u + (to[i] - u) * t);
    b.tube(at(lo), at(hi), r, hex, SATIN);
  };
  for (const [lo, hi, ink] of [[.58, .602, IVORY], [.614, .635, COPPER], [.652, .813, 0x0a304d]]) {
    stripe(bb, [0, .732, .421], lo, hi, .0298, ink);
  }
  stripe([0, .756, -.233], head, .19, .32, .0218, IVORY);
  for (const side of [-1, 1]) {
    const rear = [side * .063, RADIUS, -HALF_BASE];
    b.tube(rear, [side * .04, .356, -.295], .012, 0, PAINT, [side * .025, .34, -.145]);
    b.tube(rear, [side * .04, .642, -.351], .01, 0, PAINT, [side * .009, .763, -.237]);
    b.tube([side * .057, RADIUS, HALF_BASE], [side * .048, .433, .532], .013, BLACK, SATIN,
      [side * .04, .661, .441], [side * .019, .713, .427]);
    b.box(.043, .021, .023, side * .062, RADIUS, HALF_BASE, 0x213142, SATIN);
  }
  b.box(.027, .049, .028, .047, .421, .545, BLACK, SATIN);
  b.box(.031, .042, .029, .052, .411, -.527, BLACK, SATIN);
  // Seat post and clamp, saddle rails, cut-away nose and curved tail.
  b.tube([0, .79, -.24], [0, .948, -.276], .014, SLATE, SATIN);
  b.tube([0, .797, -.242], [0, .817, -.247], .022, BLACK, SATIN);
  for (const x of [-.017, .017]) b.tube([x, .967, -.373], [x, .939, -.275], .0045, SILVER, ALLOY, [x, .951, -.21]);
  b.box(.05, .016, .036, 0, .94, -.276, BLACK, SATIN);
  b.shell([[-.117, .97, .012, .008], [-.152, .972, .021, .015], [-.245, .968, .031, .016],
    [-.315, .973, .066, .023], [-.364, .978, .076, .021], [-.399, .98, .056, .016]], BLACK, SOFT);
  b.box(.037, .054, .049, 0, .876, -.287, BLACK, SATIN);
  b.box(.033, .049, .013, 0, .876, -.314, 0xcd0716, { lamp: 2, rough: .21 });
  bottle(b);
  cockpit(b);
  const rearWheel = wheel(material, false), frontWheel = wheel(material, true);
  const drive = transmission(b, material, bikeFrame.bracket, bikeFrame.crankLength);
  parent.add(mesh(b, 'Touring frame', material), frontWheel, rearWheel, drive.crankPivot);
  return { bikeFrame, frontWheel, rearWheel, ...drive };
}
