// food, coffee & sweets, bars, shops, services, culture: for a sign of no known kind
const BOARD_COLORS = ['#7d2320', '#5a3824', '#1f4030', '#1f2f52', '#2c3138', '#4c2650'];
const FONTS = ['Georgia, serif', 'Inter, Arial, sans-serif', 'Georgia, serif', 'Inter, Arial, sans-serif',
  'Inter, Arial, sans-serif', 'Georgia, serif'];
const SERIF = 'Georgia, "Times New Roman", serif', SANS = '"Avenir Next", "Helvetica Neue", Arial, sans-serif';
const SCRIPT = '"Snell Roundhand", "Brush Script MT", "Segoe Script", Georgia, cursive';
const SLAB = 'Rockwell, "American Typewriter", Georgia, serif';
const CREAM = '#f3e7c9';
// The enamel and ink palette also supplies the sidewalk blade signs.
const STYLES = {
  restaurant: { boards: ['#6e1f1c', '#3a2a22', '#2f3b2a', '#4a1f2e'], font: SERIF, script: true },
  fast_food: { boards: ['#c2261c', '#d98a12', '#1c6a3a', '#b8321e'], ink: '#fff8e8', font: SANS, weight: 800, caps: true },
  cafe: { boards: ['#3e2a1c', '#28362e', '#4a3526'], font: SERIF, italic: true },
  bakery: { boards: ['#d9c8ae', '#dcc6be', '#cdd5c0'], ink: '#4a2a1e', font: SERIF, italic: true },
  ice_cream: { boards: ['#f6d7de', '#cfe8e0', '#fbe9c6', '#d9e2f4'], ink: '#7a2e45', font: SERIF, italic: true, script: true },
  bar: { boards: ['#141414', '#1a1420', '#101a18'], ink: '#ffe9c4', font: SLAB, neon: ['#ff7d68', '#7dd0df', '#f4b66c', '#8fd7a4'] },
  books: { boards: ['#243a2c', '#3a2c1c', '#1f2f45'], ink: '#e9d7a4', font: SERIF },
  apparel: { boards: ['#111111', '#d8d4cc', '#2a2a2e', '#d2ccbf'], font: SANS, weight: 500, caps: true },
  jewelry_gift: { boards: ['#1c2436', '#2e1f33', '#20302e'], ink: '#e2c98a', font: SERIF, caps: true },
  grocery: { boards: ['#1d6b34', '#c2261c', '#1b4f8f', '#d2701a'], ink: '#ffffff', font: SANS, weight: 800, caps: true },
  salon: { boards: ['#2a2a2e', '#4a2a3e', '#d4ccc5'], font: SANS, weight: 400, caps: true },
  bank: { boards: ['#1c3557', '#20402e', '#3a3f45'], ink: '#f2f0e8', font: SERIF, caps: true },
  medical: { boards: ['#d6dad6', '#cbd6d9'], ink: '#1d4f7a', font: SANS, weight: 600 },
  bike_sports: { boards: ['#1f2c3a', '#b8401e', '#22422e'], font: SANS, weight: 800, italic: true, caps: true },
  dispensary: { boards: ['#1c2a20', '#22302a', '#d5d8cf'], ink: '#a9dcae', font: SANS, weight: 500, caps: true },
  gallery: { boards: ['#d9d6ce', '#1b1b1d'], font: SANS, weight: 300, caps: true },
  theatre: { boards: ['#5c1418', '#1a1a2a'], ink: '#ffe6a8', font: SERIF, caps: true, neon: ['#ffcf5a'] },
  retail: { boards: ['#1f2f52', '#2c4a44', '#4a2f52', '#3a3a3a'], font: SANS },
  service: { boards: ['#2c3138', '#3a342c', '#28384a'], font: SANS, weight: 600 }
};
// A restaurant's or a fast food place's board by its kind of cooking (shop-types.js SHOP_CUISINES), over its kind's:
// colors and lettering only, the name as it is
const CUISINE_STYLES = {
  pizza: { boards: ['#a3201a', '#1f5a34', '#7a1a16'], ink: '#fff4d8', font: SLAB, weight: 700, neon: ['#ff5a3a', '#57f287'] },
  mexican: { boards: ['#c2491c', '#1c7a6a', '#d39a12', '#a8243a'], ink: '#fff8e8', font: SLAB, weight: 700, caps: true },
  chinese: { boards: ['#a01c1c', '#7a1418', '#1c1c1c'], ink: '#f2cf6a', font: SERIF, weight: 700, caps: true },
  japanese: { boards: ['#1c1c1e', '#e6dcc6', '#2a2f3a'], ink: '#f2ebdc', font: SANS, weight: 300, caps: true },
  korean: { boards: ['#1f2a44', '#2a2a2c', '#7a1f24'], ink: '#f4f1ea', font: SANS, weight: 700 },
  noodles: { boards: ['#2a3a2a', '#3a2a1c', '#b8401e'], ink: '#f6e7b8', font: SANS, weight: 600 },
  indian: { boards: ['#8a2a1c', '#a8651a', '#5a1f3a'], ink: '#f6d98a', font: SERIF, italic: true },
  mediterranean: { boards: ['#1f4f8a', '#e9e6dc', '#1c5a66'], ink: '#ffffff', font: SERIF, weight: 700 },
  italian: { boards: ['#2f3b2a', '#5a1f1c', '#3a2a22'], font: SERIF, script: true },
  diner: { boards: ['#c2261c', '#1f5a7a', '#e6e2d6'], ink: '#fff8e8', font: SLAB, weight: 700, caps: true, neon: ['#ff4f6a', '#3ad8ff'] },
  burger: { boards: ['#c2261c', '#d98a12', '#1c1c1e'], ink: '#fff8e8', font: SANS, weight: 800, caps: true },
  sandwich: { boards: ['#2c5a34', '#d9c8a2', '#3a2a1c'], ink: '#fdf6e0', font: SLAB, weight: 700 },
  chicken: { boards: ['#b8321e', '#d98a12', '#e6dcc0'], ink: '#fff8e8', font: SANS, weight: 800, caps: true },
  steakhouse: { boards: ['#2a1a16', '#1c1c1e', '#3a1f1c'], ink: '#e2c98a', font: SERIF, caps: true },
  seafood: { boards: ['#1c4a6a', '#dfe6e2', '#1f5a5a'], ink: '#ffffff', font: SERIF, italic: true },
  barbecue: { boards: ['#4a2a1a', '#2a1c14', '#7a2a1a'], ink: '#f6e2b8', font: SLAB, weight: 700, caps: true }
};
// is a board light enough to want dark letters?
const pale = (hex) => parseInt(hex.slice(1, 3), 16) + parseInt(hex.slice(3, 5), 16) + parseInt(hex.slice(5, 7), 16) > 480;

