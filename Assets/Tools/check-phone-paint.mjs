// node Assets/Tools/check-phone-paint.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Worker as WorkerThread } from 'node:worker_threads';
import './offline-scene.mjs';
location.search = '?world=ann-arbor&season=12-15&tier=phone';

const THREE = await import('three/webgpu');
const { TIER } = await import('../../Web/js/device-tier.js');
const { buildRoadNetwork } = await import('../../Web/js/road-network.js');
const { buildSpeedHumps } = await import('../../Web/js/speed-humps.js');
const { buildRoadPaint } = await import('../../Web/js/road-paint.js');
const { loadTerrain, streamGround, streamNear, updateGroundStreaming, tileKeyOf } = await import('../../Web/js/terrain.js');
globalThis.__menorahWatch?.unref();
assert.equal(TIER.name, 'phone');

// Use real bridge decks and raised crossings. Compare the two sets of
// strips before the terrain cut, then stream and drape the starting squares.
assert.ok(await loadTerrain());
const network = buildRoadNetwork([], []);
const sites = JSON.parse(readFileSync(new URL('../../Web/data/speed-humps.json', import.meta.url)));
const humps = buildSpeedHumps(new THREE.Group(), sites, network);
const fixed = buildRoadPaint(new THREE.Group(), network, null, humps);
const layers = [];
streamGround(TIER.stream, -23, 228);
const group = buildRoadPaint(new THREE.Group(), network, null, humps, layers);
assert.equal(layers.length, 1);
const [layer] = layers;
assert.equal(group, layer.group);
assert.equal(group.children.length, 0);
assert.equal(layer.tolerance, 0);
assert.ok(layer.sourceBytes > 0 && layer.sourceBytes < 16 * 1024 * 1024, 'retained too much paint source data');
const counts = new Map();
let total = 0;
function triangles(geo, tile) {
  const a = geo.attributes, pos = a.position.array, indices = geo.index.array;
  const data = ['position', 'side', 'paint', 'color', 'roadFrame'].map(k => {
    const attr = a[k];
    return [new Uint32Array(attr.array.buffer, attr.array.byteOffset, attr.array.length), attr.itemSize];
  });
  const reference = tile === undefined;
  for (let i = 0; i < indices.length; i += 3) {
    const x = indices[i] * 3, y = indices[i + 1] * 3, z = indices[i + 2] * 3;
    const k = tileKeyOf((pos[x] + pos[y] + pos[z]) / 3, (pos[x + 2] + pos[y + 2] + pos[z + 2]) / 3);
    if (!reference && k !== tile) continue;
    // Independent of chunk and draw order. Include dash phase, paint colour,
    // pavement coordinates and signed offset as well as all three positions.
    let h = 2166136261;
    for (let v = 0; v < 3; v++) {
      for (const [words, size] of data) {
        const at = indices[i + v] * size;
        for (let j = 0; j < size; j++) h = Math.imul(h ^ words[at + j], 16777619);
      }
    }
    const count = counts.get(h) || 0;
    if (reference) { counts.set(h, count + 1); total++; }
    else {
      if (!count) throw new Error(`unexpected triangle on tile ${k}`);
      if (count === 1) counts.delete(h);
      else counts.set(h, count - 1);
    }
  }
}
for (const o of fixed.children) triangles(o.geometry);
for (const k of layer.flat.keys()) {
  const geo = layer.make(k);
  if (geo) triangles(geo, k);
}
assert.ok(total > 100000);
assert.equal(counts.size, 0, 'missing paint at tile boundaries');
await streamNear(layers);
const initial = group.children.slice();
assert.ok(initial.length && initial.length < layer.flat.size / 10);
let freed = 0;
for (const o of initial) {
  assert.equal(o.userData.streamed, true);
  assert.equal(o.renderOrder, -1);
  assert.equal(o.receiveShadow, true);
  assert.equal(o.frustumCulled, true);
  assert.ok(o.geometry.attributes.position.count > 0);
  assert.equal(o.material, layer.look.material);
  const r = o.geometry.boundingSphere.radius;
  o.geometry.computeBoundingSphere();
  assert.ok(r - o.geometry.boundingSphere.radius >= 15.99);
  o.geometry.addEventListener('dispose', () => freed++);
}
// Drive away and back with the real worker module. Its first message gets
// the heights. A later failure, after transfer, must still restore the paint.
let starts = 0, sends = 0, grids = 0, stops = 0, fail = false;
globalThis.Worker = class {
  constructor(url) {
    starts++;
    this.thread = new WorkerThread(`
      const { parentPort, workerData } = require('node:worker_threads');
      globalThis.onmessage = null;
      globalThis.postMessage = (data, transfer) => parentPort.postMessage(data, transfer);
      import(workerData).then(() => parentPort.on('message', data => onmessage({data})));
    `, { eval: true, workerData: url.href });
    this.thread.on('message', data => this.onmessage({ data }));
    this.thread.on('error', error => this.onerror(error));
    this.thread.unref();
  }
  postMessage(data, transfer) {
    sends++;
    if (data.ground) grids++;
    if (fail) {
      structuredClone(data, { transfer });
      this.onerror(new Error('simulated worker loss'));
    } else this.thread.postMessage(data, transfer);
  }
  terminate() { stops++; this.thread.terminate(); }
};
async function visit(x, z, count) {
  const deadline = Date.now() + 12000;
  do {
    updateGroundStreaming(x, z);
    await new Promise(resolve => setTimeout(resolve, 5));
    assert.ok(Date.now() < deadline, 'tile queue stalled');
  } while (group.children.length < count);
}
const reference = new Map(layer.built);
updateGroundStreaming(3989, 321);
assert.equal(freed, initial.length);
assert.equal(group.children.length, 0);
await visit(3989, 321, 1);
await visit(-23, 228, initial.length);
assert.ok(sends > 1);
assert.deepEqual([starts, grids, stops], [1, 1, 0]);
function verifyReturn() {
  assert.equal(group.children.length, initial.length, 'missing paint on return');
  for (const [k, original] of reference) {
    if (!original) continue;
    // The number of other tiles in a job changes where the strip is split
    // and which corners share an index. Compare the actual draw order.
    const g = layer.built.get(k).geometry.toNonIndexed();
    const expected = original.geometry.toNonIndexed();
    for (const [name, a] of Object.entries(expected.attributes)) assert.deepEqual(g.attributes[name].array, a.array, name);
  }
}
verifyReturn();
fail = true;
await visit(3989, 321, 1);
await visit(-23, 228, initial.length);
assert.deepEqual([starts, grids, stops], [1, 1, 1]);
verifyReturn();
console.log(`Phone road paint matches all ${total} triangles. ${initial.length}/${layer.flat.size} squares drawn at spawn and released on departure.`);
