// Two depth layers for apartments. The back of the room and the furniture
// in front of it share an atlas. Their rays intersect different planes,
// so a passing player can see behind a chair, lamp or plant.
import * as THREE from 'three/webgpu';
import { vec2, floor, max, log2, texture } from 'three/tsl';
import { hot } from '../lamp-game.js';

function makeAtlas() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1024;
  const g = canvas.getContext('2d');
  let state = 185507;
  const rand = () => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296);
  const rect = (x, y, w, h, col) => { g.fillStyle = col; g.fillRect(x, y, w, h); };
  const round = (x, y, w, h, r, col) => {
    g.fillStyle = col;
    g.beginPath(); g.roundRect(x, y, w, h, r); g.fill();
  };
  const oval = (x, y, w, h, col, a = 0) => {
    g.fillStyle = col;
    g.beginPath(); g.ellipse(x, y, w, h, a, 0, Math.PI * 2); g.fill();
  };
  const shade = (y, h, top, base) => {
    const c = g.createLinearGradient(0, y, 0, y + h);
    c.addColorStop(0, top); c.addColorStop(1, base);
    return c;
  };
  const pool = (x, y, w, h, a) => {
    g.save(); g.translate(x, y); g.scale(w, h);
    const c = g.createRadialGradient(0, 0, 0, 0, 0, 1);
    c.addColorStop(0, 'rgba(255,242,199,' + a + ')');
    c.addColorStop(1, 'rgba(255,222,158,0)');
    rect(-1, -1, 2, 2, c); g.restore();
  };
  const ink = '#242027', brass = '#bb9057';
  const books = ['#904a37', '#a59983', '#473844', '#47606b', '#97704a', '#747957'];
  const wall = ['#baad96', '#bdc0ba', '#999997', '#ac8c75', '#829296', '#a49f93'];
  const cloth = ['#4e626f', '#7a665b', '#947755', '#756578', '#637a6b', '#845142'];
  const pick = a => a[Math.floor(rand() * a.length)];
  function plant(x, y, s) {
    g.save(); g.translate(x, y); g.scale(s, s);
    rect(-0.6, -44, 1.2, 34, '#574337');
    for (let j = 0; j < 17; j++) {
      const a = (j % 2 ? -1 : 1) * (0.45 + rand() * 1.5), r = 6 + rand() * 13;
      oval(Math.cos(a) * r * 0.5, -27 + Math.sin(a) * r, r * 0.7, 2.5 + rand() * 2, pick(['#2b3931', '#485b3a', '#667449', '#364438']), a);
    }
    round(-8, -15, 16, 15, 2, shade(-15, 15, '#b27e60', '#593c33'));
    rect(-9, -15, 18, 2, '#d2b69b');
    g.restore();
  }
  function lamp(x, y, h) {
    rect(x - 1.1, y - h, 2.2, h, brass);
    rect(x - 8, y - 2, 16, 2, ink);
    const top = y - h - 11;
    g.fillStyle = shade(top, 17, '#d9ad78', '#ffefbe');
    g.beginPath(); g.moveTo(x - 8, top); g.lineTo(x + 8, top);
    g.lineTo(x + 13, top + 16); g.lineTo(x - 13, top + 16); g.closePath(); g.fill();
    oval(x, top + 16, 13, 1.5, '#fff4c8');
  }
  function shelves(x, w) {
    rect(x - 2, 25, w + 4, 103, '#29202355');
    rect(x, 24, w, 104, '#735441');
    for (let y = 27; y < 119; y += 19) {
      rect(x + 2, y, w - 4, 17, shade(y, 17, '#221b1a', '#3b2c24'));
      for (let u = x + 3; u < x + w - 5;) {
        const h = 8 + 8 * rand(), b = 1.7 + 1.8 * rand();
        rect(u, y + 17 - h, b, h, pick(books));
        rect(u, y + 20 - h, b, 0.8, '#e2cca664');
        u += b + 0.5 + (rand() < 0.08 ? 6 : 0);
      }
      rect(x, y + 17, w, 0.8, '#ab8564');
    }
  }
  function print(x, y, w, h) {
    rect(x + 1, y + 2, w, h, '#241d2140');
    rect(x, y, w, h, ink); rect(x + 1, y + 1, w - 2, h - 2, '#d8d1be');
    rect(x + 4, y + 4, w - 8, h - 8, pick(cloth));
    oval(x + w * 0.56, y + 0.39 * h, w * 0.18, w * 0.18, '#d6ad74');
    rect(x + 4, y + h * 0.6, w - 8, h * 0.4 - 4, pick(books));
  }
  function door(x) {
    rect(x - 2, 29, 47, 99, '#d1c6b4'); rect(x, 31, 43, 97, '#322929');
    rect(x + 2, 33, 39, 95, shade(30, 98, '#604437', '#4d382f'));
    for (const y of [38, 81]) {
      rect(x + 6, y, 31, 38, '#382a25');
      rect(x + 7, y + 1, 29, 37, '#5e4031');
    }
    oval(x + 37, 82, 1.6, 1.6, brass);
  }
  function desk(x, w, y) {
    rect(x + 2, y, 2, 128 - y, ink); rect(x + w - 4, y, 2, 128 - y, ink);
    rect(x, y, w, 4, '#493528'); rect(x, y, w, 1.1, '#986444');
  }
  function couch(x, w) {
    const c = pick(cloth);
    for (const k of [x + 4, x + w - 7]) rect(k, 119, 3, 9, ink);
    round(x, 90, w, 34, 4, shade(90, 34, c, '#33292a'));
    for (let i = 0; i < 3; i++) {
      const u = x + 4 + i * (w - 8) / 3;
      round(u, 88, (w - 10) / 3, 24, 4, shade(88, 24, c, '#43383b'));
      round(u, 110, (w - 10) / 3, 7, 2, c);
    }
    for (const u of [x + 19, x + w - 23]) {
      g.save(); g.translate(u, 102); g.rotate(rand() - 0.5);
      round(-8, -8, 16, 16, 3, shade(-8, 16, pick(wall), c)); g.restore();
    }
    for (const u of [x, x + w - 10]) round(u, 100, 10, 23, 3, shade(100, 23, c, '#392f2c'));
  }
  for (let i = 0; i < 16; i++) {
    const x0 = i % 4 * 256, y0 = Math.floor(i / 4) * 128;
    const lampX = i % 2 ? 209 : 41;
    g.save(); g.translate(x0, y0);
    g.beginPath(); g.rect(0, 0, 256, 128); g.clip();
    rect(0, 0, 256, 128, shade(0, 128, pick(wall), '#68584c'));
    rect(0, 0, 256, 6, shade(0, 6, '#48392f', '#ab9279'));
    rect(0, 120, 256, 8, '#372e27');
    if (i % 3) door(i % 2 ? 16 : 192);
    else shelves(14, 30);
    if (i % 4 < 2) {
      print(93, 29, 34, 43); print(132, 29, 34, 43);
    } else {
      rect(90, 41, 80, 45, ink); rect(92, 43, 76, 41, shade(43, 41, '#345466', '#191e25'));
      rect(92, 78, 76, 6, '#161a20');
      pool(133, 82, 59, 9, 0.15);
    }
    if (i % 3 === 0) shelves(204, 39);
    else print(lampX - 14, 32, 28, 29);
    rect(87, 93, 83, 34, '#483126'); rect(84, 91, 89, 3, '#956c49');
    for (const x of [90, 117, 144]) rect(x, 97, 24, 21, '#5a4436');
    plant(96, 91, 0.52);
    pool(lampX, 68, 80, 74, 0.57);
    g.restore();
    g.save(); g.translate(x0, y0 + 512);
    g.beginPath(); g.rect(0, 0, 256, 128); g.clip();
    if (i % 4 === 2) {
      desk(81, 92, 91);
      round(106, 64, 40, 22, 1, ink); rect(108, 66, 36, 18, shade(64, 22, '#a2cfdf', '#416079'));
      rect(124, 86, 3, 5, ink); rect(119, 90, 13, 1, ink);
      plant(164, 91, 0.47);
      round(96, 85, 24, 26, 5, '#25232a'); rect(105, 108, 5, 19, ink);
    } else if (i % 4 === 1) {
      desk(77, 107, 95);
      for (const x of [97, 151]) {
        round(x, 79, 20, 27, 3, '#3a2520');
        for (const a of [1, 17]) rect(x + a, 99, 2, 29, ink);
      }
      plant(133, 95, 0.56);
    } else couch(72 + 24 * rand(), 98);
    plant(253 - lampX, 128, 1.1 + rand() * 0.65);
    lamp(lampX, 128, 58 + rand() * 18);
    g.restore();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.name = 'ApartmentDetails';
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = false;
  return tex;
}

const maps = hot(import.meta).keep('apartmentDetails', () => ({ atlas: null }));
export function apartmentDecor(p, id, fw, furniture) {
  if (!maps.atlas) maps.atlas = makeAtlas();
  // The upper half is the wall, the lower half the freestanding layer.
  // Keep the filter inside a single tile, even at oblique angles.
  const origin = vec2(id.mod(4), floor(id.div(4)).add(furniture ? 4 : 0));
  const size = vec2(0.25, 0.125);
  const loc = vec2(p.x, p.y.oneMinus()).clamp(0.019, 0.981);
  const level = log2(max(fw.x.mul(108), fw.y.mul(128)).max(1)).min(3);
  return texture(maps.atlas, origin.add(loc).mul(size)).level(level);
}
