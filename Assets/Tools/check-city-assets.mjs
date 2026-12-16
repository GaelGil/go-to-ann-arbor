// node Assets/Tools/check-city-assets.mjs
import assert from 'node:assert/strict';
import './offline-scene.mjs';
const { asset } = await import('../../Web/js/city-asset.js');
const { loadYardData, squareYards, yardSquares } = await import('../../Web/js/yards.js');

const bundled = globalThis.fetch;
const path = 'data/yards/index.json';
const index = await (await bundled(path)).arrayBuffer();
let tries = 0;
// A local run goes directly through Lamp, even with a broken network.
globalThis.fetch = () => { tries++; throw new Error('offline'); };
assert.deepEqual(Buffer.from(await asset(path)), Buffer.from(index));
assert.equal(tries, 0);

location.protocol = 'https:';
// An interrupted body can fail even when the server said 200.
globalThis.fetch = async name => {
  tries++;
  if (tries === 1) return { ok: true, arrayBuffer() { throw new TypeError('interrupted'); } };
  return bundled(name);
};
assert.deepEqual(await asset(path), index);
assert.equal(tries, 2);

// If the retry also fails, Lamp gets the last attempt and can show
// its usual error or version notice. Don't retry a 404 in a loop.
for (const status of [503, 404]) {
  tries = 0;
  globalThis.fetch = async () => { tries++; return new Response(null, { status }); };
  assert.deepEqual(Buffer.from(await asset(path)), Buffer.from(index));
  assert.equal(tries, status === 404 ? 1 : 2);
}

const reads = new Map();
globalThis.fetch = async name => {
  reads.set(name, (reads.get(name) || 0) + 1);
  return bundled(name);
};
await loadYardData();
assert.equal(yardSquares().length, Object.keys(JSON.parse(new TextDecoder().decode(index)).tiles).length);
reads.clear();
const key = yardSquares()[0];
const [a, b] = await Promise.all([squareYards(key), squareYards(key)]);
assert.deepEqual(a, b);
assert.notEqual(a.lawns, b.lawns);
assert(a.lawns.length || a.driveways.length);
assert.deepEqual(await squareYards(key), a);
const outside = await squareYards(999 * 100000);
assert.equal(outside.lawns.length + outside.driveways.length, 0);
assert.deepEqual([...reads.values()], [1]);
const [tile] = reads.keys();
await loadYardData();
await squareYards(key);
assert.equal(reads.get(tile), 2);
console.log('Passed local and web asset paths, interrupted transfers, HTTP errors and shared yard reads');
