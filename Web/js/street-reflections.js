import * as THREE from 'three/webgpu';
import {
  Fn, If, Loop, Break, float, vec2, vec3, vec4, uniform, texture, cameraPosition,
  abs, dot, max, mix, smoothstep, sin, cos, floor, fract, length, normalize, reflect
} from 'three/tsl';
import { hot } from '../lamp-game.js';
import { TIER } from './device-tier.js';
import { cloudLayer, cloudUV, CLOUD_SCALE } from './clouds.js';
import { FIELD_SIZE, DISTANCE_SCALE, rasterStreetField } from './street-field.js';

export const localReflections = !!(TIER.ao && cloudLayer);

// No scene capture: a 400 KiB map of this part of town, shared by all
// the windows and vehicles. Sheets stay aligned to whole world metres
// when the camera crosses a block. Leave enough overlap to trace 66 m
// even for a surface 54 m from the eye.
const local = hot(import.meta).keep('streetField', () => {
  if (!localReflections) return null;
  const map = new THREE.DataTexture(new Uint8Array(FIELD_SIZE ** 2 * 4), FIELD_SIZE, FIELD_SIZE);
  map.magFilter = map.minFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return { map, center: uniform(new THREE.Vector2(1e6, 1e6)) };
});

export function createStreetField(blocks, canopy) {
  if (!local) return null;
  const { map, center } = local;
  let ready = false;
  return {
    update({ x, z }) {
      const c = center.value;
      if (ready && Math.max(Math.abs(x - c.x), Math.abs(z - c.y)) < 36) return;
      c.set(Math.round(x / 48) * 48, Math.round(z / 48) * 48);
      rasterStreetField(map.image.data, c.x - FIELD_SIZE / 2, c.y - FIELD_SIZE / 2, blocks, canopy);
      map.needsUpdate = true;
      ready = true;
    }
  };
}

const sample = (xz) => texture(local.map, xz.sub(local.center).div(FIELD_SIZE).add(0.5)).level(0);

// Only indirect light. A wall at d, rising h above a flat yard, hides
// about (1 - cos(elevation)) / 2 of its diffuse skylight. Limit the
// height for short facades, keep light bounced by the street and close
// the last metre under steps. A crown blocks less light in winter.
// One filtered lookup also works when the occluder is behind the camera.
export function groundSky(u, p, ambient = 1) {
  if (!local) return float(ambient);
  const s = sample(p.xz);
  const d = s.r.mul(255 / DISTANCE_SCALE);
  const h = s.g.mul(127.5).clamp(1, 14);
  const wall = d.div(length(vec2(d, h))).oneMinus().mul(0.32)
    .add(smoothstep(0.28, 2.1, d).oneMinus().mul(0.075));
  const leaves = smoothstep(0.05, 0.42, s.a).mul(mix(0.19, 0.064, u.uLawnDormant));
  // Stay within the overlap of successive maps, also when the second
  // player is well outside the area around the primary camera.
  const r = p.xz.sub(local.center).abs();
  const fade = smoothstep(54, 82, length(p.sub(cameraPosition))).oneMinus()
    .mul(smoothstep(118, 123, max(r.x, r.y)).oneMinus());
  return wall.add(leaves).mul(fade).oneMinus().mul(ambient);
}

// One broad sample of the same moving sky as the sun sees. Keep the
// reflection cool against the warm bodywork in late afternoon.
export function skyLight(u, p, r, night, high = false) {
  const sun = u.uSkySunDir;
  const sky = mix(u.uSkyHorizonColor, u.uSkyTopColor, smoothstep(0, 0.78, r.y)).mul(1.48);
  const plane = r.xz.mul(CLOUD_SCALE).div(r.y.max(0.04));
  const cloud = texture(cloudLayer.field, cloudUV(p.xz, plane)).level(1.7).r;
  const cover = smoothstep(-0.05, 0.1, cloud.add(cloudLayer.cover.mul(0.94)).sub(0.99))
    .mul(smoothstep(0.04, 0.18, r.y)).mul(night.oneMinus());
  const glint = dot(sun, r).max(0).pow(16).mul(night.oneMinus());
  const day = mix(sky, u.uSunColor.mul(1.28), cover.mul(0.83)).add(u.uSunColor.mul(glint.mul(0.86)));
  if (high) return day;
  const road = mix(vec3(0.19, 0.175, 0.162), vec3(0.013, 0.019, 0.029), night);
  return mix(road, day, smoothstep(-0.06, 0.045, r.y));
}

