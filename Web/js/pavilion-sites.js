import { polygonContains } from './building-collision.js';
import { LIFT } from './ground-lifts.js';

// Seven and a half centimetres above the surrounding lawn, just
// above the highest trail, including its small forward depth bias.
export const PAD_LIFT = LIFT.lawn + .075;
export const LAMP_PITCH = 4.35;

// A mapped picnic shelter is often also in the building survey,
// which supplies an outline but would give it four solid walls.
// Share this plan between the block builder, drawing and collisions.
function layout(x, z, angle, width, depth, corners, height) {
  const c = Math.cos(angle), s = Math.sin(angle);
  const world = (u, v) => [x + c * u + s * v, z - s * u + c * v];
  const a = width * .5, b = depth * .5;
  // Clockwise from above in map coordinates. Use a short ridge on
  // an oblong hipped roof, a central crown on a polygonal shelter.
  const dx = b * .54, dz = b * .51;
  const roof = corners === 6 ?
    [[-a, 0], [-a * .53, b], [a * .53, b], [a, 0], [a * .53, -b], [-a * .53, -b]] :
    corners === 8 ?
      [[-a, -b + dz], [-a, b - dz], [-a + dx, b], [a - dx, b], [a, b - dz], [a, -b + dz], [a - dx, -b], [-a + dx, -b]] :
      [[-a, -b], [-a, b], [a, b], [a, -b]];
  const inset = gap => roof.map(([u, v]) => [u * (a - gap) / a, v * (b - gap) / b]);
  const rim = inset(Math.min(.67, b * .21)), apron = inset(Math.min(.244, b * .082));
  const eave = 2.76 + Math.min(.44, b * .068);
  const rise = Math.min(3.27, Math.max(.93, height - eave, b * .26));
  const posts = [], tables = [];
  const nx = Math.min(5, Math.max(1, Math.floor((width - 1.68) / 3.43)));
  const nz = depth > 7.8 ? 2 : 1;
  for (let i = 0; i < rim.length; i++) {
    const [u, v] = rim[i], [j, k] = rim[(i + 1) % rim.length];
    let n = Math.ceil(Math.hypot(u - j, v - k) / 5.94);
    // Centre the clear span between columns at each end of an aisle.
    if (n % 2 === 0 && ((nx % 2 === 0 && u * j < 0) || (nz === 2 && v * k < 0))) n++;
    for (let q = 0; q < n; q++) posts.push([u + (j - u) * q / n, v + (k - v) * q / n]);
  }
  // Allow a central aisle and gaps between the ends of adjoining
  // tables. The tables are real seats, with their own knockdowns.
  for (let k = 0; k < nx; k++) for (let j = 0; j < nz; j++) {
    const u = (k - (nx - 1) * .5) * Math.min(4.05, (width - 2.38) / nx);
    const v = (j - (nz - 1) * .5) * Math.min(4.6, (depth - 1.79) / nz);
    if (posts.some(([l, r]) => Math.abs(l - u) < 1.27 && Math.abs(r - v) < 1.13)) continue;
    tables.push([u, v]);
  }
  return { x, z, angle, world, a, b, eave, rise, roof, posts, apron, tables };
}

// Choose the tightest rectangle parallel to a surveyed edge. A world
// aligned box would double the size of a pavilion turned 45 degrees.
function fit(originX, originZ, yaw, block) {
  if (!block) return layout(originX, originZ, yaw === 9 ? 0 : yaw, 7.8, 6.4, 4, 4);
  const ring = block.polygons[0].outer;
  let best = Infinity, frame;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i], q = ring[(i + 1) % ring.length];
    const angle = Math.atan2(p.z - q.z, q.x - p.x), c = Math.cos(angle), s = Math.sin(angle);
    let l = Infinity, r = -Infinity, f = Infinity, h = -Infinity;
    for (const { x, z } of ring) {
      const u = c * x - s * z, v = s * x + c * z;
      l = Math.min(l, u); r = Math.max(r, u); f = Math.min(f, v); h = Math.max(h, v);
    }
    const area = (r - l) * (h - f);
    if (area >= best) continue;
    best = area;
    const u = (r + l) / 2, v = (f + h) / 2, w = r - l, d = h - f;
    frame = [c * u + s * v, -s * u + c * v, w >= d ? angle : angle + Math.PI / 2, Math.max(w, d), Math.min(w, d)];
  }
  if (!frame || frame[3] > 27 || frame[4] < 3 || best > 350) return null;
  return layout(...frame, ring.length, block.height);
}

