// A rider can be thrown off either the player's bicycle or a borrowed
// two-wheeler. Keep the fall outside steering, suspension and stunt
// transforms so the controls work throughout the pickup.
import * as THREE from 'three/webgpu';
import { PEDALLED } from './cycle-transfer.js';
import { MOTO_SPECS } from './motorcycles.js';
import { HALF_BASE, RADIUS } from './player-bicycle.js';

const { lerp, smoothstep, degToRad } = THREE.MathUtils;

// Rest angles (roll, pitch) and clearance under the wheel line in
// metres, from the side profiles of the motorbikes. A pannier holding
// the tail up pitches the nose down. The fairing does the opposite.
const REST = {
  cruiser: [77, -5, .223],
  scooter: [79, 2, .16],
  sportbike: [78, -2, .121],
  superbike: [78, -3, .14],
  touring: [81, 5, .328],
  adventure: [73, 9, .177],
};

// A pedal at the bottom of its stroke props the frame higher than
// one at the top. Roll until the bar end and the pedal share the load.
function pedalRest(frame, phase, side, bmx) {
  const end = bmx ? .37 : frame.gripHalf + .06;
  // The rear stunt peg supports a BMX when its pedal is high.
  const y = Math.min(bmx ? .235 : Infinity, frame.bracket.y - .012 - side * Math.cos(phase) * frame.crankLength);
  const angle = Math.max(Math.atan2(frame.bars.y, end - .016),
    Math.atan2(frame.bars.y - y, end - .14));
  return [angle * 180 / Math.PI, 0, Math.max(.016, .14 * Math.sin(angle) - y * Math.cos(angle))];
}

export function dropBike(cm, bike, speed, hx, hz) {
  const kind = bike.bike && cm.carLook.kind;
  const frame = bike.bikeFrame || PEDALLED[kind];
  if (!frame && !REST[kind]) return; // Standing scooter, hoverboard.
  const { heading, position: p } = bike;
  const sn = Math.sin(heading), cs = Math.cos(heading);
  const body = bike.chassisPivot || bike.leanPivot;
  const lean = body.rotation.z;
  const shove = hx * cs - hz * sn;
  let side = Math.abs(shove) > .3 ? -Math.sign(shove) : Math.abs(lean) > .035 ? -Math.sign(lean) : 1;
  // The riding collider can stop short of the tyre (particularly the
  // regular cycle's round collider). Settle the empty bike just clear
  // of the wall without pushing its other end through another wall.
  const end = (kind ? MOTO_SPECS[kind].zFront : HALF_BASE + RADIUS) + (frame ? .02 : .07);
  const solid = (x, z) => cm.solidAt(p.x + cs * x + sn * z, p.y + .35, p.z - sn * x + cs * z);
  for (let i = 0; i < 8 && solid(0, end) && !solid(0, -end - .04); i++) {
    p.x -= sn * .04;
    p.z -= cs * .04;
  }
  // At an oblique impact the bars can meet the wall even where the
  // saddle has plenty of room. Check the front, middle and rear.
  const reach = frame ? 1.12 : 1.48;
  const blocked = d => solid(d * reach, .94 * end) || solid(d * reach, 0) || solid(d * reach, -.94 * end);
  if (blocked(side) && !blocked(-side)) side = -side;
  const [roll, pitch, rise] = frame ? pedalRest(frame, bike.pedalPhase, side, bike.bmx)
    : kind === 'cruiser' && side < 0 ? [77, -3.5, .23] : REST[kind];
  const pivot = bike.fall?.pivot || new THREE.Group();
  if (!pivot.parent) {
    bike.mesh.add(pivot);
    pivot.add(body);
  }
  bike.fall = {
    pivot, side, frame, roll: degToRad(roll), pitch: degToRad(pitch), rise,
    start: pivot.rotation.z + lean, time: 0, duration: Math.max(.32, .57 - speed * .009),
    bounce: frame ? .105 : .058, lift: 0, amount: 0
  };
}

export function standBike(bike) {
  if (!bike.fall) return;
  const { pivot } = bike.fall;
  bike.mesh.add(bike.chassisPivot || bike.leanPivot);
  pivot.removeFromParent();
  const shadow = bike.bikeShadow || bike.contactShadow;
  shadow.scale.x = 1;
  shadow.position.x = 0;
  bike.fall = null;
}

