import * as THREE from 'three/webgpu';
import { If, Loop, Break, dot, float, length, max, min, mix, positionGeometry,
  smoothstep, step, uniform, uniformArray, vec2, vec3, vec4 } from 'three/tsl';
import { MIRROR_LIMIT, mirrorTraffic } from './mirror-traffic.js';

// A separate working set for the player's mirrors and for shop windows.
// Keep geometry, colour, headlights and silhouettes identical in both.
export function reflectedTraffic() {
  const row = () => uniformArray(Array.from({ length: MIRROR_LIMIT }, () => new THREE.Vector4()), 'vec4');
  const rows = { centres: row(), axes: row(), colours: row(), count: uniform(0, 'int') };
  const gather = mirrorTraffic(rows.centres.array, rows.axes.array, rows.colours.array);
  return { rows, gather };
}

// Intersect the view ray with a car's footprint. Only the nearest
// visible vehicle needs the glazing, lamps, tyres and body shading.
export function trafficInGlass(rows, scene, depth, dir, night, origin = null) {
  const p = origin ?? positionGeometry;
  const hit = vec4(0).toVar(), paint = vec4(0).toVar();
  Loop(MIRROR_LIMIT, ({ i }) => {
    If(i.greaterThanEqual(rows.count), () => { Break(); });
    const b = rows.centres.element(i), a = rows.axes.element(i);
    const f = a.yx, s = vec2(a.x, a.y.negate());
    const rel = p.xz.sub(b.xz);
    const q = vec2(dot(rel, s), dot(rel, f)).div(a.zw);
    const v = vec2(dot(dir.xz, s), dot(dir.xz, f)).div(a.zw);
    const inv = v.abs().max(.00001).reciprocal();
    const t = q.mul(inv).mul(step(vec2(0), v).mul(-2).add(1));
    const start = t.sub(inv), end = t.add(inv);
    const near = max(start.x, start.y).toVar(), far = min(end.x, end.y);
    If(near.lessThan(depth).and(near.greaterThan(.14)).and(near.lessThan(far)), () => {
      // At window height slide the ray over a tapered greenhouse.
      // Seen from the side, the ends meet the lower bonnet and boot.
      const tall = step(2.19, b.w);
      const up = dir.y.div(b.w), eyeY = p.y.sub(b.y).div(b.w);
      const h = up.mul(near).add(eyeY).toVar();
      const taper = smoothstep(.52, .99, h);
      const width = mix(.245, .068, tall).mul(taper);
      const setback = mix(.48, .048, tall).mul(taper.sqrt());
      const limits = vec2(width, setback).mul(inv);
      const from = start.add(limits), to = end.sub(limits);
      const d = max(from.x, from.y);
      const lateral = step(from.y, from.x);
      const coord = q.add(v.mul(d));
      const cap = float(.54).sub(eyeY).div(up.min(-.0001));
      const bonnet = h.greaterThan(.54).and(tall.lessThan(.5)).and(up.lessThan(0))
        .and(cap.lessThan(min(d, far))).and(cap.lessThan(depth));
      const x = mix(coord.x, coord.y, lateral);
      const roof = smoothstep(.62, 1, x.abs()).mul(.212).oneMinus();
      const body = h.greaterThan(-.078).and(h.lessThan(roof)).and(d.lessThan(depth))
        .and(d.lessThan(min(to.x, to.y)));
      If(bonnet.or(body), () => {
        hit.assign(vec4(x, bonnet.select(.558, h), lateral, coord.y));
        paint.assign(rows.colours.element(i));
        depth.assign(bonnet.select(cap, d));
      });
    });
  });
  If(hit.y.notEqual(0), () => {
    const x = hit.x.abs(), h = hit.y, front = step(0, hit.w);
    const light = night.mul(-.869).add(1);
    const shine = smoothstep(.43, .55, h).mul(smoothstep(.615, .56, h)).add(smoothstep(.87, 1, h));
    const body = paint.rgb.mul(h.mul(.33).add(.208)).add(.018)
      .add(shine.mul(vec3(.127, .158, .184))).mul(light);
    const bar = smoothstep(.57, .65, h).mul(smoothstep(.92, .858, h)).mul(smoothstep(.817, .692, x))
      .mul(hit.z.mul(step(x, .056)).oneMinus());
    const glass = vec3(.054, .095, .129).mul(light).mul(h.mul(1.4).sub(.42)).add(shine.mul(.027));
    const tyre = smoothstep(.127, .162, h).add(step(.54, x).mul(step(x, .91))).clamp();
    const trim = mix(body, glass, bar);
    const end = hit.z.oneMinus();
    const grille = step(.254, h).mul(step(h, .461)).mul(step(x, .494)).mul(end).mul(front);
    const plate = step(.268, h).mul(step(h, .369)).mul(step(x, .184)).mul(end).mul(front.oneMinus());
    const bumper = mix(vec3(.009), trim, step(.183, h).mul(grille.oneMinus())).add(light.mul(plate).mul(.46));
    const wheel = length(vec2(x.sub(.613).mul(1.52), h.sub(.198)));
    const rubber = mix(vec3(.012), vec3(.16), smoothstep(.101, .068, wheel).mul(light));
    const cover = mix(bumper, rubber, smoothstep(.188, .149, wheel).mul(hit.z));
    const lens = smoothstep(.51, .646, x).mul(smoothstep(.993, .882, x))
      .mul(smoothstep(.31, .384, h)).mul(smoothstep(.51, .449, h)).mul(end);
    const beam = mix(vec3(.84, .017, .006), vec3(1, .92, .79), front);
    const powered = origin ? paint.a.max(0) : paint.a;
    const lamp = beam.mul(lens).mul(powered.mul(night.mul(2.7).add(.42)).add(.081));
    const occlusion = smoothstep(-.078, .021, h).mul(smoothstep(1, .67, x).mul(.32).add(.39));
    const shape = mix(scene.mul(occlusion.oneMinus()), cover.add(lamp), tyre.mul(smoothstep(-.01, .028, h)));
    const fade = origin ? paint.a.abs().mul(smoothstep(33, 18, depth)).oneMinus() : smoothstep(37, 58, depth);
    scene.assign(mix(shape, scene, fade));
  });
}
