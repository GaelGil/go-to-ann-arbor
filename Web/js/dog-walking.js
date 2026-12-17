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

// Weight w sets how often a walker in town has this breed. Body, ear,
// leg and tail scales are applied to the joints. The smaller variations
// in coat length, blaze and muzzle share the same geometry within a family.
function breed(name, scale, coat, bib, back, w, traits = {}) {
  const family = traits.family ?? 'hound';
  return {
    name, scale, coat, bib, back, w, family,
    curly: family === 'curly', pointed: family === 'pointed',
    long: 1, thick: 1, chest: 1, skull: 1, leg: 1, ear: 1, fold: 1,
    tail: 1, plume: 1, carry: 0, curl: -.078,
    short: 0, muzzle: 1, mask: 0, blaze: 0, shag: 0, ...traits
  };
}

export const breeds = [
  breed('Westie', .55, 0xeae6dd, 0xfff6e7, 0xd1c4b4, 1,
    { family: 'pointed', short: .33, muzzle: 1.09, skull: 1.04, leg: .77, ear: .72,
      tail: .58, plume: .74, carry: 1.12, curl: .089, shag: 1 }),
  breed('Dachshund', .62, 0x302825, 0xc17a40, 0x211b19, 1,
    { long: 1.31, chest: .87, skull: .799, muzzle: .85, leg: .535, thick: .829, ear: 1.118, fold: 1.22,
      tail: .926, plume: .66, carry: -.27, curl: .147 }),
  breed('Beagle', .72, 0x995729, 0xfff1da, 0x292321, 1,
    { short: .132, skull: .953, leg: .886, ear: 1.17, fold: 1.17, carry: .65, curl: .305, blaze: .926 }),
  breed('Golden Retriever', .95, 0xcf933d, 0xf5d39e, 0xb3763a, 1.5,
    { short: .017, skull: 1.02, plume: 1.32, carry: -.38, curl: .044, shag: .96 }),
  breed('Yellow Lab', .95, 0xe2bf88, 0xf6e7cb, 0xc79e65, 2.5,
    { short: .059, muzzle: 1.05, chest: 1.06, skull: 1.06, ear: .882, fold: .96, plume: 1.16, carry: -.16 }),
  breed('Black Lab Mix', .88, 0x23252a, 0x343538, 0x1b1c20, 2.5,
    { thick: .956, skull: .984, chest: .971, ear: .79, fold: .907, muzzle: .938, curl: .021 }),
  breed('Chocolate Lab', .95, 0x623d2d, 0x87553d, 0x39251e, 1.5,
    { short: .049, chest: 1.08, thick: 1.04, skull: 1.091, ear: .91, plume: 1.18, carry: -.32 }),
  breed('German Shepherd', 1, 0xb5753e, 0xd7ac6e, 0x282222, .8,
    { family: 'pointed', long: 1.09, muzzle: .973, skull: .969, leg: 1.018, mask: .887,
      carry: -.81, curl: .103, plume: .865, shag: .55 }),
  breed('Husky', .9, 0x80838a, 0xf6f4ee, 0x414144, .6,
    { family: 'pointed', short: .09, chest: 1.079, skull: 1.043, ear: .85,
      carry: .71, curl: .763, shag: .68, blaze: .896 }),
  breed('Pug mix', .85, 0xc2a77a, 0xebd7b2, 0x855a40, .8,
    { long: .898, short: .64, muzzle: 1.34, mask: .973, thick: 1.07, skull: 1.167, chest: 1.132,
      leg: .722, ear: .525, fold: .748, carry: .454, curl: 1.207, plume: .856, tail: .598 }),
  breed('Goldendoodle', .95, 0xd5aa67, 0xf5d3a2, 0xba8143, 2.2,
    { family: 'curly', short: .078, thick: 1.17, skull: 1.04, leg: 1.023, ear: 1.01,
      tail: .9, carry: .4, shag: .744 }),
  breed('Labradoodle', .92, 0xdeccb2, 0xf9f1d9, 0xc09b70, 1.6,
    { family: 'curly', short: .041, thick: 1.09, chest: 1.043, ear: .887,
      tail: .95, carry: .169, shag: .361 }),
  breed('Water Dog', .9, 0x614032, 0xb78e71, 0x402a22, 1.2,
    { family: 'curly', short: .073, thick: .996, ear: .893,
      tail: .934, carry: .442, curl: .225, blaze: .85, shag: .167 }),
  breed('Cockapoo', .75, 0xba7641, 0xf4c590, 0x965631, .95,
    { family: 'curly', long: .948, short: .252, thick: 1.11, leg: .83, ear: 1.058, fold: 1.2,
      tail: .679, carry: .71, curl: .17, shag: .924 }),
  breed('Standard Poodle', 1, 0xedece6, 0xfffbf6, 0xc7b7a8, .8,
    { family: 'curly', long: .939, chest: .86, muzzle: .776, thick: .847, skull: .908, leg: 1.075,
      ear: 1.108, tail: .705, plume: .78, carry: .99, curl: .064, shag: -.682 }),
  breed('Black Poodle', 1, 0x28272a, 0x433c3a, 0x181619, .7,
    { family: 'curly', long: .957, chest: .867, muzzle: .772, thick: .847, skull: .914, leg: 1.075,
      ear: 1.082, tail: .716, plume: .78, carry: 1.04, curl: .064, shag: -.692 }),
  breed('Cavapoo', .6, 0xb7713c, 0xffe4bf, 0x8a4525, .7,
    { family: 'curly', long: .94, short: .366, skull: 1.078, leg: .767, ear: .884,
      tail: .674, carry: .642, curl: .423, blaze: .923, shag: .643 })
].map((breed, index) => ({ ...breed, index }));

