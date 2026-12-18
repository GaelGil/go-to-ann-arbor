// The detailed head is generated once. Keep the eyes, lips, nostrils and
// sockets in the same bind coordinates for the rig and for the paint below.
// Measurements here are in millimetres, +Z forward, Y from the ground.
import * as THREE from 'three/webgpu';
import { abs, float, mix, smoothstep, step, texture, vec2, vec3 } from 'three/tsl';
import { surfaceGrain, surfaceTile } from './surface-tile.js';

const g = (x) => Math.exp(-x * x);
const spot = (x, y, w, h) => g(x / w) * g(y / h);
const sat = (u) => Math.min(1, Math.max(0, u));

// Rings are denser across the face. Follow the orbit round the eyeball,
// then in under the cheek and under the jaw to meet the neck.
const elevations = [1752, 1738, 1712, 1682, 1661, 1651, 1643, 1636, 1631, 1626, 1621,
  1614, 1605, 1595, 1587, 1582, 1578, 1574, 1569, 1561, 1556, 1551, 1547, 1543,
  1538, 1531, 1521, 1511, 1504, 1497];
const arc = [0, .066, .132, .20, .28, .38, .47, .57, .68, .81, .97, 1.17, 1.41,
  1.67, 1.94, 2.23, 2.53, 2.83];
const mirror = half => [...half, Math.PI, ...half.slice(1).reverse().map(a => -a)];
const full = mirror(arc);
const simple = mirror([0, .17, .38, .60, .83, 1.09, 1.45, 1.86, 2.30, 2.74]);
const middle = [1752, 1712, 1682, 1651, 1636, 1626, 1605, 1587, 1574, 1551, 1531, 1511, 1497];

function shape(profile, y, female, angles, personal = false) {
  const [h, rx, rz, back, center] = profile;
  return angles.map(a => {
    const c = Math.cos(a), s = Math.sin(a);
    // A flatter plane across the mandible, the rami rising to the ears.
    const angle = spot(Math.abs(a) - 1.09, y - 1542, .43, 24);
    const jaw = smoothUnderJaw(y, c);
    const X = -rx * s * 1000 - s * angle * (personal ? 1.3 : female ? 2 : 6);
    const Y = h * 1000 + (personal
      ? Math.max(0, 1558 - y) * (.035 + .49 * sat((1 - c) / 1.3))
      : jaw * (female ? .84 : 1));
    let Z = (center + c * (c > 0 ? rz : back)) * 1000;
    if (c > 0) {
      const x = Math.abs(X) / (female ? .94 : 1);
      const scale = sat(c * 4);
      const orbit = -8.5 * spot(x - 32, y - 1631, 21, 12)
        + 5.8 * spot(x - 32, y - 1627, 12, 5)
        + (female ? 3.1 : 5) * spot(x - 30, y - 1645, 23, 8);
      const cheek = 7 * spot(x - 45, y - 1606, 23, 19)
        - 2.2 * spot(x - 46, y - 1568, 16, 19);
      const nose = 12 * spot(x, y - 1607, 10.5, 27)
        + 14 * spot(x, y - 1585, 11, 10.5)
        + 8.2 * spot(x - 12, y - 1581, 5.9, 6.5)
        - 2 * spot(x - 7, y - 1577, 3.6, 3.5);
      const lips = 3.2 * spot(x, y - 1553, 29, 17)
        + 3.8 * spot(x - 5, y - 1556, 13, 3.8)
        + 4.3 * spot(x, y - 1546, 15, 4.4)
        - 1.7 * spot(x, y - 1537, 16, 4.5);
      const chin = (female ? 5 : 8.5) * spot(x, y - 1518, 23, 13);
      Z += scale * (orbit + cheek + nose * (female ? .84 : 1) + lips + chin);
    }
    return new THREE.Vector3(X * .001, Y * .001, Z * .001);
  });
}

