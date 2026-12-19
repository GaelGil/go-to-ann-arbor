// Follow the actual excavation. The water polygons, lawn parcels
// and coarse triangles of the old riverbed all had different edges.
// On a slope that exposed wedges of the asphalt under the entire town.
const WET = 1, BANK = 2, ROAD = 4;
const TILE = 96; // samples to a side, local 16 bit indices

// Exclude complete cells from the extra margin wherever even a corner
// could touch a mapped street. Include unnamed links and highway ramps.
function keepStreets(cells, cols, rows, x0, z0, step, map) {
  function keep(ax, az, bx, bz, width) {
    const dx = bx - ax, dz = bz - az, len2 = dx * dx + dz * dz || 1;
    const r = width * .5 + Math.SQRT1_2 * step + .6;
    const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - r - x0) / step));
    const i1 = Math.min(cols - 1, Math.floor((Math.max(ax, bx) + r - x0) / step));
    const j0 = Math.max(0, Math.floor((Math.min(az, bz) - r - z0) / step));
    const j1 = Math.min(rows - 1, Math.floor((Math.max(az, bz) + r - z0) / step));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const k = j * cols + i;
      if (!cells[k] || (cells[k] & ROAD)) continue;
      const x = x0 + (i + .5) * step - ax, z = z0 + (j + .5) * step - az;
      const f = Math.max(0, Math.min(1, (x * dx + z * dz) / len2));
      if ((x - f * dx) ** 2 + (z - f * dz) ** 2 < r * r) cells[k] |= ROAD;
    }
  }
  for (const [, width, , , , p] of map.roads) {
    for (let i = 2; i < p.length; i += 2) keep(p[i - 2], p[i - 1], p[i], p[i + 1], width);
  }
  const { links, nodes } = map.roadGraph;
  for (const [a, b, , width, , , p] of links) {
    let x = nodes[a * 2], z = nodes[a * 2 + 1];
    for (let i = 0; i < p.length; i += 2) {
      keep(x, z, p[i], p[i + 1], width);
      x = p[i]; z = p[i + 1];
    }
    keep(x, z, nodes[b * 2], nodes[b * 2 + 1], width);
  }
}

// No extra survey or per-frame lookup. Scan only occupied blocks of
// the two metre dig map, keeping a one-cell apron around the cut.
export function* bankTiles(core, r, map, bedHeight, waterLevel, groundHeight) {
  if (!r) return;
  const step = core?.step || 6;
  const left = Math.floor((r.dx0 - (core?.x0 || 0)) / step) - 2;
  const north = Math.floor((r.dz0 - (core?.z0 || 0)) / step) - 2;
  const x0 = (core?.x0 || 0) + left * step, z0 = (core?.z0 || 0) + north * step;
  const cols = Math.ceil((r.dx0 + r.dcols * r.dstep - x0) / step) + 2;
  const rows = Math.ceil((r.dz0 + r.drows * r.dstep - z0) / step) + 2;
  const cells = new Uint8Array(rows * cols);
  for (let b = 0; b < r.digBlocks.length; b++) {
    const block = r.digBlocks[b];
    if (!block) continue;
    const x = r.dx0 + b % r.bcols * 64 * r.dstep - x0;
    const z = r.dz0 + Math.floor(b / r.bcols) * 64 * r.dstep - z0;
    for (let k = 0; k < block.length; k++) {
      if (!block[k]) continue;
      const i = Math.floor((x + (k & 63) * r.dstep) / step);
      const j = Math.floor((z + (k >> 6) * r.dstep) / step);
      const m = i + j * cols;
      if (cells[m] & WET) continue;
      cells[m] |= WET;
      for (let a = m - cols; a <= m + cols; a += cols) {
        cells[a - 1] |= BANK; cells[a] |= BANK; cells[a + 1] |= BANK;
      }
    }
  }
  keepStreets(cells, cols, rows, x0, z0, step, map);

  const finer = Math.max(1, Math.round(step / r.dstep));
  const ids = new Int32Array((TILE * finer + 1) ** 2);
  for (let tz = 0; tz < rows; tz += TILE) for (let tx = 0; tx < cols; tx += TILE) {
    const pos = [], rise = [], index = [];
    // Outside the survey the river is cut directly into the coarser
    // hills. Sample that small fringe at the excavation resolution.
    const outside = !core || left + tx < 0 || north + tz < 0 ||
      left + tx + TILE >= core.size || north + tz + TILE >= core.size;
    const scale = outside ? finer : 1, stride = TILE * scale + 1;
    ids.fill(-1, 0, stride * stride);
    const vertex = (i, j) => {
      const k = j * stride + i;
      if (ids[k] >= 0) return ids[k];
      const id = ids[k] = pos.length / 3;
      const x = x0 + step * tx + i * (step / scale);
      const z = z0 + step * tz + j * (step / scale);
      const h = bedHeight(x, z), level = waterLevel(x, z) ?? h;
      // The middle of a wet cell can be well under the bridge while a
      // corner is on the road (Fuller Rd). Tuck that corner under the
      // asphalt. Check the neighbouring cells too so tile edges agree.
      const n = (tz + Math.floor(j / scale)) * cols + tx + Math.floor(i / scale);
      const road = (cells[n] | cells[n - 1] | cells[n - cols] | cells[n - cols - 1]) & ROAD;
      const y = road ? Math.min(h + .073, groundHeight(x, z) - .035) : h + .073;
      pos.push(x, y, z);
      rise.push(y - level);
      return id;
    };
    const endI = Math.min(cols, tx + TILE), endJ = Math.min(rows, tz + TILE);
    for (let j = tz; j < endJ; j++) for (let i = tx; i < endI; i++) {
      const cell = cells[i + j * cols];
      if (!cell) continue;
      if (cell & ROAD) {
        if (!(cell & WET)) continue;
        // Under a road bridge the channel still has its bed.
        const x = x0 + step * (i + .5), z = z0 + step * (j + .5);
        if (groundHeight(x, z) < bedHeight(x, z) + .35) continue;
      }
      // ground-core's binary triangle tree alternates diagonals in
      // adjacent squares. Matching them keeps every point on its plane
      // even when the triangle containing the square was never split.
      const ix = i + left, iz = j + north, u = (i - tx) * scale, v = (j - tz) * scale;
      const fine = outside && (!core || ix < 0 || iz < 0 || ix + 1 >= core.size || iz + 1 >= core.size);
      const s = fine ? 1 : scale;
      for (let a0 = u; a0 < u + scale; a0 += s) for (let b0 = v; b0 < v + scale; b0 += s) {
        const a = vertex(a0, b0), b = vertex(a0, b0 + s), c = vertex(a0 + s, b0 + s), d = vertex(a0 + s, b0);
        if ((ix + iz) & 1) index.push(a, b, d, b, c, d);
        else index.push(a, b, c, a, c, d);
      }
    }
    if (index.length) yield { pos, rise, index };
  }
}
