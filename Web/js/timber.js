// Boards keep their grain and end checks when bent to a bank, rotated
// with a bench or instanced along a dock. No per-board material changes.
import * as THREE from 'three/webgpu';
import { attribute, color, float, mix, smoothstep, texture, uv, vec2, vec3, vec4 } from 'three/tsl';
import { surfaceGrain, surfaceTile, bumpNormal } from './surface-tile.js';

let tile;
export function sawnTimber() {
  if (tile) return tile;
  const { noise, rand } = surfaceGrain(44819);
  const n = 512, data = new Uint8ClampedArray(n * n * 4);
  const eyes = Array.from({ length: 11 }, () => [.09 + rand() * .82, .05 + rand() * .9, .7 + .7 * rand()]);
  for (let j = 0; j < n; j++) {
    const v = j / n, row = eyes.filter(e => Math.abs(e[1] - v) < .088);
    for (let i = 0; i < n; i++) {
      const u = i / n, o = (j * n + i) * 4;
      // Annual rings deflect around elliptical knots. The grain, pores
      // and a wash of silvering share one filtered texture lookup.
      let w = v + noise(u, v, 2, 8) * .034 + noise(u, v, 8, 16) * .004;
      let heart = 0;
      for (const [a, b, s] of row) {
        const x = (u - a) * 53 / s, y = (v - b) * 73 / s;
        const r = x * x + y * y;
        if (r > 24) continue;
        w += Math.exp(-r * .24) * y * .008;
        heart += Math.exp(-r * .8) * (.78 + .22 * Math.sin(15 * r));
      }
      const late = Math.sin(2 * Math.PI * (w * 71 + noise(u, w, 2, 32) * .83));
      const fleck = rand() - .5, fibre = noise(u, w, 8, 128) - .5;
      const ridges = .31 * fibre + .053 * late - .16 * Math.max(0, late) ** 7;
      data[o] = 139 + (ridges + fleck * .17 - heart * .35) * 255;
      data[o + 1] = 130 + (ridges * .67 + fleck * .27 - heart * .22) * 255;
      data[o + 2] = 255 * (.62 * noise(u, v, 4, 16) + .38 * noise(u, w, 32, 128));
      data[o + 3] = 255 * (.56 * noise(u, w, 4, 64) + .44 * rand());
    }
  }
  tile = surfaceTile('Sawn timber', new Uint8Array(data.buffer), n, 4);
  return tile;
}

// Call on a box before placing it. Record the position along and across
// its length, a stable cut in the roll and the length in metres.
export function board(g, seed, length, grainZ = false, nails = true) {
  const { width, depth } = g.parameters;
  const p = g.attributes.position, a = new Float32Array(p.count * 4);
  const phase = seed * .618033989 % 1;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) / width, z = p.getZ(i) / depth;
    a[i * 4] = grainZ ? z : x;
    a[i * 4 + 1] = grainZ ? x : z;
    a[i * 4 + 2] = phase;
    a[i * 4 + 3] = nails ? length : -length;
  }
  g.setAttribute('board', new THREE.BufferAttribute(a, 4));
  return g;
}

// Fixed stock up to 4 m long, in four normalized bytes. Used for
// thousands of simple planks with only corner vertices.
function compactStock() {
  const b = attribute('board', 'vec4');
  return vec4(b.xy.sub(.5), b.z, b.w.mul(4));
}