// A few local storefronts have their own type setting and a small
// hand-drawn trade motif. Every letter still comes from the map name.
const DISPLAY = 'Baskerville, Palatino, Georgia, serif';
const TALL = '"Avenir Next Condensed", "Arial Narrow", Arial, sans-serif';
const LOCAL = {
  'Markley Dining Hall': { font: SANS, caps: true, weight: 600, space: 10, ink: '#f5e8c6', pigment: '#202838' },
  'UM Research Museums Center': { font: SANS, caps: true, weight: 600, space: 12, ink: '#fff0ce', pigment: '#212c3d' },
  'Jasmine': { font: DISPLAY, italic: true, weight: 700, pigment: '#30202f', script: false, flourish: true },
  'Ivory Photo': { font: DISPLAY, caps: true, weight: 600, space: 14, ink: '#fff0cb', mark: 'diamond' },
  'Chang Jung Mi Hair Collection': { font: DISPLAY, caps: true, space: 9, weight: 600, split: 'Hair Collection', pigment: '#39212e' },
  'Robert Stevenson, DDS': { font: DISPLAY, weight: 600, space: 4, ink: '#f3dfb4', pigment: '#493b25' },
  'Rudolf Steiner Health Center': { font: TALL, weight: 600, pigment: '#234942' },
  'Regine M. Dailey Dentistry': { font: DISPLAY, split: 'Dentistry', weight: 700, pigment: '#163247' },
  'McNamara Orthodontics': { font: SANS, split: 'Orthodontics', pigment: '#202d2b', weight: 600 },
  'Cyrus Interiors': { font: DISPLAY, caps: true, space: 13, pigment: '#27261f', weight: 600 },
  'Jamaican Jerk Pit': { font: SLAB, caps: true, space: 4, ink: '#ffdb84', script: false },
  "Sergeant Pepper's General Store": { font: SLAB, caps: true, weight: 700, space: 1, ink: '#ffe8b0' },
  "Ray's Red Hots": { font: SLAB, italic: true, weight: 800, space: 2, ink: '#fff3d8', script: false },
  'Hazel Coffee Co.': { font: DISPLAY, weight: 600, italic: false, caps: true, space: 10, ink: '#fce7ba' },
  'Hatcher Graduate Library': { font: DISPLAY, caps: true, weight: 600, space: 11, pigment: '#28433d' },
  'UMMA Cafe': { font: SANS, caps: true, weight: 600, space: 8, italic: false, pigment: '#282e32' },
  'Lydia Mendelssohn Theatre': { font: DISPLAY, weight: 700, caps: true, space: 6, pigment: '#54282c' },
  "Joe's Pizza": { font: SLAB, caps: true, space: 1, weight: 800, ink: '#ffdbba' },
  'Dairy Queen': { font: SANS, weight: 800, italic: true, script: false, ink: '#f7e1c8' },
  'Gratzi': { font: DISPLAY, caps: true, weight: 600, space: 17, gold: true, flourish: true },
  'The Chop House': { font: DISPLAY, caps: true, weight: 600, space: 11, gold: true },
  "Conor O'Neill's": { font: 'Palatino, Georgia, serif', gold: true, mark: 'clover', neon: '#76cd91' },
  'Jolly Pumpkin': { font: 'Baskerville, Georgia, serif', italic: true, mark: 'pumpkin', neon: '#ffac50' },
  'Milk & Froth Ice Cream': { font: DISPLAY, italic: true, script: false, split: 'Ice Cream', ink: '#ffe2db' },
  'The Black Pearl': { font: DISPLAY, caps: true, space: 13, weight: 500, ink: '#e8eff0', mark: 'pearl' },
  'Crazy Wisdom': { font: DISPLAY, caps: true, space: 7, mark: 'star', gold: true },
  'Dawn Treader Book Shop': { font: DISPLAY, split: 'Book Shop', mark: 'book', gold: true },
  'Vault of Midnight': { font: TALL, caps: true, space: 8, weight: 800, mark: 'star', ink: '#a3e4ee' },
  'TAQ Taqueria Restaurant & Bar': { font: TALL, weight: 800, split: 'Taqueria Restaurant & Bar', space: 12 },
  'Tropical Smoothie Cafe': { font: SANS, caps: false, weight: 700, mark: 'sun', split: 'Cafe' },
  'TeaHaus': { font: DISPLAY, italic: false, space: 5, mark: 'sprig', ink: '#c5e3c3', weight: 500 },
  'Comet Coffee': { font: TALL, caps: true, space: 10, mark: 'star', pigment: '#362919' },
  'Sparrow Market': { font: DISPLAY, caps: true, weight: 600, space: 9, ink: '#f5eac7', mark: 'sprig' },
  'Crazy Wisdom Tearoom': { font: DISPLAY, mark: 'sprig', italic: true, ink: '#ebd7ac' },
  'Alley Bar': { font: TALL, caps: true, space: 13, ink: '#fda178', neon: '#ffbc72' },
  'Pacific Rim': { font: DISPLAY, space: 6, weight: 500, caps: true, mark: 'waves', ink: '#c6e4db' },
  'The Ark': { font: SLAB, space: 4, weight: 700, caps: true, ink: '#f9c99a' },
  'HopCat': { font: SLAB, space: 3, ink: '#ffa349', neon: '#ffb762' },
  'TK WU': { font: SLAB, space: 12, mark: 'diamond', ink: '#f1c16f' },
  'Shalimar': { font: DISPLAY, space: 5, italic: true, mark: 'star', ink: '#f5b771' },
  'Schuler Books': { font: DISPLAY, space: 2, mark: 'book', pigment: '#193d34' },
  'Cherry Republic': { font: SLAB, caps: true, space: 2, ink: '#fff3cd', mark: 'cherries', accent: '#e24a47' },
  'Fjällräven': { font: SANS, space: 4, weight: 700, italic: false, mark: 'ridge', accent: '#e45a46' },
  'Target': { font: SANS, space: 4, weight: 700, ink: '#ff7969', pigment: '#b61924' },
  'Target Grocery': { font: SANS, space: 7, weight: 600, ink: '#ff7969', pigment: '#b61924' },
  'Real Seafood Company': { font: DISPLAY, mark: 'waves', ink: '#b7dddd' },
  "Zingerman's Deli": { font: SLAB, caps: true, weight: 800, space: 1, ink: '#ffe3a3' },
  'The Blind Pig / 8 Ball Saloon': { font: TALL, caps: true, weight: 700, space: 4, neon: '#ffa369' },
  'Pretzel Bell': { font: SLAB, caps: true, weight: 700, space: 4, gold: true },
  'Vinology': { font: DISPLAY, caps: true, space: 16, weight: 500, ink: '#f7d5bf' }
};

