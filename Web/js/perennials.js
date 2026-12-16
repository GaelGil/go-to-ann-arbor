// Small perennials for close street views. Curved, cupped leaves,
// recurved petals and seed heads are all two-sided geometry. Ribs and
// smaller veins are filtered together in one mipmapped sheet.
import * as THREE from 'three/webgpu';

const circle = Math.PI * 2;

export function veins(width = 128, height = 256) {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0, i = 0; y < height; y++) {
    const t = (y + .5) / height;
    for (let x = 0; x < width; x++, i += 4) {
      const d = Math.abs(2 * (x + .5) / width - 1);
      const rib = d * (7 + 1.94 * t) - 1.38 * t;
      const r = Math.cos(circle * rib);
      const vein = Math.exp(-Math.abs(rib - Math.round(rib)) * 25);
      const fine = Math.sin(231 * t - 37 * d) * Math.sin(11 * rib);
      const mid = Math.max(0, 1 - d * 30);
      const rim = Math.max(0, Math.min(1, (d - .89 - Math.sin(27 * t) * .017) * 33));
      const light = 120 + 14 * r + 36 * vein + 4 * fine + 64 * mid;
      data[i] = Math.min(255, light + 102 * rim);
      data[i + 1] = Math.min(255, light + 57 * rim);
      data[i + 2] = Math.min(255, light + 36 * rim);
      data[i + 3] = 255;
    }
  }
  const map = new THREE.DataTexture(data, width, height);
  map.name = 'LeafVeins';
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipMapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

