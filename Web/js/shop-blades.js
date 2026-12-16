// Small double-sided trade signs for the walk down the block. The name
// stays on the shop's fascia. These enamel faces and the ironwork join
// the same two batches and atlas as the names.
import { polygonBoxOverlaps } from './building-collision.js';

const CELL = 96;
export const BLADE_ROWS = CELL * 2;

// Centre at (48,48). Keep the mark inside a 31 px radius so the enamel
// rim and line of colour stay continuous around the corners.
const marks = {
  cafe: 'M24 43H66V50Q66 68 45 68Q24 68 24 50Z M66 45H70C82 45 78 59 66 58 M26 73H67 M38 36C44 30 32 28 38 22 M51 36C57 30 45 28 51 22',
  restaurant: 'M30 25V38Q30 45 38 45Q46 45 46 38V25 M38 25V71 M63 71V25Q53 31 53 53H63',
  fast_food: 'M24 42Q25 28 48 28Q71 28 72 42Z M23 49H39L49 55L57 49H73 M24 59Q24 68 34 68H62Q72 68 72 59Z',
  pizza: 'M25 30Q48 15 71 30L48 73Z M30 38Q48 26 66 38 M42 42L43 43 M54 41L55 42 M48 52L49 53',
  bar: 'M25 29H71L48 53Z M48 53V70 M37 70H59 M35 38H61 M47 36L58 21',
  bakery: 'M27 67Q15 55 40 34Q63 15 71 29Q83 41 55 63Q36 77 27 67Z M34 40L42 47 M44 32L52 39 M56 26L62 32',
  ice_cream: 'M31 47C22 47 21 36 30 34C33 14 63 14 66 34C75 36 74 47 65 47Z M34 47L48 75L62 47 M39 33Q40 29 45 28 M40 59L52 47',
  books: 'M48 34Q38 26 23 29V63Q38 60 48 68Q58 60 73 63V29Q58 26 48 34V68 M31 38L40 40 M31 47L40 49 M56 40L65 38 M56 49L65 47',
  jewelry_gift: 'M22 41L34 29H62L74 41L48 69Z M22 41H74 M48 69L37 41L48 29L59 41L48 69',
  salon: 'M28 29L54 57 M68 29L42 57 M27 62A8 8 0 1 0 43 62A8 8 0 1 0 27 62 M53 62A8 8 0 1 0 69 62A8 8 0 1 0 53 62',
  apparel: 'M41 31C41 19 59 21 55 31L49 38V43L74 57V62H22V57L49 43',
  grocery: 'M48 36C63 23 79 42 65 63Q59 74 48 69Q37 74 31 63C17 42 33 23 48 36Z M48 36Q46 19 60 20 M33 48Q34 41 39 41'
};

function paint(ctx, x, y, kind, board, ink, neon, round) {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = board;
  ctx.fillRect(0, 0, CELL, CELL);
  ctx.lineJoin = ctx.lineCap = 'round';
  const rim = new Path2D();
  if (round) rim.arc(48, 48, 38, 0, Math.PI * 2);
  else rim.roundRect(10, 10, 76, 76, 9);
  ctx.strokeStyle = neon || ink;
  ctx.lineWidth = 2.5;
  if (neon) { ctx.shadowBlur = 7; ctx.shadowColor = neon; }
  ctx.stroke(rim);
  ctx.strokeStyle = ink;
  ctx.lineWidth = 4;
  ctx.stroke(new Path2D(marks[kind]));
  ctx.restore();
}

