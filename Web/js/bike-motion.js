// A loose bicycle tumbles about the middle of the frame. Mesh origins
// are at road level, so first move to the centre, and undo that only
// when writing the instance matrix. Angles below seat the down-side
// pedal, bar end and rear tyre (mudguard on an e-bike) on one plane.
// The cranks are staggered, so right and left falls differ.
import * as THREE from 'three/webgpu';
import { random } from '../lamp-game.js';

const CENTRE = .53;
const REST = {
  bicycle: [[-.1105, -1.413], [-.199, 1.5317]],
  ebike: [[-.0835, -1.3787], [-.1718, 1.4846]]
};
const v = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
const spin = new THREE.Quaternion(), target = new THREE.Quaternion();
const euler = new THREE.Euler(0, 0, 0, 'YXZ'), m = new THREE.Matrix4();

export function loosePose(matrix, s) {
  matrix.makeRotationFromQuaternion(s.fly?.q || s.rest);
  const t = matrix.elements;
  return matrix.setPosition(s.x - t[4] * CENTRE, s.y - t[5] * CENTRE, s.z - t[6] * CENTRE);
}

export function launch(s, vx, vy, vz) {
  const a = Math.hypot(vx, vz), q = s.rest || new THREE.Quaternion().setFromEuler(euler.set(s.pitch, s.yaw, s.lean));
  if (!s.rest) {
    v.set(0, CENTRE, 0).applyQuaternion(q);
    s.x += v.x; s.y += v.y; s.z += v.z;
  }
  const axis = new THREE.Vector3(vz + 1 - random() * 2, (random() - .5) * a, -vx + 1 - random() * 2);
  if (axis.lengthSq() < .001) axis.x = 1;
  s.fly = { x: s.x, y: s.y, z: s.z, vx, vy, vz, q, axis: axis.normalize(), w: Math.min(15, 3 + .6 * a),
    bounces: 0, time: 0, settle: 0, slope: new THREE.Vector3(), end: new THREE.Quaternion() };
  s.rest = null;
}

// Find the low point on the real tyres and fittings with the current
// rotation. Only airborne bikes pay for the scan, and only near ground.
function contact(f, floor, points) {
  const y = floor(f.x, f.z);
  if (!f.settle && f.y > y + 1.25) return -Infinity;
  const sx = floor(f.x + .5, f.z) - floor(f.x - .5, f.z);
  const sz = floor(f.x, f.z + .5) - floor(f.x, f.z - .5);
  const n = f.slope.set(-sx, 1, -sz);
  const e = m.makeRotationFromQuaternion(f.q).elements;
  const a = n.x * e[0] + e[1] + n.z * e[2], b = n.x * e[4] + e[5] + n.z * e[6], c = n.x * e[8] + e[9] + n.z * e[10];
  let low = Infinity;
  for (let i = 0; i < points.length; i += 3) low = Math.min(low, a * points[i] + b * points[i + 1] + c * points[i + 2]);
  return y + b * CENTRE - low + .002;
}

function lie(s, f) {
  // Choose the closer side. Keep the heading of the frame that
  // actually hit the pavement, even when the bike landed inverted.
  v.set(0, 0, 1).applyQuaternion(f.q);
  if (Math.hypot(v.x, v.z) > .2) s.yaw = Math.atan2(v.x, v.z);
  const right = v.set(1, 0, 0).applyQuaternion(f.q).dot(f.slope) > 0;
  const [pitch, roll] = REST[s.kind][+right];
  target.setFromEuler(euler.set(pitch, s.yaw, roll));
  f.end.setFromUnitVectors(up, f.slope.normalize()).multiply(target);
  f.settle = .001;
}

export function tumble(s, dt, points, floor, confine, sound) {
  const f = s.fly;
  const count = Math.ceil(dt * 100);
  for (let i = 0; i < count; i++) {
    const h = dt / count;
    if (f.settle) {
      f.settle += h;
      f.q.rotateTowards(f.end, h * 6.5);
      f.y = contact(f, floor, points);
      if (f.q.angleTo(f.end) > .001 && f.settle < .65) continue;
      s.rest = f.q;
      s.fly = null;
      break;
    }
    f.time += h;
    f.x += h * f.vx; f.z += h * f.vz;
    f.y += h * (f.vy - 4.9 * h);
    f.vy -= 9.8 * h;
    f.q.premultiply(spin.setFromAxisAngle(f.axis, h * f.w));
    confine?.(f);
    const g = contact(f, floor, points);
    if (f.y > g && f.time < 6) continue;
    if (!Number.isFinite(g)) continue;
    f.y = g;
    if (f.vy > 0) continue; // a rotating wheel can touch down on the way up
    if (f.vy < -1.55 && f.bounces < 3) {
      if (!f.bounces++) sound?.('thud', { x: f.x, y: f.y, z: f.z }, Math.min(.6, .15 - f.vy * .05));
      f.vy *= -.27;
      f.vx *= .61; f.vz *= .61; f.w *= .56;
    } else {
      f.vy = 0;
      const k = Math.exp(-h * 6);
      f.vx *= k; f.vz *= k; f.w *= k;
      if (Math.hypot(f.vx, f.vz) < .28 || f.time >= 6) lie(s, f);
    }
  }
  s.x = f.x; s.y = f.y; s.z = f.z;
}
