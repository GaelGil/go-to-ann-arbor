// Offline. See pavement.md for the input files, scope and refresh steps.
import { readFileSync } from 'node:fs';
import { GEO } from '../../Web/worlds/ann-arbor/js/city-geodata.js';
import { fingerprint } from '../../Web/js/road-field.js';
import { project, roadSamples, survey } from './road-survey.mjs';

const [local1, local2, local3, regional1, regional2, recent] = process.argv.slice(2);
const numbers = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];
function street(s) {
  // The city calls Miller Ave Miller Rd. 7th vs Seventh is also common.
  const key = (s || '').toLowerCase().replaceAll(/[^a-z0-9]+/g, ' ').trim()
    .replace(/^(n|s|e|w|north|south|east|west) /, '')
    .replace(/ (street|st|avenue|ave|drive|dr|blvd|boulevard|road|rd|ln|lane|ct|court|cir|circle|parkway|pkwy|pl|place|trail|trl)$/, '')
    .replace(/^(\d+)(st|nd|rd|th)$/, '$1');
  const n = numbers.indexOf(key);
  return n >= 0 ? String(n + 1) : key;
}

const rating = f => ({
  name: street(f.SEGNAME),
  value: /^(Asphalt|Composite)$/.test(f.SURFTYPE) && f.PASER2025 >= 1 && f.PASER2025 <= 10 ? f.PASER2025 : 0
});
const city = survey([local1, local2, local3], rating);
const county = survey([regional1, regional2], rating);

// Filter by both street name and work polygon. A project that only
// crosses a street should never erase that street's own condition.
const projects = new Map();
const work = JSON.parse(readFileSync(recent, 'utf8'));
if (!work.features?.length || work.properties?.exceededTransferLimit) throw Error('Incomplete street-cut data');
for (const { properties: f, geometry: g } of work.features) {
  if (+f.YearResurfaced !== 2026) continue;
  const key = street(f.StreetName);
  if (!projects.has(key)) projects.set(key, []);
  for (const rings of g.type === 'Polygon' ? [g.coordinates] : g.coordinates) {
    projects.get(key).push({ rings: rings.map(r => r.map(project)), rehab: f.ConstructionSchedule?.startsWith('Res/Rehab') });
  }
}
function contains(rings, x, z) {
  let inside = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [u, v] = ring[i], [a, b] = ring[j];
      if ((v > z) !== (b > z) && x < (a - u) * (z - v) / (b - v) + u) inside = !inside;
    }
  }
  return inside;
}

const tally = { city: 0, county: 0, rehab: 0, maintained: 0 };
const codes = roadSamples(({ name, samples, kind, direction, len, width }) => {
  const key = street(name);
  if (!key || len < 3 || kind === 0 || kind === 5) return '-';
  const limit = Math.min(12, Math.max(5, width / 2 + (direction ? 3 : 0)));
  const scores = [];
  let matched = 0, municipal = 0, rehab = 0, maintained = 0;
  for (const { x, z, dx, dz, weight } of samples) {
    const local = city(x, z, dx, dz, limit);
    const fromCity = local?.name === key;
    const record = fromCity ? local : county(x, z, dx, dz, limit);
    if (record?.name !== key || !record.value) continue;
    matched += weight;
    if (fromCity) municipal += weight;
    scores.push([record.value, weight]);
    for (const job of projects.get(key) || []) {
      if (!contains(job.rings, x, z)) continue;
      if (job.rehab) rehab += weight;
      else maintained += weight;
      break;
    }
  }
  if (matched < len * .62) return '-';
  // Newer work suppresses the old damage. R and M are visual treatments,
  // never invented PASER scores. Otherwise take the length-weighted median.
  if (rehab >= len * .55) { tally.rehab++; return 'R'; }
  if (maintained >= len * .55) { tally.maintained++; return 'M'; }
  tally[municipal >= matched / 2 ? 'city' : 'county']++;
  let sum = 0;
  for (const [score, metres] of scores.sort((a, b) => a[0] - b[0])) {
    sum += metres;
    if (sum >= matched / 2) return score.toString(16);
  }
  throw Error('No condition for ' + name);
}).join('');
console.error(tally);
console.log('// 2025 City of Ann Arbor and WATS, plus the 2026 street-cut map. See Assets/Tools/pavement.md.');
console.log('// One code per road link. 1-a = PASER 1-10, R = rehab, M = maintenance, - = no change.');
console.log('export const pavementKey = ' + fingerprint(GEO.roadGraph) + ';');
console.log('export const pavementRatings =\n  ' + codes.match(/.{1,100}/g).map(s => "'" + s + "'").join(' +\n  ') + ';');
