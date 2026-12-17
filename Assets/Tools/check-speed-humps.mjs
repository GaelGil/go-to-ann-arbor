// node Assets/Tools/check-speed-humps.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import './offline-scene.mjs';
const THREE = await import('three/webgpu');
const { buildSpeedHumps } = await import('../../Web/js/speed-humps.js');
const { buildRoadNetwork } = await import('../../Web/js/road-network.js');
const { buildRoadPaint } = await import('../../Web/js/road-paint.js');
const { ThirdPersonControllerManager } = await import('../../Web/js/controllers.js');
const { loadTerrain, groundHeight } = await import('../../Web/js/terrain.js');
const { TIER } = await import('../../Web/js/device-tier.js');
globalThis.__menorahWatch?.unref();

const data = JSON.parse(readFileSync(new URL('../../Web/data/speed-humps.json', import.meta.url)));
const network = buildRoadNetwork([], []);
const group = new THREE.Group();
const made = buildSpeedHumps(group, data, network);
const sites = made.sites;
const along = (s, d, off) => ({
  x: s.x + s.ux * d - s.uz * off, z: s.z + s.uz * d + s.ux * off
});
function across(s, off, bike = false, reverse = false, end = 3) {
  const dir = reverse ? -1 : 1, heading = Math.atan2(s.ux, s.uz) + (reverse ? Math.PI : 0);
  let prev = along(s, -3 * dir, off);
  const hits = [];
  for (let i = -11; i <= 4 * end; i++) {
    const position = along(s, i * .25 * dir, off);
    const hit = made.cross({ position, heading }, prev.x, prev.z, bike);
    if (hit) hits.push(hit);
    prev = position;
  }
  return hits;
}

assert.equal(sites.length, Object.values(data.streets).flat().length, 'every site must resolve');
assert.equal(buildSpeedHumps(new THREE.Group(), null, network).count, 0);
assert.equal(buildSpeedHumps(new THREE.Group(), {
  streets: { 'No such street': data.streets['Miller Ave'] }
}, network).count, 0, 'never move a missing site onto an adjacent street');
for (const [i, s] of sites.entries()) {
  assert.ok(['hump', 'table', 'crossing', 'hatched', 'arrows', 'white', 'yellow'].includes(s.kind));
  assert.ok(s.width > 2 && s.width <= 15 && Math.abs(Math.hypot(s.ux, s.uz) - 1) < .00001);
  assert.ok(s.rise(0) > .07 && s.rise(-s.half) === 0 && s.rise(s.half) === 0);
  const label = s.street + ' near ' + Math.round(s.x) + ', ' + Math.round(s.z);
  assert.ok(!sites.slice(i + 1).some(t => Math.hypot(s.x - t.x, s.z - t.z) < 5), label + ' duplicate');
  for (const bike of [false, true]) for (const dir of [-1, 1]) {
    const hits = across(s, dir * s.width / 4, bike, dir < 0);
    assert.deepEqual(hits.map(h => h.front), [true, false], label);
    assert.ok(hits.every(h => h.x === s.x && h.z === s.z && h.table === s.table));
    assert.deepEqual(across(s, dir * (s.width / 2 + .2), bike), [], label + ' off the end');
  }
  const p = along(s, -8, 0);
  assert.equal(made.cross({ position: along(s, 8, 0), heading: Math.atan2(s.ux, s.uz) }, p.x, p.z), null);
  assert.ok(made.keepOut(s.x, s.z));
  assert.ok(!made.keepOut(p.x, p.z));
  if (s.kind === 'crossing') {
    const edge = { sx: s.x, sz: s.z, dx: s.ux, dz: s.uz };
    assert.ok(made.raisedCrossing(edge, 0));
    assert.ok(!made.raisedCrossing({ ...edge, dx: s.uz, dz: -s.ux }, 0));
  }
}

