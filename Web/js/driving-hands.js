// The driver's hand, modelled around a 40 mm grip. +X runs along the
// rim toward the right index finger, +Y to the wrist, +Z over the
// knuckles. Mirror X for the left hand. Profiles below are in mm.
import * as THREE from 'three/webgpu';

const tau = 2 * Math.PI;
const clamp = x => Math.max(0, Math.min(1, x));
const oval = a => Math.sign(a) * Math.abs(a) ** .78;

// Build two shapes on the same connected surface. A loop cut into the
// ball of the palm grows into the thumb. The last palm ring splits into
// four loops at the webs between the fingers.
function model(open, flat = false) {
  const xyz = [], index = [], finish = [];
  function point(x, y, z, warmth = 0, nail = 0, occlusion = 0) {
    const d = Math.hypot(y, z);
    const ao = 1 - .39 * clamp((29 - d) / 10) - .36 * clamp((y - 51) / 21) - occlusion;
    finish.push(ao, warmth, nail);
    const scale = Math.max(1, 19.6 / Math.max(d, 1));
    if (flat) xyz.push(x * .001, y * .001, z * .001);
    else xyz.push(x * .001, y * scale * .001, (z * scale - .00165 * x * x * clamp((46 - y) / 32)) * .001);
    return xyz.length / 3 - 1;
  }
  function bridge(a, b, omit = -1) {
    for (let i = 0; i < a.length; i++) {
      if (i >= omit && omit >= 0) continue;
      const j = (i + 1) % a.length;
      if (a[i] !== a[j]) index.push(a[i], a[j], b[i]);
      index.push(b[i], a[j], b[j]);
    }
  }
  function cap(ring, reverse = false) {
    for (let i = 2; i < ring.length; i++) {
      if (reverse) index.push(ring[0], ring[i], ring[i - 1]);
      else index.push(ring[0], ring[i - 1], ring[i]);
    }
  }

  const palm = [];
  const profile = [
    // back from the grip, depth, half-width, half-thickness
    [88, 0, 13, 11], [81, 0, 22, 18], [74, 0, 27, 20],
    [66, 1, 31, 22], [59, 3, 34, 23], [51, 6, 37, 24],
    [43, 9, 40, 24], [35, 14, 42, 23], [26, 22, 43, 19],
    [19, 28, 43, 14], [13, 31, 42, 11]
  ];
  for (const [y, z, width, depth] of profile) {
    const row = [], u = clamp((36 - y) / 23);
    // Leave the interior of the thumb opening empty.
    const count = palm.length > 3 && palm.length < 7 ? 19 : 24;
    for (let j = 0; j < count; j++) {
      const t = tau * j / 24;
      const k = Math.min(j, 24 - j);
      const x = width * oval(Math.cos(t)) * (1 - u) + (41 - k * 6.8) * u;
      const knuckle = k === 0 || k === 12 ? 0 : (k % 3 ? 1 : .72) * Math.sign(Math.sin(t));
      const ridge = oval(Math.sin(t)) * (1 - u) + u * knuckle;
      const little = clamp((-x - 14) / 26);
      const tendon = Math.cos(Math.PI * (x + .3) / (10.25 - clamp((y - 22) / 40) * 2));
      const channel = (1 + tendon) * clamp(ridge) * clamp((72 - y) / 26);
      row.push(point(x, y + 5 * little * u, (flat ? 0 : z) + depth * ridge - 2 * u * little - channel * .78,
        .13 + .75 * u, 0, .055 * channel));
    }
    const i = palm.length;
    if (i) bridge(palm[i - 1], row, i > 3 && i <= 7 ? 18 : -1);
    else cap(row, true);
    palm.push(row);
  }

  // Tapered phalanges. Orient each ring normal to the path, including
  // the sideways sweep of the thumb as it wraps over the leather.
  function digit(loop, path, start, thumb = false) {
    const n = loop.length;
    const dir = new THREE.Vector3(), u = new THREE.Vector3(), v = new THREE.Vector3();
    for (let i = 0; i < path.length; i++) {
      const [x, y, z, rx, rz, warmth = .4] = path[i];
      const a = path[Math.max(i - 1, 0)], b = path[Math.min(i + 1, path.length - 1)];
      dir.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
      u.set(1, 0, 0).addScaledVector(dir, -dir.x).normalize();
      v.crossVectors(dir, u);
      const row = [];
      for (let j = 0; j < n; j++) {
        const t = (j - start) * tau / n;
        // The thumb turns in. Its nail faces partly toward the index
        // finger and partly into the wheel, with a pale free edge.
        const edge = thumb ? t + .91 : t - Math.PI / 2;
        const along = thumb ? (i - 8.3) / 2.34 : (i - 8.85) / 1.55;
        const nail = clamp(1.6 - (edge / (thumb ? .63 : .78)) ** 4 - along ** 4);
        const joint = thumb ? i === 4 : i === 3 || i === 6;
        const fold = joint ? .14 * clamp(1.6 - edge * edge) : 0;
        const w = rx * Math.cos(t) + .34 * nail, d = rz * Math.sin(t) - .43 * nail;
        row.push(point(x + w * u.x + d * v.x, y + w * u.y + d * v.y,
          z + w * u.z + d * v.z, warmth, nail * (i >= 10 ? 1 : .8), fold));
      }
      bridge(loop, row);
      loop = row;
    }
    cap(loop);
  }

  const thumb = palm[3].slice(18);
  for (let i = 3; i < 7; i++) thumb.push(palm[i][0]);
  thumb.push(palm[7][0], ...palm[7].slice(19).reverse());
  for (let i = 7; i > 3; i--) thumb.push(palm[i][18]);
  digit(thumb, [
    [22, 51, -16, 18.8, 16.8, .18], [26, 44, -21, 16.4, 15.4, .28],
    [30, 38, -25, 14, 13.8, .39], [33, 32, -28, 12.9, 12.4, .75],
    [35, 28, -30, 11.7, 10.9, .98], [36, 25, -31, 11.7, 10.9, .57],
    [37, 22, -32, 11.2, 10.2], [38, 19, -32.6, 11.1, 10.1],
    [39, 15, -33, 10.8, 9.9], [39.5, 11, -33, 10.3, 9.5],
    [40, 8, -32.8, 9.4, 8.4], [40, 5, -32.4, 7.5, 6.7],
    [40, 3.4, -32.2, 4.8, 4.2], [40, 2.6, -32, 2.2, 2.1]
  ].map(([x, y, z, ...rest], i) => {
    const t = open * clamp(i / 9);
    if (flat) return [x + 7 + 13 * t, y - 11 * t, -10 + 5 * t, ...rest];
    return [x + 6 * t, y + 26 * t, z - 20 * t, ...rest];
  }), 8, true);

  // Ease the web into the outstretched thumb. A sharp saddle at the
  // base is exposed while the hand turns from the rim onto the pad.
  if (flat) {
    const base = thumb.length, first = palm.at(-1).at(-1) + 1;
    for (let i = 0; i < base; i++) {
      for (let j = 0; j < 3; j++) {
        const a = 3 * thumb[i] + j, b = 3 * (first + i) + j, c = b + 3 * base;
        xyz[b] = xyz[a] * .38 + xyz[b] * .24 + xyz[c] * .38;
      }
    }
  }

  const end = palm.at(-1);
  const web = [end[0], point(20.6, 10, flat ? 0 : 31), point(.2, 9, flat ? 0 : 32), point(-20.1, 11, flat ? 0 : 30), end[12]];
  for (let i = 0; i < 4; i++) {
    const k = 3 * i;
    const root = [web[i], ...end.slice(k, k + 4), web[i + 1]];
    for (let j = k + 3; j >= k; j--) root.push(end[(24 - j) % 24]);
    const x = [30.8, 10.2, -10.1, -29.3][i], r = [10, 10.3, 9.7, 8.5][i];
    const path = [];
    const shapes = [1.06, 1, .94, .98, .96, .88, .91, .84, .78, .71, .53, .26];
    const arc = [2.8, 2.97, 2.78, 2.38][i];
    const length = [66, 73, 68, 54][i];
    for (let j = 0; j < shapes.length; j++) {
      const t = j / (shapes.length - 1);
      const bend = arc * t - .21 - (i === 3 ? .13 : 0);
      const reach = 31.5 - 2.2 * t;
      const y = -reach * Math.sin(bend), z = reach * Math.cos(bend);
      const loose = open * t;
      const w = r * shapes[j];
      if (flat) {
        // Draw the rings closer at the fingertips for rounded pads.
        const f = [0, .11, .22, .33, .44, .55, .65, .75, .83, .914, .97, 1][j];
        const curl = (i < 2 ? 14 : 19) * f ** 3;
        path.push([x + (1.5 - i) * f * 2.6, 7 - f * length, 4 * Math.sin(f * Math.PI) - curl,
          w, w * .94, j === 3 || j === 6 ? .72 : .4]);
      } else path.push([x + (1.5 - i) * loose * 4, y + loose * (12 * i - 57 - y),
        z + loose * (22 - z), w, w * .98, j === 3 || j === 6 ? .72 : .4]);
    }
    digit(root, path, 0);
  }
  const geo = new THREE.BufferGeometry();
  geo.setIndex(index);
  geo.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
  geo.computeVertexNormals();
  return { geo, finish };
}

// The driver uses the existing skinned-person material. Both influences
// are the same grip bone. Its blend weight now opens the fingers in
// grip space, with no per-frame mesh edits or additional draw calls.
export function drivingHand(side, grip, part) {
  const { geo, finish } = model(false);
  // Left opens flat over the horn, right cups the handbrake.
  const { geo: loose } = model(true, side > 0);
  if (side > 0) {
    for (const g of [geo, loose]) {
      g.scale(-1, 1, 1);
      const idx = g.index.array;
      for (let i = 0; i < idx.length; i += 3) {
        const a = idx[i];
        idx[i] = idx[i + 1];
        idx[i + 1] = a;
      }
    }
  }
  const n = geo.attributes.position.count;
  const skin = new THREE.BufferAttribute(new Float32Array(n * 4), 4);
  for (let i = 0; i < n; i++) skin.setXYZW(i, grip, grip, 1, part);
  geo.setAttribute('skin', skin);
  geo.setAttribute('extra', loose.attributes.normal);
  geo.setAttribute('hairDelta', loose.attributes.position);
  geo.setAttribute('femaleDelta', new THREE.Float32BufferAttribute(finish, 3));
  return geo;
}
