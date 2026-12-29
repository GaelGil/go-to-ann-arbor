// node Assets/Tools/check-hiking.mjs
import assert from 'node:assert/strict';
import './offline-scene.mjs';

const { HIKES, alongPath, LANDMARKS, TELEPORT_LOCATIONS } = await import('../../Web/js/city-config.js');
const { GEO } = await import('../../Web/worlds/ann-arbor/js/city-geodata.js');
const { HIKING_PATHS, TRAILS, trailFinish } = await import('../../Web/js/hiking-trails.js');
const { trailGrid } = await import('../../Web/js/trail-grid.js');
const { pathTreeFilter } = await import('../../Web/js/tree-placements.js');
const { TREE_SPECIES } = await import('../../Web/js/trees.js');
const { buildTrails } = await import('../../Web/js/golf.js');
const { woodchips } = await import('../../Web/js/forest-tread.js');
const { LIFT } = await import('../../Web/js/ground-lifts.js');
const THREE = await import('three/webgpu');
globalThis.__menorahWatch?.unref();

const walks = trailGrid(HIKING_PATHS);
const all = trailGrid(TRAILS);
for (const h of HIKES) {
  const at = TELEPORT_LOCATIONS[h.id];
  assert.ok(at.foot && LANDMARKS.some(l => l.art === 'hike' && l.id === h.id && l.x === at.x && l.z === at.z));
  assert.ok(walks.clearance(at.x, at.z) < -.5, h.name);
  assert.ok(all.lift(at.x, at.z, LIFT.lawn) > LIFT.lawn, h.name);
  for (let d = 0; d <= 18; d += .5) {
    const { x, z } = alongPath(h.path, h.at + d);
    assert.ok(walks.clearance(x, z) < 0, h.name + ' at ' + d + ' m');
  }
}
const examples = [[1948.5, 415.2, -1], [-1405, -2227, .48], [-826, 1765, 1], [-1623, 432, 1], [1301, -4098, 0]];
for (const [x, z, finish] of examples) {
  const paths = HIKING_PATHS.filter(p => trailFinish.get(p) === finish);
  assert.ok(trailGrid(paths).clearance(x, z) < 0, 'finish at ' + x + ', ' + z);
}
let metres = 0;
for (const t of HIKING_PATHS) {
  assert.ok(TRAILS.includes(t) && t[1] > 0 && t.every(Number.isFinite) && t.length % 2 === 0);
  if (t[0] !== 1) continue;
  for (let i = 2; i + 3 < t.length; i += 2) metres += Math.hypot(t[i + 2] - t[i], t[i + 3] - t[i + 1]);
}
assert.ok(metres > 37000);
assert.equal(HIKING_PATHS.filter(t => t[0] === 3 && t[2] < -1400 && t[3] > 400 && t[3] < 900).length, 4);
for (const [x, z] of [[-952, 2123], [-1076, -2787.3], [1235.2, -4267.5], [2024, 264.6]]) {
  assert.ok(walks.clearance(x, z) < 0, 'city survey connection ' + x + ', ' + z);
}
for (const t of GEO.trails) if (t[0] !== 1) assert.ok(TRAILS.includes(t));

// Check placement against the actual game ribbons, including intersections.
const keep = pathTreeFilter(all.clearance, walks.clearance, TREE_SPECIES, () => true);
for (const h of HIKES) {
  const { x, z } = TELEPORT_LOCATIONS[h.id];
  assert.equal(keep({ x, z, likeStreet: true, wild: true, scale: 1 }), false, h.name);
  const survey = { x, z, surveyedPark: true, height: 12 };
  assert.ok(keep(survey) && all.clearance(survey.x, survey.z) >= 1.12, h.name);
}
const blocked = pathTreeFilter(all.clearance, walks.clearance, TREE_SPECIES, () => false);
const onWalk = { ...TELEPORT_LOCATIONS.arb, surveyedPark: true };
assert.equal(blocked(onWalk), false);
assert.equal(blocked({ ...onWalk, champion: true }), true);

const group = new THREE.Group();
buildTrails(group, HIKING_PATHS, LIFT.lawn);
const earth = group.getObjectByName('TrailsDirt');
const { walk, position } = earth.geometry.attributes;
assert.equal(walk.count, position.count);
assert.equal(earth.material.userData.snowSurface, 'trail');
const finishes = new Set();
for (let i = 0; i < walk.count; i += 3) {
  const y = walk.getY(i);
  assert.ok(y >= -1 && y <= 1 && y === walk.getY(i + 1) && y === walk.getY(i + 2));
  finishes.add(y);
}
assert.ok(finishes.has(0) && finishes.has(1) && finishes.has(-1));
assert.ok(woodchips().generateMipmaps && woodchips() === woodchips());
console.log('Hiking paths checked', HIKES.length, 'starts,', Math.round(metres), 'm of natural trails');