// Reconstruct floors and shop bays along the struck facade. The bearing
// is stored modulo pi, so flip the normal to face the incident ray.
function faceLight(u, q, y, dir, night) {
  const code = floor(sample(floor(q).add(0.5)).b.mul(255).add(0.5)).toVar();
  const angle = floor(code.div(8)).mul(Math.PI / 32);
  const tangent = vec2(cos(angle), sin(angle));
  const normal = vec2(tangent.y, tangent.x.negate());
  const facing = dot(normal, dir).sign().negate();
  const sun = max(0, dot(normal, u.uSkySunDir.xz).mul(facing));
  const kind = code.mod(8);
  const type = (n) => abs(kind.sub(n)).lessThan(0.5);
  const glass = type(2);
  const masonry = type(1).select(vec3(0.43, 0.18, 0.108),
    type(5).select(vec3(0.122, 0.063, 0.056), type(6).select(vec3(0.51, 0.315, 0.183),
    type(4).or(glass).select(vec3(0.13, 0.17, 0.21), vec3(0.61, 0.52, 0.4)))));
  const bay = vec2(dot(q, tangent).mul(0.46), y.mul(0.263)).toVar();
  const uv = abs(fract(bay).sub(0.5));
  const display = smoothstep(4.0, 3.25, y).mul(smoothstep(0.5, 1.05, y));
  const width = glass.select(float(0.46), mix(0.235, 0.44, display));
  const window = smoothstep(width.add(0.058), width.sub(0.058), uv.x).mul(smoothstep(0.395, 0.27, uv.y));
  const lit = fract(sin(dot(floor(bay), vec2(22.63, 77.98))).mul(918.26));
  // Broken rows of warm lights with darker lintels and mullions.
  const frame = smoothstep(0.00, 0.044, uv.x).mul(0.55).add(0.45);
  const lamp = smoothstep(0.42, 0.91, lit).mul(window).mul(night).mul(frame);
  const trim = smoothstep(0.33, 0.42, uv.y);
  const wall = mix(masonry, vec3(0.033, 0.061, 0.095), window).mul(trim.mul(0.34).add(0.9));
  const shade = mix(vec3(0.47, 0.56, 0.69).add(u.uSunColor.mul(sun.mul(1.85))), vec3(0.06, 0.068, 0.088), night);
  const tungsten = mix(vec3(0.62, 0.7, 0.77), vec3(1.31, 0.76, 0.33), smoothstep(0.63, 0.81, lit));
  return wall.mul(shade).add(tungsten.mul(lamp));
}

// Trace reflected rays in plan, including streets behind the viewer.
// Heights are relative to street level. Fade the last few metres into
// the surrounding sky and keep distant cars on the ordinary sky probe.
export function streetRadiance(u, p, r, height, wallDistance = null, backdrop = null) {
  return Fn(() => {
    const night = smoothstep(0.44, 1.49, u.uInteriorGlow).toVar();
    const env = (backdrop ?? skyLight(u, p, r, night)).toVar();
    const flat = length(r.xz).max(0.001);
    const dir = r.xz.div(flat).toVar(), rise = r.y.div(flat).toVar();
    const t = float(1.65).toVar(), leaves = float(0).toVar();
    const from = p.xz.sub(local.center).abs();
    // The field scrolls by a block at a time. Fade by eye distance,
    // within the overlap, so that step never reaches the reflection.
    const nearEye = smoothstep(54, 35, length(p.xz.sub(cameraPosition.xz)));
    const nearby = nearEye.mul(smoothstep(94, 90, max(from.x, from.y))).toVar();
    If(nearby.greaterThan(0), () => {
      Loop(10, () => {
        const y = height.add(t.mul(rise)).toVar();
        If(y.lessThan(-0.1).or(y.greaterThan(126)).or(t.greaterThan(66)), () => { Break(); });
        const q = p.xz.add(dir.mul(t)).toVar();
        const s = sample(q).toVar();
        const d = s.r.mul(255 / DISTANCE_SCALE);
        const reach = smoothstep(66, 42, t).mul(nearby);
        const crown = smoothstep(3.2, 5.6, y).mul(smoothstep(-0.9, 1.2, s.a.mul(255 / 7.5).sub(y)));
        leaves.assign(max(leaves, crown.mul(reach)));
        If(d.lessThan(1.03), () => {
          const roof = smoothstep(-0.5, 0.32, s.g.mul(127.5).sub(y));
          env.assign(mix(env, faceLight(u, q, y, dir, night), reach.mul(roof)));
          // Rear-view mirrors also composite traffic in front of this wall.
          if (wallDistance) wallDistance.assign(mix(wallDistance, t, roof));
          Break();
        });
        t.addAssign(d.mul(0.82).clamp(0.9, 9));
      });
    });
    const bare = u.uLawnDormant;
    const canopy = mix(vec3(0.056, 0.12, 0.039), vec3(0.12, 0.071, 0.044), bare);
    return mix(env, canopy.mul(night.mul(-0.92).add(1)), leaves.mul(bare.mul(-0.53).add(0.83)));
  })();
}

// The same glass over a furnished room and over its distant stand-in.
// A little bow in each sheet catches a different strip of sky. Start
// outside the building so a grazing ray clears this wall.
export function shopGlass(u, p, n, view, pane, y) {
  const tangent = vec3(n.z, 0, n.x.negate());
  const bow = fract(pane).sub(0.5).mul(0.014);
  const glass = normalize(n.add(tangent.mul(bow)).add(vec3(0, y.mul(0.004), 0)));
  const r = reflect(view.negate(), glass);
  const across = streetRadiance(u, p.add(n.mul(1.12)), r, y);
  const night = smoothstep(0.35, 1.15, u.uInteriorGlow);
  const edge = max(smoothstep(1.96, 2.87, y), smoothstep(0.5, 0.27, y));
  const gain = mix(0.69, 0.85, night).mul(edge.mul(-0.34).add(1));
  const fres = dot(view, n).abs().clamp().oneMinus().pow(2.2);
  const alpha = fres.mul(0.65).add(0.155).add(edge.mul(0.12)).mul(mix(1.0, 0.71, night));
  return vec4(across.mul(vec3(0.81, 0.94, 0.98)).mul(gain), alpha.clamp(0.05, 0.9));
}
