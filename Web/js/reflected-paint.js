// The scene meshes release their arrays after upload. Save a compact
// index of just the white and yellow strips for the driver's mirrors.
// Keep the phase through bends and interrupted lines. Width is signed
// (yellow positive). Store endpoints in 1/64 m units relative to
// their tile so even the finest edge stripe fits into 16 bytes.
const CELL = 96;
export const SPAN = 72;
const SCALE = 4;
export const SIDE = SPAN * SCALE;
const key = (i, j) => i * 8192 + j;

export function reflectedPaint() {
  const cells = new Map();
  function add(x, z, x1, z1, width, yellow, period = 1, duty = 1, phase = 0, flow = 1) {
    if (Math.max(Math.abs(x1 - x), Math.abs(z1 - z)) > 320) {
      const mx = (x + x1) * .5, mz = (z + z1) * .5;
      add(x, z, mx, mz, width, yellow, period, duty, phase, flow);
      add(mx, mz, x1, z1, width, yellow, period, duty, phase + Math.hypot(mx - x, mz - z) * flow, flow);
      return;
    }
    const r = width * .5 + .2;
    const i1 = Math.floor((Math.max(x, x1) + r) / CELL);
    const j1 = Math.floor((Math.max(z, z1) + r) / CELL);
    for (let j = Math.floor((Math.min(z, z1) - r) / CELL); j <= j1; j++) {
      for (let i = Math.floor((Math.min(x, x1) - r) / CELL); i <= i1; i++) {
        const k = key(i, j);
        let rows = cells.get(k);
        if (!rows) cells.set(k, rows = []);
        rows.push(Math.round((x - i * CELL) * 64), Math.round((z - j * CELL) * 64),
          Math.round((x1 - i * CELL) * 64), Math.round((z1 - j * CELL) * 64),
          Math.round(width * (yellow ? 1000 : -1000)), Math.round(period * flow * 256),
          Math.round(duty * 16384), Math.round(phase % period / period * 16384));
      }
    }
  }

  function finish() {
    for (const [k, rows] of cells) cells.set(k, new Int16Array(rows));
    return (data, channel, x, z) => {
      for (let k = channel; k < data.length; k += 4) data[k] = data[k + 1] = 0;
      const x0 = x - SPAN / 2, z0 = z - SPAN / 2;
      const i1 = Math.floor((x0 + SPAN) / CELL), j1 = Math.floor((z0 + SPAN) / CELL);
      for (let j = Math.floor(z0 / CELL); j <= j1; j++) {
        for (let i = Math.floor(x0 / CELL); i <= i1; i++) {
          const rows = cells.get(key(i, j));
          if (!rows) continue;
          for (let k = 0; k < rows.length; k += 8) strip(data, channel, x0 - i * CELL, z0 - j * CELL, rows, k);
        }
      }
    };
  }
  return { add, finish };
}

function strip(data, channel, x0, z0, rows, k) {
  const ax = (rows[k] / 64 - x0) * SCALE, az = (rows[k + 1] / 64 - z0) * SCALE;
  const bx = (rows[k + 2] / 64 - x0) * SCALE, bz = (rows[k + 3] / 64 - z0) * SCALE;
  // A painted line can be under half a texel wide. Widen softly
  // across its normal so oblique yellow lines stay solid in motion.
  const width = rows[k + 4], half = Math.abs(width) * SCALE * .0005 + 1.14;
  const left = Math.max(0, Math.floor(Math.min(ax, bx) - half));
  const right = Math.min(SIDE, Math.ceil(Math.max(ax, bx) + half));
  if (right <= left) return;
  const top = Math.max(0, Math.floor(Math.min(az, bz) - half));
  const bottom = Math.min(SIDE, Math.ceil(Math.max(az, bz) + half));
  if (bottom <= top) return;
  const len = Math.hypot(bx - ax, bz - az);
  if (len < .2) return;
  const dx = (bx - ax) / len, dz = (bz - az) / len;
  const freq = 256 / (rows[k + 5] * SCALE), duty = rows[k + 6] / 32768, phase = rows[k + 7] / 16384;
  const c = width > 0 ? channel : channel + 1;
  for (let j = top; j < bottom; j++) {
    const v = j + .5 - az;
    for (let i = left; i < right; i++) {
      const u = i + .5 - ax;
      const coverage = half - Math.abs(u * dz - v * dx);
      if (coverage <= 0) continue;
      const s = u * dx + v * dz;
      if (s < 0 || s > len) continue;
      const h = phase + freq * s;
      if (Math.abs(h - Math.floor(h) - .5) > duty) continue;
      const a = (i + j * SIDE) * 4 + c;
      data[a] = Math.max(data[a], Math.round(255 * Math.min(1, coverage * .81)));
    }
  }
}
