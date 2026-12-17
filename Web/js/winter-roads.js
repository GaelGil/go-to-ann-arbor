import * as THREE from 'three/webgpu';
import { texture, vec2 } from 'three/tsl';
import { GEO } from './city-geodata.js';
import { fingerprint, traceRoads, roadValue, SIDE, STEP, WEST, NORTH } from './road-field.js';
import { winterRoutes, winterKey } from './winter-routes.js';

// Positive on the regular salt runs, negative on plow-only streets.
// The through route stays clear across the mouth of a residential street.
function winterField() {
  const bytes = new Uint8Array(SIDE * SIDE).fill(128);
  const graph = GEO.roadGraph;
  if (graph && fingerprint(graph) === winterKey && winterRoutes.length === graph.links.length) {
    const codes = Uint8Array.from(winterRoutes, c => +(c === 'p'));
    traceRoads(graph, codes, (i, _, w) => { bytes[i] = Math.min(bytes[i], 128 - Math.round(127 * w)); });
    for (let i = 0; i < codes.length; i++) codes[i] = +(winterRoutes[i] === 's');
    traceRoads(graph, codes, (i, _, w) => {
      bytes[i] = Math.max(bytes[i], 1 + Math.round(254 * w));
    });
  }
  const map = new THREE.DataTexture(bytes, SIDE, SIDE, THREE.RedFormat);
  map.name = 'Ann Arbor winter treatment';
  map.minFilter = map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

let field;
export function treatmentAt(x, z) {
  field ??= winterField();
  return roadValue(field.image.data, x, z);
}

export function roadTreatment(xz) {
  field ??= winterField();
  const uv = xz.sub(vec2(WEST, NORTH)).div(SIDE * STEP);
  return texture(field, uv).level(0).r.mul(255).sub(128).div(127);
}
