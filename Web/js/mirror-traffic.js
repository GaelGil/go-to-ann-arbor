import * as THREE from 'three/webgpu';

// A small working set for the mirrors. Store each car once in the
// player's frame even when the same car is visible in two mirrors.
export const MIRROR_LIMIT = 14;
const coach = [.14, .213, .32], taxi = [.32, .36, .4];
export function mirrorTraffic(centres, axes, colours) {
  const local = new THREE.Matrix4(), p = new THREE.Vector3(), paint = new THREE.Color();
  const score = new Float32Array(MIRROR_LIMIT);
  const parked = [], body = [0, 0, 0];
  let revision;
  let atX = Infinity, atZ = Infinity;
  let count = 0, far = 0, yaw = 0, ground = 0;

  function consider(x, y, z, heading, width, half, height, tint, powered) {
    p.set(x, y ?? ground, z).applyMatrix4(local);
    const lateral = Math.abs(p.x);
    if (p.z > half + .8 || p.z < -57 || lateral > 4 - p.z * .75 || Math.abs(p.y) > 3.6) return;
    const rank = (p.x * p.x + p.z * p.z) * (powered ? .56 : 1);
    let i = count;
    if (i < MIRROR_LIMIT) count++;
    else {
      if (rank >= score[far]) return;
      i = far;
    }
    score[i] = rank;
    if (i === far) {
      for (let j = 0; j < count; j++) if (score[j] > score[far]) far = j;
    } else if (rank > score[far]) far = i;
    centres[i].set(p.x, p.y, p.z, height);
    axes[i].set(Math.cos(heading - yaw), Math.sin(heading - yaw), width, half);
    colours[i].set(tint[0], tint[1], tint[2], powered ? 1 : 0);
  }
  function moving(v) {
    if (!v.edge || v.moto) return;
    const kind = v.bodyType;
    const height = v.bus ? 3.04 : v.big ? 3.28 : kind === 'van' ? 2.48 : v.halfWidth > .93 ? 1.78 : 1.44;
    consider(v.x, v._gy, v.z, v.yaw + (v.yawOffset || 0), v.halfWidth, v.halfL ?? v.half, height,
      v.bus ? coach : v.paint || taxi, true);
  }
  return (cm, traffic, other) => {
    const car = cm.entities.car, pos = car.position;
    count = 0;
    far = 0;
    ground = pos.y;
    yaw = car.heading;
    local.copy(car.chassisPivot.matrixWorld).invert();
    // Cells can stream in even while waiting at a red light. Keep
    // references between arrivals so a knocked car still moves.
    if (revision !== cm.parkedRevision || Math.abs(atX - pos.x) + Math.abs(atZ - pos.z) > 9) {
      revision = cm.parkedRevision;
      parked.length = 0;
      for (const c of cm.nearColliders(pos.x, pos.z, 65)) if (c.parked) parked.push(c.parked);
      atX = pos.x;
      atZ = pos.z;
    }
    for (const c of parked) {
      if (c.gone || !c.paint || c.halfW < .5) continue;
      consider(c.x, c.g + c.y, c.z, c.yaw, c.halfW, c.halfL,
        c.kind === 'van' ? 2.48 : c.halfL > 2.28 ? 1.76 : 1.41, c.paint, false);
    }
    for (const c of traffic.cars) moving(c);
    for (const b of traffic.buses) moving(b);
    if (other?.activeMode === 'car') {
      const c = other.entities.car, q = c.position;
      if (c.cockpit) {
        paint.setHex(other.carLook.hex);
        consider(q.x, q.y, q.z, c.heading, c.boxW, c.boxL, c.cockpit.layout.top, paint.toArray(body), true);
      }
    }
    return count;
  };
}
