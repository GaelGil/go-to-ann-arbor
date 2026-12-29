import { worldModule } from './world-pack.js';

const modulePath = worldModule('trailData');
const source = modulePath ? await import(new URL(`../${modulePath}`, import.meta.url)) : {};

export const B2B_WAYS = source.B2B_WAYS || [];
export const B2B_PLACES = source.B2B_PLACES || [];
