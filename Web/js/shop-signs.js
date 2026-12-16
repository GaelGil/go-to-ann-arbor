import * as THREE from 'three/webgpu';
import { attribute, smoothstep, texture, vec3, vec4 } from 'three/tsl';
import { GEO } from './city-geodata.js';
import { TIER } from './device-tier.js';
import { shopBays, shopOutlines } from './shop-types.js';
import { signSites } from './shop-mounts.js';
import { BLADE_ROWS, bladeSigns } from './shop-blades.js';
import { signStyle, letterShop } from './shop-lettering.js';

const CELL_W = 384, CELL_H = 60, COLS = 10, ROWS = 128; // an atlas up to 3840 x 7680: 1,280 signs

// Metal profiles grow out from the wall in the same frame as the
// letters. Only the exposed sides of each moulding need geometry.
function hardware(quad, p, normal, bay, mount, style, type, fine) {
  const width = mount.span || bay.width, pick = style.pick;
  const half = width * .5 - .036;
  const metal = style.gold || type === 'books' ? 0x94734b : 0x565554;
  const cap = mount.light ? 0x70675c : 0x302f2c;
  const up = [0, 1, 0], down = [0, -1, 0], front = normal(0, 0, 1);
  const strip = (span, b, h, depth, ink, start = -.012) => {
    const a = p(-span, b, depth), c = p(span, b, depth);
    const d = p(span, h, depth), e = p(-span, h, depth);
    const f = p(-span, b, start), g = p(span, b, start);
    const j = p(span, h, start), k = p(-span, h, start);
    quad([a, c, d, e], front, ink);
    quad([f, g, c, a], down, ink);
    quad([k, e, d, j], up, ink);
    quad([f, a, e, k], normal(-1, 0, 0), ink);
    quad([c, g, j, d], normal(1, 0, 0), ink);
  };
  strip(half, .361, .414, .103, cap);
  if (fine) strip(half + .006, .394, .42, .134, metal, .052);
  if (style.gold || type === 'books' || pick % 3 === 1) strip(half, -.43, -.393, .058, metal);
  if (!fine || bay.record.height < 4 || (pick >>> 3) % 3 !== 0 || width < 4.8) return;

  // A pair of shallow spun shades and warm reflectors over the shop.
  const count = width > 8 ? 3 : 2;
  for (let i = 0; i < count; i++) {
    const u = ((i + .5) / count - .5) * (width - .82);
    const arm = (offset, y, depth) => p(u + offset, y, depth);
    // The arm rises clear of the coping and turns down into the shade.
    const elbow = (d0, h0, d1, h1) => {
      const l = Math.hypot(d1 - d0, h1 - h0), y = (d1 - d0) / l, z = (h0 - h1) / l;
      const ring = (d, h) => [arm(-.019, h - .019, d), arm(.019, h - .019, d),
        arm(.019, h + .019, d), arm(-.019, h + .019, d)];
      const a = ring(d0, h0), b = ring(d1, h1);
      quad([a[0], a[1], b[1], b[0]], normal(0, -y, -z), cap);
      quad([a[3], b[3], b[2], a[2]], normal(0, y, z), cap);
      quad([b[1], a[1], a[2], b[2]], normal(1, 0, 0), cap);
      quad([a[0], b[0], b[3], a[3]], normal(-1, 0, 0), cap);
    };
    elbow(-.012, .509, .16, .583);
    elbow(.16, .583, .329, .583);
    elbow(.329, .583, .418, .48);
    const slope = (.15 - .057) * Math.cos(Math.PI / 8) / (.49 - .358);
    const radial = 1 / Math.hypot(1, slope);
    for (let k = 0; k < 8; k++) {
      const edge = (i, h, r) => arm(r * Math.cos(i * Math.PI / 4), h, .401 + r * Math.sin(i * Math.PI / 4));
      const rim = j => edge(j, .358, .15), lid = j => edge(j, .49, .057);
      const angle = (k + .5) * Math.PI / 4;
      quad([rim(k), lid(k), lid(k + 1), rim(k + 1)],
        normal(radial * Math.cos(angle), radial * slope, radial * Math.sin(angle)), cap);
      if (k % 2 === 0) {
        quad([p(u, .358, .401), rim(k), rim(k + 1), rim(k + 2)], down, 0xffe5bd, 1);
        quad([p(u, .49, .401), lid(k + 2), lid(k + 1), lid(k)], up, metal);
      }
    }
  }
}

