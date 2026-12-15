import {
  Fn, If, Loop, Break, uniform, reference, float, vec2, vec3, vec4, output, screenUV,
  textureSize, normalize, cross, dot, mix, smoothstep, sin, max, abs, reflect,
  getViewPosition, getScreenPosition, perspectiveDepthToViewZ
} from 'three/tsl';
import { richLights } from './device-tier.js';

// Opaque surfaces normally write 1 in the HDR target's alpha. Carry the amount of
// surface water below 1, so MSAA, paint and translucent layers attenuate the
// reflection at their edges. Use the float target's range so an additive lamp
// decal (+1 even in its black corners) barely affects it. The composite writes 1
// to the canvas. No extra targets or scene draws. Depth is resolved for AO.
const RANGE = 64;
function markWetPaving(mat, wet, field, snow, scale = 1) {
  if (!richLights()) return;
  const film = wet.z.mul(wet.x.mul(0.21).add(smoothstep(0.26, 0.72, field).mul(0.32)).add(0.09));
  const water = mix(film, float(1), wet.y).mul(snow.mul(-0.84).add(1)).mul(scale);
  mat.outputNode = vec4(output.rgb, water.mul(RANGE).oneMinus());
}

// Camera parameters here are those of the street, not the post-process quad.
// The shallow reflection angle makes projections sensitive to a road's grade.
// Estimate it across two scene texels and reject discontinuities at the curb.
function wetStreetReflection(scene, depth, camera, wetness) {
  const view = uniform(camera.matrixWorldInverse), world = uniform(camera.matrixWorld);
  const proj = uniform(camera.projectionMatrix), inv = uniform(camera.projectionMatrixInverse);
  const near = reference('near', 'float', camera), far = reference('far', 'float', camera);
  const point = (at) => getViewPosition(at, depth.sample(at).level(0).r, inv);
  return Fn(() => {
    const reflection = vec4(0).toVar();
    const amount = scene.sample(screenUV).level(0).a.oneMinus().div(RANGE).clamp().toVar();
    If(wetness.greaterThan(0.2).and(amount.greaterThan(0.055)), () => {
      const p = point(screenUV).toVar();
      If(p.z.greaterThan(-85), () => {
        const texel = vec2(1).div(vec2(textureSize(depth, 0))).toVar();
        const dx = point(screenUV.add(vec2(texel.x.mul(2), 0))).sub(p);
        const dy = point(screenUV.add(vec2(0, texel.y.mul(2)))).sub(p);
        const up = view.transformDirection(vec3(0, 1, 0));
        const slope = normalize(cross(dy, dx));
        const n = mix(up, slope, smoothstep(0.974, 0.997, dot(slope, up))).toVar();
        const incident = normalize(p).toVar();
        const grazing = dot(incident.negate(), n).clamp().toVar();

        // A thin, wind-ruffled film breaks broad streaks into small pieces.
        // Disturbance stays in street coordinates as the camera moves.
        const xz = world.mul(vec4(p, 1)).xz.toVar();
        const ripples = sin(xz.mul(18.7).add(xz.yx.mul(7.1))).add(sin(xz.yx.mul(41.3).sub(xz.mul(5.7))));
        const rough = amount.oneMinus().toVar();
        const wobble = ripples.mul(rough.mul(0.004).add(0.001));
        const dir = normalize(reflect(incident, n).add(vec3(wobble.x, wobble.y, 0))).toVar();

        // Advance to the first surface behind the reflecting pixel. Bisect the
        // bracket, fading a miss behind a silhouette back to the sky-lit road.
        const a = float(0).toVar(), b = float(0).toVar(), t = float(0.18).toVar();
        const hit = vec2(0).toVar(), gap = float(0).toVar();
        Loop(16, () => {
          const q = p.add(dir.mul(t)).toVar();
          const uv = getScreenPosition(q, proj).toVar();
          const edge = abs(uv.sub(0.5));
          If(q.z.greaterThan(-0.1).or(max(edge.x, edge.y).greaterThan(0.498)).or(t.greaterThan(120)), () => { Break(); });
          const z = perspectiveDepthToViewZ(depth.sample(uv).level(0).r, near, far).toVar();
          // Don't reach through a wheel or the car ahead to the lit window
          // behind it. The last long step that clears town sees the sky.
          If(t.greaterThan(65).and(z.lessThan(q.z)).and(b.equal(0)), () => {
            b.assign(t);
            hit.assign(uv);
            Break();
          });
          If(z.greaterThan(q.z), () => {
            b.assign(t);
            hit.assign(uv);
            gap.assign(z.sub(q.z));
          }).Else(() => { a.assign(t); });
          If(b.greaterThan(0), () => {
            If(b.sub(a).lessThan(b.mul(0.018).add(0.04)), () => { Break(); });
            t.assign(a.add(b).mul(0.5));
          }).Else(() => { t.assign(t.mul(1.65).add(0.25)); });
        });
        If(b.greaterThan(0), () => {
          const border = abs(hit.sub(0.5));
          const confidence = smoothstep(0.414, 0.495, max(border.x, border.y)).oneMinus()
            .mul(smoothstep(0.1, 0.95, gap.div(b.mul(0.073).add(0.32))).oneMinus())
            .mul(smoothstep(0.05, 0.55, b))
            .mul(smoothstep(-85, -43, p.z)).mul(smoothstep(0.035, 0.105, grazing));
          const fresnel = grazing.oneMinus().pow(4).mul(0.85).add(0.13);
          const spread = texel.mul(vec2(1, 2.8)).mul(rough.mul(2.9).add(0.52)).mul(smoothstep(0, 7, b));
          const tap = (offset) => scene.sample(hit.add(offset)).level(0).rgb;
          const light = tap(vec2(0)).mul(0.32)
            .add(tap(spread).add(tap(spread.negate())).mul(0.17))
            .add(tap(vec2(spread.x, spread.y.negate())).add(tap(vec2(spread.x.negate(), spread.y))).mul(0.17));
          reflection.assign(vec4(light.min(3).mul(rough.mul(-0.48).add(0.91)), confidence.mul(amount).mul(fresnel)));
        });
      });
    });
    return reflection;
  })();
}

export { markWetPaving, wetStreetReflection };
