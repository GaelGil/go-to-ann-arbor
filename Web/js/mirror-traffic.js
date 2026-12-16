import * as THREE from 'three/webgpu';

// The mirrors share a list in the player's frame. Storefronts share a
// world-space list centred on the viewer, including the player's car.
export const MIRROR_LIMIT = 14;
const coach = [.14, .213, .32], taxi = [.32, .36, .4];
export function mirrorTraffic(centres, axes, colours) {
  const local = new THREE.Matrix4(), p = new THREE.Vector3(), paint = new THREE.Color();
  const score = new Float32Array(MIRROR_LIMIT);
  const parked = [], body = [0, 0, 0];
  let revision, eye;
  let atX = Infinity, atZ = Infinity;
  let count = 0, far = 0, yaw = 0, ground = 0;

  function consider(x, y, z, heading, width, half, height, tint, powered) {
    p.set(x, y ?? ground, z).applyMatrix4(local);
    const dx = eye ? p.x - eye.x : p.x, dz = eye ? p.z - eye.z : p.z;
    if (eye) {
      if (dx * dx + dz * dz > 33 * 33 || Math.abs(p.y - eye.y) > 9) return;
    } else if (p.z > half + .8 || p.z < -57 || Math.abs(p.x) > 4 - p.z * .75 || Math.abs(p.y) > 3.6) return;
    const rank = (dx * dx + dz * dz) * (powered ? .56 : 1);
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
  function player(cm) {
    if (cm?.activeMode !== 'car') return;
    const c = cm.entities.car, q = c.position;
    if (!c.cockpit) return;
    paint.setHex(cm.carLook.hex);
    consider(q.x, q.y, q.z, c.heading, c.boxW, c.boxL, c.cockpit.layout.top, paint.toArray(body), true);
  }
  return (cm, traffic, other, viewer = null) => {
    eye = viewer;
    const car = cm.entities.car, pos = eye ?? car.position;
    count = 0;
    far = 0;
    ground = pos.y;
    yaw = eye ? 0 : car.heading;
    if (eye) local.identity();
    else local.copy(car.chassisPivot.matrixWorld).invert();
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
    player(other);
    if (eye) {
      player(cm);
      // Fade at the edge of a full list as well as at the search radius.
      // The sign distinguishes parked (unlit) and moving cars in this list.
      const limit = count === MIRROR_LIMIT ? score[far] : 33 * 33;
      for (let i = 0; i < count; i++) {
        const radius2 = score[i] / (colours[i].w ? .56 : 1);
        const a = Math.min(1, (limit - score[i]) / Math.max(1, limit * .45),
          Math.max(0, (33 * 33 - radius2) / (33 * 33 - 24 * 24)));
        const visibility = a * a * (3 - 2 * a);
        colours[i].w = colours[i].w ? visibility : -visibility;
      }
    }
    return count;
  };
}
