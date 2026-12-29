// node Assets/Tools/check-yard-fences.mjs [full|phone]
// The yards' fences and hedges (build-yard-fences.py, yard-fences.js): none crosses a driveway, a building, a dog park
// or a drafted house's yard; a square loaded and let go puts in and takes out the same panels and gives back its
// buffers; a car knocks a panel flat at speed and is stopped by it slower; a 6 ft fence keeps every dog in, and a big
// dog clears a 1.1 m one where a small one can't.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import './offline-scene.mjs';

const tier = process.argv[2] || 'full';
location.search = '?world=ann-arbor&season=11-21&tier=' + tier;
const THREE = await import('three/webgpu');
const { readFences, fencesOf, createYardFences } = await import('../../Web/js/yard-fences.js');
const { REAL_BUILDINGS } = await import('../../Web/js/building-geodata.js');
const { loadYardData, squareYards } = await import('../../Web/js/yards.js');
const { DOG_PARKS } = await import('../../Web/js/dog-park-sites.js');
const { createKnockdowns } = await import('../../Web/js/knockdowns.js');
const { ThirdPersonControllerManager } = await import('../../Web/js/controllers.js');
const { groundHeight } = await import('../../Web/js/terrain.js');
const { LIFT } = await import('../../Web/js/ground-lifts.js');
const { breeds } = await import('../../Web/js/dog-walking.js');
globalThis.__menorahWatch?.unref();

