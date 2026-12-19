// A published copy loads the city's files over HTTPS. A connection can
// drop after the headers, while reading the body. Try again before Lamp
// reports a download failure to the player. Let Lamp handle the last
// attempt, including its special handling for a superseded release.
// Local builds must always go through Lamp for live file changes.
import { asset as lampAsset } from '../lamp-game.js';
import { worldAsset } from './world-pack.js';

export async function asset(path) {
  path = worldAsset(path);
  if (location.protocol === 'https:' && !window.LampNative?.available && !window.lampPreview) {
    for (const delay of [150, 500]) {
      try {
        const response = await fetch(path);
        if (response.ok) return await response.arrayBuffer();
        if (response.status < 500 && response.status !== 408 && response.status !== 429) break;
      } catch {
        // Both fetch and arrayBuffer can reject on an interrupted transfer.
      }
      await new Promise(resolve => setTimeout(resolve, delay));
    }
  }
  return lampAsset(path);
}
