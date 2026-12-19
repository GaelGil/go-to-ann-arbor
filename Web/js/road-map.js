import * as THREE from 'three/webgpu';
import { texture, vec2 } from 'three/tsl';
import { GEO } from './world-geodata.js';
import { fingerprint, traceRoads, roadValue, SIDE, STEP, WEST, NORTH } from './road-field.js';
import { paintWinter } from './winter-roads.js';
import { pavementRatings, pavementKey } from './pavement-ratings.js';

// G is signed wear. Keep the middle close to the existing asphalt.
// The two maintenance codes supersede an older survey without scoring it.
const wear = { 1: 127, 2: 110, 3: 88, 4: 52, 5: 16, 6: -17, 7: -49, 8: -84, 9: -107, a: -127, R: -94, M: -36 };
function paintPavement(bytes, graph, key) {
  for (let i = 1; i < bytes.length; i += 2) bytes[i] = 128;
  if (!graph || key !== pavementKey || pavementRatings.length !== graph.links.length) return;
  const scores = Int8Array.from(pavementRatings, c => wear[c] || 0);
  // At overlaps keep the best covered, closest centreline, including
  // where an untreated road meets fresh asphalt. Borrow R as scratch
  // before the winter pass. This avoids another city-sized buffer.
  traceRoads(graph, scores, (i, score, weight, d2) => {
    const rank = Math.round(weight * 175) + Math.max(0, 80 - Math.round(d2));
    if (rank <= bytes[2 * i]) return;
    bytes[2 * i] = rank;
    bytes[2 * i + 1] = 128 + Math.round(score * weight);
  });
}

let map;
function streetMap() {
  if (map) return map;
  const bytes = new Uint8Array(SIDE * SIDE * 2);
  const graph = GEO.roadGraph, key = graph && fingerprint(graph);
  paintPavement(bytes, graph, key);
  paintWinter(bytes, graph, key);
  map = new THREE.DataTexture(bytes, SIDE, SIDE, THREE.RGFormat);
  map.name = 'Ann Arbor street treatment and pavement';
  map.minFilter = map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

export const treatmentAt = (x, z) => roadValue(streetMap().image.data, x, z);
export const pavementAt = (x, z) => roadValue(streetMap().image.data, x, z, 1);

export function surveyAt(xz) {
  const uv = xz.sub(vec2(WEST, NORTH)).div(SIDE * STEP);
  return texture(streetMap(), uv).level(0).rg.mul(255).sub(128).div(127);
}
