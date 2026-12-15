// One mip chain for coarse paving grit (R) and a much closer view of the
// fractured stones embedded in it (G value, B height, A exposed flecks).
// The ruts, fractures, repairs and wear are still continuous in world space.
import { surfaceTile, surfaceGrain } from './surface-tile.js';

export function asphaltTile(n) {
  const data = new Uint8ClampedArray(n * n * 4);
  let seed = 941;
  const random = () => ((seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296);
  // Preserve the existing signed grain used by footpaths and front walks.
  for (let i = 0; i < data.length; i += 4) data[i] = Math.floor(44 + random() * 168);
  for (let scale = 2; scale <= 4; scale *= 2) {
    for (let i = 0; i < n * n / (scale * scale); i++) {
      const x = random() * n | 0, y = random() * n | 0;
      const shift = (random() - 0.5) * 180 / scale;
      for (let j = 0; j < scale; j++) for (let k = 0; k < scale; k++) {
        const t = ((y + j) % n * n + (x + k) % n) * 4;
        data[t] = Math.floor(data[t] + shift);
      }
    }
  }

  // A texel is 2.4 mm. Scatter fines, then larger angular aggregate with a
  // pair of broken corners and a small bevel. Wrap chips across tile edges.
  for (let i = 0; i < data.length; i += 4) {
    data[i + 1] = 44 + 108 * random();
    data[i + 2] = 32 + 105 * random();
  }
  for (let k = 0; k < n * n * .185; k++) {
    const x = n * random(), y = n * random(), t = random() * Math.PI;
    const c = Math.cos(t), s = Math.sin(t);
    const r = .84 + 3.3 * random() ** 3, w = r * (.41 + .54 * random());
    const l = 1.07 + .72 * random(), m = 1.08 + .75 * random();
    const exposed = random() ** 10, face = 90 + 95 * random(), depth = 125 + random() * 75;
    for (let j = Math.floor(y - r); j <= y + r; j++) for (let i = Math.floor(x - r); i <= x + r; i++) {
      const u = ((i - x) * c + (j - y) * s) / r, v = ((j - y) * c - (i - x) * s) / w;
      const d = Math.max(Math.abs(u), Math.abs(v), Math.abs(u + v) / l, Math.abs(u - v) / m);
      if (d >= 1) continue;
      const o = ((j & (n - 1)) * n + (i & (n - 1))) * 4;
      const bevel = Math.min(1, (1 - d) * w * 1.45);
      data[o + 1] = face + 50 * (random() - .5) + 39 * (bevel - .5);
      data[o + 2] = depth + 14 * u + 98 * (bevel - .5);
      data[o + 3] = exposed * (90 + 165 * bevel);
    }
  }
  return surfaceTile('Bitumen & crushed stone', new Uint8Array(data.buffer), n, 4);
}

// Tool the mould in millimetres. A replaceable lid inside a fixed collar.
// Only the positive parts of the casting are polished by passing tyres.
function casting(n) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = n;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  g.scale(n / 1000, n / 1000);
  g.translate(500, 500);
  const paint = h => { g.fillStyle = g.strokeStyle = 'rgb(' + h + ',0,0)'; };
  const disc = (r, h, x = 0, y = 0) => {
    paint(h);
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  };
  const around = (count, draw) => {
    g.save();
    for (let i = 0; i < count; i++) {
      draw(i);
      g.rotate(Math.PI * 2 / count);
    }
    g.restore();
  };
  // Cold patch and a fine turned lip, with a dark crack at the seat.
  paint(140);
  g.fillRect(-500, -500, 1000, 1000);
  disc(454, 89);
  disc(435, 36);
  disc(428, 176);
  disc(420, 135);
  disc(411, 192);
  disc(400, 14);
  disc(389, 201);
  disc(377, 118);
  disc(366, 196);
  disc(357, 122);
  disc(278, 198);
  disc(269, 110);
  // Herringbone grip, clipped to the well of the casting.
  g.save();
  g.clip();
  paint(206);
  for (let i = -6; i <= 6; i++) for (let j = -7; j <= 7; j++) {
    g.save();
    g.translate(46 * i, j * 39);
    g.rotate((i & 1 ? 1 : -1) * .53);
    g.fillRect(-20, -8, 40, 16);
    g.restore();
  }
  g.restore();
  disc(133, 113);
  disc(125, 207);
  disc(115, 103);
  // A small oak leaf in the centre boss.
  g.save();
  g.rotate(.37);
  paint(202);
  g.beginPath();
  g.moveTo(0, -99);
  for (const side of [1, -1]) {
    g.save();
    g.scale(side, 1);
    g.moveTo(0, -99);
    g.bezierCurveTo(45, -85, 9, -51, 27, -52);
    g.bezierCurveTo(84, -78, 58, -25, 37, -15);
    g.bezierCurveTo(15, 5, 62, -24, 66, -4);
    g.bezierCurveTo(72, 24, 33, 30, 26, 36);
    g.bezierCurveTo(67, 33, 37, 65, 7, 69);
    g.lineTo(6, 99);
    g.lineTo(0, 99);
    g.restore();
  }
  g.fill();
  paint(139);
  g.lineWidth = 6;
  g.beginPath();
  g.moveTo(0, -67);
  g.lineTo(0, 52);
  for (const side of [1, -1]) {
    g.moveTo(0, -3); g.lineTo(side * 37, -36);
    g.moveTo(0, 35); g.lineTo(side * 44, 6);
  }
  g.stroke();
  g.restore();
  // Recessed pick slots and raised lettering cast into the annulus.
  around(2, () => {
    disc(34, 197, 319);
    disc(25, 109, 319);
    paint(16);
    g.fillRect(307, -20, 24, 40);
    for (const y of [-80, 80]) disc(11, 193, 306, y);
  });
  g.font = '900 76px Arial, sans-serif';
  g.textAlign = 'center';
  paint(214);
  function legend(word, pitch, bottom) {
    for (let i = 0; i < word.length; i++) {
      g.save();
      g.rotate((i - (word.length - 1) * .5) * pitch * (bottom ? -1 : 1));
      g.fillText(word[i], 0, bottom ? 345 : -291, 50);
      g.restore();
    }
  }
  legend('ANN ARBOR', .212, false);
  legend('S E W E R', .209, true);
  return g.getImageData(0, 0, n, n).data;
}

