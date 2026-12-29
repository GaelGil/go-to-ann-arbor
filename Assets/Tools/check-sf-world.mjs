// node Assets/Tools/check-sf-world.mjs
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import './offline-scene.mjs';

globalThis.location = { search: '?world=san-francisco' };

const worldRoot = new URL('../../Web/worlds/san-francisco/', import.meta.url);
const { ACTIVE_WORLD, WORLD_PACKS, worldAsset, worldHas, worldModule } = await import('../../Web/js/world-pack.js');
const { GEO } = await import('../../Web/js/world-geodata.js');
const { railProfiles, RAIL_TOP } = await import('../../Web/js/rail-profile.js');
const { LANDMARKS, TELEPORT_LOCATIONS } = await import('../../Web/js/city-config.js');
const { dayOfYear, hasWinterDormancy, lawnDormancy } = await import('../../Web/js/seasons.js');

assert.equal(ACTIVE_WORLD.id, 'san-francisco');
assert.equal(hasWinterDormancy(WORLD_PACKS['san-francisco']), false);
assert.equal(hasWinterDormancy(WORLD_PACKS['ann-arbor']), true);
assert.equal(lawnDormancy(dayOfYear('2026-12-21'), WORLD_PACKS['san-francisco']), 0);
assert(lawnDormancy(dayOfYear('2026-12-21'), WORLD_PACKS['ann-arbor']) > .9);
assert.equal(worldAsset('js/city-geodata.js'), 'worlds/san-francisco/js/city-geodata.js');
assert.equal(worldModule('landmarks'), 'worlds/san-francisco/js/landmarks.js');
assert.equal(worldHas('authored-city'), false);
for (const feature of ['boat-livery', 'country-outskirts', 'fishing', 'hook-game', 'local-laws']) assert.equal(worldHas(feature), false);
assert.equal(GEO.city, 'san-francisco');
assert(Math.abs(GEO.frame.lat0 - 37.7879) < 1e-6);
assert(Math.abs(GEO.frame.lon0 + 122.4075) < 1e-6);
assert.equal(GEO.rail.atGrade, true, 'SF rail must follow ground outside explicit bridges');
const muniStreetTracks = GEO.rail.tracks.filter((track) => track[3] === 'street');
assert(muniStreetTracks.length > 100, 'Muni street-running rail was not classified from OSM');
assert(muniStreetTracks.every((track) => track.length === 4), 'Muni track mode must extend the existing track tuple');
const streetLine = [0, 0, 20, 0], ordinaryLine = [0, 20, 20, 20];
const profile = railProfiles([[streetLine, 0, 1, 'street'], [ordinaryLine, 0, 1]], [], [], (x, z) => 10 + x * .1 + z * .01, [], true);
for (const [line, offset] of [[profile.lines.get(streetLine), RAIL_TOP - .02], [profile.lines.get(ordinaryLine), 0]]) {
  for (let i = 0; i < line.y.length; i++) assert(Math.abs(line.y[i] - (line.g[i] - offset)) < 1e-5, 'SF at-grade rail profile lifted above its ground');
}
assert(GEO.roads.length > 10_000);
assert(GEO.blocks.length > 5_000);
assert(GEO.edge.length > 1_000);

