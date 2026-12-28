// One vertical profile for the track, its ties, the train and the
// crossings. Follow the mapped rails when climbing onto a bridge.
// A nearby line can pass *under* that same bridge at ground level.
const STEP = 5, APPROACH = .025, FILL = .02;
const key = (x, z) => x + ',' + z;
const edgeKey = (x, z, u, v) => key(x, z) + '/' + key(u, v);

// A survey can bottom out in the river at either abutment. Keep the
// bridge high enough for the railway reaching it from the dry bank.
export function railApproachHeight(tracks, end, ground) {
  let top = -Infinity;
  for (const [q, bridge] of tracks) {
    if (bridge || q.length < 4) continue;
    const meets = i => Math.hypot(q[i] - end[0], q[i + 1] - end[1]) < .2;
    const step = meets(0) ? 2 : meets(q.length - 2) ? -2 : 0;
    if (!step) continue;
    let along = 0;
    for (let i = step > 0 ? 0 : q.length - 2; along < 85 && i + step >= 0 && i + step < q.length; i += step) {
      const dx = q[i + step] - q[i], dz = q[i + step + 1] - q[i + 1], len = Math.hypot(dx, dz);
      const n = Math.ceil(len / STEP);
      for (let j = 1; j <= n && along < 85; j++) {
        along += len / n;
        top = Math.max(top, ground(q[i] + dx * j / n, q[i + 1] + dz * j / n) - APPROACH * along);
      }
    }
  }
  return top;
}

function spread(vertices, field, grade) {
  const queue = vertices.filter(p => Number.isFinite(p[field]));
  for (let i = 0; i < queue.length; i++) {
    const p = queue[i];
    for (const [q, metres] of p.edges) {
      const slope = field === 'floor' && (p.drop || q.drop) ? .059 : grade;
      const y = p[field] - slope * metres;
      if (y <= q[field] || q.fixed != null) continue;
      q[field] = y;
      queue.push(q);
    }
  }
}

// Use the same cross section at a map join, including the toe of
// a turnout. Separate one-sided tangents leave a slit in each rail.
function joins(points) {
  const seams = [];
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (p.edges.length < 2 || (i && i + 1 < points.length && p.edges.length === 2)) continue;
    const [first] = p.edges[0];
    let dx = 0, dz = 0;
    for (const [q, l] of p.edges) {
      const u = q.x - p.x, v = q.z - p.z;
      const k = ((first.x - p.x) * u + (first.z - p.z) * v > 0 ? 1 : -1) / l;
      dx += u * k;
      dz += v * k;
    }
    const a = points[i - 1] || p, b = points[i + 1] || p;
    const d = ((b.x - a.x) * dx + (b.z - a.z) * dz < 0 ? -1 : 1) / (Math.hypot(dx, dz) || 1);
    seams[i] = [-dz * d, dx * d];
  }
  return seams;
}

// At a road crossing the steel runs in a shallow slot between panels.
// Match the pavement across the carriageway, clearing the raised walk
// either side. Fade into the open ballast over the next 16 m of track.
export const RAIL_TOP = .42;
function inlay(points, sites) {
  const pad = new Uint8Array(points.length);
  const smooth = t => t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
  for (const { x, z, road, half, sin } of sites) {
    const reach = (half + 3) / sin + 18;
    for (let i = 0; i < points.length; i++) {
      const p = points[i], dx = p.x - x, dz = p.z - z;
      if (dx * dx + dz * dz > reach * reach) continue;
      const fromEdge = (Math.abs(dx * road.dz - dz * road.dx) - half) / sin;
      const low = .057 + .165 * smooth((fromEdge + 5.4) / 5.4);
      const drop = (RAIL_TOP - low) * (1 - smooth(fromEdge / 16));
      p.drop = Math.max(p.drop || 0, drop);
      if (fromEdge * sin < 2.75) {
        pad[i] = 1;
        if (i) pad[i - 1] = 1;
      }
    }
  }
  return pad;
}

