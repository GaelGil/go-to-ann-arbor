// The 6 m survey can slope a metre across the 3 m Border to Border
// Trail. Build a bed high enough to clear the bank, with a small
// crossfall for drainage and earth shoulders down to the old ground.
// Positions are shared with the height test below, including bends.
const CELL = 8;
const STRIDE = 15; // outer edge, pavement, crown, pavement, outer edge
const cellKey = (i, j) => i * 100003 + j;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function grade(rows, floor, rise) {
  const last = rows.length - 1;
  for (let j = 0; j <= last; j++) {
    const p = rows[j];
    // Average the tangent across the width of a tight turn. An
    // abrupt change of heading folds the inside of the ribbon.
    const a = rows[Math.max(0, j - 3)], b = rows[Math.min(last, j + 3)];
    const dx = b.x - a.x, dz = b.z - a.z, k = p.half / Math.max(.001, Math.hypot(dx, dz));
    p.lx = p.x - dz * k; p.lz = p.z + dx * k;
    p.rx = p.x + dz * k; p.rz = p.z - dx * k;
    const x = p.x, z = p.z;
    const left = p.left = floor(p.lx, p.lz), right = p.right = floor(p.rx, p.rz);
    p.fall = clamp((left - right) * .5, -.029, .029);
    let high = -Infinity;
    for (let i = -4; i <= 4; i++) {
      const f = i * .25;
      high = Math.max(high, floor(x + (p.lx - x) * f, z + (p.lz - z) * f) - p.fall * f);
    }
    p.y = p.high = high + rise;
  }
  // Spread the climb either side of an abrupt change, without
  // carrying a high approach across a road or onto another bridge.
  for (let i = 1; i <= last; i++) rows[i].y = Math.max(rows[i].y, rows[i - 1].y - .095);
  for (let i = last - 1; i >= 0; i--) rows[i].y = Math.max(rows[i].y, rows[i + 1].y - .095);
  for (let i = 0; i <= last; i++) {
    const p = rows[i];
    // Return to the original terrain at each crossing or join.
    const f = clamp(Math.min(i, last - i) / 5, 0, 1), mix = f * f * (3 - 2 * f);
    const y = Math.min(p.high + .32, p.y);
    const row = [];
    function side(x, z, h, cross, first) {
      const top = h + rise + (y + cross - h - rise) * mix;
      const width = .5 + Math.min(1.25, Math.max(0, top - h - rise) * 1.3);
      const dx = x - p.x, dz = z - p.z, k = width / Math.hypot(dx, dz);
      const a = x + dx * k, b = z + dz * k;
      const base = floor(a, b);
      if (first) row.push(a, base, b, x, top, z);
      else row.push(x, top, z, a, base, b);
    }
    side(p.lx, p.lz, p.left, p.fall, true);
    const center = floor(p.x, p.z) + rise;
    row.push(p.x, center + (y - center) * mix, p.z);
    side(p.rx, p.rz, p.right, -p.fall, false);
    p.row = row;
  }
  // A survey ridge can fall between two stations, especially in
  // the taper at a crossing. Clear the underlying path there too.
  const gap = (p, q, j, k) => floor((p[j] + q[k]) * .5, (p[j + 2] + q[k + 2]) * .5)
    + rise - .013 - (p[j + 1] + q[k + 1]) * .5;
  for (let i = 1; i <= last; i++) {
    const a = rows[i - 1].row, b = rows[i].row;
    let lift = gap(a, b, 9, 9);
    for (const k of [3, 6]) {
      lift = Math.max(lift, gap(a, b, k, k), gap(a, b, k, k + 3), gap(a, a, k, k + 3), gap(b, b, k, k + 3));
    }
    if (lift > 0) {
      for (let k = 4; k <= 10; k += 3) {
        a[k] += lift + .013;
        b[k] += lift + .013;
      }
    }
  }
}

function strip(part, a, b, j, u0, u1) {
  const l = j * 3, r = l + 3, p = a.row, q = b.row;
  part.pos.push(p[l], p[l + 1], p[l + 2], q[r], q[r + 1], q[r + 2], p[r], p[r + 1], p[r + 2],
    p[l], p[l + 1], p[l + 2], q[l], q[l + 1], q[l + 2], q[r], q[r + 1], q[r + 2]);
  part.uv.push(u0, a.v, u1, b.v, u1, a.v, u0, a.v, u0, b.v, u1, b.v);
}

