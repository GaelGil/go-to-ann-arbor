import { load, save } from '../lamp-game.js';
import { worldStateKey } from './world-pack.js';

// Progress belongs to a world; device capability and other global preferences keep using Lamp directly.
const worldLoad = (key) => load(worldStateKey(key));
const worldSave = (key, value) => save(worldStateKey(key), value);

export { worldLoad, worldSave };
