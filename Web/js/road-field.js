// Refuse obsolete surveys if the centreline graph is rebuilt or reordered.
export function fingerprint({ nodes, links }) {
  let h = 2166136261;
  const add = n => { h = Math.imul(h ^ n, 16777619); };
  for (const n of nodes) add(Math.round(n * 10));
  for (const [a, b, , w, , , path] of links) {
    add(a);
    add(b);
    add(Math.round(w * 10));
    for (const n of path) add(Math.round(n * 10));
  }
  return h >>> 0;
}

// Keep a continuous map in world metres, independent of local camera
// tiles and streaming. Six metres per sample resolves the two sides of
// a junction and lets grip change gradually as the car crosses it.
export const SIDE = 2048, STEP = 6, WEST = -5400, NORTH = -5400;

// Trace the original bends and pad by half a texel, so the value between
// texels stays steady along a narrow street even at a diagonal.
export function traceRoads(graph, values, stamp) {
  const { nodes, links } = graph;
  for (let i = 0; i < links.length; i++) {
    const value = values[i];
    if (!value) continue;
    const [a, b, , width, , , shape] = links[i];
    const radius = width * .5 + STEP * .5, reach = radius + STEP;
    let x = nodes[a * 2], z = nodes[a * 2 + 1];
    for (let j = 0; j <= shape.length; j += 2) {
      const u = shape[j] ?? nodes[b * 2], v = shape[j + 1] ?? nodes[b * 2 + 1];
      const dx = u - x, dz = v - z, inv = 1 / (dx * dx + dz * dz || 1);
      // Leave a neutral one-pixel border for points outside the map.
      const x0 = Math.max(1, Math.floor((Math.min(x, u) - reach - WEST) / STEP));
      const x1 = Math.min(SIDE - 2, Math.floor((Math.max(x, u) + reach - WEST) / STEP));
      const z0 = Math.max(1, Math.floor((Math.min(z, v) - reach - NORTH) / STEP));
      const z1 = Math.min(SIDE - 2, Math.floor((Math.max(z, v) + reach - NORTH) / STEP));
      for (let row = z0; row <= z1; row++) {
        const rz = NORTH + (row + .5) * STEP - z;
        for (let col = x0; col <= x1; col++) {
          const rx = WEST + (col + .5) * STEP - x;
          const t = Math.min(1, Math.max(0, (rx * dx + rz * dz) * inv));
          const d2 = (rx - t * dx) ** 2 + (rz - t * dz) ** 2;
          if (d2 < reach * reach) stamp(row * SIDE + col, value, Math.min(1, (reach - Math.sqrt(d2)) / STEP), d2);
        }
      }
      x = u;
      z = v;
    }
  }
}

// Bilinear lookup at the same half-pixel offset as the GPU's linear filter.
export function roadValue(bytes, x, z, channel = 0) {
  const u = (x - WEST) / STEP - .5, v = (z - NORTH) / STEP - .5;
  if (!(u >= 0 && u < SIDE - 1 && v >= 0 && v < SIDE - 1)) return 0;
  const col = Math.floor(u), row = Math.floor(v), i = 2 * (row * SIDE + col) + channel;
  const a = bytes[i] + (bytes[i + 2] - bytes[i]) * (u - col);
  const b = bytes[i + 2 * SIDE] + (bytes[i + 2 * SIDE + 2] - bytes[i + 2 * SIDE]) * (u - col);
  return (a + (b - a) * (v - row) - 128) / 127;
}
