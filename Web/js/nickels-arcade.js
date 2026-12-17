// Nickels Arcade. Survey coordinates and collisions live in more-landmarks.
// The State Street District neighborhood gallery shows the shop windows,
// prismatic transoms and globe rows. The National Register nomination
// (87001180) describes the tile panels and glass lights over the basement.
import * as THREE from 'three/webgpu';
import { attribute, mix, smoothstep, texture, vec3, vertexColor } from 'three/tsl';
import { Kit, SLOT, garments, picture, armchair, tableRound, chair } from './shop-kit-core.js';
import { phoneCanvas, uploadOnce, TIER } from './device-tier.js';
import { cityUniforms } from './tsl-materials.js';

// One mipmapped sheet. The tile joints used to be physical gaps a hand
// wide, and each row was a level step across the slope to Maynard.
const TILE = [0, 0, 768, 768], PRISM = [0, 776, 768, 126], LOUVRE = [0, 912, 220, 112];
const GLASS_BLOCKS = [236, 912, 192, 112];
const WALL = [784, 776, 240, 240], PRINTS = [[444, 912, 154, 108], [610, 912, 154, 108]];
const SASH = [784, 0, 240, 384], BLOCK = [784, 400, 240, 360];
function finishes() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1024;
  const ctx = canvas.getContext('2d');
  const { rand } = new Kit(1918);
  function rect(x, y, w, h, fill) {
    ctx.fillStyle = fill;
    ctx.fillRect(x, y, w, h);
  }
  function ramp(x0, y0, x1, y1, ...colors) {
    const g = ctx.createLinearGradient(x0, y0, x1, y1);
    colors.forEach((c, i) => g.addColorStop(i / (colors.length - 1), c));
    return g;
  }
  function field([x, y, w, h], paint) {
    ctx.save();
    ctx.translate(x, y);
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.clip();
    paint(w, h);
    ctx.restore();
  }
  field(TILE, (w, h) => {
    rect(0, 0, w, h, '#4e3a33');
    for (let y = 0; y < h; y += 32) for (let x = 0; x < w; x += 32) {
      const k = Math.floor(24 * rand());
      rect(x + .9, y + .9, 30.2, 30.2, 'rgb(' + (151 + k) + ',' + (90 + k) + ',' + (67 + k) + ')');
      rect(x + 1, y + 1, 30, 30, ramp(x, y, x + 29, y + 23, '#ffeca53d', '#ffe8c905', '#331c172e'));
      rect(x + 1, y + 1, 30, 1, '#ffe7c758');
      rect(x + 1, y + 30, 30, 1, '#21130f61');
    }
    // Narrow border of black tiles laid on the diagonal.
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, w, 32);
    ctx.rect(0, 32, 32, h - 32);
    ctx.rect(w - 32, 32, 32, h - 32);
    ctx.clip();
    rect(0, 0, w, h, '#493e3c');
    ctx.rotate(Math.PI / 4);
    for (let y = -552; y < 552; y += 12) for (let x = 0; x < 1104; x += 12) {
      rect(x, y, 10.7, 10.7, rand() < .55 ? '#433737' : '#4d4140');
    }
    ctx.restore();
    // Wear appears only close up.
    for (let i = 0; i < 22000; i++) {
      rect(w * rand(), h * rand(), 1 + 3 * rand(), 1 + 2 * rand(), rand() < .5 ? '#290d0715' : '#fff2d710');
    }
  });
  field(GLASS_BLOCKS, (w, h) => {
    rect(0, 0, w, h, '#514849');
    for (let y = 3; y < h - 3; y += 21) for (let x = 5; x < w - 5; x += 23) {
      rect(x, y, 20, 18, ramp(x, y, x + 12, y + 16, '#b9a797', '#534b4a', '#928373'));
      rect(x + 2, y + 2, 15, 13, rand() < .4 ? '#685f5a' : '#726965');
    }
  });
  field(PRISM, (w, h) => {
    rect(0, 0, w, h, ramp(0, 0, 0, h, '#665c50', '#a18e78', '#655e50'));
    for (const x of [125, 352, 616]) {
      const g = ctx.createRadialGradient(x, 74, 4, x, 74, 101);
      g.addColorStop(0, '#fff6cbe8');
      g.addColorStop(1, '#ffe1a000');
      rect(x - 102, 0, 204, h, g);
    }
    for (let y = 0; y < h; y += 14) for (let x = 0; x < w; x += 14) {
      rect(x, y, 14, 1.5, '#322f2adc');
      rect(x, y, 1.5, 14, '#322f2ac7');
      rect(x + 2, y + 2, 11, 1, '#fff6e395');
      if (rand() < .42) rect(x + 2, y + 3, 11, 10, '#8fa7b44a');
    }
  });
  field(LOUVRE, (w, h) => {
    for (let y = 0; y < h; y += 14) rect(0, y, w, 14, ramp(0, y, 0, y + 14, '#8e8678', '#36342e', '#151618'));
  });
  field(SASH, (w, h) => {
    rect(0, 0, w, h, ramp(0, 0, w, h, '#495859', '#94a7a1', '#68695f', '#353636'));
    rect(0, 0, w, h, ramp(0, 0, 0, h, '#09171b15', '#fce6bc29', '#071014aa'));
    rect(0, 0, w, 96, '#efe1c584');
    for (let y = 0; y < 96; y += 8) rect(0, y, w, 2, '#3a302f66');
    rect(0, 94, w, 4, '#493828');
  });
  field(BLOCK, (w, h) => {
    rect(0, 0, w, h, '#93806a');
    for (let y = 0; y < h; y += 90) {
      rect(1, y + 2, w - 2, 88, y % 180 ? '#e2d6bf' : '#e0d4be');
      rect(1, y + 2, w - 2, 2, '#fff3d6');
    }
  });
  // Soft pools on plaster and oak wainscot, using the empty corner of
  // the sheet. The pendants line up with the two pools in each bay.
  field(WALL, (w, h) => {
    rect(0, 0, w, h, ramp(0, 0, 0, h, '#694931', '#cca472', '#92683e', '#48382f'));
    for (const x of [w * .235, w * .765]) {
      const g = ctx.createRadialGradient(x, 91, 2, x, 91, 71);
      g.addColorStop(0, '#fff1b7d1');
      g.addColorStop(1, '#ffcb7800');
      rect(x - 73, 0, 146, h, g);
    }
    rect(0, 166, w, h - 166, '#5c3728');
    for (let x = 0; x < w; x += 30) {
      rect(x + 3, 172, 25, 62, '#bb8857');
      rect(x + 4, 173, 24, 60, '#372419');
      rect(x + 5, 175, 22, 57, '#815036');
    }
  });
  // A pair of small woodblock-style landscapes, framed behind the
  // goods. No lettering or logos in the gallery.
  for (const [i, cell] of PRINTS.entries()) field(cell, (w, h) => {
    rect(0, 0, w, h, '#3e2921');
    rect(3, 3, w - 6, h - 6, '#efe1c7');
    rect(11, 11, w - 22, h - 22, ramp(0, 0, 0, h, i ? '#32485c' : '#c47955', '#eedfb2'));
    ctx.fillStyle = '#fff4cf';
    ctx.beginPath();
    ctx.arc(i ? 48 : w - 48, 38, 13, 0, Math.PI * 2);
    ctx.fill();
    for (let k = 0; k < 3; k++) for (let x = 11; x < w - 11; x++) {
      const y = 49 + k * 14 + Math.sin(x * .047 + k + i * 3) * (9 - 1.6 * k) - 4 * rand();
      rect(x, y, 1, h - 12 - y, ['#947463', '#61726c', '#2c4543'][k]);
    }
  });
  const map = uploadOnce(new THREE.CanvasTexture(phoneCanvas(canvas)));
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  // Keep the same warm spill on the paving as on the windows without
  // adding point lights or another render of the gallery.
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: .59, side: THREE.DoubleSide });
  mat.userData.snow = 0; // Below the glass roof, including the tiled walk.
  const paint = texture(map).rgb.mul(vertexColor().rgb);
  const evening = smoothstep(.35, 1.3, cityUniforms.uInteriorGlow);
  mat.colorNode = paint;
  mat.emissiveNode = paint.mul(attribute('bounce', 'float')).mul(mix(vec3(.54, .42, .28), vec3(.77, .61, .45), evening));
  return mat;
}

