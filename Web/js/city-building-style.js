import { worldModule } from './world-pack.js';

// A city package owns its palette and local house rules. The shared house
// generator only consumes this neutral descriptor.
const modulePath = worldModule('buildingStyle');
const source = modulePath ? await import(new URL(`../${modulePath}`, import.meta.url)) : {};
const fallback = {
  siding: [0xe5e1d8], sidingPickExtra: [], heritage: [0x7a7166], bricks: [0x8b5644], stones: [0x9a948a],
  modernSiding: [0xd5d1ca], modernBricks: [0x9b6c5a], stucco: [0xe9dfcf], shakes: [0x80634f], shingles: [0x3e4144],
  trim: [0xf5f0e5], accent: [0x8f2f31], shrubs: [0x36584c], chimney: 0x81443b, concrete: 0xb1ada6,
  deck: 0x8f8c86, ceiling: 0xe8e0d4, flatRoof: 0x555a5c, simpleRoofs: false,
  largeHomesAreModern: false, victorianStoreys: false, simpleVictorianRoofsOnSlowTier: false,
  archetype() { return 'default'; }
};

const BUILDING_STYLE = Object.freeze(source.default || source.BUILDING_STYLE || fallback);

export { BUILDING_STYLE };
