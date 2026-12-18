// What the avatar creator puts on the player's head (avatar-looks.js): cat ears, a cap, a beanie, a headband with a
// bow, a small crown, round glasses or shades, and the ponytail and twin puffs the hair styles add. Each is built in
// code the first time it's worn (no textures), in the head bone's space (+Y up the head, +Z the face, its origin the
// head joint at 1.52 m: pedestrians.js), coloured per vertex. They share two plain vertex-coloured standard
// materials (cloth and gloss), whose program the town's other vertex-coloured standard materials already use, so
// none adds a shader. Changing the look only rewrites the colours of the pieces worn (setTints), never per frame.
// controllers.js gives each of the player's rigs one set and places it on the head every frame (place).
import * as THREE from 'three/webgpu';
import { headFit } from './avatar-shape.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const HEAD_Y = 1.52, HEAD_Z = -0.012; // the head joint in the bind pose
const CLOTH = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.82 });
const GLOSS = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.3, metalness: 0.55 });
CLOTH.name = 'AvatarCloth';
GLOSS.name = 'AvatarGloss';
export const ACCESSORY_MATERIALS = [CLOTH, GLOSS];

// Colour slots: the accent, the hair's, or a fixed colour of the piece's own
const SLOT = { ACCENT: 0, HAIR: 1, FIXED: 2 };
const tints = { accent: new THREE.Color(0x2a8a8a), hair: new THREE.Color(0x3a2a1a) };
const _c = new THREE.Color();

// One part of a piece: a geometry in the bind pose's metres (moved to the head joint's space here), its colour slot,
// its fixed colour and a per-vertex shade (ribs, strands) as a function of the vertex
function part(geo, slot, hex = 0xffffff, shade = null) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.deleteAttribute('uv');
  g.translate(0, -HEAD_Y, -HEAD_Z);
  const n = g.attributes.position.count;
  const shades = new Float32Array(n).fill(1);
  if (shade) {
    const p = g.attributes.position, v = new THREE.Vector3();
    for (let i = 0; i < n; i++) shades[i] = shade(v.fromBufferAttribute(p, i).add({ x: 0, y: HEAD_Y, z: HEAD_Z }));
  }
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  g.userData = { slots: new Uint8Array(n).fill(slot), fixed: new THREE.Color(hex), shades };
  return g;
}

// Parts into one geometry, keeping each vertex's slot, fixed colour and shade for setTints
function piece(parts) {
  const geo = mergeGeometries(parts);
  const n = geo.attributes.position.count;
  const slots = new Uint8Array(n), shades = new Float32Array(n), fixed = new Float32Array(n * 3);
  let at = 0;
  for (const p of parts) {
    const k = p.attributes.position.count;
    slots.set(p.userData.slots, at);
    shades.set(p.userData.shades, at);
    for (let i = 0; i < k; i++) p.userData.fixed.toArray(fixed, (at + i) * 3);
    at += k;
  }
  geo.userData = { slots, shades, fixed };
  geo.computeBoundingSphere();
  paint(geo);
  return geo;
}

function paint(geo) {
  const { slots, shades, fixed } = geo.userData, col = geo.attributes.color;
  for (let i = 0; i < slots.length; i++) {
    const s = slots[i];
    if (s === SLOT.FIXED) _c.fromArray(fixed, i * 3);
    else _c.copy(s === SLOT.ACCENT ? tints.accent : tints.hair);
    col.setXYZ(i, _c.r * shades[i], _c.g * shades[i], _c.b * shades[i]);
  }
  col.needsUpdate = true;
}

