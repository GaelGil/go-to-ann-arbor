import { polygonContains } from './building-collision.js';

// Eight centimetres above the slab on level ground (the building
// datum is already eight centimetres above the terrain).
export const SHOP_FLOOR = .16;
export const MAX_SHOP_STEPS = 7;
export const STEP_RUN = .275;
export const LANDING = .32;
export const stepWidth = i => 1.34 + .037 * i;

// Keep the storefront, entrance and downhill floors on their existing datum.
// A survey height rarely divides evenly by a nominal storey. Share the spare
// space between upstairs rooms instead of leaving a blind wall below the roof.
export function upperStorey(height, groundFloor) {
  const room = height + .22 - groundFloor - .34; // curb and parapet
  if (room < 2.72) return groundFloor;
  const count = Math.min(Math.floor(room / 2.72), Math.max(1, Math.round(room / Math.min(3.55, groundFloor))));
  return Math.min(room / count, 4.35);
}

// Pick a whole window bay with level ground in front of it. The wall runs
// clockwise from (x,z), its positive normal pointing out. A doorway level
// is independent of the datum used to count the floors in the building.
export function entryGrade(x, z, nx, nz, span, g, top, pierWidth, pitch, neighbours, ground) {
  if (span < 3.3 || top - g < 2.83) return null;
  const pier = Math.min(pierWidth, .2 * span);
  const run = span - 2 * pier;
  const bays = Math.max(1, Math.round(run / pitch));
  const bay = run / bays;
  const blocked = (x, z) => {
    for (const b of neighbours) {
      if (x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1 &&
        b.polygons.some(p => polygonContains(p, x, z))) return true;
    }
    return false;
  };
  const centre = (bays - 1) >> 1;
  const double = span >= (pierWidth ? 18 : 5) && bay >= 2.18;
  const reach = double ? .95 : .56;
  let best = null, score = Infinity;
  // Try the middle first, then the bays on either side. Skip a blind
  // return, a steep crossfall, or a washout right in front of the sill.
  for (let i = 0; i < Math.min(7, bays); i++) {
    const slot = centre + (i % 2 ? (i + 1) / 2 : -i / 2);
    const u = pier + bay * (slot + .5);
    if (u < 1.24 || span - u < 1.24) continue;
    const cx = x + nz * u, cz = z - nx * u;
    if (blocked(cx + nx, cz + nz) || blocked(cx + nx * .43 + reach * nz, cz + nz * .43 - reach * nx)
      || blocked(cx + nx * .43 - reach * nz, cz + nz * .43 + reach * nx)) continue;
    const here = (side, out) => ground(cx + nz * side + nx * out, cz - nx * side + nz * out);
    const a = here(-reach, .12), b = here(reach, .12), c = here(0, 0);
    const high = Math.max(a, b, c);
    const runout = Math.abs(here(0, .86) - c);
    const fall = high - Math.min(a, b, c);
    if (fall > .15 || high - c > .105 || runout > .16 || top - high < 2.88 || Math.abs(high - g) > 31) continue;
    const rank = fall + runout * .32 + .023 * Math.abs(slot - (bays - 1) * .5);
    if (rank >= score) continue;
    // The leaf starts 10 cm above the bottom of the stonework, just
    // clear of the slab (16 cm) and the lawns (18 cm) at the high jamb.
    score = rank;
    best = { u, level: high + .103 - g, double };
    if (rank < .041) break;
  }
  return best;
}

// A sloped street can uncover entire floors below the uphill datum.
// Divide a wall only at the mullion where a complete extra floor fits.
// End is a fraction of the original wall so upper sills and courses
// remain continuous through each cut. The mesh itself keeps its base.
export function lowerFloors(x, z, nx, nz, span, g, base, material, ground) {
  const h = material.facadeFloorHeight;
  if (g - base < h || !h || span < 2.5) return null;
  const pier = Math.min(material.facadePier ?? 0, span * .2);
  const run = span - 2 * pier;
  const count = Math.max(1, Math.round(run / material.facadeWindowWidth));
  const pitch = run / count;
  const pieces = [];
  const height = (u, d) => ground(x + u * nz + nx * d, z - u * nx + nz * d);
  let last = -1;
  for (let i = 0; i < count; i++) {
    const u = pier + pitch * (i + .5);
    // Keep at least the bottom rail above the high jamb. Glass walls
    // come right down to the sill, brick ones have a knee wall.
    const high = Math.max(height(u, 0), height(u - pitch * .46, .15), height(u + pitch * .46, .15));
    const sill = pier ? .32 : 0;
    const floors = Math.max(0, Math.floor((g - Math.max(base, high + .24 - sill)) / h));
    if (last === floors) continue;
    if (i) pieces.push({ end: (pier + i * pitch) / span, depth: last * h });
    last = floors;
  }
  if (!last && !pieces.length) return null;
  pieces.push({ end: 1, depth: last * h });
  return pieces;
}
