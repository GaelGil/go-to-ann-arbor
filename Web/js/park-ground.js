import { nearLiveryDeck } from './gallup-docks.js';

// Place each rigid frame at one level. Only its feet follow the
// individual heights below it. The placement also gives the chairs
// used by the walking player and by passing pedestrians.
const foot = {
  bench: [.778, .179], table: [.697, .53], rack: [.6, .29],
  mailbox: [.238, .196]
};

// Soft weight below a bench or table and a much smaller patch
// under each individual shoe. Suppress the broad shadow on steps.
export function seatContacts(item, fade, stamp) {
  const { x, z, yaw, feet, baseY } = item;
  const table = item.kind === 'picnic', [a, b] = table ? foot.table : foot.bench;
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const [l, r, u, v] = feet;
  const dx = (r + v - l - u) / (4 * a), dz = (u + v - l - r) / (4 * b);
  const plane = Math.abs(r - l - v + u) < .048 && Math.abs(dx) < .24 && Math.abs(dz) < .24;
  if (plane) {
    const y = baseY + (l + r + u + v) * .25 + .034;
    stamp(x, y, z, c, s, table ? 2.92 : 2.67, table ? 2.46 : 1.32, dx, dz, fade * (table ? .62 : .54));
  }
  for (let j = 0; j < 4; j++) {
    const w = j & 1 ? a : -a, d = j & 2 ? b : -b;
    stamp(x + w * c + d * s, baseY + feet[j] + .029, z - w * s + d * c,
      c, s, .375, .34, plane ? dx : 0, plane ? dz : 0, fade * .86);
  }
}

export function anchorFrame(kind, x, z, yaw, ground, surface) {
  const y = surface(x, z), seed = Math.abs(Math.sin(x * 47.371 + z * 8.517));
  const support = foot[kind];
  if (!support) return { y, lift: y - ground, seed, feet: [0, 0, 0, 0] };
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const [a, d] = support;
  const under = (u, v) => surface(x + u * c + v * s, z - u * s + v * c);
  const feet = [under(-a, -d), under(a, -d), under(-a, d), under(a, d)];
  // Keep the low end of the crossbars clear of a sloping bank. If
  // a foot overhangs a bridge or a stair, avoid lifting the bench
  // metres into the air.
  const top = Math.max(y, Math.min(y + .39, Math.max(...feet) - .094));
  for (let i = 0; i < feet.length; i++) feet[i] = Math.max(-1.2, Math.min(.125, feet[i] - top - .019));
  return { y: top, lift: top - ground, seed, feet };
}

// A handful of mapped seats straddle the cut for the river bed,
// or the middle of a park path. Try the same heading first. Allow
// a turn along a contour where a bench would hang over the bank.
export function settleParkSeats(points, ground, depth, water, block, clearance, orient) {
  const result = points.slice();
  for (let i = 0; i < points.length; i += 4) {
    const kind = points[i + 2], x = points[i], z = points[i + 1];
    const yaw = points[i + 3] === 9 ? orient(x, z) : points[i + 3];
    result[i + 3] = yaw;
    if ((kind !== 0 && kind !== 2) || !block(x, z)?.lawn) continue;
    function outline(angle) {
      const c = Math.cos(angle), s = Math.sin(angle), d = kind === 0 ? .29 : .72;
      const edge = (u, v) => [u * c + v * s, v * c - u * s];
      return [edge(-.89, -d), edge(.89, -d), edge(-.89, d), edge(.89, d), [0, 0]];
    }
    function slope(a, b, corners) {
      let h = -Infinity, l = Infinity;
      for (const [u, v] of corners) {
        const y = ground(a + u, b + v);
        if (depth(a + u, b + v) > 0 && (water(a + u, b + v) ?? -Infinity) > y - .38) return Infinity;
        h = Math.max(y, h);
        l = Math.min(y, l);
      }
      return h - l;
    }
    const original = outline(yaw);
    const onDock = original.some(([u, v]) => nearLiveryDeck(x + u, z + v, .1));
    const onPath = clearance(x, z) < -.32 || onDock;
    const nearWater = original.some(([u, v]) => depth(x + u, z + v) > 0)
      || (clearance(x, z) < .8 && original.some(([u, v]) => depth(x + u * 2.5, z + v * 2.5) > 0));
    if (!onPath && (!nearWater || (slope(x, z, original) < .275 && clearance(x, z) > .34))) continue;
    const neighbours = [];
    for (let j = 0; j < result.length; j += 4) {
      if (j !== i && Math.abs(x - result[j]) < 7 && Math.abs(z - result[j + 1]) < 7) {
        neighbours.push([result[j], result[j + 1]]);
      }
    }
    let best = Infinity;
    const angles = (nearWater || onDock ? [0, -.262, .262, -.524, .524, -.785, .785, -1.048, 1.048, Math.PI / 2] : [0])
      .map(turn => ({ turn, corners: outline(yaw + turn) }));
    for (let r = .3; r <= (nearWater ? 4 : 2.4) && r < best; r += .3) for (let k = 0; k < 16; k++) {
      const a = x + Math.cos(k * Math.PI / 8) * r, b = z + Math.sin(k * Math.PI / 8) * r;
      if (!block(a, b)?.lawn || clearance(a, b) < .25) continue;
      if (neighbours.some(([u, v]) => (a - u) ** 2 + (b - v) ** 2 < 1.9 ** 2)) continue;
      for (const { turn, corners } of angles) {
        const rough = slope(a, b, corners), cost = rough * 4 + r + Math.abs(turn) * .76;
        if (rough > .275 || cost >= best) continue;
        if (corners.some(([u, v]) => clearance(a + u, b + v) < .135 || nearLiveryDeck(a + u, b + v, .21))) continue;
        best = cost;
        result[i] = a;
        result[i + 1] = b;
        let facing = yaw + turn;
        if (kind === 0 && nearWater) {
          const dx = 3 * Math.sin(facing), dz = 3 * Math.cos(facing);
          if (depth(a - dx, b - dz) > depth(a + dx, b + dz) + .02) facing += Math.PI;
        }
        result[i + 3] = facing;
      }
    }
  }
  return result;
}
