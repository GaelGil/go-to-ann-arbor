// Portrait paint for the player's close mesh. Each half is a cheek (open eye / blink).
// Draw in the undistorted head's millimetres, so brows, nostrils and the lip line follow
// their vertices through a change of proportions. Reuse one mipmapped tile for all poses.
import * as THREE from 'three/webgpu';
import { abs, mix, smoothstep, texture, vec2, vec3 } from 'three/tsl';

const W = 256, H = 512, PX = W / 100, PY = H / 256;
let paint, tile, signature;
const css = n => '#' + n.toString(16).padStart(6, '0');
const tint = (hex, r, g = r, b = r) => 'rgb(' + [(hex >> 16) * r, ((hex >> 8) & 255) * g, (hex & 255) * b].join(',') + ')';

function faceTexture() {
  if (!tile) {
    const canvas = document.createElement('canvas');
    canvas.width = 2 * W;
    canvas.height = H;
    paint = canvas.getContext('2d', { willReadFrequently: true });
    tile = new THREE.CanvasTexture(canvas);
    tile.name = 'Player portrait';
    tile.colorSpace = THREE.SRGBColorSpace;
    tile.flipY = false;
    tile.anisotropy = 2;
  }
  return tile;
}

const gauss = x => Math.exp(-x*x);