export function updateBikeFall(bike, riding, dt) {
  const f = bike.fall;
  const { pivot, side } = f;
  if (riding) {
    // Picking it up takes a beat at rest. Accelerating brings it up
    // promptly, with no input delay. A mode swap can interrupt a fall.
    if (!f.lift) f.from = f.amount;
    f.lift += dt * (1.05 + Math.min(3.8, Math.abs(bike.speed) * 1.55));
    if (f.lift >= 1 || bike.airborne) return standBike(bike);
    f.amount = f.from * (1 - smoothstep(f.lift, .055, .61));
  } else {
    if (f.lift) return standBike(bike);
    if (f.time >= 1.5) return;
    f.time = Math.min(1.5, f.time + dt / f.duration);
    if (f.time < 1) f.amount = f.time * (.22 + .78 * f.time);
    else {
      const t = 2 * (f.time - 1);
      f.amount = 1 - f.bounce * Math.sin(Math.PI * t) * (1 - t);
    }
  }
  const a = f.amount;
  pivot.rotation.set(f.pitch * a ** 3, 0, -side * f.roll * a + f.start * (1 - Math.min(1, 2 * f.time)) * (1 - f.lift));
  pivot.position.y = f.rise * a ** 3 + .17 * a * a * (1 - a);
  const shadow = bike.bikeShadow || bike.contactShadow;
  const flat = smoothstep(a, .15, 1);
  shadow.position.x = side * .4 * flat;
  shadow.scale.x = 1 + (bike.bikeShadow ? .85 : 3.35) * flat;
}

// Use the same world-space limb targets as a rack checkout. Stand on
// the fallen side, lift by the high grip and saddle, then step across.
const up = new THREE.Vector3(0, 1, 0);
const aim = new THREE.Vector3(), turn = new THREE.Quaternion();
function liftTargets() {
  const pair = () => [new THREE.Vector3(), new THREE.Vector3()];
  return {
    body: new THREE.Quaternion(), hip: new THREE.Vector3(),
    hands: pair(), knees: pair(), ankles: pair(),
    feet: [new THREE.Quaternion(), new THREE.Quaternion()],
    hold: [0, 0], on: [0, 0], fitHelmet() {}
  };
}

export function liftPose(bike, rig) {
  const f = bike.fall;
  if (!f?.lift) return null;
  const { side, frame, lift: t } = f;
  const pose = f.pose ??= liftTargets();
  const base = bike.mesh, root = bike.chassisPivot || bike.leanPivot;
  root.updateWorldMatrix(true, false);
  const seatY = frame ? frame.seat.y : bike.riderPose.hip[1];
  const seatZ = frame ? frame.seat.z : bike.riderPose.hip[2];
  const step = (a, b) => smoothstep(t, a, b);
  const rise = step(.04, .61), cross = step(.55, .96), sit = step(.58, 1);
  const arc = Math.sin(Math.PI * cross);
  const x = .365 + .87 * (1 - rise);
  pose.hip.set(side * x, .685 + .25 * rise + .11 * arc, seatZ + .078).applyMatrix4(base.matrixWorld);
  aim.set(0, seatY + (frame ? .055 * rig.s : .06), seatZ + (frame ? .03 : .02)).applyMatrix4(root.matrixWorld);
  pose.hip.lerp(aim, sit);
  pose.body.setFromAxisAngle(up, -side * 1.13 * (1 - cross))
    .premultiply(base.quaternion).slerp(root.getWorldQuaternion(turn), sit);
  pose.pitch = .8 - .55 * rise + .28 * arc;
  pose.seated = step(.76, 1);
  for (let i = 0; i < 2; i++) {
    const k = i ? -1 : 1, near = k === side;
    pose.hold[i] = near ? step(.36, .68) : 1;
    pose.hands[i].set(0, seatY + .02, seatZ).applyMatrix4(root.matrixWorld);
    pose.on[i] = near ? step(.58, .785) : step(.855, .995);
    const across = near ? .43 : .43 * Math.cos(Math.PI * cross);
    pose.ankles[i].set(side * (across + x - .365), .082 + (near ? 0 : 1.015 * arc),
      seatZ + (near ? .182 : -.156 - .53 * arc)).applyMatrix4(base.matrixWorld);
    pose.knees[i].set(k * .15, 0, 1);
    if (!near) pose.knees[i].set(side * 1.53 * Math.cos(Math.PI * cross) * arc, .55 * arc, 1 - 1.35 * arc);
    pose.knees[i].applyQuaternion(pose.body);
    pose.feet[i].copy(pose.body);
  }
  return pose;
}
