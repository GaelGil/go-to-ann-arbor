// A common bind pose for the dogs, facing +Z. Lofted sections keep
// the brisket low, the waist tucked up and the head narrower behind
// the jaw. The far shape keeps the same silhouette and joint positions.
import * as THREE from 'three/webgpu';
import { BODY, HEAD, JAW, EAR, TAIL, LEG, EYES, legs } from './dog-stride.js';

const tau = 2 * Math.PI, sides = [1, -1], max = Math.max, min = Math.min;
const ink = (hex, rough = .53) => {
  const { r, g, b } = new THREE.Color(hex);
  return { rgb: [r, g, b, rough] };
};
const fur = (base, bib = 0, back = 0, soft = 1) => ({ mix: [base, bib, back, 0], soft });
const hair = fur(1), light = fur(.1, .93), ear = fur(.38, 0, .48);
const leather = { mix: [0, 0, 0, 1], rgb: [0, 0, 0, .45] };
const steel = ink(0xaeb4ab, .26), gold = ink(0xb88847, .34);
const lip = ink(0x261715, .67), tongue = ink(0xb65c64, .47);
const nose = ink(0x211d1b, .29), nostril = ink(0x0c0a0a, .67);
const iris = ink(0x58321e, .26), pupil = ink(0x0b090a, .19), glint = ink(0xefeae0, .12);
const bind = (a, b = a, w = 0) => [a, b, w];
const body = bind(BODY), head = bind(HEAD), jaw = bind(JAW), eyes = bind(EYES);
const unit = n => max(0, min(1, n));
const empty = [0, 0, 0, 0], matte = [0, 0, 0, .89];
const lerp = (a, b, r) => a + (b - a) * r;

