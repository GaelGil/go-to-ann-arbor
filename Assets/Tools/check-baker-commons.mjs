// node Assets/Tools/check-baker-commons.mjs
import assert from 'node:assert/strict';
import './offline-scene.mjs';

const { GEO } = await import('../../Web/worlds/ann-arbor/js/city-geodata.js');
const { PARKING_LOTS, PARKING_PAVING } = await import('../../Web/js/city-config.js');
const { loadTerrain, groundHeight: h } = await import('../../Web/js/terrain.js');
const { TIER } = await import('../../Web/js/device-tier.js');
globalThis.__menorahWatch?.unref();

// Find the lot by its Packard-side corner, independent of the order of the survey.
const index = PARKING_LOTS.findIndex(([ring]) => ring.some(({ x, z }) => x === 15.1 && z === 433.1));
assert.ok(index >= 0);
const [lot] = PARKING_LOTS[index];
assert.equal(PARKING_PAVING[index][0], lot);
assert.equal(Math.min(...lot.map(p => p.x)), -12, 'stalls end at the crest');
assert.deepEqual(GEO.parking[index][0].slice(-4), [-15, 418, -15.4, 432.1], 'leave the source survey alone');

for (const [name, ground] of [['full', .1], ['phone', .35]]) {
  Object.assign(TIER, { name, ground });
  await loadTerrain();
  for (let z = 418; z <= 432; z++) {
    assert.ok(Math.abs(h(-18, z) - h(-25, z)) < .14, 'keep the Main Street walk level');
    assert.ok(h(-12, z) - h(-18, z) > 4, 'the bank is below the parking lot');
    assert.ok(Math.abs(h(-6, z) - h(-12, z)) < .28, 'no vertical parking stripes');
  }
}
console.log('Baker Commons bank, parking and walk passed');
