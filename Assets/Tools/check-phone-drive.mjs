// node Assets/Tools/check-phone-drive.mjs
import assert from 'node:assert/strict';
import './offline-scene.mjs';
location.search = '?world=ann-arbor&season=12-17&tier=phone';

const THREE = await import('three/webgpu');
const { createVertexPacker, unpackVertices, packGroundTile, readGroundTile } = await import('../../Web/js/vertex-pack.js');
const pack = createVertexPacker();
const { MOBILE } = await import('../../Web/js/device-tier.js');
const { measureScene } = await import('../../Web/js/memory-report.js');
const { gpuOnly, packedBuffer, releaseUploaded } = await import('../../Web/js/gpu-only.js');
const { detailRange, setupSceneCulling, updateSceneCulling } = await import('../../Web/js/scene-culling.js');
const { buildSnowBanks } = await import('../../Web/js/snow-banks.js');
const { createPedestrianRoutes } = await import('../../Web/js/pedestrian-routes.js');
const { createRigDrawer } = await import('../../Web/js/trailers.js');
const { createPoliceHeli } = await import('../../Web/js/police-heli.js');
const { staticGrid, segmentGrid } = await import('../../Web/js/static-grid.js');
const { drivewayCuts } = await import('../../Web/js/driveway-cuts.js');
const { loadYardData } = await import('../../Web/js/yards.js');
const { loadDriveways, paved } = await import('../../Web/js/houses.js');
const { lettering } = await import('../../Web/js/metalwork.js');
const { streamGround, streamFromSquares, streamNear } = await import('../../Web/js/terrain.js');
globalThis.__menorahWatch?.unref();
assert.ok(MOBILE);

// A smaller backing store must leave every printed panel in the same
// place, including when an atlas wraps to the next row.
{
  const { map, tile } = lettering('Test panels', 1024, 512);
  assert.equal(map.image.width, 512);
  assert.equal(map.image.height, 256);
  tile(768, 80, () => {});
  assert.deepEqual(tile(320, 104, (_, w, h) => {
    assert.equal(w, 312);
    assert.equal(h, 96);
  }), [4 / 1024, 84 / 512, 312 / 1024, 96 / 512]);
  assert.equal(lettering('Small print', 384, 256).map.image.width, 384);
}

// The fixed city index includes the last cell at each edge. Junctions
// keep both overlapping segments and the previous tie-breaking order.
{
  const empty = staticGrid(32, () => {});
  assert.equal(empty.cell(0, 0), -1);
  assert.equal(empty.ids.length, 0);
  const { cell, start, ids, data } = segmentGrid(40, add => {
    add(-79, -40, 39.5, -40, .5, 25);
    add(0, -80, 0, 80, 1, 35);
    add(80, 80, 90, 85, 0, 30);
  });
  const tags = (x, z) => {
    const k = cell(x, z);
    return k < 0 ? [] : Array.from(ids.subarray(start[k], start[k + 1]), i => data[i + 5]);
  };
  assert.deepEqual(tags(-79, -41), [25]);
  assert.deepEqual(tags(0, -40), [25, 35]);
  assert.deepEqual(tags(40, -40), [25]);
  assert.deepEqual(tags(40, 40), []);
  assert.deepEqual(tags(90, 85), [30]);
  assert.deepEqual(tags(-81, -41), []);
  const cuts = drivewayCuts(new Float32Array([39, -40, -1, 0, 4]));
  assert.ok(cuts.near(41, -40));
  assert.ok(!cuts.near(41, -40, 1.9));
  assert.ok(cuts.onDrive(74.9, -39, 36));
  assert.ok(!cuts.onDrive(74.9, -37, 36));
  assert.ok(!cuts.onDrive(75.1, -39, 36));
  assert.ok(cuts.onDrive(75.1, -39, 36, .2));
}

// The house builder also needs the surveyed paving behind the curb.
// A failed tile read resolves to empty cells, so check actual points on
// each side of Main instead of just waiting for the promise.
{
  await loadYardData();
  await loadDriveways(-23, 228, 520);
  assert.ok(paved(-340, 157, false));
  assert.ok(paved(-450, -287, false));
  assert.ok(paved(155, 484, false));
  assert.ok(!paved(-23, 228, true));
}

