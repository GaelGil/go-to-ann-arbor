// City packages are described by Web/worlds/catalog.js, which is generated from
// Assets/Worlds/<id>/world.json. Shared runtime code must only use this API.
import { DEFAULT_WORLD_ID as CATALOG_DEFAULT_WORLD_ID, WORLD_DESCRIPTORS } from '../worlds/catalog.js';

const freezeFeed = (feed) => Object.freeze({
  ...feed,
  routeTypes: Object.freeze([...(feed.routeTypes || [])]),
  brand: Object.freeze({ ...(feed.brand || {}) })
});

const freezePack = (descriptor) => {
  const modules = Object.freeze({ ...(descriptor.modules || {}) });
  const capabilities = Object.freeze([...(descriptor.capabilities || [])]);
  return Object.freeze({
    ...descriptor,
    start: Object.freeze({ ...descriptor.start }),
    modules,
    radio: descriptor.radio ? Object.freeze({ ...descriptor.radio }) : null,
    vehicle: Object.freeze({ ...(descriptor.vehicle || {}) }),
    traffic: Object.freeze({ ...(descriptor.traffic || {}) }),
    capabilities,
    transitFeeds: Object.freeze((descriptor.transitFeeds || []).map(freezeFeed))
  });
};

const packs = WORLD_DESCRIPTORS.map(freezePack);
const WORLD_PACKS = Object.freeze(Object.fromEntries(packs.map((pack) => [pack.id, pack])));
const DEFAULT_WORLD_ID = CATALOG_DEFAULT_WORLD_ID;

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
  return `${world.assetRoot.replace(/\/$/, '')}/${clean}`;
}

function worldModule(name, world = ACTIVE_WORLD) {
  const path = world.modules?.[name];
  return path ? worldAsset(path, world) : null;
}

const worldStateKey = (key, world = ACTIVE_WORLD) => `${world.id}:${key}`;
const worldHas = (capability, world = ACTIVE_WORLD) => world.capabilities.includes(capability);
const worldAssets = (paths, world = ACTIVE_WORLD) => paths.map((path) => worldAsset(path, world));

function worldURL(id, href = globalThis.location?.href || 'http://localhost/') {
  const world = resolveWorld(id);
  const url = new URL(href, 'http://localhost/');
  url.searchParams.set('world', world.id);
  return url.pathname + url.search + url.hash;
}

export { WORLD_PACKS, DEFAULT_WORLD_ID, ACTIVE_WORLD, resolveWorld, worldAsset, worldModule, worldAssets, worldStateKey, worldHas, worldURL };
