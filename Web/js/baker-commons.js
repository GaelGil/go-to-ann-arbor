// Baker Commons, across S Main from W Jefferson. The lot is reached from Packard, up on the terrace.
// USGS 3DEP (1 m) puts its west end about 4.5–5 m above Main. In the 6 m grid the extra sample kept
// level beyond the sidewalk extended a whole cell into the lot. Keep the same bank as the apartment
// building beside it, from the last level sidewalk sample at x = -18 to the crest at x = -12.
const crest = -12;

export function gradeBakerLot({ x0, z0, step, cols, rows, heights }) {
  const c = (crest - x0) / step;
  if (step !== 6 || !Number.isInteger(c) || c < 1 || c + 1 >= cols) return;
  for (let z = 414; z <= 438; z += step) {
    const r = (z - z0) / step;
    if (!Number.isInteger(r) || r < 0 || r >= rows) continue;
    const i = r * cols + c;
    // About two percent of fall to the west across the lot, as in the survey.
    heights[i] = Math.max(heights[i], heights[i + 1] - .12);
  }
}

// The two western corners of the mapped lot overhang the crest by 3 m. Bring the entire lot
// outline in together so cars, stripes and snowplow piles use the same edge as the asphalt.
export function fitBakerLot(ring) {
  if (ring.some(p => p.x < -17 || p.x > 18 || p.z < 410 || p.z > 435)) return;
  for (const p of ring) p.x = Math.max(p.x, crest);
}

// Grass down to the back of the sidewalk, turning the corner above the building to the south.
// The impervious-surface survey otherwise runs the plaza right down the slope.
export const BAKER_BANK = [
  [-17.7, 363], [-12, 368], [crest, 432.3], [12, 433.1], [14, 438.5],
  [4, 441.6], [-12.6, 441.5], [-19.5, 439.4], [-19.2, 414], [-18.4, 387]
];

// The slim rail and evergreens seen in the city's Baker Commons site photographs (4 & 5).
// Use the same trees, fences and plantings as the nearby yards.
export function plantBakerBank(yard) {
  yard.push({ kind: 'fence', style: 'rail', from: [crest - .05, 417.4], to: [crest - .05, 433.5],
    h: .87, color: '#455155' });
  yard.push({ kind: 'tree', leaves: 'evergreen', x: -13.3, z: 417, h: 6.6 });
  yard.push({ kind: 'tree', leaves: 'evergreen', x: -12.9, z: 434.6, h: 6.1 });

  // Low spreading junipers in drifts. Leave breaks for the lawn and keep the sidewalk clear.
  for (const [x0, z0, count] of [[-17.5, 368, 11], [-17.4, 385, 8], [-17.5, 399, 8],
    [-15, 412, 7], [-16.4, 416, 6], [-13.4, 420, 4], [-16.2, 430, 4], [-13.9, 432, 6]]) {
    for (let i = 0; i < count; i++) {
      const z = z0 + 1.12 * i, x = x0 + .43 * Math.cos(z * 1.7);
      yard.push({ kind: 'shrub', x, z, w: 1.45 + .26 * Math.cos(z), d: 2.32 + .44 * Math.sin(z * 2.6),
        h: 1.35 + .43 * Math.cos(z * 1.2), color: i % 3 ? '#406445' : '#305749' });
    }
  }
}