// Long literal and match lengths, 16- and 32-bit index wraparound, offsets,
// and attributes still waiting when a larger one reuses the same workspace.
{
  let seed = 137;
  const noise = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 24;
  const samples = [new Uint8Array(130107), new Uint16Array(97001), new Uint32Array(131072)];
  const literal = Uint8Array.from({ length: 8193 }, noise);
  assert.equal(pack(literal, false), null);
  samples[0].set(literal, 7);
  samples[0].set(literal, 65543);
  for (const a of samples.slice(1)) for (let j = 0; j < a.length; j++) a[j] = j % 7 ? j * 3 : -1;
  const held = samples.map(a => pack(a, a.BYTES_PER_ELEMENT > 1));
  samples.forEach((a, i) => {
    const view = new a.constructor(a.length + 4).subarray(2, -2);
    unpackVertices(held[i], view, a.BYTES_PER_ELEMENT > 1);
    assert.deepEqual(view, a);
  });
}

// With storage blocked, the same ground tile must survive multiple
// cuts, be transferable to a worker and leave a concurrent cut intact.
{
  const count = 640;
  const flat = { count, attrs: [
    { name: 'position', itemSize: 3, array: Float32Array.from({ length: count * 3 }, (_, i) => i % 95 * .25) },
    { name: 'normal', itemSize: 3, array: new Int8Array(count * 3).fill(-127), normalized: true },
    { name: 'walk', itemSize: 1, array: new Uint8Array(count).fill(5) }
  ] };
  const saved = structuredClone(flat);
  const packed = packGroundTile(flat, pack);
  assert.ok(packed.attrs[0].array.byteLength < flat.attrs[0].array.byteLength);
  assert.deepEqual(saved, flat);
  const read = readGroundTile(packed);
  assert.deepEqual(structuredClone(read), flat);
  read.attrs[0].array.fill(1);
  assert.deepEqual(readGroundTile(packed), flat);
}

// Independent tints and transforms, a single readable truck shape.
{
  const rigs = new THREE.Group(), parked = new THREE.Group();
  const moving = createRigDrawer(rigs, { rollback: 2 });
  const still = createRigDrawer(parked, { rollback: 1 }, { parked: true });
  moving.begin();
  moving.draw('rollback', 1, 0, 0, 0, 0, 0, [1, 0, 0]);
  still.begin();
  still.draw('rollback', 2, 0, 0, 0, 0, 0, [0, 1, 0]);
  const a = rigs.children[0], b = parked.children[0];
  assert.equal(a.geometry.attributes.position, b.geometry.attributes.position);
  assert.ok(a.geometry.index?.count && a.geometry.attributes.normal.normalized);
  assert.equal(a.geometry.attributes.tint.getX(0), 1);
  assert.equal(b.geometry.attributes.tint.getX(0), 0);
  assert.equal(b.instanceMatrix.array[12], 2);
  assert.ok(Number.isFinite(b.boundingSphere.radius));
}

// An unvisited mesh doesn't inflate during measurements. First access is
// lossless, subsequent writes work normally and the upload releases it.
{
  const root = new THREE.Group(), g = new THREE.BufferGeometry();
  const pos = new Float32Array(12288);
  for (let i = 0; i < pos.length; i++) pos[i] = (i % 22 - 11) / 7;
  const a = new THREE.BufferAttribute(pos, 3);
  const b = new THREE.BufferAttribute(new Uint16Array(8192), 1);
  const changing = new THREE.BufferAttribute(pos.slice(), 3).setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('position', a);
  g.setAttribute('changing', changing);
  g.setIndex(b);
  root.add(new THREE.Mesh(g), new THREE.Mesh(g));
  gpuOnly(root, { pack });
  const m = measureScene(root);
  assert.ok(packedBuffer(a) && packedBuffer(b));
  assert.ok(!packedBuffer(changing));
  assert.equal(m.vertexMB * 1048576, pos.byteLength * 2 + b.count * 2);
  assert.ok(m.scriptMB < m.vertexMB * .6);
  const restored = a.array;
  assert.deepEqual(new Uint8Array(restored.buffer), new Uint8Array(pos.buffer));
  assert.ok(!packedBuffer(a));
  assert.equal(a.array, restored);
  assert.ok(Object.getOwnPropertyDescriptor(a, 'array').writable);
  const fresh = new Uint16Array(b.count).fill(23);
  b.array = fresh;
  assert.equal(b.array, fresh);
  assert.ok(!packedBuffer(b));
  const data = new WeakMap([[a, { buffer: {} }]]);
  assert.equal(releaseUploaded({ backend: { data } }), pos.byteLength);
  assert.equal(a.array.length, 0);
  assert.equal(b.array, fresh);
  assert.equal(measureScene(root).vertexMB, m.vertexMB);
}

