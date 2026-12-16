// +X is the driver's side and +Z points toward the bonnet. Stay
// outside the vehicle's walking collider even on a long truck.
export function stepOut(car, floorAt, canSwing) {
  const sn = Math.sin(car.heading), cs = Math.cos(car.heading);
  const halfW = car.boxW ?? .86, halfL = car.boxL ?? 2.18;
  const seat = Math.max(-halfL, Math.min(halfL, car.cockpit?.seat.position.z ?? .4));
  const side = halfW + .68, end = halfL + .68 + Math.abs(car.axles?.centerZ || 0);
  const trailer = car.trailer;
  function tryAt(w, l) {
    const x = car.position.x + cs * w + sn * l;
    const z = car.position.z - sn * w + cs * l;
    if (trailer?.placed) {
      const dx = x - trailer.body.position.x, dz = z - trailer.body.position.z;
      const s = Math.sin(trailer.yaw), c = Math.cos(trailer.yaw);
      if (Math.abs(dx * c - dz * s) < trailer.spec.halfW + .53 &&
          Math.abs(dx * s + dz * c) < trailer.spec.halfL + .53) return null;
    }
    const y = floorAt(x, z);
    if (!Number.isFinite(y)) return null;
    return { x, y, z, side: Math.sign(w), along: l };
  }
  // Leave room behind the arc of the open panel to pull it shut.
  const rear = car.cockpit?.panels?.spec.doors[1];
  if (rear != null) {
    const left = tryAt(side, rear - .125);
    if (left && (!canSwing || canSwing(1))) return left;
    const right = tryAt(-side, rear - .125);
    if (right && (!canSwing || canSwing(-1))) return right;
    // Both arcs obstructed. A safe unanimated transfer is still
    // possible if there is standing room beside a door.
    if (left || right) return left || right;
  }
  // First try a door. A post or pillar beside the seat may still
  // leave room just forward or aft, or by the opposite door.
  for (const offset of [0, -.78, .78, -1.55, 1.55]) {
    const l = seat + offset;
    if (Math.abs(l) > halfL) continue;
    const spot = tryAt(side, l) || tryAt(-side, l);
    if (spot) return spot;
  }
  // Tight rows of parked cars often leave only the aisle clear.
  for (const w of [0, halfW * .85, -halfW * .85, side, -side]) {
    const spot = tryAt(w, -end) || tryAt(w, end);
    if (spot) return spot;
  }
  return null;
}
