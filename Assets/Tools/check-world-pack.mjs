// node Assets/Tools/check-world-pack.mjs
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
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
const { WORLD_PACKS, DEFAULT_WORLD_ID, ACTIVE_WORLD, resolveWorld, worldAsset, worldAssets, worldModule, worldStateKey, worldHas, worldURL } = await import('../../Web/js/world-pack.js');

assert.equal(ACTIVE_WORLD, WORLD_PACKS['ann-arbor']);
assert.equal(DEFAULT_WORLD_ID, 'san-francisco');
assert.equal(resolveWorld(), WORLD_PACKS['san-francisco']);
assert.equal(resolveWorld('ann-arbor'), ACTIVE_WORLD);
assert.equal(resolveWorld('san-francisco'), WORLD_PACKS['san-francisco']);
assert.throws(() => resolveWorld('missing'), /Unknown world pack: missing/);
assert(Object.isFrozen(WORLD_PACKS));
assert(Object.isFrozen(ACTIVE_WORLD));
assert(Object.isFrozen(ACTIVE_WORLD.transitFeeds));
assert(Object.isFrozen(ACTIVE_WORLD.capabilities));
assert(Object.isFrozen(ACTIVE_WORLD.modules));
assert(Object.isFrozen(ACTIVE_WORLD.radio));
assert.equal(worldAsset('data/elevation.bin.gz'), 'worlds/ann-arbor/data/elevation.bin.gz');
assert.equal(worldAsset('./data/elevation.bin.gz'), 'worlds/ann-arbor/data/elevation.bin.gz');
assert.equal(worldAsset('./data/elevation.bin.gz', { assetRoot: 'worlds/test' }), 'worlds/test/data/elevation.bin.gz');
assert.deepEqual(worldAssets(['data/a', './data/b']), ['worlds/ann-arbor/data/a', 'worlds/ann-arbor/data/b']);
assert.equal(worldModule('landmarks'), 'worlds/ann-arbor/js/landmarks.js');
assert.equal(worldHas('airport'), true);
assert.equal(worldHas('airport', WORLD_PACKS['san-francisco']), false);
for (const world of Object.values(WORLD_PACKS)) {
  const landmarks = worldModule('landmarks', world);
  assert.equal(typeof landmarks, 'string', `${world.id} needs a landmark module`);
  assert(readFileSync(new URL(`../../Web/${landmarks}`, import.meta.url), 'utf8').includes('buildLandmarks'));
  const path = new URL(`../../Web/${worldAsset(world.radio.asset, world)}`, import.meta.url);
  const radio = JSON.parse(readFileSync(path, 'utf8'));
  assert(radio.stations.length > 0, `${world.id} needs at least one radio station`);
  for (const station of radio.stations) {
    for (const key of ['dial', 'call', 'about', 'url']) assert.equal(typeof station[key], 'string', `${world.id} radio ${key}`);
    assert.match(station.url, /^https:\/\//, `${world.id} radio streams must use HTTPS`);
  }
}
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
  for (const match of source.matchAll(/\b(?:from\s*|import\s*(?:\(\s*)?)['"](\.{1,2}\/[^'"]+)['"]/g)) {
    const specifier = match[1];
    assert(existsSync(new URL(specifier, new URL(name, modules))), `${name} imports missing ${specifier}`);
  }
}

const index = readFileSync(new URL('../../Web/index.html', import.meta.url), 'utf8');
assert(index.includes("import './js/world-geodata.js'"));
assert(index.includes('href: worldAsset(path)'));
assert(index.includes('id="world-picker"'));
for (const path of ['js/city-geodata.js', 'js/tree-geodata.bin.gz', 'js/building-geodata.bin.gz']) {
  assert(!index.includes(`href="./${path}"`), `${path} is preloaded without the active world`);
}
assert(!index.includes('href="./js/landmarks.js"'), 'The active world must choose its landmark module');

const lampDevice = readFileSync(new URL('../../Web/lamp-device.js', import.meta.url), 'utf8');
assert.match(lampDevice, /export default \{\};/, 'Static browser runs need a default Lamp device descriptor');

const main = readFileSync(new URL('../../Web/js/main.js', import.meta.url), 'utf8');
assert(!main.includes('minX: 1e9'), 'Disabled features must not leak sentinel geometry into shared spatial grids');
assert(main.includes('...(bandShellPart.made.footprint ? [bandShellPart.made.footprint] : [])'));

const packSource = readFileSync(new URL('../../Web/js/world-pack.js', import.meta.url), 'utf8');
assert(!/ann-arbor|san-francisco/.test(packSource), 'Shared world selection must not name individual cities');

const radioSource = readFileSync(new URL('../../Web/js/radio.js', import.meta.url), 'utf8');
assert(!/Ann Arbor|WCBN|KQED|BFF\.fm/.test(radioSource), 'The radio player must not contain city or station data');

console.log('World pack registry, assets, state and geodata boundary OK');