// Barycentric height of a laid triangle. Return the upper surface
// at an overlap, such as a junction between two trail sections.
function top(p, a, b, c, x, z) {
  const u = x - p[a], v = z - p[a + 2];
  const dx = p[b] - p[a], dz = p[b + 2] - p[a + 2];
  const ex = p[c] - p[a], ez = p[c + 2] - p[a + 2];
  const det = dx * ez - dz * ex;
  if (Math.abs(det) < 1e-7) return -Infinity;
  const s = (u * ez - v * ex) / det, t = (v * dx - u * dz) / det;
  if (s < -.00001 || t < -.00001 || s + t > 1.00001) return -Infinity;
  return (1 - s - t) * p[a + 1] + s * p[b + 1] + t * p[c + 1];
}

export function trailBed(floor, rise) {
  const cells = new Map(), ends = new Map(), shoulders = { pos: [], uv: [] };
  function endpoint(p) {
    const r = p.half + .5;
    const end = { x: p.x, z: p.z, r, lift: p.row[7] - floor(p.x, p.z) };
    for (let i = Math.floor((p.x - r) / CELL); i <= (p.x + r) / CELL; i++) {
      for (let j = Math.floor((p.z - r) / CELL); j <= (p.z + r) / CELL; j++) {
        const key = cellKey(i, j);
        if (!ends.has(key)) ends.set(key, []);
        ends.get(key).push(end);
      }
    }
  }
  const vertices = [];
  function lay(rows, surface) {
    if (rows.length < 2) return;
    grade(rows, floor, rise);
    endpoint(rows[0]);
    endpoint(rows[rows.length - 1]);
    vertices.push(...rows[0].row);
    for (let k = 1; k < rows.length; k++) {
      const a = rows[k - 1], b = rows[k], id = vertices.length - STRIDE;
      vertices.push(...b.row);
      strip(shoulders, a, b, 0, 1, 0);
      strip(surface, a, b, 1, 0, .5);
      strip(surface, a, b, 2, .5, 1);
      strip(shoulders, a, b, 3, 0, 1);
      const p = a.row, q = b.row;
      const x0 = Math.floor(Math.min(p[0], p[12], q[0], q[12]) / CELL);
      const x1 = Math.floor(Math.max(p[0], p[12], q[0], q[12]) / CELL);
      const z0 = Math.floor(Math.min(p[2], p[14], q[2], q[14]) / CELL);
      const z1 = Math.floor(Math.max(p[2], p[14], q[2], q[14]) / CELL);
      for (let i = x0; i <= x1; i++) for (let j = z0; j <= z1; j++) {
        const key = cellKey(i, j);
        if (!cells.has(key)) cells.set(key, []);
        cells.get(key).push(id);
      }
    }
  }
  return { lay, shoulders, finish: () => sampler(cells, Float32Array.from(vertices), ends, floor) };
}

// Keep only the compact query data after the geometry is uploaded.
function sampler(cells, v, ends, floor) {
  return function height(x, z) {
    const key = cellKey(Math.floor(x / CELL), Math.floor(z / CELL));
    const offsets = cells.get(key);
    let y = -Infinity, paved = false;
    if (offsets) for (const i of offsets) {
      if (Math.abs(x - v[i + 6]) > 5 || Math.abs(z - v[i + 8]) > 5) continue;
      for (let j = i; j < i + 12; j += 3) {
        const b = j + STRIDE;
        const cover = Math.max(top(v, j, b + 3, j + 3, x, z), top(v, j, b, b + 3, x, z));
        if (cover > -Infinity && (j === i + 3 || j === i + 6)) paved = true;
        y = Math.max(y, cover);
      }
    }
    // Off the end of the last triangle, keep the previous rounded
    // transition to the street or footbridge under the wheels.
    if (paved) return y;
    const tips = ends.get(key);
    if (tips) for (const p of tips) {
      const gap = p.r - Math.hypot(p.x - x, p.z - z);
      if (gap > 0) y = Math.max(y, floor(x, z) + p.lift * Math.min(1, gap * 2));
    }
    return y;
  };
}
