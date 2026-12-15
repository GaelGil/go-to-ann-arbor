// Rolling stock. Local +Z faces the head end, y is measured from the
// running surface. All the printing and glass use the same pass as the
// shell. Only the trucks pivot independently beneath it.
import * as THREE from 'three/webgpu';
import {
  Fn, If, attribute, cameraPosition, color, dot, float, frontFacing, length, mix,
  normalWorldGeometry, normalize, positionGeometry, positionWorld, reflect,
  smoothstep, texture, uniform, vec2, vec3
} from 'three/tsl';
import { lettering, metalwork, print } from './metalwork.js';
import { localReflections, streetRadiance } from './street-reflections.js';
import { bumpNormal, gravel } from './surface-tile.js';

export const INK = 0x171b1e, DARK = 0x292a2b, CAST = 0x483d34, RIM = 0xb9bdbb;
export const STEEL = { metal: .63, rough: .4, shine: .28 };
export const POLISH = { metal: .81, rough: .204, shine: .72 };
export const IRON = { metal: .34, rough: .72 };
export const PAINT = { metal: .18, rough: .296, shine: .35 };
export const CAB = { kind: 1, rough: .112, metal: .18, shine: 1 };
export const GLASS = { kind: 2, rough: .151, metal: .15, shine: .88 };
export const HEAD = { kind: 3, rough: .19 };
export const MARKER = { kind: 4, rough: .21 };
export const LETTERS = { kind: 5, rough: .4, shine: .13 };
export const GRILLE = { kind: 6, rough: .59, metal: .32 };
export const FLUTED = { kind: 7, rough: .345, metal: .56, shine: .51 };
export const GLOW = { kind: 8, rough: .31, metal: .07 };
export const PANEL = { kind: 9, rough: .45 };
export const GASKET = { rough: .85, metal: 0 };

