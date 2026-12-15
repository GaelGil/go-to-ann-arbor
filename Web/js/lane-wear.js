import { hot } from '../lamp-game.js';
import { localSurface, moveSurface, sampleSurface } from './local-surface.js';
import { SPAN, SIDE } from './reflected-paint.js';
import { TILE, WIDTH, SIZE, laneField } from './lane-field.js';

const local = hot(import.meta).keep('laneTiles', () => localSurface('Wheel paths and gutters', SIZE, true));
// Even at a diagonal handover the nearest snapped centre is at most
// sqrt(2) * 0.625 tiles away. Leave a whole tile for that and filtering.
export const laneWearAt = (xz) => sampleSurface(local, xz, WIDTH, 32, WIDTH / 2 - TILE);

export function createLaneWear(network) {
  return local && moveSurface(local, TILE, laneField(network.paintEdges || network.edges));
}

// Mirror paint only moves in a car with the driver's camera selected.
// One map even in split screen. Each half picks the nearer sample.
const lines = hot(import.meta).keep('mirrorPaint', () => localSurface('Reflected road paint', SIDE));
export const paintAt = xz => sampleSurface(lines, xz, SPAN, 19, 28);
export function createMirrorPaint(road) {
  if (!lines || !road.userData.reflectedPaint) return null;
  const surface = moveSurface(lines, 12, road.userData.reflectedPaint);
  const at = cm => cm?.viewInside && cm.activeMode === 'car' && cm.entities.car.cockpit
    ? cm.entities.car.position : null;
  return (first, second) => {
    const a = at(first), b = at(second);
    if (a || b) surface.update(a || b, a && b);
  };
}
