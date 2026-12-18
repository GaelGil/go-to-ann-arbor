import { signalPhase } from './city-config.js';
import { COUNTERS, bikeway } from './downtown-counts.js';

// Follow the paint rather than the car graph. In particular, Division is one-way
// for cars, and its painted path through Washington–Huron has no through car edge.
// Use the existing trail rider steering, with a 75 cm offset to each rider's right.
function buildBikeways(network) {
  const lights = new Map();
  for (const n of network.nodes) if (n.signal) lights.set(n.x + ',' + n.z, n);
  // The road paint still exists beneath the barrels. Match the routing
  // closure in either direction, including closures on one-way car streets.
  const closed = network.edges.filter(e => e.closed && (e.bk & 512));
  const same = (a, b) => a.x === b.x && a.z === b.z;
  const strips = new Map(COUNTERS.map(c => [c, []]));
  for (const e of network.paintEdges) {
    if (!(e.bikeR || e.bikeL)) continue; // once per street, even on a two-way car street
    const counter = bikeway(e);
    if (!counter || closed.some(c => (same(c.from, e.from) && same(c.to, e.to)) ||
      (same(c.from, e.to) && same(c.to, e.from)))) continue;
    const off = e.bikeR ? e.half - e.parkR - 1.5 : -e.half + e.parkL + 1.5;
    const x = e.sx + e.rx * off, z = e.sz + e.rz * off;
    const a = [x, z], b = [x + e.dx * e.len, z + e.dz * e.len];
    const east = Math.abs(e.dx) > Math.abs(e.dz), forward = east ? e.dx > 0 : e.dz < 0;
    strips.get(counter).push({ a: forward ? a : b, b: forward ? b : a, start: forward ? e.from : e.to,
      end: forward ? e.to : e.from, order: east ? x : -z, dx: e.dx, dz: e.dz });
  }
  const ways = [];
  for (const [counter, pieces] of strips) {
    if (!pieces.length) continue;
    pieces.sort((a, b) => a.order - b.order);
    // No connector across a closed or missing block. Turn around at the
    // last open stop line. Ignore isolated stubs too short for a useful ride.
    let first = 0;
    for (let i = 1; i <= pieces.length; i++) {
      if (i < pieces.length && pieces[i - 1].end === pieces[i].start) continue;
      const way = section(counter, pieces, first, i, lights);
      if (way.len >= 60) ways.push(way);
      first = i;
    }
  }
  return ways;
}

function section(counter, pieces, first, end, lights) {
  const pts = [], cum = [], stops = [];
  let len = 0;
  function append(p) {
    const last = pts[pts.length - 1];
    if (last) len += Math.hypot(p[0] - last[0], p[1] - last[1]);
    cum.push(len);
    pts.push(p);
  }
  // A change of lane width at a shape node (Division by Packard)
  // can put a metre of sideways travel into a two-metre gap. Ease
  // across it over a few metres of paint on either side.
  for (let i = first + 1; i < end; i++) {
    const left = pieces[i - 1], right = pieces[i];
    const dx = right.a[0] - left.b[0], dz = right.a[1] - left.b[1];
    if (Math.hypot(dx, dz) > 4 || Math.abs(dx * left.dz - dz * left.dx) < .35 ||
      lights.has(right.start.x + ',' + right.start.z)) continue;
    for (const [a, b] of [[left.b, left.a], [right.a, right.b]]) {
      const t = Math.min(.25, 2.5 / Math.hypot(b[0] - a[0], b[1] - a[1]));
      a[0] += (b[0] - a[0]) * t;
      a[1] += (b[1] - a[1]) * t;
    }
  }
  for (let i = first; i < end; i++) {
    const { a, b, start, dx, dz } = pieces[i], n = lights.get(start.x + ',' + start.z);
    const before = len;
    append(a);
    if (before && n) {
      // On a one-way approach there may only be a cross street in the car graph.
      const arm = n.in.find(e => Math.abs(e.dx * dx + e.dz * dz) > 0.85);
      const major = arm ? arm.axisIndex === 0 : n.in[0]?.axisIndex !== 0;
      stops.push({ before, after: len, n, major });
    }
    append(b);
  }
  // Share the lateral offset at each join. Two different normals would move
  // the wheels sideways instantly at e.g. Division's taper by Packard.
  const tangents = pts.map((p, i) => {
    const a = pts[i - 1] || p, b = pts[i + 1] || p;
    const dx = b[0] - a[0], dz = b[1] - a[1], length = Math.hypot(dx, dz);
    return [dx / length, dz / length];
  });
  return { name: counter.name, perDay: counter.perDay, pts, cum, len, stops, tangents };
}

