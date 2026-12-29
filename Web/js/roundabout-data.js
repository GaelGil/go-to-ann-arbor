import { worldModule } from './world-pack.js';

const modulePath = worldModule('roundabouts');
const source = modulePath ? await import(new URL(`../${modulePath}`, import.meta.url)) : {};

export const ROUNDABOUTS = source.ROUNDABOUTS || [];
