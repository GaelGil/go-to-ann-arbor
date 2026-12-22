// Ann Arbor's nature-area walks. Share the corrected lines and widths with
// the renderer, map, grass, trunks, pedestrian routes, foot and wheel support.
// Keep the generated survey untouched. Distances are metres east and south.
import { GEO } from './world-geodata.js';
import { worldHas } from './world-pack.js';

// The anti-duplication buffer in build-annarbor.py cuts the city's paths
// 7 m short of an OSM junction. Use the continuous stretches of the city's
// Non-Motorized Routes here (OBJECTID below), meeting the existing tread at
// the two surveys' common forks. Drop isolated slivers of the same paths.
const links = [
  // Bird Hills, west fork of the north-south trail (517).
  [1, 1.5, -1063.7,-2674.8, -1063.2,-2689.6, -1060.3,-2699.9, -1059.3,-2713.4, -1060.7,-2720.3,
    -1060.4,-2728.3, -1062.6,-2732.7, -1073.4,-2738.8, -1075.5,-2742.8, -1074.5,-2751.4,
    -1075.8,-2759.6, -1072,-2770, -1071.9,-2775.4, -1076,-2787.3, -1077.1,-2797.6, -1082.1,-2808.7,
    -1082.9,-2813.3, -1077.4,-2836.3, -1074.8,-2839.2],
  // Pioneer Woods to Greenview (547).
  [1, 1.5, -950.5,2113.9, -952.2,2121.2, -952,2124.1, -935.9,2123.8, -930.7,2128.6, -915.3,2129.6,
    -898.4,2127.6, -861,2128.3, -854.3,2130.3],
  // Olson, west of the lot (741, 746) and the east connection to the paved loop (736, 744, 731).
  [1, 1.3, 1188.1,-4259.9, 1192.8,-4264.9, 1199.7,-4267.8, 1208.2,-4268.5, 1220.4,-4266, 1228.2,-4266,
    1235.2,-4267.5, 1247.7,-4271],
  [1, 1.3, 1235.2,-4267.5, 1234,-4255.4, 1240.9,-4251.7, 1246.7,-4244.7, 1248.8,-4244.4, 1257.3,-4247.6, 1261.4,-4251.8],
  [1, 1.3, 1618.3,-4249.1, 1620.2,-4247.1, 1633.4,-4244.1, 1644.8,-4248.3],
  [1, 1.3, 1650.6,-4262.9, 1644.8,-4248.3, 1646.6,-4240.3, 1650.9,-4231.3, 1650,-4224.2,
    1652,-4218.5, 1652.4,-4192.6, 1654.8,-4180.6, 1654,-4164.3, 1658.6,-4128.2, 1656.5,-4117.7, 1656.8,-4110.1],
  [1, 1.3, 1650.9,-4231.3, 1639.9,-4232.5, 1635.4,-4231.4],
  // The Arb, from the Geddes fork up to the ridge above Main Valley (919).
  [1, 1.55, 2009.9,327.8, 2019.4,303.5, 2025.2,283, 2024,264.6, 2029.8,242.6, 2036.3,232.8,
    2035,205.8, 2045.1,184.6, 2063,164.9, 2123.6,126.4, 2136.4,113, 2137.9,106.6, 2157.3,70.6, 2165.3,64.1],

  // Two short boardwalks below the importer's four-metre cutoff in
  // Eberwhite Woods (OSM ways 663954850, 663954878).
  [3, 1.55, -1467.9,756.3, -1470.8,756.5],
  [3, 1.55, -1607.6,851, -1605.3,851.4],
  // OSM steps linking the Arb's paths (316101426, 316101437, 637650247)
  // and the path at Barton Dam (1408636535).
  [4, 1.5, 1955,-211.1, 1960.2,-209.6, 1964.4,-205.2, 1965.7,-197.2],
  [4, 1.5, 2058.9,196.1, 2053.8,204.6, 2048.5,208.6, 2046.5,211, 2045.8,217.5, 2043.7,219.3,
    2041.8,222.1, 2039.8,222.8, 2038,226.1, 2036,226.2, 2032.7,223.9, 2029.9,225.9, 2026.6,230.4,
    2021.5,234.8, 2015.9,237.2, 2012,238, 2007.7,242.7, 2004.5,248.1],
  [4, 1.5, 2258.5,-317, 2275.2,-325.9, 2281.7,-331.4, 2286.4,-340.2],
  [4, 1.5, -471,-3152, -482.8,-3145.1]
];

