// +Z down the bonnet, +X on the driver's left. All offsets in metres.
// Keep the eye, wheel and seat together when the suspension rolls.
export function drivingPosition(spec, shape) {
  const cab = spec.cabin;
  const low = ['sports', 'supercar', 'roadster', 'muscle', 'gt'].includes(spec.name);
  const pickup = ['pickup', 'evpickup', 'van', 'wedgetruck'].includes(spec.name);
  const electric = spec.name.startsWith('ev') || spec.name === 'wedgetruck';
  const margin = spec.cargo ? .381 : low ? .24 : pickup ? .252 : .19;
  const z = cab.roofFront - margin;
  const c = shape.cabin(z);
  const x = Math.min(.455, c.beltX * .468);
  const top = shape.cabinTop(c, x);
  const y = Math.min(c.beltY + (pickup ? .48 : .401), top - .165);
  // A lower cushion and a more reclined seat in a two-seater.
  const recline = low ? .102 : .057;
  const hip = y - (low ? .747 : .756);
  const seat = { x, y: hip, z: z + recline };
  const r = low ? .169 : pickup ? .193 : .179;
  const tilt = low ? .256 : pickup ? .441 : .328;
  const wheel = { x, y: y - r - .14, z: z + (pickup ? .494 : .478), r, tilt };
  const floor = Math.max(shape.body(z).ySill + .013, hip - .336);
  const rise = Math.min(.393, Math.max(.225, y - shape.body(cab.cowl).yT));
  const mz = cab.roofFront + .103;
  const my = Math.min(y + .132, shape.cabinTop(shape.cabin(mz), 0) - .066);
  return {
    mirror: spec.cargo || spec.noRearGlass ? null : { y: my, z: mz },
    seat, wheel, eye: { x, y, z }, top, floor, low, pickup, electric, rear: spec.zRear,
    dashY: y - rise, dashZ: z + .646, width: c.beltX - .042
  };
}

// Let the rim slide through the fingers near either lock. The two
// grips travel in the steering column's plane, including its rake.
export function seatedDriver({ seat, wheel, floor, low }) {
  const sn = Math.sin(wheel.tilt), cs = Math.cos(wheel.tilt);
  const pose = {
    hip: [0, 0, 0], shoulder: [0, .505, low ? -.092 : -.05],
    foot: [.113, floor - seat.y + .084, low ? .775 : .66], seatKnees: true,
    hand: [wheel.r, wheel.y - seat.y, wheel.z - seat.z], hands: [[], []], handAxes: [[], []], handRoll: -.255, grip: [0, -cs, -sn]
  };
  return angle => {
    const a = Math.max(-.53, Math.min(.53, angle));
    for (let i = 0; i < 2; i++) {
      const t = (i ? Math.PI - .072 : .072) + a;
      const d = Math.sin(t) * wheel.r, h = pose.hands[i];
      h[0] = Math.cos(t) * wheel.r;
      h[1] = pose.hand[1] + d * cs;
      h[2] = pose.hand[2] + d * sn;
      const axis = pose.handAxes[i];
      axis[0] = Math.sin(t);
      axis[1] = -Math.cos(t) * cs;
      axis[2] = -Math.cos(t) * sn;
    }
    return pose;
  };
}

// The rear check uses a lens clear of the tail. Also works for panel
// vans, luggage racks and cars with no back window.
export function driverView(layout, frame, eye, at, yaw, pitch, back) {
  const p = layout.eye;
  if (back) eye.set(0, p.y, layout.rear - .056);
  else eye.set(p.x, p.y, p.z);
  const a = yaw + back, tilt = pitch * .66 + (back ? .104 : .105);
  at.set(Math.sin(a) * Math.cos(tilt), -Math.sin(tilt), Math.cos(a) * Math.cos(tilt)).multiplyScalar(40).add(eye);
  eye.applyMatrix4(frame);
  at.applyMatrix4(frame);
}
