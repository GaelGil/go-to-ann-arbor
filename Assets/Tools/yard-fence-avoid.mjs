// node Assets/Tools/yard-fence-avoid.mjs > avoid.json
// What build-yard-fences.py keeps its fences off, as the game itself has it in the game's frame (metres east and south
// of Main and Liberty): the streets (for their sidewalks, and their names for the houses' fronts), the map's paths,
// the Border to Border Trail and the hiking trails, the parks, and the places that already have a fence of their own
// (the dog parks, the airport, the band shell). The ball diamonds and the pools are read from their own data files.
import './offline-scene.mjs';
globalThis.location = { search: '?world=ann-arbor&season=12-15&tier=full' };

const { GEO } = await import('../../Web/js/world-geodata.js');
const { TRAILS, HIKING_PATHS } = await import('../../Web/js/hiking-trails.js');
const { B2B_WAYS } = await import('../../Web/worlds/ann-arbor/js/b2b-data.js');
const { DOG_PARKS } = await import('../../Web/js/dog-park-sites.js');
const { AIRPORT } = await import('../../Web/js/airport-data.js');

const round = (list) => list.map((v) => Math.round(v * 10) / 10);
const out = {
  sidewalk: GEO.frame.sidewalk,
  // [name, width, [x, z, ...]]
  roads: GEO.roads.map((r) => [r[0], r[1], round(r[5])]),
  // [width, [x, z, ...]]: the map's paths, the hiking trails and the B2B
  paths: [...GEO.trails, ...TRAILS, ...HIKING_PATHS].map((t) => [t[1], round(t.slice(2))])
    .concat(B2B_WAYS.map((w) => [w[1], round(w.slice(2))])),
  parks: GEO.parks.map((p) => ({ name: p.name, cat: p.cat, rings: p.rings.map(round) })),
  dogParks: DOG_PARKS.map((d) => round(d.ring)),
  airport: round(AIRPORT.bounds),
  // the West Park band shell's fenced ring (band-shell.js), a circle round its outline's middle
  bandShell: [-736, -488, 22]
};
// (the page's clock and watchers keep node alive: out once the pipe has taken it all)
process.stdout.write(JSON.stringify(out), () => process.exit(0));
