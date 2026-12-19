// node Assets/Tools/check-street-edges.mjs
import assert from 'node:assert/strict';
import './offline-scene.mjs';
const THREE = await import('three/webgpu');
const { buildRoadNetwork } = await import('../../Web/js/road-network.js');
const { streetEdges, pieces, posts } = await import('../../Web/js/street-plan.js');
const { buildBikeRoutes } = await import('../../Web/js/bike-routes.js');
const { curbStalls } = await import('../../Web/js/curb-parking.js');
const { loadTerrain, groundHeight } = await import('../../Web/js/terrain.js');
globalThis.__menorahWatch?.unref();

const net = buildRoadNetwork([], []);
await loadTerrain();
const group = new THREE.Group();
const routes = buildBikeRoutes(group, net);
const along = (p, a, b) => ({ x: p.x + a * p.dx - b * p.dz, z: p.z + a * p.dz + b * p.dx });
for (const p of streetEdges.crossings) {
  for (let a = -1.36; a <= 1.36; a += .2) {
    for (let b = -p.width / 2 - .4; b <= p.width / 2 + .4; b += .15) {
      const { x, z } = along(p, a, b);
      assert.equal(streetEdges.rise(x, z), 0, 'blocked cut-through at BP-' + p.id);
    }
  }
}
for (const p of pieces) {
  assert.ok(p.end > p.start && p.w > 0);
  if (!p.height) continue;
  const { x, z } = along(p, (p.start + p.end) / 2, p.bulb ? .2 : 0);
  assert.ok(routes.top(x, z) > groundHeight(x, z), 'missing curb at BP-' + p.id);
}
for (const { x, z } of curbStalls()) assert.ok(!routes.keepOut(x, z));

// Walk from the Diag across both halves of N University. A spot in
// either row of median parking is enough to block the painted crossing.
const median = curbStalls().filter(p => p.x > 800 && p.x < 865 && p.z > 112 && p.z < 119);
for (const x of [823.1, 849.2]) {
  assert.ok(!median.some(p => Math.abs(p.x - x) < 4.5), 'parking in the crosswalk at ' + x);
  for (const side of [-1, 1]) {
    assert.ok(median.some(p => Math.abs(p.x - x - side * 6.5) < 1), 'missing adjacent parking at ' + x);
  }
}
assert.ok(!curbStalls().some(p => Math.hypot(p.x - 2830.64, p.z + 2319.09) < 1),
  'unmarked parking blocks the Beal Ave crossing');

// Check both wheel tracks of the through lanes, plus each marked cycleway.
for (const e of net.paintEdges) {
  function clear(o, w) {
    for (let d = 0; d <= e.len; d += .4) {
      const x = e.sx + d * e.dx + o * e.rx, z = e.sz + d * e.dz + o * e.rz;
      if (streetEdges.occupied(x, z, w)) assert.fail('lane blocked at ' + x + ', ' + z);
    }
  }
  for (const o of e.lanes) clear(o, 1.05);
  if (e.divided) continue;
  const half = e.bk & 512 ? 1.5 : .85;
  if (e.bikeR >= 1) clear(e.half - (e.parkR || 0) - half, half - .04);
  if (e.bikeL >= 1) clear(-e.half + (e.parkL || 0) + half, half - .04);
}

function drive(id, across, offset, step, bike = false, airborne = false) {
  const p = pieces.find(p => p.id === id);
  const hits = [], car = { bike, airborne, speed: 18, heading: Math.atan2(p.dx, p.dz) - (across ? Math.PI / 2 : 0) };
  routes.update(.04, null);
  for (let s = -10; s <= 11; s += step) {
    car.position = across ? along(p, offset, s) : along(p, s, offset);
    routes.update(step / 18, car, (kind, x, z, force) => { if (kind === 'curb') hits.push(force); });
  }
  return hits;
}
for (const id of ['105', '106', '107', '108']) {
  assert.equal(drive(id, true, 0, .37, true).length, 0);
  assert.equal(drive(id, false, -2.15, .4).length, 0);
  assert.equal(drive(id, false, 1.87, .4).length, 0);
  for (const step of [.12, 2.2]) {
    const hits = drive(id, true, 2.9, step);
    assert.equal(hits.length, 4);
    assert.ok(hits.every(f => f > .5 && f < .7));
  }
}
assert.equal(drive('128', true, 3, .7, true).length, 2);
assert.equal(drive('128', true, 3, .7, false, true).length, 0);

// Hit the flexible posts on Pauline, stop over them and leave.
const p = pieces.find(p => p.id === '10066');
const car = { speed: 8, position: along(p, 0, 0), heading: Math.atan2(p.dx, p.dz) };
const events = [];
const tick = car => routes.update(.04, car, (kind, x, z) => {
  if (Math.hypot(x - p.x, z - p.z) < 3) events.push(kind);
});
tick(car);
const hit = events.filter(k => k === 'post').length;
assert.ok(hit > 0);
car.speed = 0;
for (let i = 0; i < 30; i++) tick(car);
assert.equal(events.length, hit);
for (let i = 0; i < 30; i++) tick(null);
assert.equal(events.filter(k => k === 'flick').length, hit);
console.info('Checked', pieces.length, 'street pieces,', posts.length, 'posts and', net.paintEdges.length, 'road sections.');