// The selected city boundary must be mainland SF, not offshore city polygons.
const edgeX = GEO.edge.filter((_, index) => index % 2 === 0);
const edgeZ = GEO.edge.filter((_, index) => index % 2 === 1);
assert(Math.max(...edgeX) - Math.min(...edgeX) < 20_000);
const insideMainland = ([, x, z]) => {
  let inside = false;
  for (let i = 0, j = GEO.edge.length - 2; i < GEO.edge.length; j = i, i += 2) {
    const xi = GEO.edge[i], zi = GEO.edge[i + 1], xj = GEO.edge[j], zj = GEO.edge[j + 1];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
};
assert(LANDMARKS.some(({ id }) => id === 'transamerica-pyramid'));
assert(!LANDMARKS.some(({ name }) => /Michigan|Ann Arbor|Wolverine/i.test(name)));
assert(Object.hasOwn(TELEPORT_LOCATIONS, 'ferry-building'));
const landmarkParts = new Map(GEO.landmarks.map((landmark) => [landmark.name, landmark.parts?.length || 0]));
for (const name of ['Transamerica Pyramid', 'Salesforce Tower', 'Ferry Building', 'Coit Tower', 'San Francisco City Hall',
  'Sutro Tower', 'Palace of Fine Arts', 'Oracle Park', 'Grace Cathedral', 'Chase Center', 'Conservatory of Flowers',
  'de Young Museum', 'Fort Point', 'Painted Ladies', 'Old Mission Dolores', 'Mission Dolores Basilica', 'Chinatown Dragon Gate']) {
  assert(landmarkParts.has(name), `Missing SF landmark data: ${name}`);
}
assert.equal(landmarkParts.get('Coit Tower'), 6);
assert.equal(landmarkParts.get('San Francisco City Hall'), 19);
assert.equal(landmarkParts.get('Sutro Tower'), 35);
assert(!landmarkParts.has('Alcatraz Island'), 'The SF pack is mainland-only');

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
  'js/landmarks.js',
  'data/elevation.bin.gz',
  'data/ground.bin.gz',
  'data/river.bin.gz',
  'data/woods.bin.gz',
  'data/curb-cuts.bin.gz',
  'data/yards/index.json',
  'data/muni.json.gz',
  'data/radio.json',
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

const yardIndex = JSON.parse(readFileSync(new URL('data/yards/index.json', worldRoot), 'utf8'));
const yardTiles = Object.keys(yardIndex.tiles || {});
assert(yardTiles.length > 100, 'SF lawn tiles were not generated');
const lawnIds = new Set();
for (const key of yardTiles) {
  const path = `data/yards/${key.replace(',', '_')}.bin.gz`;
  assert(existsSync(new URL(path, worldRoot)), `Missing yard tile: ${path}`);
  const bytes = gunzipSync(readFileSync(new URL(path, worldRoot)));
  assert.equal(bytes.subarray(0, 4).toString(), 'YRD1', `${path} has the wrong format`);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), count = view.getUint32(4, true);
  for (let i = 0; i < count; i++) if (view.getUint32(16 + count * 4 + i * 4, true) === 1) lawnIds.add(view.getUint32(16 + i * 4, true));
}
assert(lawnIds.size > 8_000, 'SF yard tiles contain no meaningful lawn layer');

const woods = gunzipSync(readFileSync(new URL('data/woods.bin.gz', worldRoot)));
const woodsView = new DataView(woods.buffer, woods.byteOffset, woods.byteLength);
const woodCount = woodsView.getUint32(4, true), woodXZ = new Float32Array(woods.buffer, woods.byteOffset + 8, woodCount * 2);
const woodKinds = new Uint8Array(woods.buffer, woods.byteOffset + 8 + woodCount * 8, woodCount);
assert(woodCount > 200_000 && woodCount < 400_000, `SF canopy density is implausible: ${woodCount}`);
assert(woodKinds.every((kind) => kind <= 2), 'SF canopy contains an unknown woodland kind');
for (let i = 0; i < woodCount; i += 97) assert(insideMainland([null, woodXZ[i * 2], woodXZ[i * 2 + 1]]), 'SF canopy escaped the mainland boundary');
const ringContains = (ring, x, z) => {
  let inside = false;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    if ((ring[i + 1] > z) !== (ring[j + 1] > z) && x < (ring[j] - ring[i]) * (z - ring[i + 1]) / (ring[j + 1] - ring[i + 1]) + ring[i]) inside = !inside;
  }
  return inside;
};
const parkCanopy = (name) => {
  const park = GEO.parks.find((item) => item.name === name);
  assert(park, `Missing SF park: ${name}`);
  const boxes = park.rings.map((item) => Array.isArray(item[0]) ? item[0] : item).map((ring) => ({
    ring, x0: Math.min(...ring.filter((_, i) => !(i & 1))), x1: Math.max(...ring.filter((_, i) => !(i & 1))),
    z0: Math.min(...ring.filter((_, i) => i & 1)), z1: Math.max(...ring.filter((_, i) => i & 1))
  }));
  let count = 0;
  for (let i = 0; i < woodCount; i++) {
    const x = woodXZ[i * 2], z = woodXZ[i * 2 + 1];
    if (boxes.some((box) => x >= box.x0 && x <= box.x1 && z >= box.z0 && z <= box.z1 && ringContains(box.ring, x, z))) count++;
  }
  return count;
};
assert(parkCanopy('Golden Gate Park') > 20_000, 'Golden Gate Park canopy is too sparse');
assert(parkCanopy('Presidio of San Francisco') > 20_000, 'Presidio canopy is too sparse');
assert(parkCanopy('Buena Vista Park') > 1_000, 'Buena Vista Park canopy is too sparse');

