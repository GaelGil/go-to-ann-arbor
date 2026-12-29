import { worldModule } from './world-pack.js';

// Stadium geometry is optional city content. Keep a harmless shape available
// so shared stadium helpers can load even when a world has no stadium.
const modulePath = worldModule('stadiumData');
const source = modulePath ? await import(new URL(`../${modulePath}`, import.meta.url)) : {};
const fallback = {
  cx: 0, cz: 0,
  rIn: [1, 1, 1, 1],
  rOut: [2, 2, 2, 2],
  pitch: { cx: 0, cz: 0, angle: 0 }
};

export const STADIUM = source.STADIUM || fallback;