// Paint a soft base right into the skin grain, then comb in short hairs whose
// direction follows the jaw. Varying the gray amount changes the same strands.
function skinDetail(c, r) {
  const { facial, gray } = r.look;
  const whiskers = facial !== 'none', shadow = facial === 'stubble';
  const goatee = facial === 'goatee', beard = facial !== 'mustache';
  const base = [r.hair >> 16, (r.hair >> 8) & 255, r.hair & 255];
  const grayMix = gray * .008;
  const tones = base.map((n, i) => n * .79 * (1 - grayMix) + (162 - i * 4) * grayMix);
  const pores = c.getImageData(W, 0, W, H), data = pores.data;
  let seed = 14377;
  const rand = () => ((seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296);
  for (let j = 0, i = 0; j < H; ++j) {
    const y = 1758 - j / PY;
    for (let k = 0; k < W; ++k, i += 4) {
      const grain = (rand() + rand() - 1) * 7.5;
      let alpha = 0, light = 0;
      if (whiskers && y < 1624) {
        const x = k / PX;
        const top = 1572 - x * .19 - .009 * (x - 8) ** 2;
        const upper = Math.min(top - y, y - 1560 + .022 * x * x, 26 - x, x * 4 + 1568 - y);
        const line = 1534 + .4 * x + 8 * gauss(x / 7) + (x > 22 ? (x - 22) * .46 : 0)
          + 32 * gauss((x - 75) / 9);
        const jaw = beard ? Math.min(line - y, goatee ? 24 - x : 80 - x) : -1e3;
        const depth = Math.max(upper, jaw);
        if (depth > -5) {
          const hair = x + (y - 1550) * (upper > jaw ? .4 : -.006 * x) + .45 * Math.sin(x * .55 + y * .31);
          const fur = .44 * Math.sin(hair * 4.5) + .33 * Math.cos(hair * 2.67) + .4 * rand();
          const soft = Math.min(1, Math.max(0, (depth + 1.5 + fur * 2.8 + (rand() - .5) * 2.4) / 6));
          alpha = shadow ? soft * (.12 + (rand() > .76 ? .38 : .04)) : soft * (.88 + fur * .08);
          light = fur * (14 + grayMix * 18) + grain * 1.3 - 7;
        }
      }
      for (let m = 0; m < 3; ++m) data[i+m] += grain + alpha * (tones[m] + light - data[i+m]);
    }
  }
  c.putImageData(pores, W, 0);
}

export function paintPortrait(r) {
  const n = r.look;
  const key = [n.skin, n.age, n.shape, n.eyes, n.eyeSize, n.iris, n.brows, n.hairColor, n.gray, n.facial, n.freckles, n.lips].join();
  if (signature === key) return;
  const tex = faceTexture(), c = paint;
  const { skin, age, young } = r;
  let seed = 7127;
  const rand = () => ((seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296);
  const dark = tint(skin, .44, .33, .37), light = '#ffe6cd';
  const feminine = n.shape === 'narrow' ? 1 : 0;
  const hair = tint(r.hair, .72, .69, .65);
  const brow = ['silver', 'white', 'blonde'].includes(n.hairColor) ? '#624b39'
    : ['mint', 'rose', 'sky', 'lavender'].includes(n.hairColor) ? '#48322b' : hair;
  const begin = () => c.beginPath();
  function spot(x, y, w, h, color, opacity) {
    c.save();
    c.translate(x, y);
    c.scale(w, h);
    const gradient = c.createRadialGradient(0, 0, 0, 0, 0, 1);
    gradient.addColorStop(0, color);
    gradient.addColorStop(1, 'transparent');
    c.fillStyle = gradient;
    c.globalAlpha = opacity;
    c.fillRect(-1, -1, 2, 2);
    c.restore();
  }
  function disk(x, y, w, h, color, a = 1) {
    c.fillStyle = color;
    c.globalAlpha = a;
    begin();
    c.ellipse(x, y, w, h, 0, 0, Math.PI * 2);
    c.fill();
  }
  function stroke(color, width, a) {
    c.globalAlpha = a;
    c.lineWidth = width;
    c.strokeStyle = color;
    c.stroke();
  }
  function arc(color, w, a, x, y, cx, cy, tx, ty) {
    begin();
    c.moveTo(x, y);
    c.quadraticCurveTo(cx, cy, tx, ty);
    stroke(color, w, a);
  }

  c.setTransform(PX, 0, 0, -PY, W, PY * 1758);
  c.lineCap = 'round';
  c.globalAlpha = 1;
  c.fillStyle = css(skin);
  c.fillRect(-100, 1502, 200, 256);
  // Translucent warm areas above the cheekbones and at the tip of the nose.
  spot(65, 1597, 16, 54, dark, .19);
  spot(60, 1661, 33, 22, dark, .11);
  spot(32, 1684, 48, 11, dark, .085);
  spot(20, 1512, 46, 24, dark, .29);
  spot(39, 1599, 27, 21, '#b13330', .18 + .11 * young);
  spot(45, 1606, 26, 14, light, .10);
  spot(49, 1562, 26, 29, dark, .14 + age * .13);
  spot(68, 1630, 17, 46, dark, .24);
  spot(0, 1653, 36, 23, light, .075);
  spot(2, 1585, 17, 14, '#cb5248', .22);
  spot(1, 1588, 9, 6, light, .3);
  spot(1, 1608, 5, 19, light, .15);
  spot(6, 1576, 13, 5.5, dark, .58);
  spot(8, 1577, 4.9, 2.3, '#331716', .96);
  arc('#341715', 1.25, .7, 5.5, 1576.4, 8, 1578.5, 10.8, 1577.3);
  arc(dark, 1, .42, 12, 1575.5, 19, 1578, 15, 1584);
  spot(0, 1566, 2.8, 6.8, dark, .3);
  spot(3, 1568, 2.6, 6.8, light, .18);
  spot(2, 1539, 18, 6.6, dark, .29);
  spot(1, 1523, 20, 8, light, .1);
  spot(24, 1553, 4, 3, dark, .48);
  // Fine creases catch the key along one edge. Their positions stay fixed with age.
  for (let j = 0; j < 4; j++) {
    const y = 1657 + 4.4 * j + rand() * 2.9;
    const end = 24 + 15 * rand(), slope = -3.4 + rand() * 4;
    spot(end * .42, y, end * .65, 1.45, dark, .13 * age);
    arc(dark, .46, .25 * age, -1, y, 16, y + slope, end, y + 1.5);
    arc(light, .61, .19 * age, -1, y - .8, 16, y + slope - .8, end, y + .7);
  }
  for (let j = -1; j <= 1; j++) {
    arc(dark, .62, .45 * age, 44, 1626 + j * 2, 49, 1626 + j * 3, 56, 1626 + j * 6.5);
  }
  spot(22, 1570, 5.7, 6.5, dark, .09 + age * .18);
  spot(27, 1559, 5, 12, dark, .04 + age * .23);
  arc(dark, .86, .05 + .21 * age, 16, 1577, 29, 1568, 30, 1545);
  arc(light, 1.2, .12 * age, 18, 1577, 31, 1568, 32, 1545);
  arc(dark, .8, .39 * age, 25, 1553, 29, 1547, 28, 1539);
  // A spray of irregular freckles over the nose and cheeks.
  for (let j = 0; j < Math.round(n.freckles * 2.1); j++) {
    const x = rand() * 59, y = 1607 - .15 * x + (rand() + rand() + rand() - 1.5) * 11;
    disk(x, y, .18 + .64 * rand(), .24 + .46 * rand(), '#663319', .2 + .36 * rand());
  }
  // Lip vermilion: the upper plane turns away from the light, the lower one catches it.
  const lip = .91 + n.lips * .011 - .16 * age;
  spot(0, 1551, 24, 10 * lip, '#ad5745', .32);
  c.save();
  c.translate(0, 1551);
  c.scale(1, lip + .1 * feminine);
  begin();
  c.moveTo(-1, 4.3);
  c.bezierCurveTo(5, 4.4, 5, 6.7, 11, 5.1);
  c.quadraticCurveTo(18, 3.3, 23, 2.1);
  c.bezierCurveTo(14, -6, 6, -7.4, -1, -6.8);
  const lips = c.createLinearGradient(0, 6.5, 0, -7);
  lips.addColorStop(0, tint(skin, .91, .74, .86));
  lips.addColorStop(.43, tint(skin, .72, .53, .69));
  lips.addColorStop(.62, tint(skin, .96, .73, .9));
  lips.addColorStop(1, tint(skin, .91, .72, .86));
  c.fillStyle = lips;
  c.globalAlpha = .79;
  c.fill();
  spot(5, -3.2, 9, 1.1, '#ffe2d3', .19);
  arc('#3f1d1f', .97, .78, -1, 0, 8, -.43, 22.8, 1.65);
  for (let i = 0; i < 42; ++i) {
    const x = rand() * 19;
    arc(i % 2 ? dark : light, .44, .12, x, -.8, x - .4, -2.2, x * .9, -5.8 + .2 * x);
  }
  c.restore();

  // Keep the lashes and eyebrows separate from the beard. Individual strokes follow the arch.
  const arch = n.brows === 'arched' ? 7 : n.brows === 'straight' ? 1.4 : 4;
  const width = n.brows === 'thick' ? 8 : n.brows === 'soft' ? 4.8 : 5.5;
  for (let j = 0; j < 380; ++j) {
    const t = rand(), x = 11 + 40 * t + (rand() - .5) * 3;
    const y = 1639 + feminine * 2.4 + (arch + feminine * .71) * Math.sin(t * 2.96)
      - t ** 5 * 2 + (rand() - .45) * width * (1 - .85 * t) * (1 - .25 * feminine - .25 * young);
    arc(rand() * 140 < n.gray ? '#b6a799' : brow, .25 + .39 * rand(), .35 + .3 * rand(),
      x, y, x + 1.7, y + 1.8, x + 2.5 + t * 4, y + 2.3 + rand() * 2 - 6.5 * t);
  }
  spot(29, 1630, 31, 16, dark, .5 - .11 * young + .11 * age);
  spot(17, 1627, 6.5, 16.2, dark, .16);
  spot(45, 1627, 8.5, 8, dark, .22);
  spot(31, 1621, 12, 2.4, light, .22);
  spot(32, 1616, 18, 5.3, dark, .25 * age);
  spot(29, 1614.5, 16, 3.1, light, .23 * age);
  spot(19, 1656, 7, 8, dark, .14 * age);
  arc(dark, .86, .28 * age, 5, 1640, 6, 1648, 3, 1655);
  spot(32, 1633, 13, 4.5, light, .15);
  spot(30, 1619, 21, 6.8, dark, .15 + .34 * age);
  spot(31, 1639, 17, 4.5, light, .19);
  arc(dark, .83, .45 * age, 19, 1618, 28, 1611, 43, 1618);
  arc(light, .7, .28 * age, 19, 1617, 28, 1610, 43, 1617);

  skinDetail(c, r);
  // Copy the same cheek before drawing the closed eye on the left half.
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.globalAlpha = 1;
  c.drawImage(c.canvas, W, 0, W, H, 0, 0, W, H);
  for (const open of [true, false]) {
    c.setTransform(PX, 0, 0, -PY, open ? W : 0, PY * 1758);
    c.translate(32.3, 1627);
    const size = 1 + .004 * n.eyeSize + .056 * young + .03 * feminine;
    c.scale(size, size + .055 * young + .02 * feminine - .095 * age);
    c.rotate(n.eyes === 'upturned' ? .16 : .015);
    const upper = (n.eyes === 'round' ? 5.85 : n.eyes === 'hooded' ? 3.25 : 4.8) + .35 * young;
    const lower = n.eyes === 'round' ? 4.4 : 3.85;
    const lid = () => {
      begin();
      c.moveTo(-13.7, -.65);
      c.bezierCurveTo(-9.4, upper * 1.55, 4, upper * 1.27, 13.7, .35);
    };
    const lash = () => {
      begin();
      c.moveTo(-13.7, -.65);
      c.bezierCurveTo(-7, -lower * 1.24, 5, -lower * 1.46, 13.7, .35);
    };
    lash();
    stroke('#582826', 1.5, .54);
    if (open) {
      c.save();
      lid();
      c.bezierCurveTo(5, -lower * 1.46, -7, -lower * 1.24, -13.7, -.65);
      c.clip();
      const sclera = c.createLinearGradient(0, upper, 0, -lower);
      sclera.addColorStop(0, '#625e60');
      sclera.addColorStop(.56, '#c7bebb');
      sclera.addColorStop(1, '#99938f');
      c.fillStyle = sclera;
      c.globalAlpha = .96;
      c.fillRect(-15, -8, 30, 16);
      spot(-13, -.7, 5, 5, '#673a34', .73);
      spot(12, 0, 6, 7, dark, .65);
      c.translate(-.75, .53);
      disk(0, 0, 6.15, 6.15, '#242321');
      disk(0, 0, 5.5, 5.5, css(r.iris));
      for (let j = 0; j < 95; ++j) {
        const a = j * Math.PI * 2 / 95, x = Math.cos(a), y = Math.sin(a);
        arc(j % 2 ? '#271e14' : '#e6d999', .33, .28, 2.4 * x, 2.4 * y, 4 * x, 4 * y, 5.4 * x, 5.4 * y);
      }
      const pupil = 3 + young * .36;
      disk(0, 0, pupil, pupil, '#141117');
      spot(0, 4.9, 8.5, 5.2, '#190e0b', .68);
      spot(-1.9, 2.1, 1.7, 1.7, '#fff9ed', .96);
      disk(-1.9, 2.1, .62, .62, '#fffaf2', .94);
      disk(2.9, -.85, .32, .36, '#f4f3ff', .75);
      c.restore();
      lid();
      stroke('#241a1b', 1.12, .84);
      arc(dark, .72, .39, -12, 2.2, -2, upper * 2.5, 13, 2.5);
    }
    for (let i = 0; i < 29; ++i) {
      const x = (i / 28 - .5) * 26;
      const y = (open ? upper : -lower) * (1 - (x / 13.3) ** 2);
      arc('#1d1718', .28, .66, x, y, x + .45, y + .7, x + 1, y + (open ? 1 : -1) * (1 + rand()));
    }
  }
  // Closed features run in the opposite direction when the horizontal texture coordinate flips.
  c.setTransform(-1, 0, 0, 1, W, 0);
  c.globalAlpha = 1;
  c.drawImage(c.canvas, 0, 0, W, H, 0, 0, W, H);
  tex.needsUpdate = true;
  signature = key;
}

export function avatarPortrait(q, skin, blink, dx, dy, smile) {
  const u = abs(q.x);
  const corner = smile.mul(smoothstep(.005, .025, u)).mul(smoothstep(.009, .024, abs(q.y.sub(1.553))).oneMinus());
  const scale = vec2(5, -1 / .256);
  const uv = vec2(u.mul(mix(1, -1, blink)).mul(corner.mul(-.12).add(1)), q.y.sub(1.758).sub(corner.mul(.006)))
    .mul(scale).add(vec2(.5, 0));
  const ink = texture(faceTexture(), uv).grad(dx.mul(scale), dy.mul(scale)).rgb;
  // Carry the warmth of the cheek into the ear. Shade the folds in profile.
  const rim = smoothstep(.083, .09, u).mul(smoothstep(1.636, 1.65, q.y).oneMinus());
  const concha = smoothstep(.085, .094, u).mul(.36).add(.58);
  const ear = skin.mul(vec3(1, .71, .64)).mul(concha);
  return mix(mix(skin, ear, rim), ink, smoothstep(.003, .049, q.z));
}
