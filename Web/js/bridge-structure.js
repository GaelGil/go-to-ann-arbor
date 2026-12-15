// Deck framing in metres, in the moving section of the bridge. A beam
// occupies the old solid slab's depth, so the lowest flange, the piers
// and the clearance to the road or the water all stay where they were.
const quad = (out, a, b, c, d) => out.push(...a, ...b, ...c, ...a, ...c, ...d);
const lerp = (a, b, t) => a + (b - a) * t;

function frame(x, y, z, tx, tz) {
  return (o, h, s = 0) => [x - tz * o + tx * s, y + h, z + tx * o + tz * s];
}

function station(P, T, i, t = 0) {
  const a = P[i], b = P[i + 1] || a, u = T[i], v = T[i + 1] || u;
  return frame(lerp(a[0], b[0], t), lerp(a[3], b[3], t), lerp(a[1], b[1], t),
    lerp(u[0], v[0], t), lerp(u[1], v[1], t));
}

// Two horizontal rings and their sides. Both cast stone and steel
// bearings use the same windings as the double-sided deck meshes.
function band(list, a, b, ends = false) {
  for (let i = 0; i < a.length; i++) {
    const k = (i + 1) % a.length;
    quad(list, a[i], a[k], b[k], b[i]);
    if (ends && i > 0 && k) list.push(...a[0], ...a[i], ...a[k], ...b[0], ...b[k], ...b[i]);
  }
}

function beamCentres(hw, rail) {
  const w = hw - (rail ? .98 : .9);
  const spans = Math.max(1, Math.round(2 * w / (rail ? 1.95 : 2.47)));
  return Array.from({ length: spans + 1 }, (_, i) => w * (2 * i / spans - 1));
}

export function girders(steel, concrete, P, T, hw, depth, open, fine) {
  const rail = !open, bottom = -depth, slab = rail ? -.38 : -.29;
  const centres = beamCentres(hw, rail);
  const exposed = i => i >= 0 && i + 1 < P.length && (rail || open[i] || open[i + 1]);
  const pitch = rail ? 4 : 6;
  for (let i = 0; i + 1 < P.length; i++) {
    if (!exposed(i)) continue;
    const a = station(P, T, i), b = station(P, T, i + 1);
    const run = (list, x, y, u, v) => quad(list, a(x, y), b(x, y), b(u, v), a(u, v));
    run(concrete, -hw, slab, hw, slab);
    for (const o of centres) {
      run(steel, o, bottom, o, slab);                               // web
      run(steel, o - .205, bottom, o + .205, bottom);               // lower flange
      if (!fine) continue;
      run(steel, o - .24, slab - .026, o + .24, slab - .026);
      for (const s of [-1, 1]) {
        const x = o + s * .205;
        run(steel, x, bottom, x, bottom + .042);
      }
    }
    // Close the ends against the fill or the end abutment.
    for (const dir of [-1, 1]) {
      if (exposed(i + dir)) continue;
      const p = dir < 0 ? a : b;
      quad(concrete, p(-hw, slab), p(hw, slab), p(hw, bottom), p(-hw, bottom));
    }
    const start = P[i][2], end = P[i + 1][2];
    if (end - start < .0001) continue;
    for (let s = (Math.floor(start / pitch) + 1) * pitch; s < end + .00001; s += pitch) {
      const p = station(P, T, i, (s - start) / (end - start));
      const w = centres.at(-1);
      quad(steel, p(-w, slab), p(w, slab), p(w, bottom + .13), p(-w, bottom + .13));
      quad(steel, p(-w, bottom + .13, -.102), p(w, bottom + .13, -.102),
        p(w, bottom + .13, .102), p(-w, bottom + .13, .102));
      if (fine) for (const x of centres) {
        quad(steel, p(x - .145, slab), p(x + .145, slab), p(x + .145, bottom + .005), p(x - .145, bottom + .005));
      }
    }
  }
}