function panels(group) {
  const xyz = [], rgb = [], uv = [], glow = [];
  function panel(cell, a, b, c, d, light, tone = 1) {
    const [x, y, w, h] = cell;
    const l = (x + .5) / 1024, r = (x + w - .5) / 1024;
    const t = 1 - (y + .5) / 1024, bottom = 1 - (y + h - .5) / 1024;
    const pts = [a, b, c, d];
    for (const k of [0, 1, 2, 0, 2, 3]) {
      xyz.push(...pts[k]);
      rgb.push(tone, tone, tone);
      glow.push(Array.isArray(light) ? light[k] : light);
      uv.push(k === 0 || k === 3 ? l : r, k < 2 ? bottom : t);
    }
  }
  function build() {
    const geo = new THREE.BufferGeometry();
    for (const [name, data, size] of [['position', xyz, 3], ['color', rgb, 3], ['uv', uv, 2], ['bounce', glow, 1]]) {
      geo.setAttribute(name, new THREE.Float32BufferAttribute(data, size));
    }
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, finishes());
    mesh.name = 'NickelsTileAndGlass';
    mesh.receiveShadow = true;
    mesh.userData.cullDistance = 255;
    group.add(mesh);
  }
  return { panel, build };
}

// Shop-kit coordinates: across the window, up from the floor, into the
// room. A display sits behind the sill, with a deeper layer visible
// between the objects as the player walks past.
const WOOD = 0x774328, OAK = 0xb67c49, IRON = 0x332e2a, BRASS = 0xd5a559;
const JACKET = [0x23344c, 0x543631, 0x795939, 0x3c544f, 0x374054];
const BOOKS = [0x8b432f, 0xdfa441, 0x6e918d, 0xf1e5c6, 0xbd6241, 0x4d5970];
const LEAF = [0x3c652a, 0x779444, 0x354f27];
const FLOWER = [0xffddb0, 0xb53248, 0xf19c4a, 0xf7eee2, 0xd27786];