// All marks are drawn in a square around the origin. A single colour
// allows the small ones to read through glass or against the sky.
function motif(c, kind, ink) {
  c.strokeStyle = c.fillStyle = ink;
  c.lineWidth = 6;
  c.lineCap = c.lineJoin = 'round';
  const circle = (x, y, r) => {
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fill();
  };
  if (kind === 'sun' || kind === 'star') {
    circle(0, 0, kind === 'sun' ? 22 : 9);
    for (let i = 0; i < 8; i++) {
      c.rotate(Math.PI / 4);
      if (kind === 'sun') c.fillRect(-3, 28, 6, 14);
      else {
        c.beginPath();
        c.moveTo(-5, 4); c.lineTo(0, i % 2 ? 47 : 24); c.lineTo(5, 4); c.fill();
      }
    }
  } else if (kind === 'clover') {
    for (const x of [-22, 22]) {
      circle(x, -2, 16); circle(x, 11, 14); circle(x / 2, -23, 15);
    }
    circle(0, -4, 15);
    c.beginPath(); c.moveTo(0, 0); c.quadraticCurveTo(-4, 26, 11, 39); c.stroke();
  } else if (kind === 'pumpkin') {
    for (const x of [-14, 14, 0]) {
      c.beginPath(); c.ellipse(x, 6, x ? 26 : 14, 31, 0, 0, Math.PI * 2); c.stroke();
    }
    c.beginPath(); c.moveTo(0, -25); c.quadraticCurveTo(-4, -40, -14, -40); c.stroke();
  } else if (kind === 'pearl') {
    circle(0, 0, 24);
    c.beginPath(); c.arc(0, 0, 40, -.5, 3.64); c.stroke();
  } else if (kind === 'sprig') {
    c.beginPath(); c.moveTo(-24, 36); c.quadraticCurveTo(-24, 10, 23, -23); c.stroke();
    c.beginPath(); c.moveTo(-14, 3); c.quadraticCurveTo(-23, -35, 37, -40);
    c.quadraticCurveTo(39, 20, -9, 12); c.quadraticCurveTo(0, -1, 18, -18); c.fill();
    c.beginPath(); c.moveTo(-22, 18); c.quadraticCurveTo(-43, 16, -42, -14);
    c.quadraticCurveTo(-19, -9, -22, 18); c.fill();
  } else if (kind === 'waves') {
    for (let y = -20; y <= 20; y += 20) {
      c.beginPath(); c.moveTo(-42, y); c.bezierCurveTo(-15, y - 29, 10, y + 29, 42, y); c.stroke();
    }
  } else if (kind === 'cherries') {
    circle(-21, 20, 17); circle(19, 18, 17);
    c.beginPath(); c.moveTo(-21, 17); c.quadraticCurveTo(-17, -10, 11, -35);
    c.quadraticCurveTo(5, -19, 19, 16); c.stroke();
    c.beginPath(); c.moveTo(10, -32); c.quadraticCurveTo(-24, -51, -37, -20);
    c.quadraticCurveTo(-4, -18, 10, -32); c.fill();
  } else if (kind === 'ridge') {
    c.beginPath(); c.moveTo(-45, 26); c.lineTo(-11, -32); c.lineTo(6, -4); c.lineTo(19, -22);
    c.lineTo(46, 26); c.lineTo(16, 26); c.lineTo(-11, -11); c.lineTo(-31, 26); c.fill();
  } else if (kind === 'diamond') {
    c.rotate(Math.PI / 4);
    c.strokeRect(-29, -29, 58, 58); c.fillRect(-14, -14, 28, 28);
  } else if (kind === 'book') {
    for (const s of [-1, 1]) {
      c.beginPath(); c.moveTo(0, -21); c.quadraticCurveTo(18 * s, -33, 39 * s, -29);
      c.lineTo(39 * s, 22); c.quadraticCurveTo(18 * s, 17, 0, 29); c.closePath(); c.stroke();
    }
  }
}