function batch(label, art) {
  const pos = [], nrm = [], uv = [], rgb = [], light = [];
  const colors = new Map();
  function polygon(corners, n, color, power = 0, uvs) {
    let tint = colors.get(color);
    if (!tint) {
      const c = new THREE.Color(color);
      tint = [c.r, c.g, c.b].map(v => Math.round(v * 255));
      colors.set(color, tint);
    }
    const indices = corners.length === 3 ? [0, 1, 2] : [0, 1, 2, 0, 2, 3];
    for (const k of indices) {
      pos.push(...corners[k]);
      nrm.push(...n);
      rgb.push(...tint);
      light.push(Math.round(255 * power));
      if (uvs) uv.push(...uvs[k]);
    }
  }
  function mesh(mat) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    geo.setAttribute('color', new THREE.Uint8BufferAttribute(rgb, 3, true));
    geo.setAttribute('signLight', new THREE.Uint8BufferAttribute(light, 1, true));
    if (art) geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.computeBoundingSphere();
    const obj = new THREE.Mesh(geo, mat);
    obj.name = label;
    obj.castShadow = !art;
    obj.receiveShadow = true;
    return obj;
  }
  return { polygon, mesh };
}

// One byte per texel on phone and Xbox. Carry paint on the vertices
// and store just ink coverage, so a letter gets 160 x 25 samples per
// name instead of 82 x 13 for the same texture budget. Work eight
// rows at a time to avoid a second full-size copy on the CPU.
function letterAtlas(w, h, mask) {
  const k = mask ? 5 / 12 : TIER.name === 'full' ? 1 : .5;
  const width = Math.round(w * k), height = Math.round(h * k);
  const rows = mask ? Math.min(h, 8 * CELL_H) : h;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = Math.round(rows * k);
  const ctx = canvas.getContext('2d', { willReadFrequently: mask });
  ctx.scale(k, k);
  const bytes = mask && new Uint8Array(width * height);
  let top = 0;
  function flush() {
    const y = Math.round(top * k), count = Math.min(canvas.height, height - y);
    const rgba = ctx.getImageData(0, 0, width, count).data;
    // DataTexture's first scanline is the bottom of the texture.
    for (let row = 0; row < count; row++) {
      const dest = (height - y - 1 - row) * width;
      const src = row * width * 4 + 3;
      for (let i = 0; i < width; i++) bytes[dest + i] = rgba[src + i * 4];
    }
    ctx.clearRect(0, 0, w, rows);
    top += rows;
  }
  return {
    ctx,
    localY(y) {
      while (y >= top + rows) flush();
      return y - top;
    },
    finish() {
      if (!mask) {
        const tex = new THREE.CanvasTexture(canvas);
        tex.colorSpace = THREE.SRGBColorSpace;
        return tex;
      }
      flush();
      canvas.width = canvas.height = 0;
      const tex = new THREE.DataTexture(bytes, width, height, THREE.RedFormat);
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.needsUpdate = true;
      tex.onUpdate = t => { t.image.data = null; };
      return tex;
    }
  };
}

function applyLetters(face, mount, { span, uv, tint, style, type }, blades, back, bay) {
  const half = span / 2, h = mount.height / 2;
  const normal = (u, v, d) => [mount.nz * u + mount.nx * d, v, -mount.nx * u + mount.nz * d];
  const p = (u, v, d) => [mount.x + mount.nz * u + mount.nx * d, mount.y + v, mount.z - mount.nx * u + mount.nz * d];
  const layer = (depth, tint, power, offset = 0) =>
    face.polygon([p(-half, offset - h, depth), p(half, offset - h, depth),
      p(half, offset + h, depth), p(-half, offset + h, depth)], normal(0, 0, 1), tint, power, uv);

  if (mount.cloth) {
    layer(0, tint, .18);
    return;
  }
  // Cut-out letters, with the dark return and contact shade behind
  // the face. No rectangle obscures the material between characters.
  const depth = mount.loose ? .012 : .017;
  const raised = mount.fascia ? .057 : style.gold ? .031 : .044;
  if (blades) {
    layer(depth, 0x302b29, 0, -.023);
    layer(depth + raised * .39, 0x62605e, 0, -.005);
    if (TIER.name === 'full') layer(depth + raised * .72, 0x8e8172, 0);
  }
  layer(depth + raised, tint, mount.tenant ? .1 : style.neon ? .85 : mount.fascia ? .76 : style.gold ? .33 : .5);
  if (mount.wall && !mount.low) {
    const surface = mount.shared ? (u, v, d) => [bay.x + mount.nz * u + mount.nx * d, mount.y + v,
      bay.z - mount.nx * u + mount.nz * d] : p;
    hardware(back.polygon, surface, normal, bay, mount, style, type, blades);
  }
}

