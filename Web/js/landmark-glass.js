// Glazing for the hand-modelled part of town. The landmark meshes share
// a material across buildings. Keep the lighting attached to each wall.
import * as THREE from 'three/webgpu';
import {
  Fn, vec2, vec3, float, color, mix, dot, abs, pow, step, smoothstep,
  normalize, max, floor, fract, sin, reflect, fwidth, attribute,
  cameraPosition, normalWorldGeometry, positionWorld, vertexColor
} from 'three/tsl';
import { cityUniforms as u, filteredPulse, apartmentInteriorBehind } from './tsl-materials.js';
import { localReflections } from './street-reflections.js';
import { skylineRadiance } from './skyline-reflections.js';

const hash = p => fract(sin(dot(p, vec2(17.77, 61.83))).mul(31718.27));
const darkness = () => smoothstep(0.35, 1.3, u.uInteriorGlow);

// Long banks of glass at the stadium, libraries, concert halls and
// galleries. Partly lowered blinds, cool fluorescent halls among warmer
// offices. Suppress the variation as a room shrinks below a pixel.
export function landmarkGlass() {
  const mat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.17, metalness: 0.5, side: THREE.DoubleSide });
  mat.emissiveNode = Fn(() => {
    const n = normalWorldGeometry;
    const view = normalize(cameraPosition.sub(positionWorld));
    const grazing = dot(n, view).abs().clamp().oneMinus().pow(3);
    const dy = positionWorld.y;
    const across = dot(positionWorld.xz, vec2(n.z, n.x.negate()));
    const grid = vec2(across.div(4.4), dy.div(3.84)).toVar();
    const fw = fwidth(grid).toVar();
    const near = smoothstep(0.9, 0.26, max(fw.x, fw.y));
    const id = floor(grid);
    const light = hash(id);
    const blinds = hash(id.add(73.24));
    const on = smoothstep(0.27, 0.49, light);
    const level = mix(0.31, on.mul(0.23).add(0.065).add(light.mul(0.22)), near);
    const night = darkness();
    const lamps = mix(color(0xffc889), color(0xcbdbfd), smoothstep(0.66, 0.94, blinds));
    const radiance = lamps.mul(level).mul(night).mul(grazing.mul(-0.7).add(1));
    const vc = vertexColor().rgb;
    const luminous = smoothstep(0.45, 0.83, max(vc.r, vc.g));
    // Some lamps and signs share this mesh. Preserve their glow.
    const lighted = mix(radiance, color(0xffcf8a).mul(0.79).mul(night), luminous);
    if (!localReflections) return lighted;
    const r = reflect(view.negate(), n);
    const sky = mix(u.uSkyHorizonColor, u.uSkyTopColor, smoothstep(0, 0.82, r.y));
    const blind = smoothstep(blinds.mul(0.42).add(0.56), blinds.mul(0.42).add(0.61), fract(grid.y));
    const pleats = filteredPulse(fract(grid.y.mul(42)), 0.0, 0.52, fw.y.mul(42));
    const fabric = mix(1.0, pleats.mul(0.19).add(0.27), blind.mul(near));
    const glint = mix(0.11, 0.41, grazing).mul(smoothstep(-0.09, 0.24, r.y));
    return lighted.mul(fabric).add(sky.mul(glint));
  })();
  return mat;
}

// Tower Plaza's original mullions are 1.5 m apart, the floors 3.05 m.
// Their positions are built into windowMeters, so even an oblique view
// keeps the partitions lined up with the metalwork on every side.
export function plazaGlass() {
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.16, metalness: 0.47, side: THREE.DoubleSide });
  const wall = attribute('windowMeters', 'vec2');
  const grid = wall.div(vec2(1.5, 3.05));
  const fw = fwidth(grid).toVar(), id = floor(grid), uv = fract(grid);
  const n = normalWorldGeometry, view = normalize(cameraPosition.sub(positionWorld));
  const grain = hash(id);
  const eye = abs(dot(n, view)).clamp();
  const fres = pow(eye.oneMinus(), 3);
  const pane = filteredPulse(uv.y, 0.175, 0.925, fw.y).mul(filteredPulse(uv.x, 0.036, 0.964, fw.x));
  const seed = float(17.35).add(floor(dot(n.xz, vec2(5.28, 2.17)).add(0.5)));
  const shade = hash(floor(grid.div(vec2(2, 1))).add(seed));
  const blinds = smoothstep(0.8, 0.96, shade);
  const dark = darkness();
  const room = localReflections
    ? apartmentInteriorBehind(pane, wall.x, wall.y, uv, id, float(1.5), float(3.05), seed, float(0.77), float(0.43), fw) : null;
  const tint = vertexColor().rgb;
  const silver = mix(color(0x142636), tint, grain.mul(0.09).add(0.16));
  const louver = smoothstep(0.66, 0.3, max(fw.x, fw.y)).mul(blinds);
  mat.colorNode = mix(silver.mul(0.44), silver.add(vec3(0.10, 0.11, 0.11).mul(louver)), pane);
  mat.emissiveNode = Fn(() => {
    const offset = uv.sub(0.5).mul(0.013).add(grain.mul(0.01).sub(0.005));
    const tangent = vec3(n.z, 0, n.x.negate());
    const normal = normalize(n.add(tangent.mul(offset.x)).add(vec3(0, offset.y, 0)));
    const ray = reflect(view.negate(), normal);
    const sky = mix(u.uSkyHorizonColor, u.uSkyTopColor, smoothstep(0, 0.82, ray.y));
    const environment = localReflections
      ? skylineRadiance(u, positionWorld.add(n.mul(2.5)), ray, wall.y.add(5))
      : sky.mul(smoothstep(-0.1, 0.1, ray.y).mul(0.82).add(0.18));
    const teal = vec3(0.49, 0.88, 0.97);
    const film = pane.mul(grain.mul(0.145).add(0.39)).add(0.49);
    const outside = environment.mul(teal).mul(fres.mul(0.46).add(0.19)).mul(film);
    const lamp = room ? room.rgb.mul(room.a).mul(0.68) : mix(color(0xffaf64), color(0xb1c2e4), grain.mul(0.6))
      .mul(mix(float(0.14), step(0.45, shade).mul(0.29), smoothstep(0.84, 0.34, max(fw.x, fw.y))));
    const lit = lamp.mul(dark).mul(fres.oneMinus()).mul(pane).mul(louver.mul(-0.68).add(1));
    const shadeLine = filteredPulse(fract(grid.y.mul(49)), 0.0, 0.51, fw.y.mul(49));
    const drapes = louver.mul(shadeLine.mul(0.04).add(0.04)).mul(pane);
    const daylight = room ? room.rgb.mul(0.14).mul(pane).add(drapes).mul(dark.oneMinus()) : vec3(0);
    return outside.add(lit).add(daylight);
  })();
  return mat;
}
