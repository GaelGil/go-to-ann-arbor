import { hot } from '../lamp-game.js';
import { localSurface, moveSurface, sampleSurface } from './local-surface.js';

// A close-up mask draped on the lawn itself. R clears a little earth
// under planted stems. G keeps blades off front walks and steps. In
// split screen B/A carry an independent patch for the other player.
const WIDTH = 64, DENSITY = 6, SIZE = WIDTH * DENSITY;
const local = hot(import.meta).keep('rootZones', () => localSurface('RootsAndPaths', SIZE));
export const rootZonesAt = (xz) => sampleSurface(local, xz, WIDTH, 19, 27, null, true);

// Raster coordinates are relative to the first pixel centre. Snap every
// update to whole texels so the soil doesn't slide as the camera moves.
export function paintRoots(data, channel, x, z, neighbors, beds, understory) {
  for (let k = channel; k < data.length; k += 4) { data[k] = 0; data[k + 1] = 0; }
  const sx = (v) => (v - x) * DENSITY + SIZE * 0.5 - 0.5;
  const sz = (v) => (v - z) * DENSITY + SIZE * 0.5 - 0.5;
  const stamp = (cx, cz, r, weight = 1) => {
    const u = sx(cx), v = sz(cz), reach = r * DENSITY, inv = 1 / (reach * reach);
    const right = Math.min(SIZE - 1, u + reach), bottom = Math.min(SIZE - 1, v + reach);
    for (let j = Math.max(0, Math.ceil(v - reach)); j <= bottom; j++) {
      const dz = (j - v) ** 2;
      for (let i = Math.max(0, Math.ceil(u - reach)); i <= right; i++) {
        const k = (j * SIZE + i) * 4 + channel;
        const d = (dz + (i - u) ** 2) * inv;
        if (d < 1) data[k] = Math.max(data[k], Math.round(255 * weight * (1 - d)));
      }
    }
  };
  const clear = ({ cx, cz, hx, hz, cs, sn }) => {
    const u = sx(cx), v = sz(cz);
    const dx = (hx * Math.abs(cs) + hz * Math.abs(sn) + 0.28) * DENSITY;
    const dz = (hz * Math.abs(cs) + hx * Math.abs(sn) + 0.28) * DENSITY;
    const right = Math.min(SIZE - 1, u + dx), bottom = Math.min(SIZE - 1, v + dz);
    for (let j = Math.max(0, Math.ceil(v - dz)); j <= bottom; j++) {
      for (let i = Math.max(0, Math.ceil(u - dx)); i <= right; i++) {
        const s = Math.abs((i - u) * cs - (j - v) * sn) - hx * DENSITY;
        const t = Math.abs((i - u) * sn + (j - v) * cs) - hz * DENSITY;
        const k = (j * SIZE + i) * 4 + channel + 1;
        data[k] = Math.max(data[k], Math.round(255 * Math.min(1, 1.6 - Math.max(s, t))));
      }
    }
  };
  for (const c of neighbors) {
    const tree = c.knock?.kind === 'tree' ? c.knock : c.fixedTree;
    if (tree) stamp(tree.x, tree.z, Math.min(3, 0.41 + 2.88 * tree.trunk));
    if (c.walk && c.obb) clear(c.obb);
    if (c.frontWalk) clear(c.frontWalk);
    if (c.planting) for (const p of c.planting) stamp(p.x, p.z, 0.13 + p.rad * 1.29);
  }
  if (beds) for (const p of beds) stamp(p.x, p.z, .18 + p.r * 1.26, p.cover);
  // The wild shrubs have no collision boxes. Read just the nearby
  // chunks of the existing instance buffers, including the yawed width.
  if (!understory) return;
  const reach = WIDTH / 2 + 2;
  for (const mesh of understory.children) {
    if (!mesh.isInstancedMesh) continue;
    const s = mesh.userData.spread;
    if (s && (s[0] > x + reach || s[1] < x - reach || s[2] > z + reach || s[3] < z - reach)) continue;
    const a = mesh.instanceMatrix.array;
    for (let i = 0; i < mesh.count * 16; i += 16) {
      const px = a[i + 12], pz = a[i + 14];
      if (Math.abs(px - x) > reach || Math.abs(pz - z) > reach) continue;
      stamp(px, pz, Math.min(1.8, .19 + .295 * Math.hypot(a[i], a[i + 2])), .91);
    }
  }
}

export function createRootZones(near, beds, understory) {
  if (!local) return null;
  const c = local.centers.value;
  const surface = moveSurface(local, 8, (data, channel, x, z) => {
    paintRoots(data, channel, x, z, near(x, z, WIDTH / 2 + 32), beds, understory);
  });
  return {
    update: surface.update,
    invalidate: surface.invalidate,
    changed(items) {
      // Terrain can be streaming a kilometre away while we stand still.
      if (surface.stale || !items) return;
      for (const o of items) {
        const x = o.obb?.cx ?? o.x, z = o.obb?.cz ?? o.z;
        if (Math.abs(x - c.x) < 64 && Math.abs(z - c.y) < 64 || Math.abs(x - c.z) < 64 && Math.abs(z - c.w) < 64) {
          surface.invalidate();
          return;
        }
      }
    }
  };
}
