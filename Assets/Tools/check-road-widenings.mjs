// node Assets/Tools/check-road-widenings.mjs
import assert from 'node:assert/strict';
import './offline-scene.mjs';
const THREE = await import('three/webgpu');
const { buildRoadNetwork } = await import('../../Web/js/road-network.js');
const { buildRoadPaint } = await import('../../Web/js/road-paint.js');
globalThis.__menorahWatch?.unref();

// Read the same strips consumed by the tile builder, after the game's
// crossing cuts. Slice across the street to catch crossed or half pairs.
function paint(network) {
  const centre = [], turn = [], bike = [];
  buildRoadPaint(new THREE.Group(), network, {
    strip3D(x, y, z, u, v, w, width, color, period, duty) {
      if (duty !== 1) return;
      if (width === 0.11) centre.push([x, z, u, w]);
      if (width === 0.12 && color.b < 0.1) turn.push([x, z, u, w]);
      if (width === 0.15) bike.push([x, z, u, w]);
    },
    build: () => new THREE.Group()
  });
  return { centre, turn, bike };
}

function section(strips, x, z, dx, dz, distance) {
  const offsets = [];
  for (const [ax, az, bx, bz] of strips) {
    const a = (ax - x) * dx + (az - z) * dz;
    const b = (bx - x) * dx + (bz - z) * dz;
    if (distance < Math.min(a, b) || distance >= Math.max(a, b)) continue;
    const t = (distance - a) / (b - a);
    const offset = (az + (bz - az) * t - z) * dx - (ax + (bx - ax) * t - x) * dz;
    if (Math.abs(offset) < 9) offsets.push(offset);
  }
  return offsets.sort((a, b) => a - b);
}

function checkPair(strips, name, x, z, dx, dz, run, shift) {
  let start, last;
  for (let i = -4 * run; i <= 4 * run; i++) {
    const offsets = section(strips, x, z, dx, dz, i / 4);
    assert.equal(offsets.length, 2, `${name} at ${i / 4} m`);
    const [l, r] = offsets;
    assert.ok(r - l > 0.22 && r - l < 0.26, `${name} spacing ${r - l}`);
    if (last !== undefined) assert.ok(Math.abs(l - last) < 0.12, `${name} abrupt shift`);
    start ??= l;
    last = l;
  }
  assert.ok(Math.abs(last - start) > shift, `${name} must reach the new lane centre`);
}

const { centre, turn, bike } = paint(buildRoadNetwork([], []));
checkPair(centre, 'West Liberty at Seventh', -882.7, 199.9, 0.964, -0.266, 12, 1.7);
checkPair(centre, 'Dexter at Maple', -2592, -621.8, 0.94, 0.342, 18, 3.4);
checkPair(centre, 'East Eisenhower', 1216.8, 3943.2, 0.9986, -0.053, 18, 4.3);
checkPair(centre, 'East Ann at the divided approach', 1351.8, -299.5, 1, -0.02, 8, 0.9);
// The bike symbols 9 m down the block also use 15 cm paint.
for (let d = -10; d <= 8; d += 0.25) {
  const edges = section(bike, -2592, -621.8, 0.94, 0.342, d);
  assert.ok(edges.length === 2 && edges[0] < -5 && edges[1] > 5, 'Dexter bike lanes');
}
// There is a real intersection seven metres past the Washtenaw seam.
for (let d = -6; d <= 6; d += 0.25) {
  const solids = section(turn, 1232.2, 40.4, 0.03, 1, d);
  assert.ok(solids.length === 2 && Math.abs(solids[1] - solids[0] - 3.3) < 0.05, 'Washtenaw turn lane');
}

// The two directions can appear in either order in the map. Keep the
// meeting point away from real street fixtures for the synthetic cases.
function bend(reverse, { junction = false, divided = false, obstructed = false } = {}) {
  const nodes = [-40, 0, 40].map((x, id) => ({ x, z: 15000, id, shape: id !== 1 || !junction }));
  const edge = (i, j, mid) => {
    const from = nodes[i], to = nodes[j], dx = j - i;
    return { from, to, x0: from.x, z0: from.z, dx, dz: 0, rx: 0, rz: dx,
      sx: from.x + dx, sz: from.z, span: 40, len: 38, half: 8, cls: 3,
      lanes: [1.85 + mid * dx], divided: divided && (i === 2 || j === 2) };
  };
  const far = [edge(1, 2, 1.5), edge(2, 1, 1.5)];
  return paint({ nodes, edges: [edge(0, 1, 0), edge(1, 0, 0), ...(reverse ? far.reverse() : far)],
    isRoadClear: x => !(obstructed && Math.abs(x) < 2 || divided && x > 2) }).centre;
}
for (const reversed of [true, false]) {
  checkPair(bend(reversed), 'Synthetic', 0, 15000, 1, 0, 12, 1.4);
  for (const key of ['junction', 'divided', 'obstructed']) {
    assert.deepEqual(section(bend(reversed, { [key]: true }), 0, 15000, 1, 0, 0), [], key);
  }
}
console.log('Road widenings OK — both stripes connect, stay apart and respect crossings and dividers.');
