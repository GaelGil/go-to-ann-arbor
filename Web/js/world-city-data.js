import { worldModule } from './world-pack.js';

// A city may provide coordinate-bound rules and data. Shared systems see one
// immutable object and never import a package by city name.
const modulePath = worldModule('cityData');
const source = modulePath
  ? await import(new URL(`../${modulePath}`, import.meta.url))
  : {};

export const CITY = Object.freeze(source.default || source.CITY || {});