export function trainFinish(weather, map, role) {
  const m = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide });
  const f = attribute('finish', 'vec4'), kind = f.z.mul(255).round();
  const match = n => float(kind.equal(n));
  const p = positionGeometry;
  const grain = texture(gravel(), p.xz.add(p.y.mul(vec2(-.51, .81))).mul(2.4));
  const run = texture(gravel(), p.xz.mul(.27).add(p.y.mul(vec2(.035, -.045))));
  const ink = texture(map);
  const paper = mix(attribute('color', 'vec3'), ink.rgb, ink.a);
  const fine = grain.b.sub(.5), dust = run.g.sub(.47);
  const lower = smoothstep(.63, 2.86, p.y.add(dust.mul(.9))).oneMinus();
  // Fine rain streaks, oxide blooms and an oily lower sill on the
  // steel freight bodies. Sample in car space so all three travel.
  const fall = texture(gravel(), p.xz.mul(.52).add(p.y.mul(vec2(.047, .002))));
  const stripe = fall.g.sub(.5).mul(.44).add(fall.r.sub(.5).mul(.25));
  // Soft contact under the channel flanges, on the wall between
  // them only. The web itself catches full sun.
  const box = match(11), hopper = match(12);
  const bay = p.z.abs().sub(box.mul(2.043)).div(mix(1.139, .786, box));
  const rib = smoothstep(.039, .187, bay.add(.5).fract().sub(.5).abs()).oneMinus();
  const shadow = rib.mul(box.add(hopper)).mul(smoothstep(.31, .04, p.z.fwidth())).mul(.57);
  const weathering = match(10).add(box).add(hopper);
  const rust = smoothstep(.619, .881, run.g.add(stripe).add(fine.mul(.19))).mul(weathering);
  const wet = weather.uRoadWetness.mul(grain.g.mul(.41).add(.59));
  const grime = dust.mul(.09).add(.104).mul(lower).mul(float(1).sub(f.w.mul(.82)));
  const soil = mix(paper, color(0x584535), grime);
  const skin = mix(soil, color(0x733c24), rust.mul(.64)).mul(float(1).sub(lower.mul(.29)))
    .mul(fine.mul(.116).add(dust.mul(.24)).add(1))
    .mul(shadow.oneMinus()).mul(stripe.mul(.72).sub(lower.mul(.28)).add(dust.mul(.55)).mul(weathering).add(1));
  // Recessed louvres and pressed stainless flutes, at real spacing.
  const y = p.y.mul(10.75);
  const relief = smoothstep(.17, .41, y.fract().sub(.5).abs()).mul(smoothstep(.14, .62, y.fwidth()).oneMinus());
  const flute = match(7), vent = match(6);
  const profile = float(1).add(relief.mul(flute.mul(.28).add(vent.mul(2.1))));
  const night = smoothstep(.41, 1.27, weather.uInteriorGlow);
  const lamp = uniform(role);
  const head = lamp.max(0).mul(match(3)), tail = lamp.negate().max(0).mul(match(4));
  // A glazed cab is reflective outside, clear when looking out from
  // the seat. Its mullions, wipers and dash surround remain in shot.
  m.maskNode = frontFacing.or(kind.notEqual(1));
  m.colorNode = skin.mul(profile).mul(float(1).sub(wet.mul(.14)))
    .mul(float(1).sub(match(3).mul(.74)).add(head.mul(.74)));
  m.metalnessNode = f.y;
  m.roughnessNode = f.x.add(rust.mul(.17)).add(fine.mul(.068)).sub(wet.mul(.125)).clamp(.08, .96);
  m.normalNode = bumpNormal(relief.mul(vent.mul(.009).add(flute.mul(.0048))).add(fine.mul(.00021)).add(weathering.mul(stripe).mul(.002)));
  m.emissiveNode = color(0xfff1ce).mul(head.mul(night.mul(3.8).add(2.66)))
    .add(color(0xff1a0a).mul(tail.mul(3.5)))
    .add(paper.mul(match(2).mul(night.mul(1.32).add(.045))))
    .add(paper.mul(match(8).mul(night.mul(.74).add(.31))))
    .add(paper.mul(match(9).mul(night.mul(.42).add(.127))))
    .add(ink.rgb.mul(ink.a).mul(match(5)).mul(night.mul(.109)));
  if (localReflections) {
    const coat = Fn(() => {
      const v = cameraPosition.sub(positionWorld), d = length(v);
      const light = vec3(0).toVar();
      If(f.w.greaterThan(.08).and(d.lessThan(72)), () => {
        const eye = normalize(v).toVar(), n = normalize(normalWorldGeometry).toVar();
        const r = reflect(eye.negate(), n).toVar();
        const sky = streetRadiance(weather, positionWorld, r, p.y.add(.3));
        const facing = dot(n, eye).abs().clamp().oneMinus().pow(3.4);
        const strength = facing.mul(.42).add(.157).add(wet.mul(.074)).add(f.y.mul(.13));
        const tint = mix(vec3(1), vec3(.58, .83, 1), smoothstep(.65, .95, f.w));
        light.assign(sky.mul(tint).mul(strength).mul(f.w).mul(smoothstep(72, 37, d).mul(.77).add(.23)));
      });
      return light;
    });
    m.emissiveNode = m.emissiveNode.add(coat());
  }
  m.userData.snow = .67;
  return m;
}

