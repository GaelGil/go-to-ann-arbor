// node Assets/Tools/check-shader-reuse.mjs (Node 22.15+). Build the real shader
// sources, without a GPU, Lamp, game assets or network requests.
import assert from 'node:assert/strict';
import { noop } from './offline-scene.mjs';

const THREE = await import('three/webgpu');
const { createPreWarBuildingMaterial, createParkLawnMaterial, createPuffMaterial, WALL_KINDS } = await import('../../Web/js/tsl-materials.js');
const { BODY_SPECS, buildCarGeometry, buildCarProxyGeometry, carAttributes, createLoftedCarMaterial } = await import('../../Web/js/cars.js');
const { drawOver } = await import('../../Web/js/terrain.js');
const { dressForSnow } = await import('../../Web/js/snow-cover.js');
const { createGardens } = await import('../../Web/js/gardens.js');
const { cartGeometry, bagGeometry, collectionFinish } = await import('../../Web/js/cart-model.js');
const { buildTreeGeometries, createLeafAtlas, TREE_SPECIES } = await import('../../Web/js/trees.js');
clearInterval(globalThis.__menorahWatch);
const { createTreeMaterial } = await import('../../Web/js/tsl-materials.js');

// The test terrain is level at zero. On the low side of a block the
// door sill should be down here too, including on unnamed shop walls.
const { beginShopBays, setShopTypes, shopWallRow, shopBayMap, shopBayStats, SHOP_BAY_COLS,
  shopCrest, shopEntries } = await import('../../Web/js/shop-types.js');
setShopTypes(null);
beginShopBays();
const downhill = { ground: 2.58, minGround: 0, storefronts: true };
const wall = (r) => shopWallRow({ x: 0, y: 0 }, { x: 16, y: 0 }, r);
const slope = wall(downhill);
assert.ok(slope > 0);
const at = slope * SHOP_BAY_COLS * 4;
assert.deepEqual(Array.from(shopBayMap.image.data.slice(at, at + 8)), [0, 0, 0, 40, 0, 0, 0, 40]);
assert.equal(wall(downhill), slope);
assert.equal(wall({ ...downhill, ground: .08 }), 0);
assert.equal(wall({ ...downhill, storefronts: false }), 0);
assert.equal(wall({ ...downhill, frontsOnly: true }), 0);
const steep = wall({ ...downhill, ground: 5.08 });
assert.equal(shopBayMap.image.data[steep * SHOP_BAY_COLS * 4 + 3], 80);
const frontage = { ground: 5.08, x: 0, z: 0, nx: 0, nz: 1, width: 16, uphill: -1 };
const first = shopEntries(frontage, steep, 1, () => 0)[0];
assert.equal(first.u, 7.2);
assert.ok(Math.abs(first.level + frontage.ground - .24) < 1e-5);
assert.equal(first.steps, 1);
const canopy = steep * SHOP_BAY_COLS * 4;
shopBayMap.image.data[canopy + 3] += 128;
shopBayMap.image.data[canopy + 7] = 255;
assert.deepEqual(shopEntries(frontage, steep, 1, () => 0), [first]);
const shop = { polygons: [{ outer: [{ x: 0, z: 0 }, { x: 16, z: 0 }] }] };
assert.equal(shopCrest(shop, 0, x => Math.abs(x - 7.2) < .01 ? 2 : 0), 2);
assert.equal(shopBayStats().signs, 0);
beginShopBays();
assert.equal(shopBayMap.image.data[at + 3], 0);

