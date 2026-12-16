import { groundHeight } from './terrain.js';
import { SHOP_TYPES, SHOP_CUISINES, signType, signCuisine, signPlace, awningOver, shopLookOf } from './shop-types.js';
import { marqueeSigns } from './theater-marquees.js';

const OWN_SIGNS = [[-165, 632.4], [-314.6, 74.2], [1078.8, 1536.7]];

// The lettering sits on the same surface as its host. A surveyed
// centre is 18 cm in front of a wall or 2 cm off a canopy. Neither
// offset belongs in the depth of a channel letter.
function storeMount({ x, z, nx, nz, w, fascia, ground }, bay, type, awning) {
  if (awning) {
    const { top, out, height } = awning.canopy;
    const nx = Math.cos(awning.ry), nz = -Math.sin(awning.ry);
    return { x: awning.x + nx * (out - .75 + .019), z: awning.z + nz * (out - .75 + .019),
      nx, nz, y: awning.y - 3.05 + top - height * .5, width: awning.d - .39, height: height - .069,
      cloth: true, light: awning.colorIdx === 3 };
  }
  // Photo paint index, or the business's frame paint where there was
  // no survey. Unspecified colours in createStorefront are dark.
  const frame = (bay?.record.shopLook >> 7) & 15;
  const light = !!fascia || (frame ? [5, 6, 10].includes(frame) : (shopLookOf(type).frame || 0) >= 0x808080);
  const off = fascia ? .02 : .18;
  const wall = bay && !fascia;
  const low = wall && bay.record.height + bay.drop < 3.73;
  const middle = wall ? Math.min(3.334, bay.record.height + bay.drop - .41) : fascia ?? 3.32;
  const width = bay ? Math.min(bay.width - .58, Math.max(w, bay.width * .71)) : w;
  return { x: x - off * nx, z: z - off * nz, nx, nz, y: (ground ?? groundHeight(x, z)) + middle, width,
    height: fascia ? .59 : low ? .53 : .66, fascia: !!fascia, light, wall, low };
}

// Hand-built landmarks supply the wood or masonry that can actually
// carry type. Fit individual panels centrally. On a long continuous
// course keep the survey's position along the street.
function landmarkMount(bands, x, z, nx, nz, w, name) {
  let nearest, best = 7;
  for (const b of bands) {
    if (b.tenant) {
      if (name === b.tenant && Math.hypot(x - b.x, z - b.z) < 70) return b;
      continue;
    }
    if (nx * b.nx + nz * b.nz < .98) continue;
    const dx = x - b.x, dz = z - b.z;
    if (Math.abs(dx * b.nx + dz * b.nz) > (b.tolerance || .5)) continue;
    const dxWall = dx * b.nz - dz * b.nx;
    const width = Math.min(b.width, w);
    const room = b.continuous ? (b.width - width) / 2 : 0;
    const u = Math.max(-room, Math.min(room, dxWall)), error = Math.abs(dxWall - u);
    if (error >= best) continue;
    nearest = { ...b, x: b.x + b.nz * u, z: b.z - b.nx * u, width };
    best = error;
  }
  return nearest;
}

// Two records on the same wall can be the same shop, or two
// departments of it. Keep both map entries, put the name up once.
function joinNames(left, right) {
  if (!left || left.mount.cloth || right.mount.cloth || left.skip || right.skip) return;
  const a = left.mount, b = right.mount;
  if (Math.abs(a.y - b.y) > .1 || a.fascia !== b.fascia) return;
  const key = (name) => name.toLowerCase().replace(/^the /, '');
  if (key(left.name) === key(right.name)) {
    const keeper = left.name.length >= right.name.length ? left : right;
    const other = keeper === left ? right : left;
    const span = left.bay.width + right.bay.width;
    Object.assign(keeper.mount, { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, y: (a.y + b.y) / 2,
      width: Math.min(span - .8, keeper.mount.width * 1.44), span });
    other.skip = true;
    return;
  }
  const main = left.name.length < right.name.length ? left : right;
  const extra = main === left ? right : left;
  if (extra.name.startsWith(main.name + ' ')) {
    const department = extra.name.slice(main.name.length + 1);
    if (/^(Tearoom|Grocery)$/.test(department)) extra.label = department;
  }
}

// Where tenants share the last bay, split its lintel. Test against
// the building wall even if the sign is on a canopy over the walk.
function shareLintel(shop, placed) {
  const a = shop.mount;
  for (const other of placed) {
    const b = other.mount;
    if (b.shared || b.span || a.nx * b.nx + a.nz * b.nz < .98) continue;
    const dx = a.x - other.bay.x, dz = a.z - other.bay.z;
    const u = dx * b.nz - dz * b.nx;
    if (Math.abs(dx * b.nx + dz * b.nz) > .5 || Math.abs(u) > other.bay.width * .5) continue;
    const shift = Math.sign(u || 1) * other.bay.width * .25;
    b.width = other.bay.width / 2 - .5;
    b.shared = true;
    shop.mount = { ...b, x: b.x + shift * b.nz, z: b.z - shift * b.nx, wall: false };
    b.x -= shift * b.nz;
    b.z += shift * b.nx;
    return;
  }
}

export function signSites({ names, list }, count, bays, bands) {
  const bySign = new Map(bays.filter(b => b.own).map(b => [b.sign, b]));
  const cloth = new Set(), sites = [], rows = new Map(), loose = [];
  for (let i = 0; i < count; i++) {
    const [x, z, deg, w, y, ni, cat] = list.slice(i * 7, i * 7 + 7);
    // Marquees and the modelled corner shops carry their own lettering.
    if (marqueeSigns.has(i) || OWN_SIGNS.some(([sx, sz]) => Math.hypot(x - sx, z - sz) < 3)) continue;
    const place = signPlace(i), bay = bySign.get(i);
    const type = SHOP_TYPES[signType(i)], cuisine = SHOP_CUISINES[signCuisine(i)];
    const site = { i, name: names[ni], type, cuisine, cat, bay, ground: place?.ground };
    if (place) {
      const awning = awningOver(place.x, place.z, place.nx, place.nz);
      site.mount = storeMount(place, bay, type, awning && !cloth.has(awning) && awning);
      if (awning) {
        if (cloth.has(awning)) site.mount.y = Math.max(site.mount.y, awning.y + .71);
        cloth.add(awning);
      }
      if (bay) {
        if (!rows.has(bay.row)) rows.set(bay.row, []);
        rows.get(bay.row)[bay.col] = site;
      }
    } else {
      const theta = deg * Math.PI / 180, nx = Math.sin(theta), nz = Math.cos(theta);
      site.mount = landmarkMount(bands, x, z, nx, nz, w, site.name);
      if (!site.mount) {
        site.mount = { x, z, nx, nz, y: groundHeight(x, z) + y, width: w, height: .57,
          light: (shopLookOf(type).frame || 0) >= 0x808080, loose: true };
        loose.push(site);
      }
    }
    sites.push(site);
  }
  for (const row of rows.values()) row.forEach((site, i) => joinNames(row[i - 1], site));
  const placed = sites.filter(s => s.bay && !s.skip && !s.mount.cloth);
  for (const site of loose) shareLintel(site, placed);
  return sites.filter(s => !s.skip);
}
