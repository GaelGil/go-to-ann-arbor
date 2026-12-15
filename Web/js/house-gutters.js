// Eavestroughs on the low sides of pitched roofs. In both fixtures
// Z is distance out from the wall, positive toward the street or yard.
// One unit along X spans the gutter. One unit up Y spans the downpipe.
import * as THREE from 'three/webgpu';
import { metalwork } from './metalwork.js';

function trough(a) {
  // A K profile with a rolled lip. Paint the inside of the channel
  // dark from above, where shadow maps can't resolve its narrow slot.
  const rim = [
    [-.012, .448], [-.137, .448], [-.137, .532], [-.106, .56],
    [-.072, .565], [-.042, .591], [-.037, .603], [-.015, .603], [-.015, .586],
    [-.033, .586], [-.033, .451], [-.012, .451]
  ];
  const c = [0xaaaaaa, 0xb1b1b1, 0xd8d8d8, 0xeeeeee, 0xdedede, 0xaaaaaa,
    0xffffff, 0xf8f8f8, 0xbbbbbb, 0x585551, 0x777777, 0xffffff];
  const P = (i, x) => [x, ...rim[i]];
  for (let i = 0; i < rim.length; ++i) {
    const j = (i + 1) % rim.length;
    a.face(P(i, -.5), P(i, .5), P(j, .5), P(j, -.5), c[i]);
  }
  // Close both ends with pressed caps.
  for (const s of [-1, 1]) {
    a.cap([0, 1, 2, 3, 4, 5, 6, 7, 8].map(i => P(i, s * .5)), 0xe7e5e3, {}, s > 0);
  }
}

function pipe(a) {
  // Profile of both knees, the wall section and the open shoe.
  // [outside Y,Z, inside Y,Z], from the outlet down to the lawn.
  const rings = [
    [1, .566, 1, .48], [.921, .566, .941, .48],
    [.849, .129, .867, .043], [.04, .129, .029, .043],
    [.021, .334, 0, .317]
  ];
  const left = ([y, z]) => [-.045, y, z], right = ([y, z]) => [.045, y, z];
  for (let i = 1; i < rings.length; ++i) {
    const hi = rings[i - 1], lo = rings[i], top = hi.slice(2), base = lo.slice(2);
    a.face(left(lo), right(lo), right(hi), left(hi), 0xfafafa);
    a.face(right(base), left(base), left(top), right(top), 0xcacaca);
    a.face(left(base), left(lo), left(hi), left(top), 0xe2e2e2);
    a.face(right(lo), right(base), right(top), right(hi), 0xe2e2e2);
  }
  const tip = rings[4], heel = tip.slice(2);
  a.face(left(heel), right(heel), right(tip), left(tip), 0x343434);
  for (const h of [.175, .755]) {
    a.box(.112, .01, .137, 0, h, .066, 0xd0cfcd);
    a.face([-.077, h - .008, .013], [.077, h - .008, .013], [.077, h + .008, .013],
      [-.077, h + .008, .013], 0xbebdbb);
  }
  // The two crimps along the long face are proud of the metal.
  for (const x of [-.023, .023]) {
    const P = (s, y) => [x + .005 * s, y, s ? .129 : .133];
    for (const s of [-1, 0]) a.face(P(s, .043), P(s + 1, .043), P(s + 1, .846), P(s, .846), 0xe5e4e2);
  }
}

export function eaveModel(vertical) {
  const a = metalwork();
  if (vertical) pipe(a);
  else trough(a);
  const g = a.geometry();
  g.deleteAttribute('finish');
  g.deleteAttribute('uv');
  g.computeBoundingBox();
  g.computeBoundingSphere();
  g.userData.keepArrays = g.userData.shared = true;
  return g;
}

