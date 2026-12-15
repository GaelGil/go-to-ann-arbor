// Separation of two rectangles in metres along a's own axes.
// Both hulls and the dock use half-length L, half-beam B and a
// longitudinal unit vector (tx, tz).
function separated(a, b) {
  const dx = b.x - a.x, dz = b.z - a.z;
  const c = Math.abs(a.tx * b.tx + a.tz * b.tz);
  const s = Math.abs(a.tz * b.tx - a.tx * b.tz);
  return Math.abs(dx * a.tx + dz * a.tz) > a.L + b.L * c + b.B * s + .09 ||
    Math.abs(dx * a.tz - dz * a.tx) > a.B + b.B * c + b.L * s + .09;
}

export const overlaps = (a, b) => !separated(a, b) && !separated(b, a);

// A boat moored quite safely along a straight run can be half under a
// finger dock, or through the next bow. Keep clear boats in place and
// move the others the shortest distance to another berth on this dock.
export function fitMoorings(boats, runs, depth, level) {
  const fixed = runs.map(r => ({
    x: r.ax + r.tx * r.len / 2, z: r.az + r.tz * r.len / 2,
    tx: r.tx, tz: r.tz, L: r.len / 2, B: r.hw
  }));
  const clear = a => !fixed.some(b => overlaps(a, b));
  const deep = a => depth(a.x, a.z) >= .4 &&
    depth(a.x - a.L * a.tx, a.z - a.L * a.tz) >= .3 && depth(a.x + a.L * a.tx, a.z + a.L * a.tz) >= .3;
  const move = [];
  for (const m of boats) {
    m.tx = Math.sin(m.boat.yaw);
    m.tz = Math.cos(m.boat.yaw);
    if (clear(m) && deep(m)) fixed.push(m);
    else move.push(m);
  }
  for (const m of move) {
    let best = 15 * 15;
    const candidate = { L: m.L, B: m.B };
    let site;
    for (const r of runs) {
      const l = (m.x - r.ax) * r.tx + (m.z - r.az) * r.tz;
      if (l < -15 || l > r.len + 15 || Math.abs((m.x - r.ax) * r.tz - (m.z - r.az) * r.tx) > 15) continue;
      const dir = r.tx * m.tx + r.tz * m.tz < 0 ? -1 : 1;
      const tx = r.tx * dir, tz = r.tz * dir;
      for (const side of [-1, 1]) {
        const o = (r.hw + m.B + .25) * side;
        for (let s = .75; s <= r.len - .75; s += .25) {
          const x = r.ax + r.tx * s + r.tz * o, z = r.az + r.tz * s - r.tx * o;
          const d = (x - m.x) ** 2 + (z - m.z) ** 2;
          if (d >= best) continue;
          Object.assign(candidate, { x, z, tx, tz });
          if (!clear(candidate) || !deep(candidate)) continue;
          const y = level(x, z);
          if (y == null) continue;
          best = d;
          site = { x, z, y, tx, tz };
        }
      }
    }
    if (site) {
      const { x, z, y, tx, tz } = site;
      Object.assign(m, { x, z, tx, tz });
      Object.assign(m.boat, { x, z, y: y - .04, yaw: Math.atan2(tx, tz) });
    }
    fixed.push(m);
  }
}
