import { worldAsset } from './world-pack.js';

// Keep the generated map behind one stable import for every city system.
const moduleURL = new URL(`../${worldAsset('js/city-geodata.js')}`, import.meta.url);
export const GEO = (await import(moduleURL)).GEO;
