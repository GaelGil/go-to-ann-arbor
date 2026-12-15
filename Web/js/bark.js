import { surfaceGrain, surfaceTile } from './surface-tile.js';

// One seamless tile for all the trees. R is plate brightness, G/B store
// the two slopes, A the lighter islands on a plane tree and lichen.
// Derive the slopes here so they filter to flat with the rest of the bark.
let tile;
export function barkTexture() {
  if (tile) return tile;
  const N = 512, mask = N - 1;
  const { rand, noise, ease, values } = surfaceGrain(931);
  const data = new Uint8Array(N * N * 4), relief = new Float32Array(N * N);
  const unit = (v) => Math.max(0, Math.min(1, v));
  const byte = (v) => Math.round(255 * unit(v));

  // Long irregular cells. Bend the grain around knots and break both
  // edges into progressively finer cracks and flakes.
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const u = i / N, v = j / N, k = i + j * N;
    const cloud = noise(u, v, 4, 8);
    const fine = noise(u, v, 64, 64), chip = noise(u, v, 128, 128);
    const dx = 0.055 * cloud + 0.021 * noise(u, v, 16, 16) + 0.012 * fine + 0.005 * chip;
    const x = (u + dx) * 24;
    const y = (v + 0.084 * noise(u, v, 8, 8) + 0.031 * fine + 0.012 * chip) * 7;
    const ix = Math.floor(x), iy = Math.floor(y);
    let first = 9, next = 9, tone = 0;
    for (let r = iy - 1; r <= iy + 1; r++) for (let c = ix - 1; c <= ix + 1; c++) {
      const id = (((r + 7) % 7) * 24 + (c + 24) % 24) * 3;
      const a = x - c - (values[id] * 0.8 + 0.1), b = y - r - (values[id + 1] * 0.8 + 0.1);
      const d = a * a + b * b;
      if (d < first) { next = first; first = d; tone = values[id + 2]; }
      else if (d < next) next = d;
    }
    const edge = Math.sqrt(next) - Math.sqrt(first);
    const plate = ease(unit(edge * (3.4 + 4.6 * tone)));
    const vein = noise(u + dx, v, 128, 16);
    const fleck = rand() - 0.5;
    const split = unit((0.34 - vein + fleck * 0.17) * 3.9);
    const lichens = 0.45 * cloud + 0.28 * noise(u, v, 16, 32) + 0.16 * fine + 0.11 * chip;
    relief[k] = plate * (0.48 + 0.19 * tone) + vein * 0.18 - split * 0.17 + chip * 0.11 + fleck * 0.055;
    data[k * 4] = byte(0.13 + plate * (0.27 + 0.26 * tone) + vein * 0.16 - split * 0.2
      + (chip - 0.5) * 0.21 + fleck * 0.26);
    data[k * 4 + 3] = byte(lichens + fleck * 0.08);
  }
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const p = j * N, k = 4 * (p + i);
    data[k + 1] = byte(0.5 + 0.92 * (relief[p + ((i - 1) & mask)] - relief[p + ((i + 1) & mask)]));
    data[k + 2] = byte(0.5 + 0.62 * (relief[((j - 1) & mask) * N + i] - relief[((j + 1) & mask) * N + i]));
  }
  tile = surfaceTile('BarkRelief', data, N);
  return tile;
}
