// Originals for the bus, printed once for the whole fleet. Keep the
// signs, gauges and livery in the same atlas as the small hardware.
import { lettering, print } from './metalwork.js';

const blue = '#14344d', white = '#f1f4e9', ink = '#101920', soft = '#9ee3db', gold = '#ffd15b';
function fill(c, w, h, paint) {
  c.fillStyle = paint;
  c.fillRect(0, 0, w, h);
}
function circle(c, x, y, r, tint) {
  c.fillStyle = tint;
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fill();
}
function wave(c, x, y, w, h, tint) {
  c.fillStyle = tint;
  c.beginPath();
  c.moveTo(x, y);
  for (let i = 0; i < 2; i++) {
    const a = y + i * h * .224;
    c.bezierCurveTo(x + w * .319, a - h, x + w * .592, a + h, x + w, a - h * .15);
    c.lineTo(x + w, a + h * .105);
    c.bezierCurveTo(x + w * .59, a + h * 1.27, x + w * .319, a - .737 * h, x, a + .26 * h);
    c.closePath();
    c.moveTo(x, a + h * .384);
  }
  c.fill();
}

// A travel poster seen in the aisle and on the rear service door.
function river(c, w, h) {
  const sky = c.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, '#e27b4e');
  sky.addColorStop(.58, '#ffd596');
  sky.addColorStop(1, '#ffe5ba');
  fill(c, w, h, sky);
  circle(c, 517, 123, 83, '#fff2bb');
  for (let i = 0; i < 3; i++) {
    c.fillStyle = ['#ae6650', '#485866', '#173749'][i];
    for (let x = 0; x < w; x += 2) {
      const y = 102 + i * 29 + 18 * Math.sin(x * .028 + i) + 29 * Math.cos(x * .011 + .1 * i) + 6 * Math.sin(x * .54);
      c.fillRect(x, y, 2, h - y);
    }
  }
  c.fillStyle = '#3e8593';
  c.fillRect(0, 166, w, h - 166);
  for (let i = 0; i < 119; i++) {
    const x = (i * 455.7) % w, y = (i * 157.6) % 79;
    c.fillStyle = Math.abs(x - 493) < (65 - .49 * y) ? '#ffdb87' : '#a8ddd5';
    c.fillRect(x, 167 + y, 17 + i % 32, 2.6);
  }
  // Arch bridge over the river.
  c.lineWidth = 9;
  c.strokeStyle = ink;
  for (let x = 331; x < w + 60; x += 115) {
    c.beginPath();
    c.moveTo(x - 57, 172);
    c.quadraticCurveTo(x - 49, 72, x + 57, 129);
    c.lineTo(x + 57, 172);
    c.stroke();
  }
  c.fillStyle = ink;
  c.fillRect(0, 105, w, 15);
  c.fillRect(0, 92, w, 4);
  for (let x = 0; x < w; x += 16) c.fillRect(x, 93, 3, 13);
  c.beginPath();
  c.moveTo(0, 0); c.lineTo(395, 0); c.lineTo(301, h); c.lineTo(0, h); c.fill();
  print(c, 'EXPLORE THE', 142, 48, 203, 21, gold);
  print(c, 'HURON', 178, 107, 273, 58, white, '900 94px Arial');
  print(c, 'RIVER', 150, 167, 217, 40, white, '900 94px Arial');
  print(c, 'ANN ARBOR    /    MI', 129, 213, 174, 15, soft);
}

function dial(c, w, h) {
  fill(c, w, h, '#141b1f');
  c.translate(w / 2, h / 2);
  circle(c, 0, 0, 121, '#76817e'); circle(c, 0, 0, 115, '#0d171e');
  for (let j = 0; j <= 40; j++) {
    const a = (j / 40 - .5) * 4.64, tick = j % 5 === 0;
    c.save();
    c.rotate(a);
    c.fillStyle = j > 35 ? '#f87543' : tick ? white : '#82bcd0';
    c.fillRect(tick ? -1.9 : -1, -109, tick ? 4 : 2, tick ? 12 : 6);
    c.restore();
    if (tick) {
      const t = String(j * 2);
      print(c, t, Math.sin(a) * 81, -Math.cos(a) * 81, t.length * 11, 15, white);
    }
  }
  print(c, 'MPH', 0, 42, 47, 12, soft);
}

