import { nearestRoads } from './city-config.js';
import { polygonBoxOverlaps } from './building-collision.js';

export const STAND_GAP = 0.85;

// The map's point can fall in a parking bay when the rendered street is
// wider than the surveyed one. Allow for the whole row, including bikes
// on either side, rather than just the small footprint of a steel stand.
function footprint(rack, yaw) {
  const cs = Math.cos(yaw), sn = Math.sin(yaw);
  const hx = 0.94, hz = (rack.n - 1) * STAND_GAP * 0.5 + 0.49;
  const ex = Math.abs(cs) * hx + Math.abs(sn) * hz;
  const ez = Math.abs(sn) * hx + Math.abs(cs) * hz;
  return { cs, sn, hx, hz, ex, ez };
}

function conflict(x, z, box) {
  let worst = 0.08, hit = null;
  for (const { road, dist } of nearestRoads(x, z, 19)) {
    if (dist > road.w / 2 + box.hx + box.hz + 0.12) continue;
    for (let i = 1; i < road.pts.length; i++) {
      const a = road.pts[i - 1], b = road.pts[i];
      const length = Math.hypot(b.x - a.x, b.z - a.z);
      if (length < 0.001) continue;
      const dx = (b.x - a.x) / length, dz = (b.z - a.z) / length;
      const t = Math.min(length, Math.max(0, (x - a.x) * dx + (z - a.z) * dz));
      const u = x - a.x - t * dx, v = z - a.z - t * dz;
      const side = dx * v > dz * u ? 1 : -1;
      const nx = -dz * side, nz = dx * side;
      const reach = box.hx * Math.abs(nx * box.cs - nz * box.sn) + box.hz * Math.abs(nx * box.sn + nz * box.cs);
      const into = road.w / 2 + reach + 0.18 - Math.hypot(u, v);
      if (into > worst) {
        worst = into;
        hit = { dx, dz, nx, nz, gap: u * nx + v * nz - road.w / 2 };
      }
    }
  }
  return hit;
}

export function fitRacks(racks, colliders, trees = []) {
  const candidates = [], cells = new Map();
  for (const rack of racks) {
    if (rack.dock) continue;
    const frame = conflict(rack.x, rack.z, footprint(rack, rack.yaw));
    if (!frame) continue;
    const key = Math.floor(rack.x / 32) + Math.floor(rack.z / 32) * 4096;
    if (!cells.has(key)) cells.set(key, []);
    candidates.push({ rack, frame, nearby: cells.get(key) });
  }
  if (!candidates.length) return;
  // Index only those few blocks with an affected stand. Include parked
  // vehicles, trees, poles, kiosks, café chairs and building outlines.
  function index(c) {
    const i1 = Math.floor((c.maxX + 14) / 32), j1 = Math.floor((c.maxZ + 14) / 32);
    for (let j = Math.floor((c.minZ - 14) / 32); j <= j1; j++) {
      for (let i = Math.floor((c.minX - 14) / 32); i <= i1; i++) cells.get(i + j * 4096)?.push(c);
    }
  }
  for (const c of colliders) index(c);
  // The collision set only includes the trees that are currently loaded.
  for (const t of trees) index({ minX: t.x - 0.8, maxX: t.x + 0.8, minZ: t.z - 0.8, maxZ: t.z + 0.8 });
  for (const { rack, frame, nearby } of candidates) {
    const { dx, dz, nx, nz, gap } = frame;
    // A single bike parallel to the curb. For a longer row, put the
    // stands along it so the last bike doesn't project into the road.
    const yaw = rack.n === 1 ? Math.atan2(-dz, dx) : Math.atan2(dx, dz);
    const box = footprint(rack, yaw);
    const reach = rack.n === 1 ? box.hz : box.hx;
    const clear = (x, z) => {
      for (const c of nearby) {
        if (x - box.ex > c.maxX || x + box.ex < c.minX || z - box.ez > c.maxZ || z + box.ez < c.minZ) continue;
        if (rack.g > c.maxY || rack.g + 1.26 < c.minY) continue;
        if (!c.polygon || polygonBoxOverlaps(c.polygon, x, z, box.hx, box.hz, box.cs, box.sn)) return false;
      }
      return !racks.some((r) => r !== rack && Math.hypot(x - r.x, z - r.z) < 1.4 + (rack.n + r.n - 2) * STAND_GAP / 2)
        && !conflict(x, z, box);
    };
    let best = 7, target = null;
    for (const offset of [0.44, 0.9, 0.19, 1.43, 2.03]) {
      const across = reach + offset - gap;
      for (let k = 0; k <= 18; k++) {
        const along = Math.ceil(k / 2) * (k % 2 ? 0.56 : -0.56);
        const distance = Math.hypot(along, across) + Math.abs(offset - 0.44) * 0.42;
        if (distance >= best) break;
        const x = rack.x + nx * across + dx * along, z = rack.z + nz * across + dz * along;
        if (clear(x, z)) {
          target = { x, z, yaw };
          best = distance;
          break;
        }
      }
    }
    if (target) Object.assign(rack, target);
  }
}