// Interpolate independently of the body shape. A rounder jaw, a shorter
// bridge, wider eye spacing and a slightly higher mouth move the ink as
// well, because material coordinates are taken before the morph.
function variant(p) {
  const y = p.y * 1000, x = Math.abs(p.x) * 1000;
  const front = sat((p.z - .015) * 20);
  const nose = front * spot(x, y - 1593, 15, 28);
  const jaw = g((y - 1543) / 52);
  return new THREE.Vector3(p.x * (1 + .14 * jaw + .066 * g((y - 1628) / 19) + .32 * nose),
    p.y + .008 * g((y - 1516) / 48) + .003 * nose,
    p.z - .008 * nose + front * (.004 * g((y - 1567) / 19) - .004 * jaw));
}

function smoothUnderJaw(y, c) {
  return Math.max(0, 1550 - y) * (.04 + .70 * sat((.87 - c) / .78) ** 1.7);
}

// The tragus and outer rim have real silhouettes even in profile.
// Turn each loft out from the side of the head. The canal at (+/-93,
// 1603, -16) is also where controllers.js seats the player's earbuds.
function ear(side, rx, ry, depth, female) {
  const out = [];
  for (let j = 0; j < 12; j++) {
    const a = -side * j * Math.PI / 6;
    const u = Math.cos(a), v = Math.sin(a);
    const z = rx * u * (1 + .12 * v) - ry * .17 * v;
    out.push(new THREE.Vector3(
      side * (depth - z * .33 - (female ? 4 : 0)),
      1606 + v * ry, -16 + z
    ).multiplyScalar(.001));
  }
  return out;
}

const denser = rows => rows.flatMap((p, i) => i ? [(p + rows[i-1]) * .5, p] : [p]);
const playerArcs = mirror(denser(arc)), playerRows = denser(elevations);

// Interpolate the player silhouette through the profile samples so adding
// more rings at portrait distances also takes out the horizontal facets.
export function roundHead(table, y) {
  if (y >= table[0][0]) return table[0];
  const i = table.findLastIndex(row => row[0] >= y);
  if (i >= table.length - 1) return table[i];
  const a = table[Math.max(0, i-1)], b = table[i], c = table[i+1], d = table[Math.min(table.length-1, i+2)];
  const span = b[0] - c[0], t = (b[0] - y) / span;
  return b.map((v, k) => {
    const u = (c[k] - a[k]) * span / (a[0] - c[0]);
    const w = (d[k] - b[k]) * span / (b[0] - d[0]);
    return v + t * ((c[k] - v) * t * (3 - 2 * t) + (1 - t) * ((1 - t) * u - t * w));
  });
}

export function sculptHead(builder, part, bone, head, section, close, personal = false) {
  const skin = [bone, bone, 0];
  const angles = personal ? playerArcs : close ? full : simple;
  const rows = (personal ? playerRows : close ? elevations : middle).map(y => {
    const m = (personal ? roundHead : section)(head.m, y / 1000);
    const i = Math.min(head.m.length - 2, head.m.findLastIndex(s => s[0] >= y / 1000));
    const t = (head.m[i][0] - m[0]) / (head.m[i][0] - head.m[i + 1][0]);
    const f = section(head.f, head.f[i][0] * (1 - t) + head.f[i + 1][0] * t);
    const pts = shape(m, y, false, angles, personal);
    return { pts, ptsF: shape(f, y, true, angles), ptsH: pts.map(variant), skin };
  });
  if (personal) {
    // Round the underside of the chin into the jaw. Leave the denser landmarks
    // around the eyes, lips and nose at their exact texture coordinates.
    for (let pass = 0; pass < 4; ++pass) {
      const original = rows.map(r => r.pts);
      for (let j = 1; j < rows.length; j++) {
        const pts = original[j], n = pts.length;
        rows[j].pts = pts.map((p, i) => {
          const t = sat((1.573 - p.y) * 36) * (.74 - sat((p.z - .05) * 36) * .54);
          if (!t) return p;
          const mean = new THREE.Vector3().add(pts[(i+n-1)%n]).add(pts[(i+1)%n]).add(original[j-1][i])
            .add((original[j+1] || pts)[i]).multiplyScalar(.25);
          return p.clone().lerp(mean, t);
        });
      }
    }
  }
  builder.loft(rows, part, { capStart: true, capEnd: true });
  if (!close) return;
  for (const side of [-1, 1]) {
    const earRows = [[9, 19, 69], [15, 30, 85], [13, 28, 94], [10, 24, 95],
      [8, 20, 89], [5, 14, 91], [3, 9, 86]].map(([r, h, d]) => ({
      pts: ear(side, r, h, d, false), ptsF: ear(side, r, h, d, true), skin
    }));
    builder.loft(earRows, part, { capEnd: true });
  }
}

