// Coordinates of a low-floor bus in the vehicle's frame. The driver
// sits on the left (+X), the two pairs of doors open to the right.
export const BUS_DOORS = [4.89, -1.54];
export const WHEEL = { x: .622, y: 1.244, z: 5.108, r: .237, sin: .526, cos: Math.sqrt(1 - .526 ** 2) };
export const DRIVER = { x: WHEEL.x, y: .588, z: 4.672 };
export const RIDER = { x: -.977, y: .421, z: 1.135 };

// A bus taken over by the player keeps its fleet number on the
// plate, body and instruments, even after they park and reboard.
export function fleetNumber(um, serial = 0) {
  return (um ? 8000 : 3000) + ((157 + serial * 29) % 1000);
}

// Move a hand with the wheel up to a comfortable reach. Once past
// that, let the rim feed through the fingers.
export function busDriver() {
  const root = { hip: [0, .473, -.023], shoulder: [0, .984, .04], foot: [.137, .065, .459],
    hand: [WHEEL.r, WHEEL.y - DRIVER.y, WHEEL.z - DRIVER.z], hands: [[], []], grip: [0, WHEEL.sin, WHEEL.cos] };
  return angle => {
    const a = Math.max(-.41, Math.min(.41, angle));
    for (let i = 0; i < 2; i++) {
      const t = (i ? Math.PI - .143 : .143) + a, d = Math.sin(t) * WHEEL.r;
      const h = root.hands[i];
      h[0] = Math.cos(t) * WHEEL.r;
      h[1] = root.hand[1] + d * WHEEL.sin;
      h[2] = root.hand[2] + d * WHEEL.cos;
    }
    root.grip[0] = -Math.sin(a);
    root.grip[1] = Math.cos(a) * WHEEL.sin;
    root.grip[2] = Math.cos(a) * WHEEL.cos;
    return root;
  };
}

// Keep the eye, steering rim and instrument binnacle in the same
// frame through turns, braking and changes of grade. A driver can
// still check the road behind even though the engine blocks the rear.
export function coachView(frame, rider, eye, at, yaw, pitch, back) {
  const seat = rider ? RIDER : DRIVER;
  if (!rider && back) eye.set(0, 2.61, -6.67);
  else eye.set(seat.x, seat.y + (rider ? 1.156 : 1.142), seat.z + (rider ? .032 : -.126));
  const a = yaw + back, tilt = pitch * .6 + (rider ? .039 : back ? .177 : .11);
  at.set(Math.sin(a) * Math.cos(tilt), -Math.sin(tilt), Math.cos(a) * Math.cos(tilt)).multiplyScalar(40).add(eye);
  eye.applyMatrix4(frame);
  at.applyMatrix4(frame);
}
