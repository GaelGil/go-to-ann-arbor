// Join survey lines to the actual road deck. All matching happens offline.
// A sample votes for a nearby, aligned survey line. Cross streets and
// incidental overlaps at the ends of a block shouldn't change the block.
import { readFileSync } from 'node:fs';
import { GEO } from '../../Web/worlds/ann-arbor/js/city-geodata.js';

const { nodes, links, names } = GEO.roadGraph;
const cell = v => Math.floor(v / 32);
export const project = ([lon, lat]) => [(lon + 83.74838) * 82487.0165, (42.27965 - lat) * 111078.7167];

export function survey(paths, classify) {
  const cells = new Map();
  const seen = new Set();
  for (const [index, path] of paths.entries()) {
    const data = JSON.parse(readFileSync(path, 'utf8'));
    const more = !!(data.exceededTransferLimit || data.properties?.exceededTransferLimit);
    if (!data.features?.length || more !== (index + 1 < paths.length)) throw Error('Incomplete survey ' + path);
    for (const { geometry: g, properties } of data.features) {
      const id = properties.OBJECTID ?? properties.FID;
      if (id != null && seen.has(id)) throw Error('Repeated record in ' + path);
      if (id != null) seen.add(id);
      const value = classify(properties);
      if (!value) continue;
      if (!g || !['LineString', 'MultiLineString'].includes(g.type)) throw Error('Expected WGS84 lines');
      for (const line of g.type === 'LineString' ? [g.coordinates] : g.coordinates) {
        let [x, z] = project(line[0]);
        for (let i = 1; i < line.length; i++) {
          const [u, v] = project(line[i]);
          const len = Math.hypot(u - x, v - z);
          if (len > .05) {
            const seg = { x, z, dx: (u - x) / len, dz: (v - z) / len, len, value };
            for (let a = cell(Math.min(x, u) - 14); a <= cell(Math.max(x, u) + 14); a++) {
              for (let b = cell(Math.min(z, v) - 14); b <= cell(Math.max(z, v) + 14); b++) {
                const key = a * 65536 + b;
                if (!cells.has(key)) cells.set(key, []);
                cells.get(key).push(seg);
              }
            }
          }
          x = u;
          z = v;
        }
      }
    }
  }
  return (x, z, dx, dz, limit) => {
    let pick = null, best = Infinity;
    for (const s of cells.get(cell(x) * 65536 + cell(z)) || []) {
      const alignment = Math.abs(s.dx * dx + s.dz * dz);
      if (alignment < .87) continue;
      const t = Math.max(0, Math.min(s.len, (x - s.x) * s.dx + (z - s.z) * s.dz));
      const d = Math.hypot(x - s.x - t * s.dx, z - s.z - t * s.dz);
      const score = d + 15 * (1 - alignment);
      if (d <= limit && score < best) { best = score; pick = s.value; }
    }
    return pick;
  };
}

export function roadSamples(visit) {
  return links.map(([a, b, name, width, , direction, shape, kind], index) => {
    const samples = [];
    let len = 0, x = nodes[a * 2], z = nodes[a * 2 + 1];
    for (let j = 0; j <= shape.length; j += 2) {
      const u = shape[j] ?? nodes[b * 2], v = shape[j + 1] ?? nodes[b * 2 + 1];
      const d = Math.hypot(u - x, v - z);
      const n = Math.ceil(d / 6);
      for (let k = 0; k < n; k++) {
        const t = (k + .5) / n;
        samples.push({ x: x + (u - x) * t, z: z + (v - z) * t, dx: (u - x) / d, dz: (v - z) / d, weight: d / n });
      }
      len += d;
      x = u;
      z = v;
    }
    return visit({ index, len, samples, kind, width, direction, name: names[name] });
  });
}