function bouquet(K, x, y, z, pot, flower) {
  K.cyl(x, y, z, .105, .26, pot, { r2: .15, seg: 8 });
  K.cyl(x, y + .245, z, .155, .025, pot, { seg: 8, k: .76 });
  const buds = TIER.name === 'phone' ? 5 : 9;
  for (let i = 0; i < buds; i++) {
    const a = 2.4 * i, h = i / buds;
    const dx = .21 * Math.sin(a) * (1 - h), dz = .21 * Math.cos(a) * (1 - h);
    K.sph(x + dx * .65, y + .36 + h * .12, z + dz * .65, .13, K.pick(LEAF),
      { ws: 5, hs: 3, sy: .53, sz: .52, ry: a, rz: i % 2 ? -.7 : .6 });
    K.sph(x + dx, y + .412 + h * .19, z + dz, K.range(.05, .09), flower, { ws: 5, hs: 3 });
  }
}

function dress(K, x, angle, suit) {
  const fabric = K.pick(JACKET);
  K.group(x, .61, angle, () => {
    // A dress form on a turned stand. Blazers have fitted sleeves,
    // a linen collar and a tie. The dresses flare from the belt down.
    K.cyl(0, .486, 0, .15, .03, IRON, { seg: 8 });
    K.cyl(0, .51, 0, .021, .52, BRASS, { seg: 6, open: true });
    K.cyl(0, suit ? .87 : .56, 0, suit ? .201 : .32, suit ? .28 : .59, fabric, { r2: .166, sz: .61 });
    K.cyl(0, 1.15, 0, .166, .34, fabric, { r2: .224, sz: .58, open: true });
    K.cyl(0, 1.49, 0, .224, .101, fabric, { r2: .082, sz: .58 });
    K.cyl(0, 1.56, 0, .07, .099, 0xd1b290);
    K.cyl(0, 1.65, 0, .074, .034, WOOD, { r2: .049 });
    K.sph(0, 1.705, 0, .031, BRASS, { ws: 6, hs: 3 });
    if (suit) {
      K.cyl(0, 1.565, 0, .091, .041, 0xf0e7d4, { r2: .079 });
      K.box(0, 1.26, -.113, .111, .263, .016, 0xf0e7d4);
      for (const s of [-1, 1]) {
        K.cyl(s * .22, .893, 0, .065, .6, fabric, { seg: 7, r2: .081, rz: s * .11 });
        K.box(s * .078, 1.193, -.121, .069, .332, .021, fabric, { rz: -s * .39, k: 1.55 });
        K.box(s * .12, 1.035, -.079, .092, .021, .012, fabric, { k: 1.48, ry: -s * .46 });
      }
      K.box(0, 1.265, -.133, .036, .255, .012, K.pick([0x962f22, 0xc99451, 0x32353d]));
      for (const y of [1.088, 1.19]) K.sph(0, y, -.106, .013, BRASS, { ws: 5, hs: 3 });
    } else {
      K.cyl(0, 1.122, 0, .181, .038, 0x35251f, { sz: .64 });
      K.box(0, 1.123, -.113, .061, .037, .013, BRASS);
      K.cyl(0, 1.51, 0, .192, .076, 0xe5ba8c, { r2: .087, sz: .68, open: true });
      K.box(.119, 1.06, -.121, .063, .467, .024, 0xd98d56, { rz: .24 });
    }
  });
}