const web = (p) => new URL('../../Web/' + p, import.meta.url);
const zipped = readFileSync(web('data/yard-fences.bin.gz'));
assert.ok(zipped.length > 30e3 && zipped.length < 160e3, `yard-fences.bin.gz is ${zipped.length} bytes`);
const { gunzipSync } = await import('node:zlib');
const raw = gunzipSync(zipped);
const squares = readFences(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
const all = [];
for (const sq of squares.values()) all.push(...fencesOf(sq));
assert.ok(all.length > 2000, `${all.length} fences and hedges`);

// --- what they keep off -------------------------------------------------------------------------------------------------
const inRing = (r, x, z) => {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [ax, az] = r[i], [bx, bz] = r[j];
    if ((az > z) !== (bz > z) && x < (bx - ax) * (z - az) / (bz - az) + ax) c = !c;
  }
  return c;
};
const inFlat = (r, x, z) => {
  let c = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    if ((r[i + 1] > z) !== (r[j + 1] > z) && x < (r[j] - r[i]) * (z - r[i + 1]) / (r[j + 1] - r[i + 1]) + r[i]) c = !c;
  }
  return c;
};
// every 25 cm along each one
const samples = (f) => {
  const L = Math.hypot(f.x1 - f.x0, f.z1 - f.z0), n = Math.max(1, Math.ceil(L / 0.25)), out = [];
  for (let i = 0; i <= n; i++) out.push([f.x0 + (f.x1 - f.x0) * i / n, f.z0 + (f.z1 - f.z0) * i / n]);
  return out;
};
// the buildings in 20 m cells
const cells = new Map(), cell = (x, z) => Math.floor(x / 20) * 100000 + Math.floor(z / 20);
for (const b of REAL_BUILDINGS) {
  const rings = b.polygons.map((p) => p.outer.map((q) => [q.x, q.z]));
  for (let i = Math.floor(b.minX / 20); i <= Math.floor(b.maxX / 20); i++) {
    for (let j = Math.floor(b.minZ / 20); j <= Math.floor(b.maxZ / 20); j++) {
      const k = i * 100000 + j;
      if (!cells.has(k)) cells.set(k, []);
      cells.get(k).push(...rings);
    }
  }
}
await loadYardData();
// the driveways and walks in the same cells (each square's read once)
const dcells = new Map(), read = new Set();
for (const sq of squares.values()) {
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
    const key = (sq.sx + a) * 100000 + sq.sz + b;
    if (read.has(key)) continue;
    read.add(key);
    const yards = await squareYards(key).catch(() => null);
    for (const rings of yards?.driveways || []) {
      const r = rings[0];
      if (!(r?.length >= 6)) continue;
      let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
      for (let i = 0; i < r.length; i += 2) { x0 = Math.min(x0, r[i]); x1 = Math.max(x1, r[i]); z0 = Math.min(z0, r[i + 1]); z1 = Math.max(z1, r[i + 1]); }
      const box = { r, x0, z0, x1, z1 };
      for (let i = Math.floor(x0 / 20); i <= Math.floor(x1 / 20); i++) for (let j = Math.floor(z0 / 20); j <= Math.floor(z1 / 20); j++) {
        const k = i * 100000 + j;
        if (!dcells.has(k)) dcells.set(k, []);
        dcells.get(k).push(box);
      }
    }
  }
}
const parks = DOG_PARKS.map((p) => {
  const xs = p.ring.filter((_, i) => i % 2 === 0), zs = p.ring.filter((_, i) => i % 2 === 1);
  return { ...p, x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) };
});
const drafted = JSON.parse(readFileSync(web('data/drafted-houses.json'))).buildings;
const draftedFences = drafted.flatMap((h) => (h.yard || []).filter((y) => y.kind === 'fence' && y.from && y.to));
let checked = 0;
for (const sq of squares.values()) {
  for (const f of fencesOf(sq)) {
    for (const [x, z] of samples(f)) {
      for (const r of cells.get(cell(x, z)) || []) assert.ok(!inRing(r, x, z), `a fence through a building at ${x.toFixed(1)}, ${z.toFixed(1)}`);
      for (const b of dcells.get(cell(x, z)) || []) {
        if (x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1) assert.ok(!inFlat(b.r, x, z), `a fence across a driveway at ${x.toFixed(1)}, ${z.toFixed(1)}`);
      }
      for (const p of parks) if (x > p.x0 && x < p.x1 && z > p.z0 && z < p.z1) assert.ok(!inFlat(p.ring, x, z), `a fence in ${p.name}`);
      // a drafted house's yard is its own: none within its house's lot (20 m round it) or along its fences
      for (const h of drafted) if (Math.abs(x - h.x) < 12 && Math.abs(z - h.z) < 12) assert.ok(!h.ring || !inRing(h.ring, x, z), `a fence in ${h.address}'s house`);
      checked++;
    }
  }
}
for (const f of all) {
  const mx = (f.x0 + f.x1) / 2, mz = (f.z0 + f.z1) / 2;
  for (const y of draftedFences) {
    if (Math.abs(y.from[0] - mx) > 60 || Math.abs(y.from[1] - mz) > 60) continue;
    const ax = y.from[0], az = y.from[1], bx = y.to[0], bz = y.to[1], L = Math.hypot(bx - ax, bz - az) || 1;
    const t = Math.max(0, Math.min(1, ((mx - ax) * (bx - ax) + (mz - az) * (bz - az)) / (L * L)));
    assert.ok(Math.hypot(mx - ax - (bx - ax) * t, mz - az - (bz - az) * t) > 1, 'a fence on a drafted yard\'s own');
  }
}
const kinds = [0, 0, 0, 0, 0, 0];
for (const f of all) {
  kinds[f.kind]++;
  if (f.kind === 5) assert.ok(f.h >= 1 && f.h <= 2.4 && f.width > 0);
  else assert.ok(f.h >= 1.05 && f.h <= 2.1 && (f.h >= 1.55) === (f.kind <= 2), `a ${f.h} m fence of kind ${f.kind}`);
}
console.log(`${all.length} fences and hedges (cedar ${kinds[0]}, pine ${kinds[1]}, silver ${kinds[2]}, picket ${kinds[3]}, chain link ${kinds[4]}, hedge ${kinds[5]}), ${checked} points clear of buildings, driveways, dog parks and drafted yards`);

