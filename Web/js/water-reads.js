// The river shader reads the screen only in the first 180 m of view
// depth. A 700 m river tile can be in view while all of its triangles
// are well outside that range, especially from downtown.
export const TRACE_END = 180;
const CELL = 96;
const key = (x, z) => x * 100003 + z;

export function waterReads(positions) {
  const cells = new Map();
  // Use the actual triangles, including the channel infill and ponds.
  // The bounding spheres include all three corners and wave travel.
  for (let i = 0; i < positions.length; i += 9) {
    const x = positions[i], y = positions[i + 1], z = positions[i + 2];
    const k = key(Math.floor(x / CELL), Math.floor(z / CELL));
    let b = cells.get(k);
    if (!b) {
      b = { x, y, z, x1: x, y1: y, z1: z };
      cells.set(k, b);
    }
    for (let j = i; j < i + 9; j += 3) {
      b.x = Math.min(b.x, positions[j]);
      b.y = Math.min(b.y, positions[j + 1]);
      b.z = Math.min(b.z, positions[j + 2]);
      b.x1 = Math.max(b.x1, positions[j]);
      b.y1 = Math.max(b.y1, positions[j + 1]);
      b.z1 = Math.max(b.z1, positions[j + 2]);
    }
  }
  let pad = 0;
  for (const b of cells.values()) {
    b.x = (b.x + b.x1) / 2;
    b.y = (b.y + b.y1) / 2;
    b.z = (b.z + b.z1) / 2;
    b.r = Math.hypot(b.x - b.x1, b.y - b.y1, b.z - b.z1) + 2;
    pad = Math.max(pad, 2 * b.r);
  }
  function inRange(camera) {
    if (!camera?.isPerspectiveCamera || camera.isArrayCamera) return true;
    const m = camera.matrixWorld.elements, p = camera.projectionMatrix.elements;
    const x = m[12], y = m[13], z = m[14];
    // Enclose asymmetric projections too (camera shake, split view).
    const rx = (1 + Math.abs(p[8])) / Math.abs(p[0]), ry = (1 + Math.abs(p[9])) / Math.abs(p[5]);
    const d = TRACE_END * Math.hypot(1, rx, ry) + pad;
    if (!(d < 1600)) return true;
    const width = Math.hypot(1, rx), height = Math.hypot(1, ry);
    const ex = Math.floor((x + d) / CELL), ez = Math.floor((z + d) / CELL);
    for (let i = Math.floor((x - d) / CELL); i <= ex; ++i) {
      for (let j = Math.floor((z - d) / CELL); j <= ez; ++j) {
        const b = cells.get(key(i, j));
        if (!b) continue;
        const dx = b.x - x, dy = b.y - y, dz = b.z - z;
        const f = -(m[8] * dx + m[9] * dy + m[10] * dz);
        if (f < -b.r || f > TRACE_END + b.r) continue;
        if (Math.abs(m[0] * dx + m[1] * dy + m[2] * dz) > f * rx + b.r * width) continue;
        if (Math.abs(m[4] * dx + m[5] * dy + m[6] * dz) > f * ry + b.r * height) continue;
        return true;
      }
    }
    return false;
  }

  let lastCamera, lastRender, needed;
  return ({ camera, renderId }) => {
    if (camera !== lastCamera || lastRender !== renderId) {
      needed = inRange(camera);
      lastCamera = camera;
      lastRender = renderId;
    }
    return needed;
  };
}