const total = breeds.reduce((sum, b) => sum + b.w, 0);
const leads = [0xc02c22, 0x0e6773, 0x34468b, 0xaf3532, 0x7b4130, 0x347570];
const color = new THREE.Color();

function dress(d, pick) {
  let t = (pick % 1) * total;
  const breed = breeds.find(b => (t -= b.w) < 0) || breeds[0];
  return dressAs(d, breed.index, Math.floor(pick * 471));
}

export function dressAs(d, index, lead = index) {
  const b = d.breed = breeds[index];
  d.lead = index === 5 ? 0x15171a : leads[lead % leads.length];
  const k = PALETTE * 12;
  color.setHex(b.coat).toArray(d.pose, k);
  d.pose[k + 3] = index === 5 ? 1 : 0; // short glossy coat, small white chest patch
  color.setHex(b.bib).toArray(d.pose, k + 4);
  d.pose[k + 7] = b.short;
  color.setHex(b.back).toArray(d.pose, k + 8);
  d.pose[k + 11] = b.mask;
  color.setHex(d.lead).toArray(d.pose, k + 12);
  d.pose[k + 15] = b.blaze;
  d.pose[k + 16] = b.shag;
  d.pose[k + 17] = b.muzzle - 1;
  d.active = false;
  d.reply = d.answerIn = d.hello = 0;
  d.placed = false;
  return d;
}