export function signStyle(name, type, cuisine, category) {
  let pick = 0;
  for (let k = 0; k < name.length; k++) pick = (pick * 31 + name.charCodeAt(k)) >>> 0;
  const base = CUISINE_STYLES[cuisine] || STYLES[type] || { font: FONTS[category] || SANS };
  const board = base.boards?.[pick % base.boards.length] || BOARD_COLORS[category] || BOARD_COLORS[3];
  const neon = base.neon?.[(pick >>> 3) % base.neon.length];
  const style = { ...base, board, neon, pick, ...LOCAL[name] };
  const ink = style.ink;
  style.enamelInk = pale(board) ? (ink && !pale(ink) ? ink : '#1c1c1e') : (ink && pale(ink) ? ink : CREAM);
  return style;
}

// Measure ink bounds, including descenders and italics. Font metrics
// are in a 100 px em, and the layout below works in centimetres.
function measure(c, text, font, spacing, height) {
  c.font = font;
  if ('letterSpacing' in c) c.letterSpacing = spacing + 'px';
  const m = c.measureText(text);
  const left = m.actualBoundingBoxLeft || 0, right = m.actualBoundingBoxRight || m.width;
  const ascent = m.actualBoundingBoxAscent || 72, descent = m.actualBoundingBoxDescent || 0;
  const scale = height / (ascent + descent);
  return { text, font, spacing, x: (left - right) * .5, y: (ascent - descent) * .5,
    width: Math.max(1, left + right) * scale, scale };
}