export function timberMaterial(weather, tint = 0x907052, run = false, { compact = false, screw = .093 } = {}) {
  const mat = new THREE.MeshStandardNodeMaterial({ side: run ? THREE.DoubleSide : THREE.FrontSide });
  // Long trail decks use one strip, with continuous texture coordinates
  // to keep the mips stable at every joint between boards.
  const b = run ? vec4(uv().x, uv().y.fract().sub(.5), uv().y.floor().mul(.618034).fract(), 1.8)
    : compact ? compactStock() : attribute('board', 'vec4');
  const length = b.w.abs();
  const texCoord = run ? uv().mul(vec2(.71, .117))
    : vec2(b.x.mul(length).mul(.37).add(b.z), b.y.mul(.15).add(b.z.mul(9.2)));
  const t = texture(sawnTimber(), texCoord);
  const v = b.y.abs(), end = float(.5).sub(b.x.abs()).mul(length);
  const detail = run ? smoothstep(.09, .72, uv().y.fwidth()).oneMinus() : float(1);
  const shade = b.z.sub(.5).mul(.208).mul(detail).add(1);
  const silver = smoothstep(.36, .82, t.b).mul(.66);
  const cut = smoothstep(0, .11, end).oneMinus();
  const check = smoothstep(.72, .87, t.a).mul(cut);
  const bevel = smoothstep(.441, .493, v).mul(detail);
  const channel = smoothstep(run ? .447 : .475, .5, v).mul(detail);
  const relief = t.g.sub(.5).mul(.0014).sub(bevel.mul(.0016)).sub(check.mul(.001));
  const surface = mix(color(tint), color(0xa19783), silver)
    .mul(t.r.sub(.54).mul(1.34).add(1)).mul(shade)
    .mul(float(1).sub(channel.mul(run ? .84 : .32)).add(bevel.mul(.09)).sub(cut.mul(.17)).sub(check.mul(.53)));
  // Two recessed screws over each stringer, filtered away with distance.
  const d = vec2(end.sub(screw), v.sub(.257).mul(.15)).length();
  const small = d.fwidth().max(.0004);
  const close = smoothstep(.003, .023, small).oneMinus().mul(b.w.greaterThan(0).select(1, 0));
  const inset = smoothstep(.007, small.add(.01), d).oneMinus().mul(close);
  const pin = smoothstep(.003, small.add(.0055), d).oneMinus().mul(close);
  const wet = smoothstep(.08, .96, weather.uRoadWetness).mul(t.b.mul(.36).add(.64));
  mat.colorNode = mix(surface.mul(float(1).sub(wet.mul(.4))).mul(inset.mul(-.84).add(1)), vec3(.24, .235, .219), pin);
  mat.metalnessNode = pin.mul(.8);
  mat.roughnessNode = float(.81).sub(wet.mul(.55)).sub(pin.mul(.15)).add(t.g.sub(.5).mul(.12)).max(.16);
  mat.normalNode = bumpNormal(relief.sub(inset.mul(.002)).add(pin.mul(.0014)));
  return mat;
}

// Cylindrical piles keep a local cross section for rings on the cap.
// The shaft carries the same fibres vertically down into the darker,
// water-stained portion of the post.
export function pileSurface(g, x, y, z) {
  const p = g.attributes.position, a = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    a[i * 3] = p.getX(i) - x;
    a[i * 3 + 1] = y - p.getY(i);
    a[i * 3 + 2] = p.getZ(i) - z;
  }
  g.setAttribute('pile', new THREE.BufferAttribute(a, 3));
  return g;
}

export function pileMaterial(weather) {
  const mat = new THREE.MeshStandardNodeMaterial();
  const p = attribute('pile', 'vec3');
  const end = smoothstep(.006, .067, p.y).oneMinus();
  const a = texture(sawnTimber(), vec2(p.y.mul(.47), p.x.add(p.z.mul(.81)).mul(1.38)));
  const rings = p.xz.length().add(a.g.mul(.0031)).mul(631).sin();
  const damp = smoothstep(.58, .94, p.y.add(a.b.mul(.29))).add(weather.uRoadWetness.mul(.47)).min(1);
  const base = mix(color(0x644b33).mul(a.r.mul(1.43).add(.23)), color(0x917352).mul(rings.mul(.19).add(.94)), end);
  mat.colorNode = base.mul(float(1).sub(damp.mul(.56)));
  mat.normalNode = bumpNormal(a.g.mul(.0026).add(rings.mul(end).mul(.00019)));
  mat.roughnessNode = mix(.86, .49, damp);
  return mat;
}
