// node Assets/Tools/check-pavement.mjs
import assert from 'node:assert/strict';
import './offline-scene.mjs';
const { GEO } = await import('../../Web/worlds/ann-arbor/js/city-geodata.js');
const { fingerprint } = await import('../../Web/js/road-field.js');
const { pavementRatings, pavementKey } = await import('../../Web/js/pavement-ratings.js');
const { treatmentAt, pavementAt } = await import('../../Web/js/road-map.js');

assert.equal(fingerprint(GEO.roadGraph), pavementKey, 'rebuild pavement ratings for the current map');
assert.equal(pavementRatings.length, GEO.roadGraph.links.length);
assert.match(pavementRatings, /^[-1-9aMR]+$/);
const links = GEO.roadGraph.links;
let matched = 0;
for (const [i, link] of links.entries()) {
  if (pavementRatings[i] === '-') continue;
  assert(![0, 5].includes(link[7]), 'freeway and ramp excluded');
  assert(GEO.roadGraph.names[link[2]], 'named survey street');
  matched++;
}
assert.equal(matched, 4435);
assert.equal(pavementRatings[1338], 'R', 'Hutchins north of Pauline has more recent work');
assert.equal(pavementRatings[6769], '3', 'Hutchins south of Pauline keeps its rating');
assert.equal(pavementRatings[4184], '4');
assert.equal(pavementRatings[6768], 'a');
assert.equal(pavementAt(-1116, -864), -1, 'Miller reconstruction');
assert(pavementAt(-717, 1110) < -.7 && pavementAt(-712, 1337) > .65);
assert.equal(pavementAt(-770, 1250), -1);
assert(pavementAt(-870, 1255) > .4);
assert.equal(pavementAt(7500, 2010), 0);
assert.equal(treatmentAt(-770, 1250), 1);
assert.equal(treatmentAt(-870, 1255), 1);
assert.equal(treatmentAt(-717, 1110), -1);
assert.equal(treatmentAt(-712, 1337), -1);
let last = pavementAt(-900, 1254);
for (let x = -900; x < -750; x += .2) {
  const now = pavementAt(x, 1254 - (x + 900) * .035);
  assert(now >= -1 && now <= 1 && Math.abs(now - last) < .08, 'abrupt finish transition');
  last = now;
}
console.log(matched, 'surface ratings and work overrides with independent winter treatment');
