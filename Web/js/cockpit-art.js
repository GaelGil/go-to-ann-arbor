// One shared instrument sheet. Numerals move by one cell in the
// vertex shader. The centre display has a small, separate live feed.
import * as THREE from 'three/webgpu';
import { lettering, print } from './metalwork.js';

const white = '#e5f6ff', grey = '#91a6ba', pale = '#51deff', amber = '#ffbb56';
const face = '#080e15';
function field(c, w, h, col = face) {
  c.fillStyle = col;
  c.fillRect(0, 0, w, h);
}
function circle(c, x, y, r, ink) {
  c.fillStyle = ink;
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fill();
}
function dial(c, w, h, tach) {
  const cx = w / 2;
  field(c, w, h);
  const g = c.createRadialGradient(cx, cx, 0, cx, cx, cx);
  g.addColorStop(0, '#172334');
  g.addColorStop(.62, '#090e12');
  g.addColorStop(.93, '#192330');
  g.addColorStop(1, '#050709');
  circle(c, cx, cx, cx, g);
  const a = 2.31;
  for (let i = 0; i <= 40; i++) {
    const u = a * (i / 20 - 1), cs = Math.cos(u), sn = Math.sin(u);
    const major = i % 5 === 0, tint = tach && i >= 31 ? '#ff4934' : major ? white : grey;
    c.save();
    c.translate(cx, cx);
    c.rotate(u);
    c.fillStyle = tint;
    c.fillRect(major ? -2.4 : -1, -cx + 9, major ? 4.8 : 2, major ? 19 : 10);
    c.restore();
    if (!major) continue;
    const label = String(tach ? i / 5 : i * 4);
    print(c, label, cx + (cx - 49) * sn, cx - (cx - 49) * cs, label.length * 13, 19, tint);
  }
  print(c, tach ? '×1000' : 'MPH', cx, cx - 53, tach ? 52 : 41, 13, grey);
  c.lineWidth = 4;
  c.strokeStyle = tach ? '#ff4934' : pale;
  c.beginPath();
  c.arc(cx, cx, cx - 5, (tach ? a * .55 : -a) - Math.PI / 2, a - Math.PI / 2);
  c.stroke();
  print(c, tach ? 'RPM' : 'SPEED', cx, cx + 88, tach ? 36 : 59, 14, white);
  for (let i = 0; i < 13; i++) {
    c.fillStyle = i < (tach ? 6 : 10) ? pale : '#385262';
    c.fillRect(cx - 38 + i * 6, cx + 105, 4, 9);
  }
}

// The radio's equalizer when the screen map has been put away.
function standby(c, w, h) {
  const g = c.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, '#173042');
  g.addColorStop(1, '#070e15');
  field(c, w, h, g);
  print(c, 'A N N   A R B O R', w * .5, 47, 155, 16, white);
  for (let i = 0; i < 57; i++) {
    const h = 6 + 46 * (.5 + .5 * Math.sin(i * .63) * Math.sin(i * .17)) * Math.sin(Math.PI * i / 56);
    c.fillStyle = i === 28 ? white : i % 2 ? '#1783a8' : '#40bed2';
    c.fillRect(i * 4.5 + 17, 103 - h / 2, 2.8, h);
  }
}
export function mapDisplay() {
  const canvas = document.createElement('canvas');
  canvas.width = 288;
  canvas.height = 168;
  const c = canvas.getContext('2d');
  const map = new THREE.CanvasTexture(canvas);
  map.name = 'Centre navigation';
  map.flipY = false;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 2;
  standby(c, 288, 168);
  let next = 0, live = false;
  function update(source, now) {
    if (!source) {
      if (!live) return;
      standby(c, 288, 168);
      live = false;
    } else {
      if (live && now < next) return;
      next = now + 147;
      // The street names, traffic, arrow and active route have already
      // been drawn for this player. No second map or camera render.
      const k = Math.min(source.width / 288, source.height / 168);
      c.drawImage(source, source.width / 2 - 144 * k, source.height / 2 - 84 * k, 288 * k, 168 * k, 0, 0, 288, 168);
      live = true;
    }
    map.needsUpdate = true;
  }
  return { map, update };
}

let shared;
export function dashboardArt() {
  if (shared) return shared;
  const { tile, map } = lettering('Instrument faces', 1024, 1024);
  const row = (labels, fn) => labels.map((text, i) => tile(80, 104, (c, w, h) => {
    field(c, w, h);
    if (text) fn(c, text, w, h, i);
  }))[0];
  const digits = row('0123456789  '.split(''), (c, t, w, h) => {
    if (t !== ' ') print(c, t, w / 2, h / 2, 53, 77, white);
  });
  const gears = row(['N','R','D','D1','D2','D3','D4','D5','D6','D7','',''], (c, t, w, h, i) => {
    print(c, t, w / 2, h / 2, t.length === 1 ? 39 : 66, 59, i === 1 ? amber : pale);
  });
  const rev = tile(320, 320, (c, w, h) => dial(c, w, h, true));
  const speed = tile(320, 320, (c, w, h) => dial(c, w, h, false));
  const climate = tile(384, 112, (c, w, h) => {
    field(c, w, h);
    for (let i = 0; i < 2; i++) {
      const x = i ? w - 54 : 54;
      print(c, i ? '70°' : '68°', x, 44, 69, 37, white);
      c.fillStyle = pale;
      c.fillRect(x - 38, 82, 37, 3);
      c.fillStyle = '#ff6940';
      c.fillRect(x + 1, 82, 37, 3);
    }
    print(c, 'AUTO', w / 2, 33, 89, 21, pale);
    for (let i = 0; i < 7; i++) {
      c.fillStyle = i < 3 ? white : '#2f404e';
      c.fillRect(w / 2 - 43 + 13 * i, 76 - i * 3, 9, 7 + i * 3);
    }
  });
  const units = tile(192, 88, (c, w, h) => {
    field(c, w, h);
    print(c, 'M P H', w * .5, h * .52, 133, 42, grey);
  });
  const bar = tile(672, 56, (c, w, h) => {
    field(c, w, h);
    for (const [i, t] of ['HOME','NAV','AUDIO','PHONE','CAR'].entries()) {
      print(c, t, w * (i + .5) / 5, h * .5, t.length * 19, 25, i === 1 ? pale : white);
    }
  });
  const keys = ['+','SET','–','‹   ›','MODE','VOL'].map(t => tile(128, 72, (c, w, h) => {
    field(c, w, h, '#252b31');
    print(c, t, w / 2, h / 2, t.length === 1 ? 40 : 84, 26, white);
  }));
  shared = { map, digits, gears, rev, speed, climate, units, bar, keys };
  return shared;
}
