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
    // Hinge beside the driver's seat. Grip distance measured along the lever.
    brake: { x: .101, y: hip + .182, z: seat.z + .038, grip: .165 },
    seat, wheel, eye: { x, y, z }, top, floor, low, pickup, electric, rear: spec.zRear,
    dashY: y - rise, dashZ: z + .646, width: c.beltX - .042
  };
}

// In units of a windscreen half-width. The blade describes a circle
// in this frame. Its tip must clear the sloping pillar for the entire
// stroke, including the curved corners of the driver's glass opening.
export const WIPER = { pivot: .805, tip: .778, park: .014 };
export function windscreenSweep(shape) {
  const { cowl, roofFront } = shape.spec.cabin;
  const width = shape.belt.cowl.x, span = cowl - roofFront;
  const base = .056 / span;
  const scale = (WIPER.tip + .008) / (1 - .071 / span - base);
  const taper = 1 - shape.rail.front.x / width;
  const slope = taper / scale;
  // At angle a the tip is at (pivot - tip*cos(a), tip*sin(a)).
  // Intersect with x + slope*y = 1 - taper*base, leaving seal clearance.
  const room = 1 - taper * base - .052 / width - WIPER.pivot;
  const stop = Math.min(1.61, Math.atan2(1, slope) + Math.asin(room / (WIPER.tip * Math.hypot(1, slope))));
  return { base, scale, stop };
}

const ease = t => t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
const contact = .68;
export const hornPressure = t => ease((t - .92) / .08);
export const leverAngle = t => .154 + .446 * ease((t - contact) / (1 - contact));

// The brakes respond immediately in the driving simulation. Even a tap
// finishes one short pull. Reapplying during the return reverses it.
export function brakeMotion() {
  let t = 0, pulling = false;
  return (active, held, dt) => {
    if (!active) {
      pulling = false;
      return t = 0;
    }
    if (held) pulling = true;
    if (pulling) {
      t = Math.min(1, t + dt / .405);
      if (t === 1) pulling = false;
    } else t = Math.max(0, t - dt / .365);
    return t;
  };
}

// The tire angle is a control input, not a motion the driver's wrists can follow
// directly. Map it to the driver's reach and follow it with a critically damped
// spring. Its closed form keeps a tap the same length at 30 and 120 fps.
export function steeringMotion() {
  let angle = 0, velocity = 0;
  return (active, steer, dt) => {
    if (!active) { velocity = 0; return angle = 0; }
    const target = -.5 * Math.tanh(2.75 * (steer || 0));
    const rate = Math.abs(target) < Math.abs(angle) ? 14 : 10;
    const delta = angle - target, slope = velocity + rate * delta;
    const decay = Math.exp(-rate * dt);
    angle = target + (delta + slope * dt) * decay;
    velocity = (velocity - rate * slope * dt) * decay;
    return angle;
  };
}

// Both grips travel with the rim in the steering column's plane, including its rake.
export function seatedDriver({ seat, wheel, floor, low, brake }) {
  const sn = Math.sin(wheel.tilt), cs = Math.cos(wheel.tilt);
  const pose = {
    hip: [0, 0, 0], shoulder: [0, .505, low ? -.092 : -.05],
    foot: [.113, floor - seat.y + .084, low ? .775 : .66], seatKnees: true,
    tilt: wheel.tilt, hand: [wheel.r, wheel.y - seat.y, wheel.z - seat.z], hands: [[], []], handAxes: [[], []], handRoll: -.42, grip: [0, -cs, -sn]
  };
  return (angle, pull = 0, horn = 0) => {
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
    pose.press = pose.openLeft = 0;
    if (horn > 0) {
      // Lift the left palm clear of the rim, then lay it on the centre pad.
      // The right hand is free to steer or pull the parking brake.
      const h = pose.hands[0], t = ease(horn), arc = 4 * t * (1 - t);
      const depth = .074 - .003 * hornPressure(horn);
      h[0] += (.016 - h[0]) * t;
      h[1] += (pose.hand[1] + .014 * cs + depth * sn - h[1]) * t + .028 * arc;
      h[2] += (pose.hand[2] + .014 * sn - depth * cs - h[2]) * t - .055 * arc;
      pose.openLeft = ease(horn / .55);
      pose.press = ease((horn - .06) / .72);
    }
    pose.reach = pose.open = 0;
    if (pull > 0) {
      const h = pose.hands[1], axis = pose.handAxes[1];
      const phase = pull / contact;
      const t = ease(phase), arc = t * (1 - t) * 4;
      const lift = leverAngle(pull), y = Math.sin(lift), z = Math.cos(lift);
      // Clear the rim towards the driver before reaching down. The
      // return arc always ends on the *current* steering tangent.
      h[0] += (brake.x - seat.x - h[0]) * t - .039 * arc;
      h[1] += (brake.y - seat.y + brake.grip * y - h[1]) * t + .038 * arc;
      h[2] += (brake.z - seat.z + brake.grip * z - h[2]) * t - .067 * arc;
      const turn = ease((phase - .16) / .76);
      axis[0] *= 1 - turn;
      axis[1] += (y - axis[1]) * turn;
      axis[2] += (z - axis[2]) * turn;
      const scale = 1 / Math.hypot(...axis);
      for (let j = 0; j < 3; j++) axis[j] *= scale;
      pose.reach = turn;
      pose.open = ease(phase / .33) * ease((1 - phase) / .28);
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
