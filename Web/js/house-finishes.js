import * as THREE from 'three/webgpu';
import { abs, attribute, color, dot, float, floor, fract, fwidth, length, max, min, mix, normalGeometry,
  normalLocal, positionGeometry, positionLocal, positionWorld, step,
  smoothstep, texture, varying, vec2, vec3, vertexColor } from 'three/tsl';
import { bumpNormal, filteredPulse } from './tsl-materials.js';
import { surfaceGrain, surfaceTile } from './surface-tile.js';

// R/G are the colour and relief of a staggered asphalt roof. B/A are
// independent fields of grit and weathering for roof, wood and masonry.
// The four channels share one 512-square mip chain across the houses.
let finishes;
function tiles() {
  if (finishes) return finishes;
  const { rand, noise } = surfaceGrain(14531);
  const n = 512, data = new Uint8Array(n * n * 4);
  const byte = (v) => Math.min(255, Math.max(0, Math.round(255 * v)));
  for (let row = 0; row < 16; row++) {
    const shift = (row * 27 + Math.floor(rand() * 8)) % 64;
    const values = Array.from({ length: 8 }, () => 0.83 + 0.35 * rand());
    for (let v = 0; v < 32; v++) {
      const y = row * 32 + v;
      for (let x = 0; x < n; x++) {
        const i = 4 * (y * n + x);
        const u = (x + shift) % n;
        const grain = (rand() + rand() - 1) * 0.37;
        const edge = (u & 63) < 2;
        const shade = v === 0 ? 1.25 : v > 27 ? 1 - (v - 27) * 0.15 : 1;
        data[i] = byte((values[u >> 6] + grain) * shade * (edge ? 0.27 : 0.6));
        data[i + 1] = byte(0.82 - v * 0.017 - (edge ? 0.24 : 0) + grain * 0.22);
        data[i + 2] = byte(noise(x / n, y / n, 128) * 0.46 + rand() * 0.54);
        data[i + 3] = byte(noise(x / n, y / n, 8) * 0.61 + noise(x / n, y / n, 32) * 0.39);
      }
    }
  }
  finishes = surfaceTile('Shingles and surface grain', data, n, 4);
  return finishes;
}

export const cladding = (u, v) => texture(tiles(), vec2(u, v)).ba;

// Packed in the roof batch's existing single byte per vertex.
export const LATTICE = 85, BLOCK = 170, BRICK = 255;

export function roofFinish(u) {
  // The roof batch also contains upright trim, chimneys and porch posts.
  // Project on each pitch's own plane so the courses follow its eaves,
  // even on the ends of a hip. Both windings occur in the roof generator.
  const mat = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide });
  mat.userData.snowSurface = 'roof';
  const n = normalLocal.mul(normalLocal.y.sign());
  const run = length(n.xz);
  const along = vec3(n.z.negate(), 0, n.x).div(max(run, 0.001));
  const up = along.cross(n);
  const across = vec3(normalLocal.z.negate(), 0, normalLocal.x);
  const wall = vec2(dot(positionLocal, across), positionLocal.y);
  const facing = attribute('facing', 'float');
  const mask = step(0.1, facing);
  const uv = varying(mix(vec2(dot(positionLocal, along), dot(positionLocal, up)), wall, mask));
  const weight = varying(smoothstep(0.03, 0.08, run).mul(smoothstep(0.15, 0.32, abs(n.y))));
  const sheet = texture(tiles(), uv.div(vec2(2.48, 2.32)));
  const stain = texture(tiles(), uv.div(vec2(5.11, 12.47))).a.sub(0.5);
  const wet = smoothstep(0.28, 0.88, u.uRoadWetness).mul(u.uSnow.oneMinus());
  const tone = sheet.r.mul(1.84).add(stain.mul(0.53)).add(sheet.a.sub(0.5).mul(0.22));
  const surface = tone.mul(wet.mul(-0.21).add(1));
  const base = vertexColor().rgb;
  // Mortar courses on the stacks, piers and skirt. The same two
  // filtered bands run diagonally on an open lattice under a deck.
  const screen = mask.mul(step(facing, 0.5)), small = step(0.84, facing);
  const unit = mix(vec2(0.397, 0.195), vec2(0.203, 0.0762), small);
  const course = varying(mix(wall.div(unit), vec2(wall.x.add(wall.y), wall.x.sub(wall.y)).div(0.185), screen));
  const fw = fwidth(course);
  const phase = floor(course.y).mod(2).mul(0.5).mul(screen.oneMinus());
  const thick = mix(vec2(0.011).div(unit), vec2(0.24), screen);
  const a = filteredPulse(course.x.add(phase), 0, thick.x, fw.x);
  const b = filteredPulse(course.y, 0, thick.y, fw.y);
  const joint = max(a, b);
  const grain = sheet.b.sub(0.5).mul(0.39).add(stain.mul(0.49));
  const mortar = mix(base.mul(grain.add(0.89)), color(0x8d8579).mul(grain.add(0.84)), joint);
  const slats = mix(vec3(0.029, 0.024, 0.022), base.mul(b.mul(0.18).add(0.44)), joint);
  const relief = mix(joint.mul(-0.004), a.add(b).mul(0.006), screen);
  mat.colorNode = mix(base.mul(mix(float(1), surface, weight)), mix(mortar, slats, screen), mask);
  mat.normalNode = bumpNormal(sheet.g.mul(0.012).mul(weight).add(relief.add(grain.mul(0.0015)).mul(mask)));
  mat.roughnessNode = mix(float(0.88), sheet.b.mul(0.15).add(0.70).sub(wet.mul(0.31)), weight);
  return mat;
}

