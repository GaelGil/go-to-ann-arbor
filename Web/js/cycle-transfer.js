// A rack checkout keeps normal controls. Only the render pose passes
// from the stand to the centre of the clear lane. The car controller
// owns the ride from the first frame, even on a quick getaway.
import * as THREE from 'three/webgpu';
import { groundHeight } from './terrain.js';
import { blockLift } from './wheel-support.js';

// The frames of the pedalled two-wheelers taken from the bike lane (motorcycles.js's bicycle and e-bike): saddle, bars,
// bottom bracket and crank, in the bike's own space (+Z forward), for the rider's pedalling (PersonRig.ride)
export const PEDALLED = {
  // Standing height over the low saddle. The rider bends at the knees to load and catch a hop.
  bmx: { seat: new THREE.Vector3(0, .864, -.156), bars: new THREE.Vector3(0, .907, .3195), gripHalf: .29, sweep: -.175,
    bracket: new THREE.Vector3(0, .29, -.072), crankLength: .161 },
  bicycle: { seat: new THREE.Vector3(0, 0.97, -0.22), bars: new THREE.Vector3(0, 0.98, 1.04 / 2 - 0.22), gripHalf: 0.22, bracket: new THREE.Vector3(0, 0.3, 0.02), crankLength: 0.16 },
  ebike: { seat: new THREE.Vector3(0, 0.97, -0.24), bars: new THREE.Vector3(0, 1.05, 1.12 / 2 - .33), gripHalf: .24, sweep: -.3, bracket: new THREE.Vector3(0, 0.3, 0.02), crankLength: 0.16 }
};

const { lerp, smoothstep } = THREE.MathUtils;
const V = () => new THREE.Vector3();
const up = new THREE.Vector3(0, 1, 0);
const angle = a => Math.atan2(Math.sin(a), Math.cos(a));

function floor(cm, x, z) {
  return groundHeight(x, z) + blockLift(x, z, cm.paved) + (cm.bikeRacks?.dockLift(x, z) || 0);
}