// R diffuse value and cavity shade, G relief, B polish, A oxide.
// Use a DataTexture so the top of the lettering points towards -Z.
export function sewerTile(n) {
  const relief = casting(n);
  const data = new Uint8ClampedArray(n * n * 4);
  const { noise, rand } = surfaceGrain(6127);
  const wide = n / 128;
  for (let y = wide; y < n - wide; y++) for (let x = wide; x < n - wide; x++) {
    const i = (x + y * n) * 4, u = x / n, v = y / n;
    const around = r => (relief[i - 4 * r] + relief[i + 4 * r]
      + relief[i - 4 * n * r] + relief[i + 4 * n * r]) * .25;
    const h = relief[i] * .55 + around(1) * .45;
    const recess = Math.max(0, around(wide) - h);
    const weather = noise(u, v, 16) * .45 + noise(u, v, 64) * .35 + noise(u, v, 128) * .2;
    const grain = rand() - .5;
    const burnish = Math.max(0, Math.min(1, (h - 127) / 68));
    data[i] = (h * .97 - 20 - recess + weather * 22) * (.78 + weather * .45 + grain * .42);
    data[i + 1] = h + grain * (19 - burnish * 10) + (weather - .5) * 32;
    data[i + 2] = burnish * (280 - weather * 130 + grain * 80);
    data[i + 3] = (weather - .34) * (660 - burnish * 500) + grain * 45;
  }
  return surfaceTile('Ann Arbor • iron casting', new Uint8Array(data.buffer), n, 4);
}