// Every corner of a cut walk keeps its coordinates in the whole strip.
// A hill can split a panel many times without moving a single joint.
export function walkFinish(u) {
  const mat = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide });
  mat.userData.snowSurface = 'walk';
  const uv = attribute('walkCoord', 'vec2');
  const mask = step(0.1, uv.x);
  const m = uv.mul(vec2(2, 32)).sub(vec2(1, 0));
  const grit = cladding(m.x.mul(0.93), m.y.mul(0.87)).x.sub(0.5);
  const stains = texture(tiles(), positionWorld.xz.mul(0.38)).a.sub(0.5);
  const brush = cladding(m.x.mul(0.22), m.y.mul(5.9)).x.sub(0.5);
  const course = m.y.div(1.34);
  const w = fwidth(course);
  const joint = filteredPulse(course.add(0.005), 0, 0.010, w);
  const tool = filteredPulse(course.add(0.028), 0, 0.056, w);
  const border = float(0.6).sub(abs(m.x));
  const grime = smoothstep(0.115, 0, border.add(stains.mul(0.14)));
  const bevel = smoothstep(0.032, 0.006, border);
  const wet = smoothstep(0.2, 0.91, u.uRoadWetness);
  const patina = stains.mul(0.41).add(grit.mul(0.53)).add(brush.mul(0.2));
  const tone = patina.add(1).add(tool.mul(0.057)).add(bevel.mul(0.07)).sub(joint.mul(0.62))
    .mul(float(1).sub(wet.mul(0.31)));
  const soil = mix(vec3(1), vec3(0.67, 0.62, 0.51), grime);
  mat.colorNode = vertexColor().rgb.mul(mix(vec3(1), soil.mul(tone), mask));
  const relief = grit.mul(0.00062).add(brush.mul(0.00034)).sub(joint.mul(0.008))
    .sub(tool.add(bevel).mul(0.002));
  mat.normalNode = bumpNormal(relief.mul(mask));
  mat.roughnessNode = float(0.88).sub(mask.mul(wet.mul(0.48).add(tool.mul(0.08))));
  return mat;
}

// On the low view from the street the risers often hide every horizontal
// surface. The projecting cap and shadow just below it describe each step.
export function stepFinish(u, concrete, timber) {
  const mat = new THREE.MeshStandardNodeMaterial();
  mat.userData.snowSurface = 'step';
  const form = attribute('stepForm', 'vec4');
  const wood = form.w.min(1);
  const cap = step(form.y, 0.06);
  const p = varying(positionGeometry.mul(form.xyz));
  const top = varying(normalGeometry.y.max(0));
  const side = varying(abs(normalGeometry.x));
  const down = form.y.sub(p.y);
  const edge = form.xz.mul(0.5).sub(abs(p.xz));
  const bevel = smoothstep(0.022, 0, min(edge.x, edge.y)).mul(top);
  const lip = smoothstep(0.025, 0, down).mul(top.oneMinus());
  const reveal = smoothstep(0.069, 0, down).mul(cap.oneMinus());
  const run = mix(p.x, p.z, side), across = mix(down, p.z, top);
  const sampleAt = positionWorld.xz.add(positionWorld.y.mul(vec2(0.69, 0.77)));
  const pores = texture(tiles(), vec2(run, across).mul(0.89).add(form.y)).ba.sub(0.5);
  const stain = texture(tiles(), sampleAt.mul(0.32)).a.sub(0.5);
  const grain = cladding(run.mul(0.28), across.mul(4.2)).y.sub(0.5);
  const course = across.div(0.144);
  const joint = filteredPulse(course.add(0.019), 0, 0.038, fwidth(course)).mul(wood).mul(top);
  const wet = smoothstep(0.2, 0.9, u.uRoadWetness).mul(top.mul(0.55).add(0.45));
  const wear = stain.mul(0.34).add(pores.x.mul(0.3)).add(pores.y.mul(0.2));
  const bare = color(concrete).mul(wear.add(1));
  const boards = color(timber).mul(vec3(1.13, 0.94, 0.79)).mul(grain.mul(0.59).add(wear.mul(0.51)).add(1));
  const light = float(0.82).add(cap.mul(0.21)).add(bevel.mul(0.12)).add(lip.mul(0.09))
    .sub(reveal.mul(0.32)).sub(joint.mul(0.62));
  mat.colorNode = mix(bare, boards, wood).mul(light).mul(wet.mul(-0.24).add(1));
  mat.roughnessNode = float(0.86).sub(wet.mul(0.44)).sub(wood.mul(0.13)).add(pores.x.mul(0.10));
  mat.normalNode = bumpNormal(mix(pores.x, grain, wood).mul(0.00054).sub(joint.mul(0.006))
    .sub(bevel.add(lip.mul(cap)).mul(0.0024)));
  return mat;
}