export function railProfiles(tracks, decks, lifts, ground, crossings = [], atGrade = false) {
  const vertices = [], junctions = new Map(), lines = new Map(), edges = new Map();
  const river = decks.filter(d => d.kind === 1 && d.level);
  function vertex(x, z, mapped) {
    if (mapped && junctions.has(key(x, z))) return junctions.get(key(x, z));
    const p = { x, z, g: ground(x, z), edges: [], approach: -Infinity, fill: -Infinity, base: -Infinity };
    if (mapped) junctions.set(key(x, z), p);
    vertices.push(p);
    return p;
  }

  for (const [flat, bridge, , style] of tracks) {
    if (flat.length < 4) continue;
    const sites = crossings.filter(c => c.flat === flat);
    const points = [vertex(flat[0], flat[1], true)], metres = [0];
    let length = 0;
    for (let i = 0; i + 3 < flat.length; i += 2) {
      const x = flat[i], z = flat[i + 1], u = flat[i + 2], v = flat[i + 3];
      const l = Math.hypot(u - x, v - z);
      if (l < .001) continue;
      const nearRoad = sites.some(s => s.x >= Math.min(x, u) - 65 && s.x <= Math.max(x, u) + 65 &&
        s.z >= Math.min(z, v) - 65 && s.z <= Math.max(z, v) + 65);
      const a = points.length - 1, n = Math.ceil(l / (nearRoad ? 2 : STEP));
      // Keep every original join, including turnouts on the inside of
      // longer paths. Only mapped vertices connect separate lines.
      for (let k = 1; k <= n; k++) {
        const p = points.at(-1);
        const q = k === n ? vertex(u, v, true) : vertex(x + (u - x) * k / n, z + (v - z) * k / n, false);
        p.edges.push([q, l / n]);
        q.edges.push([p, l / n]);
        points.push(q);
        metres.push(length + l * k / n);
      }
      edges.set(edgeKey(x, z, u, v), { points, a, n });
      edges.set(edgeKey(u, v, x, z), { points, a: a + n, n: -n });
      length += l;
    }
    const match = (point, p) => Math.hypot(p.x - point[0], p.z - point[1]) < .2;
    const deck = bridge && river.find(d => {
      const a = d.points[0], b = d.points.at(-1);
      return (match(a, points[0]) && match(b, points.at(-1))) || (match(b, points[0]) && match(a, points.at(-1)));
    });
    if (deck) {
      // deckTop eases onto land at a bank. The girder itself stays
      // level all the way to its abutment, as do the rails on it.
      for (const p of points) p.approach = p.fixed = deck.points[0][3] - .1;
    } else if (!bridge) {
      for (let i = 0; i < points.length; i++) {
        const p = points[i];
        let sum = p.g, count = 1;
        for (let j = i - 1; j >= 0 && metres[i] - metres[j] <= 30; j--) { sum += points[j].g; count++; }
        for (let j = i + 1; j < points.length && metres[j] - metres[i] <= 30; j++) { sum += points[j].g; count++; }
        p.base = Math.max(p.base, sum / count, p.g - .004);
      }
    }
    lines.set(flat, { points, metres, length, bridge, street: style === 'street', river: !!deck, pad: inlay(points, sites) });
  }

  // A street clearance belongs to one crossing. Seed just its span
  // before following the connected approaches out onto their banks.
  for (const { flat, x, y, z } of lifts) {
    const path = lines.get(flat);
    if (!path) continue;
    for (const p of path.points) p.fill = Math.max(p.fill, y - FILL * Math.hypot(x - p.x, z - p.z));
  }
  spread(vertices, 'approach', APPROACH);
  spread(vertices, 'fill', FILL);
  // Keep a bogie on the track over short spikes in the ground survey.
  // Smooth upwards only, with the bridge decks held at their bearings.
  for (const p of vertices) {
    // Give the street survey greater weight than a railway's broad
    // rolling average here. Bridge approaches retain their clearance.
    if (p.drop) p.base = p.g - p.drop;
    p.floor = p.fixed ?? Math.max(p.base, p.approach, p.fill);
  }
  spread(vertices, 'floor', .035);
  for (let pass = 0; pass < 5; pass++) {
    for (const p of vertices) {
      p.next = p.floor;
      if (p.fixed != null || p.edges.length !== 2 || (p.drop && pass > 2)) continue;
      const [[a, da], [b, db]] = p.edges;
      const line = (a.floor * db + b.floor * da) / (da + db);
      p.next = Math.max(p.floor, (p.floor + line) / 2);
    }
    for (const p of vertices) p.floor = p.next;
  }
  const height = p => Number.isFinite(p.floor) ? p.floor : p.g;
  for (const path of lines.values()) {
    const { points, bridge, river, length, metres } = path;
    const a = height(points[0]), b = height(points.at(-1));
    path.x = points.map(p => p.x);
    path.z = points.map(p => p.z);
    path.g = points.map(p => p.g);
    path.d = Float32Array.from(metres);
    path.seams = joins(points);
    path.lifted = new Uint8Array(points.length);
    path.y = Float32Array.from(points, (p, i) => {
      if (atGrade && !bridge) {
        // Street-running rails' heads sit just above the pavement; ordinary
        // rail retains its ballast base at ground level.
        p.y = p.g - (path.street ? RAIL_TOP - .02 : 0);
        return p.y;
      }
      const base = bridge ? a + (b - a) * metres[i] / (length || 1) : Math.max(p.base, p.approach);
      if (!river && p.fill > base) path.lifted[i] = 1;
      p.y = p.fixed ?? Math.max(base, p.floor);
      return p.y;
    });
    delete path.points;
    delete path.metres;
  }

  // Preserve the route's original 5 m sampling, distances and saved
  // positions while looking up heights on the actual rail in either direction.
  function route(flat) {
    const x = [], z = [], heights = [];
    const rail = { x: [], y: [], z: [], d: [] };
    let carry = 0, last, along = 0;
    for (let i = 0; i + 3 < flat.length; i += 2) {
      const ax = flat[i], az = flat[i + 1], bx = flat[i + 2], bz = flat[i + 3];
      const l = Math.hypot(bx - ax, bz - az);
      if (l < .001) continue;
      const edge = edges.get(edgeKey(ax, az, bx, bz));
      // Keep a second, compact list of the actual steel vertices for
      // wheel placement. Include each start once, in route order.
      const count = Math.abs(edge?.n || 1);
      for (let j = 0; j < count; j++) {
        const p = edge?.points[edge.a + j * Math.sign(edge.n)];
        rail.x.push(p?.x ?? ax);
        rail.z.push(p?.z ?? az);
        rail.y.push(p?.y ?? ground(ax, az));
        rail.d.push(along + l * j / count);
      }
      along += l;
      for (let d = carry; d < l; d += STEP) {
        x.push(ax + (bx - ax) * d / l);
        z.push(az + (bz - az) * d / l);
        if (edge) {
          const t = edge.a + edge.n * d / l, j = Math.floor(t);
          const a = edge.points[j].y, b = edge.points[Math.ceil(t)].y;
          heights.push(a + (b - a) * (t - j));
        } else heights.push(ground(x.at(-1), z.at(-1)));
      }
      last = edge;
      carry = (carry - l) % STEP;
      if (carry < 0) carry += STEP;
    }
    x.push(flat.at(-2));
    z.push(flat.at(-1));
    heights.push(last ? last.points[last.a + last.n].y : ground(x.at(-1), z.at(-1)));
    const d = new Float32Array(x.length);
    for (let i = 1; i < x.length; i++) d[i] = d[i - 1] + Math.hypot(x[i] - x[i - 1], z[i] - z[i - 1]);
    // Convert true mapped distance to the shorter chord distances the
    // timetable, driving physics and save files have always used.
    rail.x.push(x.at(-1));
    rail.y.push(heights.at(-1));
    rail.z.push(z.at(-1));
    rail.length = d.at(-1);
    rail.d.push(along);
    rail.d = Float32Array.from(rail.d, s => {
      const i = Math.min(d.length - 2, Math.floor(s / STEP));
      const span = i === d.length - 2 ? along - i * STEP : STEP;
      return d[i] + (d[i + 1] - d[i]) * (s - i * STEP) / (span || 1);
    });
    return { x, z, d, y: Float32Array.from(heights), length: rail.length, rail };
  }
  return { lines, route };
}
