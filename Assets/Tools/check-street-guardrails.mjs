// node Assets/Tools/check-street-guardrails.mjs
import assert from 'node:assert/strict';
import './offline-scene.mjs';
const THREE = await import('three/webgpu');
const { buildFreewayBarriers } = await import('../../Web/js/freeway-barriers.js');
const { buildUtilityPoles } = await import('../../Web/js/utility-poles.js');
const { STREET_RAILS } = await import('../../Web/js/street-rails.js');
const { buildRoadNetwork } = await import('../../Web/js/road-network.js');
const { loadTerrain, deckTop, groundHeight } = await import('../../Web/js/terrain.js');
const { ThirdPersonControllerManager } = await import('../../Web/js/controllers.js');
globalThis.__menorahWatch?.unref();
await loadTerrain();
const group = new THREE.Group();
const { colliders, byRail } = buildFreewayBarriers(group);
const spans = colliders.filter(c => c.railId);
assert.deepEqual(new Set(spans.map(c => c.railId)), new Set(STREET_RAILS.map(r => r[0])));
for (const id of ['GR-100', 'GR-101', 'GR-102', 'GR-103']) {
  assert.ok(STREET_RAILS.some(r => r[0] === id && (r[6] === 'BC' || r[7] === 'BC')), id + ' on Miller');
}
for (const { x, z } of buildUtilityPoles(new THREE.Group(), new Set(), null, byRail).obstacles) {
  if (byRail(x, z)) assert.fail('pole against rail at ' + x + ', ' + z);
}

const grid = new Map(), cell = (x, z) => Math.floor(x / 20) * 100003 + Math.floor(z / 20);
for (const c of spans) {
  const { geometry, first, limit } = c.panel, pos = geometry.attributes.position;
  assert.ok(first < limit && limit <= pos.count && c.give > 0);
  const [ax, ay, az, bx, by, bz] = c.ends;
  const length = 2 * c.obb.hx;
  assert.ok(length > .15 && length < 5.8 && Math.abs(ay - by) < length * .4);
  for (let t = 0; t <= 1; t += .125) {
    const h = groundHeight(ax + t * (bx - ax), az + t * (bz - az)) + .145;
    assert.ok(Math.abs(h - (ay + t * (by - ay))) < .34, c.railId + ' misses grade');
  }
  for (let i = Math.floor((c.minX - 2) / 20); i <= Math.floor((c.maxX + 2) / 20); i++) {
    for (let j = Math.floor((c.minZ - 2) / 20); j <= Math.floor((c.maxZ + 2) / 20); j++) {
      const k = i * 100003 + j;
      if (!grid.has(k)) grid.set(k, []);
      grid.get(k).push(c);
    }
  }
}
let overhead = 0;
for (const e of buildRoadNetwork([], []).paintEdges) {
  const clear = (o, side) => {
    for (let i = 0; i < e.len; i += .6) {
      const x = e.sx + e.dx * i + e.rx * o, z = e.sz + e.dz * i + e.rz * o;
      const near = grid.get(cell(x, z));
      if (!near) continue;
      for (const c of near) {
        const { cx, cz, cs, sn, hx, hz } = c.obb;
        const u = Math.max(0, Math.abs((x - cx) * cs - (z - cz) * sn) - hx);
        const v = Math.max(0, Math.abs((x - cx) * sn + (z - cz) * cs) - hz);
        if (u * u + v * v > side * side) continue;
        // A highway can pass overhead on the map. It must clear the rail in 3D.
        assert.ok(deckTop(x, z) > c.maxY + 1.6, c.railId + ' obstructs a lane at ' + x + ', ' + z);
        overhead++;
      }
    }
  };
  for (const o of e.lanes) clear(o, 1.08);
  if (e.divided) continue;
  const half = e.bk & 512 ? 1.5 : .85;
  if (e.bikeR >= 1) clear(e.half - (e.parkR || 0) - half, half - .09);
  if (e.bikeL >= 1) clear(-e.half + (e.parkL || 0) + half, half - .09);
}

function collision(panel, speed, angle, lift = 0) {
  let sparks = 0;
  const cm = Object.assign(Object.create(ThirdPersonControllerManager.prototype), {
    colliders: [panel], activeMode: 'car', feelHit() {}, wireSparks: { scrape() { sparks++; } }
  });
  const o = panel.obb, nx = o.sn, nz = o.cs;
  const yaw = Math.atan2(nx, nz) + angle;
  const h = .94 * Math.abs(Math.sin(angle)) + 2.22 * Math.abs(Math.cos(angle)) + o.hz - .09;
  const p = new THREE.Vector3(o.cx - nx * h, panel.ends[1] + lift, o.cz - nz * h);
  const car = { type: 'car', position: p, heading: yaw, speed, boxW: .94, boxL: 2.22,
    drive: { mass: 1500 }, mesh: new THREE.Group(), chassisPivot: new THREE.Group(), vx: 0, vz: 0, angularVel: 0 };
  cm.entities = { car };
  cm.resolveHorizontalCollision(p, 1.35, car);
  return { speed: car.speed, sparks, recoil: car.heaveVel || 0, broken: !!panel.broken };
}

const target = spans.find(c => c.railId === 'GR-053');
const { geometry, first, limit } = target.panel;
const a = geometry.attributes.position.array, initial = a.slice();
assert.ok(collision(target, 5, 0).speed < 0);
assert.equal(collision(target, 20, 0, 3).speed, 20);
const glance = collision(target, 21, 1.47);
assert.ok(glance.sparks && !glance.broken && glance.speed > 18);
assert.deepEqual(a, initial);
const through = collision(target, 21, 0);
assert.ok(through.broken && through.recoil && through.speed < 20 && through.speed > 10);
assert.equal(collision(target, 21, 0).speed, 21);
assert.deepEqual(a.subarray(0, 3 * first), initial.subarray(0, 3 * first));
assert.notDeepEqual(a.subarray(3 * first, 3 * limit), initial.subarray(3 * first, 3 * limit));
assert.deepEqual(a.subarray(3 * limit), initial.subarray(3 * limit));
assert.ok(a.every(Number.isFinite));
console.info('Checked', spans.length, 'guardrail spans including', overhead, 'overhead lane samples.');
