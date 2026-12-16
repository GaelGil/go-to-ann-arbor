// A wheelie bin or transformer can land on a different side each time. Its pivot
// stays in the middle of the body even on a second hit. Work in the
// original mesh frame so this fits the narrower paper bags as well.
import * as THREE from 'three/webgpu';

const axis = new THREE.Vector3(), down = new THREE.Vector3(), chosen = new THREE.Vector3();
const turn = new THREE.Quaternion(), body = new THREE.Matrix4();

export function cartRest(item) {
  const base = new THREE.Matrix4().fromArray(item.base);
  const centre = item.height / 2;
  // Only inspect the mesh while rolling on the road. Its 3D support
  // in a direction is the farthest vertex projected along it.
  const p = item.parts[0].geometry.attributes.position;
  const local = new THREE.Vector3(0, centre, 0).applyMatrix4(base);
  function height(q, dx, dz) {
    const e = body.makeRotationFromQuaternion(q).multiply(base).elements;
    const a = dx * e[0] - e[1] + dz * e[2];
    const b = dx * e[4] - e[5] + dz * e[6];
    const c = dx * e[8] - e[9] + dz * e[10];
    let h = 0;
    for (let i = 0; i < p.count; i++) h = Math.max(h, a * p.getX(i) + b * (p.getY(i) - centre) + c * p.getZ(i));
    return h;
  }
  function settle(q, dx, dz, dt) {
    down.set(dx, -1, dz).normalize();
    body.makeRotationFromQuaternion(q).multiply(base);
    let best = -1;
    // Turn the closest side onto the slope. The front's pickup bar
    // and lid are proud of the feet, the rear rests on handle and tyres.
    const sides = item.kind === 'transformer' ? 10 : 4;
    for (let k = 0; k < sides; k++) {
      if (sides === 10) {
        const a = (k + .5) * 2 * Math.PI / sides;
        axis.set(Math.sin(a), 0, Math.cos(a));
      } else if (k < 2) axis.set(k ? -1 : 1, 0, 0);
      else axis.set(0, item.r < .3 ? 0 : (k === 2 ? -.05 : -.039), k === 2 ? 1 : -1);
      axis.transformDirection(body);
      const dot = axis.dot(down);
      if (dot > best) { best = dot; chosen.copy(axis); }
    }
    turn.setFromUnitVectors(chosen, down).multiply(q);
    if (best > .99998) { q.copy(turn); return true; }
    q.slerp(turn, 1 - Math.exp(-10 * dt));
    return false;
  }
  return { local, settle, height };
}
