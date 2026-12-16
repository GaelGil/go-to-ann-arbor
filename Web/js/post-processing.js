import * as THREE from 'three/webgpu';
import {
  Fn,
  uniform,
  float,
  vec2,
  vec3,
  vec4,
  dot,
  mix,
  min,
  max,
  pow,
  smoothstep,
  length,
  screenUV,
  screenSize,
  textureSize,
  fract,
  abs
} from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';

// Filter the half-size GTAO texture directly. Passing the node itself to
// boxBlur implicitly copies it to a full-size RGBA target first. Its noise
// repeats every five texels, so integrate exactly that area per pixel.
// In one dimension the weights at phase f are [1-f,1,1,1,1,f]. Combine
// adjacent pairs with linear sampling for a 3x3 filter.
function ambientVisibility(ao, depth) {
  const map = ao.getTextureNode();
  return Fn(() => {
    const size = vec2(textureSize(map, 0)).toVar();
    const phase = fract(screenUV.mul(size).sub(0.5)).toVar();
    const base = screenUV.sub(phase.div(size));
    const left = vec2(2).sub(phase), right = phase.add(1);
    const offset = [vec2(1).div(left).sub(2), vec2(0.5), phase.div(right).add(2)];
    const weight = [left, vec2(2), right];
    const z = depth ? depth.sample(screenUV).level(0).r.toVar() : null;
    let visible = float(0), total = float(0);
    for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) {
      const at = base.add(vec2(offset[x].x, offset[y].y).div(size));
      let w = weight[x].x.mul(weight[y].y);
      if (z) {
        // Depth is reversed. A relative test separates a foreground edge
        // from the sky behind it without flattening the ground at a rake.
        const dz = abs(depth.sample(at).level(0).r.sub(z));
        const limit = max(z, 0.000001);
        w = w.mul(smoothstep(limit.mul(0.048), limit.mul(0.18), dz).oneMinus()).toVar();
      }
      // This render target has no mipmaps. Keep sample() last because
      // PassTextureNode.clone() would drop the custom UV on a level() call.
      visible = visible.add(map.sample(at).r.mul(w));
      total = total.add(w);
    }
    // No compatible neighbour (e.g. a thin wire) means no occlusion.
    return z ? mix(1, visible.add(0.01).div(total.add(0.01)), smoothstep(0, 0.000001, z))
      : visible.mul(1 / 25);
  })();
}

// Scene-linear color grading and lens bloom, composed in the existing final render pass.

// Exposure and white balance belong to the camera, independently of the physical lighting presets.
// Keep exposure restrained for ACES; stronger bloom stays selective so midtones retain their contrast.
// Lamp: brighter than the original (the person found the game too dark), most of all after dark
const LOOKS = {
  golden:   { exposure: 1.35, contrast: 1.05, saturation: 1.02, balance: [1.055, 1.00, 0.95], bloom: 0.19, threshold: 1.42 },
  midday:   { exposure: 1.02, contrast: 1.05, saturation: 0.96, balance: [1.02, 1.00, 0.98], bloom: 0.13, threshold: 1.60 },
  twilight: { exposure: 1.90, contrast: 1.02, saturation: 1.02, balance: [1.015, 1.00, 1.045], bloom: 0.23, threshold: 1.30 },
  midnight: { exposure: 2.15, contrast: 1.01, saturation: 1.01, balance: [0.985, 1.00, 1.035], bloom: 0.24, threshold: 1.25 }
};

