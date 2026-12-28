// A pack's assetRoot mirrors Web's city-specific js/ and data/ paths. `?world=<id>` selects one for the page.
// Shared systems read only this descriptor and the files below assetRoot; authored features are opt-in.
const freezePack = (pack) => Object.freeze({
  ...pack,
  start: Object.freeze({ ...pack.start }),
  radio: pack.radio ? Object.freeze({ ...pack.radio }) : null,
  features: Object.freeze([...(pack.features || [])]),
  transitFeeds: Object.freeze((pack.transitFeeds || []).map((feed) => Object.freeze({
    ...feed,
    routeTypes: Object.freeze([...(feed.routeTypes || [])]),
    brand: Object.freeze({ ...(feed.brand || {}) })
  })))
});

const WORLD_PACKS = Object.freeze({
  'ann-arbor': freezePack({
    id: 'ann-arbor',
    label: 'Ann Arbor',
    outsideLabel: 'Washtenaw County',
    assetRoot: '.',
    buildingStyle: 'ann-arbor',
    timeZone: 'America/Detroit',
    weatherStation: 'KARB',
    winterDormancy: true,
    landmarks: 'js/landmarks.js',
    startLabel: 'Main Street',
    start: { x: 0, z: 0, heading: Math.PI },
    transitFeeds: [
      { id: 'theride', asset: 'data/theride.json.gz', routeTypes: [3, 11], vehicleStyle: 0, liveVehicles: 'https://rt.theride.org/gtfsrt/vehicles', brand: { label: 'TheRide', city: 'Ann Arbor', primary: '#046662', accent: '#fffdf3' } },
      { id: 'umbus', asset: 'data/umbus.json.gz', routeTypes: [3, 11], vehicleStyle: 1, brand: { label: 'U-M Transit', city: 'Ann Arbor', primary: '#0b2b4b', accent: '#ffd23d' } }
    ],
    radio: { asset: 'data/radio.json' },
    features: ['airport', 'ann-arbor-landmarks', 'b2b', 'boat-livery', 'cascades', 'country-outskirts', 'fishing', 'hook-game', 'live-closures', 'local-laws', 'wolverine']
  }),
  'san-francisco': freezePack({
    id: 'san-francisco',
    label: 'San Francisco',
    outsideLabel: 'Outside San Francisco',
    assetRoot: 'worlds/san-francisco',
    buildingStyle: 'san-francisco',
    timeZone: 'America/Los_Angeles',
    weatherStation: 'KSFO',
    winterDormancy: false,
    landmarks: 'js/landmarks.js',
    startLabel: '24th',
    start: { x: -965.7, z: 3957.6, heading: Math.PI },
    transitFeeds: [
      { id: 'muni', asset: 'data/muni.json.gz', routeTypes: [3, 11], vehicleStyle: 2, brand: { label: 'Muni', city: 'San Francisco', primary: '#c41230', accent: '#ffffff' } }
    ],
    radio: { asset: 'data/radio.json' },
    features: []
  })
});

const DEFAULT_WORLD_ID = 'san-francisco';

function resolveWorld(id = '') {
  const key = String(id || '').trim();
  if (!key) return WORLD_PACKS[DEFAULT_WORLD_ID];
  if (!Object.hasOwn(WORLD_PACKS, key)) throw new Error(`Unknown world pack: ${key}`);
  return WORLD_PACKS[key];
}

function selectedWorldId(search = globalThis.location?.search || '') {
  return new URLSearchParams(search).get('world') || '';
}

const ACTIVE_WORLD = resolveWorld(selectedWorldId());

function worldAsset(path, world = ACTIVE_WORLD) {
  const clean = String(path).replace(/^\.\//, '');
  return world.assetRoot === '.' ? clean : `${world.assetRoot.replace(/\/$/, '')}/${clean}`;
}

const worldStateKey = (key, world = ACTIVE_WORLD) => `${world.id}:${key}`;
const worldHas = (feature, world = ACTIVE_WORLD) => world.features.includes(feature);
const worldAssets = (paths, world = ACTIVE_WORLD) => paths.map((path) => worldAsset(path, world));

function worldURL(id, href = globalThis.location?.href || 'http://localhost/') {
  const world = resolveWorld(id);
  const url = new URL(href, 'http://localhost/');
  url.searchParams.set('world', world.id);
  return url.pathname + url.search + url.hash;
}

export { WORLD_PACKS, DEFAULT_WORLD_ID, ACTIVE_WORLD, resolveWorld, worldAsset, worldAssets, worldStateKey, worldHas, worldURL };
