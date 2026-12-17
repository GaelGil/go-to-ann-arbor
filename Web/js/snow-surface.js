import { abs, attribute, cameraViewMatrix, float, floor, fract, mix, modelWorldMatrix, normalViewGeometry, normalWorldGeometry, normalize, positionGeometry, positionWorld,
  smoothstep, texture, varying, vec2, vec3, vec4 } from 'three/tsl';
import { printsAt } from './snow-prints.js';
import { surfaceGrain, surfaceTile } from './surface-tile.js';
import { rootZonesAt } from './root-zones.js';
import { bumpNormal } from './tsl-materials.js';

// Built only on a snowy day. R holds long wind-driven ridges, G
// broken crust, B fine pits and A individual ice crystals. The broad
// and fine reads turn against one another so patches span whole yards.
let powder, slopes;
const BROAD = .044, FINE = .23, SHEAR = .55;

// A derivative of a linearly filtered height map has a discontinuity
// at every texel boundary. Differentiate the wrapped tile once, then
// let the hardware filter the slopes, including their mip levels.
function powderSlopes(tile, n) {
  const out = new Uint8ClampedArray(tile.length);
  function height(x, y, fine) {
    const i = ((y & (n - 1)) * n + (x & (n - 1))) * 4;
    if (fine) return (.011 * tile[i] + .018 * tile[i + 1] + .005 * tile[i + 2]) / 255;
    return (.044 * tile[i] + .021 * tile[i + 1]) / 255;
  }
  for (let k = 0; k < 2; k++) {
    const factor = n * (k ? FINE : BROAD) * .5 * 480;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const i = (y * n + x) * 4 + k * 2;
      out[i] = 128 + factor * (height(x + 1, y, k) - height(x - 1, y, k));
      out[i + 1] = 128 + factor * (height(x, y + 1, k) - height(x, y - 1, k));
    }
  }
  return surfaceTile('Powder relief', new Uint8Array(out.buffer), n);
}
export function powderTile() {
  if (powder) return powder;
  const n = 256, data = new Uint8ClampedArray(n * n * 4);
  const { noise, rand } = surfaceGrain(2179);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = (y * n + x) * 4;
    const u = x / n, v = y / n;
    const bend = noise(u, v, 4) * 0.15 + noise(u, v, 16) * 0.017;
    const flour = noise(u, v, 128);
    data[i] = noise(u, v + bend, 4, 8) * 174 + noise(u, v + bend, 8, 32) * 81;
    data[i + 1] = noise(u + bend, v, 16) * 126 + noise(u, v + bend, 32, 64) * 78 + flour * 51;
    data[i + 2] = flour * 108 + rand() * 147;
    data[i + 3] = rand() * 255;
  }
  powder = surfaceTile('Wind-packed snow', new Uint8Array(data.buffer), n);
  slopes = powderSlopes(data, n);
  return powder;
}

