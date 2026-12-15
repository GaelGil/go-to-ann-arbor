// the boathouse (OSM way 292066180) and its docks (ways 458993137-458993144), in metres east and south of Main & Liberty
const LIVERY = { x: 3986, z: 306 };
const BOARDWALK = [[4002.5, 321.8], [4003.8, 327.3], [4001.1, 327.8], [3982.8, 331.6], [3971.7, 326.4], [3959.2, 312.7],
  [3954.6, 307.8], [3951.2, 304.1], [3947.6, 300.1], [3946.2, 298.6], [3952.3, 292.4]];
const FINGERS = [[[3953.7, 315.5], [3950.6, 318.3], [3948.5, 320.2]], [[3950.6, 318.3], [3947.4, 314.6]],
  [[3954.6, 307.8], [3947.4, 314.6], [3946.4, 315.6]], [[3951.2, 304.1], [3942.6, 311.6]], [[3947.6, 300.1], [3939.1, 307.5]],
  [[4001.1, 327.8], [4002.7, 336.0], [4003.4, 339.5]], [[4002.7, 336.0], [3995.6, 337.3]]];

// Short continuation out to the landing on the west end of the boardwalk.
const LANDING = [BOARDWALK.at(-2), [3944.8, 297.2]];
const lines = [[BOARDWALK, 1.2], [LANDING, .9], ...FINGERS.map(p => [p, .75])];

// Some of the city's kind 3 trails are a second survey of this very
// boardwalk. Omit one only if its entire run follows the livery, whose
// deck and walking height are supplied together by gallup-livery.
const onDeck = (x, z) => nearLiveryDeck(x, z, -.14);

function followsLivery(trail) {
  if (trail[0] !== 3 || trail.length < 6 || !onDeck(trail[2], trail[3])) return false;
  for (let i = 4; i < trail.length; i += 2) {
    const x = trail[i - 2], z = trail[i - 1], dx = trail[i] - x, dz = trail[i + 1] - z;
    const n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 2));
    for (let k = 1; k <= n; k++) if (!onDeck(x + dx * k / n, z + dz * k / n)) return false;
  }
  return true;
}

export { BOARDWALK, FINGERS, LANDING, LIVERY, followsLivery };

// A fitted run is also the floor the player stands on. On land the
// uphill edge often sits 20–30 cm above the centre. Rest the full width
// on short spans, matching heights where two dock runs meet.
export function dockLayout(floor, deckY) {
  const nodes = new Map(), segments = [];
  for (const [points, hw] of lines) {
    for (let i = 1; i < points.length; i++) {
      const [ax, az] = points[i - 1], [bx, bz] = points[i];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < .3) continue;
      const tx = (bx - ax) / len, tz = (bz - az) / len;
      const support = s => {
        const x = ax + tx * s, z = az + tz * s;
        return Math.max(deckY, floor(x, z) + .101,
          floor(x + tz * hw, z - tx * hw) + .064, floor(x - tz * hw, z + tx * hw) + .064);
      };
      const n = Math.max(1, Math.ceil(len / 2.4)), step = len / n;
      const chain = [];
      for (let k = 0; k <= n; k++) {
        const x = ax + tx * step * k, z = az + tz * step * k;
        const key = Math.round(x * 100) + ',' + Math.round(z * 100);
        if (!nodes.has(key)) nodes.set(key, { y: deckY, extra: 0 });
        const node = nodes.get(key);
        node.y = Math.max(node.y, support(k * step));
        if (k === 0 || k === n) {
          if (node.tx === undefined) { node.tx = tx; node.tz = tz; }
          else if (Math.abs(tx * node.tx + tz * node.tz) < .91) node.landing = true;
        }
        chain.push(node);
      }
      for (let k = 0; k < n; k++) {
        const a = chain[k], b = chain[k + 1];
        for (let t = 1; t < 8; t++) {
          const gap = support((k + t / 8) * step) - (a.y + (b.y - a.y) * t / 8);
          a.extra = Math.max(a.extra, gap);
          b.extra = Math.max(b.extra, gap);
        }
      }
      segments.push({ ax, az, tx, tz, len, hw, step, chain, first: i === 1 });
    }
  }
  // Lift neighbouring spans just enough to keep steep banks walkable.
  for (const node of nodes.values()) node.y += node.extra;
  for (let pass = 0; pass < nodes.size; pass++) {
    let changed = false;
    for (const { chain, step } of segments) for (let k = 1; k < chain.length; k++) {
      const a = chain[k - 1], b = chain[k];
      const limit = a.landing || b.landing ? step * .009 : step * .112;
      if (a.y < b.y - limit) { a.y = b.y - limit; changed = true; }
      if (b.y < a.y - limit) { b.y = a.y - limit; changed = true; }
    }
    if (!changed) break;
  }
  return segments;
}

export function dockHeight(run, s) {
  const u = Math.max(0, Math.min(run.len, s)) / run.step;
  const k = Math.min(run.chain.length - 2, Math.floor(u));
  const a = run.chain[k].y;
  return a + (run.chain[k + 1].y - a) * (u - k);
}

export function nearLiveryDeck(x, z, gap) {
  if (Math.abs(x - LIVERY.x) > 57 + gap || Math.abs(z - LIVERY.z) > 42 + gap) return false;
  for (const [points, half] of lines) {
    for (let i = 1; i < points.length; i++) {
      const [ax, az] = points[i - 1], [bx, bz] = points[i];
      const u = x - ax, v = z - az, dx = bx - ax, dz = bz - az;
      const t = Math.min(1, Math.max(0, (dx * u + dz * v) / (dx * dx + dz * dz)));
      if ((u - t * dx) ** 2 + (v - t * dz) ** 2 < (half + gap) ** 2) return true;
    }
  }
  return false;
}
