import { Fn, float, normalView, positionView } from 'three/tsl';
import * as THREE from 'three/webgpu';

// Seamless grain in tile coordinates. Each octave wraps at its own
// number of cells (powers of two up to 128 in either direction).
export function surfaceGrain(seed) {
  const rand = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const values = Float32Array.from({ length: 128 * 128 }, rand);
  const ease = (v) => v * v * (3 - 2 * v);
  const noise = (x, y, nx, ny = nx) => {
    const sx = x * nx, sy = y * ny;
    const i = Math.floor(sx), j = Math.floor(sy);
    const u = ease(sx - i), v = ease(sy - j);
    const l = i & (nx - 1), r = (i + 1) & (nx - 1);
    const top = (j & (ny - 1)) * 128, bottom = ((j + 1) & (ny - 1)) * 128;
    return (values[top + l] * (1 - u) + values[top + r] * u) * (1 - v)
      + (values[bottom + l] * (1 - u) + values[bottom + r] * u) * v;
  };
  return { rand, ease, noise, values };
}

export function surfaceTile(name, data, size, anisotropy = 2) {
  const tile = new THREE.DataTexture(data, size, size);
  tile.name = name;
  tile.wrapS = tile.wrapT = THREE.RepeatWrapping;
  tile.minFilter = THREE.LinearMipmapLinearFilter;
  tile.magFilter = THREE.LinearFilter;
  tile.generateMipmaps = true;
  tile.anisotropy = anisotropy;
  tile.needsUpdate = true;
  return tile;
}

/**
 * Mikkelsen's Surface-Gradient Hardware Derivative Bump Mapping (ported from CityGeneratorUtils.js)
 * Wrapped in Fn() so `height` is evaluated once into a scalar parameter before dFdx/dFdy!
 */
export const bumpNormal = Fn(([height]) => {
  const h = float(height).toVar();
  const dpdx = positionView.dFdx();
  const dpdy = positionView.dFdy();
  const r1 = dpdy.cross(normalView);
  const r2 = normalView.cross(dpdx);
  const det = dpdx.dot(r1);
  const grad = det.sign().mul(h.dFdx().mul(r1).add(h.dFdy().mul(r2)));
  return det.abs().mul(normalView).sub(grad).normalize();
});

// A tile shared by paths, stones and the river bed.
let aggregate;
export function gravel() {
  if (aggregate) return aggregate;
  const n = 256, size = 32, data = new Uint8ClampedArray(n * n * 4);
  const { noise, rand } = surfaceGrain(7418);
  const seed = Float32Array.from({ length: size * size * 3 }, rand);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const u = x / n, v = y / n;
    const sx = size * u + noise(u, v, 32) * .42, sy = size * v + noise(v, u, 32) * .45;
    const ix = Math.floor(sx), iy = Math.floor(sy);
    let first = Infinity, next = Infinity, albedo = 0;
    for (let j = iy - 1; j <= iy + 1; j++) for (let i = ix - 1; i <= ix + 1; i++) {
      const k = ((j & 31) * size + (i & 31)) * 3;
      const d = (i + seed[k] - sx) ** 2 + (j + seed[k + 1] - sy) ** 2;
      if (d < first) { next = first; first = d; albedo = seed[k + 2]; }
      else if (d < next) next = d;
    }
    const o = (y * n + x) * 4;
    const h = Math.min(1, (Math.sqrt(next) - Math.sqrt(first)) * 3.8);
    data[o] = h * (145 + albedo * 103);
    data[o + 1] = noise(u, v, 4) * 125 + noise(u, v, 16) * 75 + noise(u, v, 32) * 55;
    data[o + 2] = rand() * 156 + noise(u, v, 128) * 99;
    data[o + 3] = albedo * 168 + 87 * h;
  }
  aggregate = surfaceTile('Trail aggregate', new Uint8Array(data.buffer), n, 4);
  return aggregate;
}

// Shared by rain gear and the hulls of boats.
let beads;
export function dropletTile() {
  if (beads) return beads;
  const n = 256, data = new Uint8Array(n * n * 4);
  const { rand } = surfaceGrain(501);
  for (let i = 0; i < data.length; i += 4) {
    data[i + 1] = rand() * 256;
    data[i + 2] = rand() * 256;
    data[i + 3] = 255;
  }
  for (let i = 0; i < 475; i++) {
    const u = n * rand(), v = n * rand(), r = .7 + 2.8 * rand() ** 4;
    for (let j = Math.floor(v - r); j <= v + r; j++) for (let k = Math.floor(u - r); k <= u + r; k++) {
      const h = 1 - ((k - u) ** 2 + (j - v) ** 2) / (r * r);
      if (h <= 0) continue;
      const o = ((j & 255) * n + (k & 255)) * 4;
      data[o] = Math.max(data[o], Math.sqrt(h) * 255);
    }
  }
  beads = surfaceTile('Water beads', data, n);
  return beads;
}
