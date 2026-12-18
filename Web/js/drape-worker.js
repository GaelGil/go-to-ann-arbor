// js/drape-worker.js
// Cuts a share of the city's ground layers to follow the hills on a core of its own (terrain.js hands them out):
// gets the heights' data and its pieces ({ attrs, count, tolerance }), and posts back each piece draped, in order.
import { drapeLayer } from './ground-core.js';

// During a drive the next batch can reuse the same read-only ground.
let ground;
onmessage = (e) => {
  if (e.data.ground) ground = e.data.ground;
  const { pieces } = e.data;
  const results = [], transfer = [];
  for (const p of pieces) {
    const out = drapeLayer(ground, p, p.tolerance);
    results.push({ count: out.count, attrs: out.attrs, index: out.index });
    for (const a of out.attrs) transfer.push(a.array.buffer);
    if (out.index) transfer.push(out.index.buffer);
  }
  postMessage({ results }, transfer);
};