function vase(K, x, y, z, size, glaze) {
  const seg = TIER.name === 'phone' ? 6 : 9;
  K.cyl(x, y, z, size * .51, size * 1.17, glaze, { seg, r2: size });
  K.cyl(x, y + size * 1.17, z, size, size * .71, glaze, { seg, r2: size * .4, open: true });
  K.cyl(x, y + size * 1.88, z, size * .4, size * .32, glaze, { seg, r2: size * .51 });
  K.cyl(x, y + size * 2.19, z, size * .46, .005, IRON, { seg });
}

function merchandise(K, kind, w, deep) {
  const edge = w / 2 - .16;
  const frame = (x, y, z, w, h) => picture(K, x, y, z, w, h, 'S', {
    frame: BRASS, rnd: K.rand, art: [K.pick(BOOKS), 0xf4ddac, K.pick(JACKET)]
  });
  if (kind === 'tailor' || kind === 'boutique') {
    dress(K, -w * .18, -.26, kind === 'tailor');
    if (w > 1.94) dress(K, w * .18, .24, kind !== 'tailor');
    K.box(0, .04, .61, w, .45, 1, 0x875d41);
    K.box(0, .46, .61, w, .025, 1.04, 0xe4d3b0);
    for (let i = 0; i < 4; i++) K.box(w * .29, .49 + i * .052, .24, .35, .05, .24, K.pick(BOOKS));
    if (deep) {
      garments(K, -edge, edge, 2.03, 2.04, { step: TIER.name === 'phone' ? .19 : .135, long: 1.02 });
      for (const x of [-edge - .06, edge + .06]) K.cyl(x, 0, 2.04, .018, 2.05, BRASS, { seg: 5 });
    }
  } else if (kind === 'florist') {
    for (let i = 0; i < 2; i++) {
      const y = .54 + i * .49, z = .35 + i * .52;
      K.box(0, 0, z, w, y, .48, i ? OAK : WOOD);
      K.box(0, y - .055, z, w + .06, .055, .54, 0xceac80);
      for (let j = 0; j < 4; j++) bouquet(K, w * ((j + .5) / 4 - .5), y, z, i ? 0xc7bd9e : 0xa45732, FLOWER[(j * 3 + i) % 5]);
    }
  } else if (kind === 'coffee') {
    const orange = deep ? K.pick([0xe05c1e, 0xb4ba36]) : 0xe05c1e;
    const cx = .03 * w;
    tableRound(K, cx, .67, .39, .77, { top: orange, leg: IRON });
    for (const sg of [-1, 1]) {
      chair(K, cx + .65 * sg, .61, sg * -1.23, { seat: orange, frame: orange });
      K.cyl(cx + sg * .17, .77, .6, .1, .015, 0xe7d9c5);
      K.cyl(cx + sg * .17, .785, .6, .047, .084, 0xf9eddb, { r2: .063 });
      K.cyl(cx + sg * .17, .869, .6, .051, .002, WOOD);
    }
    const counter = deep ? 2.02 : 1.314;
    K.box(0, 0, counter, w, 1, .425, WOOD);
    K.box(0, 1, counter, w + .04, .065, .45, 0xdab383);
    K.box(-.3, 1.066, counter, .96, .44, .39, 0x969391);
    K.box(-.3, 1.17, counter - .197, .9, .19, .048, 0x353437);
    for (const x of [-.55, -.29, -.03]) {
      K.cyl(x, 1.363, counter - .223, .034, .044, BRASS, { seg: 6 });
      K.cyl(x, 1.506, counter, .068, .105, 0xf6efdb, { seg: 7, r2: .081 });
    }
    for (const x of [.44, .72]) {
      K.cyl(x, 1.066, counter, .102, .279, IRON, { r2: .081 });
      K.cyl(x, 1.345, counter, .064, .187, 0x865239, { r2: .106 });
      K.cyl(x, 1.532, counter, .11, .022, IRON);
    }
  } else if (kind === 'barber') {
    const leather = K.pick([0x76352b, 0x283b33, 0x29231e]);
    const seat = deep ? 1.06 : .725;
    for (const x of [-w * .21, w * .21]) {
      K.cyl(x, .02, seat, .32, .07, 0x595652);
      K.cyl(x, .09, seat, .1, .27, 0xb1b2ae);
      K.group(x, seat, Math.PI - .21, () => {
        armchair(K, 0, 0, 0, { col: leather, slot: 0 });
        K.box(0, .91, -.269, .29, .18, .12, leather);
      }, { y: .28 });
      const back = deep ? 2.49 : 1.506;
      K.box(x, 1, back, .96, 1.43, .12, WOOD);
      K.box(x, 1.07, back - .09, .84, 1.28, .07, 0xaab3a9);
      K.box(x, .89, back - .12, 1, .085, .41, OAK);
    }
  } else if (kind === 'cabinet') {
    // The old wood cases at the Maynard end, with brass latches,
    // hinged lids and small enamel tins.
    K.box(0, .02, .668, w, .698, .804, WOOD);
    K.box(0, .718, .668, w + .047, .042, .815, OAK);
    for (const x of [-w * .316, 0, w * .316]) {
      K.box(x, .76, .676, w * .297, .286, .546, 0x774525);
      K.box(x, 1.046, .676, w * .304, .059, .56, 0xd4a365);
      K.box(x, 1.004, .39, .126, .081, .029, BRASS);
      for (let i = -2; i <= 2; i++) {
        const pos = x + i * w * .052, h = K.range(.154, .285);
        K.cyl(pos, 1.105, .61, .094, h, K.pick([0x37332c, 0x733a2b, 0x465849]), { seg: 8, open: true });
        K.cyl(pos, 1.105 + h, .61, .096, .023, BRASS, { seg: 8 });
      }
    }
  } else if (kind === 'antiques') {
    K.box(0, 0, .67, w * .93, .66, .77, WOOD);
    K.box(0, .66, .67, w, .06, .81, OAK);
    for (const s of [-1, 1]) {
      const x = s * w * .32;
      K.cyl(x, .72, .56, .15, .08, BRASS);
      K.cyl(x, .8, .56, .033, .54, BRASS);
      K.cyl(x, 1.19, .56, .26, .32, 0xeeb871, { r2: .145, glow: .54 });
      K.sph(x, 1.535, .56, .038, BRASS);
    }
    frame(0, 1.15, .86, .72, .82);
    K.cyl(0, .72, .46, .091, .19, 0x43665e, { r2: .143 });
    K.cyl(0, .91, .46, .143, .15, 0x43665e, { r2: .061 });
  } else if (kind === 'pottery') {
    const glaze = [0x416b69, 0x963d27, 0x223449, 0x97ae9e, 0xeadbb7];
    for (const i of [-1, 0, 1]) {
      const x = i * (w * .32), y = i === -1 ? .64 : i === 0 ? 1.13 : .86;
      K.box(x, .03, .63, w * .277, y - .03, .69, 0xb7a585);
      K.box(x, y, .63, w * .285, .036, .717, WOOD);
      vase(K, x - w * .05, y + .036, .73, K.range(.137, .191), K.pick(glaze));
      vase(K, x + w * .063, y + .036, .49, K.range(.076, .112), K.pick(glaze));
    }
  } else if (kind === 'books') {
    // Irregular heights and gilt rules along the spines.
    K.box(0, 0, .79, w, 1.53, .45, 0x523524, { faces: 'lrft' });
    const dz = .805;
    for (let i = 0; i < 3; i++) {
      const y = .53 + i * .326;
      K.box(0, y, dz, w, .034, .51, WOOD);
      for (let x = -edge; x < edge; ) {
        const span = K.range(TIER.name === 'phone' ? .089 : .052, .109), h = K.range(.172, .276);
        K.box(x, y + .034, dz, span - .006, h, .404, K.pick(BOOKS), { faces: 'blrt' });
        if (K.rand() < .69) K.plane(x, y + h, dz - .204, span - .013, .012, 'S', BRASS);
        x += span;
      }
    }
    K.box(0, 1.506, .79, w, .043, .47, OAK);
    for (const x of [-w * .31, w * .27]) frame(x, 1.796, .86, .344, .49);
  } else if (kind === 'prints') {
    K.box(0, 0, .635, w, .62, .73, WOOD);
    K.box(0, .62, .635, w, .036, .77, OAK);
    frame(-w * .1, 1.209, .833, w * .45, 1.106);
    frame(w * .27, 1.035, .659, w * .364, .758);
    frame(-w * .31, .892, .492, w * .256, .472);
    vase(K, .044 * w, .656, .426, .105, 0xe4c89c);
  } else {
    // Stationery arranged in three rows on a stepped, sloping rack.
    K.box(0, 0, .57, w * .85, .63, .78, WOOD);
    for (let i = 0; i < 3; i++) {
      const y = .63 + i * .278, z = .31 + i * .177;
      K.box(0, y, z, w * .85, .043, .29, OAK);
      K.box(0, y, z + .12, w * .85, .28, .05, WOOD);
      for (let j = 0; j < 8; j++) {
        const x = .814 * w * ((j + .5) / 8 - .5), h = K.range(.156, .233);
        K.box(x, y + .04, z, w * .092, h, .052, K.pick(BOOKS), { rx: .17, faces: 'brlt' });
        if (K.rand() < .67) K.box(x, y + h * .69, z - .045, w * .052, .035, .004, 0xf6deba, { faces: 'b' });
      }
    }
  }
}

