// node Assets/Tools/check-winter-roads.mjs
import assert from 'node:assert/strict';
import './offline-scene.mjs';
const { GEO } = await import('../../Web/js/city-geodata.js');
const { fingerprint, SIDE, STEP, WEST, NORTH } = await import('../../Web/js/road-field.js');
const { winterKey, winterRoutes } = await import('../../Web/js/winter-routes.js');
const { treatmentAt } = await import('../../Web/js/winter-roads.js');
const { cityUniforms } = await import('../../Web/js/tsl-materials.js');
const { roadCondition, setRoadWeather } = await import('../../Web/js/road-feel.js');

assert.equal(fingerprint(GEO.roadGraph), winterKey, 'regenerate winter routes after a map update');
assert.equal(winterRoutes.length, GEO.roadGraph.links.length);
assert.match(winterRoutes, /^[-sp]+$/);
for (const [i, e] of GEO.roadGraph.links.entries()) {
  if (e[7] === 0 || e[7] === 5) assert.equal(winterRoutes[i], '-', 'no municipal treatment on freeway or ramp');
  if (winterRoutes[i] === '-') continue;
  for (const n of e.slice(0, 2)) {
    const x = GEO.roadGraph.nodes[n * 2] - WEST, z = GEO.roadGraph.nodes[n * 2 + 1] - NORTH;
    assert(x > STEP && x < (SIDE - 1) * STEP && z > STEP && z < (SIDE - 1) * STEP);
  }
}

const miller = { x: -1116, z: -864 }, local = { x: -718, z: 1132 }, neutral = { x: 7500, z: 3010 };
const read = p => ({ ...roadCondition(p) });
assert.equal(treatmentAt(miller.x, miller.z), 1);
assert.equal(treatmentAt(local.x, local.z), -1);
assert.equal(treatmentAt(neutral.x, neutral.z), 0);
assert.equal(treatmentAt(-715, 1248), 1, 'Pauline is clear across Hutchins');
assert.equal(treatmentAt(-715, 1229), -1);
let previous = treatmentAt(-715, 1210);
for (let z = 1210; z < 1280; z += .25) {
  const value = treatmentAt(-715, z);
  assert(Math.abs(value - previous) < .09, 'no grip step through a junction');
  previous = value;
}

for (const kind of ['rain', 'storm', 'clear', null]) {
  setRoadWeather(kind && { kind });
  cityUniforms.uSnow.value = kind ? 0 : 1;
  assert.deepEqual(read(miller), read(local));
  assert.deepEqual(read(local), read());
  assert.equal(read(miller).brake, kind === 'storm' || kind === 'rain' ? .8 : 1);
}
for (const kind of ['clear', 'snow']) {
  setRoadWeather({ kind });
  cityUniforms.uSnow.value = 1;
  const s = read(miller), p = read(local);
  assert.deepEqual(read(neutral), read());
  assert(s.snow < p.snow && p.snow <= 1);
  for (const part of ['brake', 'pull', 'grip']) assert(p[part] < s[part] && p[part] > 0 && s[part] < 1);
  if (kind === 'clear') assert(s.snow < .35 && p.snow > .35);
  else assert.equal(p.snow, 1);
}
console.log('Winter roads', winterRoutes.match(/s/g).length, 'salted and', winterRoutes.match(/p/g).length, 'plow-only game links');
