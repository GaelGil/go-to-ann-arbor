import { GEO } from './city-geodata.js';
import { trailGrid } from './trail-grid.js';
import { nearestRoads } from './city-config.js';
import { polygonBoxOverlaps } from './building-collision.js';

export const STAND_GAP = 0.85;

// The map's point can fall in a parking bay when the rendered street is
// wider than the surveyed one. Allow for the whole row, including bikes
// on either side, rather than just the small footprint of a steel stand.
function footprint(rack, yaw) {
  const cs = Math.cos(yaw), sn = Math.sin(yaw);
  // Leave room for the handlebars at checkout, half way
  // between two stands, including both ends of the row.
  const hx = rack.dock ? 1.69 : 1.12;
  const hz = rack.dock ? rack.n * .5 + .61 : (rack.n - 1) * STAND_GAP * .5 + .78;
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
    const frame = !rack.dock && conflict(rack.x, rack.z, footprint(rack, rack.yaw));
    const key = Math.floor(rack.x / 32) + Math.floor(rack.z / 32) * 4096;
    if (!cells.has(key)) cells.set(key, []);
    candidates.push({ rack, frame, nearby: cells.get(key) });
  }
  if (!candidates.length) return;
  // Index only blocks containing mapped bike rows. Include parked
  // vehicles, trees, poles, kiosks, café chairs and building outlines.
  function index(c) {
    const i1 = Math.floor((c.maxX + 19) / 32), j1 = Math.floor((c.maxZ + 19) / 32);
    for (let j = Math.floor((c.minZ - 19) / 32); j <= j1; j++) {
      for (let i = Math.floor((c.minX - 19) / 32); i <= i1; i++) cells.get(i + j * 4096)?.push(c);
    }
  }
  for (const c of colliders) index(c);
  // The collision set only includes the trees that are currently loaded.
  for (const t of trees) index({ minX: t.x - 0.8, maxX: t.x + 0.8, minZ: t.z - 0.8, maxZ: t.z + 0.8 });
  for (const { rack, frame, nearby } of candidates) {
    if (!frame) continue;
    const { dx, dz, nx, nz, gap } = frame;
    // A single bike parallel to the curb. For a longer row, put the
    // stands along it so the last bike doesn't project into the road.
    const yaw = rack.n === 1 ? Math.atan2(-dz, dx) : Math.atan2(dx, dz);
    const box = footprint(rack, yaw);
    const reach = rack.n === 1 ? box.hz : box.hx;
    const clear = (x, z) => {
      for (const c of nearby) {
        if (x - box.ex > c.maxX || x + box.ex < c.minX || z - box.ez > c.maxZ || z + box.ez < c.minZ) continue;
        if (rack.g > c.maxY || rack.g + 1.8 < c.minY) continue;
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

  // Many of the survey points are right against a building, or in
  // a courtyard with an irregular outline. Make space for the row,
  // both wheels and the neighbouring row before fitting solid posts.
  const placed = racks.map(r => rowBox(r));
  const offsets = [];
  for (const x of [0, .42, -.42, .88, -.88, 1.46, -1.46, 2.2, -2.2, 3.1, -3.1, 4.2, -4.2,
    5.6, -5.6, 7.3, -7.3, 9, -9, 11, -11, 13, -13]) {
    for (const z of [0, .47, -.47, 1, -1, 2, -2, 3.25, -3.25, 4.8, -4.8, 6.6, -6.6, 9, -9, 12, -12]) {
      const d = Math.hypot(x, z);
      if (d < 13.5) offsets.push({ x, z, d });
    }
  }
  offsets.sort((a, b) => a.d - b.d);
  const paths = trailGrid(GEO.trails);
  for (const [i, { rack, nearby }] of candidates.entries()) {
    const others = placed.filter((r, j) => j !== i && Math.abs(r.x - rack.x) < 27 && Math.abs(r.z - rack.z) < 27);
    const clear = b => {
      for (const c of nearby) {
        if (b.x - b.ex > c.maxX || b.x + b.ex < c.minX || b.z - b.ez > c.maxZ || b.z + b.ez < c.minZ ||
          rack.g > c.maxY || rack.g + 1.8 < c.minY || c.stepOn) continue;
        if (c.polygon && !polygonBoxOverlaps(c.polygon, b.x, b.z, b.hx, b.hz, b.cs, b.sn)) continue;
        if (c.obb && apart(b, c.obb.cx, c.obb.cz, c.obb)) continue;
        return false;
      }
      for (const o of others) if (!apart(b, o.x, o.z, o)) return false;
      return true;
    };
    // Prefer enough space to ride two metres away on at least
    // one side. A narrow courtyard is still a valid parking spot.
    const runout = b => {
      if (rack.dock) return true;
      const d = .88;
      const front = { ...b, hx: b.hx + d, ex: b.ex + d * Math.abs(b.cs), ez: b.ez + d * Math.abs(b.sn) };
      for (const s of [d, -d]) {
        front.x = b.x + b.cs * s;
        front.z = b.z - b.sn * s;
        if (clear(front)) return true;
      }
      return false;
    };
    if (clear(placed[i]) && !conflict(placed[i].x, placed[i].z, placed[i]) && !onWalk(placed[i], paths) && runout(placed[i])) continue;
    const { cs, sn } = placed[i];
    let target = null, best = Infinity;
    for (const offset of offsets) {
      if (offset.d >= best) break;
      const x = rack.x + cs * offset.x + sn * offset.z, z = rack.z - sn * offset.x + cs * offset.z;
      for (const turn of [0, Math.PI / 2]) {
        let score = offset.d + (turn ? .57 : 0);
        if (score >= best) continue;
        const yaw = rack.yaw + turn;
        const b = rowBox(rack, x, z, yaw);
        if (!clear(b) || conflict(b.x, b.z, b)) continue;
        // Only compromise on the paving margin if nowhere else
        // fits between the kerb and the building.
        if (onWalk(b, paths)) score += 30;
        if (!runout(b)) score += 14;
        if (score >= best) continue;
        target = { x, z, yaw };
        best = score;
        placed[i] = b;
      }
    }
    if (target) Object.assign(rack, target);
  }
}

// Match the actual walking routes, including short diagonal links
// at intersections. The path index reaches six metres past the path.
function onWalk(b, paths) {
  const steps = Math.floor(b.hz / 5);
  for (let i = 0; i <= steps; i++) {
    const d = (2 * i - steps) * b.hz / (steps + 1);
    for (const p of paths.near(b.x + b.sn * d, b.z + b.cs * d)) {
      const len = Math.hypot(p.dx, p.dz);
      const walk = { cs: p.dz / len, sn: p.dx / len, hx: Math.max(.78, p.half), hz: len / 2 + .24 };
      if (!apart(b, p.ax + p.dx * .5, p.az + p.dz * .5, walk)) return true;
    }
  }
  return false;
}

function rowBox(rack, x = rack.x, z = rack.z, yaw = rack.yaw) {
  const b = footprint(rack, yaw);
  // Docked bikes project out on one side. Include the kiosk at
  // the first post and space to pull back from the wheel lock.
  b.x = rack.dock ? x + 1.32 * b.cs - .605 * b.sn : x;
  b.z = rack.dock ? z - 1.32 * b.sn - .605 * b.cs : z;
  return b;
}

export function apart(b, x, z, o) {
  const dx = x - b.x, dz = z - b.z;
  const c = Math.abs(o.cs * b.cs + o.sn * b.sn), s = Math.abs(o.cs * b.sn - o.sn * b.cs);
  return Math.abs(dx * b.cs - dz * b.sn) > b.hx + c * o.hx + s * o.hz ||
    Math.abs(dx * b.sn + dz * b.cs) > b.hz + s * o.hx + c * o.hz ||
    Math.abs(dx * o.cs - dz * o.sn) > o.hx + c * b.hx + s * b.hz ||
    Math.abs(dx * o.sn + dz * o.cs) > o.hz + s * b.hx + c * b.hz;
}
