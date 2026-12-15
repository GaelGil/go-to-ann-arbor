// Four original, limited-palette travel prints. Their silhouettes
// and reflections are drawn once for the backlit shelter end panels.
import * as THREE from 'three/webgpu';
import { TIER } from './device-tier.js';
import { lettering } from './stop-art.js';

const palettes = [
  ['HURON RIVER', 'P A D D L E', '#f2a44b', '#f9dfa4', '#8faba3', '#297980', '#0b3e4e', '#e55433'],
  ['THE DIAG', 'C A M P U S', '#3988a7', '#fceccc', '#e0ab52', '#b4522c', '#163552', '#f8ba3b'],
  ['MAIN STREET', 'D O W N T O W N', '#6c598e', '#ffb284', '#ad6d80', '#62446e', '#251f45', '#fa6165'],
  ['THE ARB', 'T R A I L S', '#63b9bd', '#fbe4b7', '#89ad70', '#287867', '#143f43', '#e56b4c']
];

function print(g, id) {
  const [title, label, sky, cream, far, middle, deep, bright] = palettes[id];
  let seed = 192 + id;
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const circle = (x, y, r, color) => {
    g.fillStyle = color; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  };
  const rect = (x, y, w, h, color) => { g.fillStyle = color; g.fillRect(x, y, w, h); };
  const path = (d, color) => { g.fillStyle = color; g.fill(new Path2D(d)); };
  const glow = g.createLinearGradient(0, 10, 0, 440);
  glow.addColorStop(0, sky); glow.addColorStop(1, cream);
  rect(0, 0, 480, 744, glow);
  circle(341, 205, 92, cream);
  for (let n = 0; n < 15; n++) {
    rect(rand() * 560 - 160, 134 + rand() * 199, rand() * 219, 2 + rand() * 6, cream);
  }
  for (let i = 0; i < 3; ++i) {
    g.save();
    g.translate(78 + i * 39, 182 - (i % 2) * 16);
    g.scale(i === 1 ? 1.45 : 1, 1);
    path('M-14 0 Q-8 -3 0 4 Q7 -5 14 -2 Q4 0 0 8 Z', deep);
    g.restore();
  }
  const woods = (y, fall, color) => {
    for (let i = 0; i < 70; ++i) {
      const x = i * 7;
      const top = y + 22 * Math.sin(i * .115) + fall * Math.sin(i * .044);
      const r = 9 + rand() * 20;
      circle(x, top, r, color); rect(x - r, top, r * 2, 650 - top, color);
    }
  };
  woods(320, 12, far);
  if (id === 0) {
    woods(375, 28, middle);
    rect(0, 419, 480, 279, sky);
    for (let i = 0; i < 160; ++i) {
      const y = 419 + rand() * 218, x = rand() * 475;
      rect(x, y, 3 + rand() * 60, rand() * 7, Math.abs(x - 310) < 61 ? cream : i % 4 === 0 ? far : middle);
    }
    path('M0 332 H480 V366 H438 Q281 301 87 374 V406 H40 V371 H0 Z', deep);
    rect(0, 309, 480, 7, deep);
    for (let i = 0; i < 480; i += 18) rect(i, 316, 5, 20, deep);
    path('M68 527 Q216 516 430 515 L382 552 H124 Z', bright);
    path('M196 486 Q209 450 246 474 L279 512 H199 Z', deep);
    circle(225, 447, 20, deep);
    path('M128 416 L176 438 L177 446 L309 530 L332 533 L363 564 L321 550 L308 539 L170 451 L151 450 Z', deep);
  } else if (id === 1) {
    // A pale stone campanile, seen through the autumn crowns.
    rect(173, 219, 131, 316, cream); rect(264, 221, 40, 316, middle);
    rect(161, 211, 152, 17, deep);
    path('M174 211 V190 H189 V161 H279 V190 H300 V211 Z', deep);
    rect(203, 149, 62, 14, deep);
    for (let i = 0; i < 4; ++i) rect(181 + 21 * i, 235, 12, 58, deep);
    circle(219, 341, 35, middle); circle(219, 341, 28, cream);
    rect(216, 316, 5, 25, deep); rect(216, 339, 24, 6, deep);
    for (let i = 0; i < 4; ++i) rect(185 + i * 19, 392, 10, 113, middle);
    woods(348, 170, middle); woods(394, 170, deep);
    path('M0 300 Q82 315 143 479 L187 602 H152 Q98 330 0 347 Z M480 388 Q354 451 312 590 H362 Q391 476 480 431 Z', deep);
    for (let i = 0; i < 93; ++i) {
      const x = rand() * 164;
      circle(i % 2 ? x : 480 - x, 315 + rand() * 122, 12 + rand() * 30, [middle, bright, far][i % 3]);
    }
    path('M257 527 L115 631 H389 Z', far);
  } else if (id === 2) {
    for (let i = 0; i < 10; i++) {
      const y = 256 + Math.sin(.36 * i) * 135;
      rect(i * 51, y, 51, 600 - y, i % 2 ? deep : middle);
      rect(i * 51 - 4, y, 59, 11, deep);
      for (let j = 0; j < 3; ++j) for (let k = 0; k < 5; ++k)
        rect(5 + i * 51 + j * 14, y + 28 + k * 31, 8, 17, rand() > .56 ? cream : far);
    }
    rect(0, 511, 480, 120, deep);
    path('M233 516 L94 622 H445 L287 516 Z', far);
    for (let i = 0; i < 19; ++i) rect(130 + rand() * 176, 530 + rand() * 87, rand() * 43, 4, i % 2 ? cream : bright);
    for (const x of [77, 163, 314, 439]) {
      rect(x - 5, 396, 10, 159, deep);
      circle(x, 396, 27, bright); circle(x, 396, 20, cream);
    }
  } else {
    woods(321, 94, middle); woods(370, 158, deep);
    path('M318 431 Q80 487 318 511 Q441 538 261 628 H99 Q367 542 228 514 Q58 479 318 431 Z', cream);
    for (const x of [70, 405]) {
      g.save(); g.translate(x, 238);
      if (x > 240) g.scale(-.81, 1.3);
      path('M-19 336 L6 -64 L23 336 Z M14 134 L105 -52 L5 91 L-89 0 Z', deep);
      for (let i = 0; i < 46; ++i) circle(rand() * 253 - 112, rand() * 155 - 135, rand() * 49 + 6, i % 3 ? middle : far);
      g.restore();
    }
    for (let i = 0; i < 46; ++i) circle(i % 2 ? rand() * 120 : 480 - rand() * 105, 506 + rand() * 128, rand() * 9 + 2, i % 3 ? bright : cream);
  }
  rect(0, 610, 480, 134, deep);
  rect(0, 610, 480, 6, bright);
  lettering(g, 'A N N   A R B O R', 240, 54, 396, 33, '#fffcdf');
  lettering(g, title, 240, 665, 427, 65, '#fffae4');
  lettering(g, label, 240, 718, 329, 22, cream);
  g.strokeStyle = '#fffae4'; g.lineWidth = 7; g.strokeRect(3, 3, 474, 738);
}

export function travelPrints() {
  const canvas = document.createElement('canvas'), scale = TIER.name === 'full' ? 1 : .5;
  canvas.width = 976 * scale;
  canvas.height = 1504 * scale;
  const g = canvas.getContext('2d');
  g.scale(scale, scale);
  for (let i = 0; i < 4; ++i) {
    g.save();
    g.translate((i % 2) * 488 + 4, Math.floor(i / 2) * 752 + 4);
    g.beginPath(); g.rect(0, 0, 480, 744); g.clip();
    print(g, i);
    g.restore();
  }
  const map = new THREE.CanvasTexture(canvas);
  map.name = 'Ann Arbor travel prints';
  map.colorSpace = THREE.SRGBColorSpace;
  map.flipY = false;
  map.anisotropy = 4;
  return map;
}

export const poster = [4 / 976, 4 / 1504, 480 / 976, 744 / 1504];
