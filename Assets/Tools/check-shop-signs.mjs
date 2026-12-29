// node Assets/Tools/check-shop-signs.mjs [full|light|phone|xbox]
// Use real streets and tenants, with a single facade material to
// exercise bay assignment without starting the renderer.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import './offline-scene.mjs';

location.search = '?world=ann-arbor&season=12-15&tier=' + (process.argv[2] || 'full');
globalThis.Path2D = class extends Path2D { roundRect() {} arc() {} };
const THREE = await import('three/webgpu');
const { uniform } = await import('three/tsl');
const { GEO } = await import('../../Web/worlds/ann-arbor/js/city-geodata.js');
const { REAL_BUILDINGS } = await import('../../Web/js/building-geodata.js');
const { createBuildingFootprints } = await import('../../Web/js/building-footprints.js');
const { facadeSeed } = await import('../../Web/js/facade-data.js');
const { setShopTypes, beginShopBays, shopBays, signPlace, setShopAwnings, setShopOutlines } = await import('../../Web/js/shop-types.js');
const { signSites } = await import('../../Web/js/shop-mounts.js');
const { buildShopSigns } = await import('../../Web/js/shop-signs.js');
const { TIER } = await import('../../Web/js/device-tier.js');

// The same bricks, lit windows and unnamed doors even if a new shop
// earlier in their material batch changes the order of this block.
assert.equal(facadeSeed(10.25, 69.5), 451);
assert.equal(facadeSeed(9, 103), 711);
assert.notEqual(facadeSeed(-10000, 2), facadeSeed(-10000, 2.25));

const wall = Object.assign(new THREE.MeshStandardNodeMaterial(), {
  facadePier: 1.2, facadeWindowWidth: 2, facadeFloorHeight: 4, facadeInset: new THREE.Vector2(.27, .18)
});
const buildings = REAL_BUILDINGS.filter(b => b.height >= 3 && b.kind !== 1)
  .map(b => ({ ...b, ground: 0, facade: b.kind === 5 ? 8 : 1, storefronts: true }));
setShopTypes(JSON.parse(readFileSync(new URL('../../Web/data/shop-types.json', import.meta.url))));
beginShopBays();
setShopOutlines(buildings.flatMap(b => b.polygons.map(polygon => ({ polygon }))));
createBuildingFootprints(wall, buildings, () => [], () => 0);

const sites = () => signSites(GEO.signs, GEO.signs.list.length / 7, shopBays(), []);
const signs = sites();
const named = name => signs.find(s => s.name === name);
assert(signs.length > 1000);
assert.equal(new Set(signs.map(s => s.i)).size, signs.length);
for (const { mount: m, name } of signs) {
  assert([m.x, m.y, m.z, m.width, m.height].every(Number.isFinite) && m.width > 0 && m.height > 0, name);
  assert(Math.abs(Math.hypot(m.nx, m.nz) - 1) < 1e-5, name);
}
// One name across two bays, or two short names sharing one lintel.
assert.equal(signs.filter(s => s.name === 'TeaHaus').length, 1);
assert(named('TeaHaus').mount.span);
assert.equal(named('Crazy Wisdom Tearoom').label, 'Tearoom');
const a = named('Alley Bar').mount, b = named('Pacific Rim').mount;
assert(a.shared && b.shared);
assert(Math.hypot(a.x - b.x, a.z - b.z) > (a.width + b.width) / 2);
assert.equal(named("Joe's Pizza").bay.row, named('Wax Loft').bay.row);
assert.notEqual(named("Joe's Pizza").bay.col, named('Wax Loft').bay.col);

// A cloth valance takes one print, registered to its front surface.
const { i } = named("Joe's Pizza"), p = signPlace(i);
const awning = { x: p.x + p.nx * .57, z: p.z + p.nz * .57, y: 3.05, d: 6, ry: Math.atan2(-p.nz, p.nx),
  colorIdx: 3, canopy: { top: 3.2, out: 1.5, height: .49 } };
setShopAwnings([awning]);
const cloth = sites().filter(s => s.mount.cloth);
assert.equal(cloth.length, 1);
assert.equal(cloth[0].i, i);
const m = cloth[0].mount;
assert(Math.abs(m.y - 2.955) < 1e-6 && m.height < .49 && m.width < awning.d);
assert(Math.abs((m.x - p.x) * p.nx + (m.z - p.z) * p.nz - 1.339) < 1e-5);

// Joined campus wings need their exposed front, clear of the party
// wall behind it. Use the survey outline and the actual wall builder.
const campus = buildings.filter(b => b.kind === 5 && (
  (b.cx === 1613.75 && b.cz === -110.25) || (b.cx === 1653.5 && b.cz === 4842.5)));
const faces = [];
createBuildingFootprints(wall, campus.map(b => ({ ...b, storefronts: false })), () => [], () => 0, faces);
const fronts = faces.filter(f => f.tenant);
assert.equal(fronts.length, 2);
for (const f of fronts) {
  assert(f.nz > .98 && f.height > .4);
  assert.equal(f.z, f.tenant === 'Markley Dining Hall' ? -101.5 : 4849.5);
}

