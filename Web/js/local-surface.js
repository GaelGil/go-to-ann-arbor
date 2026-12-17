import * as THREE from 'three/webgpu';
import { abs, cameraPosition, length, max, smoothstep, texture, uniform } from 'three/tsl';
import { TIER } from './device-tier.js';

// A patch of the ground near the player, painted on the CPU into one map that follows them. Painters normally use
// R and G. Snow also uses B for landing pressure. The centre moves in whole texels of a fixed world grid, so what's
// painted never slides as the player goes.
const far = 1e5;
const centerUniform = () => uniform(new THREE.Vector2(far, far));
// (a surface kept from a run of the code before this one may lack its centre: given one here)
const centerOf = (local) => (local.center ??= centerUniform());
export function localSurface(name, size, tiled = false) {
  if (TIER.name !== 'full' && TIER.name !== 'light') return null;
  const map = new THREE.DataTexture(new Uint8Array(size * size * 4), size, size);
  map.name = name;
  map.magFilter = map.minFilter = THREE.LinearFilter;
  if (tiled) map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.needsUpdate = true;
  return { map, tiled, center: centerUniform() };
}

export function sampleSurface(local, xz, width, inner, outer, filter, radial = false) {
  if (!local) return null;
  // A repeating field is indexed directly by the street. Fade with the
  // actual eye so refilling the invisible strips never moves the snow line.
  const p = xz.sub(local.tiled ? cameraPosition.xz : centerOf(local));
  const uv = local.tiled ? xz.div(width) : p.div(width).add(0.5);
  // A clamped field can fade about the eye as long as it has enough
  // margin to cover the furthest camera position before a refresh.
  const distance = local.tiled ? length(p) : radial ? length(xz.sub(cameraPosition.xz)) : max(abs(p.x), abs(p.y));
  const fade = smoothstep(inner, outer, distance).oneMinus();
  const mask = filter ? filter(uv, fade) : texture(local.map, uv).level(0);
  return (filter ? mask : mask.rg).mul(fade);
}

export function moveSurface(local, snap, paint) {
  const { map } = local;
  const c = centerOf(local).value;
  let stale = true;
  return {
    get stale() { return stale; },
    invalidate() { stale = true; },
    update(at) {
      if (!stale && Math.max(Math.abs(at.x - c.x), Math.abs(at.z - c.y)) < snap * 0.625) return;
      const x = Math.round(at.x / snap) * snap, z = Math.round(at.z / snap) * snap;
      c.x = x; c.y = z;
      paint(map.image.data, 0, x, z);
      map.needsUpdate = true;
      stale = false;
    }
  };
}
