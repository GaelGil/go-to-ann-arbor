import * as THREE from 'three/webgpu';
import { abs, mix, positionWorld, smoothstep, texture, uv, vec3 } from 'three/tsl';
import { groundHeight, riverDepth } from './terrain.js';
import { blockAt } from './city-config.js';
import { LIFT } from './ground-lifts.js';
import { blockLift } from './wheel-support.js';
import { powderTile } from './snow-surface.js';

// Ride the snow already on the ground. Use the lawn to sample the
// grade so crossing a narrow path cannot kick the sled nose up.
export const openSnow = (x, z) => blockAt(x, z)?.lawn && riverDepth(x, z) < .06;
export const snowHeight = (x, z) => groundHeight(x, z) + LIFT.lawn + .009;
export const pathLift = (x, z) => Math.max(0, blockLift(x, z) - LIFT.lawn);

// Banks of packed snow set across a hill's usual line (sled-banks.js places them). Local +u runs up the ramp, which
// curls steeper to a lip and drops away behind it; v is across it. BANKS holds those on open hills.
export const BANK = { L: 5, H: 1.15, W: 3.6, back: 2.2 };
export const BANKS = [];
const ease = t => t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
export function bankProfile(u, v) {
  const { L, H, W, back } = BANK;
  if (u <= 0 || u >= L + back) return 0;
  const side = 1 - ease((Math.abs(v) - (W / 2 - .7)) / 1);
  if (side <= 0) return 0;
  return H * side * (u <= L ? (u / L) ** 2 : 1 - ease((u - L) / back));
}
export function bankLift(x, z) {
  let y = 0;
  for (const b of BANKS) {
    const dx = x - b.x, dz = z - b.z;
    if (dx * dx + dz * dz > 81) continue;
    y = Math.max(y, bankProfile(b.s * dx + b.c * dz, b.c * dx - b.s * dz));
  }
  return y;
}
export const rideHeight = (x, z) => snowHeight(x, z) + bankLift(x, z);

// One ribbon follows both runners. The two grooves are pressed into
// the snow at the runner spacing, with a small lip and a wider scuff
// when the rider digs their heels in. No texture uploads while moving.
export function runnerTracks() {
  const capacity = 2048;
  const g = new THREE.BufferGeometry();
  const vertices = new THREE.BufferAttribute(new Float32Array(capacity * 6), 3).setUsage(THREE.DynamicDrawUsage);
  const normals = new THREE.BufferAttribute(new Float32Array(capacity * 6), 3).setUsage(THREE.DynamicDrawUsage);
  const marks = new THREE.BufferAttribute(new Float32Array(capacity * 4), 2).setUsage(THREE.DynamicDrawUsage);
  const index = new Uint16Array((capacity - 1) * 6);
  for (let i = 0; i < capacity - 1; i++) {
    const a = i * 2;
    index.set([a, a + 2, a + 1, a + 1, a + 2, a + 3], i * 6);
  }
  g.setAttribute('position', vertices);
  g.setAttribute('normal', normals);
  g.setAttribute('uv', marks);
  g.setIndex(new THREE.BufferAttribute(index, 1));
  g.setDrawRange(0, 0);
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: .62, transparent: true, depthWrite: false, side: THREE.DoubleSide });
  mat.forceSinglePass = true;
  const d = abs(uv().x);
  const flecks = texture(powderTile(), positionWorld.xz.mul(.4)).g.sub(.5);
  const groove = abs(d.sub(.193).add(flecks.mul(.014)));
  const ice = smoothstep(.053, .012, groove);
  const ridge = smoothstep(.042, .002, abs(groove.sub(.049)));
  const heels = smoothstep(.092, .022, abs(d.sub(.357).add(flecks.mul(.06)))).mul(uv().y);
  mat.colorNode = mix(vec3(.26, .34, .46), vec3(.98, 1, 1), ridge);
  mat.opacityNode = ice.mul(.58).add(ridge.mul(.44)).add(heels.mul(.53)).add(smoothstep(.24, .15, d).mul(.08));
  const mesh = new THREE.Mesh(g, mat);
  mesh.name = 'SledTracks';
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  mesh.renderOrder = 1;
  let count = 0, lastX, lastZ;
  function clear() { count = 0; g.setDrawRange(0, 0); }
  function trace(p, run) {
    const s = Math.sin(run.heading), c = Math.cos(run.heading);
    const x = p.x - s * .45, z = p.z - c * .45;
    if (count && (x - lastX) ** 2 + (z - lastZ) ** 2 < .035) return;
    if (count === capacity) clear();
    lastX = x;
    lastZ = z;
    const tilt = Math.sin(run.roll), rise = Math.sin(run.pitch) * Math.cos(run.roll);
    for (let j = 0; j < 2; j++) {
      const u = j - .5, a = x + c * u, b = z - s * u;
      vertices.setXYZ(count * 2 + j, a, rideHeight(a, b) + pathLift(a, b) + .007, b);
      normals.setXYZ(count * 2 + j, s * rise - c * tilt, Math.cos(run.pitch) * Math.cos(run.roll), c * rise + s * tilt);
      marks.setXY(count * 2 + j, u, run.brake);
    }
    vertices.addUpdateRange(count * 6, 6);
    normals.addUpdateRange(count * 6, 6);
    marks.addUpdateRange(count * 4, 4);
    vertices.needsUpdate = normals.needsUpdate = marks.needsUpdate = true;
    g.setDrawRange(0, count++ * 6);
  }
  return { mesh, clear, trace };
}
