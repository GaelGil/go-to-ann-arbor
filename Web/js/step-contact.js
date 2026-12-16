// Extra foot placement for the player. Use the same treads as collision
// and only shorten the stride while walking along a flight.
export function stairSpeed(p, input, stairAt) {
  if (!p.rig) return input;
  const leaving = p.rig.stepLength > 0;
  p.rig.stepLength = 0;
  if (!stairAt || !input || p.jumping || p.launched || p.swimming) return input;
  const { x, y, z } = p.position;
  const sn = Math.sin(p.heading), cs = Math.cos(p.heading), sign = Math.sign(input);
  // See the first riser far enough ahead to slow down from a sprint.
  const reach = .82 + p.speed * p.speed / 24;
  // Wait for the trailing leg to clear the last riser before accelerating.
  for (let t = leaving ? -.32 : 0; t < reach; t += .32) {
    const f = stairAt(x + sign * sn * t, z + sign * cs * t, y);
    if (!f?.tread || f.riser < .08 || y > f.y0 + .25) continue;
    const along = Math.abs(f.ux * sn + f.uz * cs);
    if (along < .58) continue;
    // At a run the feet alternate between single and double steps.
    const stride = f.tread / along * (Math.abs(input) > 3.1 ? 1.65 : 1);
    if (t < 1.02) p.rig.stepLength = stride;
    const pace = stride * (sign < 0 ? 2.4 : 3.4);
    return sign * Math.min(Math.abs(input), Math.sqrt(pace * pace + 24 * Math.max(0, t - .84)));
  }
  return input;
}

// Choose a landing for the entire sole before the weight transfers.
export function fitStep(foot, s, floor, stairAt) {
  const sn = Math.sin(foot.tyaw), cs = Math.cos(foot.tyaw);
  const x = foot.tx, z = foot.tz;
  const stairs = stairAt?.(x + sn * .064 * s, z + cs * .064 * s, foot.ty);
  if (stairs?.tread > .14) {
    const { ux, uz, ox, oz, tread } = stairs;
    const d = (x - ox) * ux + (z - oz) * uz, along = sn * ux + cs * uz;
    // The stair direction points downhill. Leave clearance at the
    // riser, allowing the heel or toe to overhang the open edge.
    const middle = d + .064 * s * along;
    const near = Math.floor(middle / tread) * tread;
    // The lip of the porch can extend 3 cm over the first tread.
    const inset = Math.max(.218 * -along, .091 * along) * s + (near === 0 ? .045 : .01);
    const target = near + Math.max(inset, tread * .5 - .064 * s * along);
    const move = target - d;
    if (Math.abs(move) <= .198 * s && Math.abs(along) > .45) {
      foot.tx += ux * move;
      foot.tz += uz * move;
      foot.ty = floor(foot.tx + sn * .064 * s, foot.tz + cs * .064 * s);
      return;
    }
  }
  let lo = -.082 * s, hi = .211 * s;
  const back = floor(x + sn * lo, z + cs * lo), front = floor(x + sn * hi, z + cs * hi);
  const diff = front - back;
  if (Math.abs(diff) < .055 || Math.abs(diff) > .44) return;
  const level = (back + front) * .5;
  for (let i = 0; i < 5; i++) {
    const m = (lo + hi) * .5;
    if ((floor(x + sn * m, z + cs * m) > level) === (diff > 0)) hi = m;
    else lo = m;
  }
  // Put the whole shoe on the nearer side of the curb.
  const move = (lo + hi) * .5 > .065 * s ? lo - .214 * s : hi + .085 * s;
  foot.tx += sn * move;
  foot.tz += cs * move;
  foot.ty = floor(foot.tx, foot.tz);
}

// The ankle rotation includes the shin-follow adjustment. Transform
// heel, ball and bent toe into the world before finishing the leg IK.
export function soleLift(a, yaw, pitch, toe, s, floor) {
  const sn = Math.sin(yaw), cs = Math.cos(yaw);
  const c = Math.cos(pitch), d = Math.sin(pitch);
  const back = (-.078 * c - .08 * d) * s;
  const ball = (.135 * c - .06 * d) * s;
  const front = ball + (.073 * Math.cos(pitch + toe) - .015 * Math.sin(pitch + toe)) * s;
  const joint = (.06 * c + .135 * d) * s;
  const heelY = floor(a.x + sn * back, a.z + cs * back) + (.08 * c - .078 * d) * s;
  const ballY = floor(a.x + sn * ball, a.z + cs * ball) + joint + .02 * s;
  const toeY = floor(a.x + sn * front, a.z + cs * front) + joint
    + (.02 * Math.cos(pitch + toe) + .071 * Math.sin(pitch + toe)) * s;
  return Math.max(heelY, ballY, toeY) - a.y;
}
