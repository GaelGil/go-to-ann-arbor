// One tile for the aggregate in the pavement, the loose gravel
// on either side and the cracked faces of the larger stones.
import * as THREE from 'three/webgpu';
import { abs, color, float, mix, positionGeometry, positionWorld, smoothstep, texture, uniform, uv, vec2 } from 'three/tsl';
import { bumpNormal, gravel } from './surface-tile.js';
import { bankClumps } from './cascades.js';

// Paths retain the mapped dashes and slab cuts. Add a finer scale
// of stone chips, differential drying and a broken soil margin.
export function trailFinish(map, concrete, weather) {
  const mat = new THREE.MeshStandardNodeMaterial();
  const tile = gravel();
  const p = positionGeometry.xz;
  const fine = texture(tile, p.mul(1.36)), broad = texture(tile, p.mul(.076));
  const speck = fine.b.sub(.5);
  const damp = smoothstep(.07, .97, weather.uRoadWetness).mul(broad.g.mul(.7).add(.3));
  if (map) {
    const base = texture(map).rgb;
    const light = fine.r.sub(.54).mul(uniform(concrete ? .087 : .31))
      .add(speck.mul(uniform(concrete ? .27 : .63))).add(broad.g.sub(.5).mul(.31));
    const d = abs(uv().x.sub(.5)).mul(2).oneMinus();
    const edge = smoothstep(0, .083, d.add(speck.mul(.05)).add(fine.a.sub(.5).mul(.053))).oneMinus();
    const dust = mix(color(0x342e25), color(0x998665), fine.a);
    mat.colorNode = mix(base, dust, edge.mul(.6)).mul(light.add(1)).mul(damp.mul(-.36).add(1));
    mat.normalNode = bumpNormal(fine.r.mul(uniform(concrete ? .0011 : .0026)).add(speck.mul(.0015)));
    mat.roughnessNode = float(.91).sub(damp.mul(.57));
    mat.userData.snowSurface = 'walk';
  } else {
    const rocks = texture(tile, vec2(uv().x.mul(1.4), uv().y.mul(12)).mul(.77));
    const field = smoothstep(-.18, .6, uv().x.add(broad.g.sub(.5).mul(2.4)).add(fine.a.sub(.4).mul(.38)));
    const leaf = mix(color(0x4f5b27), color(0x7f6a3d), weather.uLawnDormant);
    const soil = mix(color(0x423726), leaf, field);
    const stone = mix(color(0x4e4534), color(0x978976), rocks.a);
    const grit = smoothstep(.34, 1, rocks.r.add(broad.g.mul(.26)).sub(field.mul(.63)));
    const light = fine.a.mul(.33).add(speck.mul(.85)).add(rocks.r.mul(.56)).add(.45);
    mat.colorNode = mix(soil, stone, grit).mul(light).mul(damp.mul(-.36).add(1));
    mat.normalNode = bumpNormal(rocks.r.mul(.0052).add(fine.r.mul(.003)).add(speck.mul(.0016)));
    mat.roughnessNode = float(.96).sub(damp.mul(.31));
    mat.userData.snowSurface = 'dirt';
  }
  return mat;
}

export function limestone(lean, weather) {
  // Broken, mostly flat caps. Retain some of the original sphere
  // normals along the fractures to give the sharp edges a bevel.
  const geo = new THREE.IcosahedronGeometry(1, lean ? 0 : 1);
  const p = geo.attributes.position;
  const v = new THREE.Vector3(), face = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const grain = Math.sin(v.x * 4.2 + v.z * 7.3) * Math.cos(v.y * 10.2 - v.x * 4);
    const scale = (.97 + .16 * grain) / Math.max(.79, Math.abs(v.x), Math.abs(v.z), Math.abs(v.y));
    const h = Math.min(.74 + .08 * v.z + .07 * grain, v.y * scale);
    p.setXYZ(i, v.x * scale, h, v.z * scale);
  }
  geo.computeVertexNormals();
  const normal = geo.attributes.normal;
  for (let i = 0; i < p.count; i++) {
    face.fromBufferAttribute(normal, i).lerp(v.fromBufferAttribute(p, i).normalize(), .32).normalize();
    normal.setXYZ(i, face.x, face.y, face.z);
  }
  const mat = new THREE.MeshStandardNodeMaterial();
  const q = positionWorld.xz.add(positionWorld.y.mul(vec2(.41, -.85)));
  const chip = texture(gravel(), q.mul(1.5));
  const stratum = texture(gravel(), vec2(q.x.mul(.38), positionWorld.y.mul(2).add(q.y.mul(.23))));
  const shelf = smoothstep(-.51, .57, positionGeometry.y.add(stratum.g.mul(.42)));
  const fleck = chip.b.mul(.65).add(stratum.g.mul(.79)).add(chip.a.mul(.3)).add(.11);
  const damp = weather.uRoadWetness.mul(.27).add(shelf.oneMinus().mul(.52));
  mat.colorNode = mix(color(0x494031), color(0x8e8c80), shelf).mul(fleck).mul(damp.oneMinus());
  mat.normalNode = bumpNormal(stratum.g.mul(.014).add(chip.r.mul(.0025)));
  mat.roughnessNode = float(.88).sub(damp.mul(.53));
  return { mat, geo };
}

