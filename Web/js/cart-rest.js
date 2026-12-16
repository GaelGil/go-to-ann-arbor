// Rigid street hardware can land on a different side each time. Its pivot
// stays in the middle of the body even on a second hit. Work in the
// original mesh frame so this fits the narrower paper bags as well.
import * as THREE from 'three/webgpu';

const axis = new THREE.Vector3(), down = new THREE.Vector3(), chosen = new THREE.Vector3();
const turn = new THREE.Quaternion(), body = new THREE.Matrix4();

export function cartRest(item, fixture = null, floorAt = null) {
  const base = new THREE.Matrix4().fromArray(item.base);
  const centre = fixture?.centre ?? item.height / 2;
  // Only inspect the mesh while rolling on the road. Its 3D support
  // in a direction is the farthest vertex projected along it.
  const p = fixture?.points ?? item.parts[0].geometry.attributes.position;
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
  function surface(f, ground, slope) {
    if (!fixture) return ground + height(f.q, ...slope);
    // A long seat may straddle a curb; its centre alone can be over
    // the lower surface. Only check points that could touch the ground.
    const e = body.makeRotationFromQuaternion(f.q).multiply(base).elements;
    let top = ground - .25;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i) - centre, z = p.getZ(i);
      const dy = x * e[1] + y * e[5] + z * e[9];
      if (dy > .1) continue;
      const px = f.x + x * e[0] + y * e[4] + z * e[8];
      const pz = f.z + x * e[2] + y * e[6] + z * e[10];
      top = Math.max(top, floorAt(px, pz) - dy);
    }
    return top;
  }
  function settle(q, dx, dz, dt) {
    down.set(dx, -1, dz).normalize();
    body.makeRotationFromQuaternion(q).multiply(base);
    let best = -1;
    // Turn the closest side onto the slope. The front's pickup bar
    // and lid are proud of the feet, the rear rests on handle and tyres.
    const sides = fixture?.faces.length ?? (item.kind === 'transformer' ? 10 : 4);
    for (let k = 0; k < sides; k++) {
      if (fixture) axis.copy(fixture.faces[k]);
      else if (sides === 10) {
        const a = (k + .5) * 2 * Math.PI / sides;
        axis.set(Math.sin(a), 0, Math.cos(a));
      } else if (k < 2) axis.set(k ? -1 : 1, 0, 0);
      else axis.set(0, item.kind === 'pump' || item.r < .3 ? 0 : (k === 2 ? -.05 : -.039), k === 2 ? 1 : -1);
      axis.transformDirection(body);
      const dot = axis.dot(down);
      if (dot > best) { best = dot; chosen.copy(axis); }
    }
    turn.setFromUnitVectors(chosen, down).multiply(q);
    if (best > .99998) { q.copy(turn); return true; }
    q.slerp(turn, 1 - Math.exp(-10 * dt));
    return false;
  }
  // A tipped object can cover more ground than it did at its
  // mounting bolts. Follow its projected footprint until it settles.
  function setBounds(c, f) {
    const e = body.makeRotationFromQuaternion(f.q).multiply(base).elements;
    // Follow the length of a bench or the height of a cabinet.
    // An upright cylinder has no projected vertical axis.
    let i = fixture?.wide ? 0 : 4;
    if (e[i] * e[i] + e[i + 2] * e[i + 2] < .0001) i = 4 - i;
    const len = Math.hypot(e[i], e[i + 2]);
    const cs = e[i] / len, sn = -e[i + 2] / len;
    let hx = 0, hz = 0, hy = 0;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i) - centre, z = p.getZ(i);
      const dx = x * e[0] + y * e[4] + z * e[8], dz = x * e[2] + y * e[6] + z * e[10];
      hx = Math.max(hx, Math.abs(dx * cs - dz * sn));
      hz = Math.max(hz, Math.abs(dx * sn + dz * cs));
      hy = Math.max(hy, Math.abs(x * e[1] + y * e[5] + z * e[9]));
    }
    const ex = Math.abs(cs) * hx + Math.abs(sn) * hz, ez = Math.abs(sn) * hx + Math.abs(cs) * hz;
    Object.assign(c.obb ??= {}, { cx: f.x, cz: f.z, cs, sn, hx, hz });
    c.minX = f.x - ex; c.maxX = f.x + ex;
    c.minZ = f.z - ez; c.maxZ = f.z + ez;
    c.minY = f.y - hy; c.maxY = f.y + hy;
  }
  return { local, settle, height, surface, setBounds };
}
