// node Assets/Tools/build-winter-roads.mjs salt.geojson plow.geojson > Web/js/winter-routes.js
// See winter-roads.md for the Cityworks queries and coverage.
import { roadSamples, survey } from './road-survey.mjs';
import { GEO } from '../../Web/worlds/ann-arbor/js/city-geodata.js';
import { fingerprint } from '../../Web/js/road-field.js';

const [saltFile, plowFile] = process.argv.slice(2);
// DA and PB serve downtown alleys and protected bikeways. Ignore
// those specialist routes when deciding how clear a motor lane is.
const salted = survey([saltFile], f => /^(1[AB]|0[2-7])$/.test(f.SALT));
const plowed = survey([plowFile], f => f.PLOW);
const tally = { s: 0, p: 0, '-': 0 };
const codes = roadSamples(({ len, samples, kind, width, direction }) => {
  if (kind === 0 || kind === 5 || len < 2) return '-';
  const reach = Math.min(12, Math.max(5, width * .47 + (direction ? 3 : 0)));
  let salt = 0, plow = 0;
  for (const { x, z, dx, dz, weight } of samples) {
    if (salted(x, z, dx, dz, reach)) salt += weight;
    if (plowed(x, z, dx, dz, reach)) plow += weight;
  }
  const code = salt >= .57 * len ? 's' : plow >= .57 * len ? 'p' : '-';
  tally[code] += len;
  return code;
}).join('');
console.error('Game centreline metres', tally);
console.log('// City of Ann Arbor, CWSStreets layers 1 and 2. See Assets/Tools/winter-roads.md.');
console.log('// One code per GEO.roadGraph link. s = salt, p = plow only, - = no change.');
console.log('export const winterKey = ' + fingerprint(GEO.roadGraph) + ';');
console.log('export const winterRoutes =\n  ' + codes.match(/.{1,100}/g).map(s => "'" + s + "'").join(' +\n  ') + ';');