export function busGraphics() {
  const { tile, map } = lettering('Ann Arbor bus lettering', 1024, 1024);
  const art = { map };
  art.river = tile(768, 256, river);
  art.plate = tile(256, 128, (c, w, h) => {
    fill(c, w, h, white);
    print(c, 'MICHIGAN', 124, 17, 132, 17, blue);
    print(c, 'AA', 42, 64, 58, 53, blue);
    print(c, 'MUNICIPAL', 124, 109, 121, 12, blue);
  });
  art.fleet = tile(682, 111, (c, w, h) => {
    fill(c, w, h, blue);
    c.fillStyle = gold; c.fillRect(0, 0, 12, h);
    wave(c, 36, 45, 142, 49, '#75e2de');
    print(c, 'ANN ARBOR', 381, 52, 352, 53, white, '900 84px Arial');
    c.fillStyle = '#7eabbd'; c.fillRect(581, 14, 2, 73);
    print(c, 'MI', 627, 51, 51, 33, gold);
  });
  art.number = tile(202, 80, (c, w, h) => {
    fill(c, w, h, blue);
    c.fillStyle = gold; c.fillRect(0, 0, 6, h);
  });
  art.access = tile(128, 128, (c, w, h) => {
    fill(c, w, h, '#1554a8');
    circle(c, 45, 20, 12, 'white');
    c.strokeStyle = 'white'; c.lineWidth = 9;
    c.beginPath(); c.arc(46, 76, 29, .31, 4.34); c.stroke();
    c.beginPath(); c.moveTo(47, 28); c.lineTo(53, 64); c.lineTo(81, 64);
    c.lineTo(94, 96); c.lineTo(109, 90); c.moveTo(50, 42); c.lineTo(79, 42); c.stroke();
  });
  art.mph = tile(256, 256, dial);
  art.readout = tile(256, 256, (c, w, h) => {
    fill(c, w, h, '#141b1f');
    circle(c, w / 2, h / 2, 121, '#76817e');
    circle(c, w / 2, h / 2, 115, '#0d171e');
    print(c, 'SPEED', w / 2, 42, 91, 21, soft);
    print(c, 'MPH', w / 2, 201, 69, 22, white);
  });
  for (const key of ['drive', 'reverse', 'telltales']) {
    art[key] = tile(128, 236, (c, w, h) => {
      fill(c, w, h, ink);
      const labels = key === 'telltales' ? ['AIR', 'ABS', 'SYS'] : ['R', 'N', 'D'];
      const active = key === 'reverse' ? 0 : 2;
      labels.forEach((label, j) => {
        c.fillStyle = j === active ? (j ? '#216053' : '#b04a11') : '#2b3d49';
        c.fillRect(7, 11 + j * 72, w - 14, 61);
        print(c, label, w / 2, 43 + j * 72, label.length > 1 ? 78 : 32, 32, j === active ? '#dbffdf' : '#a8bec4');
      });
    });
  }
  art.console = tile(472, 284, (c, w, h) => {
    fill(c, w, h, ink);
    c.fillStyle = '#19796f'; c.fillRect(0, 0, w, 57);
    print(c, 'TRANSIT', 102, 29, 153, 27, white);
    print(c, 'A 2', w - 62, 29, 70, 28, white);
    print(c, 'VEHICLE', 101, 119, 143, 32, soft);
    print(c, 'SYSTEM READY', 182, 187, 308, 35, white);
    for (let i = 0; i < 6; i++) {
      c.fillStyle = i === 5 ? gold : '#4b7f88'; c.fillRect(12 + i * 75, 231, 64, 32);
    }
  });
  art.interior = tile(528, 104, (c, w, h) => {
    fill(c, w, h, blue);
    print(c, 'PULL CORD TO REQUEST STOP', w / 2, h / 2, w * .9, 36, white);
  });
  for (let i = 0; i < 10; i++) {
    const rect = tile(64, 96, (c, w, h) => {
      fill(c, w, h, '#0d171e');
      print(c, String(i), w / 2, h / 2, w * .827, h * .85, white, '700 84px monospace');
    });
    if (!i) art.zero = rect;
  }
  return art;
}
