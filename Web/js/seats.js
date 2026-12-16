// Every place the player can sit down (controllers.js sitDown): the park benches along the streets and in the parks
// (street-details.js, three places along each), the cafe chairs and picnic benches (outdoor-seating.js) and the
// bleachers by the fields (bleachers.js). Each is { x, z, y, yaw, kind, box }: where the hips go, the seat's height
// (null for a park bench, whose feet meet the ground independently below a level frame at baseY), facing (sin yaw, cos yaw), and
// the collider it belongs to, whose `knock.down` (knockdowns.js) says it's been knocked over and can't be sat on.
const CELL = 8;

// The seating index holds the original positions. A loose bench can
// regain its collision box at a new location without regaining these seats.
export function seatInPlace(seat) {
  const fixture = seat.box?.knock;
  return !fixture?.down && !fixture?.loose;
}

export function createSeats({ benches = [], seats = [], bleachers = [], boxOf = () => null }) {
  const list = [];
  for (const b of benches) {
    const ax = Math.cos(b.yaw), az = -Math.sin(b.yaw), box = boxOf(b);
    for (const u of [-0.55, 0, 0.55]) list.push({ x: b.x + ax * u, z: b.z + az * u, y: null, baseY: b.baseY, yaw: b.yaw, kind: 'bench', box });
  }
  // (`busy`: someone of the town's is sat there now, a customer in a shop walked into, more-landmarks.js)
  for (const s of seats) list.push({ x: s.x, z: s.z, y: s.y, baseY: s.baseY, yaw: s.yaw, kind: s.kind,
    covered: s.covered, approach: s.approach, tableView: s.tableView, box: boxOf(s), busy: s.busy });
  for (const s of bleachers) list.push({ x: s.x, z: s.z, y: s.y, yaw: s.yaw, kind: 'bleacher', box: null });

  const cells = new Map();
  const key = (cx, cz) => cx * 100003 + cz;
  for (const s of list) {
    const k = key(Math.floor(s.x / CELL), Math.floor(s.z / CELL));
    let c = cells.get(k);
    if (!c) cells.set(k, (c = []));
    c.push(s);
  }

  // the free seat nearest (x, z) within `reach` (y, when given, within a step of the seat's), or null; `score` weighs
  // one ahead of the player as nearer
  function nearest(x, z, reach, y = null, score = () => 1) {
    let best = null, bestS = Infinity;
    const c0x = Math.floor((x - reach) / CELL), c1x = Math.floor((x + reach) / CELL);
    const c0z = Math.floor((z - reach) / CELL), c1z = Math.floor((z + reach) / CELL);
    for (let cx = c0x; cx <= c1x; cx++) for (let cz = c0z; cz <= c1z; cz++) {
      const c = cells.get(key(cx, cz));
      if (!c) continue;
      for (const s of c) {
        if (!seatInPlace(s) || s.taken || s.busy?.()) continue;
        if (y != null && s.y != null && Math.abs(s.y - 0.47 - y) > 1.1) continue;
        const d = Math.hypot(s.x - x, s.z - z);
        if (d >= reach || (s.approach && !s.approach(x, z))) continue;
        const sc = d * score(s.x, s.z);
        if (sc < bestS) { bestS = sc; best = { seat: s, d }; }
      }
    }
    return best;
  }

  // every seat within `reach` of (x, z), into `out` (pedestrian-system.js seats the town's people from these; one
  // sitting there marks it `taken`, so the player isn't offered it)
  function within(x, z, reach, out) {
    out.length = 0;
    const c0x = Math.floor((x - reach) / CELL), c1x = Math.floor((x + reach) / CELL);
    const c0z = Math.floor((z - reach) / CELL), c1z = Math.floor((z + reach) / CELL);
    const r2 = reach * reach;
    for (let cx = c0x; cx <= c1x; cx++) for (let cz = c0z; cz <= c1z; cz++) {
      const c = cells.get(key(cx, cz));
      if (c) for (const s of c) if ((s.x - x) ** 2 + (s.z - z) ** 2 < r2) out.push(s);
    }
    return out;
  }

  return { nearest, within, count: list.length };
}

// The heels of someone seated are about half a metre in front of
// the boards. Test each sole only as they sit down, even at a curb.
// Limit the reach of a leg where the bench overlooks a drop.
export function seatFooting(seat, height, floor, scale = 1) {
  if (seat.baseY == null) return null;
  const c = Math.cos(seat.yaw), s = Math.sin(seat.yaw);
  const ankle = Math.min(.5, .2 + height * .62) - .03;
  const sole = (x, z) => floor(seat.x + c * x + s * z, seat.z - s * x + c * z);
  const offset = x => {
    const y = Math.max(sole(x, ankle - .036), sole(x, ankle + .127));
    return Math.max(-.158, Math.min(.154, y - seat.baseY)) + .08 * (scale - 1);
  };
  return [offset(.13), offset(-.13)];
}
