// Double-hung windows. All distances here are metres in the plane of a
// single sash or a pair, with the origin at the centre of the opening.
// Reuse the apartment atlas, but look into a smaller room. The seasonal
// decorations in houses.js stand closer to the glass than the furniture.
import {
  Fn, If, abs, dot, floor, fract, max, min, mix, normalize, positionWorld,
  reflect, sign, sin, smoothstep, step, vec2, vec3
} from 'three/tsl';
import { apartmentDecor } from './room-decor.js';
import { streetRadiance } from './street-reflections.js';

function interior(p, slope, size, salt, footprint, lamp, dusk) {
  const layout = floor(fract(salt.mul(9.17)).mul(16));
  const mirror = step(0.52, salt);
  const span = vec2(size.x.mul(0.8).add(3.05), 2.67);
  const back = fract(salt.mul(7.61)).mul(1.4).add(3.16);
  // Intersect the back, the side walls and the floor/ceiling. The
  // furniture is cut off by the first wall reached, even at a rake.
  const limits = span.mul(0.5).sub(p.mul(sign(slope))).div(max(abs(slope), vec2(0.0001)));
  const t = min(back, min(limits.x, limits.y)).toVar();
  const hit = p.add(slope.mul(t)).div(span).add(0.5);
  const rear = step(back, t);
  const horizontal = step(limits.y, t);
  const overhead = step(0.0, slope.y);
  const uv = vec2(mix(hit.x, hit.x.oneMinus(), mirror), hit.y);
  const wall = apartmentDecor(uv, layout, footprint, false).rgb;
  const plaster = vec3(0.52, 0.46, 0.39).mul(t.div(back).mul(-0.28).add(1));
  const pool = smoothstep(0.0, 0.97, abs(t.div(back).sub(0.48)).mul(1.8)).oneMinus();
  const plane = mix(vec3(0.15, 0.098, 0.062), vec3(0.64, 0.60, 0.52), overhead);
  const shell = mix(mix(plaster, wall, rear), plane.mul(pool.mul(0.51).add(0.55)), horizontal);

  const depth = fract(salt.mul(1.84)).mul(0.87).add(1.15);
  const at = p.add(slope.mul(depth)).div(span).add(0.5);
  const layer = apartmentDecor(vec2(mix(at.x, at.x.oneMinus(), mirror), at.y), layout, footprint, true).toVar();
  const view = mix(shell, layer.rgb, layer.a.mul(smoothstep(0, 0.15, t.sub(depth))));
  // Linen panels or a part-lowered blind just inside the frame.
  const fabric = p.add(slope.mul(0.24));
  const edge = abs(fabric.x).div(size.x);
  const open = fract(salt.mul(4.77)).mul(0.47).add(0.44);
  const curtains = smoothstep(open.sub(0.05), open.add(0.03), edge);
  const fold = sin(fabric.x.mul(38)).mul(0.14).add(0.50);
  const height = fabric.y.div(size.y).mul(0.5).add(0.5);
  const blind = smoothstep(open.sub(0.022), open.add(0.02), height);
  const slat = sin(fabric.y.mul(137)).mul(smoothstep(0.01, 0.045, footprint.y).oneMinus()).mul(0.13).add(0.58);
  const venetian = step(0.65, salt);
  const fabricMask = mix(curtains, blind, venetian);
  const linen = mix(vec3(0.86, 0.76, 0.64), vec3(0.58, 0.65, 0.72), step(0.46, salt));
  const screen = linen.mul(mix(fold, slat, venetian));
  const room = mix(view, screen, fabricMask.mul(0.93));
  const warm = mix(vec3(1.0, 0.64, 0.30), vec3(0.81, 0.88, 1.0), step(0.82, salt));
  const sky = vec3(0.15, 0.17, 0.20).mul(dusk.mul(-0.94).add(1));
  return room.mul(sky.add(warm.mul(lamp).mul(pool.mul(0.63).add(0.89))));
}

export function houseGlass(u, { mask, x, y, hw, bottom, top, normal, eye, tangent, height, salt, lamp, dusk, fw, trim }) {
  return Fn(() => {
    const half = vec2(hw, top.sub(bottom).mul(0.5)).max(vec2(0.10)).toVar();
    const p = vec2(x, y.sub(bottom.add(top).mul(0.5))).toVar();
    // Evaluate derivatives outside the conditional. No interior work on
    // the surrounding wall or when a whole opening is only a few pixels.
    const footprint = vec2(fw).toVar();
    const detail = smoothstep(0.057, 0.22, max(footprint.x, footprint.y)).oneMinus().toVar();
    const painted = vec3(trim).toVar();
    const far = vec3(0.043, 0.060, 0.081).mul(dusk.mul(-0.93).add(1));
    const room = far.add(vec3(0.42, 0.29, 0.15).mul(lamp)).toVar();
    If(mask.greaterThan(0.001).and(detail.greaterThan(0)), () => {
      const face = dot(eye, normal).abs().clamp();
      const slope = vec2(dot(eye, tangent), eye.y).div(max(face, 0.055)).toVar();
      const film = p.div(half).mul(0.006).add(salt.sub(0.5).mul(0.014));
      const n = normalize(normal.add(tangent.mul(film.x)).add(vec3(0, film.y, 0)));
      const r = reflect(eye, n);
      const street = streetRadiance(u, positionWorld.add(normal.mul(1.08)), r, height);
      const fres = face.oneMinus().pow(3);
      const reflected = street.mul(vec3(0.78, 0.89, 0.94)).mul(fres.mul(0.54).add(0.098));
      const inside = interior(p, slope, half, salt, footprint, lamp, dusk);
      const glazing = inside.mul(fres.oneMinus()).add(reflected);
      const clearance = half.sub(abs(p.add(slope.mul(0.105))));
      const inset = min(clearance.x, clearance.y);
      const width = max(footprint.x, footprint.y);
      const reveal = smoothstep(width.negate(), width, inset);
      const casing = painted.mul(mix(0.20, 0.018, dusk).add(lamp.mul(0.13)));
      const shade = smoothstep(0, 0.095, inset).mul(0.39).add(0.61);
      room.assign(mix(room, mix(casing, glazing.mul(shade), reveal), detail));
    });
    return room;
  })();
}
