import { traceRoads } from './road-field.js';
import { winterRoutes, winterKey } from './winter-routes.js';

// R is positive on the regular salt runs, negative on plow-only streets.
// The through route stays clear across the mouth of a residential street.
export function paintWinter(bytes, graph, key) {
  for (let i = 0; i < bytes.length; i += 2) bytes[i] = 128;
  if (!graph || key !== winterKey || winterRoutes.length !== graph.links.length) return;
  const codes = Uint8Array.from(winterRoutes, c => +(c === 'p'));
  traceRoads(graph, codes, (i, _, w) => { bytes[2 * i] = Math.min(bytes[2 * i], 128 - Math.round(127 * w)); });
  for (let i = 0; i < codes.length; i++) codes[i] = +(winterRoutes[i] === 's');
  traceRoads(graph, codes, (i, _, w) => { bytes[2 * i] = Math.max(bytes[2 * i], 1 + Math.round(254 * w)); });
}
