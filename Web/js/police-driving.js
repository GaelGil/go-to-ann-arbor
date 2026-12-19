// Every active unit still has a route to the driver. One closes up to make
// the stop. The rest leave enough space to brake or follow around a bend.
const clamp = (x, lo, hi) => Math.max(lo, Math.min(x, hi));

// Work back from the driver's block through legal turns. All the units
// share one local search, repeated only when the driver changes blocks.
// A street just across the intersection can be several turns away.
export function pursuitRoute() {
  const distances = new Map(), queue = [];
  let goal = null;
  function update(edges, driver) {
    let best = null, score = 24;
    const speed = Math.hypot(driver.vx, driver.vz);
    const lead = Math.min(1.1, 12 / Math.max(1, speed));
    // Look into a turn before the first unit has passed its stop line.
    const turn = clamp((driver.yawRate || 0) * lead * .5, -.45, .45);
    const vx = driver.vx * Math.cos(turn) + driver.vz * Math.sin(turn);
    const vz = driver.vz * Math.cos(turn) - driver.vx * Math.sin(turn);
    const x = driver.x + lead * vx, z = driver.z + lead * vz;
    for (const e of edges) {
      if (!e.general || e.closed || !e.lanes.length) continue;
      const dx = x - e.sx, dz = z - e.sz;
      const along = dx * e.dx + dz * e.dz;
      if (along < -16 || along > e.len + 16) continue;
      const offset = dx * e.rx + dz * e.rz;
      const outside = Math.max(0, -along, along - e.len);
      const penalty = clamp(speed - (e.dx * vx + e.dz * vz), 0, 10);
      const d = outside + Math.abs(offset - clamp(offset, e.lanes[0], e.lanes[e.lanes.length - 1])) + penalty;
      if (d < score) { score = d; best = e; }
    }
    if (best === goal) return false;
    goal = best;
    distances.clear();
    queue.length = 0;
    if (!goal) return true;
    distances.set(goal, 0);
    queue.push(goal);
    for (let i = 0; i < queue.length; i++) {
      const e = queue[i], d = distances.get(e);
      for (const prev of e.from.in) {
        if (prev.closed) continue;
        for (const m of prev.moves) {
          if (m.to !== e) continue;
          const cost = d + prev.len + (m.turn === 'S' ? 2 : 12);
          if (cost <= 600 && cost < (distances.get(prev) ?? Infinity)) {
            distances.set(prev, cost);
            queue.push(prev);
          }
        }
      }
    }
    return true;
  }
  return { update, distances, get goal() { return goal; } };
}

// Match the speed along the approach and reserve enough road to brake.
// The shallower slope near the requested gap prevents repeated surges.
export function approachSpeed(distance, gap, speed) {
  const room = distance - gap;
  return Math.max(0, Math.min(speed + room * .83, Math.sqrt(Math.max(0, speed * speed + 12 * room))));
}

export function pacePursuit(units, driver) {
  const speed = Math.hypot(driver.vx, driver.vz);
  for (let i = 0; i < units.length; i++) {
    const v = units[i], x = driver.x - v.x, z = driver.z - v.z;
    const d = Math.hypot(x, z);
    v.range = d;
    // Give a car already following priority over one just going past on
    // the other side. A few metres of hysteresis keep the order stable.
    const closing = (x * driver.vx + z * driver.vz) / Math.max(d, 1);
    v.matchSpeed = Math.max(0, closing);
    v.order = d + (closing < -2 ? 25 : 0) + (x * v.tx + z * v.tz < -2 ? 12 : 0);
    let j = i;
    while (j && units[j - 1].order > v.order + 6) {
      units[j] = units[j - 1];
      j--;
    }
    units[j] = v;
  }
  for (let i = 0; i < units.length; i++) {
    const v = units[i];
    const gap = 7.5 + i * 11 + Math.min(speed, 30) * (.55 + i * .46);
    v.spacing = gap;
    // A unit on the opposite carriageway can continue through and take
    // the next turn. It mustn't spin on the spot as the driver passes.
    v.pace = speed > 3 && v.matchSpeed < 1 && !v.homing
      ? Math.max(6, (v.range - 10) * .6)
      : approachSpeed(v.range, gap, v.matchSpeed);
  }
}

// Off the lane, turn the front wheels, then integrate the heading using
// distance travelled. At rest only the wheels can turn. At speed grip
// limits curvature just as it does for vehicles following the road graph.
export function steerCruiser(v, angle, target, dt) {
  const wheelbase = 2 * v.axle, speed = v.speed, { lock, grip } = v.driver;
  const bend = 2 * Math.sin(clamp(angle, -1.5, 1.5)) / Math.max(4.5, Math.abs(speed) * .64);
  const desired = clamp(Math.atan(wheelbase * bend), -lock, lock);
  v.delta += clamp(desired - v.delta, -1.45 * dt, 1.45 * dt);
  const safe = Math.sqrt(grip / Math.max(.001, Math.abs(bend)));
  const goal = clamp(target, -3, safe);
  v.acc = clamp((goal - speed) * 2.4, -9, 5);
  v.speed = speed + dt * v.acc;
  if (goal === 0 && Math.abs(v.speed) < .12) v.speed = 0;
  const limit = grip / Math.max(Math.abs(v.speed), .1);
  v.yawRate = clamp(v.speed * Math.tan(v.delta) / wheelbase, -limit, limit);
  return v.yaw + v.yawRate * dt;
}
