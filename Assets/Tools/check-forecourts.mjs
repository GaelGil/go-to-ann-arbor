// node Assets/Tools/check-forecourts.mjs. Use the live survey, geometry,
// refuelling checks and collision code with the offline Lamp imports.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import './offline-scene.mjs';
const THREE = await import('three/webgpu');
const { buildGasStations, canopyFootprints, insideCanopy, pumpSpots, addForecourts } = await import('../../Web/js/gas-stations.js');
const { createKnockdowns } = await import('../../Web/js/knockdowns.js');
const { REAL_BUILDINGS } = await import('../../Web/js/building-geodata.js');
const { GEO } = await import('../../Web/worlds/ann-arbor/js/city-geodata.js');
const { polygonBoxOverlaps } = await import('../../Web/js/building-collision.js');
const { groundHeight, groundSlope } = await import('../../Web/js/terrain.js');
const { blockLift, setForecourts } = await import('../../Web/js/wheel-support.js');
const { lawnExclusions } = await import('../../Web/js/lawn-patches.js');
const { paved } = await import('../../Web/js/houses.js');
const { signSites } = await import('../../Web/js/shop-mounts.js');
const { setupSceneCulling } = await import('../../Web/js/scene-culling.js');
const { gpuOnly, releaseUploaded } = await import('../../Web/js/gpu-only.js');
globalThis.__menorahWatch?.unref();

const gas = JSON.parse(readFileSync(new URL('../../Web/data/gas-stations.json', import.meta.url)));
const sites = canopyFootprints(gas, true), replaced = canopyFootprints(gas);
const bands = [], { group, colliders } = buildGasStations(gas, bands);
const cabinets = colliders.filter(c => c.knock?.kind === 'pump');
const cars = pumpSpots(gas);
assert.equal(sites.length, 26);
assert.equal(cabinets.length, 168);
assert.equal(cars.length, 66);
const pavedGroup = new THREE.Group();
addForecourts(pavedGroup, sites);
assert.equal(pavedGroup.children.length, sites.length);
for (const mesh of [...group.children, ...pavedGroup.children]) {
  const attrs = mesh.geometry.attributes;
  for (const a of Object.values(attrs)) {
    assert.equal(a.count, attrs.position.count);
    assert(a.array.every(Number.isFinite));
  }
}
const signs = signSites(GEO.signs, GEO.signs.list.length / 7, [], bands);
const mart = signs.find(s => s.name === 'Quik Mart');
assert(mart && !mart.mount.loose && mart.mount.height === .36, 'Letters must follow the trimmed fascia');

setForecourts(sites);
const excluded = lawnExclusions({ parking: [], trails: [] }, null, [], sites);
const walls = REAL_BUILDINGS.filter(b => b.height >= 10 || !insideCanopy(replaced, b.cx, b.cz));
for (const [i, site] of sites.entries()) {
  const { cx, cz, outline, world, islands, lanes, apron } = site;
  const nearby = walls.filter(b => Math.hypot(b.cx - cx, b.cz - cz) < 150).flatMap(b => b.polygons);
  const clear = (...args) => !nearby.some(p => polygonBoxOverlaps(p, ...args));
  const ring = apron.flatMap(([u, v]) => world(u, v));
  const check = (x, z) => {
    assert(insideCanopy([site], x, z), 'Outside roof ' + i);
    assert(paved(x, z, true), 'Tyre off pad ' + i);
    assert(excluded(x, z).some(o => o.rings?.[0].every((v, k) => v === ring[k])), 'Lawn through pad ' + i);
  };
  for (const [j, a] of outline.entries()) {
    const [x, z] = world(...a), [x1, z1] = world(...outline[(j + 1) % outline.length]);
    const dx = x1 - x, dz = z1 - z, l = Math.hypot(dx, dz);
    assert(clear((x + x1) / 2, (z + z1) / 2, l / 2, .01, dx / l, -dz / l), 'Roof cuts a wall ' + i);
  }
  for (const { u, mid, length } of islands) {
    assert(length > 4);
    for (const a of [-.625, .625]) for (const b of [-.5, .5]) check(...world(u + a, mid + b * length));
  }
  for (const { u, mid, spread } of lanes) {
    for (const a of [-.395, .395]) for (const b of [-1, 1]) {
      for (const edge of [-.29, .29]) check(...world(u + a, mid + b * spread + edge));
    }
  }
  for (const { obb: o } of colliders) {
    if (!o || Math.hypot(o.cx - cx, o.cz - cz) > 30) continue;
    check(o.cx, o.cz);
    assert(clear(o.cx, o.cz, o.hx, o.hz, o.cs, o.sn));
  }
  for (const { x, z, yaw } of cars) {
    if (Math.hypot(x - cx, z - cz) > 30) continue;
    check(x, z);
    assert(clear(x, z, 1.04, 2.76, Math.cos(yaw), Math.sin(yaw)), 'Car through a wall ' + i);
  }
}

