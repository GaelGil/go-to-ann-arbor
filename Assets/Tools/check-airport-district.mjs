// node Assets/Tools/check-airport-district.mjs
import assert from 'node:assert/strict';
import './offline-scene.mjs';

const { AIRPORT_BLOCKS, AIRPORT_TREES, ACCESS_CUTS, ACCESS_LANES } = await import('../../Web/js/airport-district-data.js');
const { GEO } = await import('../../Web/worlds/ann-arbor/js/city-geodata.js');
const { REAL_BUILDINGS } = await import('../../Web/js/building-geodata.js');
const { blockAt, PARKING_LOTS, PARKING_PAVING } = await import('../../Web/js/city-config.js');
const { loadYardData, curbCuts } = await import('../../Web/js/yards.js');
const { blockLift } = await import('../../Web/js/wheel-support.js');
const { drivewayCuts } = await import('../../Web/js/driveway-cuts.js');
globalThis.__menorahWatch?.unref();

// The independent city survey and its indexed house roof file must
// stay in step. Flag a new survey extending into the airport district.
assert.equal(new Set(AIRPORT_BLOCKS.map(row => row[0])).size, AIRPORT_BLOCKS.length);
assert.ok(AIRPORT_BLOCKS.some(([way]) => way === 225950129));
for (const [way, h, , ring] of AIRPORT_BLOCKS) {
  assert.ok(h > 2 && h < 55 && ring.length >= 6 && ring.length % 2 === 0 && ring.every(Number.isFinite));
  const xx = ring.filter((_, i) => !(i % 2)), zz = ring.filter((_, i) => i % 2);
  const x0 = Math.min(...xx), x1 = Math.max(...xx), z0 = Math.min(...zz), z1 = Math.max(...zz);
  assert.ok(!REAL_BUILDINGS.some(b => b.cx > x0 && b.cx < x1 && b.cz > z0 && b.cz < z1), 'survey overlap ' + way);
}
assert.equal(PARKING_LOTS.length, GEO.parking.length);
assert.equal(PARKING_PAVING.length, PARKING_LOTS.length + ACCESS_LANES.length);
assert.ok(AIRPORT_TREES.every(([x, z, height]) => height >= 6 && blockAt(x, z)));

await loadYardData();
const cuts = drivewayCuts(curbCuts());
assert.ok(ACCESS_CUTS.length && ACCESS_CUTS.length % 5 === 0);
for (let i = 0; i < ACCESS_CUTS.length; i += 5) {
  const [x, z, nx, nz, width] = ACCESS_CUTS.slice(i, i + 5);
  assert.ok(width >= 3 && width <= 10 && Math.abs(Math.hypot(nx, nz) - 1) < .001);
  assert.ok(blockAt(x - nx * .27, z - nz * .27) && !blockAt(x + nx * .3, z + nz * .3));
  assert.ok(cuts.support(x, z, nx, nz, .32, blockLift) >= 0, 'missing dropped curb ' + x + ', ' + z);
}
console.log('Airport Blvd', AIRPORT_BLOCKS.length, 'buildings,', AIRPORT_TREES.length, 'trees,', ACCESS_CUTS.length / 5, 'curb cuts');
