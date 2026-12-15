// A rolling, one-metre map for reflections and indirect light, centred on
// the camera. R is the distance to the closest wall, G its eaves height,
// B its direction (32 bearings over a half turn) and finish. A is the
// tree canopy. Nothing here touches the colliders or the render scene.
export const FIELD_SIZE = 320;
export const DISTANCE_SCALE = 7;
const N = FIELD_SIZE, stride = 4 * N;
const finishes = [0, 1, 2, 2, 2, 3, 3, 4, 5, 0, 6, 6, 3, 5, 4, 0, 1];

function traceRing(data, x0, z0, pts, height, finish) {
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[j], b = pts[i];
    const ax = a.x - x0 - 0.5, az = a.z - z0 - 0.5;
    const bx = b.x - x0 - 0.5, bz = b.z - z0 - 0.5;
    const dx = bx - ax, dz = bz - az;
    const inv = 1 / (dx * dx + dz * dz);
    if (!Number.isFinite(inv)) continue;
    const tag = ((Math.round(Math.atan2(dz, dx) * (32 / Math.PI)) & 31) << 3) | finish;
    const x1 = Math.max(0, Math.ceil(Math.min(ax, bx) - 1.2));
    const x2 = Math.min(N - 1, Math.floor(Math.max(ax, bx) + 1.2));
    const z1 = Math.max(0, Math.ceil(Math.min(az, bz) - 1.2));
    const z2 = Math.min(N - 1, Math.floor(Math.max(az, bz) + 1.2));
    for (let z = z1; z <= z2; z++) {
      for (let x = x1, p = z * stride + 4 * x1; x <= x2; x++, p += 4) {
        const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) * inv));
        const u = x - ax - t * dx, v = z - az - t * dz;
        const d2 = u * u + v * v;
        if (d2 > 1.44) continue;
        const d = Math.round(Math.sqrt(d2) * DISTANCE_SCALE);
        if (d < data[p] || (d === data[p] && height > data[p + 1])) {
          data[p] = d;
          data[p + 1] = height;
          data[p + 2] = tag;
        }
      }
    }
  }
}

// Carry the nearest wall's attributes out with a two-pass chamfer
// distance transform (7 axial, 10 diagonal). The one-pixel border is
// outside the useful range, so the inner loops need no bounds checks.
function relax(data, i, j, step) {
  const d = data[j] + step;
  if (d < data[i]) {
    data[i] = d;
    data[i + 1] = data[j + 1];
    data[i + 2] = data[j + 2];
  }
}

export function rasterStreetField(data, x0, z0, blocks, canopy) {
  data.fill(0);
  for (let i = 0; i < data.length; i += 4) data[i] = 255;
  for (const b of blocks) {
    if (b.minX >= x0 + N || b.maxX <= x0 || b.minZ >= z0 + N || b.maxZ <= z0) continue;
    const finish = finishes[b.facade] ?? 3;
    for (const { h, pts, holes } of b.footprints) {
      const eaves = Math.min(255, Math.round(h * 2));
      traceRing(data, x0, z0, pts, eaves, finish);
      if (holes) for (const ring of holes) traceRing(data, x0, z0, ring, eaves, finish);
    }
  }
  for (const d of [4, -4]) {
    const row = d * N;
    let start = d > 0 ? stride + 4 : data.length - stride - 8;
    for (let z = 1; z < N - 1; z++, start += row) {
      for (let x = 1, i = start; x < N - 1; x++, i += d) {
        relax(data, i, i - d, DISTANCE_SCALE);
        relax(data, i, i - row, DISTANCE_SCALE);
        relax(data, i, i - row - d, 10);
        relax(data, i, i - row + d, 10);
      }
    }
  }

  // The upper half of the crown is round. Its highest point gives
  // roughly the tree's height; neighbouring crowns can overlap.
  for (let i = 0; i < canopy.length; i += 3) {
    const cx = canopy[i] - x0 - 0.5, cz = canopy[i + 1] - z0 - 0.5;
    if (cx < -10 || cx >= N + 10 || cz < -10 || cz >= N + 10) continue;
    const r = Math.min(10, canopy[i + 2]);
    const x1 = Math.max(0, Math.ceil(cx - r)), x2 = Math.min(N - 1, Math.floor(cx + r));
    const z1 = Math.max(0, Math.ceil(cz - r)), z2 = Math.min(N - 1, Math.floor(cz + r));
    for (let z = z1; z <= z2; z++) {
      const r2 = r * r - (z - cz) ** 2;
      for (let x = x1, p = z * stride + 4 * x1 + 3; x <= x2; x++, p += 4) {
        const y2 = r2 - (x - cx) ** 2;
        if (y2 > 0) data[p] = Math.max(data[p], Math.round(13 * r + 11 * Math.sqrt(y2)));
      }
    }
  }
}