export function perennial(kind, fine = true) {
  const pos = [], paint = [], tex = [], index = [];
  let seed = 7891;
  const rand = () => ((seed = Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
  const ink = new THREE.Color();
  const point = (x, y, z, color, gain, bloom = 0, u = 0, v = 0) => {
    pos.push(x, y, z);
    ink.setHex(color);
    paint.push(ink.r * gain, ink.g * gain, ink.b * gain, bloom);
    tex.push(u, v);
  };
  function strip(rows, columns, emit, closed = false) {
    for (let j = 0; j <= rows; j++) {
      const first = pos.length / 3;
      for (let k = 0; k < columns; k++) {
        emit(j / rows, k, j);
        if (!j || (!closed && k === columns - 1)) continue;
        const a = first + k, b = first + (k + 1) % columns;
        index.push(a - columns, a, b - columns, b - columns, a, b);
      }
    }
  }

  // Root and bearing in the soil plane. The heel of a broad blade
  // is nearly vertical. The midrib carries its tip out over the mulch.
  function leaf(a, x, y, z, extent, lift, droop, wide, color, showRibs = false) {
    const cs = Math.cos(a), sn = Math.sin(a), skew = rand() * .84 - .42;
    const tone = .62 + .56 * rand(), twist = (rand() - .5) * 1.65;
    const cols = showRibs ? (fine ? 7 : 3) : fine ? 3 : 2;
    strip(showRibs ? (fine ? 9 : 5) : fine ? 4 : 3, cols, (t, k) => {
      const s = k * 2 / (cols - 1) - 1;
      const fold = Math.sin(Math.PI * t);
      const width = wide * (.018 + (showRibs ? Math.max(.04, Math.sin(Math.PI * Math.pow(t, 1.47))) ** .71 : .89 - t * .87 + .25 * fold));
      const angle = twist * t + (showRibs ? Math.sin(t * 5.1) * .17 : 0);
      const beyond = extent * t * (.56 + .44 * t) - width * s * s * .19;
      const across = skew * extent * t * t * .48 + s * width * Math.cos(angle);
      const h = lift * Math.sin(t * 1.74) - droop * t ** 3 + s * width * Math.sin(angle)
        + width * Math.abs(s) * (.24 + Math.sin(24 * t + s) * .102);
      const gain = tone * (.2 + .78 * Math.min(1, 1.42 * t)) * (.88 + .17 * Math.abs(s));
      point(x + sn * beyond + cs * across, y + h, z + cs * beyond - sn * across,
        color, gain, showRibs ? 2 : 0, (s + 1) / 2, t);
    });
  }

  // A stalk and its leaf joints share the same bend.
  function stem(a, r, height, color, thick = .004) {
    const sn = Math.sin(a), cs = Math.cos(a);
    const at = t => [sn * t * r, t * height - .033, cs * t * r];
    strip(1, 3, (t, k) => {
      const [x, y, z] = at(t), u = k * circle / 3;
      point(x + Math.sin(u) * thick, y, z + Math.cos(u) * thick, color, .46 + .53 * t);
    }, true);
    return at;
  }

  // A tilted disk in the head's own frame. Each ray curves back and
  // narrows where it joins the cone. The brown seed head survives frost.
  function daisy(at, a, radius, dry) {
    const [x, y, z] = at(1), cs = Math.cos(a), sn = Math.sin(a);
    const tilt = .33 + rand() * 1.06, ct = Math.cos(tilt), st = Math.sin(tilt);
    function head(u, v, h, color, light, flower) {
      point(x + u * cs + sn * (h * st + v * ct), y + h * ct - v * st,
        z - u * sn + cs * (h * st + v * ct), color, light, flower);
    }
    strip(2, fine ? 8 : 6, (t, k) => {
      const b = circle * k / (fine ? 8 : 6), r = radius * (.31 - .29 * t * t);
      head(r * Math.sin(b), r * Math.cos(b), t * radius * .42, dry ? 0x865432 : 0x633817, .63 + t, 0);
    }, true);
    if (dry) return;
    const petals = fine ? 11 : 7;
    for (let p = 0; p < petals; p++) {
      const b = (p + .17 * rand()) * circle / petals, length = radius * (.87 + .22 * rand());
      const curl = .13 + .26 * rand(), tone = .8 + .42 * rand();
      strip(fine ? 2 : 1, 2, (t, side) => {
        const r = length * (.22 + t * .78), d = (side - .5) * radius * (.29 + .14 * Math.sin(Math.PI * t));
        head(Math.sin(b) * r + Math.cos(b) * d, Math.cos(b) * r - Math.sin(b) * d,
          length * (.04 + .08 * Math.sin(Math.PI * t) - curl * t * t), 0xffffff, tone * (.58 + t * .75), 1);
      });
    }
  }

  // Tiny hooded florets, staggered on alternate sides of the stem.
  // The upper buds are shorter and closer together than the open lips.
  function spire(at, a) {
    const n = fine ? 36 : 13;
    for (let j = 0; j < n; j++) {
      const t = j / n, b = a + 2.4 * j + rand() * .31;
      const [x, y, z] = at(.62 + .395 * t);
      const sn = Math.sin(b), cs = Math.cos(b);
      const r = (.8 + rand() * .35) * (.032 - t * .021) * (fine ? 1 : 1.16);
      const light = .64 + .64 * rand() + t * .36;
      const base = pos.length / 3;
      const bloom = (s, h, d, ink) => point(x + r * (d * sn + s * cs), y + r * h,
        z + r * (d * cs - s * sn), 0xffffff, ink * light, 1);
      bloom(0, 0, 0, .21);
      bloom(-.33, .14, .6, .74);
      bloom(.33, .14, .6, .63);
      bloom(0, .72, .47, 1.06);
      if (!fine) {
        index.push(base, base + 1, base + 3, base, base + 3, base + 2);
        continue;
      }
      bloom(-.24, .35, .99, 1.35);
      bloom(.24, .35, .99, 1.21);
      for (const i of [0, 1, 2, 0, 3, 1, 0, 2, 3, 1, 4, 2, 2, 4, 5]) index.push(base + i);
    }
  }

  // A thin rachis with a halo of awns rather than a solid pointed head.
  function oats(at, a) {
    strip(fine ? 4 : 2, 3, (t, j) => {
      const [x, y, z] = at(1 + .258 * t);
      const u = j * circle / 3, r = .007 * (.14 + Math.sin(t * Math.PI));
      point(x + Math.cos(u) * r, y, z + Math.sin(u) * r, 0xb38a51, .62 + t * .69);
    }, true);
    const strands = fine ? 31 : 9;
    for (let j = 0; j < strands; j++) {
      const t = j / strands, b = a + j * 2.4;
      const [x, y, z] = at(1 + .226 * t);
      const l = .022 + .018 * rand();
      const sn = Math.sin(b), cs = Math.cos(b), d = .008 + .014 * (1 - t) * rand();
      const k = pos.length / 3;
      point(x - .005 * cs, y, z + .005 * sn, 0xb89c6b, .58);
      point(x + .005 * cs, y, z - .005 * sn, 0xbea478, .76);
      point(x + d * sn, y + l, z + d * cs, 0xe1ce9f, .96 + rand() * .36);
      index.push(k, k + 1, k + 2);
    }
  }

  if (kind === 'Hostas') {
    for (let k = 0; k < 13; k++) {
      const a = k * 2.4 + rand() * .56, u = k / 13;
      leaf(a, .027 * Math.sin(a), -.046, .027 * Math.cos(a), .28 - .15 * u + .056 * rand(), .232 + .22 * u + .047 * rand(),
        .136 - .082 * u, .103 - .031 * u, k % 3 ? 0x456729 : 0x58843f, true);
    }
  } else if (kind === 'Stubble') {
    // Cut leaf stalks and the last curled, papery leaves at soil level.
    for (let k = 0; k < (fine ? 16 : 10); k++) {
      const a = k * 2.4, r = .022 + rand() * .066;
      const h = .06 + .077 * rand(), w = .007 + .011 * rand();
      const straw = k % 3 ? 0x98724b : 0xbc9059;
      if (k % 2) stem(a, r, h, straw, w * .52);
      else leaf(a, Math.sin(a) * r, -.021, Math.cos(a) * r, .065 + .094 * rand(),
        h, h * .79, w * 1.78, straw);
    }
  } else if (kind === 'Grasses') {
    for (let i = 0; i < (fine ? 40 : 26); i++) {
      const a = i * 2.4, spread = rand(), r = .03 + rand() * .072;
      leaf(a, Math.sin(a) * r, -.044, Math.cos(a) * r, .102 + .163 * spread,
        .38 + .2 * rand() - .108 * spread, .073 + .146 * spread, .01 + .011 * rand(), i % 4 ? 0x86943d : 0xaa9848);
    }
    for (let k = 0; k < 7; k++) {
      seed = 8281 + 99893 * k;
      const a = k * 2.4, l = .075 + .17 * rand();
      const at = stem(a, l, .52 + .23 * rand(), 0xb3a053, .0023);
      oats(at, a);
    }
  } else {
    const dry = kind === 'SeedHeads', spike = kind === 'Salvia';
    const green = spike ? 0x567239 : 0x5d773a;
    const count = spike ? 7 : 9;
    if (!dry) for (let j = 0; j < (fine ? 18 : 8); j++) {
      const a = j * 2.4;
      leaf(a, Math.sin(a) * .025, -.032, .025 * Math.cos(a), .14 + rand() * .093,
        .147 + .098 * rand(), .066, .031 + .019 * rand(), j % 4 ? green : 0x809249);
    }
    for (let i = 0; i < count; i++) {
      // Keep stalk heights and bearings when changing resolution.
      seed = 54368 + 47543 * i;
      const a = i * 2.4 + rand() * .54;
      const at = stem(a, .058 + .132 * rand(), .378 + .32 * rand(), dry ? 0x92613c : green, .0032);
      if (!dry) {
        leaf(a, 0, -.03, 0, .135 + rand() * .07, .17 + .102 * rand(), .065, .045, green);
        const countLeaves = fine ? 3 : 1;
        for (let k = 0; k < countLeaves; k++) {
          const t = .21 + k * .49 / countLeaves;
          leaf(a + 2.4 * k, ...at(t), .111 - t * .055, .122 - t * .045, .024, .036 - t * .02, green);
        }
      }
      if (spike) spire(at, a);
      else daisy(at, a, .036 + .021 * rand(), dry);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('plantInk', new THREE.Float32BufferAttribute(paint, 4));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(tex, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  // Give the lower side a little sky fill, especially where fine blades
  // converge to just a few pixels.
  const normal = g.attributes.normal;
  const n = new THREE.Vector3();
  for (let i = 0; i < normal.count; i++) {
    n.fromBufferAttribute(normal, i);
    n.y = Math.abs(n.y) * .79 + .21;
    n.normalize();
    normal.setXYZ(i, n.x, n.y, n.z);
  }
  return g;
}
