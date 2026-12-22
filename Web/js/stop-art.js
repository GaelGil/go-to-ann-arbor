// Two-sided bus flags and the little route guide behind the clear
// window on the post. Each tile contains both pieces of artwork.
import * as THREE from 'three/webgpu';
import { TIER } from './device-tier.js';
import { ACTIVE_WORLD } from './world-pack.js';

export const navy = '#0b2b4b', milk = '#fffdf3', lake = '#046662', maize = '#ffd23d';
const cols = 4, rows = 3, W = 448, H = 400;
const rect = (x, y, w, h) => [x / (cols * W), y / (rows * H), w / (cols * W), h / (rows * H)];
export const plate = rect(6, 6, 244, 388), guide = rect(261, 26, 180, 320);

function box(g, x, y, w, h, color, r = 0) {
  g.fillStyle = color;
  if (!r) { g.fillRect(x, y, w, h); return; }
  g.beginPath();
  g.roundRect(x, y, w, h, r);
  g.fill();
}

export function lettering(g, text, x, y, width, size, color, align = 'center', weight = 800) {
  g.font = weight + ' ' + size + 'px Arial, sans-serif';
  g.fillStyle = color;
  g.textAlign = align;
  g.textBaseline = 'middle';
  g.fillText(text, x, y + size * .045, width);
}

// A front view of a low-floor bus, with side mirrors and a short
// destination display in the brow.
export function pictogram(g, x, y, scale, paint, glass) {
  g.save();
  g.translate(x, y);
  g.scale(scale, scale);
  box(g, -59, -54, 118, 108, paint, 17);
  box(g, -50, -29, 100, 50, glass, 6);
  box(g, -2, -32, 4, 57, paint);
  box(g, -27, -46, 54, 10, glass, 3);
  for (const side of [-1, 1]) {
    box(g, side * 65 - 8, -14, 16, 5, paint);
    box(g, side * 72 - 6, -27, 12, 28, paint, 4);
    box(g, side * 38 - 11, 40, 22, 28, paint, 5);
    box(g, side * 39 - 9, 30, 18, 15, glass, 7);
  }
  g.restore();
}

function flag(g, st) {
  const { lines } = st, profile = st.brand || lines[0]?.brand || ACTIVE_WORLD.transitFeeds[0]?.brand || {};
  const brand = profile.primary || lake, accent = profile.accent || milk;
  box(g, -6, -6, 256, 400, milk);
  box(g, 4, 4, 236, 380, brand, 12);
  box(g, 10, 193, 224, 185, milk, 8);
  pictogram(g, 122, 78, 1.02, accent, brand);
  lettering(g, 'BUS STOP', 122, 166, 196, 36, milk);
  box(g, 14, 192, 216, 8, accent);
  const routes = lines.slice(0, 6);
  const n = routes.length, col = n > 4 ? 3 : Math.min(n, 2);
  const bands = n > 2 ? 2 : 1, h = 124 / bands;
  for (let i = 0; i < n; i++) {
    const w = 207 / Math.min(col, n - Math.floor(i / col) * col);
    const x = 18.5 + (i % col) * w, y = 208 + Math.floor(i / col) * h;
    const route = routes[i];
    const name = i === 5 && lines.length > 6 ? '+' + (lines.length - 5) : route.short;
    const routeBrand = route.brand || profile, primary = routeBrand.primary || brand, routeAccent = routeBrand.accent || milk;
    if (n > 1) box(g, x + 4, y + 3, w - 8, h - 7, primary, 8);
    lettering(g, name, x + .5 * w, y + h * .49, w - 20, n === 1 ? 114 : n === 2 ? 76 : 41, n === 1 ? brand : routeAccent);
  }
  if (!n) lettering(g, (profile.label || 'TRANSIT').toUpperCase(), 122, 270, 188, 48, brand);
  lettering(g, (profile.city || ACTIVE_WORLD.label).toUpperCase(), 122, 354, 188, 24, brand);
}

// Break the location at its most helpful divider rather than in
// the middle of a street name.
export function nameLines(title) {
  const name = title.replace(/Central Campus Transit Center/g, 'CCTC');
  if (name.length <= 15) return [name];
  for (const div of [' & ', ': ', ' at ', ' / ', ' - ']) {
    const k = name.indexOf(div);
    if (k > 0) return [name.slice(0, k) + div.trimEnd(), name.slice(k + div.length)];
  }
  const words = name.split(' ');
  if (words.length === 1) return [name];
  const cut = Math.ceil(words.length / 2);
  return [words.slice(0, cut).join(' '), words.slice(cut).join(' ')];
}

