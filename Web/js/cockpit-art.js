// One shared instrument sheet. Numerals move by one cell in the
// vertex shader. The centre display has a small, separate live feed.
import * as THREE from 'three/webgpu';
import { lettering, print } from './metalwork.js';

const white = '#e9edf0', grey = '#9faab2', pale = '#80d4e7', amber = '#ffb667';
const face = '#0b1016';
const plain = '500 80px Arial';
function field(c, w, h, col = face) {
  c.fillStyle = col;
  c.fillRect(0, 0, w, h);
}
function arc(c, r, start, end, width, ink) {
  c.strokeStyle = ink;
  c.lineWidth = width;
  c.beginPath();
  c.arc(0, 0, r, start, end);
  c.stroke();
}
function dial(c, w, type) {
  // Identical angular travel for the needles on all three instruments.
  // Use a 376-unit master for the smaller energy meter too.
  const tach = type === 'rev', energy = type === 'power';
  c.scale(w / 376, w / 376);
  c.translate(188, 188);
  const g = c.createRadialGradient(0, 17, 0, 0, 0, 188);
  for (const [at, shade] of [[0, '#090c12'], [.26, '#171c21'], [.61, '#11161a'],
    [.81, '#121820'], [.95, '#29323b'], [1, '#060a0f']]) g.addColorStop(at, shade);
  c.fillStyle = g;
  c.fillRect(-188, -188, 376, 376);
  const a = 2.31, top = -Math.PI / 2;
  const red = '#ff533e', regen = '#55dbc8';
  arc(c, 182, top - a, top + a, 2, '#67727a');
  arc(c, 155, top - a, top + a, 1.5, '#49535c');
  if (tach) arc(c, 179, top + a * .55, top + a, 9, red);
  if (energy) {
    arc(c, 178, top - a, top - a / 2, 7, regen);
    arc(c, 178, top - a / 2, top + a, 7, '#5d9cae');
  }
  c.lineCap = 'round';
  for (let i = 0; i <= 40; i++) {
    const u = a * (i / 20 - 1), cs = Math.cos(u), sn = Math.sin(u);
    const major = i % 5 === 0, tint = tach && i >= 31 ? red : energy && i < 10 ? regen : major ? white : grey;
    c.save();
    c.rotate(u);
    c.fillStyle = tint;
    c.fillRect(major ? -2.1 : -1.2, -175, major ? 4.2 : 2.4, major ? 21 : 9);
    c.restore();
    if (!major || (energy && i % 10)) continue;
    const label = String(tach ? i / 5 : energy ? (i === 10 ? 0 : 100) : i * 4);
    if (!energy || i === 10 || i === 40) {
      print(c, label, 133 * sn, -133 * cs, label.length * 14.5, 21.8, tint, plain);
    }
  }
  print(c, tach ? 'RPM' : energy ? 'PWR' : 'MPH', 0, 90, 43, 13, '#d3dadd', plain);
  if (tach) print(c, '×1000', 0, 110, 50, 11, grey, plain);
  if (energy) print(c, 'CHG', -103, 31, 42, 14, regen, plain);
  // The hub casts a short shadow onto the dished centre.
  const hub = c.createRadialGradient(0, 4, 12, 0, 4, 42);
  hub.addColorStop(0, '#000e');
  hub.addColorStop(1, '#0000');
  c.fillStyle = hub;
  c.fillRect(-43, -43, 86, 86);
}

function wheelKey(c, w, h, index) {
  const g = c.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#4b5056');
  g.addColorStop(.1, '#35393e');
  g.addColorStop(1, '#1c1f24');
  field(c, w, h, g);
  c.strokeStyle = '#c9ced0';
  c.lineWidth = 4.2;
  c.lineCap = 'round';
  c.lineJoin = 'round';
  c.translate(w / 2, h / 2);
  function line(x, y, ...pts) {
    c.beginPath();
    c.moveTo(x, y);
    for (let i = 0; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]);
    c.stroke();
  }
  if (index < 2) {
    print(c, index ? 'SET' : 'RES', 31, 0, 48, 18, white, plain);
    if (!index) {
      c.translate(-40, 2);
      arc(c, 17, Math.PI * .78, Math.PI * 2.22, 4, '#c9ced0');
      line(-3, 3, 7, -7);
    } else line(-56, -8, -35, -8, -35, -16, -19, 0, -35, 16, -35, 8, -56, 8, -56, -8);
  } else if (index === 2) {
    for (const s of [-1, 1]) {
      line(s * 25, -10, s * 42, 0, s * 25, 10, s * 25, -10);
      line(s * 47, -11, s * 47, 11);
    }
  } else {
    line(-56, -14, -48, -16, -43, -7, -47, -2, -40, 5, -35, 1, -26, 7, -29, 15);
    line(-29, 15, -39, 14, -50, 5, -56, -5, -56, -14);
    c.translate(41, 0);
    arc(c, 12, 0, Math.PI, 4, '#c9ced0');
    line(0, 11, 0, 16);
    line(-5, 17, 5, 17);
    line(-5, 0, -5, -11, -2, -15, 2, -15, 5, -11, 5, 0, 3, 4, -3, 4, -5, 0);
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
    if (t !== ' ') print(c, t, w / 2, h / 2, 62, 71, white, plain);
  });
  const gears = row(['N','R','D','D1','D2','D3','D4','D5','D6','D7','',''], (c, t, w, h, i) => {
    print(c, t, w / 2, h / 2, t.length === 1 ? 36 : 65, 54, i === 1 ? amber : pale, plain);
  });
  const rev = tile(384, 384, (c, w) => dial(c, w, 'rev'));
  const speed = tile(384, 384, (c, w) => dial(c, w, 'speed'));
  const power = tile(256, 256, (c, w) => dial(c, w, 'power'));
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
    print(c, 'M P H', w * .5, h * .52, 126, 38, '#c6cfd4', plain);
  });
  const brake = tile(112, 96, (c, w, h) => {
    field(c, w, h);
    c.translate(w / 2, h / 2);
    const red = '#ff3525';
    arc(c, 28, 0, Math.PI * 2, 5, red);
    for (const t of [0, Math.PI]) arc(c, 39, t - .88, t + .88, 5, red);
    print(c, 'P', 0, .5, 23, 31, red);
  });
  const bar = tile(672, 56, (c, w, h) => {
    field(c, w, h);
    for (const [i, t] of ['HOME', 'NAV', 'AUDIO', 'PHONE', 'CAR'].entries()) {
      print(c, t, w * (i + .5) / 5, h * .49, t.length * 15, 17, i === 1 ? pale : white, plain);
      c.fillStyle = i === 1 ? pale : '#373e41';
      c.fillRect(w * i / 5 + 6, h - 4, w / 5 - 12, 2);
    }
  });
  const keys = Array.from({ length: 4 }, (_, i) => tile(192, 80, (c, w, h) => wheelKey(c, w, h, i)));
  const glass = tile(64, 64, field);
  shared = { map, digits, gears, rev, speed, power, climate, units, brake, bar, keys, glass };
  return shared;
}
