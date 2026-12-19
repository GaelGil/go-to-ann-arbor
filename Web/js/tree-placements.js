import { blockAt } from './city-config.js';
import { GEO } from './world-geodata.js';
import { LIFT } from './ground-lifts.js';

function hashPos(x, y, z) {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
  return s - Math.floor(s);
}

// Fit surveyed street trees to the modeled curbs, preserving nearby park and plaza trees.
// kinds and heights (tree-geodata.js): each surveyed tree's kind (trees.js SPECIES, 255 not known) and height (m, 0 not known)
function placeStreetTrees(points, existingSites, isClear, kinds = null, heights = null) {
  const cells = new Map();
  const insert = (site) => {
    const key = Math.floor(site.x / 4) * 100000 + Math.floor(site.z / 4);
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push(site);
  };
  for (const site of existingSites) insert(site);
  const occupied = (x, z) => {
    const cx = Math.floor(x / 4), cz = Math.floor(z / 4);
    for (let ix = cx - 1; ix <= cx + 1; ix++) {
      for (let iz = cz - 1; iz <= cz + 1; iz++) {
        const list = cells.get(ix * 100000 + iz);
        if (!list) continue;
        for (const s of list) {
          if ((s.x - x) ** 2 + (s.z - z) ** 2 < 9) return true;
        }
      }
    }
    return false;
  };

  const sites = [];
  for (let i = 0; i < points.length; i += 2) {
    const sourceX = points[i], sourceZ = points[i + 1];
    const originalBlock = blockAt(sourceX, sourceZ);
    const kind = kinds ? kinds[i / 2] : 255, height = heights ? heights[i / 2] : 0;
    // Lamp: the city's survey lists its park trees too (157 in Allmendinger Park): a tree in a park, or in a block
    // far from its curb, stands where it was surveyed, on the lawn, at its real kind and height, in place of the
    // canopy's fill around it (dropCanopyFill)
    const standing = () => {
      if (!isClear(sourceX, sourceZ)) return;
      const site = { x: sourceX, y: LIFT.lawn, z: sourceZ, scale: 1.2 + hashPos(sourceX, 6.1, sourceZ) * 0.4,
        species: kind !== 255 ? kind : hashPos(sourceX, 4.4, sourceZ) < 0.5 ? 3 : 4, noPit: true, surveyedPark: true };
      if (height > 0) site.height = height;
      sites.push(site);
      insert(site);
    };
    if (originalBlock && originalBlock.park > 0.6) { standing(); continue; }
    // a tree the survey has on a street's island (a boulevard median, a cul-de-sac's circle) stands where it was
    // surveyed, if the island is wide enough round it to hold one
    if (originalBlock?.median) {
      if ([[-1, 0], [1, 0], [0, -1], [0, 1]].every(([dx, dz]) => blockAt(sourceX + dx * 1.2, sourceZ + dz * 1.2) === originalBlock)) standing();
      continue;
    }
    const blocks = new Set();
    if (originalBlock) blocks.add(originalBlock);
    else {
      // (out to 4 m: the survey's points and the map's curbs are a few metres apart in places, most downtown, where
      // a tree surveyed in its pit can fall in the modeled roadway)
      for (const dx of [-4, -2, 0, 2, 4]) for (const dz of [-4, -2, 0, 2, 4]) {
        const b = blockAt(sourceX + dx, sourceZ + dz);
        if (b && b.park <= 0.6 && !b.median) blocks.add(b);
      }
    }

    // Only project onto edges within reach of the surveyed position.
    // A single block can have hundreds of edges well beyond the curb.
    const reach = originalBlock ? 8 : 4.5;
    let edge = null;
    for (const block of blocks) {
      for (let j = 0; j < block.poly.length; j++) {
        const a = block.poly[j], b = block.poly[(j + 1) % block.poly.length];
        if (sourceX < Math.min(a.x, b.x) - reach || sourceX > Math.max(a.x, b.x) + reach ||
            sourceZ < Math.min(a.z, b.z) - reach || sourceZ > Math.max(a.z, b.z) + reach) continue;
        const dx = b.x - a.x, dz = b.z - a.z, length = Math.hypot(dx, dz);
        if (length < 0.01) continue;
        const t = Math.max(0, Math.min(1, ((sourceX - a.x) * dx + (sourceZ - a.z) * dz) / (length * length)));
        const x = a.x + t * dx, z = a.z + t * dz;
        const distance = Math.hypot(sourceX - x, sourceZ - z);
        if (distance > reach || (edge && distance >= edge.distance)) continue;
        edge = { block, x, z, dx: dx / length, dz: dz / length, distance };
      }
    }
    if (!edge) { if (originalBlock) standing(); continue; }
    let nx = -edge.dz, nz = edge.dx;
    if (blockAt(edge.x + nx * 0.9, edge.z + nz * 0.9) !== edge.block) { nx = -nx; nz = -nz; }
    // Lamp: Ann Arbor's residential blocks have a grass tree lawn between the curb and the sidewalk (0.6 to 2.9 m in,
    // build-annarbor.py TREE_LAWN): their trees stand in the grass, no pit
    const treeLawn = edge.block.lawn && !edge.block.parkName && edge.block.area >= 600;
    const inset = treeLawn ? 1.75 : 0.9;
    const move = !originalBlock || edge.distance < inset || (treeLawn && edge.distance > 2.6);
    const x = move ? edge.x + nx * inset : sourceX;
    const z = move ? edge.z + nz * inset : sourceZ;
    // a tree well back from the tree lawn (behind the sidewalk, or where the modeled curb is off the real one) stands
    // where it was surveyed rather than being pulled to the curb or left out
    if ((x - sourceX) ** 2 + (z - sourceZ) ** 2 > (originalBlock ? 9 : 30)) { if (originalBlock) standing(); continue; }
    if (blockAt(x, z) !== edge.block) continue;
    if (!isClear(x, z) || occupied(x, z)) continue;

    const crossStreet = Math.abs(edge.dx) > Math.abs(edge.dz);
    const narrow = !treeLawn && crossStreet && !!blockAt(x - nx * 14, z - nz * 14);
    const pitS = narrow ? 0.7 : 1;
    if (!treeLawn) {
      let fits = true;
      for (const across of [-0.85, 0.85]) for (const along of [-1.3, 1.3]) {
        if (blockAt(x + across * pitS * nx + along * edge.dx,
          z + across * pitS * nz + along * edge.dz) !== edge.block) fits = false;
      }
      if (!fits) continue;
    }

    const r = hashPos(x, 6.1, z), species = hashPos(x, 4.4, z);
    const real = (site) => {
      if (kind !== 255) site.species = kind;
      if (height > 0) site.height = height;
      return site;
    };
    const yaw = Math.atan2(edge.dx, edge.dz);
    if (treeLawn) {
      const site = real({ x, y: 0.22, z, scale: 0.72 + r * 0.3, species: species < 0.45 ? 0 : species < 0.8 ? 2 : 1,
        yaw, sx: 1, tier: 1, noPit: true });
      sites.push(site);
      insert(site);
      continue;
    }
    const site = real({ x, y: 0.22, z, scale: narrow ? 0.54 + r * 0.1 : 0.6 + r * 0.2,
      species: narrow ? 1 : species < 0.4 ? 0 : species < 0.75 ? 1 : 2,
      yaw, sx: 0.82, tier: crossStreet ? 2 : 1, pitRot: yaw, grate: !crossStreet, pitS });
    sites.push(site);
    insert(site);
  }
  return sites;
}

