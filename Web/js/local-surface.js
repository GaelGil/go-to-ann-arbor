import * as THREE from 'three/webgpu';
import { abs, cameraPosition, dot, length, max, mix, smoothstep, step, texture, uniform } from 'three/tsl';
import { TIER } from './device-tier.js';

// Two channels per camera in one map. Each player's view samples the
// nearer patch. They agree in the overlap because the centres move
// in whole texels of a fixed world grid.
const far = 1e5;
export function localSurface(name, size, tiled = false) {
  if (TIER.name !== 'full' && TIER.name !== 'light') return null;
  const map = new THREE.DataTexture(new Uint8Array(size * size * 4), size, size);
  map.name = name;
  map.magFilter = map.minFilter = THREE.LinearFilter;
  if (tiled) map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.needsUpdate = true;
  return { map, tiled, centers: uniform(new THREE.Vector4(far, far, far, far)) };
}

export function sampleSurface(local, xz, width, inner, outer, filter, radial = false) {
  if (!local) return null;
  const a = local.centers.xy, b = local.centers.zw;
  const u = a.sub(cameraPosition.xz), v = b.sub(cameraPosition.xz);
  const second = step(dot(v, v), dot(u, u));
  // A repeating field is indexed directly by the street. Its centre
  // only decides which player's data to read. Fade with the actual eye
  // so refilling the invisible strips never moves the snow line.
  const p = xz.sub(local.tiled ? cameraPosition.xz : mix(a, b, second));
  const uv = local.tiled ? xz.div(width) : p.div(width).add(0.5);
  // A clamped field can fade about the eye as long as it has enough
  // margin to cover the furthest camera position before a refresh.
  const distance = local.tiled ? length(p) : radial ? length(xz.sub(cameraPosition.xz)) : max(abs(p.x), abs(p.y));
  const fade = smoothstep(inner, outer, distance).oneMinus();
  const mask = filter ? filter(uv, fade) : texture(local.map, uv).level(0);
  return mix(mask.rg, mask.ba, second).mul(fade);
}

export function moveSurface(local, snap, paint) {
  const { centers, map } = local;
  const c = centers.value;
  let stale = true;
  function refresh(p, second) {
    const cx = second ? c.z : c.x, cz = second ? c.w : c.y;
    if (!stale && Math.max(Math.abs(p.x - cx), Math.abs(p.z - cz)) < snap * 0.625) return false;
    const x = Math.round(p.x / snap) * snap, z = Math.round(p.z / snap) * snap;
    if (second) { c.z = x; c.w = z; } else { c.x = x; c.y = z; }
    paint(map.image.data, second ? 2 : 0, x, z);
    return true;
  }
  return {
    get stale() { return stale; },
    invalidate() { stale = true; },
    update(first, second) {
      let dirty = refresh(first, false);
      if (second) dirty = refresh(second, true) || dirty;
      else c.z = c.w = far;
      if (dirty) map.needsUpdate = true;
      stale = false;
    }
  };
}
