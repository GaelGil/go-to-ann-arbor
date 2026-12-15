// The open trackbed on land. Street furniture, planting and parking
// all need the same clearance before the trains themselves are built.
// Keep roads that pass below bridges available to street fixtures.
const CELL = 32, PAD = 6, cellsFor = new WeakMap();
const key = (ix, iz) => ix * 100003 + iz;

export function railGrid(rail) {
  if (!rail) return () => false;
  if (cellsFor.has(rail)) return cellsFor.get(rail);
  const cells = new Map();
  for (const [p, bridge] of rail.tracks) {
    if (bridge) continue;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const x = p[i], z = p[i + 1], dx = p[i + 2] - x, dz = p[i + 3] - z;
      const seg = { x, z, dx, dz, inv: 1 / (dx * dx + dz * dz || 1) };
      const x0 = Math.floor((x + Math.min(0, dx) - PAD) / CELL), x1 = Math.floor((x + Math.max(0, dx) + PAD) / CELL);
      const z0 = Math.floor((z + Math.min(0, dz) - PAD) / CELL), z1 = Math.floor((z + Math.max(0, dz) + PAD) / CELL);
      for (let a = x0; a <= x1; a++) for (let b = z0; b <= z1; b++) {
        const k = key(a, b);
        if (!cells.has(k)) cells.set(k, []);
        cells.get(k).push(seg);
      }
    }
  }
  function near(x, z, radius) {
    const ix = Math.floor(x / CELL), iz = Math.floor(z / CELL);
    const extra = radius <= PAD ? 0 : Math.ceil((radius - PAD) / CELL);
    for (let a = ix - extra; a <= ix + extra; a++) for (let b = iz - extra; b <= iz + extra; b++) {
      const list = cells.get(key(a, b));
      if (!list) continue;
      for (const s of list) {
        const ex = x - s.x, ez = z - s.z;
        const t = Math.max(0, Math.min(1, (ex * s.dx + ez * s.dz) * s.inv));
        if ((ex - s.dx * t) ** 2 + (ez - s.dz * t) ** 2 < radius * radius) return true;
      }
    }
    return false;
  }
  cellsFor.set(rail, near);
  return near;
}
