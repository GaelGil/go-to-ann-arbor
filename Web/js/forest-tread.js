import * as THREE from 'three/webgpu';
import { abs, attribute, color, float, mix, modelWorldMatrix, positionGeometry, smoothstep, texture, varying, vec4 } from 'three/tsl';
import { bumpNormal, gravel, surfaceGrain, surfaceTile } from './surface-tile.js';

// Split bark and sapwood scattered over a bed of humus. One seamless
// 2.1 m tile, R lightness, G height, B wood cover, A clumped grit.
// Wrap the splinters themselves, including their bevels, at all four edges.
let bark;
export function woodchips() {
  if (bark) return bark;
  const n = 512, data = new Uint8ClampedArray(n * n * 4);
  const { rand, noise } = surfaceGrain(8166);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = (y * n + x) * 4, u = x / n, v = y / n;
    data[i] = 28 + 48 * rand();
    data[i + 1] = 40 + 36 * rand();
    data[i + 3] = noise(u, v, 8) * 90 + noise(u, v, 32) * 83 + rand() * 82;
  }
  for (let k = 0; k < 7200; k++) {
    const cx = rand() * n, cy = rand() * n, theta = rand() * Math.PI;
    const c = Math.cos(theta), s = Math.sin(theta);
    const len = 1.65 + 8.5 * rand() ** 2, w = .64 + .35 * len * rand();
    const dx = Math.abs(c) * len + Math.abs(s) * w, dy = Math.abs(s) * len + Math.abs(c) * w;
    const taper = rand() * .62 - .31, bevel = rand() * .54 - .27;
    const shade = rand() ** 1.5 * 155 + 74, raised = 68 + rand() * 115;
    for (let y = Math.ceil(cy - dy); y <= cy + dy; y++) for (let x = Math.ceil(cx - dx); x <= cx + dx; x++) {
      const u = ((x - cx) * c + (y - cy) * s) / len;
      const v = ((y - cy) * c - (x - cx) * s) / w;
      const rim = Math.min((1 - Math.abs(u + v * bevel)) * len, (1 - Math.abs(v) - u * taper) * w);
      if (rim < 0) continue;
      const i = (((y & (n - 1)) * n) + (x & (n - 1))) * 4;
      const grain = Math.sin(7 * v + u * .9) * 11 + (rand() - .5) * 23;
      const lip = Math.min(1, rim * 1.6);
      data[i] = shade * (.64 + .36 * lip) + grain + v * 17;
      data[i + 1] = 45 + raised * lip + grain * .6 + u * 21;
      data[i + 2] = 100 + 155 * lip;
    }
  }
  bark = surfaceTile('Woodchips', new Uint8Array(data.buffer), n, 4);
  return bark;
}

export function earthMaterial(wetness, fine) {
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: .96 });
  const walk = attribute('walk', 'vec2');
  // Use the ground point before the depth bias toward the camera. Chip
  // grain and gravel stay put at forks, cuts in the mesh and turns.
  const p = varying(modelWorldMatrix.mul(vec4(positionGeometry, 1)).xz);
  const flakes = texture(woodchips(), p.mul(1 / 2.1));
  const grit = texture(gravel(), p.mul(.84));
  const bank = texture(gravel(), p.mul(.108)).g;
  const mineral = walk.y.negate().max(0), mulch = walk.y.max(0);
  const cluster = flakes.a.sub(.5), mottling = grit.g.sub(.5);
  const edge = abs(walk.x).add(mottling.mul(.25)).add(cluster.mul(.33));
  const rim = smoothstep(.48, 1, edge);
  const wet = smoothstep(.08, .95, wetness).mul(bank.mul(.6).add(.4));
  const sand = grit.b.sub(.5).mul(.57).add(cluster.mul(.65)).add(mottling.mul(.33));
  const soil = mix(color(0x715032), color(0xb59062), bank).mul(sand.add(1));
  const stone = mix(color(0x8f8271), color(0xb3a891), bank).mul(grit.r.mul(.72).add(.56).add(sand.mul(.7)));
  const bed = mix(mix(soil, stone, mineral), color(0x4c3924), rim.mul(.84));
  // More whole pieces at the margin, worn fines down the middle.
  const scatter = mulch.mul(rim.mul(.32).add(.57).add(mottling.mul(.43))).add(rim.mul(.31)).min(1);
  const wood = mix(color(0x452914), color(0xbc8f5f), flakes.r).mul(flakes.b.mul(.4).add(.63));
  mat.colorNode = mix(bed, wood, scatter).mul(wet.mul(-.34).add(1));
  mat.maskNode = edge.sub(flakes.b.mul(.065)).lessThan(.94);
  if (fine) {
    const relief = mix(grit.b.mul(.005).add(grit.r.mul(.004)), flakes.g.mul(.012), scatter);
    mat.normalNode = bumpNormal(relief.add(cluster.mul(.009)).add(rim.mul(.014)));
    mat.roughnessNode = float(.96).sub(wet.mul(.26));
    mat.userData.snowSurface = 'trail';
  } else {
    mat.userData.snow = smoothstep(.12, .89, edge).mul(.56).add(.44);
  }
  return mat;
}