// The main atlas outlives individual residential squares. Keep only
// those few cells' coordinates and ink styles. A square owns the same
// small mesh for as long as it owns the roof and entrance under it.
function homeLetters(homes, material, blades) {
  return (made) => {
    const previous = made.getObjectByName('HouseLetters');
    if (previous?.material === material) return;
    if (previous) { // live reload with a new atlas
      previous.removeFromParent();
      previous.geometry.dispose();
      previous.dispatchEvent({ type: 'dispose' });
    }
    const face = batch('HouseLetters', true);
    let used = false;
    for (const site of made.userData.shopMounts) {
      const art = homes.get(site.i);
      if (!art) continue;
      const mount = { ...art.mount, ...site };
      const span = art.span * Math.min(1, site.height / art.mount.height);
      applyLetters(face, mount, { ...art, span: Math.min(site.width, span) }, blades);
      used = true;
    }
    if (!used) return;
    const mesh = face.mesh(material);
    mesh.userData.streamed = true;
    mesh.userData.terrain = 'set';
    mesh.userData.cullDistance = 200;
    made.add(mesh);
    mesh.updateMatrixWorld(true);
  };
}

function buildShopSigns(group, glow, bands = []) {
  group.name = 'ShopSigns';
  const { names = [], list = [] } = GEO.signs || {};
  const count = Math.min(list.length / 7, COLS * ROWS);
  if (!count) return { count: 0 };

  const mask = TIER.name === 'phone';
  const blades = TIER.name === 'full' || TIER.name === 'light';
  const W = CELL_W * COLS, H = CELL_H * Math.ceil(count / COLS) + (blades ? BLADE_ROWS : 0);
  const atlas = letterAtlas(W, H, mask), { ctx } = atlas;

  const face = batch('ShopSignFaces', true), back = batch('ShopSignBoards', false);
  const bays = shopBays(), sites = signSites({ names, list }, count, bays, bands);
  const hang = blades && bladeSigns(ctx, W, H, bays, shopOutlines(), {
    quad: (corners, n) => back.polygon(corners, n, 0x1c1d1f),
    face: (corners, n, uv) => face.polygon(corners, n, 0xffffff, .42, uv)
  });
  const homes = new Map();
  let onAwnings = 0;
  for (const { i, name, label, type, cuisine, cat, bay, ground, mount } of sites) {
    const style = signStyle(name, type, cuisine, cat);
    if (hang && mount.wall && !mount.span && !mount.shared)
      hang(i, type, cuisine, style.pick, ground, style.board, style.enamelInk, style.neon);

    const cx = (i % COLS) * CELL_W, cy = Math.floor(i / COLS) * CELL_H;
    const cell = { x: cx, y: atlas.localY(cy), w: CELL_W, h: CELL_H };
    const { span, ink } = letterShop(ctx, cell, label || name, type, style, mount);
    const tint = mask ? ink : 0xffffff;
    const u0 = cx / W, u1 = (cx + CELL_W) / W, v0 = 1 - (cy + CELL_H) / H, v1 = 1 - cy / H;
    const uv = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
    const art = { span, uv, tint, style, type };
    if (mount.cloth) onAwnings++;
    if (mount.home) homes.set(i, { ...art, mount });
    else applyLetters(face, mount, art, blades, back, bay);
  }

  const tex = atlas.finish();
  tex.anisotropy = 8;
  tex.generateMipmaps = true;
  const faceMat = new THREE.MeshStandardNodeMaterial({ map: tex, vertexColors: true, roughness: .46,
    alphaToCoverage: TIER.antialias, alphaTest: TIER.antialias ? .16 : mask ? .375 : .29 });
  const backMat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: .44, metalness: .38 });
  const tint = attribute('color', 'vec3'), light = attribute('signLight', 'float');
  // Transparent texels carry black in the smaller mip levels. Recover
  // the ink before lighting so fine strokes don't acquire a gray rim.
  const sample = texture(tex);
  const ink = mask ? vec3(1) : sample.rgb.div(sample.a.max(.53).sqrt()).min(1);
  faceMat.colorNode = vec4(ink, mask ? sample.r : sample.a);
  const paint = ink.mul(tint);
  const night = glow ? glow.mul(.96).add(.08) : .18;
  // Coloured acrylic on a pale canopy has to read by reflected light
  // at noon and by transmitted light at night. Preserve the hue as the
  // light comes on. Cloth, bronze and unlit returns stay subdued.
  const dusk = glow ? smoothstep(.35, 1.3, glow) : 0;
  const peak = paint.r.max(paint.g).max(paint.b).max(.045);
  const transmitted = paint.div(peak).mul(.52).mul(dusk);
  faceMat.emissiveNode = paint.mul(night).mul(.57).add(transmitted).mul(light);
  backMat.emissiveNode = tint.mul(light).mul(night).mul(1.75);
  group.add(back.mesh(backMat), face.mesh(faceMat));
  group.userData.terrain = 'set';
  console.info(`[shop signs] ${sites.length} storefront signs, ${onAwnings} lettered on their awning's valance`);
  return { count: sites.length, attachHomes: homeLetters(homes, faceMat, blades) };
}

export { buildShopSigns };
