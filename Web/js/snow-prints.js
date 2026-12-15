import { Fn, If, floor, fract, mix, texture, vec2, vec4 } from 'three/tsl';
import { hot } from '../lamp-game.js';
import { localSurface, moveSurface, sampleSurface } from './local-surface.js';
import { soleField, STRIDE_MAP, SPAN } from './sole-field.js';

// No texture or tracking work until snow actually coats the ground.
// Keep the binding for the lifetime of snow-dressed materials.
const state = hot(import.meta).keep('snowPrints', () => ({}));

// A cubic B-spline keeps the snow normal continuous over individual
// texel edges. Four bilinear taps, only inside the active patch.
const tread = Fn(([uv, fade]) => {
  const out = vec4(0).toVar();
  If(fade.greaterThan(0), () => {
    const p = uv.mul(STRIDE_MAP).sub(.5);
    const cell = floor(p).add(.5), f = fract(p), g = f.oneMinus();
    const w0 = g.mul(g).mul(g).div(6);
    const w3 = f.mul(f).mul(f).div(6);
    const a = w0.add(f.mul(3).sub(6).mul(f).mul(f).add(4).div(6));
    const b = a.oneMinus();
    const lo = cell.sub(w0.div(a)).div(STRIDE_MAP);
    const hi = cell.add(1).add(w3.div(b)).div(STRIDE_MAP);
    const read = (u, v) => texture(state.patch.map, vec2(u, v)).level(0);
    out.assign(mix(mix(read(lo.x, lo.y), read(hi.x, lo.y), b.x),
      mix(read(lo.x, hi.y), read(hi.x, hi.y), b.x), b.y));
  });
  return out;
});

export function printsAt(p) {
  state.patch ??= localSurface('Footprints in fresh snow', STRIDE_MAP);
  return sampleSurface(state.patch, p, SPAN, SPAN * .40, SPAN * .49, tread);
}

export function createSnowPrints() {
  let trails, raster, first, second, lastUpload = -1, active = false;
  function clear() {
    if (!trails) return;
    state.patch.centers.value.set(1e5, 1e5, 1e5, 1e5);
    trails = raster = null;
    active = false;
  }
  function start() {
    trails = soleField();
    raster = moveSurface(state.patch, 1, (data, channel, x, z) => {
      if (!second) data.fill(0);
      else for (let k = channel; k < data.length; k += 4) data[k] = data[k + 1] = 0;
      trails.paint(data, channel, x, z);
    });
  }
  function inside(foot, center) {
    return Math.max(Math.abs(foot.px - center.x), Math.abs(foot.pz - center.z)) < SPAN;
  }
  function stamp(foot, scale, y) {
    // Only on the terrain, never from an upper level onto the ground
    // below it. The receiving shader clips each tread to actual snow.
    if (active && Math.abs(foot.py - y) < .3 && (inside(foot, first) || (second && inside(foot, second)))) {
      trails.add(foot, scale);
    }
  }
  return {
    begin(now, cover, eye, other) {
      if (!state.patch || cover < .06) { clear(); return; }
      if (!trails) start();
      first = eye;
      second = other;
      active = true;
      if (trails.advance(now)) raster.invalidate();
    },
    stamp,
    end(now) {
      if (!active || now - lastUpload < 1 / 15) return;
      // In a car or in flight, don't upload a blank field every metre.
      if (!trails.near(first) && !(second && trails.near(second))) {
        state.patch.centers.value.set(1e5, 1e5, 1e5, 1e5);
        return;
      }
      raster.update(first, second);
      lastUpload = now;
    },
    dispose: clear
  };
}
