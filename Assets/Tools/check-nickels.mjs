// node Assets/Tools/check-nickels.mjs [full|light|slow|phone|xbox]
// Build the actual landmark and test the walk on the flat offline terrain.
import assert from 'node:assert/strict';
import './offline-scene.mjs';

location.search = '?world=ann-arbor&tier=' + (process.argv[2] || 'full');
globalThis.Path2D = class extends Path2D { roundRect() {} arc() {} };
const THREE = await import('three/webgpu');
const { buildMoreLandmarks, buildWalkIns } = await import('../../Web/js/more-landmarks.js');
const { dressForSnow } = await import('../../Web/js/snow-cover.js');
const { ThirdPersonControllerManager } = await import('../../Web/js/controllers.js');
const { LIFT } = await import('../../Web/js/ground-lifts.js');
globalThis.__menorahWatch?.unref();

const group = new THREE.Group(), colliders = [], bands = [], covered = [];
const built = buildMoreLandmarks(group, colliders, [], [], bands, covered);
assert(built.includes('Nickels Arcade'));
const L = Math.hypot(80.75, 1.25), dx = 80.75 / L, dz = -1.25 / L;
const local = (x, z) => [(x - 535.5) * dx + (z - 141) * dz, (z - 141) * dx - (x - 535.5) * dz];
const floor = LIFT.lawn + .04;
const point = (u, v) => ({ x: 535.5 + dx * u - dz * v, y: floor, z: 141 + dz * u + dx * v });
// The arcade is weatherproof without creating a room, door or destination.
const gallery = buildWalkIns(new THREE.Group(), [], covered);
assert.equal(gallery.entrances().length, 0);
const roofs = gallery.shelters();
const dry = ({ x, z }, y) => roofs.some(r => y > r.y0 && y < r.y1 &&
  r.planes.every(([nx, nz, d]) => x * nx + z * nz <= d));
for (const u of [0, L / 2, L]) {
  for (const v of [-4, 0, 4]) assert(dry(point(u, v), 1.6), 'Missing weather cover at ' + [u, v]);
  assert(!dry(point(u, 0), 12.5), 'Shelter above the roof');
}
for (const u of [-1, L + 1]) assert(!dry(point(u, 0), 1.6), 'Shelter extends onto the sidewalk');
const cm = Object.assign(Object.create(ThirdPersonControllerManager.prototype), { nearColliders: () => colliders });
for (let u = 0; u <= L; u += .25) {
  for (const v of [-1.1, 0, 1.1]) {
    const p = point(u, v);
    assert(cm.canStandAt(p), 'Blocked aisle at ' + [u, v]);
    assert(!cm.solidAt(p.x, p.y + 1.64, p.z), 'Blocked eye line at ' + [u, v]);
  }
  for (const v of [-2.8, 2.8]) assert(!cm.canStandAt(point(u, v)), 'Missing shop wall at ' + [u, v]);
}
const signs = bands.filter(b => {
  const [u, v] = local(b.x, b.z);
  return u > -1 && u < L + 1 && Math.abs(v) < 10.1;
});
assert.equal(signs.length, 4);
assert(signs.every(b => Math.abs(local(b.x, b.z)[1]) - b.width / 2 > 2.4));

let area = 0;
assert(dressForSnow(group) > 0);
for (const name of ['TileAndGlass', 'Rooms', 'Lamps', 'WindowGlass']) {
  const mesh = group.getObjectByName('Nickels' + name);
  assert(mesh, name);
  assert(!mesh.material.userData.snowDressed, 'Snow settled on ' + name);
  const { position: pos, ...attrs } = mesh.geometry.attributes;
  assert(pos.count > 0 && pos.array.every(Number.isFinite));
  for (const a of Object.values(attrs)) {
    assert.equal(a.count, pos.count);
    assert(a.array.every(Number.isFinite));
  }
  if (name === 'WindowGlass') assert(mesh.material.transparent && !mesh.material.depthWrite);
  if (name === 'TileAndGlass') assert(attrs.uv.array.every(u => u >= 0 && u <= 1));
  for (let i = 0; i < pos.count; i++) {
    const [u, v] = local(pos.getX(i), pos.getZ(i));
    const y = pos.getY(i);
    if (Math.abs(v) < 2.05 && y < 2.5) {
      assert(name === 'TileAndGlass' && Math.abs(y - floor) < .001, 'Object in aisle at ' + [name, u, v, y]);
    }
    if (name !== 'TileAndGlass' || i % 3 || Math.abs(v) > 2.401 || Math.abs(y - floor) > .001) continue;
    assert([i + 1, i + 2].every(k => Math.abs(pos.getY(k) - floor) < .001), 'Step in the floor');
    const ax = pos.getX(i), az = pos.getZ(i);
    const cross = (pos.getZ(i + 1) - az) * (pos.getX(i + 2) - ax) - (pos.getX(i + 1) - ax) * (pos.getZ(i + 2) - az);
    assert(cross > 0, 'Inverted or degenerate floor panel');
    area += cross / 2;
  }
}
assert(Math.abs(area - (L + 1) * 4.8) < .01, 'Unexpected tile coverage ' + area);
console.log('Nickels Arcade OK, clear walk between both streets, four exterior bands, ' + area.toFixed(2) + ' m² of floor');