// The same enamel, numberboards and cabin glazing are used by several
// cars. Lay the illustration out once. Text is drawn locally by Lamp.
export function trainLettering() {
  const { map, tile } = lettering('Coachwork and station lettering', 1024, 1024);
  const swatch = new Map();
  const label = (value, ink = '#eeeae0', w = 128, h = 48) => {
    const key = [value, ink, w, h].join('/');
    if (!swatch.has(key)) swatch.set(key, tile(w, h, (c, u, v) => {
      print(c, value, u / 2, v * .5, u * .96, v * .87, ink);
    }));
    return swatch.get(key);
  };
  const panes = [];
  for (let i = 0; i < 5; i++) panes.push(tile(192, 112, (c, w, h) => {
    // Night light diffusers, luggage rack, slats and glimpses of
    // profiles across the aisle. Leave the outside corners dark.
    c.fillStyle = '#302f31'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#d39857'; c.fillRect(0, 6, w, 22);
    c.fillStyle = '#ffe6b8'; c.fillRect(2, 4, w, 5);
    c.fillStyle = '#735239'; c.fillRect(0, 24, w, 15);
    c.fillStyle = '#161c28'; c.fillRect(15, 34, w - 31, h);
    c.fillStyle = '#465361'; c.fillRect(21, 40, w - 43, 28);
    c.fillStyle = '#28272a'; c.fillRect(0, 18, w, 6);
    c.fillRect(64 + i * 17, 39, 5, 30);
    const oval = (x, y, a, b, tone) => {
      c.fillStyle = tone;
      c.beginPath(); c.ellipse(x, y, a, b, -.076, 0, Math.PI * 2); c.fill();
    };
    for (let j = 0; j < 3; j++) {
      const x = 68 * j - 14;
      if ([5, 2, 0, 6, 4][i] & (1 << j)) {
        const skin = j === 0 ? '#885741' : '#a97556';
        oval(x + 28, 48, 11, 14, skin);
        oval(x + 36, 51, 5, 3, skin);
        oval(x + 24, 43, 12, 12, '#292123');
        oval(x + 27, 82, 23, 24, i === 3 ? '#57302d' : '#212935');
        if (j === 0) oval(x + 14, 51, 6, 14, '#392422');
      }
      oval(x, 56, 17, 9, '#121924');
      c.fillStyle = '#1c2531'; c.fillRect(x - 17, 56, 34, 55);
      c.fillStyle = '#80776e'; c.fillRect(x - 13, 50, 25, 10);
      c.fillStyle = '#585256'; c.fillRect(x - 18, 68, 4, 31);
    }
    if (i === 1) {
      for (let j = 0; j < 41; j += 5) {
        c.fillStyle = j % 2 ? '#745537' : '#a5835e';
        c.fillRect(j, 0, 5, h);
      }
    }
    c.fillStyle = '#111a22'; c.fillRect(0, h - 11, w, 11);
  }));
  return { map, label, panes, tile };
}

// An outward-facing vertical panel viewed from either side of a car.
// Positive x faces a viewer whose right points toward the tail.
export function side(b, x, y, z, w, h, hex, finish, art) {
  const u = Math.sign(x) * w / 2, a = y - h / 2, c = y + h / 2;
  b.face([x, a, z + u], [x, a, z - u], [x, c, z - u], [x, c, z + u], hex, finish, art);
}
export function end(b, x, y, z, w, h, hex, finish, art) {
  const u = Math.sign(z) * w / 2, a = y - h / 2, c = y + h / 2;
  b.face([x - u, a, z], [x + u, a, z], [x + u, c, z], [x - u, c, z], hex, finish, art);
}
export function lamp(b, x, y, z, r, marker = false) {
  const s = Math.sign(z);
  b.rod([x, y, z - .042 * s], [x, y, z + .034 * s], r * 1.34, INK, IRON, 14);
  b.rod([x, y, z + .034 * s], [x, y, z + .061 * s], r * 1.14, RIM, POLISH, 14);
  b.rod([x, y, z + .061 * s], [x, y, z + .083 * s], r, marker ? 0x980b0d : 0xcac7b9, marker ? MARKER : HEAD, 16, r * .91);
}

export const AXLE = 1.07;
export function bogie(full) {
  const b = metalwork();
  const radius = .462, count = full ? 16 : 10;
  const cross = (ax, bx, z, r, hex, f, n = count) =>
    b.rod([ax, radius, z], [bx, radius, z], r, hex, f, n);
  b.box(1.98, .25, .65, 0, .673, 0, DARK, IRON);
  b.box(1.17, .394, .85, 0, .933, 0, INK, IRON);
  for (const s of [-1, 1]) {
    const z = s * AXLE;
    cross(-1.16, 1.16, z, .105, INK, IRON, 8);
    b.box(.92, .34, .445, 0, .525, z * .69, INK, IRON);
    b.box(.19, .237, 3.03, s * 1.05, .789, 0, DARK, IRON);
    b.box(.16, .152, 2.13, s * 1.079, .323, 0, CAST, IRON);
    b.box(.27, .16, .94, s * 1.097, .86, 0, 0x514842, IRON);
    for (const t of [-1, 1]) {
      cross(s * .69, s * .826, t * AXLE, radius, 0x5d5855, STEEL);
      if (full) {
        cross(s * .666, s * .696, t * AXLE, radius + .028, 0x484444, STEEL);
        cross(s * .827, s * .837, t * AXLE, radius - .052, 0x2c2625, IRON);
        cross(s * .838, s * .886, t * AXLE, .297, 0x473e39, IRON, 12);
        b.box(.147, .405, .194, s * 1.05, .535, t * 1.488, INK, IRON);
        b.rod([s * 1.13, .731, t * .79], [s * 1.13, .294, t * .45], .044, 0x68625a);
      }
      b.box(.282, .354, .417, s * 1.064, .496, t * AXLE, DARK, IRON);
      cross(s * 1.2, s * 1.252, t * AXLE, .14, 0x665d50, IRON, 10);
      cross(s * 1.253, s * 1.29, t * AXLE, .078, INK, STEEL, 8);
      const x = 1.115 * s;
      if (full) for (let j = 0; j < 4; j++) {
        const y = .407 + j * .087;
        b.rod([x, y, t * .192], [x, y + .056, t * .192], .111, 0x544c44, STEEL, 6, .098, false);
      }
    }
    b.box(.17, .39, .56, s * .999, .527, 0, INK, IRON);
  }
  const g = b.geometry();
  g.userData.shared = true;
  return g;
}