// The top of the lower roof can be at, above or below the town's
// vertical datum. In each case the same 4 m of wall is exposed.
const { createBuildingFootprints } = await import('../../Web/js/building-footprints.js');
const block = x => [{ holes: [], outer: [{ x, z: 0 }, { x, z: 8 }, { x: x + 8, z: 8 }, { x: x + 8, z: 0 }] }];
const brick = createPreWarBuildingMaterial({ boxLocal: true, footprintLocal: true, lotFronts: true });
for (const level of [30, 0, -32]) {
  const r = { cx: 4, cz: 4, ground: level - 6, height: 9.78, polygons: block(0) };
  const next = { x0: 8, x1: 16, z0: 0, z1: 8, height: 8, site: { ground: level - 8 }, polygons: block(8) };
  const group = createBuildingFootprints(brick, [r], () => [next], () => r.ground);
  const { normal, box, facadeWall } = group.children[0].geometry.attributes;
  let side = 0;
  for (let i = 0; i < normal.count; i++) if (normal.getX(i) > .99) {
    assert.equal(facadeWall.getZ(i), WALL_KINDS.lotLine);
    assert.equal(box.getZ(i), 4);
    side++;
  }
  assert.equal(side, 4);
}

// One wrapping volume for the sky only. At each low edge, check the
// stored outward gradient against the density on the opposite face.
const { LightingSystem } = await import('../../Web/js/lighting.js');
const { cloudLayer } = await import('../../Web/js/clouds.js');
const { citySunlight } = await import('../../Web/js/city-sunlight.js');
const { vec4, pass } = await import('three/tsl');
const lights = new LightingSystem(new THREE.Scene());
const volume = cloudLayer.volume;
const { width: size, data } = volume.image;
assert.equal(data.length, 4 * size ** 3);
assert.equal(size & (size - 1), 0);
for (const [axis, wrap] of [volume.wrapS, volume.wrapT, volume.wrapR].entries()) {
  assert.equal(wrap, THREE.RepeatWrapping);
  const stride = size ** axis;
  let slopes = 0;
  for (let i = 0; i < size ** 3; i++) {
    if (Math.floor(i / stride) % size) continue;
    const d = data[(i + (size - 1) * stride) * 4] - data[(i + stride) * 4];
    if (Math.abs(d) <= 2) continue;
    assert.ok((data[i * 4 + axis + 1] - 127.5) * d > 0);
    slopes++;
  }
  assert.ok(slopes > size * size / 2);
}

// Every tree still fits the envelope used for placement and collision
// clearance. The clumps of leaves must work with the shared twig shader.
const leaves = createLeafAtlas();
let oak;
for (const [kind, sp] of TREE_SPECIES.entries()) {
  for (const variant of [0, 1]) {
    const levels = buildTreeGeometries(kind, variant, leaves.tileMeters);
    const box = new THREE.Box3();
    for (const g of levels) box.union(g.userData.survey || g.boundingBox);
    for (const g of levels) {
      assert.ok(box.containsBox(g.boundingBox), sp.name + ' exceeds its measured extent');
      for (const key of ['position', 'uv', 'normal', 'aTree']) assert.ok(g.attributes[key].array.every(Number.isFinite));
      assert.ok(g.index.array.every(i => i < g.attributes.position.count));
      assert.equal(g.index.count, g.userData.triangles * 3);
    }
    if (sp.name === 'oak') oak = levels;
  }
}
const branches = createTreeMaterial(leaves.texture);
const treeModels = oak.map(g => {
  g.setAttribute('aTreeData', new THREE.InstancedBufferAttribute(new Float32Array([.3, .4, .1, 4.5]), 4));
  return new THREE.InstancedMesh(g, branches, 1);
});

const geometry = new THREE.BoxGeometry();
for (const [key, size] of Object.entries({ fade: 1, mow: 1, ground: 1, box: 4, facadeWall: 4, entry: 2 })) {
  geometry.setAttribute(key, new THREE.BufferAttribute(new Float32Array(geometry.attributes.position.count * size), size));
}

const bike = new THREE.BufferGeometry();
carAttributes(bike, 1, null);
assert.equal(bike.hasAttribute('carSnow'), false);