export function dogModel(family, fine = true) {
  const curly = family === 'curly', pointed = family === 'pointed';
  const pos = [], skin = [], mask = [], surface = [], flow = [], index = [], seams = [];
  // A sweep is a sequence of horizontal or vertical sections.
  // Sections may share a skin blend or specify one along the ring.
  const level = n => fine ? n : max(5, Math.round(n * .49));
  function loft(vertical, n, rows, joint, finish, fuzz = 0, caps = true) {
    const first = pos.length / 3, stride = n + 1;
    // Unwrap the coat along each section. An integral number of
    // repeats closes the ring, without a mirrored stripe down the back.
    const wraps = max(1, Math.round(tau * 4.21 * max(...rows.map(row => (row[3] + row[4]) * .5))));
    const distance = new Float32Array(n + 1);
    let j = 0;
    for (const [x, y, z, rx, h, bone = joint, f = finish, slope = 0] of rows) {
      const firstInRow = first + j * stride;
      seams.push(firstInRow);
      seams.push(firstInRow + n);
      for (let k = 0; k <= n; k++) {
        const i = k % n, t = tau * i / n, c = Math.cos(t), s = Math.sin(t);
        const tuft = fine ? fuzz * (Math.cos(5.31 * i + j * 4.78) * .59 + Math.cos(i * 2.11 - j * 3.3) * .41) : 0;
        const u = x + rx * (1 + tuft) * c, r = h * (1 + tuft) * s;
        const v = vertical ? y + slope * r : y + r;
        const w = vertical ? z - r : z + slope * r;
        const paint = typeof f === 'function' ? f(c, s, u, v, w) : f;
        const b = typeof bone === 'function' ? bone(c, s, u, v, w) : bone;
        pos.push(u, v, w);
        skin.push(...b);
        mask.push(...(paint.mix ?? empty));
        surface.push(...(paint.rgb ?? matte));
        if (j) {
          const id = firstInRow + k - stride, l = id * 3;
          distance[k] += Math.hypot(u - pos[l], v - pos[l + 1], w - pos[l + 2]);
          if (k < n) index.push(id, id + 1, id + stride, id + 1, id + stride + 1, id + stride);
        }
        flow.push(k * wraps / n, distance[k] * 4.17 + first % 41 * .0163, paint.soft ?? 0);
      }
      j++;
    }
    if (!caps) return;
    const last = first + (rows.length - 1) * stride;
    for (let i = 1; i < n - 1; i++) index.push(first, first + i + 1, first + i, last, last + i, last + i + 1);
  }

  function oval(x, y, z, rx, ry, rz, bone, paint, n = 8, steps = 5, slope = 0, fuzz = 0) {
    const rows = [];
    for (let i = 0; i <= steps; i++) {
      const f = Math.PI * (i / steps - .5) * .95;
      const r = Math.cos(f), d = Math.sin(f);
      rows.push([x, y + ry * d, z + d * slope, rx * r, rz * r]);
    }
    loft(true, n, rows, bone, paint, fuzz);
  }

  // Give the independently moving neck, body and upper legs the
  // same coat pattern in bind space. Narrow the bib at the breast.
  function mantle(c, s, x, y, z) {
    const chest = unit((z - .101) * 5.7);
    const bib = .938 * unit((.473 - y + .36 * z - Math.abs(x) * (.53 + .464 * chest)) * 12);
    const saddle = min(1 - bib, .917 * unit((y - .429 - z * .238 - .07 * chest) * 8.55));
    const tint = min(1.094, .817 + (y - .389) * 1.09 + .047 * Math.cos(z * 23));
    return fur(tint * (1 - bib - saddle), bib, saddle);
  }

  const blends = [];
  function torso() {
    const fluff = curly ? 1.155 : 1, frizz = curly ? .103 : .019;
    loft(false, level(20), [
      [0, .485, -.32, .022, .032],
      [0, .479, -.298, .073, .077],
      [0, .476, -.245, .122, .115],
      [0, .483, -.194, .126, .121],
      [0, .492, -.113, .099, .108],
      [0, .487, -.058, .096, .111],
      [0, .475, .015, .11, .135],
      [0, .467, .091, .121, .15],
      [0, .474, .168, .134, .157],
      [0, .484, .226, .121, .145],
      [0, .498, .289, .093, .114],
      [0, .517, .323, .055, .066],
      [0, .524, .342, .023, .022]
    ].map(([x, y, z, rx, ry]) => [x, y, z, rx * fluff, ry * fluff]), body, mantle, frizz);
    const neck = (c, s, x, y, z) => {
      const m = mantle(c, s, x, y, z);
      const t = unit((y - .591 + .27 * (z - .3)) * 12);
      const bib = min(.81, unit((.701 - y + (z - .338) * .73) * 10));
      const tint = [.789 - .743 * bib, .758 * bib, .077];
      for (let i = 0; i < 3; i++) m.mix[i] = lerp(m.mix[i], tint[i], t);
      return m;
    };
    loft(true, level(16), [
      [0, .423, .203, .079, .089],
      [0, .493, .218, .122 * fluff, .133],
      [0, .542, .223, .119 * fluff, .123],
      [0, .578, .233, .113 * fluff, .122, bind(BODY, HEAD, .04)],
      [0, .618, .255, .101, .118, bind(BODY, HEAD, .12)],
      [0, .662, .292, .091, .116, bind(BODY, HEAD, .47)],
      [0, .704, .321, .09, .111, bind(BODY, HEAD, .92)],
      [0, .738, .351, .064, .078, head],
      [0, .754, .36, .041, .054, head]
    ], body, neck, frizz);
    blends.push([0, pos.length / 3]);
    // The brass ring sits at the nape. A leather band slopes down
    // toward the chest with a keeper and a small enamel licence.
    const band = (y, z, w, pad, paint) => loft(true, level(20), [
      [0, y - w, z - w * .63, .115 + pad, .096 + pad, body, paint, .607],
      [0, y + w, z + w * .63, .109 + pad, .092 + pad, body, paint, .624]
    ], body, paint, 0, false);
    band(.633, .267, .017, .0005, leather);
    if (!fine) return;
    band(.62, .259, .0015, .0043, steel);
    band(.646, .275, .0015, .0023, steel);
    for (const side of sides) {
      oval(side * .113, .634, .264, .0056, .021, .013, body, gold, 7, 3, .012);
      oval(side * .107, .612, .296, .004, .004, .004, body, steel, 6, 3);
    }
    oval(0, .571, .366, .009, .019, .009, body, steel, 7, 4);
    oval(0, .547, .369, .024, .025, .005, body, gold, 10, 6);
    oval(0, .546, .374, .0175, .0185, .002, body, ink(0x23695f, .36), 8, 5);
    oval(0, .699, .175, .01, .018, .017, body, steel, 7, 4);
  }

  function face() {
    const bridge = (c, s, x, y, z) => {
      const chin = max(.02, min(.94, (.693 - y) * 15));
      const brow = max(0, min(.95, (y - .735 + x * x * 2.9) * 14));
      const blaze = pointed ? min(.82, max(0, .46 - Math.abs(x) * 19 + (z - .43) * 3.4)) : 0;
      const bib = max(chin, blaze), crown = min(brow, 1 - bib);
      const socket = min(1, Math.hypot(Math.abs(x) - .068, y - .742, z - .452) / .054);
      return fur((1.012 - bib - crown) * (.28 + .72 * socket), bib * socket, crown * socket);
    };
    const faceW = curly ? 1.086 : 1;
    const frizz = curly ? .077 : .007;
    loft(false, level(20), [
      [0, .719, .266, .037, .057],
      [0, .731, .296, .086, .088],
      [0, .733, .341, .107, .103],
      [0, .729, .385, .109, .105],
      [0, .722, .421, .102, .098],
      [0, .718, .449, .085, .077],
      [0, .712, .465, .072, .058],
      [0, .693, .477, .061, .036],
      [0, .696, .487, .054, .031]
    ].map(([x, y, z, rx, ry]) => [x, y, z, rx * faceW, ry * faceW]), head, bridge, frizz);
    const snout = (c, s) => {
      const e = max(0, min(.88, .56 - s * .51));
      return fur(.963 - e, e, .038);
    };
    const noseZ = curly ? .56 : pointed ? .592 : .579;
    loft(false, level(14), [
      [0, .704, .407, .051, .039],
      [0, .689, .447, .072, .048],
      [0, .688, .491, curly ? .077 : .064, .044],
      [0, .686, noseZ - .036, curly ? .07 : .054, .042],
      [0, .69, noseZ - .004, .048, .029],
      [0, .693, noseZ + .009, .027, .022]
    ], head, snout, frizz * .67);
    // Nose leather, dark line of the lips, hollow mouth and hinged
    // lower jaw. The centre of the tongue follows the jaw.
    oval(0, .702, noseZ, .037, .024, .023, head, nose, level(12), fine ? 6 : 3, .005);
    oval(0, .651, .487, .057, .015, noseZ - .474, head, lip, level(10), 4);
    oval(0, .637, .48, .054, .023, noseZ - .488, jaw, light, level(10), 4);
    if (fine) {
      oval(0, .657, .47, .052, .02, .075, bind(HEAD, JAW, .56), lip, 10, 4);
      oval(0, .654, .49, .054, .008, noseZ - .499, jaw, lip, 10, 4);
      oval(0, .655, .515, .034, .009, noseZ - .501, jaw, tongue, 10, 4);
      oval(0, .647, noseZ - .007, .025, .012, .023, jaw, tongue, 10, 4, -.003);
      for (const side of sides) {
        oval(.0165 * side, .702, noseZ + .019, .009, .006, .0038, head, nostril, 8, 4, -.002);
        oval(.062 * side, .663, .458, .005, .009, .045, head, lip, 7, 4, -.024);
        for (let i = 0; i < 5; i++) {
          const z = .503 + (i % 3) * .009, y = .682 - Math.floor(i / 3) * .008;
          oval(side * (.063 - (z - .495) * .186), y, z, .002, .0019, .002, head, fur(.23, 0, .07), 5, 2);
        }
      }
    }
    if (curly) {
      oval(0, .804, .367, .113, .072, .106, head, hair, level(17), fine ? 7 : 4, .004, .196);
      oval(0, .666, .517, .078, .052, .052, head, hair, level(14), fine ? 6 : 3, .003, .16);
    }
    for (const side of sides) {
      // The rim overlaps the skull. A set of small convex surfaces
      // keeps the gaze legible from the side and front.
      const x = side * (curly ? .068 : .064), y = .742;
      const z = curly ? .456 : .451;
      oval(x, y + .018, z - .016, .027, .012, .019, head, fur(.42, 0, .42), level(9), 4);
      oval(x, y, z, .021, .014, .017, eyes, lip, level(10), fine ? 6 : 4);
      if (fine) {
        oval(x + side * .004, y, z + .007, .015, .013, .013, eyes, iris, 10, 6);
        oval(x + side * .006, y, z + .012, .009, .01, .011, eyes, pupil, 9, 5);
        oval(x + side * .003, y + .006, z + .021, .0028, .0028, .0022, eyes, glint, 7, 4);
      }
      const base = bind(HEAD, EAR + (side < 0 ? 1 : 0), .34);
      const flap = bind(EAR + (side < 0 ? 1 : 0));
      if (pointed) {
        const pink = (c, s) => s < -.74 ? fur(.135, 0, .235) : ear;
        loft(true, level(11), [
          [side * .078, .749, .348, .036, .05, base],
          [side * .086, .793, .354, .042, .052, base],
          [side * .089, .834, .347, .035, .036, flap, pink],
          [side * .093, .894, .334, .019, .019, flap, pink],
          [side * .095, .927, .327, .006, .007, flap]
        ], flap, ear);
      } else {
        const l = curly ? 1.195 : 1;
        loft(true, level(12), [
          [side * .119, .784 - .189 * l, .391, .009, .019],
          [side * .124, .784 - .168 * l, .384, .022 * l, .051],
          [side * .134, .687, .367, .026 * l, .068],
          [side * .131, .732, .365, .025 * l, .067],
          [side * .115, .784, .35, .031, .048, base],
          [side * .089, .801, .342, .017, .023, head]
        ], flap, ear, curly ? .147 : .037);
      }
    }
  }

  function limb(i) {
    const j = LEG + i * 4, [root, knee, ankle, tip] = legs[i];
    const thigh = bind(j), calf = bind(j + 1), wrist = bind(j + 2), paw = bind(j + 3);
    const front = i < 2, wool = curly ? 1.24 : 1;
    const elbow = bind(j, j + 1, .49), hock = bind(j + 1, j + 2, .432);
    const toe = bind(j + 2, j + 3, .76), shoulder = bind(BODY, j, .49);
    const shin = fur(.794, .13), sock = fur(.64, .288), toeCap = fur(.455, .423);
    const join = (a, b, t, w, d, m, rgb, gap = 0) =>
      [lerp(a.x, b.x, t), lerp(a.y, b.y, t), lerp(a.z, b.z, t) + gap, w, d, m, rgb];
    const first = pos.length / 3;
    // Broad haunches and tapered forelegs. Closely spaced sections
    // on either side of each joint carry progressively more weight.
    loft(true, level(11), [
      [tip.x, .021, tip.z, .024 * wool, .03, paw, toeCap],
      [tip.x, .045, tip.z, .036 * wool, .035, toe, sock],
      join(tip, ankle, .49, .024 * wool, .027 * wool, wrist, sock),
      join(tip, ankle, .84, .026 * wool, .03 * wool, bind(j + 1, j + 2, .899), shin),
      [ankle.x, ankle.y, ankle.z, .028 * wool, .035 * wool, hock, shin, .18],
      join(ankle, knee, .16, .025 * wool, .029 * wool, bind(j + 1, j + 2, .096), shin),
      join(ankle, knee, .55, .029 * wool, (front ? .036 : .046) * wool, calf, shin),
      join(ankle, knee, .84, .034 * wool, front ? .046 : .058, bind(j, j + 1, .84), hair),
      [knee.x, knee.y, knee.z, (front ? .039 : .044) * wool, front ? .054 : .072, elbow, hair, -.132],
      join(knee, root, .2, front ? .044 : .054, front ? .064 : .091, bind(j, j + 1, .18), hair, front ? .01 : -.026),
      join(knee, root, .43, front ? .052 : .066, front ? .086 : .114, thigh, mantle, front ? .009 : -.017),
      join(knee, root, .73, front ? .048 : .062, front ? .082 : .108, bind(BODY, j, .71), mantle),
      [root.x, root.y, root.z, front ? .044 : .055, front ? .079 : .099, shoulder, mantle],
      [root.x * .68, root.y + .055, root.z, .04, .066, bind(BODY, j, .113), mantle],
      [root.x * .59, root.y + .089, root.z, .024, .034, body, mantle]
    ], thigh, hair, curly ? .12 : .014);
    blends.push([first, pos.length / 3]);
    oval(tip.x, .033, tip.z + .018, .045, .033, .061, paw, sock, level(10), 5);
    if (curly) oval(ankle.x, ankle.y + .015, ankle.z, .042, .047, .046, hock, shin, level(11), 5, 0, .185);
    if (fine) for (let k = -1; k <= 1; k++) {
      const x = tip.x + .0235 * k, z = tip.z + .058 - Math.abs(k) * .006;
      oval(x, .0223, z, .017, .021, .03, paw, toeCap, 7, 4);
      oval(x, .012, z + .026, .006, .006, .009, paw, ink(0x392d27, .61), 6, 3, -.004);
    }
  }

  function brush() {
    const rows = [];
    for (let i = 0; i <= 13; i++) {
      const t = 1 - i / 13, j = min(3, Math.floor(4 * t));
      const id = TAIL + j, weight = t * 4 - j;
      const skin = weight > .5 ? bind(id, min(id + 1, TAIL + 3), weight - .5)
        : bind(id, max(id - 1, TAIL), .5 - weight);
      const width = (.052 - .041 * t) * (pointed || curly ? 1 + .82 * Math.sin(t * Math.PI) : 1);
      const plume = (c, s) => s < -.2 || t > .83 ? fur(.46, .482) : fur(.474, 0, .391);
      rows.push([0, .547, -.266 - t * .412, width, width * (pointed ? 1.28 : 1.04), skin, plume]);
    }
    loft(false, level(10), rows, body, hair, curly ? .129 : .051);
    if (curly) oval(0, .547, -.63, .057, .055, .071, bind(TAIL + 3), hair, level(11), 6, 0, .164);
  }

  torso(); face(); brush();
  for (let i = 0; i < 4; i++) limb(i);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('skin', new THREE.Float32BufferAttribute(skin, 3));
  g.setAttribute('coat', new THREE.Uint8BufferAttribute(mask.map(n => min(255, max(0, Math.round(n * 224)))), 4, true));
  g.setAttribute('surface', new THREE.Uint8BufferAttribute(surface.map(n => Math.round(n * 255)), 4, true));
  g.setAttribute('flow', new THREE.Float32BufferAttribute(flow, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  const normal = g.attributes.normal, a = new THREE.Vector3(), b = new THREE.Vector3();
  for (let i = 0; i < seams.length; i += 2) {
    a.fromBufferAttribute(normal, seams[i]).add(b.fromBufferAttribute(normal, seams[i + 1])).normalize();
    normal.setXYZ(seams[i], a.x, a.y, a.z);
    normal.setXYZ(seams[i + 1], a.x, a.y, a.z);
  }
  // Blend the normals near overlapping joints along the gradient of
  // the rib cage, neck and hip. This prevents a hard circular seam in
  // side light, without welding vertices that need to move apart.
  const sections = [
    [.466, .162, .138, .16, .185],
    [.549, .229, .122, .131, .132],
    [.484, -.205, .131, .123, .15]
  ];
  for (const [first, last] of blends) for (let i = first; i < last; i++) {
    const [x, y, z] = a.fromBufferAttribute(g.attributes.position, i);
    const strength = unit((y - .34) / .117) * unit((.671 - y) / .09) * unit((Math.abs(z) - .021) * 13);
    if (!strength) continue;
    b.setScalar(0);
    for (const [cy, cz, rx, ry, rz] of sections) {
      const u = x / rx, v = (y - cy) / ry, w = (z - cz) / rz;
      const k = Math.exp(-3.7 * (u * u + v * v + w * w));
      b.x += k * u / rx; b.y += k * v / ry; b.z += k * w / rz;
    }
    a.fromBufferAttribute(normal, i).lerp(b.normalize(), .829 * strength).normalize();
    normal.setXYZ(i, a.x, a.y, a.z);
  }
  return g;
}
