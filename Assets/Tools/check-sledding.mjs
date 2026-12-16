// node Assets/Tools/check-sledding.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import './offline-scene.mjs';
import { grade, newRun, slide, SLED_HILLS } from '../../Web/js/sled-run.js';

const { openSnow, snowHeight } = await import('../../Web/js/sled-snow.js');
const { loadTerrain } = await import('../../Web/js/terrain.js');
const { REAL_TREES } = await import('../../Web/js/tree-geodata.js');
const { loadYardData, woodsTrees } = await import('../../Web/js/yards.js');
const { LANDMARKS, TELEPORT_LOCATIONS, setSledHills } = await import('../../Web/js/city-config.js');
const { rankSearch, searchPlaces } = await import('../../Web/js/map-search.js');
globalThis.__menorahWatch?.unref();
const menu = [...readFileSync(new URL('../../Web/index.html', import.meta.url), 'utf8')
  .matchAll(/data-teleport="([^"]+)".*?class="pop-name">([^<]+)/g)].map(([, key, name]) => ({ key, name }));
function checkBareGround() {
  assert.ok(!LANDMARKS.some(l => l.art === 'sled'));
  assert.ok(LANDMARKS.some(l => l.art === 'hike'));
  const dry = searchPlaces(LANDMARKS, menu, TELEPORT_LOCATIONS);
  assert.ok(!dry.some(p => p.key?.startsWith('sled-')));
  for (const h of SLED_HILLS) assert.ok(!(h.id in TELEPORT_LOCATIONS));
}
checkBareGround();
setSledHills(true);
setSledHills(true);
assert.equal(LANDMARKS.filter(l => l.art === 'sled').length, SLED_HILLS.length);
const places = searchPlaces(LANDMARKS, menu, TELEPORT_LOCATIONS);
assert.ok((await loadTerrain())?.core, 'sled rides require the city terrain');

// Some trees only arrive when the player approaches. Check the open
// snow ahead of each start against both source layers.
await loadYardData();
function clearStart(h, trees, stride) {
  const sn = Math.sin(h.heading), cs = Math.cos(h.heading);
  for (let i = 0; i < trees.length; i += stride) {
    const x = trees[i] - h.x, z = trees[i + 1] - h.z;
    const along = x * sn + z * cs;
    if (along < -3 || along > 48) continue;
    assert.ok(Math.abs(x * cs - z * sn) > 1.5,
      h.name + ' has a tree in the way at ' + Math.round(along) + ' m');
  }
}

function ride(h, hz, tuck) {
  const r = newRun(h), p = { x: h.x, z: h.z };
  grade(r, p, snowHeight);
  slide(r, p, { left: 1 }, .05, snowHeight);
  assert.equal(r.started, false);
  let peak = 0;
  for (let i = 0; i < hz * 12; i++) {
    slide(r, p, { forward: tuck || i === 0 }, 1 / hz, snowHeight, null, openSnow);
    assert.ok(openSnow(p.x, p.z), h.name + ' stays on snow');
    peak = Math.max(peak, r.speed);
  }
  assert.ok(Number.isFinite(r.pitch + r.roll + p.y));
  assert.ok(Math.hypot(p.x - h.x, p.z - h.z) > 30, h.name + ' coasts downhill after a push');
  return { p, peak };
}

for (const h of SLED_HILLS) {
  assert.equal(menu.filter(item => item.key === h.id).length, 1);
  assert.equal(TELEPORT_LOCATIONS[h.id].hill, h);
  assert.equal(rankSearch(h.name + ' sledding', places, []).place?.key, h.id);
  const park = menu.find(item => item.name === h.name && item.key !== h.id);
  if (park) {
    const ordinary = rankSearch(h.name, places.filter(p => p.art !== 'sled'), []).place;
    assert.equal(rankSearch(h.name, places, []).place, ordinary, 'a plain park search keeps its old destination');
  }
  clearStart(h, REAL_TREES, 2);
  clearStart(h, woodsTrees(), 3);
  const coast = ride(h, 30, false);
  const slow = ride(h, 20, true), fast = ride(h, 120, true);
  assert.ok(Math.hypot(slow.p.x - fast.p.x, slow.p.z - fast.p.z) < .75, h.name + ' consistent across frame rates');
  assert.ok(fast.peak >= coast.peak - .1);
  console.log(h.name, Math.round(fast.peak * 2.237), 'mph');
}

const slope = (x, z) => -.18 * z;
for (const side of ['left', 'right']) {
  const r = newRun({ heading: 0 }), p = { x: 0, z: 0 };
  grade(r, p, slope);
  for (let i = 0; i < 60; i++) slide(r, p, { forward: 1, [side]: .25 }, .025, slope);
  assert.ok(side === 'left' ? p.x > 0 : p.x < 0);
  for (let i = 0; i < 65; i++) slide(r, p, { backward: 1 }, .025, slope);
  assert.equal(r.speed, 0, 'heel brake holds on a slope');
}
const r = newRun({ heading: 0 }), p = { x: 0, z: 0 };
grade(r, p, slope);
for (let i = 0; i < 450; i++) slide(r, p, { forward: 1 }, .025, slope, null, (x, z) => z < 27);
assert.ok(p.z > 20 && p.z < 27, 'boots brake before pavement');
setSledHills(false);
checkBareGround();
console.log('Sledding checks passed');