const street = gunzipSync(readFileSync(new URL('js/tree-geodata.bin.gz', worldRoot)));
assert.equal(street.subarray(0, 4).toString(), 'NYT2');
const streetView = new DataView(street.buffer, street.byteOffset, street.byteLength);
const streetCount = streetView.getUint32(4, true), streetXLength = streetView.getUint32(8, true);
const deltas = (bytes, count) => {
  const values = new Float32Array(count); let at = 0, position = 0;
  for (let i = 0; i < count; i++) {
    let encoded = 0, place = 1, byte;
    do { byte = bytes[at++]; encoded += (byte & 127) * place; place *= 128; } while (byte & 128);
    position += encoded & 1 ? -(encoded + 1) / 2 : encoded / 2;
    values[i] = position / 2;
  }
  return { values, used: at };
};
const streetX = deltas(street.subarray(12, 12 + streetXLength), streetCount).values;
const streetZ = deltas(street.subarray(12 + streetXLength), streetCount).values;
const streetCells = new Map(), cellKey = (x, z) => x * 100000 + z;
for (let i = 0; i < streetCount; i++) {
  const key = cellKey(Math.floor(streetX[i] / 4), Math.floor(streetZ[i] / 4));
  if (!streetCells.has(key)) streetCells.set(key, []);
  streetCells.get(key).push(streetX[i], streetZ[i]);
}
for (let i = 0; i < woodCount; i++) {
  const x = woodXZ[i * 2], z = woodXZ[i * 2 + 1], cx = Math.floor(x / 4), cz = Math.floor(z / 4);
  for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
    const nearby = streetCells.get(cellKey(cx + dx, cz + dz)) || [];
    for (let j = 0; j < nearby.length; j += 2) assert((nearby[j] - x) ** 2 + (nearby[j + 1] - z) ** 2 >= 16, 'Canopy fill duplicates a DataSF street tree');
  }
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
assert.equal(build.counts.canopySites, woodCount);
assert.equal(build.counts.lawnPolygons, lawnIds.size);
assert.equal(build.counts.yardTiles, yardTiles.length);
assert(Object.values(build.sources).every((hash) => /^[a-f0-9]{64}$/.test(hash)));
assert(Object.hasOwn(build.sources, 'san-francisco-landmarks.json'));

const muni = JSON.parse(gunzipSync(readFileSync(new URL('data/muni.json.gz', worldRoot))));
assert(muni.routes.length > 40);
assert(muni.stops.length > 2_500);
assert(muni.trips.length > 20_000);
assert(muni.routes.every((route) => /^#[a-f0-9]{6}$/i.test(route[2])));
assert(muni.stops.every(insideMainland));

const THREE = await import('three/webgpu');
const { buildLandmarks } = await import('../../Web/worlds/san-francisco/js/landmarks.js');
const scene = new THREE.Scene(), made = buildLandmarks(scene);
assert.equal(made.group.parent, scene);
assert(made.group.children.length >= 17, `Too few SF landmark models: ${made.group.children.length}`);
assert(made.colliders.length >= 17, `Too few SF landmark colliders: ${made.colliders.length}`);
for (const [slug, minimumHeight] of [['salesforce-tower', 320], ['coit-tower', 60], ['sutro-tower', 290]]) {
  const model = made.group.getObjectByName(`landmark:${slug}`), bounds = new THREE.Box3().setFromObject(model);
  assert(model && bounds.max.y - bounds.min.y >= minimumHeight, `${slug} has the wrong silhouette height`);
}

console.log('San Francisco world data, layout, mainland boundary and Muni contract OK');
