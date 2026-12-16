import * as THREE from 'three/webgpu';
import {
  Fn, If, Loop, Break, mix, float, vec2, vec3, vec4, smoothstep, length, max, exp, dot, cross, dFdx, dFdy,
  texture, uniform, reference, screenUV, getViewPosition, textureSize, screenCoordinate,
  rtt, interleavedGradientNoise
} from 'three/tsl';
import { townGlow, TOWN_X0, TOWN_Z0, TOWN_SIZE } from './town-map.js';
import { groundHeightNode } from './terrain.js';
import { cloudLayer } from './clouds.js';
import { cloudTransmission } from './lighting.js';

// Beyond the last shadow cascade the sun used to shine through whole
// blocks. Trace a softer silhouette against the same surveyed roof heights
// used by the upper windows, only on distant pixels of the final image.
function distantShade(p, normal, sun, fog) {
  // Step out of the footprint before sampling a wall so the coarse
  // edge of its own roof cannot shade a sun-facing window.
  const uv = p.xz.add(normal.xz.mul(2.3)).sub(vec2(TOWN_X0, TOWN_Z0)).div(TOWN_SIZE);
  const flat = length(sun.xz).max(0.001);
  const direction = sun.xz.div(flat.mul(TOWN_SIZE)).toVar();
  const rise = sun.y.div(flat).max(0.075).toVar();
  const height = p.y.sub(groundHeightNode(p.xz)).max(0).toVar();
  const peak = float(0).toVar();
  Loop(11, ({ i }) => {
    const k = float(i);
    const run = k.add(1).mul(k.mul(1.26).add(3.5));
    const h = height.add(rise.mul(run)).toVar();
    If(h.greaterThan(127.5), () => { Break(); });
    const roof = texture(townGlow, uv.add(direction.mul(run))).level(0).b.mul(127.5);
    const shade = smoothstep(0.4, run.mul(0.075).add(4.1), roof.sub(h));
    peak.assign(max(peak, shade));
    If(peak.greaterThan(0.99), () => { Break(); });
  });
  return peak.mul(exp(fog.mul(-1.35)));
}

