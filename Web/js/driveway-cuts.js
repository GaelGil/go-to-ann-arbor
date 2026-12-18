// Surveyed driveway and alley mouths. Each row is [x, z, outward
// normal, width]. Share the same lookup for a post and a moving tyre.
import { staticGrid } from './static-grid.js';
import { LIFT } from './ground-lifts.js';

export const CURB_DEPTH = .25;
export const flareWidth = width => Math.min(.42, width * .2);
const CELL = 40;
const bin = x => Math.floor(x / CELL);

let last;
export function drivewayCuts(data) {
  if (last?.data === data) return last;
  // One index for parking, house entrances and tyre contact. Keep
  // offsets into the survey, even for the long drives behind the curb.
  let widest = 0;
  const { bucket, start, ids } = staticGrid(CELL, visit => {
    for (let i = 0; i < data.length; i += 5) {
      const x = data[i], z = data[i + 1];
      widest = Math.max(widest, data[i + 4] * .5);
      visit(x, z, x, z, i);
    }
  });
  function near(x, z, radius = null) {
    const r = radius ?? widest + 1;
    for (let u = bin(x - r); u <= bin(x + r); u++) for (let v = bin(z - r); v <= bin(z + r); v++) {
      const k = bucket(u, v);
      if (k < 0) continue;
      for (let j = start[k]; j < start[k + 1]; j++) {
        const i = ids[j];
        if ((data[i] - x) ** 2 + (data[i + 1] - z) ** 2 < (radius ?? data[i + 4] * .5 + 1) ** 2) return true;
      }
    }
    return false;
  }
  function onDrive(x, z, length, pad = 0) {
    const r = length + widest + 2 * pad;
    for (let u = bin(x - r); u <= bin(x + r); u++) for (let v = bin(z - r); v <= bin(z + r); v++) {
      const k = bucket(u, v);
      if (k < 0) continue;
      for (let j = start[k]; j < start[k + 1]; j++) {
        const i = ids[j], dx = data[i] - x, dz = data[i + 1] - z;
        const nx = data[i + 2], nz = data[i + 3], along = dx * nx + dz * nz;
        if (along > -pad && along < length + pad && Math.abs(dz * nx - dx * nz) < data[i + 4] * .5 + pad) return true;
      }
    }
    return false;
  }
  // Negative off the opening. The two shoulders of the cut return
  // gradually to the full height of the adjoining granite.
  function support(x, z, ux, uz, radius, surface, paved) {
    const r = widest + Math.max(radius, CURB_DEPTH);
    let best = -1;
    for (let u = bin(x - r); u <= bin(x + r); u++) for (let v = bin(z - r); v <= bin(z + r); v++) {
      const k = bucket(u, v);
      if (k < 0) continue;
      for (let j = start[k]; j < start[k + 1]; j++) {
        const i = ids[j];
        const dx = data[i] - x, dz = data[i + 1] - z;
        const nx = data[i + 2], nz = data[i + 3], width = data[i + 4];
        const depth = dx * nx + dz * nz;
        if (depth < -radius || depth >= CURB_DEPTH) continue;
        const edge = width * .5 - Math.abs(dx * nz - dz * nx);
        if (edge <= 0) continue;
        const facing = Math.abs(ux * nx + uz * nz);
        const lip = LIFT.curb * Math.max(0, 1 - edge / flareWidth(width));
        const top = surface(x - nx * (CURB_DEPTH + .02 - depth), z - nz * (CURB_DEPTH + .02 - depth), paved);
        if (top < LIFT.curb) continue;
        // Prefer the deeper cut where adjacent driveway mouths overlap.
        const h = rollOnApron(depth, facing, radius, lip, top);
        if (best < 0 || h < best) best = h;
      }
    }
    return best;
  }
  return last = { data, near, onDrive, support };
}

// Highest support under a wheel: road, leading corner, tangent to
// the ramp, or the back edge where the drive paving meets the ramp.
// The bank angle and thickness match curbAlong in city-grid.js.
export function rollOnApron(depth, facing, radius, lip, top) {
  if (depth >= CURB_DEPTH) return top;
  const along = Math.max(facing, .0001);
  const slope = LIFT.curb / CURB_DEPTH;
  const k = slope * along;
  const end = (CURB_DEPTH - depth) / along;
  const t = Math.min(end, radius * k / Math.sqrt(1 + k * k));
  const at = Math.max(0, -depth / along);
  const edge = at >= radius ? 0 : lip + Math.sqrt(radius ** 2 - at ** 2) - radius;
  const back = end >= radius ? 0 : top + Math.sqrt(radius ** 2 - end ** 2) - radius;
  const ramp = t < at ? 0 : (depth + t * along) * slope + Math.sqrt(radius ** 2 - t ** 2) - radius;
  return Math.max(0, edge, ramp, back);
}
