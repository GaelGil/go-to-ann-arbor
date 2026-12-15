import * as THREE from 'three/webgpu';
import { attribute, color, float, mix, positionWorld, smoothstep, texture, vec2 } from 'three/tsl';
import { bumpNormal, gravel } from './surface-tile.js';

// A signed height relative to the water on each side of the dams.
// Keep the shallow bed legible through clear water and carry the
// season up the banks. All grain is filtered in world space.
export function riverbedMaterial(weather) {
  const mat = new THREE.MeshStandardNodeMaterial();
  const rise = attribute('rise', 'float'), p = positionWorld.xz;
  const tile = gravel(), mottle = texture(tile, p.mul(.034));
  const curl = mottle.g.sub(.5);
  const ripple = texture(tile, vec2(p.x.mul(.076), p.y.mul(.29).add(p.x.mul(.134))).add(curl.mul(.17)));
  const pebble = texture(tile, p.mul(.26).add(curl.mul(.41)));
  const fine = texture(tile, p.mul(1.15));
  const grain = fine.b.sub(.5);
  const patch = texture(tile, p.mul(.094).add(curl.mul(.1)));
  const line = rise.add(curl.mul(1.93)).add(patch.g.sub(.5).mul(1.22)).add(fine.a.sub(.52).mul(.18));
  const shoal = smoothstep(-.62, .04, line);
  const fringe = smoothstep(.12, 1.08, line.add(pebble.g.sub(.5).mul(.58)));
  const damp = smoothstep(.0, .52, line).oneMinus();
  const sand = mix(color(0x31251a), color(0x645138), mottle.g);
  const silt = sand.mul(ripple.r.mul(.21).add(.83));
  const stone = mix(color(0x433e34), color(0x9a8d77), pebble.a);
  const rocks = smoothstep(.55, .9, pebble.r.add(pebble.g.mul(.33)).sub(curl));
  const gravelBed = mix(sand.mul(1.18), stone, rocks.mul(smoothstep(.28, .76, patch.r).mul(.49).add(.19)));
  const peat = mix(silt, gravelBed, shoal);
  const tuft = fine.a.sub(.45).mul(.34).add(ripple.g).add(curl.mul(.66));
  const grass = mix(color(0x364424), color(0x85903a), tuft);
  const rye = mix(grass, mix(color(0x594a31), color(0xaf9b61), tuft), weather.uLawnDormant);
  const wet = damp.max(weather.uRoadWetness.mul(.79));
  const rough = grain.mul(.71).add(fine.r.sub(.54).mul(.45)).add(1);
  mat.colorNode = mix(peat, rye, fringe).mul(rough).mul(wet.mul(-.28).add(1));
  mat.normalNode = bumpNormal(pebble.r.mul(.005).mul(fringe.oneMinus()).add(fine.r.mul(.0037)).add(grain.mul(.0013)));
  mat.roughnessNode = float(.96).sub(wet.mul(.4));
  mat.userData.snow = smoothstep(.09, .48, rise);
  mat.userData.snowSurface = 'bank';
  return mat;
}