// Set stone and rooted plants on the same triangles as the earth.
// Work in short reaches so only the nearest bends are submitted.
export function dressBanks(group, shoulders, weather, wind, lean) {
  let seed = 473;
  const rand = () => ((seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296);
  const cells = new Map(), p = shoulders.pos;
  function put(type, x, y, z, size, yaw) {
    const id = Math.floor(x / 145) * 100003 + Math.floor(z / 145);
    if (!cells.has(id)) cells.set(id, [[], []]);
    cells.get(id)[type].push({ x, y, z, size, yaw });
  }
  for (let i = 0; i < p.length; i += 18) {
    const left = shoulders.uv[i / 3 * 2] === 1;
    const a = left ? i + 6 : i, b = left ? i : i + 6;
    const c = left ? i + 3 : i + 12, d = left ? i + 12 : i + 3;
    const drop = (p[a + 1] - p[b + 1] + p[c + 1] - p[d + 1]) * .5;
    if (drop < .35) continue;
    const dx = p[c] - p[a], dz = p[c + 2] - p[a + 2];
    const heading = Math.atan2(dx, dz);
    const shade = .5 + .26 * Math.sin(p[a] * .48 + p[a + 2] * .29)
      + .24 * Math.sin(p[a] * .81 - p[a + 2] * 1.27);
    function place(kind, t, u, scale) {
      const s = left ? 1 - u : u;
      const j = s > t ? i + 6 : i + 12;
      const h = Math.max(t, s), l = Math.min(t, s);
      const axis = k => p[i + k] * (1 - h) + p[i + 3 + k] * l + p[j + k] * (h - l);
      const dist = u * Math.hypot((1 - t) * (p[b] - p[a]) + t * (p[d] - p[c]),
        (1 - t) * (p[b + 2] - p[a + 2]) + t * (p[d + 2] - p[c + 2]));
      const r = Math.min(scale, dist * (kind ? 2.4 : .95));
      if (r > .11) put(kind, axis(0), axis(1) - r * (kind ? .035 : .24), axis(2), r, heading);
    }
    if (drop > .75 || (drop > .54 && shade < .25)) {
      const n = Math.min(6, Math.floor(drop * 3.25 + rand() * 1.35));
      for (let k = 0; k < n; k++) {
        const t = (k + rand()) / n, u = .2 + rand() * .79;
        const r = (.135 + rand() * .27) * Math.min(1.42, .64 + drop * .51);
        if (rand() < .41 * shade) continue;
        place(0, t, u, r);
        // Pile the larger stones at the foot of a steep bank. Offset
        // their long axes so the gaps never form a straight seam.
        if (u < .54 && drop > .88) {
          place(0, (t * .84 + rand() * .16), u + .37, r * 1.19);
        }
      }
    }
    if (!lean && (shade > .34 || drop > .77)) {
      const n = Math.floor((2 + 7 * shade) * rand() + (shade > .81 ? 4 : 0) + 6 * Math.max(0, Math.min(1, (drop - .72) * 1.5)));
      for (let k = 0; k < n; k++) {
        const u = .145 + rand() ** 1.65 * .68;
        place(1, rand(), u, .24 + .69 * (.38 + .62 * shade) * rand() + .13 * Math.min(1, drop));
      }
    }
  }
  const stone = limestone(lean, weather), grass = bankClumps(rand, weather.uLawnDormant, wind);
  const leaves = lean ? null : grass.tuft(true);
  const dummy = new THREE.Object3D(), tint = new THREE.Color();
  for (const rows of cells.values()) for (let kind = 0; kind < 2; kind++) {
    const spots = rows[kind];
    if (!spots.length) continue;
    const mesh = new THREE.InstancedMesh(kind ? leaves : stone.geo, kind ? grass.mat : stone.mat, spots.length);
    mesh.name = kind ? 'Trail sedges' : 'Trail riprap';
    mesh.userData.cullDistance = lean ? 90 : kind ? 96 : 165;
    mesh.receiveShadow = true;
    mesh.castShadow = !lean && !kind;
    for (let i = 0; i < spots.length; i++) {
      const { x, y, z, size: r, yaw } = spots[i];
      dummy.position.set(x, y, z);
      if (kind) {
        dummy.scale.set(r, r * (.64 + rand() * .76), r);
        dummy.rotation.set(0, rand() * 6.28, 0);
        tint.setRGB(.37 + .68 * rand(), .68 + .42 * rand(), .6).multiplyScalar(.49 + rand() * .61);
      } else {
        dummy.scale.set(r * (.56 + rand() * .26), r * (.45 + rand() * .45), r * (.95 + rand() * .36));
        dummy.rotation.set(rand() * .74 - .37, yaw + rand() * .94 - .47, rand() * .73 - .365, 'YXZ');
        const hue = rand();
        tint.setRGB(.77 + hue * .23, .84, .96 - hue * .23).multiplyScalar(.59 + rand() * .54);
      }
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      mesh.setColorAt(i, tint);
    }
    group.add(mesh);
  }
}
