// node Assets/Tools/check-detached-garages.mjs [full|light|phone|xbox]
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import './offline-scene.mjs';

location.search = '?world=ann-arbor&season=11-21&tier=' + (process.argv[2] || 'full');
const { REAL_BUILDINGS } = await import('../../Web/js/building-geodata.js');
const { detachedGarage } = await import('../../Web/js/detached-garages.js');
const { LIFT } = await import('../../Web/js/ground-lifts.js');
const { buildHouses, houseFarLook, setLidarRoofs, readLidarRoofs, setBuildingLooks, setRoofShapes } =
  await import('../../Web/js/houses.js');
globalThis.__menorahWatch?.unref();
const data = name => readFileSync(new URL('../../Web/data/' + name, import.meta.url));
setRoofShapes(JSON.parse(data('roof-shapes.json')));
setBuildingLooks(JSON.parse(data('building-looks.json')));
setLidarRoofs(await readLidarRoofs(data('lidar-roofs.bin.gz')));

const at = (x, z) => REAL_BUILDINGS.find(b => b.cx === x && b.cz === z);
const hutchins = [at(-763.5, 961.5), at(-762.5, 1140.25)];
for (const home of [at(-747.25, 965.5), at(-746, 1143.25)]) {
  assert.ok(home && !detachedGarage(home) && !houseFarLook(home).garage);
}
for (const bay of hutchins) {
  assert.ok(bay && detachedGarage(bay));
  assert.ok(!detachedGarage({ ...bay, kind: 2 }));
}
assert.equal(houseFarLook(hutchins[1]).eave, 4.1);
assert.ok(houseFarLook(hutchins[1]).rise > 3);

const garages = REAL_BUILDINGS.filter(detachedGarage);
assert.equal(garages.length, 1671);
for (const b of garages) {
  const r = { ...b, ground: 0, minGround: 0, collider: { maxY: 0 } };
  const far = houseFarLook(r);
  assert.ok(far.garage && far.area >= 45);
  const group = buildHouses([r], null, { quiet: true });
  assert.ok(!group.userData.shopMounts?.length);
  assert.ok(!group.getObjectByName('PorchSteps') && !group.getObjectByName('HouseNumbers'));
  const { wallInfo: w, houseInfo: h, normal } = group.getObjectByName('HouseWalls').geometry.attributes;
  let doors = 0;
  for (let i = 0; i < w.count; i++) {
    assert.equal(w.getW(i), 3); // blank, no house windows or front doors
    if (h.getZ(i) < 0 || w.getX(i) !== 0 || w.getY(i) >= 0) continue;
    const width = h.getW(i) - h.getZ(i);
    assert.ok(width >= 2.199 && h.getY(i) >= 2.219, 'bay width or headroom');
    if (hutchins.includes(b)) assert.ok(normal.getX(i) > .99 && Math.abs(width - 5.6) < .02);
    doors++;
  }
  assert.equal(doors, 1, 'one vehicle opening facing the driveway');
  const [roof] = r.collider.roofs;
  assert.equal(r.collider.roofs.length, 1);
  assert.equal(roof.top, far.eave + LIFT.lawn);
  assert.ok(Math.abs(roof.rh - far.rise) < 1e-6);
  assert.equal(r.collider.wall.hex, far.wall);
}
console.log(garages.length, 'detached garages, both Hutchins houses and both roof distances checked');
