import * as THREE from 'three/webgpu';
import { time, vec2, uniform } from 'three/tsl';
import { hot } from '../lamp-game.js';
import { TIER } from './device-tier.js';

// Periodic cloud heights and fine erosion in RG, the slopes of the cloud
// tops in BA. Computed once so a changing sun can light the same banks of
// cumulus without tracing a volume for every pixel of a reflection.
function cloudField() {
  const n = 512, data = new Uint8Array(n * n * 4);
  let seed = 4171;
  const rand = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const values = Float32Array.from({ length: 256 * 256 }, () => rand() * 2 - 1);
  const noise = (u, v, size) => {
    const x = u * size, y = v * size, ix = Math.floor(x), iy = Math.floor(y);
    const a = ix & (size - 1), b = (ix + 1) & (size - 1);
    const p = (iy & (size - 1)) * 256, q = ((iy + 1) & (size - 1)) * 256;
    const dx = x - ix, dy = y - iy;
    const s = dx * dx * (3 - 2 * dx), t = dy * dy * (3 - 2 * dy);
    return (values[p + a] * (1 - s) + values[p + b] * s) * (1 - t)
      + (values[q + a] * (1 - s) + values[q + b] * s) * t;
  };
  const byte = (x) => Math.min(255, Math.max(0, Math.round(x * 255)));
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const k = (j * n + i) * 4, u = i / n, v = j / n;
    const x = u + noise(u, v, 8) * 0.017, z = v + noise(v, u, 16) * 0.008;
    // Rounded billows with a scalloped outline, in clusters of different sizes.
    let d = 2;
    const cx = Math.floor(x * 24), cz = Math.floor(z * 24);
    for (let a = cx - 1; a <= cx + 1; a++) for (let b = cz - 1; b <= cz + 1; b++) {
      const h = ((a + 24) % 24 + ((b + 24) % 24) * 24) * 2;
      const dx = x * 24 - a - 0.5 - 0.43 * values[h], dz = z * 24 - b - 0.5 - 0.43 * values[h + 1];
      d = Math.min(d, dx * dx + dz * dz);
    }
    const patch = noise(x, z, 4) * 0.21 + noise(x, z, 8) * 0.19 + noise(x, z, 16) * 0.12;
    const ripple = noise(x, z, 32) * 0.52 + noise(u, v, 64) * 0.3 + noise(u, v, 128) * 0.18;
    data[k] = byte(0.5 + patch + (0.21 - d) * 0.34 + ripple * 0.082);
    data[k + 1] = byte(0.5 + ripple * 0.58);
  }
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const k = (j * n + i) * 4;
    const dx = data[(j * n + (i + 2) % n) * 4] - data[(j * n + (i + n - 2) % n) * 4];
    const dz = data[(((j + 2) % n) * n + i) * 4] - data[(((j + n - 2) % n) * n + i) * 4];
    data[k + 2] = byte(0.5 - dx / 110);
    data[k + 3] = byte(0.5 - dz / 110);
  }
  const map = new THREE.DataTexture(data, n, n);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}

// A tile of rounded, eroded lobes about 1.3 km across. Splat each seed only
// inside its radius of influence. This avoids searching 27 cells per voxel
// on startup. R is density, GBA its outward gradient for sunlight.
function cloudVolume(n) {
  let seed = 140533;
  const jitter = () => 0.05 + 0.9 * ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const count = n ** 3, mask = n - 1;
  const layer = new Float32Array(count), shape = new Float32Array(count);
  function billows(cells, gain) {
    const cell = n / cells, radius = cell * 0.92, scale = 1 / (radius * radius);
    layer.fill(0);
    for (let k = 0; k < cells; k++) for (let j = 0; j < cells; j++) for (let i = 0; i < cells; i++) {
      const x = (i + jitter()) * cell, y = (j + jitter()) * cell, z = (k + jitter()) * cell;
      for (let c = Math.ceil(z - radius); c < z + radius; c++) {
        const slice = (c & mask) * n * n;
        const zz = 1 - (c - z) ** 2 * scale;
        for (let b = Math.ceil(y - radius); b < y + radius; b++) {
          const row = slice + (b & mask) * n;
          const circle = zz - (b - y) ** 2 * scale;
          if (circle <= 0) continue;
          for (let a = Math.ceil(x - radius); a < x + radius; a++) {
            const idx = row + (a & mask);
            layer[idx] = Math.max(layer[idx], circle - (a - x) ** 2 * scale);
          }
        }
      }
    }
    for (let i = 0; i < count; i++) shape[i] += layer[i] * gain;
  }
  billows(7, 0.56);
  billows(15, 0.29);
  billows(29, 0.15);
  const data = new Uint8Array(count * 4);
  const byte = v => Math.min(255, Math.max(0, Math.round(v * 255)));
  const strength = n / 58;
  for (let k = 0; k < n; k++) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const base = k * n * n, row = base + j * n, idx = row + i;
    const dx = shape[row + ((i - 1) & mask)] - shape[row + ((i + 1) & mask)];
    const dy = shape[base + ((j - 1) & mask) * n + i] - shape[base + ((j + 1) & mask) * n + i];
    const dz = shape[((k - 1) & mask) * n * n + j * n + i] - shape[((k + 1) & mask) * n * n + j * n + i];
    data[idx * 4] = byte(shape[idx] * 1.32 - 0.38);
    data[idx * 4 + 1] = byte(0.5 + dx * strength);
    data[idx * 4 + 2] = byte(0.5 + dy * strength);
    data[idx * 4 + 3] = byte(0.5 + dz * strength);
  }
  const map = new THREE.Data3DTexture(data, n, n, n);
  map.wrapS = map.wrapT = map.wrapR = THREE.RepeatWrapping;
  map.magFilter = map.minFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

// The visible clouds and their shade share a deck 1 km above the city.
// Sample in world coordinates so a patch of sun travels across entire blocks
// and the clouds shift overhead on a long drive.
const CLOUD_SCALE = 0.115;
const cloudDrift = time.mul(vec2(0.00053, 0.00019));
const cloudUV = (xz, ray) => xz.mul(CLOUD_SCALE / 1000).add(ray).add(cloudDrift).add(vec2(0.147, 0.235));
// Sunlight, the sky mesh and glossy paint all see the same weather, even
// when Lamp keeps part of the city across an edit.
const cloudLayer = hot(import.meta).keep('cloudLayer', () =>
  TIER.name === 'full' || TIER.name === 'light' ? { field: cloudField(), cover: uniform(0.36) } : null);

if (cloudLayer) cloudLayer.volume ??= cloudVolume(TIER.name === 'full' ? 64 : 32);

export { cloudLayer, cloudDrift, cloudUV, CLOUD_SCALE };
