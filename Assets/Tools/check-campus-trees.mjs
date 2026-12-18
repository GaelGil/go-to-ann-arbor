// node Assets/Tools/check-campus-trees.mjs
import './offline-scene.mjs';
import assert from 'node:assert/strict';
const { campusTrees, campusGrounds } = await import('../../Web/js/campus-trees.js');
const { CHAMPION_TREES } = await import('../../Web/js/champion-trees.js');
const { MALL_LAWNS, MALL_BRICK, DIAG_BRICK } = await import('../../Web/js/campus-grounds.js');
const { loadYardData, squareYards } = await import('../../Web/js/yards.js');
const { TRAILS } = await import('../../Web/js/hiking-trails.js');
const { trailGrid } = await import('../../Web/js/trail-grid.js');
const { blockAt } = await import('../../Web/js/city-config.js');
const { createTreeField } = await import('../../Web/js/trees.js');
globalThis.__menorahWatch?.unref();

const { clearance } = trailGrid(TRAILS);
const champion = CHAMPION_TREES.find(t => t.name === 'Cucumber Magnolia');
assert.ok(champion);
const fixed = { ...champion, species: champion.shape, champion: champion.name };
const sites = campusTrees([], [], [fixed], () => true);

// Test the actual clipped lawn and paving polygons, including their holes.
const lawns = MALL_LAWNS.map(ring => [ring]), walks = [...MALL_BRICK, [DIAG_BRICK]];
await loadYardData();
for (const i of [1, 2]) for (const j of [-1, 0, 1]) {
  const yard = await squareYards(i * 100000 + j);
  lawns.push(...yard.lawns);
  walks.push(...yard.driveways);
}
function inside(ring, x, z) {
  let odd = false;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    if ((ring[i+1] > z) !== (ring[j+1] > z)
      && x < ring[i] + (z - ring[i+1]) * (ring[j] - ring[i]) / (ring[j+1] - ring[i+1])) odd = !odd;
  }
  return odd;
}
const contains = (list, x, z) => list.some(rings => inside(rings[0], x, z)
  && !rings.some((ring, i) => i && inside(ring, x, z)));

const dist = (t, u) => Math.hypot(t.x - u.x, t.z - u.z);
assert.equal(sites.length, 835);
assert.equal(sites.filter(t => t.species === 1 && t.x > 733 && t.x < 741 && t.z > -50 && t.z < 0).length, 7);
assert.equal(new Set(sites.map(t => t.species)).size, 7);
for (let i = 0; i < sites.length; i++) {
  const t = sites[i], { x, z } = t;
  assert.ok(campusGrounds(x, z) && blockAt(x, z) && contains(lawns, x, z), `lawn at ${x}, ${z}`);
  assert.ok(!contains(walks, x, z) && clearance(x, z) > .65, `walk at ${x}, ${z}`);
  assert.ok(t.height > 1.5 && t.height < 32 && t.spread > 0 && t.spread < 28);
  assert.ok(dist(t, fixed) >= fixed.spread * .35);
  for (let j = 0; j < i; j++) assert.ok(dist(t, sites[j]) > 1.75);
}
// A future tree survey, yard or lamp at a planting must take priority.
const [street, yard, post] = sites;
const fewer = campusTrees([street], [yard], [fixed], (x, z) => x !== post.x || z !== post.z);
assert.ok(fewer.length > 800 && fewer.length < sites.length);
assert.ok(fewer.every(t => dist(t, street) >= 3 && dist(t, yard) >= 3 && dist(t, post) > 0));

const key = t => `${t.x.toFixed(1)},${t.z.toFixed(1)}`;
const expected = new Map([...sites, fixed].map(t => [key(t), t]));
// A measured crown must not become an invincible champion on a streamed
// device. Include one tree inside a mock building to test facade rejection.
const blocked = { ...sites[0], x: 750, z: 50 };
const wall = { minX: 748, minZ: 48, maxX: 752, maxZ: 52, minY: -100, maxY: 500 };
const radii = new Map();
for (const stream of [0, 1100]) {
  const at = { x: 839, y: 3, z: 300 };
  const field = createTreeField(null, [...sites, fixed, blocked], [wall], { stream, at });
  function check() {
    const obstacles = field.obstacles();
    assert.equal(obstacles.length, expected.size);
    assert.equal(new Set(obstacles.map(key)).size, expected.size);
    for (const trunk of obstacles) {
      const tree = expected.get(key(trunk));
      assert.ok(tree && trunk.trunk > 0);
      assert.equal(trunk.fixed, tree === fixed);
      if (!stream) radii.set(tree, trunk.trunk);
      else if (tree !== fixed) assert.equal(trunk.trunk, radii.get(tree));
      assert.ok(Math.abs(tree.height - trunk.height) < .001);
    }
  }
  check();
  if (stream) {
    field.update({ x: -4000, y: 3, z: -3800 });
    assert.equal(field.obstacles().length, 0);
    field.update(at);
    check();
  }
}
// In December a downtown square also has light strings. Returning its
// buffers alone leaves the renderer's references to the meshes in place.
const downtown = Array.from({ length: 12 }, (_, i) => ({ x: 14, z: i * 8, species: 1 }));
const near = { x: 14, y: 3, z: 20 };
const lights = createTreeField(null, downtown, [], { stream: 500, at: near });
for (let pass = 0; pass < 2; pass++) {
  let meshes = 0, disposed = 0, freed = 0;
  lights.group.traverse(m => {
    if (m.name !== 'TreeLights') return;
    meshes++;
    m.addEventListener('dispose', () => disposed++);
    m.geometry.addEventListener('dispose', () => freed++);
  });
  assert.ok(meshes > 0, 'Christmas lights installed downtown');
  lights.update({ x: 4000, y: 3, z: 4000 });
  assert.equal(freed, meshes);
  assert.equal(disposed, meshes);
  assert.equal(lights.group.getObjectByName('TreeLights'), undefined);
  lights.update(near);
}
console.log(`Verified ${sites.length} campus trees, walkways, deduplication and streamed collisions.`);