export function settleSnow(mat, base, cover) {
  const kind = mat.userData.snowSurface;
  const trail = kind === 'trail';
  const grass = kind === 'grass' || kind === 'bank';
  const paving = kind === 'walk' || kind === 'drive' || kind === 'step';
  // drawOver biases the vertices along a camera ray to separate
  // ground layers. A track must stay at the original terrain point
  // when the viewer moves, even at grazing angles.
  const pulled = mat.positionNode && (kind === 'walk' || kind === 'drive' || kind === 'dirt' || trail);
  const p = pulled ? varying(modelWorldMatrix.mul(vec4(positionGeometry, 1)).xz) : positionWorld.xz;
  const broad = p.mul(BROAD);
  const fine = vec2(p.x.add(p.y.mul(SHEAR)), p.y.sub(p.x.mul(SHEAR))).mul(FINE);
  const drift = texture(powderTile(), broad);
  const crust = texture(powderTile(), fine);
  const field = drift.r.mul(0.58).add(drift.g.mul(0.28)).add(crust.r.mul(0.14));
  // Fine crystals break up the soft facets under a close camera.
  // Reuse the two stochastic channels, which mip back to neutral.
  const crystals = texture(powderTile(), p.mul(1.43)).ba.sub(.5);
  const grain = crust.b.sub(0.5).add(crystals.x.mul(.43));
  const clusters = crust.g.sub(0.5);
  const roots = grass ? rootZonesAt(p)?.r : null;
  const sheltered = roots ? smoothstep(0.28, 1, roots.add(clusters.mul(0.27))) : float(0);

  // Clear the walks unevenly, and pack a pair of tyre tracks into
  // every straight car-width run. The flared mouth has no lane frame.
  let scrub = float(0);
  if (paving) {
    scrub = drift.g.mul(0.21).add(0.36);
    if (kind === 'step') {
      // The roof shelters the deck except for a little wind-blown
      // powder by the rail. Negative local Z faces the street.
      const form = attribute('stepForm', 'vec4');
      const front = positionGeometry.z.add(0.5).mul(form.z);
      const sides = float(0.5).sub(abs(positionGeometry.x)).mul(form.x);
      const covered = smoothstep(0.01, 0.37, front.min(sides).add(clusters.mul(0.17)));
      const clear = smoothstep(0.12, 0.26, sides).mul(0.095);
      scrub = scrub.add(mix(clear, covered.mul(0.82), form.w.sub(1).max(0)));
    }
    if (kind === 'drive') {
      const frame = attribute('drive', 'vec3');
      const span = abs(frame.z).max(0.5);
      const pitch = span.div(floor(span.div(2.85).add(0.5)).max(1));
      const lane = abs(fract(frame.x.add(span.mul(0.5)).div(pitch)).sub(0.5)).mul(pitch);
      const tyres = smoothstep(0.25, 0.09, abs(lane.sub(0.76).add(clusters.mul(0.08))));
      const drive = smoothstep(2.14, 2.56, frame.z);
      scrub = mix(scrub, tyres.mul(0.41).add(0.12), drive);
    }
  }
  // Foot traffic compacts the centre of a trail. Keep soft snow along
  // the verge, with a shallower, darker tread that still takes prints.
  if (trail) {
    const edge = abs(attribute('walk', 'vec2').x).add(clusters.mul(.28)).add(grain.mul(.14));
    scrub = smoothstep(.21, .98, edge).oneMinus().mul(.46);
  }
  const mark = grass || trail || kind === 'dirt' || kind === 'walk' || kind === 'drive' ? printsAt(p) : null;
  const packed = mark ? mark.x : float(0);
  const rim = mark ? mark.y : float(0);
  const depth = field.add(cover).sub(1).sub(scrub).sub(sheltered.mul(0.37))
    .sub(packed.mul(.158)).add(rim.mul(.056))
    .add(grain.mul(0.16)).add(clusters.mul(0.28));
  const up = smoothstep(0.51, 0.86, normalWorldGeometry.y);
  const dust = smoothstep(0, 0.1, cover).mul(up);
  const mask = smoothstep(-0.09, 0.1, depth).mul(dust);
  const bright = field.mul(0.39).add(grain.mul(0.18)).add(clusters.mul(0.27)).add(0.71)
    .sub(sheltered.mul(0.37)).sub(scrub.mul(0.32));
  const snow = mix(vec3(0.51, 0.57, 0.66), vec3(0.75, 0.8, 0.86), smoothstep(0.01, 0.33, depth)).mul(bright);
  const hard = smoothstep(.34, .5, crystals.y.add(grain.mul(.17))).mul(.18);
  const damp = smoothstep(-0.29, -0.08, depth).mul(dust);
  const crustColor = trail ? snow.mul(scrub.mul(-1.08).add(1)) : snow;
  const ice = crustColor.mul(mix(vec3(1), vec3(.46, .53, .66), packed)).add(rim.mul(.07));
  let surface = mix(base.mul(damp.mul(-0.2).add(1)), ice.add(hard), mask);
  if (mark) {
    // At the foot of a hydrant the cleared walk can have just a thin film
    // of slush. Tint that too, but leave bare, dry paving alone.
    const wet = paving ? mask.max(damp.mul(smoothstep(.36, .83, cover))) : mask;
    const stain = smoothstep(.025, .78, mark.z).mul(wet);
    surface = surface.mul(mix(vec3(1), vec3(1.12, .72, .034), stain));
  }
  mat.colorNode = surface;

  const wind = texture(slopes, broad).rg.mul(255).sub(128).div(480);
  const grit = texture(slopes, fine).ba.mul(255).sub(128).div(480);
  const gradient = wind.add(vec2(grit.x.sub(grit.y.mul(SHEAR)), grit.y.add(grit.x.mul(SHEAR))))
    .add(crystals.mul(.23));
  const slope = cameraViewMatrix.mul(vec4(gradient.x, 0, gradient.y, 0)).xyz;
  let relief = sheltered.mul(-.026).sub(packed.mul(.021)).add(rim.mul(.006));
  if (trail) relief = relief.sub(scrub.mul(.096));
  const old = mat.normalNode || normalViewGeometry;
  const face = bumpNormal(relief).sub(slope.mul(packed.mul(-.49).add(1)));
  mat.normalNode = normalize(mix(old, face, mask));
  mat.roughnessNode = mix(mat.roughnessNode || float(mat.roughness), float(0.91).sub(hard).sub(packed.mul(.26)), mask);
}