// The canopy's fill trees (city-grid.js, `likeStreet` and no height of their own) within `reach` of a surveyed
// park tree are left out: the survey has the park's real trees
// (numeric cell keys, and a set of the cells beside any surveyed tree, so most of the ~370k fill trees are passed with
// one lookup at start-up)
function dropCanopyFill(sites, reach = 2.5) {
  const key = (cx, cz) => cx * 100000 + cz;
  const cells = new Map(), near = new Set();
  for (const t of sites) {
    if (!t.surveyedPark) continue;
    const cx = Math.floor(t.x / reach), cz = Math.floor(t.z / reach), k = key(cx, cz);
    if (!cells.has(k)) {
      cells.set(k, []);
      for (let ix = cx - 1; ix <= cx + 1; ix++) for (let iz = cz - 1; iz <= cz + 1; iz++) near.add(key(ix, iz));
    }
    cells.get(k).push(t);
  }
  if (!cells.size) return sites;
  // and every fill tree in a park the survey covers (one surveyed tree to each SURVEYED m² of it or more, as in
  // Allmendinger Park, 157 to its 3.4 ha): there the canopy only saw the surveyed trees from above, and its fill stood
  // among them as a second, made-up park of trees (not where the map draws woods: the survey leaves a park's woods out)
  const surveyed = surveyedParks(sites);
  return sites.filter((t) => {
    if (!t.likeStreet || t.height) return true;
    if (surveyed.length && !t.woods && surveyed.some((p) => t.x > p.x0 && t.x < p.x1 && t.z > p.z0 && t.z < p.z1 && inRings(p.rings, t.x, t.z))) return false;
    const cx = Math.floor(t.x / reach), cz = Math.floor(t.z / reach);
    if (!near.has(key(cx, cz))) return true;
    for (let ix = cx - 1; ix <= cx + 1; ix++) for (let iz = cz - 1; iz <= cz + 1; iz++) {
      const list = cells.get(key(ix, iz));
      if (list) for (const s of list) if ((s.x - t.x) ** 2 + (s.z - t.z) ** 2 < reach * reach) return false;
    }
    return true;
  });
}