function createPostProcessing(renderer, sceneColor, reflections, options = {}) {
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  // Exposure is applied before bloom so its threshold follows the image's exposed brightness.
  // RenderPipeline performs ACES and the output color-space conversion exactly once, after this graph.
  renderer.toneMappingExposure = 1.0;

  const exposure = uniform(1.0);
  const contrast = uniform(1.0);
  const saturation = uniform(1.0);
  const balance = uniform(new THREE.Vector3(1, 1, 1));
  const lit = max(sceneColor.rgb.add(reflections.rgb), vec3(0)).mul(exposure).mul(balance);
  // Attenuate skylight before bloom, leaving sunlit surfaces brighter.
  let exposed = lit;
  if (options.ao) {
    const occlusion = ambientVisibility(options.ao, options.depth);
    const litLuma = dot(lit, vec3(0.2126, 0.7152, 0.0722));
    exposed = lit.mul(mix(float(1), occlusion, float(0.75).mul(float(1).sub(smoothstep(0.5, 2.5, litLuma).mul(0.6)))));
  }

  // Limit only bloom's peak radiance, scaling RGB together to retain neon and lamp colors.
  // The original HDR image keeps its full range for the tone mapper's highlight shoulder.
  const peak = max(max(exposed.r, exposed.g), exposed.b);
  const bloomInput = vec4(exposed.mul(float(8.0).div(max(peak, 8.0))), 1.0);
  // Lamp: bloom can be left out to spare a weaker GPU
  const useBloom = options.bloom !== false;
  const bloomPass = useBloom ? bloom(bloomInput, 0.24, 0.40, 1.20) : null;
  if (bloomPass) {
    bloomPass.smoothWidth.value = 0.30;
    bloomPass.setResolutionScale(0.35);
  }

  const outputNode = Fn(() => {
    // Trace only in the final pass. The bloom prefilter sees the original
    // light sources, so their wet reflections don't bloom a second time.
    const wet = options.wetStreet;
    const surface = wet ? mix(exposed, wet.rgb.mul(exposure).mul(balance), wet.a) : exposed;
    const sun = options.sunlight;
    const shaded = sun ? surface.mul(sun.shade).add(sun.rays.mul(exposure).mul(balance)) : surface;
    const color = (bloomPass ? shaded.add(bloomPass.rgb) : shaded).toVar();
    const luma = dot(color, vec3(0.2126, 0.7152, 0.0722)).toVar();

    // Gentle cool shadow / warm highlight separation; multiply rather than lifting the black level.
    const shadows = mix(vec3(0.98, 1.01, 1.045), vec3(1), smoothstep(0.015, 0.34, luma));
    const highlights = mix(vec3(1), vec3(1.035, 1.005, 0.965), smoothstep(0.60, 3.0, luma));
    color.mulAssign(shadows.mul(highlights));

    // Contrast pivots around middle gray and scales RGB together, avoiding per-channel gamma shifts.
    color.mulAssign(pow(max(luma, 0.0001).div(0.18), contrast.sub(1.0)));
    const gray = dot(color, vec3(0.2126, 0.7152, 0.0722));
    const chroma = max(max(color.r, color.g), color.b).sub(min(min(color.r, color.g), color.b));
    const vibrance = float(0.10).mul(float(1).sub(chroma.div(max(max(max(color.r, color.g), color.b), 0.0001))));
    color.assign(max(mix(vec3(gray), color, saturation.add(vibrance)), vec3(0)));

    // Ease sunlit paint, stone and snow into ACES together, retaining their
    // colour as the brightest channel rolls off. Leave the toe and middle grey
    // alone. Highlights still light the bloom pass at their original energy.
    const excess = max(max(color.r, color.g), color.b).sub(0.65).max(0);
    color.mulAssign(excess.mul(0.25).add(1).reciprocal());

    // Normalize by the corner radius so the lens falloff remains subtle in portrait and landscape.
    const aspect = screenSize.x.div(screenSize.y);
    const radius = length(screenUV.sub(0.5).mul(vec2(aspect, 1))).div(length(vec2(aspect, 1).mul(0.5)));
    const vignette = float(1).sub(smoothstep(0.35, 1.0, radius).mul(0.12));
    return vec4(color.mul(vignette), 1.0);
  })();

  // (`blend`: [from, to, t], two looks mixed, so "Now" eases from one to the next as the sun moves rather than jumping)
  // `seconds`: a change of time of day, eased in and out from the look shown (update(), every frame) rather than at once
  const shown = { exposure: 1, contrast: 1, saturation: 1, balance: [1, 1, 1], bloom: 0, threshold: 1 };
  let from = null, to = null, start = 0, duration = 0;
  function show(look) {
    exposure.value = look.exposure;
    contrast.value = look.contrast;
    saturation.value = look.saturation;
    balance.value.set(...look.balance);
    if (bloomPass) {
      bloomPass.strength.value = look.bloom;
      bloomPass.threshold.value = look.threshold;
    }
  }
  function applyPreset(id, blend = null, seconds = 0) {
    const a = LOOKS[blend ? blend[0] : id] || LOOKS.golden, b = (blend && LOOKS[blend[1]]) || a, t = blend ? blend[2] : 0;
    const at = (x, y) => x + (y - x) * t;
    const look = {
      exposure: at(a.exposure, b.exposure), contrast: at(a.contrast, b.contrast), saturation: at(a.saturation, b.saturation),
      balance: a.balance.map((v, i) => at(v, b.balance[i])), bloom: at(a.bloom, b.bloom), threshold: at(a.threshold, b.threshold)
    };
    if (seconds > 0) {
      from = { ...shown, balance: [...shown.balance] };
      to = look;
      start = performance.now();
      duration = seconds * 1000;
      return;
    }
    to = null;
    Object.assign(shown, look);
    show(shown);
  }
  function update() {
    if (!to) return;
    const t = Math.min(1, (performance.now() - start) / duration), e = t * t * (3 - 2 * t);
    for (const k of ['exposure', 'contrast', 'saturation', 'bloom', 'threshold']) shown[k] = from[k] + (to[k] - from[k]) * e;
    shown.balance = from.balance.map((v, i) => v + (to.balance[i] - v) * e);
    show(shown);
    if (t >= 1) to = null;
  }

  applyPreset('golden');
  return { outputNode, applyPreset, update, dispose() { bloomPass?.dispose(); options.sunlight?.dispose(); } };
}

export { createPostProcessing };
