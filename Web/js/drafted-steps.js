// Surveyed ground is in a different frame from a photo draft. Fit only
// the parts touching the yard. The doorstep, floor, doors and roofs stay
// at the heights chosen by the author. X goes along the facade, Z back
// into the lot. Grade is measured from the building's reference floor.
const access = /step|landing|stoop|access ramp|(?:porch|entrance|entry) (?:floor|deck|slab|base|foundation|platform)/i;
const trim = /trim|rail|post|cap|baluster|spindle|pier|skirt|beam/i;
const rise = b => b.y + b.h;
const centre = b => [b.x + b.w / 2, b.z + b.d / 2];
function atGrade(b, grade) {
  const [x, z] = centre(b);
  return Math.min(grade(x, z), grade(b.x, b.z), grade(b.x + b.w, b.z),
    grade(b.x, b.z + b.d), grade(b.x + b.w, b.z + b.d));
}
const steps = b => /step/i.test(b.label);
const pad = b => access.test(b.label) && !trim.test(b.label) && rise(b) < 1.55 && b.d > .19 && b.w > .19;

// Which side of the landing does the existing stair meet? Keep the
// offset and the width of the original opening between the railings.
function approach(step, landings) {
  let best, score = Infinity;
  for (const b of landings) {
    if (b === step || rise(b) < rise(step) - .05) continue;
    const [x, z] = centre(step);
    const consider = (nx, nz, gap, off, length, width) => {
      if (Math.abs(gap) > .25 || off < -.1 || off > length + .1) return;
      const cost = Math.abs(gap) + (width > length ? width - length : 0);
      if (cost < score) {
        best = { x: nx ? b.x + (nx > 0 ? b.w : 0) : x, z: nz ? b.z + (nz > 0 ? b.d : 0) : z,
          nx, nz, width, top: rise(b), run: (nx ? step.w : step.d) + gap };
        score = cost;
      }
    };
    consider(0, -1, b.z - step.z - step.d, x - b.x, b.w, step.w);
    consider(0, 1, step.z - b.z - b.d, x - b.x, b.w, step.w);
    consider(-1, 0, b.x - step.x - step.w, z - b.z, b.d, step.d);
    consider(1, 0, step.x - b.x - b.w, z - b.z, b.d, step.d);
  }
  return best;
}

// Along a front or back facade the author measures openings from
// min X. On either end wall they are measured from min Z.
export function doorstep(o, m) {
  const nx = +(o.face === 'right') - (o.face === 'left');
  const nz = +(o.face === 'back') - (o.face === 'front');
  return {
    x: m.x + (nx ? (nx > 0 ? m.w : 0) : o.x + o.w / 2),
    z: m.z + (nz ? (nz > 0 ? m.d : 0) : o.x + o.w / 2), nx, nz
  };
}

function doorEnd(b, spec, porch) {
  let best, nearest = Infinity;
  const [mx, mz] = centre(b);
  for (const o of spec.openings) {
    if (o.kind !== 'door' || o.y > 1.55) continue;
    const m = spec.masses.find(p => p.id === o.mass);
    if (!m) continue;
    const { x, z, nx, nz } = doorstep(o, m);
    const ds = (mx - x) * -nz + (mz - z) * nx;
    const forward = (mx - x) * nx + (mz - z) * nz;
    const width = nx ? b.d : b.w, span = nx ? b.w : b.d;
    if (Math.abs(ds) > width / 2 + .23 || forward < -.12 || forward - span * .5 > 2.8) continue;
    const cost = Math.abs(ds) + forward;
    if (cost >= nearest) continue;
    const end = { x: mx + nx * span / 2, z: mz + nz * span / 2, nx, nz, top: rise(b), run: 0, width };
    if (porch) {
      if (forward < 0 || Math.abs(forward - span * .5) > .28 || Math.abs(o.y - end.top) > .2) continue;
      const opening = porchOpening(end, spec, ds);
      if (!opening) continue;
      best = opening;
    } else best = end;
    nearest = cost;
  }
  return best;
}

