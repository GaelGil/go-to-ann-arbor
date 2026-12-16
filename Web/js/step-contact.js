import { stadiumTread } from './stadium-shape.js';

const instep = [-.045, 0, .04, .09];
const row = { ux: 0, uz: 0, tread: 0, riser: 0 };

// Extra foot placement for the player. Use the same treads as collision
// and only shorten the stride while walking along a flight.
export function stairSpeed(p, input, stairAt) {
  if (!p.rig) return input;
  const leaving = p.rig.stepLength > 0;
  p.rig.stepLength = p.rig.stairGrade = 0;
  if (!stairAt || !input || p.jumping || p.launched || p.swimming) return input;
  const { x, y, z } = p.position;
  const sn = Math.sin(p.heading), cs = Math.cos(p.heading), sign = Math.sign(input);
  // See the first riser far enough ahead to slow down from a sprint.
  const reach = .82 + p.speed * p.speed / 24;
  let limit = Math.abs(input);
  // Wait for the trailing leg to clear the last riser before accelerating.
  for (let t = leaving ? -.32 : 0; t < reach; t += .32) {
    const tx = x + sign * sn * t, tz = z + sign * cs * t;
    const stands = stadiumTread(tx, tz, row) !== null;
    const f = stands ? row : stairAt(tx, tz, y);
    if (!f?.tread || f.riser < .08 || (!stands && y > f.y0 + .25)) continue;
    const downhill = (f.ux * sn + f.uz * cs) * sign;
    const along = Math.abs(downhill);
    if (along < (stands ? .04 : .58)) continue;
    // The stadium has broad, deep steps. Take one row per footfall,
    // naturally lengthening the stride when crossing the rows obliquely.
    // Short porch stairs can still be climbed two at a time.
    const stride = f.tread / along * (!stands && Math.abs(input) > 3.1 ? 1.65 : 1);
    if (t < 1.02) {
      p.rig.stepLength = stride;
      if (stands) p.rig.stairGrade = -Math.sign(downhill) * f.riser / stride;
    }
    const pace = stride * (sign < 0 ? 2.4 : stands ? 3.75 : 3.4);
    limit = Math.min(limit, Math.sqrt(pace * pace + 24 * Math.max(0, t - .84)));
    // The next section can be steeper around a corner. Start braking
    // before reaching it, even when already crossing another section.
    if (!stands) break;
  }
  return sign * limit;
}

// Choose a landing for the entire sole before the weight transfers.
export function fitStep(foot, s, floor, stairAt, grade = 0) {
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
  // A straightening leg shortens the reach of the heel on descent.
  // Land far enough past a riser to keep it off the previous row.
  const heel = grade < 0 ? .152 : .082;
  let lo = -heel * s, hi = .211 * s;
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
  const move = (lo + hi) * .5 > .065 * s ? lo - .214 * s : hi + (heel + .003) * s;
  foot.tx += sn * move;
  foot.tz += cs * move;
  foot.ty = floor(foot.tx, foot.tz);
}

// The ankle rotation includes the shin-follow adjustment. Transform
// heel, ball and bent toe into the world before finishing the leg IK.
export function soleLift(a, yaw, pitch, toe, s, floor, stairs = false) {
  const sn = Math.sin(yaw), cs = Math.cos(yaw);
  const c = Math.cos(pitch), d = Math.sin(pitch);
  // Leave two millimetres at a stair edge for rounding of the
  // world-space bone transforms in the float32 pose buffer.
  const back = ((stairs ? -.080 : -.078) * c - .08 * d) * s;
  const ball = (.135 * c - .06 * d) * s;
  const front = ball + (.073 * Math.cos(pitch + toe) - .015 * Math.sin(pitch + toe)) * s;
  const joint = (.06 * c + .135 * d) * s;
  const heelY = floor(a.x + sn * back, a.z + cs * back) + (.08 * c - .078 * d) * s;
  const ballY = floor(a.x + sn * ball, a.z + cs * ball) + joint + .02 * s;
  const toeY = floor(a.x + sn * front, a.z + cs * front) + joint
    + (.02 * Math.cos(pitch + toe) + .071 * Math.sin(pitch + toe)) * s;
  let height = Math.max(heelY, ballY, toeY);
  // A tilted sole can straddle a riser. Check the high side between
  // heel and ball where the instep would otherwise cut the stair lip.
  if (stairs && d > .06 && heelY > ballY) {
    for (const t of instep) {
      const u = (t * c - .08 * d) * s;
      height = Math.max(height, floor(a.x + sn * u, a.z + cs * u) + (.08 * c + t * d) * s);
    }
  }
  return height - a.y;
}
