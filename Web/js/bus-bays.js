// The stop marker may have slid down the sidewalk to get past a
// junction. The bus still stops at the timetable's position along
// its street. Its nose reaches four metres past the stop, its tail
// about eight metres short. Keep both doors clear, on this curb only.
export function busBays(stalls, stops) {
  const grid = new Map(), reserved = new Set();
  const key = (x, z) => Math.floor(x / 16) * 100000 + Math.floor(z / 16);
  for (const b of stops) {
    const k = key(b.x, b.z);
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(b);
  }
  if (!grid.size) return reserved;
  for (const st of stalls) {
    const k = key(st.x, st.z);
    nearby: for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const list = grid.get(k + i * 100000 + j);
      if (!list) continue;
      for (const b of list) {
        if (b.nx * st.nx + b.nz * st.nz < .86) continue;
        const x = st.x - b.x, z = st.z - b.z;
        const across = x * b.nx + z * b.nz, ahead = x * b.nz - z * b.nx;
        // The curb follows the map's full polyline while a bus runs
        // on its chord. Allow for the curve and for turn pockets.
        if (across < -4.8 || across > 1.5) continue;
        if (ahead + st.length * .5 < -8.6 || ahead - st.length * .5 > 4.4) continue;
        reserved.add(st);
        break nearby;
      }
    }
  }
  return reserved;
}
