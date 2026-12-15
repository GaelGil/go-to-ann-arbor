// Reflected city at upper floors, including the streets behind the
// camera. Trace only in plan against the roof heights in paintTown's
// existing night map. The farther samples see whole blocks at a time.
import { Fn, If, Loop, Break, vec2, vec3, float, dot, mix, max, fract, floor,
  smoothstep, length, texture, sin, step, normalize, reflect, cameraPosition,
  normalWorldGeometry, positionWorld } from 'three/tsl';
import { townColor, townGlow, TOWN_X0, TOWN_Z0, TOWN_SIZE, TOWN_PX } from './town-map.js';
import { skyLight } from './street-reflections.js';

const mapUV = point => point.sub(vec2(TOWN_X0, TOWN_Z0)).div(TOWN_SIZE);

// Outside light reaches the eye independently of the lighting on the
// facade. Trace only where the pane is visible and still large enough
// for the shape of a building to be seen. A little convexity and tilt
// in each sheet shift the same skyline across neighbouring mullions.
export function windowReflection(u, coverage, view, uv, variation, height, range) {
  return Fn(() => {
    const result = vec3(0).toVar();
    If(coverage.greaterThan(0.01), () => {
      const n = normalWorldGeometry;
      const tangent = vec3(n.z, 0, n.x.negate());
      const bow = uv.sub(0.5).mul(0.017).add(variation.sub(0.5).mul(0.013));
      const glass = normalize(n.add(tangent.mul(bow.x)).add(vec3(0, bow.y, 0)));
      const r = reflect(view.negate(), glass);
      const weight = smoothstep(range, range * 0.62, length(positionWorld.sub(cameraPosition)));
      const sky = mix(u.uSkyHorizonColor, u.uSkyTopColor, smoothstep(0, 0.78, r.y))
        .mul(smoothstep(-0.16, 0.24, r.y).mul(0.92).add(0.12));
      result.assign(sky);
      If(weight.greaterThan(0), () => {
        const town = skylineRadiance(u, positionWorld.add(n.mul(2.4)), r, height);
        result.assign(mix(sky, town, weight));
      });
    });
    return result.mul(coverage);
  })();
}

export function skylineRadiance(u, p, r, height) {
  return Fn(() => {
    const night = smoothstep(0.4, 1.38, u.uInteriorGlow).toVar();
    const sky = skyLight(u, p, r, night, true).toVar();
    const result = sky.toVar();
    If(r.y.lessThan(0.64), () => {
      const flat = length(r.xz).max(0.001);
      const dir = r.xz.div(flat).toVar(), rise = r.y.div(flat).toVar();
      const ground = height.div(max(0.001, rise.negate())).min(1160).toVar();
      const t = float(8).toVar();
      const at = ground.toVar(), cover = float(0).toVar(), top = float(0).toVar();
      // Front to back. Keep the closest roof that covers the ray. Soften
      // silhouettes over the width of the reflected pixel at that range.
      Loop(11, () => {
        If(t.greaterThan(ground).or(rise.mul(t).add(height).greaterThan(104)), () => { Break(); });
        const uv = mapUV(p.xz.add(dir.mul(t)));
        // Heights are discontinuous. Filtering across a road bent the
        // roofline down to the sidewalk in every gap between buildings.
        const texel = floor(uv.mul(TOWN_PX / 2)).add(0.5).div(TOWN_PX / 2);
        const h = texture(townGlow, texel).level(0).b.mul(127.5);
        const y = rise.mul(t).add(height);
        const blur = t.mul(0.003).add(0.26);
        const hit = smoothstep(blur.negate(), blur, h.sub(y)).mul(smoothstep(1.6, 5.5, h));
        If(hit.greaterThan(cover), () => {
          at.assign(t);
          cover.assign(hit);
          top.assign(h);
          If(hit.greaterThan(0.96), () => { Break(); });
        });
        t.assign(t.mul(1.5).add(3));
      });
      const d = mix(ground, at, cover).toVar();
      const q = p.xz.add(dir.mul(d));
      const uv = mapUV(q);
      const lod = d.mul(0.0038).min(3.4);
      const plan = texture(townGlow, uv).level(lod).toVar();
      const tile = texture(townColor, uv).level(lod.add(0.47)).rgb;
      const y = max(0, height.add(d.mul(rise)));
      const face = cover.mul(smoothstep(0.14, 1.15, top.sub(y)));
      const width = mix(q.y, q.x, step(dir.x.abs(), dir.y.abs()));
      // Let a whole elevation share one finish and floor pitch. Dark
      // transoms and strips of reflected sky break up the close windows.
      const style = fract(top.mul(0.319)).toVar();
      const glass = smoothstep(0.58, 0.74, style).mul(smoothstep(8, 20, top));
      const grid = vec2(width.mul(mix(0.426, 0.345, glass)), y.div(mix(3.47, 3.91, glass))).toVar();
      const cell = fract(grid);
      const row = cell.sub(0.5).abs().toVar();
      const w = mix(0.224, 0.453, glass);
      const aperture = smoothstep(w.add(0.036), w.sub(0.036), row.x)
        .mul(smoothstep(0.317, 0.25, cell.y.sub(0.54).abs()));
      const occupied = fract(sin(dot(floor(grid), vec2(36.76, 17.93))).mul(16359.26));
      const near = smoothstep(244, 80, d);
      const pane = mix(mix(0.27, 0.57, glass), aperture, near);
      const frame = smoothstep(0.0, 0.035, row.x).mul(smoothstep(0.0, 0.055, row.y));
      const blind = smoothstep(0.62, 0.9, occupied).mul(smoothstep(0.52, 0.77, cell.y));
      const band = smoothstep(0.18, 0.21, cell.y).mul(smoothstep(0.27, 0.23, cell.y));
      const recess = smoothstep(0.79, 0.92, cell.y);
      const light = smoothstep(0.0, 0.8, y.div(top.max(0.1))).mul(0.48).add(0.52);
      const sun = dot(u.uSkySunDir.xz, dir).negate().max(0);
      const masonry = mix(vec3(0.24, 0.105, 0.068), vec3(0.34, 0.32, 0.28), smoothstep(0.22, 0.59, style));
      const plaster = mix(masonry, vec3(0.092, 0.11, 0.14), glass);
      const coating = vec3(0.031, 0.055, 0.078).add(vec3(0.145, 0.14, 0.123).mul(blind))
        .mul(frame.mul(0.58).add(0.42)).add(occupied.mul(0.043));
      const wall = mix(plaster, coating, pane).mul(sun.mul(1.1).add(0.49)).mul(light)
        .mul(band.mul(0.31).sub(recess.mul(0.31)).mul(near).add(1));
      const outside = mix(tile.mul(0.88), wall, face);
      const lamp = pane.mul(face).mul(mix(0.25, smoothstep(0.5, 0.87, occupied).mul(frame), near));
      const lights = vec3(0.91, 0.54, 0.32).mul(plan.r.mul(plan.r).mul(1.42).add(lamp));
      const town = mix(outside, outside.mul(0.089).add(lights), night);
      const haze = smoothstep(4, 1040, d).mul(0.94).add(0.05);
      const air = mix(town, sky, haze);
      const valid = smoothstep(0.24, 0.7, plan.g).mul(smoothstep(0.64, 0.3, r.y));
      result.assign(mix(sky, air, valid));
    });
    return result;
  })();
}
