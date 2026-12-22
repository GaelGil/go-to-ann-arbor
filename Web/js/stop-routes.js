// The same departures feed the HUD, the timetable case on the pole
// and the display inside the shelter. Keep an index of trip/offset
// pairs so asking about a new street never scans every trip in town.
export function stopIndex({ trips, stops }, label) {
  const counts = new Uint32Array(stops.length);
  let n = 0;
  for (const trip of trips) for (let j = 5; j < trip.length; j += 3) {
    counts[trip[j]] += 2;
    n += 2;
  }
  const entries = new Uint32Array(n), calls = [];
  let start = 0;
  for (const count of counts) {
    calls.push(entries.subarray(start, start + count));
    start += count;
  }
  counts.fill(0);
  for (let t = 0; t < trips.length; ++t) {
    const trip = trips[t];
    for (let j = 5; j < trip.length; j += 3) {
      const i = trip[j], k = counts[i];
      calls[i][k] = t;
      calls[i][k + 1] = j;
      counts[i] += 2;
    }
  }

  // Ann Arbor's feeds include route variants with a shared number.
  // Rank lines and their destinations by actual calls in these feeds.
  function service(stop) {
    const a = calls[stop], lines = new Map();
    let dx = 0, dz = 0, departures = 0, next;
    const [, x, z] = stops[stop];
    for (let k = 0; k < a.length; k += 2) {
      const t = trips[a[k]], j = a[k + 1], l = label(t);
      if (!lines.has(l.short)) lines.set(l.short, { ...l, calls: 0, destinations: new Map() });
      // A terminal is printed only when there is no onward service.
      if (j + 3 >= t.length) continue;
      const line = lines.get(l.short);
      ++line.calls;
      ++departures;
      const counts = line.destinations;
      counts.set(l.headsign, (counts.get(l.headsign) || 0) + 1);
      // Where the road graph has a gap, face the pole up the line
      // from the stop. Weight directions by frequency, not distance.
      if (next === undefined) next = t[j + 3];
      else if (next !== t[j + 3]) next = null;
      const [, xx, zz] = stops[t[j + 3]];
      const d = Math.hypot(xx - x, zz - z) || 1;
      dx += (xx - x) / d;
      dz += (zz - z) / d;
    }
    const routes = [];
    for (const line of lines.values()) {
      if (departures && !line.calls) continue;
      const destinations = [...line.destinations].sort((a, b) => b[1] - a[1]).map(v => v[0]);
      routes.push({ short: line.short, name: line.name, color: line.color, calls: line.calls, destinations });
    }
    return { departures, routes, next, yaw: Math.atan2(dx, dz) };
  }
  return { calls, service };
}

export function linesAt(signs) {
  const all = new Map();
  for (const { sched, service } of signs) {
    for (const line of service.routes) {
      const id = `${sched.feed.id}/${line.short}`;
      let l = all.get(id);
      if (!l) all.set(id, l = { ...line, calls: 0, destinations: [], feedId: sched.feed.id, brand: sched.feed.brand, um: sched.um });
      l.calls += line.calls;
      for (const head of line.destinations) if (!l.destinations.includes(head)) l.destinations.push(head);
    }
  }
  const lines = [...all.values()].sort((a, b) => b.calls - a.calls || a.short.localeCompare(b.short));
  // The U's 999xx entries are special trips (training, charters,
  // testing) rather than regular public routes.
  return lines.filter(l => (l.feedId !== 'umbus' || !l.short.startsWith('999')) && (l.calls || !lines[0].calls));
}

export function nextBuses(signs, ms, max = 2) {
  const out = [], seen = new Set();
  for (const { sched, stop } of signs) {
    for (const d of sched.departures(stop, ms, max)) out.push({ ...d, feedId: sched.feed.id, brand: sched.feed.brand, um: sched.um });
  }
  return out.sort((a, b) => a.secs - b.secs).filter(d => {
    const k = d.short + '|' + d.headsign;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  }).slice(0, max);
}
