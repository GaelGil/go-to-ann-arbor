// All the park furniture shares one set of finishes. The plate artwork,
// patina and screw heads stay on their respective parts as they tumble.
import * as THREE from 'three/webgpu';
import {
  attribute, color, float, mix, normalGeometry, normalWorldGeometry, positionGeometry, positionLocal,
  smoothstep, step, texture, vec2, vec3
} from 'three/tsl';
import { gravel, bumpNormal } from './surface-tile.js';
import { LAMP_PITCH } from './pavilion-sites.js';
import { sawnTimber } from './timber.js';

export const cast = { rough: .43, metal: .28 };
export const enamel = { rough: .35, metal: .12 };
export const zinc = { rough: .31, metal: .61 };
export const brass = { rough: .36, metal: .59 };
export const flat = { rough: .83, metal: 0 };
export const satin = { rough: .52, metal: .02 };
export const board = { kind: 1, rough: .79, metal: 0 };
export const post = { kind: 2, rough: .75, metal: 0 };
export const badge = { kind: 3, rough: .43, metal: .06 };
export const shade = { kind: 4, rough: .26, metal: .02 };
export const slab = { kind: 5, rough: .88, metal: 0 };
export const sheet = { kind: 6, rough: .46, metal: .27 };

// The culler splits large batches by cell. Keep the ground samples
// on the same geometry so each chunk gets the corresponding subset.
export function fitSupports(geo, frames) {
  const foot = new Float32Array(frames.length * 4), seat = new Float32Array(frames.length * 4);
  frames.forEach(({ feet, y, seed, padPosition }, i) => {
    foot.set(feet, i * 4);
    seat[4 * i] = y;
    seat[4 * i + 1] = seed;
    // Tables share the light field of the shelter above them.
    seat[4 * i + 2] = padPosition?.[0] ?? 0;
    seat[4 * i + 3] = padPosition?.[1] ?? 32;
  });
  geo.setAttribute('footing', new THREE.InstancedBufferAttribute(foot, 4));
  geo.setAttribute('parkSeat', new THREE.InstancedBufferAttribute(seat, 4));
}

export function parkFinish(city, atlas, fine, pavilion = false) {
  const m = new THREE.MeshStandardNodeMaterial();
  // Only mounting shoes bend. The rigid low-detail mesh is also
  // the shadow silhouette, following the same knockdown transform.
  m.userData.rigidShadow = true;
  const p = positionGeometry, setup = attribute('parkSeat', 'vec4'), seed = setup.y;
  const d = attribute('footing', 'vec4'), right = smoothstep(-.21, .21, p.x);
  const offset = mix(mix(d.x, d.y, right), mix(d.z, d.w, right), step(0, p.z));
  // Keep the top rigid. Release the anchored feet when the object
  // is knocked over (instance rotation or vertical displacement).
  const loose = smoothstep(.01, .128, positionLocal.y.sub(p.y).sub(setup.x).abs());
  const foot = smoothstep(.076, .285, p.y).oneMinus();
  m.positionNode = positionLocal.add(vec3(0, offset.mul(foot).mul(loose.oneMinus()), 0));

  const f = attribute('finish', 'vec4'), base = attribute('color', 'vec3');
  const kind = f.z.mul(255).round(), is = k => float(kind.equal(k));
  const timber = is(1).add(is(2)), light = is(4);
  const ink = texture(atlas), paper = mix(base, ink.rgb, ink.a.mul(is(3)));
  const up = normalWorldGeometry.y.max(0);
  // A single instance seed offsets the grain, silvering and age of
  // adjacent benches. The knot pattern runs along the cut of each board.
  const along = mix(p.x, p.y, is(2)), across = mix(p.z.sub(p.y), p.x.add(p.z), is(2));
  const t = texture(sawnTimber(), vec2(along.mul(.42).add(seed), across.mul(1.28).add(seed.mul(9.73))));
  const cap = is(1).mul(step(.995, normalGeometry.x.abs()));
  const grain = mix(t.r.sub(.53), t.r.sub(.64).mul(.29), cap);
  const end = smoothstep(.805, .916, p.x.abs()).mul(is(1));
  const checks = smoothstep(.66, .88, t.a).mul(end);
  const silver = smoothstep(.32, .82, t.b).mul(.27).add(seed.mul(.24)).add(end.mul(.088));
  const wood = mix(base, color(0xb1a18b), silver)
    .mul(grain.mul(1.24).add(1.08).sub(checks.mul(.61)).sub(end.mul(.152)));
  let body = mix(paper, wood, timber);
  let variation = grain.mul(.05);
  if (fine) {
    const t2 = texture(gravel(), vec2(p.x.add(p.z.mul(.857)), p.y.add(p.z.mul(-.68))).mul(1.2).add(seed));
    const dust = t2.g.sub(.5), grit = t2.b.sub(.5);
    variation = dust.mul(.139).add(grit.mul(.15));
    const relief = t.g.sub(.5).mul(.0011).sub(checks.mul(.0014)).mul(cap.oneMinus());
    m.normalNode = bumpNormal(mix(grit.mul(.00035), relief, timber));
  }
  const exposed = pavilion ? is(6) : step(16, setup.w);
  const wet = city.uRoadWetness.mul(up.mul(.59).add(.41)).mul(exposed);
  const grime = smoothstep(.015, .225, p.y).oneMinus().mul(pavilion ? is(5).oneMinus() : 1);
  const patina = float(1.036).sub(seed.mul(.14)).sub(grime.mul(.37)).add(variation);
  body = body.mul(patina).mul(float(1).sub(wet.mul(timber.mul(.19).add(.17))));
  const night = smoothstep(.45, 1.23, city.uInteriorGlow);
  let glow = body.mul(light).mul(night.mul(2.37));
  let rough = f.x.add(variation).add(grime.mul(.14)).sub(wet.mul(.25));
  let metal = f.y;
  if (pavilion) {
    const seam = axis => {
      const cell = axis.div(2.02).add(.5).fract().sub(.5).abs();
      const pixel = axis.fwidth().mul(.5).max(.0002);
      return smoothstep(.002, pixel.add(.003), cell).oneMinus().mul(float(.004).div(pixel).min(1));
    };
    const under = is(5).mul(up), joint = seam(p.x).max(seam(p.z)).mul(under);
    const snow = city.uSnow.mul(smoothstep(.43, .83, up)).mul(is(6));
    body = mix(body.mul(float(1).sub(joint.mul(.54)).add(under.mul(variation).mul(3.52))),
      color(0xd9e2e9).mul(variation.add(.98)), snow);
    rough = mix(rough, float(.89), snow);
    metal = metal.mul(snow.oneMinus());
  }
  // The same warm pools fall on both the slab and the furniture.
  const lampX = pavilion ? p.x : p.x.add(setup.z);
  const lampZ = pavilion ? p.z : p.z.add(setup.w);
  const dx = lampX.div(LAMP_PITCH).add(.5).fract().sub(.5).mul(LAMP_PITCH);
  const radius2 = dx.pow2().add(lampZ.pow2());
  const pool = smoothstep(.2, 11.4, radius2).oneMinus().mul(.485).add(.053);
  const low = pavilion ? smoothstep(2.4, 3.56, p.y).oneMinus() : up.mul(.7).add(.3);
  const spill = low.mul(exposed.oneMinus()).mul(pool).mul(night);
  glow = glow.add(body.mul(vec3(1, .726, .414)).mul(spill));
  m.colorNode = body;
  m.metalnessNode = metal;
  m.roughnessNode = rough.clamp(.17, .97);
  m.emissiveNode = glow;
  return m;
}
