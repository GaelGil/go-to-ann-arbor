// A pack's assetRoot mirrors Web's city-specific js/ and data/ paths. `?world=<id>` selects one for the page.
const WORLD_PACKS = Object.freeze({
  'ann-arbor': Object.freeze({
    id: 'ann-arbor',
    label: 'Ann Arbor',
    assetRoot: '.',
    timeZone: 'America/Detroit',
    weatherStation: 'KARB'
  })
});

const DEFAULT_WORLD_ID = 'ann-arbor';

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

export { WORLD_PACKS, ACTIVE_WORLD, resolveWorld, worldAsset, worldStateKey };
