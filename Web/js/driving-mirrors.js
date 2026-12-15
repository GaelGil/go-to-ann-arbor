// Three small reflecting surfaces on one mesh. The desktop shader
// uses the same local field as the car's paint. Low tiers keep a sky
// gradient and the nearby traffic without tracing the town.
import * as THREE from 'three/webgpu';
import {
  Fn, If, Loop, Break, cameraPosition, color, dot, float, length, max, min, mix, modelWorldMatrix,
  normalize, positionGeometry, positionWorld, smoothstep, step, uniform, uniformArray, uv, vec2, vec3, vec4
} from 'three/tsl';
import { cityUniforms as u } from './tsl-materials.js';
import { localReflections, streetRadiance, groundSky } from './street-reflections.js';
import { skylineRadiance } from './skyline-reflections.js';
import { laneWearAt, paintAt } from './lane-wear.js';
import { MIRROR_LIMIT, mirrorTraffic } from './mirror-traffic.js';

function mirrorFaces(spec, shape, l) {
  const positions = [], tex = [], index = [];
  const panel = (x, y, z, w, h, a) => {
    const n = positions.length / 3;
    for (const [i, j] of [[1,-1], [-1,-1], [-1,1], [1,1]]) {
      positions.push(x + i * w * Math.cos(a), y + j * h, z - i * w * Math.sin(a));
      tex.push((1 - i) * .5, (1 - j) * .5);
    }
    index.push(n, n + 1, n + 2, n, n + 2, n + 3);
  };
  if (l.mirror) panel(0, l.mirror.y, l.mirror.z - .014, .111, .0275, 0);
  const [sx, sy, sz] = spec.mirrorScale || [1, 1, 1];
  const z = spec.cabin.cowl - .17, c = shape.cabin(z);
  const d = .0425 * sz + .0018;
  for (const sign of [-1, 1]) {
    const a = sign * .12;
    panel(sign * (c.beltX + .15) - d * Math.sin(a), c.beltY + .085,
      z - .02 - d * Math.cos(a), .0852 * sx, .045 * sy, a);
  }
  const g = new THREE.BufferGeometry();
  g.setIndex(index);
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(tex, 2));
  g.computeVertexNormals();
  return g;
}

// Intersect the view ray with a car's footprint. Only the nearest
// visible vehicle needs the glazing, lamps, tyres and body shading.
function trafficInGlass(rows, scene, depth, dir, night) {
  const p = positionGeometry;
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
    const lamp = beam.mul(lens).mul(paint.a.mul(night.mul(2.7).add(.42)).add(.081));
    const occlusion = smoothstep(-.078, .021, h).mul(smoothstep(1, .67, x).mul(.32).add(.39));
    const shape = mix(scene.mul(occlusion.oneMinus()), cover.add(lamp), tyre.mul(smoothstep(-.01, .028, h)));
    scene.assign(mix(shape, scene, smoothstep(37, 58, depth)));
  });
}

export function mirrorKit() {
  const row = () => uniformArray(Array.from({ length: MIRROR_LIMIT }, () => new THREE.Vector4()), 'vec4');
  const rows = { centres: row(), axes: row(), colours: row(), count: uniform(0, 'int') };
  const gather = mirrorTraffic(rows.centres.array, rows.axes.array, rows.colours.array);
  const m = new THREE.MeshBasicNodeMaterial();
  const p = positionGeometry;
  const lateral = step(.37, p.x.abs()), sign = lateral.mul(p.x.sign());
  const f = vec2(.5).sub(uv());
  const edge = f.abs().sub(vec2(.408, .339));
  m.maskNode = length(max(edge, vec2(0)).mul(vec2(1.76, 1))).lessThan(.161);
  m.colorNode = Fn(() => {
    // The outside mirrors point into the adjacent lanes. Preserve
    // handedness and give the glass a little convexity at the edges.
    const plane = mix(vec2(.986, .25), vec2(.776, .442), lateral);
    const slope = f.mul(plane).mul(dot(f, f).mul(.14).add(1));
    const dir = vec3(slope.x.add(sign.mul(.31)), slope.y.sub(.036), -1);
    const ray = modelWorldMatrix.mul(vec4(dir, 0)).xyz;
    const r = normalize(ray);
    const night = smoothstep(.41, 1.37, u.uInteriorGlow);
    const wall = float(69).toVar();
    const scene = mix(mix(vec3(.13), vec3(.009), night), u.uSkyHorizonColor, smoothstep(-.061, .018, r.y)).toVar();
    if (localReflections) {
      // The block field covers the first 66 m. Behind it, keep the
      // silhouette of the neighbouring blocks in the distant haze.
      const level = normalize(vec3(ray.x, dir.y, ray.z));
      const far = skylineRadiance(u, positionWorld, level, p.y);
      scene.assign(streetRadiance(u, positionWorld, level, p.y, wall, far));
      // Use the car's tangent plane, so a grade or a bank doesn't
      // tip the road out from under the reflected traffic. Keep the
      // sky and the walls above this horizon.
      const t = p.y.div(dir.y.negate().max(.009));
      const road = positionWorld.add(ray.mul(t)).toVar();
      const lane = laneWearAt(road.xz), paint = paintAt(road.xz);
      if (lane && paint) {
        const wet = u.uRoadWetness, snow = u.uSnow;
        const wear = lane.g.mul(.74).sub(lane.r.mul(.33));
        const base = vec3(.144, .138, .137).mul(wear.add(1)).mul(wet.mul(-.56).add(1));
        const dirt = snow.mul(lane.r.mul(-.48).add(.92)).clamp();
        const lined = mix(base, vec3(.81, .52, .064), paint.r.mul(.84));
        const surface = mix(mix(lined, vec3(.601, .59, .54), paint.g.mul(.82)), vec3(.72, .76, .83), dirt);
        const shade = groundSky(u, road).mul(night.mul(-.9).add(1));
        const shine = wet.mul(.22).mul(snow.oneMinus()).mul(smoothstep(.31, .041, dir.y.negate()));
        const ground = surface.mul(shade).add(u.uSkyHorizonColor.mul(shine));
        const range = t.mul(length(dir.xz));
        const floor = smoothstep(47, 17, range).mul(smoothstep(-.6, .42, wall.sub(range)));
        scene.assign(mix(scene, ground, floor));
      }
    }
    const depth = wall.div(length(dir.xz)).toVar();
    If(length(positionWorld.sub(cameraPosition)).lessThan(4), () => {
      trafficInGlass(rows, scene, depth, dir, night);
    });
    const edge = smoothstep(.19, .48, dot(f, f));
    const strip = smoothstep(.011, .17, dir.y);
    const glare = mix(vec3(.66, .735, .802), vec3(.48, .542, .61), strip);
    return scene.mul(glare).mul(edge.mul(-.29).add(1)).add(color(0x0c151a));
  })();
  return {
    material: m, rows,
    update(cm, traffic, other) {
      rows.count.value = cm.viewInside && cm.activeMode === 'car' ? gather(cm, traffic, other) : 0;
    }
  };
}

export { mirrorFaces };