const parks = new Set(['Nichols Arboretum', 'Bird Hills Nature Area', 'Barton Nature Area', 'Olson Park',
  'Eberwhite Nature Area', 'Pioneer Woods Nature Area', 'Greenview Nature Area']);
const areas = [];
for (const { name, rings } of GEO.parks) {
  if (!parks.has(name)) continue;
  for (const p of rings) {
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < p.length; i += 2) {
      x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]);
      z0 = Math.min(z0, p[i + 1]); z1 = Math.max(z1, p[i + 1]);
    }
    areas.push({ name, p, x0, z0, x1, z1 });
  }
}

function parkOf(t) {
  // The ends often sit on the boundary. Sample the segments themselves.
  for (let i = 2; i + 3 < t.length; i += 2) {
    const x = (t[i] + t[i + 2]) / 2, z = (t[i + 1] + t[i + 3]) / 2;
    for (const { name, p, x0, z0, x1, z1 } of areas) {
      if (x < x0 || x > x1 || z < z0 || z > z1) continue;
      let inside = false;
      for (let a = 0, b = p.length - 2; a < p.length; b = a, a += 2) {
        if ((p[a + 1] > z) !== (p[b + 1] > z) &&
          x < p[a] + (p[b] - p[a]) * (z - p[a + 1]) / (p[b + 1] - p[a + 1])) inside = !inside;
      }
      if (inside) return name;
    }
  }
}

// The Arb's compacted drives, plus the woodchip Laurel Ridge trail.
// Key on coordinates from the original ways instead of array indices.
const gravel = new Set(['2013.6,-66.3', '2280.1,-353.8', '1800.7,-510.5', '2323.7,-368.5', '2019.1,-243.9',
  '1948.2,420.1', '1917,-122.3', '2023.7,-72.1', '2166.1,-63', '2293.9,-357.3', '2337.1,-385.2']);
const ridge = new Set(['1817.7,-126.7', '1925.7,-125.6']);

export const TRAILS = [];
export const HIKING_PATHS = [];
// Signed finish used by the shared dirt material. Negative is crushed
// stone, zero packed earth, positive the amount of loose bark on top.
export const trailFinish = new Map();

// The individual clipped imports, keyed like the finishes above. Leave
// other narrow paths intact when the surveys are regenerated.
const fragments = new Set([
  '-1087.5,-2354.6', '-1411.5,-2335.9', '-1063.2,-2688.3', '-1021.2,-2836.3', '-907.6,-3166.6', '-888.8,-3222.8',
  '-952.2,2121.2', '-895.1,2127.7', '1255.3,-4107.8', '1650.9,-4231.3', '1624.2,-4245.8', '1192.9,-4264.9',
  '1650.6,-4262.9', '1235.2,-4267.5', '1259.5,-4273.1', '2024.9,284.2', '2035.3,212.4', '2069,161.1',
  '2113.6,132.9', '1937.9,114.9', '3028.4,-100.1', '2602,-313.8', '2510.9,-356.9', '2560.4,-365.6',
  '2260.2,-171.3', '-561.8,-2638.5', '-1671.8,727.3', '-986.9,2331.6', '-1205.7,2310.1', '-459.7,-3149.8'
]);

function add(t, extra) {
  const park = parkOf(t);
  if (park && t[0] === 1) {
    const key = t[2] + ',' + t[3];
    if (!extra && t[1] === 1.2 && fragments.has(key)) return;
    let width = 1.55, finish = 0;
    if (park === 'Eberwhite Nature Area' && (key === '-1532.6,856.4' || key === '-1662.1,663')) {
      // OSM boardwalks 663954861 and 663954887, labelled nature trail by the city.
      t = [3, Math.max(1.55, t[1]), ...t.slice(2)];
    } else {
      if (park === 'Nichols Arboretum' && gravel.has(key)) { finish = -1; width = 2.65; }
      else if (park === 'Eberwhite Nature Area' || park === 'Pioneer Woods Nature Area' || ridge.has(key)) {
        finish = 1; width = 1.85;
      } else if (park === 'Bird Hills Nature Area') { finish = .48; width = 1.85; }
      else if (park === 'Olson Park') width = 1.35;
      if (width > t[1]) t = [1, width, ...t.slice(2)];
      trailFinish.set(t, finish);
    }
  }
  if (park) HIKING_PATHS.push(t);
  TRAILS.push(t);
}
for (const t of GEO.trails) add(t, false);
for (const t of worldHas('ann-arbor-landmarks') ? links : []) add(t, true);
