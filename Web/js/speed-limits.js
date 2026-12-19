import { segmentGrid } from './static-grid.js';
import { GEO } from './world-geodata.js';

// The speed limit of the street under (x, z): its posted limit from OpenStreetMap's maxspeed or the city's
// (build-annarbor.py), else Ann Arbor's usual for its class, as traffic.js drives it and traffic-controls.js posts it.
// The street graph's links are cut into segments in a 40 m grid; the nearest one whose roadway holds the point wins,
// favouring one that runs the way the player is heading (at a corner the street they're on, not the cross street).

const CLASS_MPH = [55, 35, 30, 30, 25, 30, 25];
const halfWidth = w => (w > 3 ? w : 9.1) / 2 + 3; // roadway, gutters and survey tolerance
const { cell, start, ids, data } = segmentGrid(40, add => {
  const RG = GEO.roadGraph;
  if (!RG) return;
  const byName = new Map();
  for (const [a, b, ni, w, , , inner, cls = 4, , , , mph = 0] of RG.links) {
    const limit = mph || CLASS_MPH[cls] || 25;
    const name = RG.names?.[ni];
    if (name && (byName.get(name) || 0) < limit) byName.set(name, limit);
    let x = RG.nodes[a * 2], z = RG.nodes[a * 2 + 1];
    for (let k = 0; k < inner.length; k += 2) {
      add(x, z, inner[k], inner[k + 1], halfWidth(w), limit);
      x = inner[k]; z = inner[k + 1];
    }
    add(x, z, RG.nodes[b * 2], RG.nodes[b * 2 + 1], halfWidth(w), limit);
  }
  // The graph skips some stretches of the main streets. Use the
  // limit from the same street elsewhere, else its size.
  for (const [name, w, , lanes, hw, flat] of GEO.roads || []) {
    const limit = byName.get(name) || (hw ? 55 : lanes >= 4 ? 35 : lanes >= 3 || w >= 13 ? 30 : 25);
    for (let k = 0; k + 3 < flat.length; k += 2) {
      add(flat[k], flat[k + 1], flat[k + 2], flat[k + 3], halfWidth(w), limit);
    }
  }
});

// mph, or 0 off any street
function speedLimitAt(x, z, heading = null) {
  const c = cell(x, z);
  if (c < 0) return 0;
  const hx = heading === null ? 0 : Math.sin(heading), hz = heading === null ? 0 : Math.cos(heading);
  let best = 0, score = Infinity;
  for (let k = start[c]; k < start[c + 1]; k++) {
    const i = ids[k], ax = data[i], az = data[i + 1];
    const dx = data[i + 2] - ax, dz = data[i + 3] - az, L2 = dx * dx + dz * dz || 1e-9;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
    const d = Math.hypot(ax + t * dx - x, az + t * dz - z);
    if (d > data[i + 4]) continue;
    const along = heading === null ? 1 : Math.abs(dx * hx + dz * hz) / Math.sqrt(L2);
    const sc = d + (1 - along) * 6;
    if (sc < score) { score = sc; best = data[i + 5]; }
  }
  return best;
}

export { speedLimitAt };