function walkingCoat(pose, hair, curly) {
  const mat = new THREE.MeshStandardNodeMaterial();
  const base = int(instanceIndex).mul(DOG_ROWS);
  const skin = attribute('skin', 'vec4');
  const palette = base.add(PALETTE*3);
  const gloss = pose.element(palette).w;
  const shape = pose.element(palette.add(1)).w;
  const style = pose.element(palette.add(4));
  const cut = attribute('cut', 'vec4');
  const p = attribute('position', 'vec3');
  mat.positionNode = Fn(() => {
    // The hinged jaw, lips and nose shorten together. Tuft displacement
    // is baked once in bind space so a curl travels with its bone.
    const nose = p.z.smoothstep(.46,.55);
    const muzzle = vec3(p.x.mul(nose.mul(style.y).add(1)),p.y,p.z.sub(p.z.sub(.453).max(0).mul(shape)));
    const visible = cut.w.lessThan(-.98).select(gloss,1);
    const point = vec4(muzzle.add(cut.xyz.mul(style.x).mul(127/1510)).mul(visible),1);
    const n = attribute('normal', 'vec3');
    const transform = joint => {
      const off = base.add(int(joint.mul(255).add(.5)).mul(3));
      const x = pose.element(off), y = pose.element(off.add(1)), z = pose.element(off.add(2));
      return {
        p: vec3(dot(x, point), dot(y, point), dot(z, point)),
        n: vec3(dot(x.xyz, n), dot(y.xyz, n), dot(z.xyz, n))
      };
    };
    const a = transform(skin.x), b = transform(skin.y);
    normalLocal.assign(normalize(mix(a.n, b.n, skin.z)));
    return mix(a.p, b.p, skin.z);
  })();

  const mask = attribute('coat', 'vec4').mul(255 / 224), finish = attribute('surface', 'vec4');
  const hue = i => pose.element(palette.add(i)).rgb;
  // The last weight colours the lead and collar. On the fur it
  // describes a dark muzzle and mask, independent of lead colour.
  const fibre = skin.w.mul(255).min(1);
  const leather = mask.w.mul(fibre.oneMinus());
  const pigmentation = pose.element(palette.add(2)).w.mul(mask.w).mul(fibre);
  const baseCoat = hue(0).mul(mask.x).add(hue(1).mul(mask.y)).add(hue(2).mul(mask.z));
  const marked = mix(baseCoat,vec3(.011,.0085,.0083),pigmentation);
  const white = cut.w.max(0).mul(pose.element(palette.add(3)).w);
  const coat = mix(marked,vec3(.893,.854,.798),white);
  const blaze = p.x.abs().mul(16).add(p.y.sub(.472).abs().mul(10)).oneMinus().smoothstep(.01,.65)
    .mul(p.z.smoothstep(.287, .33)).mul(fibre).mul(gloss);
  const tone = mix(coat,vec3(.79,.768,.715),blaze).add(finish.rgb).add(hue(3).mul(leather));
  const rough = finish.a.sub(mask.xyz.dot(vec3(.197)).mul(gloss));
  const fur = varying(vertexStage(vec4(tone,rough)), 'vCoat');
  mat.roughnessNode = fur.w;
  if (hair) {
    const strand = attribute('flow', 'vec2').mul(65535/8192);
    const soft = skin.w.mul(255/160);
    const warp = curly ? sin(strand.yx.mul(25.13274)).mul(.037) : vec2(0);
    const grain = texture(hair, strand.add(warp));
    const value = grain.r.sub(.54).mul(.741).add(grain.b.sub(.47).mul(.192));
    mat.colorNode = fur.xyz.mul(float(1).add(value.mul(soft))).add(grain.g.mul(.021).mul(soft));
    mat.normalNode = bumpNormal(grain.b.mul(soft).mul(curly ? .000763 : .000311));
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
  const fields = [p, normal, rgb];
  let num = 0;
  function add(d, hand) {
    if (num >= max) return;
    const snap = d.play?.end || d.snap;
    const dx = snap.x - hand.x, dy = snap.y - hand.y, dz = snap.z - hand.z;
    const h = Math.max(.0001, Math.hypot(dx, dz)), c = dz/h, s = dx/h;
    const slack = Math.max(0, 1.135 - Math.hypot(h, dy));
    const sag = Math.min(slack * .57, Math.max(.022, -dy * .25 + .039));
    // Take in spare line in the hand. A catenary runs between the
    // unequal heights and straightens under load. Keep loops above turf.
    const play = d.play, bow = play ? Math.min(.44, h*.29) * (1 - play.tension) : 0;
    const a = bow > .006 ? h*h / (8 * bow) : 0;
    const m = a ? h*.5 - a * Math.asinh(dy / (2*a*Math.sinh(h/(2*a)))) : 0;
    const offset = a ? Math.cosh(m/a) : 0;
    for (let i = 0; i <= count; i++) {
      const t = i / count, x = hand.x + t * dx, z = hand.z + t * dz;
      const y = hand.y + (a ? a * (Math.cosh((h*t-m)/a) - offset) : t*dy - (play ? 0 : t*(1-t)*4*sag));
      const slope = a ? h * Math.sinh((h*t-m)/a) : dy - (play ? 0 : 4*sag*(1-2*t));
      const len = Math.hypot(h, slope);
      const end = i === count, width = (i < 2 ? .013 : end ? .01 : .0076) * (play ? 1.33 : 1);
      color.setHex(end ? 0xb4aa8a : i < 2 ? 0x312727 : d.lead);
      for (let k = 0; k < ring; k++) {
        const u = radial[k][0], v = radial[k][1], j = num * size + i * ring + k;
        const a = u * c - v * s * slope / len, b = v * h / len, e = -u * s - v * c * slope / len;
        p.setXYZ(j, x + a * width, y + b * width, z + e * width);
        normal.setXYZ(j, a, b, e);
        const edge = (k + (play ? i : 0)) % 3 === 0 ? .53 : 1;
        const fleck = play && edge < 1 && !end ? .09 : 0;
        rgb.setXYZ(j, color.r * edge + fleck, color.g * edge + fleck, color.b * edge + fleck*.74);
      }
    }
    num++;
  }
  return { mesh, add, begin() { num = 0; }, end() {
    mesh.visible = num > 0;
    if (!num) return;
    geo.setDrawRange(0, num * count * ring * 6);
    for (let i = 0; i < fields.length; i++) upload(fields[i], num * size * 3);
  } };
}

// The renderer clears updateRanges after uploading. Reuse each small
// range record (also when the game makes a second draw for the mirror).
function upload(a, count) {
  const range = a.dogSpan ??= { start: 0, count: 0 };
  range.start = 0;
  range.count = count;
  a.updateRanges[0] = range;
  a.needsUpdate = true;
}

export function createDogs(walkers, lean = false, reserve = 0) {
  const max = walkers + reserve;
  const free = [], lines = makeLeads(max);
  for (let i = walkers - 1; i >= 0; i--) free.push(dogRig(i));
  const hair = lean ? null : paintHair({ size: 256, strands: 4500, len: [11, 27], seed: 3911, tips: .183 }).color;
  const families = ['hound', 'pointed', 'curly'];
  const byShape = near => Object.fromEntries(families.map(f => [f, batch(f, near, hair, max)]));
  const low = byShape(false), high = lean ? {} : byShape(true);
  const batches = [...Object.values(low), ...Object.values(high)];
  function submit(d, hand, distance = 0) {
    const b = (!lean && distance < 19 ? high : low)[d.breed.family];
    if (b.mesh.count >= max) return;
    b.attr.array.set(d.pose, b.mesh.count++ * DOG_ROWS * 4);
    if (hand) lines.add(d, hand);
  }
  return {
    meshes: [...batches.map(b => b.mesh), lines.mesh],
    get available() { return free.length; },
    take(pick) { return free.length ? dress(free.pop(), pick) : null; },
    release(d) { if (d) free.push(d); },
    begin() {
      lines.begin();
      for (let i = 0; i < batches.length; i++) batches[i].mesh.count = 0;
    },
    step(d, dt, ox, oz, fx, fz, ground, draw, hand, side = 1, distance = 0) {
      const close = !lean && distance < 19;
      if (d.answerIn > 0 && (d.answerIn -= dt) <= 0) {
        this.play?.sound('bark', d, d.breed.scale, d.breed.index);
        d.reply = 1;
      } else if (d.reply > 0) d.reply = Math.max(0,d.reply-4*dt);
      if (d.hello > 0) d.hello = Math.max(0,d.hello-dt);
      stepDog(d, dt, ox, oz, fx, fz, ground, draw, side, close);
      if (draw) submit(d, hand, distance);
    },
    submit, play: null,
    end() {
      this.play?.drawDogs(this);
      for (let i = 0; i < batches.length; i++) {
        const { mesh, attr } = batches[i];
        mesh.visible = mesh.count > 0;
        if (!mesh.visible) continue;
        upload(attr, mesh.count * DOG_ROWS * 4);
        if (attr.pbo) attr.pbo.needsUpdate = true;
      }
      lines.end();
    }
  };
}