// The coupler meets its neighbour halfway across the one metre gap
// left by the railway simulation. Leave clearance for a curve.
export function underframe(b, L, full, low = false) {
  const h = L / 2;
  b.box(1.28, .284, L - .52, 0, 1.249, 0, INK, IRON);
  b.box(2.74, .156, L - .48, 0, 1.247, 0, 0x262424, IRON);
  for (const s of [-1, 1]) {
    b.box(.132, .16, L - .45, s * 1.381, 1.23, 0, DARK, IRON);
    b.box(1.81, .362, .528, 0, 1.018, s * (h - .364), INK, IRON);
    b.box(.278, .185, .79, 0, .922, s * (h + .17), 0x45382e, IRON);
    b.box(.37, .277, .23, s * .061, .922, s * (h + .437), 0x584638, IRON);
    b.box(.13, .29, .188, s * .153, .922, s * (h + .548), CAST, IRON);
    if (full) for (const t of [-1, 1]) {
      const a = [t * .47, .933, s * (h - .144)], c = [t * .415, .498, s * (h + .198)];
      b.rod(a, c, .036, INK, GASKET);
      b.rod(c, [t * .299, .55, s * (h + .488)], .039, INK, GASKET);
      b.box(.17, .076, .26, t * 1.175, 1.118, s * (h - .032), CAST, IRON);
    }
    if (low) b.box(.082, .144, L - 8.78, s * .57, 1.058, 0, 0x24211f, IRON);
  }
}

export function machinery(b, L, coach = false) {
  const w = coach ? 2.32 : 2.512, span = L - 8.92;
  b.box(w, .69, span * .916, 0, .792, 0, INK, IRON);
  const count = coach ? 5 : 3, d = span / count;
  for (let i = 0; i < count; i++) {
    const z = (i + .5 - count / 2) * d;
    const h = coach ? [.76, .64, .858, .735, .598][i] : .837;
    b.box(w + .056, h, d - .105, 0, 1.14 - h / 2, z, (i & 1) ? 0x3e4244 : 0x2d3031, IRON);
    for (const s of [-1, 1]) {
      b.box(.038, h - .12, .059, s * (w / 2 + .03), 1.13 - h / 2, z + .32 * d, 0x645c56, STEEL);
      b.box(.073, .059, .213, s * (w / 2 + .044), .957, z, 0x95938b, STEEL);
      if (!(i & 1)) side(b, s * (w / 2 + .032), 1.08 - h / 2, z, .46 * d, h * .52, 0x16191c, GRILLE);
    }
  }
  for (const s of [-1, 1]) {
    const x = s * (w / 2 + .126);
    b.rod([x, 1.052, -span / 2], [x, 1.052, span / 2], .04, 0x514a46);
    if (!coach) b.rod([x, .504, -span / 2], [x, .504, span / 2], .047, DARK);
  }
}

export function horns(b, x, y, z) {
  b.box(.5, .121, .2, x, y, z, DARK);
  for (let i = -1; i <= 1; i++) {
    const k = x + i * .15, h = y + .105 + (i ? 0 : .078), l = z + .248 + .05 * i;
    b.rod([k, h, z - .168], [k, h, l], .028, 0x676562, STEEL, 9, .089);
    b.rod([k, h, l], [k, h, l + .007], .078, INK, IRON, 9);
  }
}