// Gameplay owns the original indices, even for moving equipment.
{
  const root = new THREE.Group();
  const props = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 2);
  props.userData.cullDistance = 1000;
  props.setMatrixAt(0, new THREE.Matrix4().makeTranslation(90, 0, 0));
  props.setMatrixAt(1, new THREE.Matrix4().makeTranslation(2100, 0, 0));
  detailRange(props);
  root.add(props);
  setupSceneCulling(root, [root]);
  const eye = new THREE.Vector3(), draw = root.children[0];
  updateSceneCulling(eye);
  assert.equal(draw.count, 1);
  assert.equal(draw.instanceMatrix.array[12], 90);
  props.setMatrixAt(1, new THREE.Matrix4().makeTranslation(30, 0, 0));
  props.instanceMatrix.needsUpdate = true;
  updateSceneCulling(eye);
  assert.equal(draw.count, 2);
  assert.equal(draw.instanceMatrix.array[28], 30);
  updateSceneCulling(eye.set(2200, 0, 0));
  assert.equal(draw.visible, false);
}

// Parked aircraft can come back into view at the airport and still
// fly a pursuit even when the player is nowhere near the airport.
{
  const scene = new THREE.Scene();
  const heli = createPoliceHeli(scene);
  const root = scene.getObjectByName('PoliceHelicopter');
  heli.camera = new THREE.PerspectiveCamera();
  heli.home = { x: 100, y: 2, z: 6075, heading: 0 };
  heli.rest();
  assert.ok(!root.visible);
  assert.ok(heli.nearest(101, 6075, 4));
  heli.camera.position.set(101, 5, 6076);
  heli.rest();
  assert.ok(root.visible);
  heli.camera.position.set(0, 5, 0);
  heli.rest();
  assert.ok(!root.visible);
  heli.update(.016, true, { x: 0, z: 0, vx: 0, vz: 1 });
  assert.ok(heli.active && root.visible);
  assert.equal(heli.nearest(101, 6075, 4), null);
  heli.reset();
  assert.ok(!root.visible);
}

// Culling never removes a jump or puts a parked car in a snow heap.
{
  const root = new THREE.Group(), banks = buildSnowBanks(root);
  const lots = root.getObjectByName('Lot snow heaps');
  setupSceneCulling(root, [root]);
  const first = banks.heaps[0];
  banks.show(1);
  const top = banks.top(first.x, first.z);
  assert.ok(Number.isFinite(top));
  updateSceneCulling(new THREE.Vector3(first.x, first.g, first.z));
  const count = lots.children.reduce((n, m) => n + m.count, 0);
  assert.ok(count > 0 && count < banks.heaps.length / 5);
  updateSceneCulling(new THREE.Vector3(30000, 0, 30000));
  assert.ok(lots.children.every(m => !m.visible));
  assert.equal(banks.top(first.x, first.z), top);
  assert.ok(banks.keepOut(first.x, first.z));
  banks.show(0);
  assert.equal(banks.top(first.x, first.z), -Infinity);
}

// A path meets the middle of another just across a cell boundary.
// Repeated survey points don't shift the segment number in the index.
{
  const paths = [[1, 2, 20, 720, 20, 720, 63, 720], [1, 2, 65, 680, 65, 720, 65, 755]];
  const routes = createPedestrianRoutes({}, null, paths);
  const [start] = routes.trailsNear(62, 720, 1, []);
  assert.equal(start.ax, 20);
  const up = routes.next(start, 1, 65, 755);
  assert.equal(up.at(-1).track.az, 720);
  assert.equal(up.at(-1).dir, 1);
  assert.equal(routes.next(start, 1, 65, 680).at(-1).dir, -1);
  const near = routes.trailsNear(64, 720, 80, []);
  assert.equal(near.length, 3);
  assert.ok(near.includes(start) && near.includes(up.at(-1).track));
}

