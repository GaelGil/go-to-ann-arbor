// Original lettering and emblems for the small park and street fixtures.
import { lettering, print } from './metalwork.js';

const ivory = '#f1ebd7', green = '#18453d', gold = '#d3b373', navy = '#123254';

function tree(c, x, y, s, ink) {
  c.save();
  c.translate(x, y);
  c.scale(s, s);
  c.fillStyle = ink;
  for (const [a, b, r] of [[-.47, -.09, .39], [.44, -.1, .42], [-.27, -.48, .38], [.18, -.5, .43], [0, -.14, .45]]) {
    c.beginPath();
    c.arc(a, b, r, 0, Math.PI * 2);
    c.fill();
  }
  c.fillRect(-.086, -.04, .172, .8);
  c.fillRect(-.72, .746, 1.44, .073);
  c.restore();
}
function line(c, x, y, w, h, ink) {
  c.fillStyle = ink;
  c.fillRect(x, y, w, h);
}
function border(c, x, y, w, h, ink, stroke = 4) {
  c.strokeStyle = ink;
  c.lineWidth = stroke;
  c.strokeRect(x, y, w, h);
}

export function parkArt() {
  const { tile, map } = lettering('Ann Arbor · park emblems', 1024, 512);
  const bench = tile(512, 128, (c, w, h) => {
    border(c, 6, 6, w - 12, h - 12, gold);
    tree(c, 70, 61, 46, gold);
    print(c, 'ANN ARBOR', 294, 40, 283, 34, ivory, 'bold 72px Georgia');
    line(c, 136, 66, 314, 2, gold);
    print(c, 'P A R K S   &   R E C R E A T I O N', 294, 87, 335, 16, gold);
  });
  const books = tile(512, 128, (c, w) => {
    print(c, 'Little Library', w / 2, 41, 403, 67, ivory, 'italic bold 80px Georgia');
    print(c, 'TAKE A BOOK   •   LEAVE A BOOK', w / 2, 101, 428, 23, '#f7ca85');
  });
  const bin = tile(256, 256, (c, w, h) => {
    border(c, 8, 8, w - 16, h - 16, gold);
    tree(c, w / 2, 82, 64, ivory);
    print(c, 'ANN ARBOR', w / 2, 161, 179, 25, ivory);
    print(c, 'P A R K S', w / 2, 205, 130, 20, gold);
  });
  const recycle = tile(256, 256, (c, w) => {
    // Three chasing arrows.
    c.save();
    c.translate(w / 2, 99);
    c.fillStyle = ivory;
    for (let i = 0; i < 3; i++) {
      c.rotate(2 * Math.PI / 3);
      c.beginPath();
      c.moveTo(-3, -80);
      c.lineTo(22, -80);
      c.lineTo(52, -28);
      c.lineTo(68, -38);
      c.lineTo(58, 8);
      c.lineTo(12, -5);
      c.lineTo(28, -15);
      c.closePath();
      c.fill();
    }
    c.restore();
    print(c, 'RECYCLE', w / 2, 211, 206, 32, ivory);
  });
  const mail = tile(288, 256, (c, w, h) => {
    line(c, 0, 0, w, h, ivory);
    line(c, 0, 0, w, 49, navy);
    print(c, 'COLLECTION', w / 2, 24, 229, 22, '#ffffff');
    print(c, 'LETTERS   &   CARDS', w / 2, 76, 216, 17, navy);
    line(c, 26, 97, 227, 3, '#b84734');
    for (let i = 0; i < 7; i++) {
      line(c, 27, 113 + i * 14, 65 + (13 * i) % 32, 5, navy);
      line(c, 133, 113 + i * 14, 92 + (11 * i) % 29, 5, navy);
    }
    line(c, 26, 220, 227, 4, navy);
  });
  const drink = tile(224, 256, (c, w) => {
    tree(c, w / 2, 68, 65, ivory);
    print(c, 'DRINKING', w / 2, 158, 187, 29, ivory);
    print(c, 'WATER', w / 2, 206, 173, 30, ivory);
  });
  const sign = tile(512, 128, (c, w, h) => {
    line(c, 0, 0, w, h, green);
    border(c, 7, 7, w - 14, h - 14, ivory, 3);
    tree(c, 71, 63, 47, ivory);
    print(c, 'PICNIC SHELTER', 294, 49, 331, 40, ivory);
    print(c, 'A N N   A R B O R   P A R K S', 292, 89, 282, 16, gold);
  });
  const envelope = tile(256, 128, (c, w) => {
    border(c, 12, 18, 105, 83, ivory, 8);
    c.beginPath();
    c.moveTo(12, 23);
    c.lineTo(65, 67);
    c.lineTo(117, 23);
    c.stroke();
    print(c, 'M A I L', w * .77, 62, 105, 33, ivory);
  });
  const valve = tile(256, 128, (c, w) => {
    print(c, 'W A T E R', w / 2, 33, 209, 35, '#eddab9');
    print(c, 'A   A', w / 2, 88, 144, 31, '#eddab9');
  });
  return { map, bench, books, bin, recycle, mail, drink, sign, envelope, valve };
}
