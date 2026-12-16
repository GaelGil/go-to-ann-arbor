// Starting places only. Once the rider pushes off, the ground
// underneath the runners and the player's steering decide the path.
function hill(id, name, x, z, degrees) {
  return { id: 'sled-' + id, name, x, z, heading: degrees * Math.PI / 180 };
}
export const SLED_HILLS = [
  hill('hunt', 'Hunt Park', -327, -1354, 54),
  hill('wurster', 'Wurster Park', -502, 776, 189),
  hill('sugarbush', 'Sugarbush Park', 4533, -3918, 48),
  hill('buhr', 'Buhr Park', 3222, 3459, 6),
  hill('vets', 'Veterans Memorial Park', -2496, -222, 204),
  hill('leslie', 'Leslie Park', 1882, -3316, 34),
  hill('huron', 'Huron Hills', 3966, 1114, 155)
];

export function newRun(hill) {
  return { hill, heading: hill.heading, speed: 0, slide: 0, steer: 0, brake: 0,
    tuck: 0, pitch: 0, roll: 0, started: false, pushAge: 0, air: false, vy: 0, hs: 0, flight: 0, y: null };
}

// Sample the front and rear of the runners and the two edges, so one
// small seam in the ground doesn't tip the rider. Local +Z is forward.
export function grade(run, pos, height) {
  const { x, z } = pos, s = Math.sin(run.heading), c = Math.cos(run.heading);
  const nose = height(x + s * .58, z + c * .58), tail = height(x - s * .58, z - c * .58);
  const left = height(x + c * .32, z - s * .32), right = height(x - c * .32, z + s * .32);
  run.pitch = Math.atan((tail - nose) / 1.16);
  run.roll = Math.atan((left - right) / .64);
  pos.y = Math.max((nose + tail) * .5, height(x, z));
}

export function slide(run, pos, keys, dt, height, collide, openSnow) {
  const push = keys.forward || 0, brake = keys.backward || 0;
  const turn = (keys.left || 0) - (keys.right || 0);
  if (!run.started) {
    if (push < .1 || brake > .1) return;
    run.started = true;
    run.speed = 3;
  }
  // Even at a low frame rate resolve contacts every few centimetres.
  const steps = Math.ceil(dt * 90);
  for (let i = 0; i < steps; i++) {
    const t = dt / steps;
    run.steer += (turn - run.steer) * (1 - Math.exp(-10 * t));
    run.pushAge = Math.min(.65, run.pushAge + t);
    run.tuck += (push - run.tuck) * (1 - Math.exp(-6 * t));
    // A runner carves a tighter arc at low speed. The rider can also
    // swing the nose round with their heels while stationary.
    const steer = run.steer * Math.min(1.55, 8 / Math.max(1, run.speed));
    // Off a bank or a crest: fly on the way it left the snow, the nose dipping
    // to the arc, until the snow comes up under the runners again.
    if (run.air) {
      const s = Math.sin(run.heading), c = Math.cos(run.heading);
      run.flight += t;
      run.vy -= 9.81 * t;
      pos.x += s * run.hs * t;
      pos.z += c * run.hs * t;
      pos.y += run.vy * t;
      run.pitch += (Math.atan2(-run.vy, run.hs) * .7 - run.pitch) * (1 - Math.exp(-4 * t));
      run.roll *= Math.exp(-3 * t);
      if (collide && run.hs > 0) collide(run, pos);
      const ground = height(pos.x, pos.z);
      if (pos.y > ground) continue;
      const vy = run.vy;
      grade(run, pos, height);
      const p = run.pitch;
      run.land = Math.max(0, -(run.hs * Math.sin(p) + vy * Math.cos(p)));
      run.speed = Math.max(0, (run.hs * Math.cos(p) - vy * Math.sin(p)) * (run.land > 6 ? .8 : .94));
      run.air = false;
      run.vy = 0;
      run.y = pos.y;
      continue;
    }
    run.heading += steer * t;
    const s = Math.sin(run.heading), c = Math.cos(run.heading);
    const speed = run.speed;
    // Push off with the boots only at walking speed. Tucking low
    // reduces wind resistance. Gravity supplies all the downhill speed.
    // Drag the boots approaching a plowed street or open water. Use
    // stopping distance so a slow rider can turn back along the bank.
    const reach = 1.25 + speed * speed / 9;
    const edge = openSnow && !openSnow(pos.x + s * reach, pos.z + c * reach);
    const stop = edge ? 1 : brake;
    run.brake += (stop - run.brake) * (1 - Math.exp(-14 * t));
    const pushOff = push * (1 - stop) * Math.max(0, 1 - speed / 3.6) * 5;
    const drag = .2 + speed * speed * (.0046 - .0018 * run.tuck) + Math.abs(steer) * speed * .094;
    const resistance = drag + run.brake * 6.8;
    run.speed = Math.max(0, speed + (12.75 * Math.sin(run.pitch) + pushOff - resistance) * t);
    // Friction across the runners is much higher than along them.
    // Keep some sideways momentum after a hard turn.
    run.slide += (-9.81 * Math.sin(run.roll) - steer * speed - run.slide * 7) * t;
    run.slide = Math.max(-run.speed * .5, Math.min(run.speed * .5, run.slide));
    const forward = run.speed * Math.cos(run.pitch);
    pos.x += (s * forward + c * run.slide) * t;
    pos.z += (c * forward - s * run.slide) * t;
    if (collide && run.speed > 0) collide(run, pos);
    const pitch = run.pitch, lastY = run.y ?? pos.y;
    grade(run, pos, height);
    // The snow falling away faster than the sled can drop (a bank's lip, a
    // sharp crest) leaves it in the air, carrying on up or down as it was.
    const vy = run.vy, fly = lastY + vy * t - 4.9 * t * t;
    if (run.speed > 3 && pos.y < fly - .03) {
      run.air = true;
      run.flight = 0;
      run.hs = forward;
      run.vy = vy - 9.81 * t;
      run.pitch = pitch;
      pos.y = fly;
    } else run.vy = run.y == null ? 0 : (pos.y - lastY) / t;
    run.y = pos.y;
  }
}
