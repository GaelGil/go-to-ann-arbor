import * as THREE from 'three/webgpu';
import { TOWN_BOUNDS } from './city-config.js';
import { hot } from '../lamp-game.js';
import { TIER, XBOX } from './device-tier.js';

// The town seen from far off or from the air, where its own ground, houses and trees aren't drawn: one picture of it
// from above (`paintTown`, once the buildings and trees are made) laid on the coarse ground under the city: its streets,
// blocks (lawn or paving), parks, lots, the river, roofs and tree crowns in the season's color; and a second, half as
// fine, of what glows at night (the streets, their lamps, the lots, a little of the buildings) whose green is the
// town's own outline. Blue holds the rooftops' height for window reflections.
// 4096 px over the town (~2 m a pixel) on full and light, 2048 on a phone, the Xbox and the slow
// tier; the paintings are let go once they're on the GPU. Until it's painted the town is the suburbs' canopy below
const TOWN_SIZE = Math.max(TOWN_BOUNDS.maxX - TOWN_BOUNDS.minX, TOWN_BOUNDS.maxZ - TOWN_BOUNDS.minZ) + 40;
const TOWN_X0 = (TOWN_BOUNDS.minX + TOWN_BOUNDS.maxX - TOWN_SIZE) / 2, TOWN_Z0 = (TOWN_BOUNDS.minZ + TOWN_BOUNDS.maxZ - TOWN_SIZE) / 2;
// (Lamp: 1024 on a phone, not the Xbox: the far town is a few pixels a block there anyway, and 2048's two paintings
// were 26 MB of the phone's graphics memory)
const TOWN_PX = TIER.name === 'full' || TIER.name === 'light' ? 4096 : TIER.name === 'phone' && !XBOX ? 1024 : 2048;
function townTexture(size) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size; // (blank till it's painted, at its size: the GPU's copy is made once)
  const tex = new THREE.CanvasTexture(canvas);
  tex.flipY = false;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = TIER.antialias ? 8 : 4;
  tex.userData.size = size;
  tex.onUpdate = () => { if (tex.image === canvas) canvas.width = canvas.height = 1; };
  return tex;
}
const townColor = townTexture(TOWN_PX);
townColor.colorSpace = THREE.SRGBColorSpace;
const townGlow = townTexture(TOWN_PX / 2);
townGlow.colorSpace = THREE.NoColorSpace;
// (a new version of this file makes its own: these let go)
hot(import.meta).dispose(() => { townColor.dispose(); townGlow.dispose(); });

export { TOWN_SIZE, TOWN_X0, TOWN_Z0, TOWN_PX, townColor, townGlow };