// Keep these interior batches separate from the city-wide masonry. The
// shop kits provide normals for baking a little directional light into
// their vertices, including the dark undersides of shelves.
function place(D, K, point, gain = 1) {
  for (let i = 0, j = 0; i < K.P.length; i += 3, j += 4) {
    const glow = K.X[j + 3], target = glow ? D.lit : D.room;
    const x = K.P[i], y = K.P[i + 1], z = K.P[i + 2];
    const falloff = 1 - .17 * Math.max(0, z - .95) - .24 * Math.max(0, 1.3 - y);
    const l = glow || gain * falloff * (.85 + .39 * K.N[i + 1] - .28 * K.N[i + 2] - .17 * K.N[i]);
    const shade = K.X[j + 2] === SLOT.floor ? .12 : 1;
    target.pos.push(...point(x, y, z));
    target.col.push(K.C[i] * l * shade, K.C[i + 1] * l * shade * .91, K.C[i + 2] * l * shade * .78);
  }
}

const OCHRE = [.88, .722, .485], BONE = [.905, .843, .72], BASE = [.56, .48, .375];
const FRAME = [.355, .284, .206], BLACK = [.129, .116, .10], GOLD = [.86, .645, .335];
const TRIM = [.62, .525, .385], CLEAR = [.75, .79, .8];
const TRADES = [
  ['barber', 'pottery', 'coffee', 'gifts', 'books', 'boutique', 'florist', 'prints',
    'tailor', 'antiques', 'pottery', 'gifts', 'boutique', 'books', 'florist', 'coffee'],
  ['antiques', 'boutique', 'prints', 'florist', 'gifts', 'pottery', 'tailor', 'books',
    'antiques', 'prints', 'florist', 'pottery', 'books', 'antiques', 'prints', 'tailor']
];