// Make the GPUs' copies official first. The cabinet has to keep the
// vertices that determine the contact point, including on a second hit.
const scene = new THREE.Scene();
scene.add(group);
setupSceneCulling(scene, [scene], true);
gpuOnly(scene);
releaseUploaded({ backend: { data: { get: () => ({ buffer: {} }) } } });
function drawn(mesh, i) {
  const [chunk, j] = mesh.userData.movedTo?.[i] ?? [mesh, i];
  const m = new THREE.Matrix4();
  chunk.getMatrixAt(j, m);
  return m;
}
let landings = 0;
const kd = createKnockdowns({ paved, onRest() { landings++; } });
for (const [j, box] of cabinets.entries()) {
  const k = box.knock;
  assert(Math.abs(k.g - groundHeight(k.x, k.z) - blockLift(k.x, k.z, paved)) < .001);
  assert(Math.abs(k.g - groundHeight(k.x, k.z) - .329) < .05);
  const [cab, index, band, bi] = k.parts, attr = cab.geometry.attributes.position;
  assert.equal(kd.hit(box, 7, 1500, 0, 1), null);
  const dt = 1 / [24, 60, 120][j % 3];
  for (const speed of [12, 4]) {
    assert(kd.hit(box, speed, 1500, Math.sin(j), Math.cos(j)).keep < 1);
    for (let t = 0; kd.falling && t < 5; t += dt) {
      kd.update(dt);
      assert(drawn(cab, index).equals(drawn(band, bi)), 'Dispenser trim detached');
    }
    assert(k.loose && !k.down && !kd.falling);
    const m = drawn(cab, index), p = new THREE.Vector3();
    assert(box.obb.hx > .83 && box.obb.hz > .28);
    const ground = groundHeight(k.x, k.z) + blockLift(k.x, k.z, paved);
    const [sx, sz] = groundSlope(k.x, k.z, k.r);
    let min = Infinity;
    for (let i = 0; i < attr.count; i++) {
      p.fromBufferAttribute(attr, i).applyMatrix4(m);
      min = Math.min(min, p.y - ground - sx * (p.x - k.x) - sz * (p.z - k.z));
      assert(p.x >= box.minX - .001 && p.x <= box.maxX + .001 && p.z >= box.minZ - .001 && p.z <= box.maxZ + .001);
    }
    assert(Math.abs(min) < .001, 'Loose cabinet misses pavement by ' + min);
  }
}
assert.equal(landings, cabinets.length * 2);
// Repeat a square hit and the glancing strike that used to let the
// bumper overtake the cabinet between its first bounce and its landing.
const { ThirdPersonControllerManager } = await import('../../Web/js/controllers.js');
for (const fps of [24, 60, 120]) for (const [index, bend, side, speed] of [[8, -.11, 1, 12], [11, .17, -1, 14], [1, 0, 1, 5]]) {
  const { cx, cz, ux, uz, world, islands } = sites[index];
  const { u, mid, length } = islands[0];
  const [x, z] = world(u, mid + length * .27 * side);
  const { colliders } = buildGasStations(gas);
  const boxes = colliders.filter(c => Math.hypot((c.minX + c.maxX) / 2 - cx, (c.minZ + c.maxZ) / 2 - cz) < 31);
  const hit = boxes.find(c => c.knock && Math.hypot(c.knock.x - x, c.knock.z - z) < .001);
  const yaw = Math.atan2(ux, uz) + bend, s = Math.sin(yaw), c = Math.cos(yaw);
  const position = new THREE.Vector3(x - 4.3 * s - .14 * side * c, 0, z - 4.3 * c + .14 * side * s);
  const car = { type: 'car', position, heading: yaw, speed, boxW: .94, boxL: 2.22, drive: { mass: 1500 },
    mesh: new THREE.Group(), chassisPivot: new THREE.Group(), vx: 0, vz: 0, angularVel: 0 };
  const cm = Object.assign(Object.create(ThirdPersonControllerManager.prototype),
    { activeMode: 'car', colliders: boxes, entities: { car }, feelHit() {} });
  const sim = cm.knockdowns = createKnockdowns({ paved, onProp: f => cm.settleProp(f), onRest: (_, b) => cm.refreshCollider(b) });
  let touched = false;
  for (let frame = 0; frame < fps * 2; frame++) {
    sim.update(1 / fps);
    for (let j = 0; j < 120 / fps; j++) {
      position.x += (s * car.speed + car.vx) / 120;
      position.z += (c * car.speed + car.vz) / 120;
      position.y = groundHeight(position.x, position.z);
      cm.resolveHorizontalCollision(position, 1.35, car);
    }
    const f = hit.knock.fly;
    if (!f) continue;
    touched = true;
    const dx = f.x - position.x, dz = f.z - position.z;
    assert(Math.abs(dx * c - dz * s) >= car.boxW || dx * s + dz * c >= car.boxL, 'Passed through loose cabinet');
  }
  assert.equal(touched, speed > 8.5);
  assert(speed > 8.5 || car.speed < 1);
}
console.log(sites.length, 'station roofs,', cars.length, 'refill spaces,', cabinets.length, 'pumps,', landings, 'landings, impacts at 24/60/120 Hz');