function car(snow) {
  const geo = buildCarProxyGeometry(BODY_SPECS.pickup);
  carAttributes(geo, 3, snow);
  return new THREE.InstancedMesh(geo, createLoftedCarMaterial(BODY_SPECS.pickup), 3);
}
const moving = car(), parked = car(1);
assert.equal(parked.material, moving.material);
assert.equal(dressForSnow(parked), 1);
assert.equal(dressForSnow(moving), 0);
const coat = parked.geometry.attributes.carSnow;
assert.equal(coat.itemSize, 4);
assert.ok(coat.array.every(x => x === 65535));
assert.equal(coat.array.BYTES_PER_ELEMENT, 2);
coat.setX(1, 255 / 65535);
assert.deepEqual([coat.getX(0), coat.getX(1), coat.getY(1), coat.getX(2)], [1, 255 / 65535, 1, 1]);
assert.ok(moving.geometry.attributes.carSnow.array.every(x => x === 0));
assert.notEqual(createLoftedCarMaterial(BODY_SPECS.pickup, 0x334455), moving.material);

const driven = new THREE.Mesh(buildCarGeometry(BODY_SPECS.pickup, false, true),
  createLoftedCarMaterial(BODY_SPECS.pickup, 0x334455, { slot: 1 }));
assert.equal(dressForSnow(driven), 1);
assert.equal(dressForSnow(driven), 0);
assert.equal(driven.geometry.hasAttribute('carSnow'), false);
assert.equal(driven.geometry.hasAttribute('paintColor'), false);

