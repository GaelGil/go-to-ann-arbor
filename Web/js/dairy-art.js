// Artwork drawn for the Dairy, all in a single mipmapped sheet. The
// dated prices are part of the painted mirror, as in the shop photos.
// The album contains original, fictional scenes, not archival photos.
import * as THREE from 'three/webgpu';
import { texture as loadTexture } from '../lamp-game.js';
import { phoneCanvas, uploadOnce } from './device-tier.js';
import { fixtures, flavors, queue } from './dairy-layout.js';

const brown = '#4c2516', ink = '#19191b', red = '#bf2025', cream = '#fff6de', navy = '#14365f';
const serif = 'Georgia, "Times New Roman", serif', sans = '"Helvetica Neue", Arial, sans-serif';
const script = '"Brush Script MT", "Apple Chancery", Georgia, serif';
const rect = (c, col, x, y, w, h) => { c.fillStyle = col; c.fillRect(x, y, w, h); };
const dot = (c, col, x, y, r) => { c.fillStyle = col; c.beginPath(); c.arc(x, y, r, 0, 2 * Math.PI); c.fill(); };
function label(c, s, x, y, size, width, col = ink, font = sans, style = 'bold') {
  c.font = style + ' ' + size + 'px ' + font;
  c.fillStyle = col;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(s, x, y, width);
}
function fade(c, x0, y0, x1, y1, cols) {
  const g = c.createLinearGradient(x0, y0, x1, y1);
  cols.forEach((col, i) => g.addColorStop(i / (cols.length - 1), col));
  return g;
}
function pool(c, x, y, w, h, col) {
  c.save();
  c.translate(x, y); c.scale(w, h);
  const g = c.createRadialGradient(0, 0, 0, 0, 0, 1);
  g.addColorStop(0, col); g.addColorStop(1, 'transparent');
  rect(c, g, -1, -1, 2, 2);
  c.restore();
}

// These small, optional sheets are local game art. Start decoding them
// on the approach. A teleport can build the room first and fill in the
// prints later. Closed or offline, all geometry and labels still work.
let pending, sheets, atlas;
export function prepareDairyArt() {
  if (pending) return pending;
  pending = Promise.all(['dairy-album', 'dairy-food'].map(async id => {
    try {
      const t = await loadTexture('assets/' + id + '.jpg');
      const image = t?.image;
      t?.dispose();
      return image;
    } catch { return null; }
  })).then(images => (sheets = images));
  pending.then(() => {
    if (!atlas && window.requestIdleCallback) window.requestIdleCallback(() => dairyArt());
  });
  return pending;
}
export const dairyArt = () => atlas ??= paintDairy();