const SURVEYED = 900;
const inRing = (r, x, z) => {
  let inside = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    if ((r[i + 1] > z) !== (r[j + 1] > z) && x < ((r[j] - r[i]) * (z - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) inside = !inside;
  }
  return inside;
};
// (outer ring less its holes)
const inRings = (rings, x, z) => inRing(rings[0], x, z) && !rings.slice(1).some((h) => inRing(h, x, z));
const ringArea = (r) => { let a = 0; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) a += r[j] * r[i + 1] - r[i] * r[j + 1]; return Math.abs(a) / 2; };
function surveyedParks(sites) {
  const trees = sites.filter((t) => t.surveyedPark), out = [];
  for (const park of GEO.parks || []) {
    if (park.cat === 'golf') continue;
    for (const ring of park.rings || []) { // (each a part of the park, flat x, z)
      const list = Array.isArray(ring[0]) ? ring : [ring], o = list[0];
      if (!o || o.length < 6) continue;
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (let i = 0; i < o.length; i += 2) { x0 = Math.min(x0, o[i]); x1 = Math.max(x1, o[i]); z0 = Math.min(z0, o[i + 1]); z1 = Math.max(z1, o[i + 1]); }
      const area = ringArea(o) - list.slice(1).reduce((a, h) => a + ringArea(h), 0);
      let n = 0;
      for (const t of trees) if (t.x > x0 && t.x < x1 && t.z > z0 && t.z < z1 && inRings(list, t.x, t.z)) n++;
      if (n >= 5 && n * SURVEYED >= area) out.push({ name: park.name, rings: list, x0, x1, z0, z1, n, area });
    }
  }
  return out;
}

// Give the walking surface room for a flared trunk, including at forks.
// Give the walking surface room for a flared trunk, including at forks.
// Apply before the tree instances, canopy and collision bodies are built.
export function pathTreeFilter(clearance, hikeClearance, species, canStand) {
  return t => {
    const gap = clearance(t.x, t.z);
    if (gap >= 6) return true;
    const fill = t.wild && t.likeStreet && !t.height && !t.surveyedPark && !t.champion;
    // A woodland tree can grow 1.21 × 1.35 wider at maturity.
    // The collar and buttresses at grade reach 1.75 × 1.47 radii.
    const trunk = (species[t.species] || species[0]).trunk.r;
    const margin = Math.max(1.12, trunk * (t.scale || 1) * 1.21 * 1.35 * 1.75 * 1.47 + .08);
    if (gap >= margin || hikeClearance(t.x, t.z) >= margin) return !fill || gap >= .6;
    if (fill) return false;
    // Where survey alignments differ, keep the measured tree beside
    // the trail. Test all adjoining ribbons at forks and switchbacks.
    for (let r = .5; r <= 4; r += .5) for (let i = 0; i < 12; i++) {
      const x = t.x + r * Math.cos(i * Math.PI / 6), z = t.z + r * Math.sin(i * Math.PI / 6);
      if (clearance(x, z) < margin || !canStand(x, z)) continue;
      t.x = x; t.z = z;
      return true;
    }
    return !!t.champion;
  };
}

export { placeStreetTrees, dropCanopyFill };
