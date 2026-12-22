// node Assets/Tools/check-world-pack.mjs
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { registerHooks } from 'node:module';

const store = globalThis.__worldPackStore = new Map();
const lamp = `
export const load = key => globalThis.__worldPackStore.get(key);
export const save = (key, value) => globalThis.__worldPackStore.set(key, value);
`;
registerHooks({
  resolve(name, context, next) {
    return name.endsWith('/lamp-game.js')
      ? { url: `data:text/javascript,${encodeURIComponent(lamp)}`, shortCircuit: true }
      : next(name, context);
  }
});

globalThis.location = { search: '?world=ann-arbor&season=12-15' };
const { WORLD_PACKS, DEFAULT_WORLD_ID, ACTIVE_WORLD, resolveWorld, worldAsset, worldAssets, worldStateKey, worldHas, worldURL } = await import('../../Web/js/world-pack.js');

assert.equal(ACTIVE_WORLD, WORLD_PACKS['ann-arbor']);
assert.equal(DEFAULT_WORLD_ID, 'san-francisco');
assert.equal(resolveWorld(), WORLD_PACKS['san-francisco']);
assert.equal(resolveWorld('ann-arbor'), ACTIVE_WORLD);
assert.equal(resolveWorld('san-francisco'), WORLD_PACKS['san-francisco']);
assert.throws(() => resolveWorld('missing'), /Unknown world pack: missing/);
assert(Object.isFrozen(WORLD_PACKS));
assert(Object.isFrozen(ACTIVE_WORLD));
assert(Object.isFrozen(ACTIVE_WORLD.transitFeeds));
assert(Object.isFrozen(ACTIVE_WORLD.features));
assert.equal(worldAsset('data/elevation.bin.gz'), 'data/elevation.bin.gz');
assert.equal(worldAsset('./data/elevation.bin.gz'), 'data/elevation.bin.gz');
assert.equal(worldAsset('./data/elevation.bin.gz', { assetRoot: 'worlds/test' }), 'worlds/test/data/elevation.bin.gz');
assert.deepEqual(worldAssets(['data/a', './data/b']), ['data/a', 'data/b']);
assert.equal(worldHas('airport'), true);
assert.equal(worldHas('local-radio'), true);
assert.equal(worldHas('airport', WORLD_PACKS['san-francisco']), false);
assert.equal(worldHas('local-radio', WORLD_PACKS['san-francisco']), false);
assert.equal(worldURL('san-francisco', 'https://example.test/game?season=12-15#map'), '/game?season=12-15&world=san-francisco#map');
assert.equal(worldStateKey('player'), 'ann-arbor:player');
assert.equal(worldStateKey('player', { id: 'test' }), 'test:player');

const { worldLoad, worldSave } = await import('../../Web/js/world-state.js');
worldSave('player', { x: 12 });
assert.deepEqual(worldLoad('player'), { x: 12 });
assert.deepEqual(store.get('ann-arbor:player'), { x: 12 });
assert.equal(store.has('player'), false);

const { GEO } = await import('../../Web/js/world-geodata.js');
assert.equal(GEO.city, 'annarbor');
assert(Number.isFinite(GEO.frame.lat0));
assert(Number.isFinite(GEO.frame.lon0));

const { dogCitation, KINDS } = await import('../../Web/js/wanted.js');
assert.match(dogCitation(false, false), /Ann Arbor City Code/);
assert.match(KINDS.speed.law, /^MCL /);

const modules = new URL('../../Web/js/', import.meta.url);
for (const name of readdirSync(modules).filter((name) => name.endsWith('.js') && name !== 'world-geodata.js')) {
  const source = readFileSync(new URL(name, modules), 'utf8');
  assert(!/from\s+['"]\.\/city-geodata\.js['"]/.test(source), `${name} bypasses the world geodata boundary`);
}

const index = readFileSync(new URL('../../Web/index.html', import.meta.url), 'utf8');
assert(index.includes("import './js/world-geodata.js'"));
assert(index.includes('href: worldAsset(path)'));
assert(index.includes('id="world-picker"'));
for (const path of ['js/city-geodata.js', 'js/tree-geodata.bin.gz', 'js/building-geodata.bin.gz']) {
  assert(!index.includes(`href="./${path}"`), `${path} is preloaded without the active world`);
}

const lampDevice = readFileSync(new URL('../../Web/lamp-device.js', import.meta.url), 'utf8');
assert.match(lampDevice, /export default \{\};/, 'Static browser runs need a default Lamp device descriptor');

const main = readFileSync(new URL('../../Web/js/main.js', import.meta.url), 'utf8');
assert(!main.includes('minX: 1e9'), 'Disabled features must not leak sentinel geometry into shared spatial grids');
assert(main.includes('...(bandShellPart.made.footprint ? [bandShellPart.made.footprint] : [])'));

console.log('World pack registry, assets, state and geodata boundary OK');