// A raised intersection has a single platform, even at divided approaches.
// Check every arm both ways and drive on through the far side as well.
const junctions = made.junctions;
assert.equal(junctions.length, 19);
assert.equal(junctions.flatMap(j => j.entrances).length, 68);
for (const j of junctions) {
  assert.ok(!['RD-0035', 'RD-0205'].includes(j.id), 'exclude traffic islands');
  assert.ok(made.keepOut(j.x, j.z), j.street);
  for (const [i, a] of j.corners.entries()) {
    const b = j.corners[(i + 1) % j.corners.length];
    assert.ok((a.x - j.x) * (b.z - j.z) > (a.z - j.z) * (b.x - j.x), j.street + ' folded deck');
  }
  for (const a of j.entrances) {
    assert.ok(made.keepOut(a.x, a.z));
    for (const bike of [false, true]) {
      const offset = a.flow ? 0 : a.width / 4;
      const hits = across(a, offset, bike, false, 30);
      assert.deepEqual(hits.map(h => h.front), [true, false], j.street + ' through');
      assert.ok(hits.every(h => h.x === a.x && h.z === a.z && h.table), j.street);
      assert.deepEqual(across(a, -offset, bike, true), [], j.street + ' downhill');
    }
  }
}

const miller = sites.filter(s => s.street === 'Miller Ave');
assert.equal(miller.length, 7);
// At an exact frame boundary, count the arrival once and skip the departure.
const first = miller[0], heading = Math.atan2(first.ux, first.uz);
const crest = { x: first.x - 1.35 * Math.sin(heading), z: first.z - 1.35 * Math.cos(heading) };
const before = along(first, -1.5, 0), after = along(first, -1.2, 0);
assert.ok(made.cross({ position: crest, heading }, before.x, before.z)?.front);
assert.equal(made.cross({ position: after, heading }, crest.x, crest.z), null);

// Test against the actual settled paint edges. Those may omit the street name
// and shift several metres from the original survey point at a stop line.
const suppressed = [];
buildRoadPaint(new THREE.Group(), network, null, {
  raisedCrossing(e, d) {
    const skip = made.raisedCrossing(e, d);
    if (skip) suppressed.push([e.sx + e.dx * d, e.sz + e.dz * d]);
    return skip;
  }
});
for (const street of ['Fifth St', 'Murfin Ave', 'Scio Church Rd', 'S State St']) {
  for (const s of sites.filter(s => s.street === street && s.kind === 'crossing')) {
    assert.ok(suppressed.some(([x, z]) => Math.hypot(x - s.x, z - s.z) < 5), street + ' duplicate paint');
  }
}
assert.ok(!miller.some(s => suppressed.some(([x, z]) => Math.hypot(x - s.x, z - s.z) < 10)));
const pauline = junctions.find(j => j.id === 'RD-0050');
const granger = junctions.find(j => j.id === 'RD-0130');
assert.equal(suppressed.filter(([x, z]) => Math.hypot(x - pauline.x, z - pauline.z) < 13).length, 4);
const nixon = sites.filter(s => s.street === 'Nixon Rd' || s.street === 'Traver Blvd');
assert.equal(nixon.length, 6);
assert.ok(nixon.every(s => s.oneWay && s.kind === 'crossing' && s.width < 6));
assert.equal(suppressed.filter(([x, z]) => Math.hypot(x - 3368, z + 3560) < 40).length, 5);
for (const [x, z] of [[3369, -3536], [3369, -3585], [3345, -3561]]) {
  const dx = x < 3350 ? 2 : 0, dz = 2 - dx;
  assert.equal(made.cross({ position: { x: x + dx, z: z + dz }, heading: Math.atan2(dx, dz) },
    x - dx, z - dz), null, 'stay clear between halves of a crossing');
}

