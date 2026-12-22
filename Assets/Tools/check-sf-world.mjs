// node Assets/Tools/check-sf-world.mjs
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';

globalThis.location = { search: '?world=san-francisco' };

const worldRoot = new URL('../../Web/worlds/san-francisco/', import.meta.url);
const { ACTIVE_WORLD, worldAsset, worldHas } = await import('../../Web/js/world-pack.js');
const { GEO } = await import('../../Web/js/world-geodata.js');
const { LANDMARKS, TELEPORT_LOCATIONS } = await import('../../Web/js/city-config.js');

assert.equal(ACTIVE_WORLD.id, 'san-francisco');
assert.equal(worldAsset('js/city-geodata.js'), 'worlds/san-francisco/js/city-geodata.js');
assert.equal(worldHas('ann-arbor-landmarks'), false);
for (const feature of ['boat-livery', 'country-outskirts', 'fishing', 'hook-game', 'local-laws', 'local-radio']) assert.equal(worldHas(feature), false);
assert.equal(GEO.city, 'san-francisco');
assert(Math.abs(GEO.frame.lat0 - 37.7879) < 1e-6);
assert(Math.abs(GEO.frame.lon0 + 122.4075) < 1e-6);
assert(GEO.roads.length > 10_000);
assert(GEO.blocks.length > 5_000);
assert(GEO.edge.length > 1_000);

// The selected city boundary must be mainland SF, not offshore city polygons.
const edgeX = GEO.edge.filter((_, index) => index % 2 === 0);
const edgeZ = GEO.edge.filter((_, index) => index % 2 === 1);
assert(Math.max(...edgeX) - Math.min(...edgeX) < 20_000);
assert(LANDMARKS.some(({ id }) => id === 'transamerica-pyramid'));
assert(!LANDMARKS.some(({ name }) => /Michigan|Ann Arbor|Wolverine/i.test(name)));
assert(Object.hasOwn(TELEPORT_LOCATIONS, 'ferry-building'));

const { createWanted, dogCitation, KINDS } = await import('../../Web/js/wanted.js');
assert(!/Ann Arbor|MCL/.test(dogCitation(true, true)));
assert(Object.values(KINDS).every(({ law, fine, jail }) => law === 'Local traffic-safety rules' && fine === undefined && jail === undefined));
const wanted = createWanted();
wanted.offence('speed', 1);
assert.match(wanted.citation(), /^CITATION · City of San Francisco Police/);

const required = [
  'js/city-geodata.js',
  'js/building-geodata.bin.gz',
  'js/tree-geodata.bin.gz',
  'data/elevation.bin.gz',
  'data/ground.bin.gz',
  'data/river.bin.gz',
  'data/woods.bin.gz',
  'data/curb-cuts.bin.gz',
  'data/muni.json.gz',
  'world-build.json'
];
for (const path of required) assert(existsSync(new URL(path, worldRoot)), `Missing SF asset: ${path}`);
for (const stale of ['city-geodata.js', 'building-geodata.bin.gz', 'tree-geodata.bin.gz']) {
  assert(!existsSync(new URL(stale, worldRoot)), `SF asset bypasses the js/ pack layout: ${stale}`);
}

for (const [path, magic] of Object.entries({
  'js/building-geodata.bin.gz': 'NYB1',
  'js/tree-geodata.bin.gz': 'NYT2',
  'data/elevation.bin.gz': 'ELV2',
  'data/ground.bin.gz': 'GRD1',
  'data/river.bin.gz': 'RIV1',
  'data/woods.bin.gz': 'WDS1',
  'data/curb-cuts.bin.gz': 'CUT1'
})) {
  assert.equal(gunzipSync(readFileSync(new URL(path, worldRoot))).subarray(0, 4).toString(), magic, `${path} has the wrong format`);
}

const ground = gunzipSync(readFileSync(new URL('data/ground.bin.gz', worldRoot)));
const groundView = new DataView(ground.buffer, ground.byteOffset, ground.byteLength);
const groundX = groundView.getFloat32(4, true), groundZ = groundView.getFloat32(8, true);
const groundStep = groundView.getFloat32(12, true), groundSize = Math.round(groundView.getFloat32(16, true));
assert.equal((groundSize - 1) & (groundSize - 2), 0, 'SF fine ground must be a 2^k + 1 grid');
const groundMaxX = groundX + (groundSize - 1) * groundStep, groundMaxZ = groundZ + (groundSize - 1) * groundStep;
assert(Math.min(...edgeX) >= groundX && Math.max(...edgeX) <= groundMaxX, 'SF fine ground must cover the mainland east to west');
assert(Math.min(...edgeZ) >= groundZ && Math.max(...edgeZ) <= groundMaxZ, 'SF fine ground must cover the mainland north to south');

const { CORE_FLOOR, coreHeight, splitsOf } = await import('../../Web/js/ground-core.js');
const coreCm = new Uint16Array(groundSize * groundSize);
for (let index = 0, centimetres = 0; index < coreCm.length; index++) {
  centimetres += groundView.getInt16(20 + index * 2, true);
  coreCm[index] = Math.max(0, Math.min(65535, centimetres - CORE_FLOOR * 100));
}
const core = { x0: groundX, z0: groundZ, step: groundStep, size: groundSize, cm: coreCm, split: null };
[core.split] = splitsOf(core, [0.1], 4, 2.5);
// USGS reports about 101 m here; the adjusted-export bug misplaced it at roughly 16 m.
const nobHill = coreHeight(core, -748.7, -566.1);
assert(nobHill > 70 && nobHill < 140, `Nob Hill terrain is misregistered: ${nobHill.toFixed(1)} m`);
const broadwayA = [-550.8, -1009.5], broadwayB = [-586.0, -1003.6];
const broadwayGrade = Math.abs(coreHeight(core, ...broadwayB) - coreHeight(core, ...broadwayA)) / Math.hypot(broadwayB[0] - broadwayA[0], broadwayB[1] - broadwayA[1]);
assert(broadwayGrade > 0.2, `Broadway terrain was flattened to a ${(broadwayGrade * 100).toFixed(1)}% grade`);

const build = JSON.parse(readFileSync(new URL('world-build.json', worldRoot), 'utf8'));
assert.equal(build.world, 'san-francisco');
assert(build.counts.buildings > 160_000);
assert(build.counts.streetTrees > 120_000);
assert(build.counts.canopySites > 50_000);
assert(Object.values(build.sources).every((hash) => /^[a-f0-9]{64}$/.test(hash)));

const muni = JSON.parse(gunzipSync(readFileSync(new URL('data/muni.json.gz', worldRoot))));
assert(muni.routes.length > 40);
assert(muni.stops.length > 2_500);
assert(muni.trips.length > 20_000);
assert(muni.routes.every((route) => /^#[a-f0-9]{6}$/i.test(route[2])));
const insideMainland = ([, x, z]) => {
  let inside = false;
  for (let i = 0, j = GEO.edge.length - 2; i < GEO.edge.length; j = i, i += 2) {
    const xi = GEO.edge[i], zi = GEO.edge[i + 1], xj = GEO.edge[j], zj = GEO.edge[j + 1];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
};
assert(muni.stops.every(insideMainland));

console.log('San Francisco world data, layout, mainland boundary and Muni contract OK');
