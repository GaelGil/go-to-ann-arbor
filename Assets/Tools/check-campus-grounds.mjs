// node Assets/Tools/check-campus-grounds.mjs
import './offline-scene.mjs';
import assert from 'node:assert/strict';
globalThis.Path2D = class extends Path2D { roundRect() {} arc() {} closePath() {} };
const THREE = await import('three/webgpu');
const { buildCityGrid } = await import('../../Web/js/city-grid.js');
const { loadYardData, squareYards } = await import('../../Web/js/yards.js');
const { MALL_LAWNS, STADIUM_GATES, EAST_WALK, DIAG_BRICK } = await import('../../Web/js/campus-grounds.js');
globalThis.__menorahWatch?.unref();

// Load the actual survey tiles spanning the gates, the Diag and Ingalls.
await loadYardData();
const yards = { lawns: [], driveways: [], cuts: [] };
const seen = new Set();
for (const key of [-99998, -99997, 2, 3, 100000, 200000]) {
  const square = await squareYards(key);
  for (const rings of square.driveways) {
    const id = rings[0].toString();
    if (seen.has(id)) continue;
    seen.add(id);
    yards.driveways.push(rings);
  }
}
function inside(ring, x, z) {
  let odd = false;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const a = ring[i], b = ring[i+1], c = ring[j], d = ring[j+1];
    if ((b > z) !== (d > z) && x < (c - a) * (z - b) / (d - b) + a) odd = !odd;
  }
  return odd;
}
const paved = (x, z) => yards.driveways.some(r => inside(r[0], x, z) && !r.some((h, i) => i && inside(h, x, z)));
for (const { outline } of STADIUM_GATES) for (const { x, z } of outline) assert.ok(paved(x, z), 'gate on lawn');
for (const ring of [DIAG_BRICK, EAST_WALK]) {
  for (let i = 0; i < ring.length; i += 2) assert.ok(paved(ring[i], ring[i+1]), 'brick edge on lawn');
}
// Walk the X, long sides and cross walk of Ingalls.
for (const [x, z, u, v] of [[819,-60,848,-10],[848,-60,820,-10],[820,-4,825,98],[849,-57,849,93],[800,36.9,863,36]]) {
  for (let i = 0; i <= 100; i++) {
    assert.ok(!MALL_LAWNS.some(r => inside(r, x+(u-x)*i/100, z+(v-z)*i/100)), 'grass blocking the mall');
  }
}

const scene = new THREE.Scene();
await buildCityGrid(scene, yards);
const group = scene.getObjectByName('CityGrid');
for (const name of ['DiagMStone','DiagBlockM']) {
  const mesh = group.getObjectByName(name);
  assert.equal(mesh.material.userData.snowSurface, 'walk');
  const { position, normal } = mesh.geometry.attributes;
  assert.ok(position.array.every(Number.isFinite));
  for (let i = 0; i < normal.count; i++) assert.ok(normal.getY(i) > .999, name + ' must lie flush');
}
// Check how the two compound stadium polygons came through the real material classifier.
let north = false, south = false, diag = false;
const courses = new Set();
for (const m of group.children) {
  const uv = m.geometry?.attributes.uv;
  if (!uv || m.material?.userData.snowSurface !== 'walk') continue;
  const p = m.geometry.attributes.position;
  for (let i = 0; i < uv.count; i++) {
    const x = p.getX(i), z = p.getZ(i), style = uv.getX(i);
    if (style === 6) {
      assert.ok(Math.hypot(x+25, z-1545) < 450, 'stadium asphalt outside the grounds');
      if (z < 1400) north = true;
      if (z > 1650) south = true;
    }
    if (style === 5) courses.add(uv.getY(i));
    if (style === 3 && Math.hypot(x-839, z-300) < 55) diag = true;
  }
}
assert.ok(north && south && diag);
assert.equal(courses.size, 4, 'brick courses must follow all four gates');
console.log('Campus paving, walkways, stadium approach materials and bronze inlay passed');