for (const forceWebGL of [true, false]) {
  const renderer = new THREE.WebGPURenderer({ forceWebGL, canvas: { width: 64, height: 64, style: {} } });
  renderer.hasFeature = () => false;
  renderer._bindings = { getSharedBindGroup: group => group };
  renderer.hasCompatibility = () => true;
  renderer.backend.renderer = renderer;
  const Builder = forceWebGL ? THREE.GLSLNodeBuilder : THREE.WGSLNodeBuilder;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
  function build(mesh) {
    const builder = new Builder(mesh, renderer);
    builder.scene = scene;
    builder.camera = camera;
    builder.material = builder.context.material = mesh.material;
    builder.build();
    return [builder.vertexShader, builder.fragmentShader];
  }
  const same = (label, a, b) => {
    const first = build(new THREE.Mesh(geometry, a)), second = build(new THREE.Mesh(geometry, b));
    for (let i = 0; i < 2; i++) assert.ok(first[i] === second[i], label + ' changed the ' + (i ? 'fragment' : 'vertex') + ' shader');
  };

  const facade = (x, y, bond) => createPreWarBuildingMaterial({ boxLocal: true, footprintLocal: true, windowRatioX: x, windowRatioY: y, bond });
  const narrow = facade(.42, .56), wide = facade(.67, .61);
  assert.notEqual(narrow, wide);
  assert.deepEqual(narrow.facadeInset.toArray(), [(1 - .42) / 2, (1 - .56) / 2]);
  assert.notDeepEqual(narrow.facadeInset, wide.facadeInset);
  same('Window proportions', narrow, wide);
  const slab = facade(.42, .56, [.92, .42, .006, 0]);
  assert.notDeepEqual(narrow.facadeBond, slab.facadeBond);
  same('Masonry joints', narrow, slab);
  same('Weathered shop rows', brick, createPreWarBuildingMaterial({
    boxLocal: true, footprintLocal: true, lotFronts: true, windowWidth: 1.9, bond: [.34, .12, .005, .5]
  }));
  same('Mowing', createParkLawnMaterial(false, { width: 3, lift: .08 }), createParkLawnMaterial(false, { width: 6, lift: .02 }));
  same('Spray', createPuffMaterial(0xf0f5f8, 0x181c1f, 2, .3), createPuffMaterial(0xe4e4e2, 0x101010, 1.6, .42));
  const lifted = height => drawOver(new THREE.MeshStandardNodeMaterial(), height);
  same('Paving depth', lifted(.012), lifted(.024));

  // One program at both viewing distances, across all the routes,
  // and one for the whole border including winter stems.
  const { rect, mat } = collectionFinish();
  const cartShapes = [cartGeometry(rect, true), cartGeometry(rect, false), bagGeometry(true), bagGeometry(false)];
  const bins = cartShapes.map(g => {
    g.setAttribute('cartTint', new THREE.InstancedBufferAttribute(new Float32Array(12), 4));
    return new THREE.InstancedMesh(g, mat, 3);
  });
  const common = (label, models) => {
    const [v, f] = build(models[0]);
    for (const mesh of models.slice(1)) {
      const [otherV, otherF] = build(mesh);
      assert.ok(v === otherV && f === otherF, label + ' generated separate programs');
    }
  };
  common('Collection', bins);
  const entry = { garden: { x: 24, z: 20, ux: 1, uz: 0, length: 12, door: 6, deck: 0, yard: 5,
    used: [[5, 7, 0, 5]], seed: .53 } };
  const lawn = { x0: 0, x1: 50, z0: 0, z1: 50, rings: [[0, 0, 50, 0, 50, 50, 0, 50]] };
  const garden = createGardens(scene, () => [entry], async () => ({ lawns: [lawn], paved: [] }), () => false, noop);
  const near = new THREE.Vector3(30, 1, 22), far = new THREE.Vector3(120, 1, 20);
  const plants = scene.getObjectByName('ResidentialGardens').children;
  common('Perennials', plants);
  garden.update(near);
  await new Promise(resolve => setImmediate(resolve));
  garden.update(near);
  const total = garden.beds.length;
  assert.ok(total > 0);
  garden.update(near);
  assert.equal(garden.beds.length, total);
  garden.update(far);
  assert.equal(garden.beds.length, 0);
  garden.dispose();

  const dusted = share => {
    const material = new THREE.MeshStandardNodeMaterial();
    material.userData.snow = share;
    assert.equal(dressForSnow(new THREE.Mesh(geometry, material)), 1);
    return material;
  };
  same('Snow amounts', dusted(.23), dusted(.67));
  const tree = build(treeModels[0]);
  for (const mesh of treeModels.slice(1)) {
    const distant = build(mesh);
    assert.ok(tree.every((src, k) => src === distant[k]), 'Tree detail created a separate shader');
  }

  const city = pass(scene, camera);
  const effect = citySunlight(camera, city.getTextureNode('depth'), lights, 0.75);
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.NodeMaterial());
  quad.material.fragmentNode = effect.volume.node;
  const [, volumeSource] = build(quad);
  assert.ok(volumeSource.includes(forceWebGL ? 'uniform sampler2DShadow' : 'textureSampleCompare'));
  assert.ok(effect.volume.getResolutionScale() < 0.31);
  quad.material.fragmentNode = vec4(effect.shade.add(effect.rays), 1);
  assert.ok(build(quad)[1].includes(forceWebGL ? 'dFdx' : 'dpdx'));
  effect.dispose();
  city.dispose();

  const [, sky] = build(lights.sky);
  assert.ok(sky.includes(forceWebGL ? 'uniform sampler3D' : 'texture_3d'));
  assert.ok(!build(new THREE.Mesh(geometry, narrow))[1].includes(forceWebGL ? 'uniform sampler3D' : 'texture_3d'));

  // Snow on the player's car uses its uniforms. Changing the coverage must
  // not require an instanced paint attribute or a different shader program.
  const mask = driven.material.userData.carSnow.value;
  mask.setScalar(0);
  const dry = build(driven);
  mask.set(1, .5, 0, .4);
  assert.deepEqual(build(driven), dry);
  assert.ok(!dry[0].includes('paintColor') && !dry[0].includes('carSnow'));
  assert.ok(dry[1].includes('65535'));
  const [vertex, fragment] = build(moving);
  assert.ok(vertex.includes('carSnow'));
  const [parkedVertex, parkedFragment] = build(parked);
  assert.ok(parkedVertex === vertex && parkedFragment === fragment, 'Parked and moving car shaders diverged');
  console.log('Passed ' + (forceWebGL ? 'GLSL' : 'WGSL') + ' material sharing and independent car snow');
}