// Two halves of one small atlas, eyes shut / eyes open. R attenuates
// the actor's skin tone, G warms the lips, nose, ears and cheeks,
// B grows hair in the brows and along the jaw, A lights the eye.
// Build once, with matching mip levels through a blink. No face photos.
let atlas;
function features() {
  if (atlas) return atlas;
  const size = 256;
  const bytes = new Uint8ClampedArray(size * size * 4);
  const { rand, noise } = surfaceGrain(1171);
  const edge = (t, w) => sat(.5 - t / w);
  for (let j = 0; j < size; j++) {
    const y = j + 1490.5;
    for (let i = 0; i < size; i++) {
      const x = Math.abs(i - 127.5), u = x - 31.5;
      const fleck = rand() - .5;
      const grain = noise(x / 128, j / 256, 32, 64) - .5;
      const near = (cx, cy, w, h) => spot(x - cx, y - cy, w, h);
      let r = .982 + fleck * .060 + grain * .084;
      let red = .30 * near(45, 1596, 22, 20) + .22 * near(4, 1584, 12, 11);
      let hair = 0, eye = 0;
      // Temples, hollow below the zygomatic arch, nasolabial fold.
      r -= .18 * near(69, 1636, 13, 41) + .18 * near(46, 1560, 19, 27)
        + .17 * near(18 + (1573 - y) * .48, 1563, 2.7, 15);
      r += .09 * near(40, 1608, 21, 9) + .055 * near(14, 1661, 27, 13);
      if (y > 1598 && y < 1668) {
        const v = y - 1627 - u * .065;
        const arch = 1 - u * u / 185;
        const top = arch * (4.55 - u * .07);
        const bot = -3.72 * arch;
        const open = i >= 128;
        const lid = open ? top : bot;
        r -= .47 * near(30, 1633, 23, 11) + .25 * near(30, 1619, 19, 5.4);
        r += .12 * near(28, 1640, 15, 4);
        if (arch > -.34) {
          const end = sat(1 + arch * 3);
          const shape = open ? edge(Math.max(v - top, bot - v), 1.05) * sat(arch * 12) : 0;
          const iris = Math.hypot(u + .35, v - .9);
          // Slightly blue sclera in shade, limbal ring, iris, pupil,
          // catchlight. These are reflectances, lit by the same sky as the face.
          let light = .233 - .12 * g((top - v) / 3.5) - .098 * (1 - arch);
          const pigment = .031 + fleck * .024 - .019 * g((iris - 5.25) / .75);
          light += (pigment - light) * edge(iris - 5.85, .95);
          light *= 1 - .95 * edge(iris - 2.8, .9);
          light += .45 * spot(u + 1.9, v - 2.1, .89, .85);
          eye = light * shape;
          r *= 1 - shape;
          r *= 1 - .39 * end * g((v - top - 3.2) / .95);
          r *= 1 - .49 * end * g((v - bot + .65) / 1.05);
          hair = .89 * end * g((v - lid - .25) / 1.33);
        }
        const brow = 1641.5 + 4.6 * g((u - 5) / 15) - .0035 * u * u;
        const width = 3.6 - .071 * u + fleck * 1.2;
        const line = g((y + grain * 1.75 - brow) / width) * sat((22.5 - Math.abs(u - 1.7)) * .17);
        hair = Math.max(hair, line * (.88 + fleck * .27));
      }
      if (y < 1612) {
        // Nose shadow with separated alae, columella and nostrils.
        r -= .29 * near(7, 1576, 12, 4) + .14 * near(13, 1594, 6, 18);
        r += .16 * near(0, 1587, 7, 5) + .15 * near(0, 1578, 3, 4);
        r *= 1 - .89 * near(8, 1577 + (x - 8) * .27, 3.8, 1.85);
        r -= .12 * near(0, 1567, 2.3, 5);
        // Cupid's bow and a subtle turn at the corners of the mouth.
        const a = sat(1 - (x / 23) ** 2);
        const line = 1550.5 + 1 * g((x - 7) / 7) + 3.2 * (1 - a);
        const lower = (line - y) / (a * 7.4 + .1);
        const upper = (y - line) / (a * (4.5 + 1.7 * g((x - 5) / 4)) + .1);
        const lip = sat((1.2 - Math.max(upper, lower)) * 2.7) * sat(a * 8);
        red += lip * .94;
        r *= 1 - lip * (.22 + .25 * sat(upper * 6));
        r *= 1 - .75 * g((y - line) / 1.4) * sat(a * 12);
        r += .21 * near(6, 1547, 10, 1.25);
        r -= .32 * near(2, 1539, 15, 4) + .37 * near(22, 1553, 3.2, 2.3);
        const stubble = sat((1543 + .74 * x - y + grain * 4) * .077)
          + .88 * near(12, 1563 - x * .12, 14, 5) + .55 * near(1, 1537, 10, 6);
        hair = sat(stubble) * (1 - lip) * (.58 + fleck * .29 + grain * .24);
      }
      const p = 4 * (j * size + i);
      bytes[p] = r * 185;
      bytes[p + 1] = red * 255;
      bytes[p + 2] = hair * 255;
      bytes[p + 3] = eye * 255;
    }
  }
  atlas = surfaceTile('Eyes, lips and skin', new Uint8Array(bytes.buffer), size);
  atlas.wrapS = atlas.wrapT = THREE.ClampToEdgeWrapping;
  return atlas;
}