function paintDairy() {
  let seed = 602;
  const rnd = () => ((seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 2048;
  const c = canvas.getContext('2d');
  // UV zero is the white texel used for unprinted surfaces.
  rect(c, '#fff', 0, 0, 16, 16);
  function cell(x, y, width, height, draw) {
    const w = width - 8, h = height - 8;
    c.save(); c.translate(x + 4, y + 4);
    c.beginPath(); c.rect(0, 0, w, h); c.clip();
    draw(w, h);
    c.restore();
    return [(x + 5) / 2048, (y + 5) / 2048, (w - 2) / 2048, (h - 2) / 2048];
  }

  // Pairs of short, perpendicular bisque tiles. Stamp a course instead
  // of painting 25,000 little tiles on the first walk into the shop.
  const floor = cell(0, 0, 896, 1344, (w, h) => {
    const block = document.createElement('canvas');
    block.width = block.height = 240;
    const b = block.getContext('2d');
    rect(b, '#705538', 0, 0, 240, 240);
    const tones = ['#c9aa80', '#d9c19c', '#b99a71', '#c5aa82', '#dbbd91', '#d6b786', '#ac8e66', '#cbaf8a'];
    for (let i = 0; i < 20; i++) for (let j = 0; j < 20; j++) for (let k = 0; k < 2; k++) {
      const v = (i + j) % 2, x = i * 12 + v * k * 6, y = j * 12 + (1 - v) * k * 6;
      const a = v ? 5.35 : 11.35, d = v ? 11.35 : 5.35;
      rect(b, tones[Math.floor(rnd() * tones.length)], x, y, a, d);
      rect(b, '#fff6dc55', x, y, a, .65);
      rect(b, '#65472936', x + rnd() * a, y + rnd() * d, .85, .8);
    }
    for (let y = 0; y < h; y += 240) for (let x = 0; x < w; x += 240) c.drawImage(block, x, y);
    c.scale(w / 11, h / 17);
    for (const z of [2.2, 5.9, 9.6, 13.3, 16]) pool(c, 6.05, z, 4, 3, '#ffefb738');
    for (const [x, z] of [[10.5, 8.2], [6, .6]]) pool(c, x, z, 4, 4, '#fffcde65');
    rect(c, fade(c, 0, .34, 0, 1.28, ['#251301b0', 'transparent']), 0, 0, 11, 1.28);
    rect(c, fade(c, 0, 16.26, 0, 15.47, ['#251301bc', 'transparent']), 0, 15.47, 11, 1.54);
    rect(c, fade(c, 10.48, 0, 9.52, 0, ['#251301bd', 'transparent']), 9.52, 0, 1.48, 17);
    for (const [x0, x1, z0, z1, ht] of fixtures) {
      c.save();
      c.shadowColor = '#2b1601'; c.shadowBlur = ht > 1 ? 26 : 18;
      rect(c, ht > 1 ? '#331b08da' : '#30180954', x0, z0, x1 - x0, z1 - z0);
      c.restore();
      if (ht > 1) {
        c.save(); c.shadowColor = '#20180c'; c.shadowBlur = 6;
        rect(c, '#331d0eb8', x0, z0, x1 - x0, z1 - z0); c.restore();
      } else for (const x of [x0 + .05, x1 - .05]) for (const z of [z0 + .05, z1 - .05]) pool(c, x, z, .13, .13, '#25150186');
    }
    // The fixed queue has no sun indoors. Store soft footprint shadows
    // in the alpha channel, enabled only during opening hours.
    c.globalCompositeOperation = 'destination-out';
    for (const [x, z] of queue) {
      pool(c, x + .06, z, .52, .36, '#000000a3');
      for (const dz of [-.098, .098]) pool(c, x, z + dz, .19, .101, '#000000cf');
    }
  });

  // Both the real drop ceiling and its reflection use this exact grid.
  const ceiling = cell(896, 0, 512, 768, (w, h) => {
    c.scale(w / 11, h / 17);
    rect(c, '#605c51', 0, 0, 11, 17);
    for (let z = .05; z < 17; z += 1.22) for (let x = .05; x < 11; x += .61) {
      rect(c, rnd() < .5 ? '#c2bdb1' : '#c6bfb2', x, z, .587, 1.198);
      rect(c, '#eee6d6', x, z, .022, 1.198);
    }
    for (const x of [2, 6, 9.32]) for (const z of [1.88, 5.54, 9.2, 12.86, 15.3]) {
      const a = Math.round((x - .355) / .61) * .61 + .05;
      pool(c, a + .3, z, 2.05, 1.9, '#fffbdf9a');
      rect(c, '#72716d', a, z - .61, .61, 1.22);
      rect(c, '#fff', a + .032, z - .57, .546, 1.14);
    }
    for (const z of [3.1, 11.64]) {
      for (let j = 0; j < 9; j++) dot(c, j % 2 ? '#32312e' : '#a9a49e', 4.62, z, .25 - j * .025);
    }
  });
  // Alternating narrow and wide veneer with wandering grain and a
  // dark V-groove between boards. A whole texture is about 4 m wide.
  const wood = cell(1408, 0, 640, 640, (w, h) => {
    const shades = ['#94592f', '#ac6d3d', '#8d532f', '#a8693c', '#995d35', '#ac7244'];
    for (let x = 0; x < w;) {
      const width = 28 + Math.floor(rnd() * 31);
      rect(c, shades[Math.floor(rnd() * shades.length)], x, 0, width, h);
      const mid = h * rnd(), s = rnd() * 4, span = width * .38;
      for (let i = 0; i < width; i++) {
        const off = i - width / 2;
        c.beginPath();
        for (let y = 0; y <= h + 9; y += 9) {
          const v = (mid - y) / 115;
          const wave = Math.sin(s + y * .023) + Math.sin(i * .13 + y * .042) * .45;
          const knot = Math.exp(-v * v) * off * Math.exp(-Math.abs(off) / span);
          c.lineTo(x + i + wave + knot, y);
        }
        c.lineWidth = .45 + rnd() * 1.15;
        c.strokeStyle = rnd() < .5 ? '#42160032' : '#ffdc9a20'; c.stroke();
      }
      rect(c, '#502b1e', x, 0, 2, h);
      rect(c, '#eeb87b97', x + 2, 0, 1.3, h);
      x += width;
    }
    rect(c, fade(c, 0, 0, 0, h, ['#2d17108c', '#fcab4a0e', '#31180b28', '#220b00a4']), 0, 0, w, h);
    for (const x of [110, 420]) pool(c, x, 139, 244, 302, '#ffe8aa4a');
  });

  // Reflected Ashley wall. Glass projects rays into this room-sized
  // elevation and the ceiling instead of rendering the city twice.
  const east = cell(896, 768, 1152, 256, (w, h) => {
    c.scale(w / 17, h / 3.08);
    rect(c, '#714526', 0, 0, 17, 3.08);
    for (let z = 0; z < 17; z += .23) rect(c, '#512a13', z, 0, .023, 3.08);
    for (const [x, width, y] of [[.45, 1.2, .8], [5.3, 4.2, .63], [12.25, 1.05, .88]]) {
      rect(c, '#332218', x - .1, y - .1, width + .2, 2.18);
      rect(c, fade(c, 0, y, 0, y + 1.95, ['#8eabc0', '#fdfde9', '#a6bb92', '#777977']), x, y, width, 2);
      rect(c, '#4a3c2f', x + width / 2, y, .04, 2);
      if (width > 3) {
        rect(c, '#30221b', x + .07, y + .63, width - .14, .6);
        label(c, 'SHAKES', x + 1, y + .94, .35, 1.7, '#dad755', sans, '400');
        label(c, 'OPEN', x + 3.25, y + .94, .4, 1.15, '#fc4643', sans, '400');
      }
    }
    for (const x of [2.1, 3.35, 9.82, 13.95, 15.12]) {
      rect(c, '#301e13', x, .48, 1.02, 1.05);
      for (let i = 0; i < 9; i++) rect(c, ['#768777', '#beb194', '#ae6b56'][Math.floor(rnd() * 3)], x + .05 + .31 * (i % 3), .54 + .315 * Math.floor(i / 3), .29, .29);
    }
    rect(c, '#770208', 12.43, .33, .7, .36);
    label(c, 'EXIT', 12.78, .52, .27, .6, '#ff9888');
  });

  // Gold header, individually set letters and red stars on silvered glass.
  const menu = cell(896, 1024, 896, 320, (w, h) => {
    // A narrow dark keyline around the gold keeps it readable as
    // bright ceiling panels pass behind the lettering.
    c.shadowColor = '#39220b';
    c.shadowBlur = 4;
    c.shadowOffsetY = 2;
    label(c, 'I C E   C R E A M', w / 2, 47, 47, 427, '#f6c773');
    c.shadowColor = 'transparent';
    label(c, 'CONES', w / 2, 100, 40, 235, '#14342a');
    const star = (x, y) => label(c, '★', x, y, 50, 57, '#cf1a14');
    const line = (s, x, y, size, maxWidth) => {
      c.font = 'bold ' + size + 'px ' + serif;
      c.lineWidth = 4.5;
      c.strokeStyle = '#fff3d8bb';
      c.strokeText(s, x, y, maxWidth);
      label(c, s, x, y, size, maxWidth, '#160e09', serif);
    };
    line('KIDS  3.00', 274, 151, 44, 234); star(423, 149);
    line('SINGLE  3.50', 603, 151, 44, 285);
    star(268, 206); line('DOUBLE  4.50', 444, 208, 43, 282); star(620, 206);
    star(130, 265); line('WAFFLE CONES  50¢', 444, 268, 51, 552); star(758, 265);
  });
  const boards = [0, 1].map(k => cell(1792 + 128 * k, 1024, 128, 320, (w, h) => {
    rect(c, '#97542a', 0, 0, w, h);
    for (let i = 0; i < 12; i++) {
      const y = i * 25 + 4, strip = rnd() > .47;
      rect(c, fade(c, 0, y, 0, y + 25, ['#572a16', '#be7e4d', '#93532e']), 3, y, w - 6, 24);
      if (strip) rect(c, '#f9f4eb', 6, y + 5, w - 12, 14);
      label(c, flavors[k * 12 + i][0].toUpperCase(), w / 2, y + 13, 9, w - 19, strip ? red : '#281407', serif);
      for (const x of [4, w - 4]) dot(c, '#46261a', x, y + 14, 1.4);
    }
  }));
  const neon = cell(1408, 640, 448, 128, (w, h) => {
    rect(c, '#24161c', 0, 0, w, h);
    c.shadowBlur = 14; c.shadowColor = '#9451ff';
    for (let i = 0; i < 3; i++) label(c, 'SUNDAES', w / 2, h / 2 + 3, 91, w - 24, i ? '#eee3ff' : '#a170ff', sans, '300');
  });
  const checkout = cell(1856, 640, 192, 72, (w, h) => {
    rect(c, '#ebdfc9', 0, 0, w, h); rect(c, '#19335c', 2, 2, w - 4, h - 4);
    label(c, 'GROCERY', w / 2, 20, 22, w - 24, cream);
    label(c, 'CHECKOUT', w / 2, 45, 22, w - 24, cream);
  });
  const vent = cell(1856, 712, 192, 56, (w, h) => {
    rect(c, '#c2bfb6', 0, 0, w, h);
    for (let i = 6; i < h - 4; i += 6) rect(c, '#49484b', 6, i, w - 12, 3);
  });
  // Back rows behind the brass doors. One elevation for each bay,
  // plus the real front row of jugs and bottles in front of them.
  const stock = Array.from({ length: 4 }, (_, k) => cell(k * 96, 1344, 96, 448, (w, h) => {
    rect(c, fade(c, 0, 0, w, 0, ['#fffcc5', '#514033', '#181a16', '#544938', '#edeec4']), 0, 0, w, h);
    const rows = k < 2 ? 5 : 6;
    const labels = ['MILK', '2%', 'CIDER', 'POP', 'OATS', 'SODA', 'Cola', 'TEA'];
    const inks = [red, '#2064a0', '#e49b16', '#4f8d49', '#f7951e', '#2675ae', '#bd2734', '#867023'];
    for (let i = 0; i < rows; i++) {
      const y = (i + 1) * h / rows - 3, n = k < 2 ? 4 : 7;
      for (let j = 0; j < n; j++) {
        const item = k < 2 ? (k + i + (j >> 1)) % 3 : 2 + ((k + 3 * i + (j >> 1)) % 6);
        const col = inks[item], x = (j + .5) * w / n, d = w / n * .45, len = (h / rows) * (.62 + .12 * rnd());
        rect(c, '#281a1199', x - d - 2, y - len, 2 * d + 4, len);
        const fill = item === 2 ? '#edac44' : k < 2 ? '#fbf5dd' : col;
        rect(c, fill, x - d * .67, y - len * 1.14, d * 1.34, len * .33);
        rect(c, col, x - d * .42, y - len * 1.23, d * .84, 6);
        rect(c, fill, x - d, y - len, d * 2, len);
        rect(c, k < 2 ? col : '#ffffee', x - d, y - len * .76, d * 2, len * .48);
        label(c, labels[item], x, y - len * .5, k < 2 ? 15 : 12, d * 1.85, k < 2 ? cream : col, serif, 'italic bold');
        rect(c, fade(c, x - d, 0, x + d, 0, ['#0a00016b', '#ffffff63', '#ffffff06', '#1008047f']), x - d, y - len, d * 2, len);
      }
      rect(c, fade(c, 0, y - h / rows, 0, y, ['#160f08ac', '#25150827', '#100a074f']), 0, y - h / rows, w, h / rows);
      rect(c, '#efe3bf', 0, y, w, 3);
      rect(c, '#594834', 0, y + 3, w, 4);
    }
  }));
  // Cabinets have two rows of individual paper flavor tags on the lip.
  const lips = [0, 1, 2].map(k => cell(896, 1344 + k * 64, 640, 64, (w, h) => {
    rect(c, '#bdbab0', 0, 0, w, h);
    for (let i = 0; i < 10; i++) {
      const x = (i % 5) * w / 5, y = i < 5 ? 2 : 29;
      rect(c, '#fff9e8', x + 1, y, w / 5 - 2, 25);
      label(c, flavors[10 * k + i][0], x + w / 10, y + 14, 20, w / 5 - 15, (k + i) % 3 ? '#711416' : '#172338', serif);
    }
  }));
  const bands = ['DAIRY', '2% MILK', 'MILK', 'Cola'].map((s, i) => cell(1536, 1344 + 48 * i, 128, 48, (w, h) => {
    rect(c, [red, '#214e9c', '#429261', '#9a2b1d'][i], 0, 0, w, h);
    label(c, s, w / 2, h / 2 + 1, 30, w - 8, cream, serif, 'italic bold');
  }));
  const clock = cell(1664, 1344, 192, 192, (w, h) => {
    rect(c, '#2b2017', 0, 0, w, h); dot(c, '#1f4537', w / 2, h / 2, 91); dot(c, cream, w / 2, h / 2, 80);
    for (let i = 1; i <= 12; i++) label(c, String(i), 92 + 65 * Math.sin(i * Math.PI / 6), 92 - 65 * Math.cos(i * Math.PI / 6), 20, 22, ink, serif);
    dot(c, '#502115', 92, 92, 5);
  });
  const exit = cell(1856, 1344, 192, 80, (w, h) => {
    rect(c, '#350907', 0, 0, w, h); label(c, 'EXIT', w / 2, h / 2 + 4, 66, 160, '#fe4132');
  });
  const contact = cell(1984, 1424, 64, 64, (w, h) => {
    rect(c, '#fff', 0, 0, w, h);
    pool(c, w / 2, h / 2, 26, 26, '#311403ee');
    pool(c, w / 2, h / 2, 22, 22, '#341601e6');
  });
  const news = cell(1856, 1424, 128, 112, (w, h) => {
    c.scale(w / 184, 1);
    rect(c, '#f2ead6', 0, 0, 184, h); label(c, 'The Ann Arbor News', 92, 18, 25, 172, ink, serif);
    rect(c, '#604c39', 5, 31, 174, 2); rect(c, '#756b59', 55, 42, 69, 51);
    for (let y = 42; y < 97; y += 4) for (const x of [7, 130]) rect(c, '#6c675e', x, y, 35 + rnd() * 10, 1.8);
  });
  // Mat boards behind the photographs. A missing optional image should
  // never keep someone out of the shop or block a frame on a network.
  function frames(ctx, image) {
    if (!image) return;
    const w = image.width / 2, h = image.height / 4;
    ctx.save();
    const scale = ctx.canvas.width / 2048;
    ctx.scale(scale, scale);
    for (let i = 0; i < 8; i++) {
      const x = i % 4 * 224 + 10, y = 1802 + (i >> 2) * 128;
      ctx.drawImage(image, i % 2 * w + 4, (i >> 1) * h + 3, w - 8, h - 6, x, y, 204, 108);
      rect(ctx, fade(ctx, x, y, x + 150, y + 108, ['#fff2d439', '#ffffff0a', '#2616042b']), x, y, 204, 108);
    }
    ctx.restore();
  }
  const photos = Array.from({ length: 8 }, (_, i) => cell(i % 4 * 224, 1792 + (i >> 2) * 128, 224, 128, (w, h) => {
    rect(c, '#eadbc0', 0, 0, w, h);
    rect(c, '#694225', 6, 6, w - 12, h - 12);
    label(c, 'Dairy', w / 2, h / 2, 45, w - 26, cream, script, 'italic bold');
  }));
  const cards = [
    ['ICE CREAM', 'Cones', 'Single  ·  Double', 'Waffle cones', 'Hot fudge', 'Floats', red],
    ['FROZEN', 'Hot Cocoa', 'Chocolate', 'Whipped cream', 'Sprinkles', 'Made to order', '#2373a7'],
    ['COFFEE', 'Fresh Brew', 'Regular', 'Decaf', 'Iced coffee', 'Hot chocolate', '#62361f'],
    ['DAIRY', 'Shakes', 'Hand dipped', 'Chocolate', 'Vanilla', 'Strawberry', '#9b1f27'],
    ['DONUTS', 'Made Here', 'Glazed', 'Cinnamon', 'Chocolate', 'By the dozen', navy],
    ['GROCERY', 'Checkout', 'Milk', 'Ice cream', 'Local honey', 'Fresh juice', '#396047']
  ];
  const posters = cards.map(([title, sub, ...lines], i) => cell(896 + i * 192, 1536, 192, 256, (w, h) => {
    const col = lines.pop();
    rect(c, col, 0, 0, w, h); rect(c, '#fff4d7', 5, 5, w - 10, h - 10);
    rect(c, col, 5, 5, w - 10, 51);
    label(c, title, w / 2, 30, 33, w - 24, cream);
    label(c, sub, w / 2, 91, 35, w - 27, col, script, 'italic bold');
    lines.forEach((l, j) => {
      rect(c, '#b49b75', 15, 120 + j * 28, w - 30, 1);
      label(c, l, w / 2, 135 + j * 28, 19, w - 42, ink, serif);
    });
  }));
  const notices = cell(896, 1792, 384, 256, (w, h) => {
    rect(c, '#875736', 0, 0, w, h);
    for (let i = 0; i < 16; i++) {
      c.save();
      const x = (i % 6) * 59 + 36, y = (i % 3) * 77 + 48 + rnd() * 34;
      c.translate(x, y); c.rotate(rnd() * .32 - .16);
      rect(c, '#1d1a1677', -31, -42, 77, 96);
      rect(c, [cream, '#ffc264', '#cde7e6', '#eba39a', '#eee5da'][i % 5], -34, -44, 77, 96);
      label(c, ['LOCAL', 'SCOOPS', 'WANTED', 'JUNE', 'FAIR', 'MUSIC', 'FRESH'][i % 7], 4, -27, 15, 65, i % 2 ? red : navy);
      for (let j = 0; j < 9; j++) rect(c, '#644c39', -24, j * 6 - 9, rnd() * 11 + 44, 2);
      dot(c, red, 2, -41, 2.8); c.restore();
    }
  });
  const shirt = cell(1280, 1792, 256, 256, (w, h) => {
    // Black ink on white, multiplied by the cotton colour.
    rect(c, '#fff', 0, 0, w, h);
    label(c, 'ICE CREAM', w / 2, 47, 39, 220, ink, serif);
    dot(c, ink, w / 2 + 5, 95, 27);
    dot(c, ink, w / 2, 125, 31);
    c.beginPath(); c.moveTo(98, 148); c.lineTo(150, 148); c.lineTo(124, 200); c.fill();
    label(c, 'ANN ARBOR, MI', w / 2, 217, 23, 180);
  });
  const packets = ['Chips', 'BBQ', 'Corn', 'Nuts'].map((s, i) => cell(1536 + i * 128, 1792, 128, 256, (w, h) => {
    const col = ['#c33318', '#283e69', '#eda01b', '#318649'][i];
    rect(c, col, 0, 0, w, h); dot(c, '#ffe172', 60, 86, 54);
    label(c, s, 60, 88, 47, 94, navy, serif, 'italic bold');
    for (let k = 0; k < 8; k++) dot(c, k % 2 ? '#fdc67a' : '#ffe49b', 23 + rnd() * 70, 158 + rnd() * 46, 13);
    for (const y of [5, 227]) for (let k = 0; k < 3; k++) rect(c, '#fff5dc6b', 0, y + k * 5, w, 2);
    rect(c, fade(c, 0, 0, w, 0, ['#1f000083', '#ffe7b660', '#ffffff17', '#24040078']), 0, 0, w, h);
  }));
  const food = Array.from({ length: 16 }, (_, i) =>
    cell(384 + i % 4 * 128, 1344 + (i >> 2) * 112, 128, 112, (w, h) => {
      const bases = ['#fff4d9', '#80432c', '#92e2a8', '#ffa4b6', '#e7deca', '#e1bb85', '#77d2ef', '#ee817b',
        '#ffa352', '#e98d79', '#e9d3ad', '#ffed87', '#cd8742', '#773721', '#efbc7d', '#db9b64'];
      rect(c, bases[i], 0, 0, w, h);
    }));
  const map = new THREE.CanvasTexture(phoneCanvas(canvas));
  function complete([album, samples]) {
    const ctx = map.image.getContext('2d');
    frames(ctx, album);
    if (samples) {
      const scale = map.image.width / 2048;
      ctx.save(); ctx.scale(scale, scale);
      const w = samples.width / 4, h = samples.height / 4;
      for (let i = 0; i < 16; i++) {
        const x = i % 4, y = i >> 2;
        ctx.drawImage(samples, w * x + 3, h * y + 3, w - 6, h - 6, 384 + 128 * x, 1344 + y * 112, 128, 112);
      }
      ctx.restore();
    }
    uploadOnce(map);
    map.needsUpdate = true;
  }
  if (sheets) complete(sheets);
  else prepareDairyArt().then(complete);
  map.name = 'DairyInterior';
  map.colorSpace = THREE.SRGBColorSpace;
  map.flipY = false;
  map.anisotropy = 4;
  return { map, food, floor, ceiling, wood, east, menu, boards, neon, checkout, vent, stock, lips, bands, clock, exit, news, contact, photos, posters, notices, shirt, packets };
}