// Integrate the sunlit length of the air along each camera ray. Both
// cascades already include the correct silhouettes, even for a tree or
// a building casting across the shot from outside the picture.
function airLight(lighting, scale, day, sun, point, world) {
  const shadow = lighting.sunLight.shadow;
  const a = uniform(shadow.getMatrix(0)), b = uniform(shadow.getMatrix(1));
  const split = uniform(shadow._cascadeData[0]);
  // The first post pass is built with an empty scene to establish MSAA.
  // Its bindings need a comparison texture before the atlas exists.
  const empty = new THREE.DepthTexture(1, 1);
  empty.compareFunction = THREE.GreaterEqualCompare;
  const atlas = texture(empty);
  const active = uniform(0).onRenderUpdate(({ renderer }) => {
    const map = shadow.map?.depthTexture;
    atlas.value = map || empty;
    return map && renderer.shadowMap.enabled ? 1 : 0;
  });
  const steps = 20, reach = 112;
  const light = Fn(() => {
    const p = point.toVar();
    const size = length(p).max(0.0001).toVar();
    const ray = world.mul(vec4(p.div(size), 0)).toVar();
    const span = size.min(reach).toVar();
    const sum = float(0).toVar();
    const mu = dot(ray.xyz, sun).max(0).toVar();
    If(active.mul(day).greaterThan(0.001).and(mu.greaterThan(0.34)), () => {
      const origin = world.mul(vec4(0, 0, 0, 1));
      const nearStart = a.mul(origin).xyz.toVar(), farStart = b.mul(origin).xyz.toVar();
      const nearDir = a.mul(ray).xyz.toVar(), farDir = b.mul(ray).xyz.toVar();
      // A stable, interleaved offset distributes the samples between
      // neighbouring rays. More of them go to the first few metres.
      // Sample an exponential distribution of dust close to the
      // viewer. This makes a bright gap between two trunks visible
      // without whitening an entire distant street or skyline.
      const mass = exp(span.mul(-1 / 14)).oneMinus().toVar();
      const phase = interleavedGradientNoise(screenCoordinate).toVar();
      const axis = p.z.negate().div(size);
      Loop(steps, ({ i }) => {
        const f = float(i).add(phase).div(steps);
        const t = f.mul(mass).oneMinus().log().mul(-14).toVar();
        const near = nearStart.add(nearDir.mul(t)), far = farStart.add(farDir.mul(t));
        const q = t.mul(axis).lessThan(split.y).select(near, far).toVar();
        const visible = atlas.sample(vec2(q.x, q.y.oneMinus())).compare(q.z).r;
        sum.addAssign(visible);
      });
    });
    return vec4(sum.div(steps), span, 0, 1);
  })();
  const volume = rtt(light, null, null, {
    resolutionScale: 0.4 * scale, format: THREE.RGFormat, depthBuffer: false
  });
  volume.name = 'Sunlit air';
  const tint = uniform(lighting.sunLight.color);
  const rays = Fn(() => {
    const p = point.toVar();
    const size = length(p).max(0.0001).toVar(), span = size.min(reach);
    const ray = world.mul(vec4(p.div(size), 0)).xyz;
    const mu = dot(ray, sun).max(0).toVar();
    const gain = smoothstep(0.34, 1, mu).mul(0.35).add(mu.pow(10).mul(2.6)).add(mu.pow(45).mul(3.1));
    // Upsample by distance, keeping long shafts behind the car, people
    // and nearby branches. A neighbour may never extend the ray.
    const texel = vec2(0.68).div(vec2(textureSize(volume, 0)));
    let light = float(0), weight = float(0.012);
    for (const x of [-1, 1]) for (const y of [-1, 1]) {
      const pair = volume.sample(screenUV.add(texel.mul(vec2(x, y)))).rg.toVar();
      const gap = pair.y.sub(span).abs().div(span.add(3));
      const w = smoothstep(0.12, 0.61, gap).oneMinus().toVar();
      light = light.add(pair.x.mul(w));
      weight = weight.add(w);
    }
    const visible = light.div(weight).clamp();
    const cloud = cloudTransmission(cloudLayer.field, lighting.cloudCover, lighting.sky.cloudDensity,
      world.mul(vec4(0, 0, 0, 1)).xz);
    const dust = exp(span.mul(-1 / 14)).oneMinus().mul(140);
    const scatter = lighting.uFogDensity.min(0.00065).mul(dust).mul(day).mul(cloud);
    return mix(tint, vec3(1), 0.15).mul(visible.mul(gain).mul(scatter));
  })();
  return { volume, rays, dispose() { volume.dispose(); empty.dispose(); } };
}

export function citySunlight(camera, depth, lighting, scale = 1) {
  const world = uniform(camera.matrixWorld), inv = uniform(camera.projectionMatrixInverse);
  const sun = uniform(lighting.sunLight.position);
  const power = reference('intensity', 'float', lighting.sunLight);
  const day = smoothstep(0.55, 5.6, power).mul(lighting.uNightFactor.oneMinus()).mul(lighting.uUnder.oneMinus());
  const reach = reference('far', 'float', lighting.sunLight.shadow.camera);
  // The map is painted just after play starts. Ease it in once, not
  // whenever the camera crosses a block or changes its view.
  const painted = uniform(0).onRenderUpdate(() => {
    const at = townGlow.userData.paintedAt;
    return at === undefined ? 0 : Math.min(1, (performance.now() - at) / 950);
  });
  const point = getViewPosition(screenUV, depth.sample(screenUV).level(0).r, inv);
  const shade = Fn(() => {
    const v = point.toVar();
    const z = v.z.negate();
    const n = cross(dFdx(v), dFdy(v)).toVar();
    const facing = dot(n, v).greaterThan(0).select(n.negate(), n);
    const normal = world.mul(vec4(facing.div(length(n).max(1e-10)), 0)).xyz.toVar();
    const receives = smoothstep(0.025, 0.38, dot(normal, sun));
    const weight = smoothstep(reach.mul(0.88), reach.mul(1.04), z)
      .mul(smoothstep(1500, 2650, z).oneMinus()).mul(day).mul(receives).mul(painted).toVar();
    const factor = float(0).toVar();
    If(weight.greaterThan(0.001), () => {
      const p = world.mul(vec4(v, 1)).xyz.toVar();
      factor.assign(distantShade(p, normal, sun, lighting.uFogDensity.mul(length(v))).mul(weight));
    });
    // Preserve the sky fill, strongest in the blue channel.
    return vec3(1).sub(vec3(0.55, 0.49, 0.36).mul(factor));
  })();
  return { shade, ...airLight(lighting, scale, day, sun, point, world) };
}