// Approach the protected path in the traffic network's frame, independently
// of the mesh. Check the inner edge, both directions of riding and both car lanes.
for (const s of miller) {
  assert.ok(s.table && s.rise(1.5) === s.rise(0) && Math.abs(s.half - 3.3528) < 1e-5);
  const e = network.edges.find(e => {
    if (e.street !== s.street || !e.bikeR || !e.reverse) return false;
    const x = s.x - e.x0, z = s.z - e.z0, t = x * e.dx + z * e.dz;
    return t > 0 && t < e.span && Math.abs(x * e.rx + z * e.rz) < 3;
  });
  assert.ok(e?.bikeR >= 3.8);
  const t = (s.x - e.x0) * e.dx + (s.z - e.z0) * e.dz;
  const road = { x: e.x0 + t * e.dx, z: e.z0 + t * e.dz, ux: e.dx, uz: e.dz };
  for (const offset of [e.half - e.bikeR, e.half - .75, e.half - 2.25]) {
    assert.equal(across(road, offset, true).length, 0);
    assert.equal(across(road, offset, true, true).length, 0);
  }
  assert.equal(across(road, e.lanes[0]).length, 2);
  assert.equal(across(road, -e.reverse.lanes[0], false, true).length, 2);
}
const scio = sites.filter(s => s.street === 'Scio Church Rd');
assert.equal(scio.length, 3);
assert.ok(scio.every(s => s.z > 2554 && s.z < 2563), 'on the service drive');
assert.ok(scio.every(s => across({ ...s, z: s.z - 16 }, 0).length === 0));

// Real player controller on a clear approach. Speed is the only difference
// between the two runs. Keep the front/rear thuds and the high-speed launch.
for (const kind of ['supercar', 'superbike']) {
  const cm = Object.assign(Object.create(ThirdPersonControllerManager.prototype), {
    entities: {}, scene: new THREE.Group(), activeMode: 'car', keys: {}, carLook: { kind, hex: 0xe62239 },
    nearColliders: () => [], resolveHorizontalCollision() {}, getGroundHeight: () => 0,
    carRoof: () => -Infinity, onTrailerRamp: () => false, rampTop: () => -Infinity,
    feelShove() {}, feelRoad() {}, isPointOnSidewalk: () => false, speedHumps: made
  });
  const c = cm.entities.car = cm.createCarEntity(cm.carLook);
  for (const s of [...miller, sites.find(s => s.kind === 'hump'), sites.find(s => s.kind === 'yellow'),
                   pauline.entrances[1], granger.entrances[3]]) {
    for (const speed of [8, 31]) {
      let hits = 0, airborne = 0;
      cm.onHump = () => hits++;
      cm.stopCar(c);
      const p = along(s, -8, 0);
      c.position.set(p.x, 0, p.z);
      c.speed = speed;
      c.heading = Math.atan2(s.ux, s.uz);
      for (let i = 0; i < 150; i++) {
        cm.updateCar(1 / 60);
        if (c.airborne) airborne++;
      }
      assert.equal(hits, speed > 11 ? 1 : 2, kind + ' on ' + s.street);
      assert.ok(speed > 11 ? airborne > 70 && !c.airborne : airborne === 0);
    }
  }
}

for (const [name, ground] of [['full', .1], ['phone', .35]]) {
  Object.assign(TIER, { name, ground });
  await loadTerrain();
  const root = new THREE.Group();
  const { count } = buildSpeedHumps(root, data, network);
  assert.equal(count, sites.length + junctions.length);
  assert.equal(new Set(root.children.map(m => m.material)).size, 1);
  for (const mesh of root.children) {
    const { position, normal, uv } = mesh.geometry.attributes;
    assert.ok(mesh.material.userData.plowed && mesh.receiveShadow);
    assert.ok(uv.array.every(t => t >= 0 && t <= 1));
    for (let i = 0; i < position.count; i++) {
      const y = position.getY(i) - groundHeight(position.getX(i), position.getZ(i));
      assert.ok(y >= .004 && y <= .083 && normal.getY(i) > .7, 'follow the grade');
    }
  }
}
console.log(sites.length + ' raised surfaces and ' + junctions.length + ' junctions passed axle, clearance and jump tests');