// The 12 businesses in house-shaped buildings share the sign atlas,
// but fit their own walls, porch roofs and canvas as the houses load.
const { registerHouseSigns } = await import('../../Web/js/house-signs.js');
const { buildHouses, setRoofShapes, setBuildingLooks, setLidarRoofs, readLidarRoofs } = await import('../../Web/js/houses.js');
globalThis.__menorahWatch?.unref();
const houses = REAL_BUILDINGS.filter(b => b.kind === 1).map(b => ({ ...b, ground: 0, minGround: 0 }));
const bands = [];
registerHouseSigns(houses, GEO.signs, bands);
assert.equal(bands.length, 12);
assert.equal(bands.filter(b => b.cloth).length, 5);
const data = name => readFileSync(new URL('../../Web/data/' + name, import.meta.url));
setRoofShapes(JSON.parse(data('roof-shapes.json')));
setBuildingLooks(JSON.parse(data('building-looks.json')));
setLidarRoofs(await readLidarRoofs(data('lidar-roofs.bin.gz')));
const made = buildHouses(houses.filter(h => h.outlet), null, { quiet: true });
const { shopMounts } = made.userData;
assert.deepEqual(new Set(shopMounts.map(m => m.i)), new Set(bands.map(b => b.i)));

// Trace a small grid across each full print area. A single hit in the
// middle misses a floating end or the trim clipping a corner.
const solids = made.children.filter(o => o.name === 'HouseWalls' || o.name === 'HouseRoofs');
const ray = new THREE.Raycaster();
ray.far = .23;
for (const { i, x, y, z, nx, nz, width, height } of shopMounts) {
  const band = bands.find(b => b.i === i);
  assert(width > 2 && height > .2 && Math.abs(Math.hypot(nx, nz) - 1) < .0001, band.tenant);
  ray.ray.direction.set(-nx, 0, -nz);
  for (const u of [-.48, 0, .48]) for (const v of [-.4, 0, .4]) {
    ray.ray.origin.set(x + nx * .15 + nz * u * width, y + v * height, z + nz * .15 - nx * u * width);
    const hit = ray.intersectObjects(solids, false)[0];
    assert(hit && Math.abs(hit.distance - (band.cloth ? .163 : .15)) < .001, band.tenant);
  }
}

const group = new THREE.Group();
const ctx = document.createElement('canvas').getContext('2d');
ctx.measureText = text => ({ width: text.length * 62, actualBoundingBoxAscent: 72, actualBoundingBoxDescent: 16 });
const shop = buildShopSigns(group, uniform(.5), bands);
assert.equal(shop.count, signs.length);
assert.equal(group.children.length, 2);
shop.attachHomes(made);
shop.attachHomes(made);
const letters = made.children.filter(o => o.name === 'HouseLetters');
assert.equal(letters.length, 1);
assert.equal(letters[0].material, group.getObjectByName('ShopSignFaces').material);
const layers = TIER.name === 'full' ? 4 : TIER.name === 'light' ? 3 : 1;
assert.equal(letters[0].geometry.attributes.position.count, (5 + 7 * layers) * 6);
// Each tenant contributes only the prints attached to its wall or cloth.
// A category sign projecting over the pavement would add extra faces.
const mounted = signSites(GEO.signs, GEO.signs.list.length / 7, shopBays(), bands);
const prints = mounted.reduce((n, { mount }) => n + (mount.cloth ? 1 : layers), 0);
assert.equal(group.getObjectByName('ShopSignFaces').geometry.attributes.position.count +
  letters[0].geometry.attributes.position.count, prints * 6);
const A = new THREE.Vector3(), B = A.clone(), C = A.clone(), N = A.clone();
let triangles = 0;
for (const mesh of [...group.children, ...letters]) {
  const { position, normal, uv } = mesh.geometry.attributes;
  triangles += position.count / 3;
  for (let i = 0; i < position.count; i += 3) {
    A.fromBufferAttribute(position, i);
    B.fromBufferAttribute(position, i + 1).sub(A);
    C.fromBufferAttribute(position, i + 2).sub(A);
    assert(B.cross(C).normalize().dot(N.fromBufferAttribute(normal, i)) > .999, mesh.name);
  }
  if (!uv) continue;
  assert(uv.array.every(t => t >= 0 && t <= 1));
  const { image, format } = mesh.material.map;
  if (TIER.name === 'phone') {
    assert.equal(format, THREE.RedFormat);
    assert(image.data.byteLength <= 4.5e6);
  } else assert(image.width * image.height <= (TIER.name === 'full' ? 26e6 : 6.5e6));
}
assert(triangles < 110000);
console.log(TIER.name, signs.length, 'signs,', triangles, 'triangles,', shopMounts.length, 'house signs on their surfaces');