export function portrait(q, skin, hair, traits, dx, dy, smile = float(0)) {
  const u = abs(q.x).mul(mix(1, -1, traits.z));
  // Lift the corners and spread the existing lip ink. Keep the eyes,
  // nose and beard stationary, including on a mirrored blink.
  const cheek = smile.mul(smoothstep(.006, .026, abs(q.x))).mul(smoothstep(.008, .026, abs(q.y.sub(1.553))).oneMinus());
  const uv = vec2(u.mul(cheek.mul(-.13).add(1)).add(.128), q.y.sub(1.49).sub(cheek.mul(.0062))).div(.256);
  const ink = texture(features(), uv).grad(dx.div(.256), dy.div(.256)).toVar();
  const front = smoothstep(.02, .057, q.z);
  const beard = mix(traits.x, float(1), step(1.613, q.y));
  const warm = vec3(.09, -.44, -.32).mul(ink.g).add(1);
  const tint = mix(vec3(1, .85, .73), vec3(.82, .93, 1), traits.y);
  const eye = tint.mul(ink.a).mul(smoothstep(.04, .47, skin.r).mul(.41).add(.55));
  const lit = skin.mul(warm).mul(ink.r.mul(255 / 185)).add(eye);
  // (a beard of more than 1, the avatar creator's: the jaw's stubble filled in to a full beard)
  const face = mix(lit, hair.mul(.65), ink.b.mul(beard).min(1));
  const ear = smoothstep(.082, .09, abs(q.x)).mul(smoothstep(1.633, 1.647, q.y).oneMinus());
  const neck = mix(skin, skin.mul(vec3(.88, .60, .54)), ear);
  return mix(neck, face, front);
}