export function startPickup(cm, s) {
  const { car: c, person: p } = cm.entities;
  if (!p.rig || !c.cranks || s.fly || s.rest || p.jumping || p.swimming || !Number.isFinite(s.y) ||
      globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return null;
  const h = c.heading, sn = Math.sin(h), cs = Math.cos(h);
  const spin = Math.cos(h - s.yaw) < 0;
  const a = p.position.x - s.x, b = p.position.z - s.z;
  const along = a * sn + b * cs;
  // Back a bike towards a player standing behind it. Pull hire bikes
  // out of the dock and clear the next row before swinging the nose.
  const pull = spin ? 1.38 : along < -.2 ? -1.12 : 1.12;
  const x = c.position.x + sn * pull, z = c.position.z + cs * pull;
  if (!cm.bikeClear(c.position.x, c.position.z, h, s.kind, pull) ||
      !cm.bikeClear(x, z, h, s.kind, 0, spin ? 1.58 : .33)) return null;
  const px = p.position.x - x, pz = p.position.z - z;
  const startX = px * cs - pz * sn, startZ = px * sn + pz * cs;
  const side = Math.abs(startX) > .07 ? Math.sign(startX) : 1;
  const yaw = angle(p.heading - h);
  const anchor = (u, v, dst = V()) => dst.set(x + cs * u + sn * v, 0, z - sn * u + cs * v);
  const feet = [];
  // Each footprint stays in street space during the weight transfer.
  for (const k of [1, -1]) {
    const near = k === side;
    const first = anchor(startX + k * .112 * Math.cos(yaw), startZ - k * .112 * Math.sin(yaw));
    const steps = [[0, 0, first, yaw]];
    if (spin) {
      steps.push([near ? .03 : .17, near ? .22 : .35, anchor(side * (near ? .553 : .367), near ? -.35 : -.15), -side * 1.97]);
      steps.push([near ? .29 : .41, near ? .43 : .533, anchor(side * (near ? .69 : .525), near ? .082 : -.065), -side * 1.25]);
    } else if (Math.abs(startZ) > .81) {
      steps.push([near ? .015 : .14, near ? .181 : .26, anchor(side * (near ? .47 : .245), startZ * (near ? .63 : .35)), -.35 * side]);
    }
    const end = spin ? .619 : .406;
    let start = near ? .01 : .09, land = near ? .154 : .237;
    if (spin) { start = near ? .454 : .522; land = end; }
    else if (steps.length > 1) { start = near ? .196 : .28; land = end; }
    steps.push([start, land, anchor(side * (near ? .38 : .234), near ? -.165 : -.306), -side * .19]);
    for (const step of steps) step[2].y = floor(cm, step[2].x, step[2].z) + .08 * p.rig.s;
    feet.push(steps);
  }
  const turns = (spin ? -1 : 1) * ((x - s.x) * sn + (z - s.z) * cs) / c.wheelRadius;
  c.wheelSpin += turns;
  c.position.set(x, cm.getGroundHeight(x, z, 'car'), z);
  c.prevX = x; c.prevZ = z;
  const startY = p.position.y - c.position.y;
  c.pedalPhase = side > 0 ? .4 : Math.PI + .4;
  return {
    t: 0, side, turns, pullSign: Math.sign(pull), h, sn, cs, yaw, spin, anchor, feet, startX, startY, startZ, slot: s, chassis: c.chassisPivot,
    pose: { fitHelmet, side, helmet: V(), hip: V(), body: new THREE.Quaternion(), hands: [V(), V()], ankles: [V(), V()],
      feet: [new THREE.Quaternion(), new THREE.Quaternion()], knees: [V(), V()], hold: [0, 0], on: [0, 0] }
  };
}

function footAt(m, i) {
  const { pose, t, h } = m, ankle = pose.ankles[i], steps = m.feet[i];
  ankle.copy(steps[0][2]);
  let turn = steps[0][3];
  for (let j = 1; j < steps.length; j++) {
    const [a, b, stop, next] = steps[j];
    if (t < a) break;
    const f = smoothstep(t, a, b);
    ankle.lerp(stop, f);
    const swing = Math.sin(f * Math.PI);
    ankle.y += .081 * swing;
    if (j === 1) {
      const clear = m.spin ? .149 : m.pullSign > 0 ? .351 : -.185;
      ankle.x += m.sn * clear * swing;
      ankle.z += m.cs * clear * swing;
    }
    turn += angle(next - turn) * f;
  }
  pose.feet[i].setFromAxisAngle(up, h + turn);
}

const bike = V(), aim = V(), stand = V(), hand = V();

// Pose the visible frame only. The front wheel lifts a little while
// the rider swings the nose around, then the rear tyre takes the load.
function rollBike(cm, m, c) {
  const { t, spin, side, slot: s } = m;
  const pull = smoothstep(t, spin ? .15 : .178, spin ? .512 : .505);
  const turn = spin ? smoothstep(t, .36, .671) : 1;
  const pivot = Math.sin(turn * Math.PI);
  const yaw = c.heading - side * Math.PI * (1 - turn);
  const sn = Math.sin(yaw), cs = Math.cos(yaw), root = c.mesh;
  bike.copy(root.position);
  root.position.lerpVectors(s, bike, pull);
  for (const w of c.wheels) {
    w.tire.rotation.x = c.wheelSpin + (w.isFront ? 0 : .55) - m.turns * (1 - pull);
  }
  // Take the rear wheel past the feet before setting the front down.
  const sweep = spin ? .676 * smoothstep(t, .411, .536) * (1 - smoothstep(t, .536, .641)) : 0;
  root.position.x -= side * m.cs * sweep;
  root.position.z += side * m.sn * sweep;
  if (pull < 1 || turn < 1) {
    const half = c.wheels[0].steerPivot.position.z;
    const f = floor(cm, root.position.x + sn * half, root.position.z + cs * half);
    const b = floor(cm, root.position.x - sn * half, root.position.z - cs * half);
    const nose = pivot * .11;
    root.position.y = (f + b + nose) * .5;
    root.rotation.set(Math.atan2(b - f - nose, half * 2), yaw, 0, 'YXZ');
  }
  root.rotation.z += lerp(s.lean, 0, smoothstep(t, .02, .22)) -
    side * (.084 * pivot + .108 * Math.sin(Math.PI * smoothstep(t, spin ? .638 : .37, .96)));
  root.updateMatrixWorld(true);
}

// The ground foot limits how far the pelvis can rise. Use the same
// hip spacing and two-link reach as the riding rig.
function plant(pose, i, side, scale) {
  const a = pose.ankles[i];
  aim.set(side * .09, -.04 * Math.cos(pose.pitch), -.04 * Math.sin(pose.pitch))
    .multiplyScalar(scale).applyQuaternion(pose.body);
  const dx = a.x - pose.hip.x - aim.x, dz = a.z - pose.hip.z - aim.z;
  const limit = a.y - aim.y + Math.sqrt(Math.max(.38, (.831 * scale) ** 2 - dx * dx - dz * dz));
  pose.hip.y = Math.min(pose.hip.y, limit);
}

export function mountPose(cm, m, dt, frame) {
  const { car: c, person: p } = cm.entities;
  const hurry = cm.keys.forward || cm.keys.backward || cm.keys.up;
  m.t += dt * (hurry ? 2.6 : m.spin ? .51 : .68);
  const { t, spin, pose, side, h } = m;
  if (m.chassis !== c.chassisPivot || t >= 1 || p.fallen || p.onBus || c.airborne || c.tumble ||
      Math.abs(c.speed) > 3.6 || Math.hypot(c.position.x - m.slot.x, c.position.z - m.slot.z) > 3.5) return null;
  rollBike(cm, m, c);
  const step = (a, b) => smoothstep(t, a, b);
  const rise = spin ? .613 : .418;
  const cross = step(rise, .94);
  const sit = step(m.slot.kind === 'ebike' ? .706 : rise, .953);
  const approach = step(0, spin ? .407 : .229);
  const turn = spin ? step(.413, .662) : 1;
  const lateral = .362 + .155 * Math.sin(Math.PI * step(.264, .626));
  const x = lerp(m.startX, side * lerp(lateral, .357, turn), approach);
  const leanIn = Math.sin(Math.PI * step(.01, .36));
  const front = m.pullSign > 0 && !spin;
  const z = lerp(m.startZ, lerp(-.063, -.162, turn), approach)
    + (front ? .172 : spin ? -.058 : .188) * leanIn;
  const entry = spin ? -side * 2.18 : -side * .48;
  const facing = front ? step(.075, .398) : approach;
  const yaw = (entry + angle(m.yaw - entry) * (1 - facing)) * (1 - cross)
    + (spin ? side * 1.70 * turn * (1 - cross) : 0);
  const s = p.rig.s, top = frame.seat;
  m.anchor(x, z, stand);
  stand.y = floor(cm, stand.x, stand.z) + s * (.955 - .062 * Math.sin(Math.PI * approach));
  aim.set(0, top.y + .055 * s, top.z + .03).applyMatrix4(c.chassisPivot.matrixWorld);
  pose.hip.lerpVectors(stand, aim, sit);
  const arc = Math.sin(Math.PI * cross);
  const low = m.slot.kind === 'ebike';
  if (low) pose.hip.addScaledVector(aim.set(m.sn, 0, m.cs), .091 * Math.sin(Math.PI * step(rise, .970)));
  pose.hip.y += .102 * arc + (low ? .074 * Math.sin(Math.PI * step(.729, .98)) : 0);
  pose.body.setFromAxisAngle(up, h + yaw).slerp(c.chassisPivot.getWorldQuaternion(tmp), sit);
  pose.pitch = .035 + .32 * step(.015, .22) + .35 * leanIn + (spin ? .327 * Math.sin(Math.PI * step(.367, .57)) : 0) + (low ? .06 : .285) * arc;
  pose.seated = step(.827, 1);
  const sn = Math.sin(h + yaw), cs = Math.cos(h + yaw);
  for (let i = 0; i < 2; ++i) {
    const k = i ? -1 : 1, near = k === side;
    footAt(m, i);
    pose.knees[i].set(k * .08, 0, 1);
    // Push off the low pedal to swing across the diamond frame.
    // On a step-through bike, stand in the opening and sit back.
    pose.on[i] = near ? (low ? step(.68, .863) : step(rise - .039, rise + .096)) : step(rise + (.94 - rise) * .608, .97);
    if (!near && cross > 0) {
      if (low) {
        aim.set(side * .302 * Math.cos(Math.PI * cross), .08 + .71 * Math.min(1, 1.083 * arc),
          -.28 + .267 * arc);
        pose.knees[i].set(side * (-.22 - 1.91 * cross) * arc, .633 * arc, 1);
      } else {
        aim.set(side * .43 * Math.cos(Math.PI * cross), .085 + .823 * arc, -.312 - .586 * arc);
        pose.knees[i].set(side * 1.5 * Math.cos(Math.PI * cross) * arc, .528 * arc, 1 - 1.35 * arc);
      }
      const lift = step(rise, rise + .087);
      aim.applyMatrix4(c.chassisPivot.matrixWorld);
      pose.ankles[i].lerp(aim, lift);
      tmp.setFromAxisAngle(axis, (low ? -.08 : .533) * arc).premultiply(pose.body);
      pose.feet[i].slerp(tmp, lift);
    }
    pose.knees[i].applyQuaternion(pose.body);

    const weight = near ? pose.on[i] : step(rise, rise + .064);
    if (weight < 1) {
      const y = pose.hip.y;
      plant(pose, i, k, s);
      pose.hip.y = lerp(pose.hip.y, y, weight);
    }
  }
  // One hand carries the helmet, the other guides the saddle.
  const i = side > 0 ? 1 : 0;
  const handOn = step(.006, .146);
  const rack = low ? Math.sin(Math.PI * step(.476, .612)) : 0;
  if (front) hand.set(-side * frame.gripHalf, frame.bars.y, frame.bars.z);
  else hand.set(-side * .052, top.y + .032 - rack * .16, top.z - .078 - rack * .28);
  hand.applyMatrix4(c.chassisPivot.matrixWorld);
  pose.hands[i].copy(pose.hip);
  pose.hands[i].x += -side * .252 * cs + .065 * sn;
  pose.hands[i].z += side * .252 * sn + .065 * cs;
  pose.hands[i].y -= .104;
  pose.hands[i].lerp(hand, handOn);
  pose.hold[i] = step(spin ? .47 : .305, rise + .061);
  pose.hold[1 - i] = step(spin ? .414 : .375, rise + .158);
  pose.t = t;
  return pose;
}

// Solve after the neck. This keeps the rim and the hand together as
// the rider steps around the frame and nods to pull on the helmet.
function fitHelmet(rig) {
  const { side, t, helmet } = this;
  const up = smoothstep(t, .006, .263), over = smoothstep(t, .148, .296);
  const down = smoothstep(t, .28, .369);
  helmet.set(side * (.301 - .301 * over), -.751 + .936 * up - .185 * down, -.065 * (1 - up) + .097 * Math.sin(Math.PI * up))
    .multiplyScalar(rig.s).applyQuaternion(rig.headQuaternion).add(rig.headPosition);
  const i = side > 0 ? 0 : 1;
  this.hands[i].set(side * (.118 + .148 * this.hold[i]), .148, .012)
    .multiplyScalar(rig.s).applyQuaternion(rig.headQuaternion).add(helmet);
}

const tmp = new THREE.Quaternion(), axis = new THREE.Vector3(1, 0, 0);