// Coordinates run out from the wall to the street, up, then along the
// storefront. Each side has its own texture orientation.
export function bracket(out, s, uv) {
  const { x, z, ux, uz, y, radius, round } = s;
  const p = (d, h, u) => [x - uz * d + ux * u, y + h, z + ux * d + uz * u];
  const norm = (d, h, u) => [-uz * d + ux * u, h, ux * d + uz * u];
  const post = (a, b, bot, top, half) => {
    const A = p(a, bot, -half), B = p(a, bot, half), C = p(b, bot, half), D = p(b, bot, -half);
    const E = p(a, top, -half), F = p(a, top, half), G = p(b, top, half), H = p(b, top, -half);
    out.quad([A, B, C, D], [0, -1, 0]);
    out.quad([E, H, G, F], [0, 1, 0]);
    out.quad([D, C, G, H], norm(1, 0, 0));
    out.quad([A, D, H, E], norm(0, 0, -1));
    out.quad([C, B, F, G], norm(0, 0, 1));
    if (a > 0) out.quad([B, A, E, F], norm(-1, 0, 0));
  };
  const mid = .34 + radius, beam = radius + .145;
  post(-.018, .075, beam - .31, beam + .13, .088);
  post(.056, mid + radius + .1, beam, beam + .057, .034);
  post(mid + radius + .06, mid + radius + .12, beam - .026, beam + .083, .053);
  for (const d of [mid - radius * .43, mid + radius * .43]) post(d - .019, d + .019, radius * .85, beam, .022);
  const rim = [];
  if (round) {
    for (let i = 0; i < 20; i++) {
      const a = i * Math.PI / 10;
      rim.push([Math.cos(a), Math.sin(a)]);
    }
  } else {
    rim.push([1, .79], [.79, 1], [-.79, 1], [-1, .79], [-1, -.79], [-.79, -1], [.79, -1], [1, -.79]);
  }
  const edge = (point, side) => p(mid + point[0] * radius, point[1] * radius, side * .058);
  for (let i = 0; i < rim.length; i++) {
    const a = rim[i], b = rim[(i + 1) % rim.length];
    const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
    out.quad([edge(a, 1), edge(b, 1), edge(b, -1), edge(a, -1)], norm(dy / len, -dx / len, 0));
    for (const side of [1, -1]) {
      const points = side > 0 ? [[0, 0], b, a] : [[0, 0], a, b];
      out.face(points.map(v => edge(v, side)), norm(0, 0, side), points.map(([d, h]) => uv(-side * d, h)));
    }
  }
}

export function bladeSigns(ctx, w, h, bays, walls, out) {
  // Small temporary index. Avoid walking every house for each clearance test.
  const strips = new Map();
  for (const wall of walls) {
    for (let i = Math.floor((wall.minX - 1) / 24); i <= Math.floor((wall.maxX + 1) / 24); i++) {
      if (!strips.has(i)) strips.set(i, []);
      strips.get(i).push(wall);
    }
  }
  const placed = [];
  const cells = new Map();
  const bySign = new Map(bays.filter(b => b.own).map(b => [b.sign, b]));
  return (id, type, cuisine, pick, g, board, ink, neon) => {
    const b = bySign.get(id);
    const kind = cuisine === 'pizza' ? cuisine : type;
    if (!b || !marks[kind] || b.width < 4.3 || b.record.height < 4.25 || (pick >>> 6) % 10 >= 6) return;
    const { ux, uz } = b;
    const offset = ((pick & 1) ? 1 : -1) * (b.width * .5 - .19);
    const x = b.x + offset * ux, z = b.z + offset * uz;
    if (placed.some(p => (x - p.x) ** 2 + (z - p.z) ** 2 < 12 ** 2)) return;
    // Reject inside corners and neighbours that extend over this bay.
    const cx = x - uz * .75, cz = z + ux * .75;
    for (const c of strips.get(Math.floor(cx / 24)) || []) {
      if (c.minX > cx + 1 || c.maxX < cx - 1 || c.minZ > cz + 1 || c.maxZ < cz - 1) continue;
      if (polygonBoxOverlaps(c.polygon, cx, cz, .14, .7, ux, -uz)) return;
    }
    const round = (pick & 4) !== 0;
    const key = [kind, board, ink, neon, round].join();
    const cols = Math.floor(w / CELL);
    if (!cells.has(key)) {
      if ((cells.size + 1) * CELL > BLADE_ROWS * cols) return;
      const x0 = cells.size % cols * CELL, y0 = h - BLADE_ROWS + Math.floor(cells.size / cols) * CELL;
      paint(ctx, x0, y0, kind, board, ink, neon, round);
      cells.set(key, (s, t) => [(x0 + 48 + s * 44) / w, 1 - (y0 + 48 - t * 44) / h]);
    }
    const radius = .42 + ((pick >>> 8) % 5) * .024;
    const sign = { x, z, ux, uz, radius, round, y: g + 2.61 + radius };
    bracket(out, sign, cells.get(key));
    placed.push(sign);
  };
}