// Convert two-way flow through a post to riders in sight: riders/second ×
// seconds to traverse the nearby part. About 4 m/s including stops. Reuse
// existing street bicycle slots; the trail, scooters and car pools stay intact.
function createBikeways(network) {
  const samples = [], near = [];
  for (const way of buildBikeways(network)) {
    const { pts, cum } = way;
    for (let i = 0; i < pts.length; i += 2) {
      const a = pts[i], b = pts[i + 1], len = cum[i + 1] - cum[i];
      const count = Math.max(1, Math.round(len / 20));
      for (let j = 0; j < count; j++) {
        const f = (j + 0.5) / count;
        samples.push({ way, s: cum[i] + f * len, weight: way.perDay * len / count,
          x: a[0] + f * (b[0] - a[0]), z: a[1] + f * (b[1] - a[1]) });
      }
    }
  }
  let exposure = 0, nearby = 0, rate = 0;
  function refresh(x, z) {
    exposure = nearby = near.length = 0;
    for (const site of samples) {
      const d2 = (site.x - x) ** 2 + (site.z - z) ** 2;
      if (d2 > 300 ** 2) continue;
      exposure += site.weight;
      // On arrival favor the block nearest the player, leaving the
      // corridor totals alone. Subsequent arrivals start outside the view.
      site.nearWeight = site.weight / (1 + d2 / (82 * 82)) ** 1.6;
      nearby += site.nearWeight;
      near.push(site);
    }
  }
  function setRate(perHour) { rate = perHour; }
  // Low-volume winter blocks still see an occasional rider. Round the
  // fractional slot the same way for 90 seconds, spreading its share over
  // successive intervals without drawing from the rest of traffic's RNG.
  function target(clock = 0) {
    const threshold = (.5 + Math.floor(clock / 90) * .61803399) % 1;
    return Math.floor(exposure * rate / (3600 * 4) + threshold);
  }

  function pick(x, z, riders, jump, visible, clock) {
    const goal = target(clock);
    if (!goal) return null;
    let out = 0;
    for (const b of riders) if (b.edge && b.ride && (b.x - x) ** 2 + (b.z - z) ** 2 < 360 ** 2) out++;
    if (out >= goal) return null;
    for (let i = 0; i < 12; i++) {
      const local = jump && out === 0;
      let ticket = Math.random() * (local ? nearby : exposure), site;
      for (const s of near) { site = s; if ((ticket -= local ? s.nearWeight : s.weight) <= 0) break; }
      const d = Math.hypot(site.x - x, site.z - z);
      if (d < (jump ? 26 : 75) || (!jump && visible(site.x, site.z, 5))) continue;
      let clear = true;
      for (const b of riders) {
        if (b.edge && Math.hypot(site.x - b.x, site.z - b.z) < 24) { clear = false; break; }
      }
      if (clear) return site;
    }
    return null;
  }
  return { refresh, setRate, pick, target };
}

// Distances along the actual stripe on either side of the junction. A rider
// already across the line clears the junction, including on a light change.
function bikewayLimit(r, clock) {
  const { way, s, dir, cruise } = r;
  const end = dir > 0 ? way.len - s : s;
  let speed = Math.min(cruise, 1.1 + Math.max(0, end - 1) * 0.55);
  for (const light of way.stops) {
    const d = dir > 0 ? light.before - s : s - light.after;
    if (d < 0 || d > 20) continue;
    const n = light.n;
    if (signalPhase(clock + n.offset, light.major, n.leftPhase) !== 'green') {
      speed = Math.min(speed, Math.max(0, (d - 1.4) * 0.65));
    }
  }
  return speed;
}

export { buildBikeways, createBikeways, bikewayLimit };