// Where the drawing stops at an elevated porch, find the actual
// opening between the front rails. A door can be well off centre.
function porchOpening(end, spec, ds) {
  const { x, z, nx, nz, width, top } = end;
  const blocked = [];
  for (const b of spec.boxes) {
    if (b.y >= top + 1.45 || rise(b) <= top + .19) continue;
    const [u, v] = centre(b);
    if (Math.abs((u - x) * nx + (v - z) * nz) > (nx ? b.w : b.d) * .5 + .22) continue;
    const t = (u - x) * -nz + (v - z) * nx;
    const h = (nx ? b.d : b.w) * .5;
    blocked.push([t - h, t + h]);
  }
  let lo = -width / 2 + .12, best, cost = Infinity;
  const limit = -lo;
  blocked.push([limit, limit]);
  for (const [a, b] of blocked.sort((l, r) => l[0] - r[0])) {
    if (a - lo >= .82) {
      const w = Math.min(1.55, a - lo);
      const t = Math.max(lo + w / 2, Math.min(a - w / 2, -ds));
      const score = Math.abs(t + ds);
      if (score < cost) {
        best = { ...end, x: x - nz * t, z: z + nx * t, width: w };
        cost = score;
      }
    }
    lo = Math.max(b, lo);
    if (lo >= limit) break;
  }
  return best;
}

const footprint = (p, offset, d) => {
  const x = p.x + p.nx * offset, z = p.z + p.nz * offset;
  const w = p.nx ? d : p.width, depth = p.nz ? d : p.width;
  return { x: x - w / 2, z: z - depth / 2, w, d: depth };
};

// Fit the last riser at the toe, not on the ground under the wall.
// Limit new projection beyond the surveyed stoop on a falling lot.
function stairs(p, grade) {
  const { x, z, nx, nz, top, width, run } = p;
  const toe = (d, s) => grade(x + nx * d - nz * s, z + nz * d + nx * s);
  for (let n = run ? 2 : 1; n <= 16; n++) {
    const tread = Math.min(.42, Math.max(.265, run / Math.max(1, n - 1)));
    const length = (n - 1) * tread;
    if (length > run + 2.85) break;
    const g = toe(length, 0), l = toe(length, -.5 * width), r = toe(length, .5 * width);
    const drop = top - (g * 2 + l + r) / 4;
    if (drop < .125) return null;
    if (drop <= n * .19 && drop / n + g - Math.min(l, r, g) < .38) {
      return n > 1 ? { ...p, n, length, tread, riser: drop / n } : null;
    }
  }
  return null;
}

function intersects(a, b, margin = .055) {
  return Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > margin
    && Math.min(a.z + a.d, b.z + b.d) - Math.max(a.z, b.z) > margin;
}

// A retaining wall follows the local grade in short, capped courses.
// Leave a break for the stair and its path through the front yard.
function retaining(b, flights, grade, boxes, stone) {
  const alongX = b.w > b.d, span = alongX ? b.w : b.d;
  const n = Math.ceil(span / .83), d = span / n;
  const low = alongX ? b.x : b.z;
  const paths = flights.filter(p => alongX ? p.nz : p.nx);
  for (let i = 0; i < n; i++) {
    const a = low + i * d;
    if (paths.some(p => Math.abs(a + d / 2 - (alongX ? p.x : p.z)) < (p.width + d) * .5 + .14)) continue;
    const t = alongX ? { ...b, x: a, w: d } : { ...b, z: a, d };
    const height = grade(...centre(t)) + b.h;
    const y = atGrade(t, grade) - .17;
    stone.push({ ...t, y, h: height - .052 - y });
    const edge = alongX ? { z: t.z - .031, d: t.d + .062 } : { x: t.x - .031, w: t.w + .062 };
    boxes.push({ ...t, ...edge, y: height - .052, h: .052, color: '#bcb5a7' });
  }
}

