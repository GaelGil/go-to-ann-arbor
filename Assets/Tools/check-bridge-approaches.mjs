// node Assets/Tools/check-bridge-approaches.mjs
import assert from 'node:assert/strict';
import './offline-scene.mjs';
Object.assign(Path2D.prototype, { closePath() {}, bezierCurveTo() {}, quadraticCurveTo() {}, arc() {}, rect() {}, addPath() {} });
const THREE = await import('three/webgpu');
const { loadTerrain, groundHeight, groundNear, groundTilt, deckTop, streetDeckTop, bridgeDecks, waterLevel } = await import('../../Web/js/terrain.js');
const { streetDeckY } = await import('../../Web/js/ground-core.js');
const { buildRiver } = await import('../../Web/js/river.js');
const { ThirdPersonControllerManager } = await import('../../Web/js/controllers.js');
globalThis.__menorahWatch?.unref();
assert.ok(await loadTerrain());
const scene = new THREE.Group();
const cm = Object.assign(Object.create(ThirdPersonControllerManager.prototype), {
  colliders: buildRiver(scene, [], {}), rampTop: () => -Infinity, isPointOnSidewalk: () => false
});
scene.updateMatrixWorld(true);

// Follow the drawn slab along the centre and each direction of travel.
// Allow for camber at dry ends but never a step between adjacent samples.
const roads = bridgeDecks().filter(d => d.kind === 0);
let samples = 0;
for (const d of roads) {
  for (const offset of [-.26 * d.w, 0, .26 * d.w]) {
    let last;
    for (let i = 1; i < d.points.length; i++) {
      const a = d.points[i - 1], b = d.points[i];
      const dx = b[0] - a[0], dz = b[1] - a[1], length = Math.hypot(dx, dz);
      const n = Math.ceil(length * 4);
      for (let j = 0; j < n; j++) {
        const t = j / n, x = a[0] + dx * t - dz * offset / length, z = a[1] + dz * t + dx * offset / length;
        const slab = streetDeckY(d, a) * (1 - t) + streetDeckY(d, b) * t;
        const y = cm.getGroundHeight(x, z, 'car', slab);
        const where = (d.name || 'ramp') + ' at ' + x.toFixed(1) + ',' + z.toFixed(1);
        assert.ok(Math.abs(y - slab) < .22, 'wrong deck ' + where);
        if (last !== undefined) assert.ok(Math.abs(y - last) < .08, 'step on ' + where);
        assert.ok(cm.clearSpot(x, z, Math.min(.85, d.w * .2), slab), 'bridge hardware in lane ' + where);
        last = y;
        samples++;
      }
    }
  }
}

// The street, the middle ramp and the upper roadway all occupy the same XZ.
for (const [x, z, mid, high] of [[734, -4507, 'US 23', 'US 23 BUS'], [4801, -4774, '', 'M 14']]) {
  const low = groundHeight(x, z), middle = streetDeckTop(x, z, mid), top = streetDeckTop(x, z, high);
  assert.ok(middle > low + 5 && top > middle + 5);
  assert.equal(deckTop(x, z), top);
  for (const y of [low, middle, top]) {
    assert.equal(cm.getGroundHeight(x, z, 'car', y), y);
    assert.equal(groundNear(x, z, y), y);
  }
}

// Island Drive must be open across the north end of Maiden Lane.
const maiden = roads.find(d => d.name === 'Maiden Ln');
const start = maiden.points[0];
assert.ok(Math.abs(start[3] - start[7]) < .02);
assert.ok(cm.clearSpot(1239.3, -886.9, .7, groundHeight(1239.3, -886.9)));
for (let i = 1; i < maiden.points.length; i++) {
  const a = maiden.points[i - 1], b = maiden.points[i];
  assert.ok(Math.abs(streetDeckY(maiden, b) - streetDeckY(maiden, a)) <= .101 * (b[2] - a[2]));
  if (b[2] > 12 && b[2] < 45) assert.ok(b[3] - waterLevel(b[0], b[1]) >= 4.39);
}

// Check actual triangles in the outside lane on Fuller, where the river
// edge runs diagonally under the road. Grass must stay below the asphalt.
const ray = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, -1, 0));
for (let z = -834; z <= -822; z += 3) {
  ray.ray.origin.set(1902, 30, z);
  const hits = ray.intersectObject(scene, true);
  const height = name => hits.find(h => h.object.name === name)?.point.y;
  assert.ok(height('BridgeRoad') > height('RiverBanks'));
  assert.ok(Math.abs(cm.getGroundHeight(1902, z, 'car') - height('BridgeRoad')) < .02);
}
assert.ok(groundHeight(453.7, -848.1) > 14, 'Broadway falls away before the span');
assert.ok(Math.abs(groundHeight(470, -860) - 8.25) < .1, 'Depot lane below Broadway moved');
const tilt = groundTilt(1343.95, -683.65, Math.atan2(8.3, 11.9), 4.2, 1.8, deckTop(1343.95, -683.65));
assert.ok(tilt.every(a => Math.abs(a) < .1), 'E Medical Center Dr wheels sampled the street underneath');
console.log(roads.length + ' road bridges, ' + samples + ' lane samples, stacked decks and riverbank transitions OK');