// A tube through `points` (bind metres), `radius(t, angle)` thick along it, flattened across by `flat` (1 round)
function loft(points, radius, { segments = 24, radial = 10, flat = 1, closed = false, capped = true } = {}) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), closed);
  const frames = curve.computeFrenetFrames(segments, closed);
  const pos = [], index = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments, c = curve.getPointAt(t);
    const N = frames.normals[i], B = frames.binormals[i];
    for (let j = 0; j < radial; j++) {
      const a = (j / radial) * Math.PI * 2, r = radius(t, a);
      pos.push(c.x + r * (Math.cos(a) * N.x + flat * Math.sin(a) * B.x),
        c.y + r * (Math.cos(a) * N.y + flat * Math.sin(a) * B.y),
        c.z + r * (Math.cos(a) * N.z + flat * Math.sin(a) * B.z));
    }
  }
  for (let i = 0; i < segments; i++) for (let j = 0; j < radial; j++) {
    const a = i * radial + j, b = i * radial + (j + 1) % radial;
    // The increasing angle points along the binormal at zero. Cross it with
    // the tangent in that order to get the outward normal.
    index.push(a, b, a + radial, b, b + radial, a + radial);
  }
  if (capped && !closed) for (const [ring, flip] of [[0, true], [segments, false]]) {
    const c = curve.getPointAt(ring / segments), at = pos.length / 3;
    pos.push(c.x, c.y, c.z);
    for (let j = 0; j < radial; j++) {
      const a = ring * radial + j, b = ring * radial + (j + 1) % radial;
      if (flip) index.push(at, b, a); else index.push(at, a, b);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return geo;
}

// Around the head over the top, ear to ear: an arc of radius r about (0, cy, cz), tipped `tip` towards the face
function arc(r, cy, cz, from, to, tip = 0, n = 20, ry = 1) {
  const out = [];
  for (let i = 0; i <= n; i++) {
    const a = from + (to - from) * (i / n);
    out.push([Math.sin(a) * r, cy + Math.cos(a) * r * ry, cz + Math.cos(a) * r * Math.sin(tip)]);
  }
  return out;
}

// Sew the bottom edge back into the scalp, then follow the skull up to the crown.
// Each row is [height, half width, half depth, centre Z, rise at the forehead, shade]
// in bind millimetres. Keeping the folded edge and outside in one surface closes
// the silhouette even when looking up under the hat or wearing it over a bald head.
function hatShell(rows, knit = false) {
  const n = knit ? 144 : 96, pos = [], index = [], tones = [];
  for (const [y, w, d, z, rise, shade = 1] of rows) {
    const start = pos.length / 3;
    for (let j = 0; j < n; ++j) {
      const a = 2 * Math.PI * j / n, front = Math.cos(a);
      // Fine ribs for wool, six pressed seams for woven fabric. Fade the
      // grooves where the panels draw together under the button.
      const groove = knit ? (j % 2) : (j % (n / 6) === 0 ? 1 : 0);
      const indent = groove * Math.min(1, w / 42);
      const radius = 1 - indent * (knit ? .006 : .009);
      pos.push(.001 * w * Math.sin(a) * radius, .001 * (y + rise * front), .001 * (z + d * front * radius));
      tones.push(shade * (1 - indent * (knit ? .23 : .31)));
      if (start) {
        const i = start + j, next = start + (j + 1) % n;
        index.push(i - n, next - n, i, i, next - n, next);
      }
    }
  }
  const last = pos.length / 3 - n;
  for (let i = 2; i < n; i++) index.push(last, last + i - 1, last + i);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  const shell = part(g, SLOT.ACCENT);
  for (let i = 0; i < index.length; ++i) shell.userData.shades[i] = tones[index[i]];
  return shell;
}

// A short curved baseball bill. Width and length are independent so the tip
// can round off without the sides flaring past the temples. The back edge
// sinks into the crown. Bevel the exposed edge and darken the underside.
function capBill() {
  const pos = [], index = [], n = 40;
  const rows = [[0, 0], [.6, 0], [.96, 0], [.995, -.3], [1, -1], [1, -3.1], [.992, -4], [.96, -4.2], [.6, -4.2], [0, -4.2]];
  for (const [t, drop] of rows) {
    const start = pos.length / 3;
    for (let j = 0; j <= n; ++j) {
      const a = Math.PI * (j / n - .5), u = Math.sin(a);
      const rear = 77 - 45 * u ** 2, tip = 97 + 60 * Math.cos(a);
      const z = rear + t * (tip - rear);
      const x = u * (77 + 2.5 * Math.sin(Math.PI * t));
      const y = 1666 - 10 * u ** 2 - .125 * (z - 83) + drop;
      pos.push(x * .001, y * .001, z * .001);
      if (start && j) {
        const b = start + j, a = b - n - 1;
        index.push(a - 1, b - 1, a, a, b - 1, b);
      }
    }
  }
  // Separate side edges keep the flat top and bottom normals intact.
  for (const side of [0, n]) {
    const start = pos.length / 3;
    for (let i = 0; i < rows.length; ++i) {
      const k = 3 * (side + i * (n + 1));
      pos.push(pos[k], pos[k + 1], pos[k + 2]);
    }
    for (let i = 0; i < rows.length / 2 - 1; ++i) {
      const a = start + i, b = start + rows.length - 1 - i;
      if (side) index.push(a, a + 1, b, b, a + 1, b - 1);
      else index.push(a, b, a + 1, b, b - 1, a + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return part(g, SLOT.ACCENT, 0, v => v.y < 1.664 - .010 * (v.x / .078) ** 2 - .125 * (v.z - .083) ? .55 : .94);
}

const BUILD = {
  catEars() {
    // above the hair's shell at its fullest (2 cm out from the head), so long full hair doesn't bury them
    const band = loft(arc(0.114, 1.64, -0.012, -1.42, 1.42, 0.12, 20, 1.12), () => 0.0052, { segments: 36, radial: 8, flat: 0.55 });
    const parts = [part(band, SLOT.FIXED, 0x262224)];
    for (const side of [-1, 1]) {
      const a = side * 0.62, x = Math.sin(a) * 0.118, y = 1.64 + Math.cos(a) * 0.118 * 1.12;
      // a flattened three-sided pyramid, tipped out from the head, and its pink inner wedge just in front
      const ear = new THREE.ConeGeometry(0.036, 0.07, 3, 1);
      ear.rotateY(Math.PI / 6);
      ear.scale(1, 1, 0.42);
      ear.rotateZ(-a * 0.95);
      ear.translate(x * 1.02, y + 0.02, 0.0);
      const inner = new THREE.ConeGeometry(0.023, 0.046, 3, 1);
      inner.rotateY(Math.PI / 6);
      inner.scale(1, 1, 0.3);
      inner.rotateZ(-a * 0.95);
      inner.translate(x * 1.02 - Math.sin(a) * 0.004, y + 0.015, 0.0095);
      parts.push(part(ear, SLOT.FIXED, 0x262224), part(inner, SLOT.FIXED, 0xeda3b5));
    }
    return { geo: piece(parts), mat: CLOTH };
  },
  cap() {
    const crown = hatShell([
      [1649, 76, 85, -12, 12, .34], [1647, 92, 104, -14, 13, .48],
      [1648, 95, 107, -14, 13, .72], [1650, 95.5, 107.5, -14, 13, 1.05],
      [1654, 95.5, 108, -14, 13, .94], [1655, 95, 107.5, -14, 13, .68],
      [1657, 95.4, 108, -14, 13], [1681, 95, 109, -14, 12],
      [1704, 92, 108, -15, 8], [1722, 84, 100, -15, 5],
      [1737, 73, 86, -15, 3], [1749, 56, 65, -15, 1],
      [1758, 37, 43, -15, 0], [1763, 17, 19, -14, 0], [1764, 6, 7, -14, 0]
    ]);
    const button = new THREE.SphereGeometry(.008, 16, 8).scale(1, .51, 1).translate(0, 1.764, -.014);
    return { geo: piece([crown, capBill(), part(button, SLOT.ACCENT)]), mat: CLOTH };
  },
  beanie() {
    // The rolled cuff dips behind the ears. A softer crown gathers toward
    // the back, with a narrow shadow just above the fold.
    const wool = hatShell([
      [1638, 73, 80, -11, 20, .34], [1634, 93, 103, -13, 22, .55],
      [1635, 98, 108, -13, 22, .84], [1639, 100, 111, -13, 22, 1.05],
      [1651, 101, 114, -14, 21, 1.06], [1668, 101, 115, -14, 19, 1.07],
      [1672, 100, 114, -14, 19, 1.1], [1674, 97, 111, -14, 19, .98],
      [1673, 95, 109, -14, 19, .48], [1678, 95, 109, -14, 18, .88],
      [1696, 94, 107, -15, 15], [1717, 86, 99, -16, 10],
      [1735, 75, 85, -19, 8], [1749, 63, 69, -21, 6],
      [1760, 48, 51, -24, 4], [1768, 31, 34, -28, 3],
      [1772, 16, 17, -31, 1], [1773, 3, 3, -32, 0]
    ], true);
    return { geo: piece([wool]), mat: CLOTH };
  },
  headband() {
    // Follow the skull from behind one ear to the other, turning both ends inward.
    const half = [[0, 1.758, .011], [.031, 1.753, .01], [.061, 1.737, .007], [.083, 1.709, .003],
      [.093, 1.677, -.004], [.093, 1.646, -.01], [.087, 1.626, -.018]];
    const band = loft([...half.slice(1).reverse().map(([x, y, z]) => [-x, y, z]), ...half],
      t => .0085 - .003 * (2 * t - 1) ** 6, { segments: 48, radial: 12, flat: .55 });
    // a bow at the top of the head, centred: two loops and the knot between
    const top = [0, 1.763, .011];
    const loops = [-1, 1].map((side) => loft([
      top, [side * 0.022, top[1] + 0.014, top[2] + 0.004], [side * 0.042, top[1] + 0.006, top[2] + 0.002],
      [side * 0.036, top[1] - 0.008, top[2]], [side * 0.012, top[1] - 0.002, top[2] + 0.002], top
    ], (t) => 0.006 + 0.004 * Math.sin(t * Math.PI), { segments: 20, radial: 8, flat: 0.45, capped: false }));
    const knot = new THREE.SphereGeometry(0.0085, 10, 8);
    knot.scale(1, 0.85, 0.7);
    knot.translate(...top);
    return { geo: piece([part(band, SLOT.ACCENT), ...loops.map((l) => part(l, SLOT.ACCENT, 0, () => 0.95)), part(knot, SLOT.ACCENT, 0, () => 0.8)]), mat: CLOTH };
  },
  crown() {
    // a small gold band set on the crown of the head, three points, a stone at the front in the accent
    const tilt = (g) => { g.rotateX(-0.12); g.translate(0, 1.752, -0.022); return g; };
    const band = tilt(new THREE.CylinderGeometry(0.052, 0.049, 0.022, 32, 1, true));
    const inner = tilt(new THREE.CylinderGeometry(0.0495, 0.0465, 0.022, 32, 1, true).scale(-1, 1, 1));
    const parts = [part(band, SLOT.FIXED, 0xd4a93c), part(inner, SLOT.FIXED, 0xa07a22)];
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI * 2;
      const spike = new THREE.ConeGeometry(0.014, 0.028, 4, 1);
      spike.scale(1, 1, 0.45);
      spike.rotateY(-a);
      spike.translate(Math.sin(a) * 0.051, 0.025, Math.cos(a) * 0.051);
      const ball = new THREE.SphereGeometry(0.004, 8, 6).translate(Math.sin(a) * 0.051, 0.04, Math.cos(a) * 0.051);
      parts.push(part(tilt(spike), SLOT.FIXED, 0xe0b748), part(tilt(ball), SLOT.FIXED, 0xf0d070));
    }
    const stone = new THREE.SphereGeometry(0.0055, 10, 6).scale(1, 1, 0.5).translate(0, 0, 0.052);
    parts.push(part(tilt(stone), SLOT.ACCENT));
    return { geo: piece(parts), mat: GLOSS };
  },
  round() {
    return { geo: piece(glasses(false)), mat: GLOSS };
  },
  frames() {
    return { geo: piece(glasses(false, true)), mat: CLOTH };
  },
  bun() {
    const coil = new THREE.SphereGeometry(.043, 48, 26);
    const pos = coil.attributes.position;
    for (let i = 0; i < pos.count; ++i) {
      const a = Math.atan2(pos.getY(i), pos.getX(i)), z = pos.getZ(i);
      const radius = Math.hypot(pos.getX(i), pos.getY(i)) / .043;
      const d = .96 + .075 * radius * Math.sin(a * 8 + 94 * z) - .2 * (1 - radius) ** 3;
      pos.setXYZ(i, pos.getX(i) * d * 1.16, 1.749 + pos.getY(i) * d, -.081 + pos.getZ(i) * d);
    }
    coil.computeVertexNormals();
    const tie = new THREE.TorusGeometry(.027, .004, 6, 22).rotateX(.65).translate(0, 1.722, -.071);
    return { geo: piece([part(coil, SLOT.HAIR, 0, v => {
        const a = Math.atan2(v.y - 1.749, v.x / 1.16), z = v.z + .081;
        return .81 + .25 * Math.sin(8 * a + 94 * z) + .09 * Math.sin(19 * a + 142 * z);
      }),
      part(tie, SLOT.FIXED, 0x211d21)]), mat: CLOTH };
  },
  shades() {
    return { geo: piece(glasses(true)), mat: GLOSS };
  },
  ponytail() {
    // gathered at the back of the head, through a dark tie, falling to between the shoulder blades
    const tail = loft([[0, 1.655, -0.112], [0, 1.64, -0.135], [0, 1.585, -0.15], [0, 1.52, -0.152], [0, 1.46, -0.142]],
      (t, a) => {
        const r = .018 + .014 * Math.sin(Math.min(1, t * 1.6) * Math.PI * .8) - .024 * t ** 4;
        return r * (1 + (.035 + .085 * t) * Math.sin(7 * a + 3 * t) + .046 * Math.cos(4 * a + 5 * t));
      }, { segments: 26, radial: 32 });
    const tie = new THREE.TorusGeometry(0.0175, 0.0045, 6, 14);
    tie.rotateX(Math.PI / 2 - 0.5);
    tie.translate(0, 1.651, -0.118);
    const strands = v => {
      const a = Math.atan2(v.x, v.z + .15);
      return .81 + .21 * Math.sin(a * 7 + 19 * v.y) + .09 * Math.sin(a * 13 + 37 * v.y);
    };
    return { geo: piece([part(tail, SLOT.HAIR, 0, strands), part(tie, SLOT.FIXED, 0x1e1c1c)]), mat: CLOTH };
  },
  puffs() {
    // two round puffs high on the sides of the head, lumpy with curls
    const parts = [];
    for (const side of [-1, 1]) {
      const puff = new THREE.SphereGeometry(0.047, 32, 22);
      const p = puff.attributes.position, v = new THREE.Vector3();
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i);
        const k = 1 + .11 * Math.sin(v.x * 254) * Math.sin(v.y * 220 + 1) * Math.sin(v.z * 255 + 2)
          + .05 * Math.sin(v.x * 470 + v.y * 310) * Math.cos(v.y * 440 + v.z * 320);
        p.setXYZ(i, side * 0.074 + v.x * k, 1.72 + v.y * k * 0.94, -0.025 + v.z * k);
      }
      puff.computeVertexNormals();
      parts.push(part(puff, SLOT.HAIR, 0, (q) => .79 + .27 * Math.sin(q.x * 302 + q.y * 280) * Math.cos(q.z * 248 - q.y * 169)));
    }
    return { geo: piece(parts), mat: CLOTH };
  }
};

// Glasses at the eyes (portrait.js: their line at about 1.627 m, the bridge of the nose about 95 mm ahead of the
// head's axis): round wire frames, or shades with dark lenses, and their arms back to the ears
function glasses(shades, square = false) {
  const y = 1.627, z = 0.097, ex = 0.032;
  const frame = shades || square ? 0x18191b : 0x3a2a20;
  const parts = [];
  for (const side of [-1, 1]) {
    const cx = side * ex, rim = square ? .024 : shades ? 0.024 : 0.021;
    const curve = v => Math.sign(v) * Math.pow(Math.abs(v), .54);
    const ring = square ? loft(Array.from({length: 32}, (_, i) => {
      const a = Math.PI * i / 16;
      return [rim * curve(Math.cos(a)), .016 * curve(Math.sin(a)), 0];
    }), t => .002 + .00065 * Math.sin(t * Math.PI * 2), { closed: true, capped: false, segments: 36, radial: 7 })
      : new THREE.TorusGeometry(rim, shades ? .0028 : .00135, 6, 36);
    if (shades) ring.scale(1.1, 0.86, 1);
    ring.rotateY(side * 0.12);
    ring.translate(cx, y, z - 0.002);
    parts.push(part(ring, SLOT.FIXED, frame));
    if (shades) {
      const lens = new THREE.CircleGeometry(rim, 24);
      lens.scale(1.1, 0.86, 1);
      lens.rotateY(side * 0.12);
      lens.translate(cx, y, z - 0.0015);
      const back = lens.clone().scale(-1, 1, 1);
      back.translate(2 * cx, 0, -0.001);
      parts.push(part(lens, SLOT.FIXED, 0x0e1114), part(back, SLOT.FIXED, 0x0e1114));
    }
    // the arm, from the frame's outer edge back over the ear
    const arm = loft([[side * (ex + rim * (shades ? 1.08 : 1)), y + 0.002, z - 0.006], [side * 0.08, y + 0.004, 0.06],
      [side * .088, y + .004, -.002], [side * .083, y - .008, -.027]], () => .0016, { segments: 16, radial: 7 });
    parts.push(part(arm, SLOT.FIXED, frame));
  }
  // Join the two inner rims at their actual width, leaving the lenses clear.
  const inner = square ? .0084 : shades ? .0063 : .0116;
  const bridge = loft([[-inner, y + .004, z + .001], [0, y + .008, z + .004], [inner, y + .004, z + .001]],
    t => (shades ? .0022 : square ? .0019 : .00135) * (1 - .22 * Math.sin(t * Math.PI)), { segments: 12, radial: 8 });
  parts.push(part(bridge, SLOT.FIXED, frame));
  return parts;
}

const cache = new Map();
function pieceOf(id) {
  if (!id || id === 'none' || !BUILD[id]) return null;
  if (!cache.has(id)) cache.set(id, BUILD[id]());
  return cache.get(id);
}

// The colours the worn pieces take (a resolved look's accent and hair), rewritten into the pieces already built
const silver = new THREE.Color(0xcecbc4);
let latestAccent, latestHair, latestGray;
export function setTints(accent, hair, gray = 0) {
  if (latestAccent === accent && latestHair === hair && latestGray === gray) return;
  latestAccent = accent;
  latestHair = hair;
  latestGray = gray;
  tints.accent.setHex(accent);
  tints.hair.setHex(hair).lerp(silver, (gray * .01) ** 1.6);
  for (const { geo } of cache.values()) paint(geo);
}

const KINDS = ['headwear', 'hair', 'eyes'];
// One rig's set: what it wears as headwear, the hair's add-on and the glasses. Each piece gets a mesh of its own the
// first time it's worn, kept after: a mesh drawn once stays tied to the geometry it was first drawn with, so swapping
// one mesh's geometry would leave the new piece undrawn. Nothing worn is a bare stand-in, never drawn.
export function makeAccessories(scene, who, run) {
  for (const old of scene.children.filter((c) => c.name.startsWith(`PlayerAvatar-${who}-`) && c.userData.run !== run)) scene.remove(old);
  const set = { scene, who, run, meshes: {}, worn: { headwear: null, hair: null, eyes: null }, flat: 0 };
  for (const kind of KINDS) set[kind] = set.none = set.none || new THREE.Object3D();
  set.none.visible = false;
  return set;
}

function meshOf(set, kind, id) {
  let m = set.meshes[id];
  if (m) return m;
  const p = pieceOf(id);
  m = set.meshes[id] = new THREE.Mesh(p.geo, p.mat);
  m.name = `PlayerAvatar-${set.who}-${id}`;
  m.userData.run = set.run;
  m.visible = false;
  m.castShadow = kind !== 'eyes';
  m.matrixAutoUpdate = false;
  m.frustumCulled = false;
  set.scene.add(m);
  return m;
}

// Dress a set in a resolved look's pieces (avatar-looks.js resolveLook: headwear, hairAddOn, eyewear)
export function wear(set, look) {
  set.fit = look.look ? headFit(look) : 1;
  set.flat = look.flat || 0; // the hair under the headwear is pressed down this much (pedestrians.js style.w)
  for (const [kind, id] of [['headwear', look.headwear], ['hair', look.hairAddOn], ['eyes', look.eyewear]]) {
    const m = pieceOf(id) ? meshOf(set, kind, id) : set.none;
    if (set[kind] !== m) set[kind].visible = false;
    set[kind] = m;
    set.worn[kind] = m === set.none ? null : id;
  }
}

const _q = new THREE.Quaternion();
const _t = new THREE.Vector3();
const HEAD = 2 * 8; // the head bone's place in a rig's pose (pedestrians.js BONE.HEAD)
// Place a set on the rig's head as it was last posed, or hide it. `hat` false hides the headwear and the hair's
// add-on (under a helmet), `on` false all of it (the rig hidden, or the view from inside the head).
export function place(set, rig, on, hat = true) {
  const a = rig.pose, shown = Boolean(on && a && a[HEAD + 7] > 0);
  let posed = false;
  for (const kind of KINDS) {
    const m = set[kind];
    const tucked = kind === 'hair' && set.flat === 1 && (set.worn.hair !== 'ponytail' || set.worn.headwear === 'beanie');
    m.visible = shown && !!set.worn[kind] && !tucked && (kind === 'eyes' || hat);
    if (!m.visible) continue;
    if (!posed) {
      posed = true;
      _q.set(a[HEAD], a[HEAD + 1], a[HEAD + 2], a[HEAD + 3]);
    }
    const s = a[HEAD + 7];
    // Use the very same transform as the editable skull, including age and frame.
    m.quaternion.copy(_q);
    m.position.copy(rig.bind[2]).applyQuaternion(_q).multiplyScalar(s).add(_t.set(a[HEAD + 4], a[HEAD + 5], a[HEAD + 6]));
    m.scale.setScalar(s * set.fit);
    m.updateMatrix();
    m.updateMatrixWorld(true);
  }
}

export function hideAccessories(set) {
  for (const kind of KINDS) set[kind].visible = false;
}