export function fitDraft(spec, grade) {
  const pads = spec.boxes.filter(pad), floors = pads.filter(b => !steps(b));
  const boxes = [], stone = [], parts = [], flights = [], walls = [];
  const taken = new Set();
  const solid = spec.masses.filter(m => !m.open && m.base_h < 1.5);
  const landing = (b, stair) => {
    const y = atGrade(b, grade) - .17;
    // Keep original finish and top. Close the void under it with a
    // darker inset skirt. Don't repaint an existing tier underneath.
    if (y < b.y - .003 && !pads.some(q => q !== b && intersects(q, b) && Math.abs(rise(q) - b.y) < .05)) {
      stone.push({ ...b, x: b.x + .023, z: b.z + .023, w: b.w - .046, d: b.d - .046,
        y, h: b.y - y, color: '#a8a198', label: 'stone plinth' });
    }
    boxes.push(b);
    parts.push({ ...b, top: rise(b), base: Math.min(y, b.y), stair });
  };
  for (const b of pads) {
    const porch = !steps(b);
    const neighbours = pads.filter(t => t !== b && steps(t) && intersects(t, b, -.065));
    // Preserve an authored staircase (including treads whose edges
    // abut exactly). Continue only from the bottom step. A single
    // block against a raised landing stands for the whole flight.
    if (porch) {
      if (neighbours.length || b.w < 1 || b.d < .69 || /ramp/.test(b.label)) continue;
    } else if (neighbours.some(t => rise(t) < rise(b) - .05)) continue;
    const from = !porch && !neighbours.length && approach(b, floors);
    const start = from || doorEnd(b, spec, porch);
    const f = start && stairs(start, grade);
    if (!f || f.width < .6 || f.width > 4.5) continue;
    const extent = footprint(f, f.length * .5, f.length);
    if (solid.some(m => intersects(extent, m))) continue;
    if (pads.some(q => q !== b && intersects(extent, q))) continue;
    if (flights.some(q => intersects(q.extent, extent))) continue;
    f.extent = extent;
    f.base = atGrade(extent, grade) - .3;
    flights.push(f);
    if (from) taken.add(b);
    for (let j = 1; j < f.n; ++j) {
      const t = footprint(f, (j - .5) * f.tread, f.tread);
      const top = f.top - j * f.riser, y = Math.min(f.base, top - .15);
      boxes.push({ ...t, y, h: top - y - .037, label: 'stair riser', color: '#9e998f' });
      const rim = footprint({ ...f, width: f.width + .044 }, (j - .5) * f.tread + .013, f.tread + .026);
      boxes.push({ ...rim, y: top - .037, h: .037, label: 'stair nosing', color: b.color });
    }
  }
  const mailbox = spec.number?.on === 'mailbox' ? spec.boxes[spec.number.box] : null;
  for (const b of spec.boxes) {
    if (taken.has(b)) continue;
    if (/stair railing post/i.test(b.label) && flights.some(p => p.n >= 4 && intersects(p.extent, b, -.13))) continue;
    if (pads.includes(b)) landing(b, steps(b));
    else if (/retaining wall/i.test(b.label)) walls.push(b);
    else if (/foundation|^porch base/i.test(b.label) && b.y < .08 && !trim.test(b.label)) {
      const y = Math.min(b.y, atGrade(b, grade) - .23);
      stone.push({ ...b, y, h: rise(b) - y });
    } else boxes.push(b);
  }
  for (const b of walls) retaining(b, flights, grade, boxes, stone);
  const number = mailbox ? { ...spec.number, box: boxes.indexOf(mailbox) } : spec.number;
  const masses = spec.masses.map(m => {
    if (!m.open || m.base_h > .045) return m;
    return { ...m, base_h: Math.min(m.base_h, atGrade(m, grade) - .13) };
  });
  return { spec: { ...spec, number, boxes, masses }, parts, flights, stone };
}

// The same plans drive the collision boxes and the heights of the
// visible treads. These share the generated houses' entry grid.
export function draftEntries(plan, y, rot, toGame) {
  const entries = [], cs = Math.cos(rot), sn = Math.sin(rot);
  const add = (b, base, top, walk) => {
    const [cx, cz] = toGame(...centre(b));
    const hx = b.w * .5, hz = b.d * .5;
    const ex = Math.abs(cs) * hx + Math.abs(sn) * hz;
    const ez = Math.abs(sn) * hx + Math.abs(cs) * hz;
    entries.push({
      minX: cx - ex, maxX: cx + ex, minZ: cz - ez, maxZ: cz + ez,
      minY: y + base, maxY: y + top, obb: { cx, cz, hx, hz, cs, sn }, walk
    });
  };
  for (const b of plan.parts) add(b, b.base, b.top, { flat: y + b.top, stair: b.stair });
  for (const p of plan.flights) {
    const [ox, oz] = toGame(p.x, p.z);
    const [dx, dz] = toGame(p.x + p.nx, p.z + p.nz);
    add(p.extent, p.base, p.top - p.riser, {
      stair: true, y0: y + p.top, ox, oz, ux: dx - ox, uz: dz - oz,
      n: p.n - 1, riser: p.riser, tread: p.tread
    });
  }
  return entries;
}