// Local coordinates run from Maynard towards State. Positive v is
// south. The window recesses all go into the ranges, never into the walk.
export function arcadeGallery(B, D, group, { L, PW, H, floorAt, bx, W3, arches, ridge, eave, spacing }) {
  const { panel, build } = panels(group);
  const count = Math.round(L / (2 * PW)), length = (L + 1) / count;
  // Share boundaries along the slope and keep the grout in the texture,
  // so there's nothing for the camera to see through between rows.
  for (let i = 0; i < count; i++) {
    const start = length * i - .5;
    const cross = [-PW, -1.71, -.57, .57, 1.71, PW];
    const spill = (s, j) => (.39 + .083 * Math.cos((i + s) * length * 1.36)) * [.55, 1.44, 1, 1, 1.44, .55][j];
    for (let k = 0; k < 10; k++) {
      const f = k / 10, g = (k + 1) / 10;
      const at = (s, v) => W3(start + length * s, floorAt(start + length * s, v), v);
      for (let j = 0; j < cross.length - 1; j++) {
        const v = cross[j], w = cross[j + 1];
        const insert = j === 2 && k === 4 && i % 4 === 1;
        const tile = [768 * (v + PW) / (PW * 2), 768 * (1 - g), 768 * (w - v) / (2 * PW), 768 / 10];
        panel(insert ? GLASS_BLOCKS : tile, at(f, v), at(f, w), at(g, w), at(g, v), [spill(f, j), spill(f, j + 1), spill(g, j + 1), spill(g, j)]);
      }
    }
  }

  function room(at, w, depth, kind, seed, centre, width) {
    const K = new Kit(seed);
    const wall = K.pick([0xe9cb99, 0xb3906c, 0xe6b57a, 0x96aba3, 0xcb9968]);
    panel(WALL, at(-w / 2, 0, depth), at(w / 2, 0, depth), at(w / 2, 2.83, depth), at(-w / 2, 2.83, depth),
      1.17, K.range(.66, 1.04));
    for (const s of [-1, 1]) K.plane(s * w / 2, 1.54, depth / 2, depth, 3.4, s < 0 ? 'E' : 'W', wall, { k: .56 });
    K.plane(0, .02, depth / 2, w, depth, 'U', 0x73503c);
    K.plane(0, 2.82, depth / 2, w, depth, 'D', 0xf8eedf);
    K.box(0, .86, depth - .087, w, .052, .18, OAK, { faces: 'fbt' });
    const wallArt = K.pick([-1, 1]);
    for (const s of [-1, 1]) {
      const x = s * w * .265;
      if (s === wallArt && !['barber', 'tailor', 'boutique', 'prints'].includes(kind)) {
        const hw = Math.min(.7, w * K.range(.119, .18)), hh = hw * .704, h = K.range(1.61, 1.99);
        const back = (u, v) => at(x + u, h + v, depth - .031);
        panel(K.pick(PRINTS), back(-hw, -hh), back(hw, -hh), back(hw, hh), back(-hw, hh), 1.05, .87);
      }
      const y = K.range(2.19, 2.44);
      K.cyl(x, y, .92, .011, 2.83 - y, IRON, { seg: 4, open: true });
      K.cyl(x, y - .03, .92, .156, .13, BRASS, { r2: .046, seg: 8 });
      K.sph(x, y - .067, .92, .091, 0xffedbc, { ws: 7, hs: 5, glow: 1.24 });
    }
    K.group(centre, 0, 0, () => merchandise(K, kind, width, depth > 2.5));
    place(D, K, at, .94 + .25 * K.rand());
  }

  // The longer frontages have a second, full-width window alongside their entrance bay.
  const sections = [[1.98, arches[0] - .46], [arches[0] + .46, arches[1] - .46], [arches[1] + .46, L - 1.98]];
  for (const sg of [-1, 1]) {
    const v = d => sg * (PW - d);
    const block = (a, b, bottom, top, z0, z1, col, m) => bx(a, b, bottom, top, v(z0), v(z1), col, m);
    const sheet = (tile, a, b, y0, y1, d, light, tone) => panel(tile, W3(a, y0, v(d)), W3(b, y0, v(d)),
      W3(b, y1, v(d)), W3(a, y1, v(d)), light, tone);
    const trades = TRADES[sg < 0 ? 0 : 1];
    let trade = 0;
    for (const [si, [s0, s1]] of sections.entries()) {
      const terra = si === 2, masonry = terra ? B.stone : B.brick, col = terra ? BONE : OCHRE;
      const bays = Math.round((s1 - s0) / 4.52), w = (s1 - s0) / bays;
      const top = H(3.72);
      block(s0 - .26, s1 + .26, top, H(eave), -.08, .007, col, masonry);
      for (const h of [3.77, 4.12, 7.49, 8.65]) {
        block(s0 - .27, s1 + .27, H(h), H(h + .09), 0, .164, terra ? BONE : OCHRE, masonry);
        block(s0 - .27, s1 + .27, H(h - .051), H(h), 0, .103, BASE);
      }
      for (let i = 0; i <= bays; i++) {
        const u = s0 + w * i, y = floorAt(u, v(0));
        block(u - .17, u + .17, y - .15, H(7.42), -.25, .15, col, masonry);
        block(u - .175, u + .175, y - .12, y + .157, 0, .18, BASE);
        if (terra) sheet(BLOCK, u - .16, u + .16, y + .16, H(3.59), .155, .19);
        for (const h of [3.56, 7.18]) {
          block(u - .234, u + .234, H(h), H(h + .15), 0, .24, BONE);
          block(u - .145, u + .145, H(h - .234), H(h), 0, .20, BASE);
          block(u - .097, u + .097, H(h - .28), H(h + .015), .193, .226, BONE);
        }
      }
      for (let i = 0; i < bays; i++) {
        const a = s0 + i * w + .158, b = a + w - .316, u = (a + b) / 2;
        const y = floorAt(u, v(0)), head = y + 2.68;
        const full = si === 1 && (i + sg + 3) % 4 === 1;
        const kind = trades[trade++ % trades.length];
        const left = (i + si + (sg > 0 ? 1 : 0)) % 2 === 0;
        const g0 = a + (!full && left ? 1.1 : .06), g1 = b - (!full && !left ? 1.1 : .06);
        const sill = kind === 'coffee' || kind === 'barber' ? .29 : .445;
        const trim = i % 3 === 1 ? BLACK : FRAME;
        // One sheet per pane: a closed box puts two reflections over
        // each other. The front is open apart from the glass itself.
        const glass = (a, b, lo, hi, d) => B.quad(D.see, W3(a, lo, v(d)), W3(b, lo, v(d)), W3(b, hi, v(d)), W3(a, hi, v(d)), CLEAR);
        room((x, dy, z) => W3(u + x, y + dy, v(.054 - z)), b - a, 2.88, kind, 200 + (sg + 2) * 97 + si * 15 + i,
          (g0 + g1) / 2 - u, Math.min(g1 - g0 - .12, 2.76));
        block(g0, g1, y - .15, y + sill, -.14, .122, col, masonry);
        block(g0, g1, y + sill - .012, y + sill + .07, -.22, .185, BONE, D.room);
        block(g0, g1, y + sill + .07, y + sill + .103, -.06, .092, trim, D.room);
        glass(g0, g1, y + sill + .102, head, .054);
        if (!full) {
          const t = left ? a + .055 : b - 1.045, knob = left ? t + .864 : t + .128;
          block(t, t + .99, y - .08, y + .05, -.2, .08, BASE);
          block(t, t + .99, y + .049, y + .295, -.136, -.069, trim, D.room);
          for (const e of [t, t + .92]) block(e, e + .07, y, y + 2.23, -.135, -.068, trim, D.room);
          block(t, t + .99, y + 2.19, y + 2.26, -.159, .092, trim, D.room);
          glass(t + .07, t + .92, y + .294, y + 2.19, -.114);
          glass(t, t + .99, y + 2.26, head, .049);
          for (const h of [.83, 1.19]) block(knob - .019, knob + .019, y + h, y + h + .04, -.123, -.004, GOLD, D.room);
          block(knob - .018, knob + .018, y + .825, y + 1.235, -.036, .012, GOLD, D.room);
        }
        for (const edge of full ? [a, b] : [a, left ? g0 : g1, b]) {
          block(edge - .045, edge + .045, y - .083, head, -.194, .102, trim, D.room);
          block(edge - .012, edge + .012, y, head, .10, .11, TRIM, D.room);
        }
        block(a, b, head - .018, head + .079, -.28, .13, trim, D.room);
        const over = Math.min(top - .08, head + .83);
        sheet(PRISM, a, b, head + .075, over, .037, .77, .81 + .09 * (i % 3));
        if ((i + si) % 3 === 0) sheet(LOUVRE, a, a + .86, head + .078, over, .054, .29);
        for (let j = 0; j <= 4; j++) {
          const seam = a + (b - a) * j / 4;
          block(seam - .017, seam + .017, head, over, .03, .081, trim, D.room);
        }
        block(a, b, over, over + .085, -.055, .125, trim, D.room);
        block(a, b, over + .078, top, -.105, .014, col, masonry);
        // Tall divided office windows. Small differences between the
        // drawn blinds break up the reflections under the skylight.
        const step = (b - a) / 4;
        for (let j = 0; j < 4; j++) {
          const edge = a + j * step;
          sheet(SASH, edge, edge + step, H(4.21), H(6.88), .031, j === (i % 4) ? .77 : .26, j % 2 ? .94 : 1);
          block(edge - .036, edge + .036, H(4.22), H(6.9), 0, .096, trim, D.room);
        }
        for (const h of [5.57, 6.27, 6.86]) block(a, b, H(h), H(h + .058), 0, .089, trim, D.room);
        block(a, b, H(6.91), H(7.02), 0, .164, BONE);
      }
    }
  }

  // A pair of opal globes hangs from each rafter and larger pendants
  // mark out the centre. Keep the light sources well above the camera.
  const lights = new Kit();
  function globe(u, v, height, radius, hanger) {
    lights.cyl(u, height, v, .013, hanger - height, IRON, { seg: 4, open: true });
    lights.cyl(u, height + radius * .85, v, radius * .49, .06, BRASS, { seg: 8, r2: radius * .24 });
    const seg = TIER.name === 'phone' ? 6 : radius > .16 ? 12 : 8;
    lights.sph(u, height, v, radius, 0xfff2d3, { glow: 1.38, ws: seg, hs: Math.floor(seg / 2) });
  }
  for (let i = 1; i * spacing < L - 1; i++) {
    const u = i * spacing;
    if (arches.some(a => Math.abs(u - a) < .64)) continue;
    for (const sg of [-1, 1]) globe(u, sg * 1.46, H(eave - .75), .139, H(eave + (ridge - eave) * (1 - 1.46 / PW)));
    if (i % 5 === 2) globe(u, 0, H(5.14), .257, H(ridge));
  }
  place(D, lights, W3);

  // The outside windows have shallow displays too, behind the same
  // sign bands and at the same coordinates as the surveyed storefronts.
  function endWindow(direction, v, y, top, w, kind) {
    const u = direction > 0 ? L : 0, glass = u + direction * .056;
    const at = (x, dy, z) => W3(glass - direction * z, y + dy, v + x);
    room(at, w, 1.59, kind, 48 + (v > 0 ? 8 : 0) + direction, 0, w * .77);
    B.quad(D.see, at(-w / 2, .5, 0), at(w / 2, .5, 0), at(w / 2, top - y, 0), at(-w / 2, top - y, 0), CLEAR);
    if (top > y + 2.8) panel(PRISM, at(-w / 2, 2.8, -.02), at(w / 2, 2.8, -.02),
      at(w / 2, top - y, -.02), at(-w / 2, top - y, -.02), .42);
  }
  return { endWindow, build };
}
