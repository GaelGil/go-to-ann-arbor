// The physics and controls switch immediately. For an ordinary stop,
// pose the same skinned driver from the wheel to a planted pair of feet.
// Running the motion backward gets back in, including a quick second F.
import * as THREE from 'three/webgpu';
import { doorLayout, openDoor } from './car-door.js';
import { driverView } from './cockpit-layout.js';

const { lerp, clamp, smoothstep } = THREE.MathUtils;

export function beginTransfer(cm, car, p, out, previous) {
  const cp = car.cockpit, at = car.position;
  if (cm.viewInside && globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return null;
  if (!cp?.panels || !p.rig || car.tumble || car.airborne || p.swimming || p.jumping ||
      Math.hypot(car.speed, car.vx || 0, car.vz || 0) > 1 || Math.abs(p.position.y - at.y) > .48) return null;
  if (previous?.cockpit === cp && previous.feet.distanceToSquared(p.position) < .15) {
    previous.out = out;
    return previous;
  }
  const sn = Math.sin(car.heading), cs = Math.cos(car.heading);
  const dx = p.position.x - at.x, dz = p.position.z - at.z;
  const x = dx * cs - dz * sn, z = dx * sn + dz * cs;
  const door = doorLayout(cp, Math.sign(x));
  // Exits at the end of a row and long-range vehicle shortcuts keep
  // the direct transfer. Never open through a wall or a parked car.
  if (Math.abs(x) < car.boxW + .18 || Math.abs(x) > car.boxW + 1.57 ||
      z < door.back - 1.01 || z > door.front + .28) return null;
  const angle = cm.doorClearance(car, door);
  if (!angle) return null;
  // The space beside a front wheel is exactly where the door is
  // about to open. Step back to its handle before pulling it out.
  const w = door.side * (car.boxW + .68), l = door.back - .137;
  const distance = Math.hypot(w - x, l - z);
  const latch = new THREE.Vector3(at.x + cs * w + sn * l, at.y, at.z - sn * w + cs * l);
  // A non-standard exit is the fallback in a tight space. There
  // might be no room to swing a door past the chosen standing spot.
  if (out && distance > .19) return null;
  const walk = !out && distance > .13 ? .09 + distance * .389 : 0;
  if (walk) {
    const stop = cm.carExit(car, latch);
    if (!stop || Math.abs(stop.y - at.y) > .48 || !cm.clearAccess(p.position, latch.x, stop.y, latch.z)) return null;
    latch.y = stop.y;
  }
  // Allow extra time to slide across from the other seat or to
  // reach the handle. The seated and standing endpoints stay 0, 1.
  const cross = door.side < 0 ? .365 : 0;
  const move = {
    cockpit: cp, door, angle, swing: openDoor(cp, door), out, t: out ? 0 : 1,
    latch, walk, cross, span: 1 + walk + cross, opened: false,
    feet: p.position.clone(), heading: p.heading, frame: new THREE.Object3D(),
    pose: { hip: [0, 0, 0], shoulder: [0, .505, 0], foot: [0, 0, 0],
      hands: [[], []], handAxes: [[], []], ankles: [[], []], knees: [[], []], footTurns: [0, 0], head: [0, 0] }
  };
  move.feet.y = cm.personFloor(p.position.x, p.position.z, true);
  return move;
}

export function advanceTransfer(cm, move, dt) {
  const { car, person } = cm.entities;
  const k = cm.keys;
  const hurry = k.forward || k.backward || k.up || k.boost;
  const pace = hurry ? 3.4 : .87 / move.span;
  move.t += dt * (move.out ? pace : -pace);
  const phase = move.t * move.span - move.cross;
  if (move.opened && (move.out ? phase >= .961 : phase <= .084)) {
    cm.onDoorShut?.(car.position);
    move.opened = false;
  }
  if (move.t >= 1 && move.out || move.t <= 0 && !move.out || car.cockpit !== move.cockpit ||
      car.airborne || car.tumble || Math.abs(car.speed) > 4 || person.fallen || person.onBus ||
      person.sitting || person.swing || person.chute || person.swimming || person.jumping ||
      car.position.distanceToSquared(move.feet) > 13) {
    move.swing(0);
    return null;
  }
  return move;
}

const local = new THREE.Vector3(), stop = new THREE.Vector3(), q = new THREE.Quaternion();
const up = new THREE.Vector3(0, 1, 0);

// Set a hand or ankle target in the yawed pelvis frame used by PersonRig.
function target(dst, x, y, z, sn, cs) {
  dst[0] = x * cs - z * sn;
  dst[1] = y;
  dst[2] = x * sn + z * cs;
}

export function poseTransfer(move, car, person) {
  const { door, cockpit: cp, frame, pose, cross, walk } = move;
  const { seat } = cp.layout;
  const { back, front, side } = door;
  const driver = cp.driver();
  const phase = move.t * move.span - cross;
  const t = clamp(phase, 0, 1);
  const shuffle = cross ? smoothstep(phase, -cross, 0) : 0;
  const liftOver = 4 * shuffle * (1 - shuffle);
  const seatX = seat.x * (1 - 2 * shuffle);
  const step = (a, b) => smoothstep(t, a, b);
  const swing = move.angle * step(.055, .338) * (1 - step(.766, .99));
  if (swing > .11) move.opened = true;
  move.swing(swing);
  const c = car.chassisPivot;
  c.updateWorldMatrix(true, false);
  if (move.out) {
    move.feet.x = person.position.x;
    move.feet.z = person.position.z;
    move.heading = person.heading;
  }
  c.worldToLocal(local.copy(move.feet));
  const approach = walk ? smoothstep(phase, .927, 1 + walk) : 1;
  if (walk) c.worldToLocal(stop.copy(move.latch));
  else stop.copy(local);
  const stand = step(.522, .822);
  const turn = step(.108, .371) * (1 - step(.583, .874));
  const delta = move.heading - car.heading;
  const heading = Math.atan2(Math.sin(delta), Math.cos(delta));
  const yaw = side * turn * 1.48 + lerp(-side * .7, heading, approach) * step(.68, .974) - .33 * liftOver;
  const sn = Math.sin(yaw), cs = Math.cos(yaw);
  // Pass below the header, just ahead of the B pillar. Transfer
  // weight to the outside leg before rising clear of the seat.
  const reach = step(.192, .64), rise = step(.28, .6);
  const outer = side * (car.boxW + .336);
  const doorway = clamp(seat.z + .098, back + .23, front - .73);
  const x = lerp(lerp(seatX, outer, reach), lerp(stop.x, local.x, approach), step(.61, .9));
  const seated = Math.max(seat.y, door.base + .124);
  const baseY = lerp(stop.y, local.y, approach) + .96 * person.rig.s - .06;
  // Dip early, while the crown passes under the curved roof rail.
  const duck = .035 * step(.086, .208) * (1 - step(.226, .36));
  const y = lerp(lerp(seat.y, seated, rise) - .049 * turn - duck + .027 * liftOver, baseY, stand);
  const z = lerp(lerp(seat.z - .124 * liftOver, doorway, step(.209, .405)), lerp(stop.z, local.z, approach), step(.464, .791));
  frame.position.set(x, y, z).applyMatrix4(c.matrixWorld);
  c.getWorldQuaternion(frame.quaternion);
  frame.quaternion.multiply(q.setFromAxisAngle(up, yaw));
  frame.quaternion.slerp(q.setFromAxisAngle(up, move.heading), smoothstep(phase, .85, 1 + walk));
  const bend = step(.08, .286) * (1 - step(.48, .789));
  pose.shoulder[2] = lerp(driver.shoulder[2], .024, step(.07, .25)) + .329 * bend + .321 * liftOver;
  pose.head[0] = side * (.57 * step(.02, .18) * (1 - step(.226, .566)) - .56 * step(.55, .73) * (1 - step(.85, .98)));
  const low = clamp((seat.y + .96 - cp.layout.top) * 8, 0, 1);
  pose.head[1] = .87 * step(.039, .226) * (1 - step(.365, .71)) + .16 * low * bend + .091 * stand + .928 * liftOver;
  pose.grip = driver.grip;
  pose.hand = driver.hand;
  const release = Math.max(step(.01, .17), smoothstep(shuffle, 0, .21));
  pose.open = lerp(driver.open, .76, release);
  pose.handRoll = lerp(driver.handRoll, -.14, release);

  // Alternate feet on the way to the latch. The one nearest the
  // start of the walk lands last, leaving a clear stance to pivot on.
  const stride = walk ? clamp((phase - .927) / (walk + .073), 0, 1) : 1;
  const middle = (heading - side * .7) * .5;
  const first = (local.x - stop.x) * Math.cos(middle) > (local.z - stop.z) * Math.sin(middle) ? 1 : -1;
  const weight = Math.sin(stride * 2 * Math.PI);
  const offset = Math.min(.16, .075 / (walk || 1)) * (1 - Math.cos(stride * 2 * Math.PI));
  for (let i = 0; i < 2; ++i) {
    const limb = i ? -1 : 1, outside = limb === side;
    const over = outside ? step(.14, .351) : step(.173, .445);
    const plant = outside ? step(.259, .556) : step(.398, .72);
    const settle = outside ? step(.697, .863) : step(.582, .804);
    const footX = seat.x * (1 - 2 * (outside ? smoothstep(shuffle, 0, .72) : smoothstep(shuffle, .28, 1)));
    const toeX = lerp(footX + limb * driver.foot[0], side * (car.boxW + (outside ? .171 : .311)), over);
    const toeY = lerp(seat.y + driver.foot[1] + .01, door.base + .13, over) + .155 * liftOver;
    const toeZ = lerp(seat.z + driver.foot[2] - .03, doorway + (outside ? -.237 : .2), over);
    const sole = lerp(0, lerp(-side * .7, heading, approach), step(.775, .978));
    const lead = limb * first;
    const shift = approach + lead * offset;
    const fx = lerp(lerp(toeX, outer + limb * .168, plant), lerp(stop.x, local.x, shift) + limb * .107 * Math.cos(sole), settle);
    const fz = lerp(lerp(toeZ, outside ? back - .306 : doorway + .009, plant), lerp(stop.z, local.z, shift) - limb * .107 * Math.sin(sole) + .021, settle);
    const fy = lerp(toeY, lerp(stop.y, local.y, shift) + .08 * person.rig.s, plant) +
      (outside ? .06 : .034) * Math.sin(settle * Math.PI) + .081 * Math.max(0, weight * lead);
    target(pose.ankles[i], fx - x, fy - y, fz - z, sn, cs);
    const turnFoot = outside ? side * 1.54 * over * (1 - settle) : side * .7 * over * (1 - settle);
    pose.footTurns[i] = turnFoot - yaw * (1 - settle);
    const ahead = outside ? yaw + side * 1.16 * over * (1 - plant) : yaw * step(.167, .472);
    const lift = (.6 + (outside ? 2.15 : -.2) * over) * (1 - plant);
    target(pose.knees[i], Math.sin(ahead), lift, Math.cos(ahead), sn, cs);

    // Near hand on the pull, opposite hand braced on the wheel,
    // then catch the trailing edge to shut it on the way out.
    const h = driver.hands[i];
    // Release the wheel one hand at a time. Across the passenger
    // seat let the near hand rest on the armrest, the other in the lap.
    const brace = outside ? smoothstep(shuffle, 0, .61) : smoothstep(shuffle, .21, .85);
    const belt = cp.panels.shape.cabin(cp.layout.eye.z).beltY;
    let hx = lerp(seat.x + h[0], outside ? side * (cp.layout.width - .114) : -seat.x + .146, brace);
    let hy = lerp(seat.y + h[1], outside ? belt - .186 : seat.y + .18, brace);
    let hz = lerp(seat.z + h[2], seat.z + (outside ? .117 : .249), brace) - .084 * liftOver;
    const grip = outside ? step(.012, .147) : step(.58, .73);
    // The endpoints of the inside pull are defined in cockpit-model.
    const deep = outside ? cp.layout.width - .118 - Math.abs(door.x) : .01;
    const length = outside ? front - cp.layout.eye.z - .281 : door.width - .048;
    hx = lerp(hx, door.x + side * (Math.sin(swing) * length + deep * Math.cos(swing)), grip);
    hy = lerp(hy, belt - (outside ? .204 : .063), grip);
    hz = lerp(hz, front - Math.cos(swing) * length + deep * Math.sin(swing), grip);
    target(pose.hands[i], hx - x, hy - y, hz - z, sn, cs);
    const free = outside ? step(.31, .63) : step(.34, .52) - step(.55, .72) + smoothstep(phase, .93, 1 + .37 * walk);
    const hand = pose.hands[i];
    hand[0] = lerp(hand[0], limb * .234, free);
    hand[1] = lerp(hand[1], -.112 + .233 * bend, free);
    hand[2] = lerp(hand[2], .075 + .214 * turn, free);
    const axis = pose.handAxes[i], a = driver.handAxes[i];
    axis[0] = lerp(a[0], .26 * limb, release);
    axis[1] = lerp(a[1], -.43 * limb, release);
    axis[2] = lerp(a[2], -.858 * limb, release);
  }
  person.rig.perch(frame, pose);
}

// Follow the driver's actual passage under the roof, keeping the
// horizon stable. Ease into the normal lens at either end so there
// is no cut from the steering wheel to the sidewalk.
export function transferView(move, car, person, eye, at, yaw, pitch) {
  const phase = move.t * move.span - move.cross;
  const seated = smoothstep(move.t, 0, .19 / move.span);
  const standing = smoothstep(phase, .897, 1 + move.walk);
  const delta = move.heading - car.heading;
  const through = smoothstep(phase, .044, .346) * (1 - smoothstep(phase, .4, .86));
  const turn = move.door.side * through * .56 + Math.atan2(Math.sin(delta), Math.cos(delta)) *
    smoothstep(phase, .38, .96 + move.walk);
  const a = car.heading + yaw + turn;
  const tilt = lerp(pitch * .66 + .105, -Math.atan((Math.sin(-pitch) * 18 + 1.5) / 40), standing) + through * .131;
  driverView(move.cockpit.layout, car.chassisPivot.matrixWorld, eye, at, yaw, pitch, 0);
  local.copy(person.rig.headPosition || eye);
  local.x += Math.sin(a) * .08;
  local.z += Math.cos(a) * .08;
  local.y += .098;
  stop.copy(move.feet);
  stop.x += .35 * Math.sin(move.heading);
  stop.z += .35 * Math.cos(move.heading);
  stop.y += 1.68;
  eye.lerp(local, seated).lerp(stop, standing);
  local.set(Math.sin(a) * Math.cos(tilt), -Math.sin(tilt), Math.cos(a) * Math.cos(tilt)).multiplyScalar(40).add(eye);
  at.lerp(local, seated);
}
