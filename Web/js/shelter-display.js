import * as THREE from 'three/webgpu';
import { TIER } from './device-tier.js';
import { nextBuses } from './stop-routes.js';
import { lake, lettering, maize, milk, navy, pictogram } from './stop-art.js';

// One line of enamel lettering across the canopy and one changing
// departure screen in the waiting area, both from the same tile.
const W = 512, H = 376, cols = 2, rows = 4;
const rect = (x, y, w, h) => [x / (W * cols), y / (H * rows), w / (W * cols), h / (H * rows)];
export const banner = rect(5, 4, 502, 56), times = rect(8, 68, 496, 302);

function when(v) {
  if (v.secs < 30) return 'Due';
  if (v.secs < 3600) return Math.ceil(v.secs / 60) + ' min';
  const h = Math.floor(v.clock / 3600), m = Math.floor(v.clock / 60) % 60;
  return (h % 12 || 12) + ':' + ('0' + m).slice(-2) + (h < 12 ? 'a' : 'p');
}

function draw(g, site, buses) {
  const st = site?.stop, um = st?.um;
  const brand = um ? navy : lake, dark = '#081621', bright = um ? maize : milk;
  const title = st ? st.name.replace(/Central Campus Transit Center/g, 'CCTC') : 'ANN ARBOR';
  g.fillStyle = brand;
  g.fillRect(0, 0, W, 64);
  pictogram(g, 32, 30, .307, bright, brand);
  lettering(g, title, 278, 32, 420, 36, bright);
  g.fillStyle = dark;
  g.fillRect(0, 64, W, H - 64);
  if (!site) {
    pictogram(g, 256, 212, 1.2, milk, dark);
    return;
  }
  g.fillStyle = '#1b3c51';
  g.fillRect(7, 67, 498, 58);
  lettering(g, 'Departures', 24, 96, 268, 33, milk, 'left');
  for (let i = 0; i < 4; i++) {
    g.fillStyle = '#8ce7d5';
    g.fillRect(437 + i * 13, 109 - 7 * (i + 1), 8, 7 * (i + 1));
  }
  if (!buses.length) {
    lettering(g, 'No more departures today', 256, 221, 408, 28, milk);
    return;
  }
  for (let i = 0; i < buses.length; ++i) {
    const b = buses[i], y = 164 + 79 * i;
    g.fillStyle = '#203846';
    g.fillRect(22, y + 38, 465, 2);
    g.fillStyle = b.um ? maize : '#8ce7d5';
    g.beginPath();
    g.roundRect(22, y - 24, 72, 50, 8);
    g.fill();
    lettering(g, b.short, 58, y + 2, 59, 32, dark);
    const to = b.headsign.replace(/Central Campus Transit Center/g, 'CCTC');
    lettering(g, to, 109, y, 263, 28, milk, 'left', 600);
    lettering(g, when(b), 485, y, 96, 27, '#ffbc59', 'right');
  }
}

export function shelterDisplay() {
  const scale = TIER.name === 'full' ? 1 : .5;
  const canvas = document.createElement('canvas');
  canvas.width = W * cols * scale;
  canvas.height = H * rows * scale;
  const g = canvas.getContext('2d');
  g.scale(scale, scale);
  draw(g, null);
  const map = new THREE.CanvasTexture(canvas);
  map.name = 'Transit departures';
  map.colorSpace = THREE.SRGBColorSpace;
  map.flipY = false;
  map.anisotropy = 4;
  const slots = Array.from({ length: rows * cols }, () => ({ site: null, last: -1, key: '' }));

  // Update only legible signs, using the same clock and live delays
  // as the HUD. No canvas upload while the displayed minutes hold.
  function update(visible, now) {
    const near = visible.slice(0, slots.length - 1).filter(p => p.d2 < 68 ** 2);
    for (const p of near) {
      let i = slots.findIndex(s => s.site === p);
      if (i < 0) i = slots.findIndex((s, k) => k > 0 && !near.includes(s.site));
      const s = slots[i];
      if (s.site === p && Math.abs(now - s.last) < (p.d2 < 13 ** 2 ? 950 : 7900)) continue;
      const buses = nextBuses(p.stop.signs, now, 3);
      const key = buses.map(b => [b.short, b.headsign, when(b)].join('|')).join('/');
      s.last = now;
      if (s.site === p && s.key === key) continue;
      s.site = p;
      s.key = key;
      g.save();
      g.translate(i % cols * W, Math.floor(i / cols) * H);
      draw(g, p, buses);
      g.restore();
      map.needsUpdate = true;
    }
  }
  function offset(p, attributes, i) {
    const k = Math.max(0, slots.findIndex(s => s.site === p));
    // Independently pick a travel print. It stays the same across LOD.
    const tile = Math.abs(Math.round(p.x * 16 + p.z * 29)) % 4;
    attributes.setXYZW(i, k % cols / cols, Math.floor(k / cols) / rows, tile % 2 * .5, Math.floor(tile / 2) * .5);
  }
  return { map, update, offset };
}
