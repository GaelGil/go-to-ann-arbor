// One pose buffer per silhouette and level of detail. A shared
// dynamic mesh carries the braided leads across the whole group.
import * as THREE from 'three/webgpu';
import {
  Fn, attribute, attributeArray, dot, float, instanceIndex, int, mix, normalLocal, normalize,
  sin, texture, varying, vec2, vec3, vec4, vertexStage
} from 'three/tsl';
import { paintHair } from './animal-models.js';
import { bumpNormal } from './surface-tile.js';
import { dogModel } from './dog-model.js';
import { dogRig, stepDog, DOG_ROWS, PALETTE } from './dog-stride.js';

// Relative frequencies of the walks around town. The bib and the
// mantle double as markings on the muzzle, ears, toes and tail.
const breeds = [
  // shoulder scale, coat, bib, mantle, length, frequency, family, leg width
  [.55, 0xe9e4da, 0xfff5e5, 0xcbbda9, 1, 1, 'pointed'],
  [.62, 0x332a25, 0xb5794d, 0x261d19, 1.17, 1],
  [.72, 0x9a6035, 0xfff1d8, 0x312c25, 1, 1],
  [.95, 0xd9a75e, 0xf8dfb2, 0xb6804c, 1, 1.5],
  [.95, 0xe2c48e, 0xf6e7cb, 0xc3965e, 1, 2.5],
  [.95, 0x302e2c, 0x544840, 0x222124, 1, 2.5],
  [.95, 0x5d3927, 0x885c46, 0x3c271f, 1, 1.5],
  [1, 0x986539, 0xd2a35f, 0x292322, 1.05, .8, 'pointed'],
  [.9, 0x989798, 0xf7f3ed, 0x454747, 1, .6, 'pointed'],
  [.85, 0xc8b89a, 0xf2e5ce, 0x826849, 1, .8],
  [.95, 0xd7b27a, 0xf8dfbc, 0xc29456, 1, 2.2, 'curly', 1.17],
  [.92, 0xe8dcc4, 0xf8f5e8, 0xdac19e, 1, 1.6, 'curly', 1.17],
  [.9, 0x865435, 0xba8b65, 0x634331, 1, 1.2, 'curly', 1.17],
  [.75, 0xc79a62, 0xf8e5c7, 0xa47747, .95, .95, 'curly', 1.11],
  [1, 0xf2efe9, 0xfffcf7, 0xcebbb0, .95, .8, 'curly', .84],
  [1, 0x262426, 0x443c39, 0x1c1a1c, .95, .7, 'curly', .84],
  [.6, 0xd2a06a, 0xf6dcb9, 0xad7d52, .95, .7, 'curly']
].map(([scale, coat, bib, back, long, w, family = 'hound', thick = 1]) =>
  ({ scale, coat, bib, back, long, w, family, thick, curly: family === 'curly', pointed: family === 'pointed' }));

const total = breeds.reduce((sum, b) => sum + b.w, 0);
const leads = [0xc02c22, 0x0e6773, 0x34468b, 0xaf3532, 0x7b4130, 0x347570];
const color = new THREE.Color();

function dress(d, pick) {
  let t = (pick % 1) * total;
  d.breed = breeds.find(b => (t -= b.w) < 0) || breeds[0];
  d.lead = leads[Math.floor(pick * 471) % leads.length];
  let k = PALETTE * 12;
  for (const hex of [d.breed.coat, d.breed.bib, d.breed.back, d.lead]) {
    color.setHex(hex).toArray(d.pose, k);
    k += 4;
  }
  d.placed = false;
  return d;
}

function walkingCoat(pose, hair, curly) {
  const mat = new THREE.MeshStandardNodeMaterial();
  const base = int(instanceIndex).mul(DOG_ROWS);
  const skin = attribute('skin', 'vec3');
  mat.positionNode = Fn(() => {
    const p = vec4(attribute('position', 'vec3'), 1);
    const n = attribute('normal', 'vec3');
    const transform = joint => {
      const off = base.add(int(joint).mul(3));
      const x = pose.element(off), y = pose.element(off.add(1)), z = pose.element(off.add(2));
      return {
        p: vec3(dot(x, p), dot(y, p), dot(z, p)),
        n: vec3(dot(x.xyz, n), dot(y.xyz, n), dot(z.xyz, n))
      };
    };
    const a = transform(skin.x), b = transform(skin.y);
    normalLocal.assign(normalize(mix(a.n, b.n, skin.z)));
    return mix(a.p, b.p, skin.z);
  })();

  const mask = attribute('coat', 'vec4').mul(255 / 224), finish = attribute('surface', 'vec4');
  const hue = i => pose.element(base.add(PALETTE * 3 + i)).rgb;
  const tint = hue(0).mul(mask.x).add(hue(1).mul(mask.y)).add(hue(2).mul(mask.z)).add(hue(3).mul(mask.w));
  const fur = varying(vertexStage(vec4(tint.add(finish.rgb), finish.a)), 'vCoat');
  mat.roughnessNode = fur.w;
  if (hair) {
    const strand = attribute('flow', 'vec3');
    const warp = curly ? sin(strand.yx.mul(25.13274)).mul(.053) : vec2(0);
    const grain = texture(hair, strand.xy.add(warp));
    const value = grain.r.sub(.54).mul(.947).add(grain.b.sub(.47).mul(.276));
    mat.colorNode = fur.xyz.mul(float(1).add(value.mul(strand.z))).add(grain.g.mul(.056).mul(strand.z));
    mat.normalNode = bumpNormal(grain.b.mul(strand.z).mul(curly ? .00143 : .00054));
  } else mat.colorNode = fur.xyz;
  return mat;
}