// Railway piers keep their full width at the waterline. The chamfer,
// battered shaft and flared cap form one continuous skin. A bearing
// under each stringer takes the last 16 cm up to the lower flange.
export function railwayPier(concrete, steel, p, t, hw, bed, top, level) {
  const at = frame(p[0], 0, p[1], t[0], t[1]), width = hw - .6;
  const ring = (w, b, y, cut) => [
    at(-w, y, b - cut), at(-w + cut, y, b), at(w - cut, y, b), at(w, y, b - cut),
    at(w, y, -b + cut), at(w - cut, y, -b), at(-w + cut, y, -b), at(-w, y, -b + cut)
  ];
  const foot = Math.min(top - 1.59, Math.max(bed + .18, (level ?? bed) + .34));
  let row = ring(width, .65, bed, .14);
  const to = (w, b, y, cut = .16) => {
    const next = ring(w, b, y, cut);
    band(concrete, row, next);
    row = next;
  };
  if (foot > bed) {
    to(width, .65, foot);
    to(width - .09, .572, foot + .086);
  }
  to(width - .15, .528, top - 1.02);
  to(width + .21, .716, top - .62, .073);
  to(width + .26, .761, top - .58, .073);
  to(width + .26, .761, top - .215, .073);
  to(width + .215, .716, top - .17, .073);
  for (let i = 1; i + 1 < row.length; i++) concrete.push(...row[0], ...row[i], ...row[i + 1]);
  for (const c of beamCentres(hw, true)) {
    const plate = (w, b, y) => [at(c - w, y, b), at(c + w, y, b), at(c + w, y, -b), at(c - w, y, -b)];
    band(steel, plate(.405, .455, top - .18), plate(.405, .455, top - .129), true);
    band(steel, plate(.335, .36, top - .13), plate(.335, .36, top + .012));
  }
}

// Splice plates on the weathering-steel edge girders, with two rows of
// domed rivets. Lay them out by distance so they follow a curved span.
export function plateJoints(steel, P, T, hw, depth, fine) {
  const last = P.at(-1)[2];
  for (let i = 0, s = 6; s < last - .6; s += 12) {
    while (i + 2 < P.length && P[i + 1][2] < s) i++;
    const p = station(P, T, i, (s - P[i][2]) / ((P[i + 1][2] - P[i][2]) || 1));
    for (const sign of [-1, 1]) {
      const front = (x, y, d) => p(sign * (hw + .25 + d), y, x);
      quad(steel, front(-.22, 1.48, .022), front(.22, 1.48, .022),
        front(.22, -depth + .025, .022), front(-.22, -depth + .025, .022));
      for (const dx of [-.22, .22]) {
        quad(steel, front(dx, 1.48, .022), front(dx, 1.48, -.002),
          front(dx, -depth + .025, -.002), front(dx, -depth + .025, .022));
      }
      if (!fine) continue;
      for (const dx of [-.123, .123]) for (let y = .134 - depth; y < 1.43; y += .213) {
        const centre = front(dx, y, .049);
        let prev = front(dx + .037, y, .02);
        for (let k = 1; k <= 6; k++) {
          const a = k * Math.PI / 3, now = front(dx + .037 * Math.cos(a), y + .037 * Math.sin(a), .02);
          steel.push(...prev, ...now, ...centre);
          prev = now;
        }
      }
    }
  }
}

// Mapped path lights sometimes land on the centreline, or just off
// the deck. Project to the nearest walkway and set the foot against
// its rail. Leave a gap to the handrail and the end of the last plank.
export function bridgeLampSeat(decks, x, z) {
  let seat = null, best = Infinity;
  for (const d of decks) {
    if (d.kind !== 2) continue;
    for (let i = 1; i < d.points.length; i++) {
      const a = d.points[i - 1], b = d.points[i], dx = b[0] - a[0], dz = b[1] - a[1];
      const l = Math.hypot(dx, dz);
      if (l < .01) continue;
      const tx = dx / l, tz = dz / l, u = x - a[0], v = z - a[1];
      const s = Math.min(l, Math.max(0, tx * u + tz * v));
      const gap = Math.hypot(u - s * tx, v - s * tz);
      if (gap >= best || gap > d.half + 1.45 || a[2] + s < .42 || a[2] + s > d.length - .42) continue;
      best = gap;
      const o = (tx * v - tz * u > 0 ? 1 : -1) * (d.half - .307);
      seat = { x: a[0] + s * tx - o * tz, z: a[1] + s * tz + o * tx, y: lerp(a[3], b[3], s / l) };
    }
  }
  return seat;
}
