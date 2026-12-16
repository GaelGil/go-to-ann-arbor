// Tyre contacts in the visible car's coordinate system. The physics
// runs on the continuous road surface, independent of the rendered
// apron / grass height. Keep the handling, ramp and jump heights intact.
import * as THREE from 'three/webgpu';
import { attribute } from 'three/tsl';

const PADDING = 1.12;

// All vehicles use an origin midway between the axles. The ends of the
// bumpers can be asymmetric, especially on vans and pickups.
export function footprint(spec) {
  const x = spec.moto ? (spec.side || 0) : spec.wheelX;
  const z = spec.moto ? spec.wb * .5 : spec.wheelZ;
  const radius = spec.wheelRadius;
  const w = x + radius * PADDING, l = Math.max(spec.zFront, -spec.zRear) + .36;
  return { x, z, radius, w, l };
}

// A single draw for the fleet. Parked cars know all four wheel heights,
// so their shadow can bend over a crown. Split each quarter from the
// centre to its outer corner. Only the four outer vertices bend.
export function instancedFootprints(count, bodyWeight = 1, conform = false) {
  const cuts = conform ? 2 : 1;
  const geometry = new THREE.PlaneGeometry(1, 1, cuts, cuts).rotateX(-Math.PI / 2);
  if (conform) geometry.setIndex([
    0, 3, 4, 0, 4, 1,  1, 4, 2, 4, 5, 2,
    3, 6, 4, 6, 7, 4,  4, 7, 8, 4, 8, 5
  ]);
  const sizes = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4);
  geometry.setAttribute('axleSize', sizes);
  const a = attribute('axleSize', 'vec4');
  const axles = { w: a.x, l: a.y, x: a.z, z: a.w, radius: a.x.sub(a.z).div(PADDING), bodyWeight };
  if (!conform) return { geometry, axles, sizes };
  const bends = new THREE.InstancedBufferAttribute(new Float32Array(count), 1);
  geometry.setAttribute('roadTwist', bends);
  axles.bend = attribute('roadTwist', 'float');
  return { geometry, axles, sizes, bends };
}

// The parked wheels are already placed on the road or the garage deck.
// Fit their mean plane without sampling the terrain again. Each column
// of the matrix spans one side of the quad, measured in world metres.
// Wheel order is -X front and rear, then +X front and rear.
export function parkedFootprint(matrix, { x, z, radius, w, l }, wheels) {
  const a = wheels[0].elements, b = wheels[1].elements;
  const c = wheels[2].elements, d = wheels[3].elements;
  const across = w / (2 * x), along = l / (2 * z);
  const out = matrix.identity().elements;
  for (let i = 0; i < 3; i++) {
    const j = i + 12;
    out[i] = (c[j] + d[j] - a[j] - b[j]) * across;
    out[i + 8] = (a[j] + c[j] - b[j] - d[j]) * along;
    out[j] = (a[j] + b[j] + c[j] + d[j]) * .25;
  }
  out[13] += .03 - radius;
  // The wheel is min(x/w, z/l) of the way to the raised corner along
  // each triangle. Recover its residual height after fitting the plane.
  return (b[13] + c[13] - a[13] - d[13]) * .25 / Math.min(x / w, z / l);
}

export function axleContact(spec) {
  const { x, z, radius, w, l } = footprint(spec);
  // The four inner corners of this one shadow are the contact patches,
  // so each can settle independently on the approach to a driveway.
  const g = new THREE.PlaneGeometry(2 * w, 2 * l, 3, 3);
  g.rotateX(-Math.PI / 2);
  g.userData.keepArrays = true;
  const { position, uv } = g.attributes;
  for (let i = 0; i < 16; i++) {
    const a = [-w, -x, x, w][i % 4], b = [-l, -z, z, l][i >> 2];
    position.setXYZ(i, a, 0, b);
    uv.setXY(i, (1 + a / w) * .5, (1 - b / l) * .5);
  }
  return { x, z, w, l, radius, gap: spec.archGap, centerZ: (spec.zFront + spec.zRear) * .5, geometry: g, ground: new Float64Array(4),
    a: 0, b: 0, pitch: 0, roll: 0, rise: 0 };
}

// Fit the mean plane of all four contact heights. Positive pitch
// raises the nose. Positive roll raises the local -X side. Opposite
// diagonals absorb any twist, up to the clearance inside the arches.
export function fitAxles(set, baseY) {
  const h = set.ground;
  const front = (h[0] + h[1]) * .5, rear = (h[2] + h[3]) * .5;
  const twist = (h[0] - h[1] - h[2] + h[3]) * .25;
  const lift = Math.max(0, Math.abs(twist) - Math.min(.014, set.gap * .44));
  set.pitch = Math.atan2(front - rear, set.z * 2);
  set.roll = Math.atan2(h[0] - h[1] + h[2] - h[3], set.x * 4);
  set.rise = (front + rear) * .5 + lift - baseY;
  set.a = Math.max(-.105, twist - lift);
  set.b = Math.max(-.105, -twist - lift);
}

export function settleWheels(set, wheels) {
  const { a, b, radius } = set;
  const pos = set.geometry.attributes.position;
  // Front -X, front +X, back -X, back +X. The shadow starts at -Z.
  let changed = false;
  for (let i = 0; i < 4; i++) {
    const y = i === 0 || i === 3 ? a : b;
    wheels[i].steerPivot.position.y = radius + y;
    const j = (i < 2 ? 8 : 0) + (i % 2) * 2;
    if (Math.abs(y - pos.getY(j)) < .001) continue;
    pos.setY(j, y);
    pos.setY(j + 1, y);
    pos.setY(j + 4, y);
    pos.setY(j + 5, y);
    changed = true;
  }
  if (changed) pos.needsUpdate = true;
}