function routeCard(g, st) {
  const profile = st.brand || st.lines[0]?.brand || ACTIVE_WORLD.transitFeeds[0]?.brand || {};
  const brand = profile.primary || lake, accent = profile.accent || milk;
  box(g, -6, -8, 192, 336, milk);
  box(g, 0, 0, 180, 76, brand);
  box(g, 0, 76, 180, 5, accent);
  lettering(g, (profile.city || ACTIVE_WORLD.label).toUpperCase(), 10, 12, 152, 12, accent, 'left');
  const parts = nameLines(st.name);
  for (let i = 0; i < parts.length; ++i) lettering(g, parts[i], 10, (parts.length > 1 ? 36 : 46) + 22 * i, 160, 21, milk, 'left');
  const lines = st.lines.slice(0, 5);
  lettering(g, 'ROUTES', 8, 98, 148, 12, brand, 'left');
  const h = Math.min(62, 182 / Math.max(lines.length, 1));
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i], y = 108 + i * h, hh = Math.min(h - 5, 36);
    const lineBrand = l.brand || profile, primary = lineBrand.primary || brand, lineAccent = lineBrand.accent || milk;
    box(g, 8, y + 2, 37, hh, primary, 5);
    lettering(g, l.short, 26.5, y + 2 + hh * .5, 30, 21, lineAccent);
    lettering(g, l.name, 51, y + 10, 121, 15, navy, 'left');
    const to = l.destinations;
    lettering(g, to[0] || 'Last stop', 51, y + 26, 121, 13, '#415668', 'left', 500);
    if (to.length > 1 && h >= 49) lettering(g, to[1], 51, y + 40, 121, 13, '#415668', 'left', 500);
    box(g, 8, y + h - 2, 164, 1, '#b9c5be');
  }
  if (lines.length < 3 && st.next && st.name !== st.next) {
    const y = lines.length === 1 ? 214 : 254;
    box(g, 6, y - 12, 168, 49, '#e2ebe5', 4);
    lettering(g, 'NEXT STOP', 14, y, 149, 11, brand, 'left');
    lettering(g, st.next.replace(/Central Campus Transit Center/g, 'CCTC'), 14, y + 21, 150, 15, navy, 'left');
  }
  if (st.lines.length > lines.length) lettering(g, '+' + (st.lines.length - lines.length), 168, 98, 36, 13, brand, 'right');
  box(g, 0, 296, 180, 24, navy);
  lettering(g, 'NO  PARKING', 90, 308, 140, 14, milk);
}

// Two shared flags for the distance. Only the ten nearest readable
// signs need individual artwork.
export function stopArt() {
  const canvas = document.createElement('canvas');
  const scale = TIER.name === 'full' ? 1 : .5;
  canvas.width = cols * W * scale;
  canvas.height = rows * H * scale;
  const g = canvas.getContext('2d');
  g.scale(scale, scale);
  const map = new THREE.CanvasTexture(canvas);
  map.name = 'Bus stop plates and guides';
  map.colorSpace = THREE.SRGBColorSpace;
  map.flipY = false;
  map.anisotropy = 4;
  const current = Array(cols * rows).fill(null);
  function paint(i, st) {
    current[i] = st;
    g.save();
    g.translate(i % cols * W + 6, Math.floor(i / cols) * H + 6);
    flag(g, st);
    g.translate(255, 20);
    routeCard(g, st);
    g.restore();
    map.needsUpdate = true;
  }
  for (let i = 0; i < 2; ++i) {
    const feed = ACTIVE_WORLD.transitFeeds[i] || ACTIVE_WORLD.transitFeeds[0];
    paint(i, { feedId: feed?.id, brand: feed?.brand, lines: [], name: 'BUS STOP' });
  }
  function assign(byDistance) {
    const close = byDistance.slice(0, current.length - 2).filter(s => s.d2 < 48 ** 2);
    for (const st of close) {
      if (current.includes(st)) continue;
      const i = current.findIndex((v, j) => j >= 2 && !close.includes(v));
      paint(i, st);
    }
  }
  function offset(st, attr, index) {
    const k = current.indexOf(st);
    const fallback = Math.max(0, ACTIVE_WORLD.transitFeeds.findIndex((feed) => feed.id === st.feedId));
    const tile = k < 0 ? Math.min(1, fallback) : k;
    attr.setXY(index, tile % cols / cols, Math.floor(tile / cols) / rows);
  }
  return { map, assign, offset };
}
