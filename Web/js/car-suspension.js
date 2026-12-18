// The chassis rotates around its suspension. This impulse must not feed
// back into the velocity of the car, its tyres or the falling tree.
const clamp = (v, limit) => Math.max(-limit, Math.min(limit, v));

export function treeStrike(car, tree, sin, cos, nx, nz, speed, keep = 0) {
  // For a standing tree, speed is the change in normal velocity. For
  // one that falls, scale by how much energy went into the trunk.
  const kick = Math.min(11, speed * Math.sqrt(Math.max(0, 1 - keep * keep)));
  if (kick <= .5) return 0;
  const impulse = (kick - .5) / 10.5;
  const force = impulse * (1 + .36 * (1 - impulse));
  const fore = -(sin * nx + cos * nz);
  const side = cos * nx - sin * nz;
  const offset = ((tree.x - car.position.x) * cos - (tree.z - car.position.z) * sin) / (car.boxW ?? .86);
  // Load the corner that struck first, then spring back. A glancing
  // contact at the side should roll the body more than it pitches.
  const twist = side - clamp(offset, 1) * .53 * Math.abs(fore);
  const lever = Math.min(1, 2.18 / (car.boxL ?? 2.18));
  car.pitchVel = clamp((car.pitchVel || 0) + fore * force * 1.98 * lever, 2.14);
  car.rollVel = clamp((car.rollVel || 0) + twist * force * 2.64, 2.9);
  car.heaveVel = clamp((car.heaveVel || 0) + force * 1.28, 1.4);
  car.treeJolt = Math.max(car.treeJolt || 0, force);
  return kick + Math.max(0, kick - 1.2) * .36;
}

// The same substeps as the tyre forces. After a hard trunk strike
// the compressed springs rebound quickly, then settle at their usual
// rates. Keep steering, braking and bike lean on the normal spring.
export function stepSuspension(c, targetPitch, targetRoll, pedal, step) {
  const shock = c.treeJolt || 0;
  if (shock) c.treeJolt = Math.max(0, shock - step * 1.75);
  const spring = 68 + 339 * shock;
  const damping = 11.2 - 6.6 * shock;
  const r = c.chassisPivot.rotation;
  c.pitchVel += ((targetPitch - r.x) * spring - c.pitchVel * damping) * step;
  // The bumper can be carried briefly by a leaning or fallen trunk.
  // Give it a stiffer, damped spring only while bearing on the wood.
  if (c.plateLift) {
    c.pitchVel -= ((r.x + c.platePitch) * 410 + c.pitchVel * 21) * step;
    c.heaveVel += ((c.plateLift - c.heaveY) * 530 - c.heaveVel * 22) * step;
  }
  c.rollVel += ((targetRoll - r.z) * (pedal ? 14 : spring) - c.rollVel * (pedal ? 7.5 : damping)) * step;
  r.x = clamp(r.x + c.pitchVel * step, .22);
  r.z = clamp(r.z + c.rollVel * step, pedal ? .34 : c.bike ? .85 : .26);
  c.heaveVel += (-c.heaveY * (85 + 360 * shock) - c.heaveVel * (12 - 6 * shock)) * step;
  c.heaveY = Math.max(-.08, Math.min(.14, c.heaveY + c.heaveVel * step));

  // The tyres stay on the road. Pitch, roll and heave all use the same
  // travel at the most compressed corner, where the outer tread can tuck
  // a little way inside the arch before the bump stop pushes back.
  const spec = c.bodySpec;
  if (!spec) return;
  const tilt = Math.abs(r.x) * spec.wheelZ + Math.abs(r.z) * (spec.wheelX + .24 * spec.wheelRadius);
  const travel = spec.archGap * 1.65;
  if (tilt - c.heaveY > travel) {
    const k = (travel + Math.max(0, c.heaveY)) / (tilt - Math.min(0, c.heaveY));
    r.x *= k;
    r.z *= k;
    if (c.heaveY < 0) c.heaveY *= k;
    if (r.x * c.pitchVel > 0) c.pitchVel *= -.18;
    if (r.z * c.rollVel > 0) c.rollVel *= -.18;
    if (c.heaveVel < 0) c.heaveVel *= -.18;
  }
}