// A run stores the wall centre, roof edge Y, outward normal, length,
// signed distance to the outlet, outlet base and linear trim colour.
const STRIDE = 11;
export function gutterRun(rows, a, b, top, over, rgb, spans, garage, entry, flip, lawn, first = rows.length) {
  const dx = b.x - a.x, dz = b.z - a.z, length = Math.hypot(dx, dz);
  if (length < 2.04) return;
  const nx = dz / length, nz = -dx / length;
  const blocked = (t, gap) => spans.some(([l, r]) => t >= l - gap && t <= r + gap);
  // Only corners outside the wings, the garage surround and the
  // entrance canopy are candidates. Don't run a pipe across a window
  // when neither corner works.
  const clear = (t) => !blocked(t, .22)
    && (!garage || t < garage[0] - .22 || t > garage[1] + .22)
    && (!entry || Math.abs(t - entry.doorT) > (entry.porch ? entry.porch.pw * .5 + .37 : 1.35));
  const add = (lo, hi) => {
    if (hi - lo < .91) return;
    const L = lo < .001 ? -over : lo + .03;
    const R = hi > length - .001 ? length + over : hi - .03;
    const middle = (L + R) * .5;
    const x = a.x - nz * middle, z = a.z + nx * middle;
    // At a hip or an inside corner two faces can select the same
    // outlet after a garage or porch blocks one end. Serve it once.
    const end = t => {
      if (t < lo || t > hi || !clear(t)) return false;
      const px = a.x - nz * t, pz = a.z + nx * t;
      for (let o = first; o < rows.length; o += STRIDE) {
        if (rows[o + 7] >= rows[o + 1]) continue;
        const dx = rows[o] - rows[o + 4] * rows[o + 6] - px;
        const dz = rows[o + 2] + rows[o + 3] * rows[o + 6] - pz;
        if (dx * dx + dz * dz < .72 ** 2) return false;
      }
      return true;
    };
    const u = flip ? length - .17 : .17, v = length - u;
    const t = end(u) ? u : end(v) ? v : null;
    let y = top;
    if (t !== null) {
      y = lawn(a.x - nz * t + nx * .32, a.z + nx * t + nz * .32) + .11;
      if (top - y < 1.83) y = top;
    }
    rows.push(x, top, z, nx, nz, R - L, y < top ? t - middle : 0, y, ...rgb);
  };
  let start = 0;
  for (const [l, r] of spans) {
    add(start, l);
    start = Math.max(start, r);
  }
  add(start, length);
}

const installed = new WeakMap();
let material, lengths, drops;
const place = new THREE.Matrix4(), paint = new THREE.Color();

// Keep only two batches per streamed neighbourhood. Cull individual
// sections by either player's position. A house just across a cell
// boundary keeps its detailing as the player walks round a corner.
export function installGutters(group, rows, instanced, streamed) {
  if (!rows.length) return;
  material ||= new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: .47, metalness: .23 });
  const values = new Float32Array(rows), count = values.length / STRIDE;
  let pipes = 0;
  for (let o = 0; o < values.length; o += STRIDE) if (values[o + 7] < values[o + 1]) pipes++;
  const run = instanced(lengths ||= eaveModel(false), material, count, 'Eavestroughs', 163);
  const pipe = pipes ? instanced(drops ||= eaveModel(true), material, pipes, 'Downspouts', 163) : null;
  const set = { values, flags: new Uint8Array(count).fill(1), run, pipe };
  // Bound the full set once, before repacking. The culler can reuse
  // these bounds regardless of which subset of pipes is active.
  pack(set);
  run.computeBoundingSphere();
  if (pipe) {
    pipe.castShadow = true;
    pipe.computeBoundingSphere();
  }
  if (streamed) installed.set(group, set);
}

function pack({ values: v, flags, run, pipe }) {
  run.count = 0;
  if (pipe) pipe.count = 0;
  for (let i = 0, o = 0; i < flags.length; i++, o += STRIDE) {
    if (!flags[i]) continue;
    const x = v[o], y = v[o + 1], z = v[o + 2], nx = v[o + 3], nz = v[o + 4];
    const len = v[o + 5], t = v[o + 6], bottom = v[o + 7];
    paint.fromArray(v, o + 8);
    place.set(nz * len, 0, nx, x, 0, 1, 0, y, -nx * len, 0, nz, z, 0, 0, 0, 1);
    run.setMatrixAt(run.count, place);
    run.setColorAt(run.count++, paint);
    if (bottom >= y) continue;
    place.set(nz, 0, nx, x - nz * t, 0, y - .128 - bottom, 0, bottom,
      -nx, 0, nz, z + nx * t, 0, 0, 0, 1);
    pipe.setMatrixAt(pipe.count, place);
    pipe.setColorAt(pipe.count++, paint);
  }
  for (const mesh of [run, pipe]) if (mesh && mesh.count) {
    mesh.instanceMatrix.needsUpdate = mesh.instanceColor.needsUpdate = true;
  }
}

export function selectGutters(group, d, x, z, x2, z2) {
  if (d > 163) return;
  const set = installed.get(group);
  if (!set) return;
  const { values, flags } = set;
  let changed = false;
  for (let i = 0, o = 0; i < flags.length; ++i, o += STRIDE) {
    const px = values[o], pz = values[o + 2];
    const radius = (flags[i] ? 103 : 92) + values[o + 5] * .5;
    const near = (px - x) ** 2 + (pz - z) ** 2 < radius * radius
      || (px - x2) ** 2 + (pz - z2) ** 2 < radius * radius;
    if (+near !== flags[i]) { flags[i] = +near; changed = true; }
  }
  if (changed) pack(set);
}