// Exercise the real WebGL pipeline with a driver that needs two frames.
// A second chunk shares its shaders and gets disposed mid-link.
{
  const backend = new THREE.WebGLBackend(), callbacks = [], deleted = new Set();
  const raf = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = f => callbacks.push(f);
  let ready = false, linked = 0;
  backend.gl = {
    createProgram: () => ({}), attachShader() {}, linkProgram() {}, detachShader() {},
    deleteProgram(p) { deleted.add(p); }, deleteShader(s) { deleted.add(s); },
    LINK_STATUS: 1, isContextLost: () => false,
    getProgramParameter(p, name) {
      assert.ok(!deleted.has(p));
      if (name === 1) { linked++; return true; }
      return ready;
    }
  };
  backend.parallel = { COMPLETION_STATUS_KHR: 2 };
  backend.releaseShaders = true;
  backend.state = { useProgram() {} };
  backend._setupBindings = () => {};
  const vertexProgram = {}, fragmentProgram = {};
  backend.set(vertexProgram, { shaderGPU: {} });
  backend.set(fragmentProgram, { shaderGPU: {} });
  const object = () => ({
    pipeline: { vertexProgram, fragmentProgram },
    scene: { userData: { linkInBackground: true } },
    getBindings: () => []
  });
  const a = object(), b = object();
  backend.createRenderPipeline(a, null);
  backend.createRenderPipeline(b, null);
  assert.equal(linked, 0);
  assert.equal(backend.get(a.pipeline).pipeline, undefined);
  backend.destroyPipeline(b.pipeline);
  assert.equal(deleted.size, 1);
  ready = true;
  for (const resume of callbacks.splice(0)) resume();
  assert.ok(backend.get(a.pipeline).pipeline);
  assert.equal(linked, 1);
  assert.equal(deleted.size, 3);
  assert.ok(!backend.data.has(b.pipeline));
  backend.destroyPipeline(a.pipeline);
  assert.equal(deleted.size, 4);

  // compileAsync must still wait for outstanding links before hiding
  // the loading screen, including a program disposed while it waits.
  const reset = () => {
    backend.set(vertexProgram, { shaderGPU: {} });
    backend.set(fragmentProgram, { shaderGPU: {} });
    return object();
  };
  const compiling = reset(), removed = object(), promises = [];
  ready = false;
  backend.createRenderPipeline(compiling, promises);
  backend.createRenderPipeline(removed, promises);
  assert.equal(promises.length, 2);
  assert.equal(callbacks.length, 2);
  backend.destroyPipeline(removed.pipeline);
  for (const resume of callbacks.splice(0)) resume();
  assert.equal(callbacks.length, 1);
  ready = true;
  callbacks.shift()();
  await Promise.all(promises);
  assert.ok(backend.get(compiling.pipeline).pipeline);
  assert.ok(!backend.data.has(removed.pipeline));
  assert.equal(linked, 2);

  // A non-opted-in scene and a browser without the extension must
  // both be ready to draw on this frame.
  const normal = reset();
  normal.scene.userData = {};
  backend.createRenderPipeline(normal, null);
  assert.ok(backend.get(normal.pipeline).pipeline);
  backend.parallel = null;
  const fallback = reset();
  backend.createRenderPipeline(fallback, null);
  assert.ok(backend.get(fallback.pipeline).pipeline);
  assert.equal(linked, 4);
  assert.equal(callbacks.length, 0);
  globalThis.requestAnimationFrame = raf;
}

// A big triangle between two small ones. Splitting the longest edge
// must preserve the complete surface, vertex order and interpolated UVs.
{
  const points = [[2,2], [2,6], [6,2], [30,30], [30,446], [446,30], [450,450], [450,458], [458,450]];
  const g = new THREE.BufferGeometry();
  g.setAttribute('uv', new THREE.Float32BufferAttribute(points.flat(), 2));
  g.setAttribute('position', new THREE.Float32BufferAttribute(points.flatMap(([x,z]) => [x, 0, z]), 3));
  streamGround(350, 250, 250);
  const layer = streamFromSquares('Ground', {
    name: 'Test', key: 'cut', squares: [0], make: () => g, look: { material: new THREE.MeshBasicMaterial() }
  });
  await streamNear([layer]);
  const { position: p, uv } = layer.built.get(0).geometry.attributes;
  assert.ok(p.count > 9 && p.count === uv.count);
  assert.equal(p.getX(0), 2);
  assert.equal(p.getX(p.count - 1), 458);
  let area = 0;
  for (let i = 0; i < p.count; i++) {
    assert.equal(p.getX(i), uv.getX(i));
    assert.equal(p.getZ(i), uv.getY(i));
    const j = i % 3 === 2 ? i - 2 : i + 1;
    assert.ok(Math.hypot(p.getX(j) - p.getX(i), p.getZ(j) - p.getZ(i)) <= 200);
    area += p.getX(j) * p.getZ(i) - p.getX(i) * p.getZ(j);
  }
  assert.equal(area, 4 ** 2 + 416 ** 2 + 8 ** 2);
}

console.log('Phone drive checked: ground, geometry, culling, snow heaps, trail joins and background links.');
