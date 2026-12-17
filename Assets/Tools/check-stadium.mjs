// node Assets/Tools/check-stadium.mjs
import assert from 'node:assert/strict';
import './offline-scene.mjs';
const { TIER } = await import('../../Web/js/device-tier.js');
const { stadiumSeating } = await import('../../Web/js/stadium-seating.js');
const { N, STADIUM, STADIUM_ROWS, SEAT_TOP, WALL_TOP, AISLE_EVERY, AISLE_IN, CONCOURSE,
  FIELD_Y, RIM_Y, stadiumTread, carSurface } = await import('../../Web/js/stadium-shape.js');
const THREE = await import('three/webgpu');
const { ThirdPersonControllerManager } = await import('../../Web/js/controllers.js');
const { loadTerrain, stadiumGround } = await import('../../Web/js/terrain.js');
const { buildLandmarks } = await import('../../Web/js/landmarks.js');
globalThis.__menorahWatch?.unref();

for (const name of ['full', 'phone']) {
  TIER.name = name;
  const mesh = stadiumSeating(30);
  const { position: p, normal, uv, bank } = mesh.geometry.attributes;
  assert.ok(mesh.isMesh && !mesh.children.length);
  assert.equal(mesh.geometry.index.count, p.count / 4 * 6);
  assert.ok(mesh.geometry.index.count / 3 < (name === 'phone' ? 55000 : 100000));
  assert.ok(uv.array.every(x => x >= 0 && x <= 1), 'bad seat number or UV');
  const rows = new Set();
  let maize = 0, aisles = 0;
  for (let v = 0; v < p.count; v += 4) {
    if (normal.getY(v) < .999) continue;
    // A point a quarter step back so it misses the extra steps over the very last tread.
    const sample = coord => (3 * (coord(v) + coord(v + 1)) + coord(v + 2) + coord(v + 3)) / 8;
    const x = sample(i => p.getX(i)), z = sample(i => p.getZ(i)), y = p.getY(v) - 30;
    assert.ok(Math.abs(stadiumTread(x, z) - y) < .00001, 'visible seat and shoe contact diverge');
    const sector = Math.floor((Math.atan2(z - STADIUM.cz, x - STADIUM.cx) / (2 * Math.PI) + 1) * N) % N;
    const row = Math.round((y - WALL_TOP) * STADIUM_ROWS / (SEAT_TOP - WALL_TOP));
    rows.add(row * N + sector);
    if (sector % AISLE_EVERY === 0) {
      aisles++;
      assert.ok(bank.getY(v) > .9);
    } else if (bank.getY(v) > .44 && bank.getY(v) < .88) {
      assert.ok(x > STADIUM.cx && Math.abs(z - STADIUM.cz) < 50, 'maize on the east sideline only');
      maize++;
    }
  }
  assert.equal(rows.size, N * STADIUM_ROWS);
  assert.equal(aisles, rows.size / AISLE_EVERY);
  assert.ok(maize > 150);
}

// Sample the two corners of a through drive. The existing launch lip starts at seat height
// one metre before the rim and has its own steeper slope up to the concourse.
for (const k of [59, 149]) {
  const angle = k * 2 * Math.PI / N;
  const at = r => carSurface(STADIUM.cx + Math.cos(angle) * r, STADIUM.cz + Math.sin(angle) * r);
  const a = STADIUM.rIn[k] + AISLE_IN, b = STADIUM.rOut[k] - CONCOURSE;
  for (let r = a + .1; r < b - 1; r += .1) {
    const ramp = WALL_TOP + (r - a) / (b - a) * (SEAT_TOP - WALL_TOP);
    assert.ok(Math.abs(at(r) - ramp) < 1e-6);
  }
  for (const t of [.01, .25, .5, .75, .99])
    assert.ok(Math.abs(at(b - 1 + t) - (SEAT_TOP + t * (RIM_Y - SEAT_TOP))) < 1e-6);
  assert.equal(at(b + .01), RIM_Y);
}

// Start at rest on E Stadium just east of Main, facing the northeast
// corner across midfield. Keep the real terrain, stadium colliders and
// controller, with only the accelerator held. No traffic or other props.
for (const [name, ground] of [['full', .1], ['phone', .35]]) {
  Object.assign(TIER, { name, ground });
  await loadTerrain();
  const scene = new THREE.Group();
  const { colliders } = buildLandmarks(scene);
  const cm = Object.assign(Object.create(ThirdPersonControllerManager.prototype), {
    entities: {}, scene, colliders, activeMode: 'car', keys: { forward: true },
    carLook: { kind: 'supercar', hex: 0xffc524 }, feelShove() {}, feelRoad() {}, isPointOnSidewalk: () => false
  });
  const car = cm.entities.car = cm.createCarEntity(cm.carLook);
  for (const hz of [25, 60, 120]) {
    cm.stopCar(car);
    car.heading = 5 * Math.PI / 6;
    const z = 1713, x = STADIUM.cx + (z - STADIUM.cz) * Math.tan(car.heading);
    car.position.set(x, cm.getGroundHeight(x, z, 'car'), z);
    let flewIn = false, entered = false, flewOut = false;
    for (let frame = 0; frame < 15 * hz; frame++) {
      cm.updateCar(1 / hz);
      const p = car.position;
      if (car.airborne && car.flightTime > 1 && p.z > STADIUM.cz) flewIn = true;
      // A faster run can sail the length of the field and touch down on the first rows.
      if (flewIn && Math.abs(p.z - STADIUM.cz) < 65 && p.y < stadiumGround() + FIELD_Y + 4) entered = true;
      if (entered && car.airborne && car.flightTime > 3 && p.z < STADIUM.cz - 200) flewOut = true;
    }
    assert.ok(flewOut, name + ' at ' + hz + ' Hz must clear both rims from E Stadium');
  }
}
console.log('Big House seat geometry, treads, ramps and through drives passed');