function batch(family, near, hair, max) {
  // As for PersonCrowd, WebGL needs the texture-backed buffer even
  // with just one animal in the draw, for arbitrary bone indices.
  const pose = attributeArray(max * DOG_ROWS, 'vec4').setPBO(true).toReadOnly();
  const mesh = new THREE.Mesh(dogModel(family, near), walkingCoat(pose, near && hair, family === 'curly'));
  mesh.name = 'Dogs-' + family + (near ? '' : '-distant');
  mesh.frustumCulled = mesh.matrixAutoUpdate = mesh.visible = false;
  mesh.castShadow = near;
  mesh.receiveShadow = true;
  mesh.count = 0;
  return { mesh, attr: pose.value };
}

// A narrow tube around a hanging curve. Make each cross-section
// perpendicular to the tangent, with a contrasting edge on the webbing.
function makeLeads(max) {
  const count = 16, ring = 6, size = (count + 1) * ring;
  const geo = new THREE.BufferGeometry(), index = [];
  const field = name => {
    const a = new THREE.BufferAttribute(new Float32Array(max * size * 3), 3);
    a.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute(name, a);
    return a;
  };
  const p = field('position'), normal = field('normal'), rgb = field('color');
  const radial = Array.from({ length: ring }, (_, k) => [Math.cos(k * Math.PI / 3), Math.sin(k * Math.PI / 3)]);
  for (let j = 0; j < max; j++) for (let i = 0; i < count; i++) for (let k = 0; k < ring; k++) {
    const base = j * size + i * ring, a = base + k, b = base + (k + 1) % ring;
    index.push(a, b, a + ring, b, b + ring, a + ring);
  }
  geo.setIndex(index);
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: .62 }));
  mesh.name = 'DogLeashes';
  mesh.frustumCulled = mesh.visible = false;
  mesh.receiveShadow = true;
  let num = 0;
  function add(d, hand) {
    if (num >= max) return;
    const dx = d.snap.x - hand.x, dy = d.snap.y - hand.y, dz = d.snap.z - hand.z;
    const h = Math.max(.0001, Math.hypot(dx, dz)), c = dz / h, s = dx / h;
    const slack = Math.max(0, 1.135 - Math.hypot(h, dy));
    const sag = Math.min(slack * .57, Math.max(.022, -dy * .25 + .039));
    for (let i = 0; i <= count; i++) {
      const t = i / count, x = hand.x + t * dx, z = hand.z + t * dz;
      const y = hand.y + t * dy - t * (1 - t) * 4 * sag;
      const slope = dy - 4 * sag * (1 - 2 * t), len = Math.hypot(h, slope);
      const end = i === count, width = i < 2 ? .013 : end ? .01 : .0076;
      color.setHex(end ? 0xb4aa8a : i < 2 ? 0x312727 : d.lead);
      for (let k = 0; k < ring; k++) {
        const [u, v] = radial[k], j = num * size + i * ring + k;
        const a = u * c - v * s * slope / len, b = v * h / len, e = -u * s - v * c * slope / len;
        p.setXYZ(j, x + a * width, y + b * width, z + e * width);
        normal.setXYZ(j, a, b, e);
        const edge = k % 3 === 0 ? .53 : 1;
        rgb.setXYZ(j, color.r * edge, color.g * edge, color.b * edge);
      }
    }
    num++;
  }
  return { mesh, add, begin() { num = 0; }, end() {
    mesh.visible = num > 0;
    if (!num) return;
    geo.setDrawRange(0, num * count * ring * 6);
    for (const a of [p, normal, rgb]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, num * size * 3);
      a.needsUpdate = true;
    }
  } };
}

export function createDogs(max, lean = false) {
  const free = [], lines = makeLeads(max);
  for (let i = max - 1; i >= 0; i--) free.push(dogRig(i));
  const hair = lean ? null : paintHair({ size: 256, strands: 4500, len: [11, 27], seed: 3911, tips: .183 }).color;
  const families = ['hound', 'pointed', 'curly'];
  const byShape = near => Object.fromEntries(families.map(f => [f, batch(f, near, hair, max)]));
  const low = byShape(false), high = lean ? {} : byShape(true);
  const batches = [...Object.values(low), ...Object.values(high)];
  return {
    meshes: [...batches.map(b => b.mesh), lines.mesh],
    get available() { return free.length; },
    take(pick) { return free.length ? dress(free.pop(), pick) : null; },
    release(d) { if (d) free.push(d); },
    begin() {
      lines.begin();
      for (const b of batches) b.mesh.count = 0;
    },
    step(d, dt, ox, oz, fx, fz, ground, draw, hand, side = 1, distance = 0) {
      const close = !lean && distance < 19;
      stepDog(d, dt, ox, oz, fx, fz, ground, draw, side, close);
      if (!draw) return;
      const { mesh, attr } = (close ? high : low)[d.breed.family];
      if (mesh.count >= max) return;
      attr.array.set(d.pose, mesh.count++ * DOG_ROWS * 4);
      if (hand) lines.add(d, hand);
    },
    end() {
      for (const { mesh, attr } of batches) {
        mesh.visible = mesh.count > 0;
        if (!mesh.visible) continue;
        attr.clearUpdateRanges();
        attr.addUpdateRange(0, mesh.count * DOG_ROWS * 4);
        attr.needsUpdate = true;
        if (attr.pbo) attr.pbo.needsUpdate = true;
      }
      lines.end();
    }
  };
}