// --- streaming: the same panels in and out, and the buffers let go ---------------------------------------------------
const scene = new THREE.Group();
// Burns Park, the busiest squares
const at = { x: 1400, z: 1250 };
const yf = await createYardFences(scene, at);
const inPlay = new Set();
const cm = Object.assign(Object.create(ThirdPersonControllerManager.prototype), {
  activeMode: 'car', colliders: [], entities: { car: null }, getGroundHeight: groundHeight, feelHit() {}
});
cm._colliderCells = new Map();
cm._nearList = [];
const CELL = 48, cellKey = (ix, iz) => (ix + 4096) * 8192 + (iz + 4096);
// (as main.js's addColliders and removeColliders patch the player's cells)
const add = (list) => { for (const c of list) { assert.ok(!inPlay.has(c), 'a panel put in twice'); inPlay.add(c); cm.colliders.push(c); cm.refreshCollider(c); } };
const remove = (list) => {
  for (const c of list) {
    assert.ok(inPlay.delete(c), 'a panel taken out that was never put in');
    cm.colliders.splice(cm.colliders.indexOf(c), 1);
    for (let ix = Math.floor((c.minX - 16) / CELL); ix <= Math.floor((c.maxX + 16) / CELL); ix++) {
      for (let iz = Math.floor((c.minZ - 16) / CELL); iz <= Math.floor((c.maxZ + 16) / CELL); iz++) {
        const l = cm._colliderCells.get(cellKey(ix, iz)), j = l ? l.indexOf(c) : -1;
        if (j >= 0) l.splice(j, 1);
      }
    }
  }
};
for (const made of yf.built.values()) add(made.colliders);
yf.onColliders = (added, removed) => { remove(removed); add(added); };
assert.ok(yf.built.size > 0 && inPlay.size > 100, `${inPlay.size} panels near Burns Park`);
for (let i = 0; i < 40; i++) yf.update(at.x, at.z);
const near = yf.built.size, panels = inPlay.size;
assert.equal(panels, yf.count);
// every square built is within reach, and every square within reach is built
for (const [k, sq] of yf.squares) {
  const dx = Math.max(sq.sx * 500 - at.x, 0, at.x - sq.sx * 500 - 500), dz = Math.max(sq.sz * 500 - at.z, 0, at.z - sq.sz * 500 - 500);
  assert.equal(yf.built.has(k), Math.hypot(dx, dz) < yf.reach, `square ${sq.sx}, ${sq.sz}`);
}
const meshes = [], disposed = new Set();
for (const made of yf.built.values()) made.group.traverse((o) => { if (o.isMesh) { meshes.push(o); o.addEventListener('dispose', () => disposed.add(o)); } });
const one = [...yf.built.values()][0], sample = one.colliders.find((c) => c.knock);
// found by the dog's and the camera's checks while its square is here (controllers.js dogContact, dogSight)
const nudge = { x: sample.obb.cx + sample.obb.cs * 0.25, y: sample.knock.g - LIFT.lawn, z: sample.obb.cz - sample.obb.sn * 0.25 };
assert.equal(cm.dogContact({ ...nudge }, 0.3, 0.8, true), sample);
// far away: every square let go, every panel out, every mesh disposed
for (let i = 0; i < 3; i++) yf.update(at.x + 9000, at.z + 9000);
assert.equal(yf.built.size, 0);
assert.equal(inPlay.size, 0);
assert.equal(yf.count, 0);
assert.equal(scene.getObjectByName('YardFenceSquares').children.length, 0);
assert.equal(disposed.size, meshes.length, 'every mesh disposed');
for (const c of [sample]) assert.equal(c.knock.parts.length, 0);
assert.equal(cm.dogContact({ ...nudge }, 0.3, 0.8, true), null);
assert.ok([...cm._colliderCells.values()].every((l) => l.every((c) => !c.yardFence)), 'a panel left in the cells');
// back again: the same number
for (let i = 0; i < 40; i++) yf.update(at.x, at.z);
assert.equal(yf.built.size, near);
assert.equal(inPlay.size, panels);
console.log(`streaming: ${near} squares and ${panels} panels and hedges within ${yf.reach} m of Burns Park, all let go past ${yf.keep} m and back`);

// --- a car through a panel -------------------------------------------------------------------------------------------
const fence = [...inPlay].find((c) => c.knock?.kind === 'yardfence' && c.knock.height >= 1.75);
const chain = [...inPlay].find((c) => c.knock?.kind === 'chainlink');
assert.ok(fence && chain);
const sim = createKnockdowns();
const { cs, sn } = fence.obb;
assert.equal(sim.hit(fence, 4, 1500, cs, -sn), null, 'a slow car is stopped by a wood fence');
assert.ok(fence.maxY > fence.knock.g, 'still standing');
const m = new THREE.Matrix4(), before = new THREE.Matrix4();
fence.knock.parts[0].getMatrixAt(fence.knock.parts[1], before);
const r = sim.hit(fence, 12, 1500, cs, -sn);
assert.ok(r && r.keep < 1 && r.keep > 0.15, 'a fast car smashes through, losing some speed');
assert.ok(fence.maxY < -1e5, 'no longer solid');
for (let i = 0; i < 240; i++) sim.update(1 / 60);
fence.knock.parts[0].getMatrixAt(fence.knock.parts[1], m);
assert.ok(!m.equals(before) && fence.knock.landed, 'lies flat');
assert.equal(sim.hit(chain, 9, 1500, chain.obb.cs, -chain.obb.sn), null, 'chain link holds at 20 mph');
assert.ok(sim.hit(chain, 13, 1500, chain.obb.cs, -chain.obb.sn), 'and goes at 29');
console.log('a car: stopped at 9 mph, through a wood panel at 27 mph, chain link at 29');