function line(c, run, x, ratio, ink, finish) {
  c.save();
  c.translate(x, 0);
  c.scale(run.scale * ratio, run.scale);
  c.font = run.font;
  if ('letterSpacing' in c) c.letterSpacing = run.spacing + 'px';
  c.fillStyle = ink;
  if (finish) {
    const g = c.createLinearGradient(0, -42, 0, 42);
    g.addColorStop(0, '#fff2bd');
    g.addColorStop(.38, '#f1cb82');
    g.addColorStop(.56, '#c59556');
    g.addColorStop(.96, '#f2d18a');
    c.fillStyle = g;
  }
  // Preserve hairlines when reduced for Light and mobile atlases.
  c.strokeStyle = c.fillStyle;
  c.lineJoin = 'round';
  c.lineWidth = 1.55;
  c.strokeText(run.text, run.x, run.y);
  c.fillText(run.text, run.x, run.y);
  c.restore();
}

function pigment(style, light) {
  if (!light) return style.ink && (style.pigment || pale(style.ink)) ? style.ink : CREAM;
  if (style.pigment) return style.pigment;
  if (style.ink && !pale(style.ink)) return style.ink;
  return pale(style.board) ? '#233236' : style.board;
}

// A transparent cell, with room around its ink for anisotropic
// filtering. Only the letters land on the canvas, stone or paint.
export function letterShop(c, cell, name, type, style, mount) {
  const { x, y, w, h } = cell;
  const { width, height, light, cloth } = mount;
  const { pick } = style;
  c.save();
  c.beginPath(); c.rect(x, y, w, h); c.clip();
  c.textAlign = 'left';
  c.textBaseline = 'alphabetic';
  const script = style.script && pick % 3 === 0 && name.length <= 18 && !/[0-9&]/.test(name);
  const caps = style.caps && !script;
  const family = script ? SCRIPT : style.font;
  const weight = script ? 700 : (style.weight || 700);
  const spacing = style.space ?? (caps ? 3 + (pick >>> 5) % 7 : 0);
  const font = (style.italic && !script ? 'italic ' : '') + weight + ' 100px ' + family;
  const split = !cloth && (style.split || name.match(/\s(Ice Cream|Book Shop|Barbershop|Coffee Roasters|Family Medicine|Bank|Hardware|Boutique|Brewing Company|Market)$/i)?.[1]);
  const sub = split && name.length - split.length >= 4 ? split : null;
  const main = sub ? name.slice(0, -sub.length).trim() : name;
  const mark = !cloth && style.mark;
  const decor = !cloth && style.flourish;
  const max = width * 93, size = height * (script ? 77 : caps ? 64 : 72);
  const title = measure(c, caps ? main.toUpperCase() : main, font, spacing, size);
  const tail = sub && measure(c, sub.toUpperCase(), '600 100px ' + SANS, 11, size * .56);
  const signet = mark ? size * 1.37 : 0;
  const second = tail ? tail.width + size * .82 : 0;
  const lettering = title.width + second;
  const rule = decor ? Math.max(0, Math.min((max - lettering) / 2, size * 1.7)) : 0;
  const all = lettering + signet + 2 * rule;
  // Long names compress slightly before reducing the cap height.
  const scale = Math.min(1, max / (all * .82));
  const ratio = Math.min(1, (max / scale - signet - 2 * rule) / lettering);
  const used = lettering * ratio + signet + 2 * rule;
  const span = Math.min(width, used * scale / 93);
  c.translate(x + w * .5, y + h * .5);
  c.scale(w * scale / (span * 100), h * scale / (height * 100));
  const gold = !light && !cloth && (style.gold || type === 'books' || type === 'jewelry_gift');
  const ink = pigment(style, light);
  const accent = light ? ink : style.accent || style.neon || (gold ? '#edc788' : '#e9c295');
  if (mark) {
    c.save();
    c.translate((signet - used) / 2, 0);
    c.scale(size / 100, size / 100);
    motif(c, mark, accent);
    c.restore();
  }
  if (rule > 12) {
    c.fillStyle = accent;
    for (const side of [-1, 1]) {
      c.save();
      c.scale(side, 1);
      c.translate(used / 2, 0);
      c.fillRect(-rule + 6, -1, rule - 17, 2);
      c.translate(-5, 0);
      c.rotate(Math.PI / 4); c.fillRect(-3, -3, 6, 6);
      c.restore();
    }
  }
  const start = -used / 2 + signet + rule;
  line(c, title, start + title.width * ratio / 2, ratio, ink, gold);
  if (tail) {
    const gap = start + (title.width + size * .41) * ratio;
    c.fillStyle = accent;
    c.fillRect(gap - .95, -size * .36, 1.9, size * .72);
    line(c, tail, gap + (size * .41 + tail.width / 2) * ratio, ratio, ink, false);
  }
  c.restore();
  return { span, ink: gold ? '#e6bf7a' : ink };
}
