import * as THREE from 'three/webgpu';
import { mix, positionWorld, texture, vec3 } from 'three/tsl';
import { newRun, slide } from './sled-run.js';
import { BANK, bankProfile, openSnow, snowHeight } from './sled-snow.js';
import { powderTile } from './snow-surface.js';

// Ride a hill's usual line once, unseen: straight down from its launch with
// the rider tucked. Set a bank or two across it where the sled is going fast
// enough to fly, on open snow with room to land and no trees in the way.
export function planBanks(hill, blocked) {
  const run = newRun(hill), pos = { x: hill.x, y: 0, z: hill.z }, keys = { forward: 1 };
  const path = [];
  let dist = 0, top = 0;
  for (let i = 0; i < 2700; i++) {
    const px = pos.x, pz = pos.z;
    slide(run, pos, keys, 1 / 30, snowHeight, null, openSnow);
    dist += Math.hypot(pos.x - px, pos.z - pz);
    if (run.brake > .5 || blocked(pos.x, pos.z) || (i > 60 && run.speed < .4)) break;
    if (run.air) continue;
    path.push({ x: pos.x, z: pos.z, heading: run.heading, speed: run.speed, dist });
    top = Math.max(top, run.speed);
  }
  const end = path.at(-1)?.dist ?? 0;
  const at = (q, u, v) => {
    const s = Math.sin(q.heading), c = Math.cos(q.heading);
    return [q.x + s * u + c * v, q.z + c * u - s * v];
  };
  const clear = (q, spots) => spots.every(([u, v]) => {
    const [x, z] = at(q, u, v);
    return openSnow(x, z) && !blocked(x, z);
  });
  const ramp = [[-1, 0], [2.5, -2.2], [2.5, 2.2], [6, -2.2], [6, 2.2], [8.5, 0]];
  const landing = [[12, 0], [17, -1.5], [17, 1.5], [23, 0]];
  const fast = Math.max(5, top * .6), banks = [];
  let after = 20;
  for (const q of path) {
    if (banks.length === 2) break;
    if (q.dist < after || q.speed < fast || end - q.dist < 30) continue;
    if (!clear(q, ramp) || !clear(q, landing)) continue;
    banks.push({ x: q.x, z: q.z, s: Math.sin(q.heading), c: Math.cos(q.heading) });
    after = q.dist + 45;
  }
  return banks;
}

let material;
export function bankMesh(b) {
  const nu = 28, nv = 12, u0 = -.3, u1 = BANK.L + BANK.back + .2, v0 = -(BANK.W / 2 + .45);
  const vertices = new Float32Array((nu + 1) * (nv + 1) * 3), index = [];
  for (let i = 0; i <= nu; i++) {
    for (let j = 0; j <= nv; j++) {
      const u = u0 + (u1 - u0) * i / nu, v = v0 - 2 * v0 * j / nv;
      const x = b.x + b.s * u + b.c * v, z = b.z + b.c * u - b.s * v;
      vertices.set([x, snowHeight(x, z) + bankProfile(u, v) + .012, z], (i * (nv + 1) + j) * 3);
      if (i < nu && j < nv) {
        const a = i * (nv + 1) + j, n = a + nv + 1;
        index.push(a, n, a + 1, n, n + 1, a + 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(vertices, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  if (!material) {
    material = new THREE.MeshStandardNodeMaterial({ roughness: .86 });
    const grain = texture(powderTile(), positionWorld.xz.mul(.45)).g;
    material.colorNode = mix(vec3(.8, .85, .93), vec3(.97, .98, 1), grain);
  }
  const mesh = new THREE.Mesh(g, material);
  mesh.name = 'SledBank';
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}