// --- dogs and walkers --------------------------------------------------------------------------------------------------
// the player's dog's own jump (player-dog.js move/advance): up at (a + b * scale), gravity g
const dogSrc = readFileSync(new URL('../../Web/js/player-dog.js', import.meta.url), 'utf8');
const [, va, vb] = dogSrc.match(/this\.vy = \(([\d.]+) \+ ([\d.]+)\*scale\)/).map(Number);
const gravity = Number(dogSrc.match(/this\.advance\(dt,(\d+)\)/)[1]);
// a sprinting dog leaping at a fence panel from the best spot it could choose: whether it gets over
function clears(c, scale) {
  const radius = 0.14 + 0.18 * scale, speed = 7.2 + 4.65 * scale, height = 0.79 * scale;
  const ox = c.obb.cx, oz = c.obb.cz, nx = c.obb.cs, nz = -c.obb.sn, ground = c.knock?.g ?? c.maxY - 1;
  const floor = ground;
  for (let from = 0.4; from <= 4; from += 0.05) {
    const p = { x: ox - nx * (from + radius + 0.1), y: floor, z: oz - nz * (from + radius + 0.1) };
    let vy = va + vb * scale, blocked = false;
    for (let t = 0; t < 2; t += 1 / 240) {
      p.x += nx * speed / 240; p.z += nz * speed / 240;
      p.y += vy / 240 - 0.5 * gravity / 240 / 240; vy -= gravity / 240;
      if (p.y <= floor) { p.y = floor; vy = 0; }
      const was = p.x;
      if (cm.dogContact({ ...p }, radius, height, true) === c) { blocked = true; break; }
      if ((p.x - ox) * nx + (p.z - oz) * nz > radius + 0.3) break;
      void was;
    }
    if (!blocked) return true;
  }
  return false;
}
const panelOf = (h) => {
  const g = groundHeight(0, 0);
  const c = { minX: -1.9, maxX: 1.9, minZ: -0.1, maxZ: 0.1, minY: g - 0.2, maxY: g + LIFT.lawn + h, thin: true, yardFence: true,
    obb: { cx: 0, cz: 0, hx: 0.08, hz: 1.75, cs: Math.cos(Math.PI / 2), sn: Math.sin(Math.PI / 2) },
    knock: { kind: 'yardfence', x: 0, z: 0, g: g + LIFT.lawn, height: h, parts: [], down: false } };
  return c;
};
const saved = cm.colliders, savedCells = cm._colliderCells;
const scales = breeds.map((b) => b.scale), big = Math.max(...scales), small = Math.min(...scales);
for (const [h, bigOver, smallOver] of [[1.83, false, false], [1.1, true, false]]) {
  const c = panelOf(h);
  cm.colliders = [c]; cm._colliderCells = null;
  assert.equal(clears(c, big), bigOver, `a big dog and a ${h} m fence`);
  assert.equal(clears(c, small), smallOver, `a small dog and a ${h} m fence`);
  // a dog at its foot never walks through it
  assert.equal(cm.dogContact({ x: 0.1, y: c.knock.g - LIFT.lawn, z: 0 }, 0.25, 0.7, true), c);
  assert.ok(!c.stepOn, 'solid on foot');
}
// a hedge stops a walker and a dog, not a car
const hedge = [...inPlay].find((c) => c.hedge);
if (hedge) {
  assert.equal(hedge.stepOn(0, 0, 0, 'person'), false);
  assert.equal(hedge.stepOn(0, 0, 0, 'car'), true);
}
cm.colliders = saved; cm._colliderCells = savedCells;
console.log(`dogs: a 6 ft fence keeps all ${scales.length} breeds in; a 1.1 m fence is cleared by a ${big}-scale dog, not a ${small}`);
console.log('yard fences checked');
process.exit(0);
