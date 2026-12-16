import * as THREE from 'three/webgpu';
import { surfaceGrain } from './surface-tile.js';

// Measurements match the placement clearance in tree-placements.js.
// The iron plates sit inside a stone lip. The trunk grows through
// the central opening, with a lower bed of bark beneath it.
const W = .85, L = 1.3, RIM = .134;
const X = W - RIM, Z = L - RIM;
export const PIT_SIZE = [X * 2, Z * 2];
const STONE = 0, BARK = 1, IRON = 2;

export function treePitGeometry(grated, detailed = true) {
  const positions = [], coords = [], kind = [], index = [];
  function quad(a, b, c, d, surface) {
    const k = kind.length;
    for (const [x, y, z] of [a, b, c, d]) {
      positions.push(x, y, z);
      coords.push(x, z);
      kind.push(surface);
    }
    index.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  let last;
  function rim(inset, y) {
    const x = W - inset, z = L - inset;
    const row = [[-x, y, -z], [-x, y, z], [x, y, z], [x, y, -z]];
    if (last) for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      quad(last[i], last[j], row[j], row[i], STONE);
    }
    last = row;
  }
  rim(0, .065);
  if (detailed) {
    rim(0, .237);
    rim(.016, .253);
    rim(RIM - .012, .253);
    rim(RIM, .241);
  } else {
    rim(0, .253);
    rim(RIM, .253);
  }
  // Lighter tiers shade the opening on a single plane.
  const flatPlate = grated && !detailed;
  rim(RIM, flatPlate ? .241 : .216);
  quad(...last, flatPlate ? IRON : BARK);
  if (grated && detailed) {
    // A separate split casting. Cut the hole in geometry so that
    // the rim is visible even at the height of a tyre.
    const corner = Math.atan2(X, Z), pi = Math.PI;
    const angles = Array.from({ length: 24 }, (_, i) => i * pi / 12);
    angles.push(corner, pi - corner, pi + corner, 2 * pi - corner);
    const ring = angles.sort((a, b) => a - b).map(a => {
      const x = Math.sin(a), z = Math.cos(a);
      const r = Math.min(X / Math.abs(x), Z / Math.abs(z));
      return [[.315 * x, .216, .315 * z], [.315 * x, .241, .315 * z], [r * x, .241, r * z]];
    });
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length];
      quad(a[0], a[1], b[1], b[0], IRON);
      quad(a[1], a[2], b[2], b[1], IRON);
    });
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(coords, 2));
  g.setAttribute('casting', new THREE.Float32BufferAttribute(kind, 1));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

// R is iron colour, A its relief, G the bark chips, B fine pitting.
// One mipmapped tile preserves the slots without turning them to moiré
// across the street. Dimensions are in metres so all radii stay round.
export function pitTile(width) {
  const height = Math.round(width * Z / X);
  const { rand, noise } = surfaceGrain(6417);
  const data = new Uint8ClampedArray(width * height * 4);
  const pixel = 2 * X / width;
  for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) {
    const u = (i + .5) / width, v = (j + .5) / height;
    const x = Math.abs(2 * u - 1) * X, z = Math.abs(2 * v - 1) * Z;
    const r = Math.sqrt(x * x + z * z), border = Math.min(X - x, Z - z);
    const grain = 0.36 * noise(u, v, 8) + 0.28 * noise(u, v, 32) + 0.36 * rand();
    const k = 4 * (j * width + i);
    // Concentric drainage slots and twenty radial ribs.
    const spoke = Math.abs(Math.sin(10 * Math.atan2(z, x))) * r / 10;
    const ring = Math.abs((r + .012) % .061 - .0305);
    let d = Math.max(.014 - ring, .013 - spoke, .352 - r, r - .634);
    // Parallel slots at the ends, cast seam, boss and inset fasteners.
    if (r > .658 && border > .041) {
      const gap = Math.abs(x % .056 - .028);
      d = Math.max(gap - .014, .678 - r, .069 - border);
    }
    if (x < .032) d = x - .004;
    const screw = Math.hypot(x - (X - .042), Math.abs(z - .655) - .46);
    if (screw < .036) d = Math.abs(screw - .021) - .004;
    const relief = Math.min(1, Math.max(0, d / .009 + .4));
    const bead = Math.min(1, Math.max(0, 1 - Math.abs(d - .006) / .005));
    const band = Math.abs(r - .335) < .009 || Math.abs(r - .653) < .007 || Math.abs(border - .026) < .006;
    data[k] = 8 + relief * (81 + grain * 112) + bead * 44 + (band ? 42 : 0) + (screw < .014 ? 83 : 0);
    data[k + 1] = 16 + grain * 69;
    data[k + 2] = grain * 255;
    data[k + 3] = relief * 166 + (band ? 53 : 0) + grain * 33;
  }
  // Small overlapping slivers with brighter split edges.
  for (let i = 0; i < 5900; i++) {
    const u = rand() * width, v = rand() * height, a = rand() * Math.PI;
    const half = (.009 + rand() * .036) / pixel, radius = (.003 + rand() * .007) / pixel;
    const sn = Math.sin(a), cs = Math.cos(a), hue = 50 + rand() ** 2 * 137;
    for (let s = -half; s <= half; s += .74) {
      const w = radius * (1 - Math.abs(s / half) * .65);
      for (let t = -w; t <= w; t += .8) {
        const x = Math.floor(u + s * cs - t * sn), z = Math.floor(v + s * sn + t * cs);
        if (x < 0 || x >= width || z < 0 || z >= height) continue;
        data[4 * (x + z * width) + 1] = hue + 33 * (t / w);
      }
    }
  }
  const map = new THREE.DataTexture(new Uint8Array(data.buffer), width, height);
  map.name = 'Cast iron and bark';
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.anisotropy = 4;
  map.needsUpdate = true;
  return map;
}

export function treePits(group, sites, material, ground, detailed = true) {
  const m = new THREE.Matrix4();
  for (const grated of [false, true]) {
    const trees = sites.filter(t => !t.noPit && (t.grate !== false) === grated);
    if (!trees.length) continue;
    const mesh = new THREE.InstancedMesh(treePitGeometry(grated, detailed), material, trees.length);
    mesh.name = grated ? 'TreeGratings' : 'TreeBeds';
    mesh.receiveShadow = true;
    mesh.userData.cullDistance = 450;
    trees.forEach(({ x, z, pitRot = 0, pitS = 1 }, i) => {
      const cs = Math.cos(pitRot), sn = Math.sin(pitRot);
      const slope = (dx, dz) => THREE.MathUtils.clamp(
        (ground(x + dx, z + dz) - ground(x - dx, z - dz)) * .5, -.15, .15);
      // Local axes follow the curb and its grade. setOnTerrain adds
      // the elevation at the centre exactly once after placement.
      m.set(cs * pitS, 0, sn, x,
        slope(cs, -sn) * pitS, 1, slope(sn, cs), 0,
        -sn * pitS, 0, cs, z,
        0, 0, 0, 1);
      mesh.setMatrixAt(i, m);
    });
    group.add(mesh);
  }
}
