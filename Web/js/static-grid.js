// A compact lookup for a fixed survey. Each entry is just an offset
// in the original data. Avoid an array per cell and an object per
// segment (a lot of live objects for Safari to trace while driving).
// enumerate(visit) supplies inclusive world bounds and a nonnegative
// integer id, in the same order on each pass.
export function staticGrid(size, enumerate) {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  const at = x => Math.floor(x / size);
  enumerate((a, b, c, d) => {
    x0 = Math.min(x0, at(a)); z0 = Math.min(z0, at(b));
    x1 = Math.max(x1, at(c)); z1 = Math.max(z1, at(d));
  });
  const cols = Math.max(0, x1 - x0 + 1), rows = Math.max(0, z1 - z0 + 1);
  const start = new Uint32Array(cols * rows + 1);
  function bucket(ix, iz) {
    const i = ix - x0, j = iz - z0;
    return i >= 0 && j >= 0 && i < cols && j < rows ? j * cols + i : -1;
  }
  const cell = (x, z) => bucket(at(x), at(z));

  // Count then fill. Reuse the cursor array as the final offsets,
  // preserving source order for ties at junctions and overlapping cuts.
  function fill(ids) {
    enumerate((a, b, c, d, id) => {
      const left = at(a) - x0, right = at(c) - x0, end = at(d) - z0;
      for (let j = at(b) - z0; j <= end; j++) for (let i = left; i <= right; i++) {
        const k = j * cols + i;
        if (ids) ids[start[k]++] = id;
        else start[k + 1]++;
      }
    });
  }
  fill(null);
  for (let i = 1; i < start.length; i++) start[i] += start[i - 1];
  const ids = new Uint32Array(start[start.length - 1]);
  fill(ids);
  start.copyWithin(1, 0);
  start[0] = 0;
  return { cell, bucket, start, ids };
}

// Street centerlines tagged with a speed or a surface. Keep full
// precision for narrow lanes and ties. No allocations in the lookup.
export function segmentGrid(size, enumerate) {
  let length = 0;
  enumerate(() => { length += 6; });
  const data = new Float64Array(length);
  let k = 0;
  enumerate((ax, az, bx, bz, half, tag) => {
    data[k++] = ax; data[k++] = az;
    data[k++] = bx; data[k++] = bz;
    data[k++] = half; data[k++] = tag;
  });
  const grid = staticGrid(size, visit => {
    for (let i = 0; i < data.length; i += 6) {
      const ax = data[i], az = data[i + 1], bx = data[i + 2], bz = data[i + 3], r = data[i + 4];
      visit(Math.min(ax, bx) - r, Math.min(az, bz) - r, Math.max(ax, bx) + r, Math.max(az, bz) + r, i);
    }
  });
  grid.data = data;
  return grid;
}