export function parkPavilions(amenities, survey, landmarks, bleachers, blockAt) {
  const taken = new Set(landmarks.flatMap(c => c.replaces ?? []));
  const replaces = new Set(), sites = [];
  for (let i = 0; i < amenities.length; i += 4) {
    if (amenities[i + 2] !== 6) continue;
    const x = amenities[i], z = amenities[i + 1];
    if (!blockAt(x, z) || bleachers.some(b => x > b.minX - 2.5 && x < b.maxX + 2.5 && z > b.minZ - 2.5 && z < b.maxZ + 2.5)) continue;
    const block = survey.find(b => b.minX <= x && b.maxX >= x && b.minZ <= z && b.maxZ >= z
      && b.polygons.some(p => polygonContains(p, x, z)));
    // Only replace small park roofs. Preserve occupied buildings
    // and landmarks that already replace this outline (restrooms).
    if (block && (taken.has(block) || replaces.has(block) || block.kind !== 6 || block.height > 7 || block.polygons.length !== 1)) continue;
    const site = fit(x, z, amenities[i + 3], block);
    if (!site) continue;
    if (block) replaces.add(block);
    // Keep the survey's own picnic tables where already present.
    site.tables = site.tables.filter(([u, v]) => {
      const [a, b] = site.world(u, v);
      for (let j = 0; j < amenities.length; j += 4) {
        if (amenities[j + 2] !== 6 && (amenities[j] - a) ** 2 + (amenities[j + 1] - b) ** 2 < 2.45 ** 2) return false;
      }
      return true;
    });
    sites.push(site);
  }
  return { replaces, sites };
}

// Outward planes of a clockwise, convex perimeter. The weather
// shader and the walkable surface share the site's exact orientation.
function shell(site, ring) {
  const vertices = ring.map(([u, v]) => site.world(u, v));
  return vertices.map(([x, z], i) => {
    const [a, b] = vertices[(i + 1) % vertices.length], d = Math.hypot(a - x, b - z);
    const nx = (z - b) / d, nz = (a - x) / d;
    return [nx, nz, x * nx + z * nz];
  });
}

export function pavilionRoofs(sites, ground) {
  return sites.map(p => {
    const r = Math.hypot(p.a, p.b), y = ground(p.x, p.z) + PAD_LIFT;
    return { planes: shell(p, p.roof), y0: y - 1, y1: y + p.eave + p.rise,
      x0: p.x - r, x1: p.x + r, z0: p.z - r, z1: p.z + r };
  });
}

// Reject whole cells before testing a point against any perimeter.
export function pavilionIndex(sites) {
  const cells = new Map();
  const key = (x, z) => Math.floor(x / 40) * 100003 + Math.floor(z / 40);
  for (const site of sites) {
    const { x, z, a, b, angle } = site;
    const c = Math.cos(angle), s = Math.sin(angle);
    const entry = { x, z, a, b, c, s, planes: shell(site, site.apron) };
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      const k = key(x + dx * 40, z + dz * 40);
      if (!cells.has(k)) cells.set(k, []);
      cells.get(k).push(entry);
    }
  }
  function top(x, z, terrain) {
    const row = cells.get(key(x, z));
    if (row) {
      nextPad: for (const { planes } of row) {
        for (const pl of planes) if (pl[0] * x + pl[1] * z > pl[2]) continue nextPad;
        return terrain + PAD_LIFT;
      }
    }
    return -Infinity;
  }
  // Allow the canopy to reach over the eaves while keeping trunks
  // and low shrubs out of the room.
  function clear(x, z, pad) {
    const row = cells.get(key(x, z));
    if (!row) return true;
    for (const p of row) {
      const u = x - p.x, v = z - p.z;
      if (Math.abs(u * p.c - v * p.s) < p.a + pad && Math.abs(u * p.s + v * p.c) < p.b + pad) return false;
    }
    return true;
  }
  return { top, clear };
}
