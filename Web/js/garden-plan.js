const clamp = x => Math.min(1, Math.max(0, x));

// Early green shoots, a summer flowering interval, then dry stems and
// seed heads. Old garden grasses remain straw coloured through winter.
export function habit(site, date) {
  const t = date + site.tone * 13 - 6;
  let kind = site.kind, scale = site.scale, dry = 0;
  if (kind === 'Grasses') {
    dry = 1 - clamp(Math.min((t - 89) / 39, (311 - t) / 54));
    scale *= 1 - .24 * dry;
  } else if (kind === 'Hostas') {
    scale *= clamp(Math.min((t - 92) / 41, (305 - t) / 24));
    dry = clamp((t - 255) / 42);
  } else {
    const open = kind === 'Salvia' ? 131 : 164;
    const end = kind === 'Salvia' ? 270 : 291;
    if (t >= end || t < 79) {
      if (kind === 'Salvia' && site.tone < .6) return null;
      kind = 'SeedHeads';
      scale *= .83;
    } else if (t < open) {
      kind = 'Hostas';
      scale *= clamp((t - 92) / 42) * .68;
    } else scale *= .68 + .32 * clamp(Math.min((t - open) / 19, (end - t) / 14));
  }
  if (scale < .08) {
    if (site.tone < .37) return null;
    kind = 'Stubble';
    scale = site.scale;
    dry = 0;
  }
  return { kind, scale, dry };
}

// Metres along the front wall and out towards the street. A sweep of
// one species repeats around a porch, with smaller accents on its edge.
// Each entry has its own random sequence, independent of streaming order.
export function bedPlan({ garden: front, planting = [] }) {
  const sites = [];
  let seed = Math.floor(front.seed * 0x7fffffff) || 123;
  const rand = () => ((seed = Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
  const theme = rand();
  const main = theme < .36 ? 'Hostas' : theme < .63 ? 'Grasses' : theme < .81 ? 'Daisies' : 'Salvia';
  const accent = main === 'Grasses' ? 'Daisies' : main === 'Hostas' ? 'Salvia' : 'Grasses';
  const hue = rand();
  const dense = rand();
  const themeScale = .85 + .28 * rand();
  function plant(wall, t, d, kind, size) {
    const { x, z, ux, uz, length, opening } = wall;
    const scale = themeScale * size * (.88 + .25 * rand());
    const r = scale * (kind === 'Hostas' ? .34 : kind === 'Grasses' ? .32 : .247);
    if (t < r || length - t < r || d < r || d + r > (wall.yard ?? 2.5)) return;
    if (opening && t > opening[0] - r - .24 && t < opening[1] + r + .24) return;
    const px = x + ux * t + uz * d, pz = z + uz * t - ux * d;
    const a = (px - front.x) * front.ux + (pz - front.z) * front.uz;
    const b = (px - front.x) * front.uz - (pz - front.z) * front.ux;
    for (const [lo, hi, near, far] of front.used) {
      if (Math.hypot(Math.max(lo - a, a - hi, 0), Math.max(near - b, b - far, 0)) < r + .045) return;
    }
    for (const p of planting) if (Math.hypot(p.x - px, p.z - pz) < p.rad * .85 + .46 * r) return;
    for (const p of sites) if (Math.hypot(p.x - px, p.z - pz) < .81 * (p.r + r)) return;
    sites.push({ x: px, z: pz, r, scale, yaw: rand() * 6.283, kind, hue, tone: rand() });
  }
  if (dense > .12) {
    const step = .455 + .093 * rand();
    const reach = 1.45 + dense * 6.5;
    for (const side of [-1, 1]) {
      const row = rand() < .8 ? main : accent;
      const offset = rand() * Math.PI;
      const first = .73 + .4 * rand();
      const run = reach * (.57 + rand() * .58);
      for (let s = first; s < run; s += step) {
        const t = front.door + s * side + (rand() - .5) * .15;
        const depth = front.deck + .56 + .16 * Math.sin(s * 1.77 + offset) + rand() * .14;
        plant(front, t, depth, row, 1);
        if (dense + rand() > 1.13) plant(front, t + .22, depth + .41, accent, .72);
        if (front.deck > .91) plant(front, t, .63, 'Hostas', .94);
      }
      // Turn a short run down the sides of an exposed stair.
      if (dense > .55 && rand() < .58) {
        for (let n = 0; n < 4; n++) plant(front, front.door + side * (1.06 + .13 * rand()),
          front.deck + 1.58 + .45 * n, accent, .78);
      }
    }
    // Fill the skirt under the existing bushes without burying them.
    for (const p of planting) {
      const a = (p.x - front.x) * front.ux + (p.z - front.z) * front.uz;
      const b = (p.x - front.x) * front.uz - (p.z - front.z) * front.ux;
      for (const s of [-1, 1]) {
        plant(front, a + s * p.rad * .8, b + p.rad * .92, main, .77);
        plant(front, a + s * p.rad * 1.41, b + .1, accent, .73);
        plant(front, a + s * p.rad * .31, b + p.rad * 1.36, 'Hostas', .68);
      }
    }
  }
  for (const wall of front.garages || []) {
    const lo = Math.max(.48, wall.opening[0] - 4), hi = Math.min(wall.length, wall.opening[1] + 4);
    for (let t = lo; t < hi; t += .54) {
      plant(wall, t, .49 + .18 * rand(), main, .94);
      if (dense > .5) plant(wall, t + .22, .95 + .22 * rand(), accent, .8);
    }
  }
  // Small offsets around established clumps fill in the soil without
  // laying another straight row parallel to the house.
  for (const p of sites.slice()) {
    const a = (p.x - front.x) * front.ux + (p.z - front.z) * front.uz;
    const b = (p.x - front.x) * front.uz - (p.z - front.z) * front.ux;
    const turn = rand() * 6.28;
    for (let i = 0; i < 2; i++) {
      const u = turn + i * 2.4;
      const dist = p.r + .14;
      const child = i === 0 && p.kind !== 'Grasses' ? p.kind : 'Hostas';
      plant(front, a + Math.sin(u) * dist, b + Math.cos(u) * dist, child, .45 + .2 * rand());
    }
  }
  return sites;
}

// Use the surveyed patches directly. A driveway may run right up to
// the foundation, and an island inside a larger lawn can be paved.
export function withinYard({ x0, z0, x1, z1, rings }, x, z) {
  if (x < x0 || x > x1 || z < z0 || z > z1) return false;
  let inside = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
      const zi = ring[i + 1], zj = ring[j + 1];
      if ((zi > z) !== (zj > z) && x < ring[i] + (ring[j] - ring[i]) * (z - zi) / (zj - zi)) inside = !inside;
    }
  }
  return inside;
}

export function gardenSite(site, lawn, hard) {
  const { x, z, r } = site;
  if (!lawn.some(row => withinYard(row, x, z)) || hard(x, z)) return false;
  for (let k = 0; k < 8; k++) {
    const a = k * Math.PI / 4;
    const px = x + r * Math.sin(a), pz = z + r * Math.cos(a);
    if (hard(px, pz) || !lawn.some(row => withinYard(row, px, pz))) return false;
  }
  return true;
}
