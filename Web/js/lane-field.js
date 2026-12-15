// Coverage of traffic wear (R) and the gutter (G) near each player.
// The paint network includes streets the traffic simulation can't use,
// already accounting for opposing lanes, parking and bike lanes.
// Eight fixed tiles in each direction, recycled at opposite edges.
// Coordinates never change inside the overlap when the camera moves.
export const TILE = 24;
const COUNT = 8;
export const WIDTH = COUNT * TILE;
const DENSITY = 4;
export const SIZE = WIDTH * DENSITY;
const SIDE = TILE * DENSITY;
const keyOf = (i, j) => i + j * 8192;
const unit = (v) => Math.min(1, Math.max(0, v));

export function laneField(edges) {
  // A street can reach several tiles, including its curb and gutter.
  const cells = new Map();
  for (const e of edges) {
    const pad = e.half + 0.2;
    const x = e.x0 + e.span * e.dx, z = e.z0 + e.span * e.dz;
    const i1 = Math.floor((Math.max(e.x0, x) + pad) / TILE);
    const j1 = Math.floor((Math.max(e.z0, z) + pad) / TILE);
    for (let j = Math.floor((Math.min(e.z0, z) - pad) / TILE); j <= j1; j++) {
      for (let i = Math.floor((Math.min(e.x0, x) - pad) / TILE); i <= i1; i++) {
        const key = keyOf(i, j);
        let list = cells.get(key);
        if (!list) cells.set(key, (list = []));
        list.push(e);
      }
    }
  }

  // Each half of the RGBA texture has its own resident tiles. One
  // straight tile crossing refreshes just eight of the 64 tiles.
  const resident = new Int32Array(2 * COUNT * COUNT);
  let buffer;
  return (data, channel, x, z) => {
    if (data !== buffer) { resident.fill(-2147483648); buffer = data; }
    const i0 = Math.round(x / TILE) - COUNT / 2, j0 = Math.round(z / TILE) - COUNT / 2;
    for (let j = j0; j < j0 + COUNT; j++) for (let i = i0; i < i0 + COUNT; i++) {
      const col = i & (COUNT - 1), row = j & (COUNT - 1);
      const slot = 2 * (col + row * COUNT) + channel / 2;
      const key = keyOf(i, j);
      if (resident[slot] === key) continue;
      resident[slot] = key;
      const base = (col + row * SIZE) * SIDE * 4 + channel;
      paint(data, base, cells.get(key), i * TILE, j * TILE);
    }
  };

  function paint(data, base, list, x, z) {
    for (let j = 0; j < SIDE; j++) {
      const a = base + j * SIZE * 4;
      for (let k = a; k < a + SIDE * 4; k += 4) { data[k] = 0; data[k + 1] = 0; }
    }
    if (!list) return;
    const x0 = x + 0.5 / DENSITY, z0 = z + 0.5 / DENSITY;
    for (const e of list) {
      const { dx, dz, span, half, lanes } = e;
      const ax = e.x0 - x0, az = e.z0 - z0;
      const bx = ax + span * dx, bz = az + span * dz;
      const pad = half + 0.2;
      const left = Math.max(0, Math.ceil((Math.min(ax, bx) - pad) * DENSITY));
      const right = Math.min(SIDE - 1, Math.floor((Math.max(ax, bx) + pad) * DENSITY));
      const bottom = Math.min(SIDE - 1, Math.floor((Math.max(az, bz) + pad) * DENSITY));
      const stop = (e.sx - e.x0) * dx + (e.sz - e.z0) * dz;
      for (let j = Math.max(0, Math.ceil((Math.min(az, bz) - pad) * DENSITY)); j <= bottom; j++) {
        const v = j / DENSITY - az;
        for (let i = left; i <= right; i++) {
          const u = i / DENSITY - ax;
          const s = u * dx + v * dz;
          if (s < 0 || s > span) continue;
          const t = v * dx - u * dz;
          const edge = half - Math.abs(t);
          if (edge < -0.2) continue;
          const k = base + (i + j * SIZE) * 4;
          // Plows leave a bank against the curb, tapering away before
          // crosswalks. At crossings keep the stronger wheel impression.
          if (edge < 2.15) {
            const end = unit(Math.min(s - stop, stop + e.len - s) * 0.27);
            const bank = unit((2.15 - edge) * 0.65) * unit((edge + 0.2) * 3);
            data[k + 1] = Math.max(data[k + 1], Math.round(255 * end * bank));
          }
          let nearest = Infinity;
          for (let l = 0; l < lanes.length; l++) nearest = Math.min(nearest, Math.abs(t - lanes[l]));
          if (nearest >= 2.07) continue;
          const tyre = unit(1 - ((nearest - 0.8) / 0.63) ** 2);
          const wear = unit((2.07 - nearest) * 1.34) * (0.24 + 0.76 * tyre * tyre);
          const end = unit((Math.min(s, span - s) + 0.9) * 0.3);
          data[k] = Math.max(data[k], Math.round(255 * wear * end));
        }
      }
    }
  }
}
