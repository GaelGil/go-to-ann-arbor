import * as THREE from 'three/webgpu';
import { groundHeight } from './terrain.js';
import { phoneCanvas, uploadOnce, TIER } from './device-tier.js';
import { pieces, crossings, posts, inset, taper, ramp, GAP } from './street-plan.js';

const lean = TIER.name === 'phone';

// One repeating atlas, top to bottom: scored concrete, rough stone,
// iron-red brick and the truncated domes at the sides of a cut-through.
function pavingMap() {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const ctx = c.getContext('2d');
  let seed = 8517;
  const rand = () => (seed = Math.imul(1664525, seed) + 1013904223 >>> 0) / 4294967296;
  ctx.fillStyle = '#d1cabe'; ctx.fillRect(0, 0, 512, 128);
  for (let x = 0; x < 512; x += 256) {
    ctx.fillStyle = '#79756f'; ctx.fillRect(x, 0, 2, 128);
    ctx.fillStyle = '#e4ddce'; ctx.fillRect(x + 2, 0, 2, 128);
  }
  ctx.fillStyle = '#705e4c'; ctx.fillRect(0, 128, 512, 128);
  for (let i = 0; i < 900; i++) {
    const x = rand() * 512, y = 131 + rand() * 122;
    const v = Math.floor(88 + rand() * 86), r = 2 + rand() * 6;
    ctx.fillStyle = 'rgb(' + v + ',' + (v - 9) + ',' + (v - 17) + ')';
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }
  ctx.fillStyle = '#68554a'; ctx.fillRect(0, 256, 512, 128);
  for (let i = 0; i < 8; i++) {
    for (let x = -(i % 2) * 16; x < 512; x += 32) {
      ctx.fillStyle = ['#a05c44', '#98513b', '#a96750', '#8e5545'][rand() * 4 | 0];
      ctx.fillRect(x + 1, i * 16 + 257, 31, 15);
    }
  }
  ctx.fillStyle = '#b16042'; ctx.fillRect(0, 384, 512, 128);
  for (let y = 390; y < 512; y += 12) for (let x = 5; x < 512; x += 10) {
    ctx.fillStyle = '#723d29'; ctx.beginPath(); ctx.arc(x, y, 3.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#dc8b5b'; ctx.beginPath(); ctx.arc(x - .9, y - 1.2, 2.4, 0, Math.PI * 2); ctx.fill();
  }
  for (let i = 0; i < 18500; i++) {
    ctx.fillStyle = i & 1 ? 'rgba(45,32,28,.16)' : 'rgba(243,239,222,.19)';
    ctx.fillRect(rand() * 512, rand() * 512, 1 + rand() * 2, 1 + rand());
  }
  const map = uploadOnce(new THREE.CanvasTexture(phoneCanvas(c)));
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.anisotropy = lean ? 1 : 4;
  return map;
}

// Positions use a local longitudinal and lateral frame. Subsequent rings
// share their corner angles so the small bevel can follow the whole nose.
function buildStreetEdges(group, flexible) {
  for (const [x, z, h] of posts) flexible.push(x, groundHeight(x, z) + h, z);
  const tiles = new Map();
  const tile = (p) => {
    const key = Math.floor(p.x / 480) * 100003 + Math.floor(p.z / 480);
    if (!tiles.has(key)) tiles.set(key, { pos: [], uv: [], col: [], idx: [] });
    return tiles.get(key);
  };
  const white = [.69, .70, .71], shade = [.43, .41, .39], dark = [.14, .14, .145];
  const curb = [.80, .82, .84], grass = [.23, .33, .102], rubber = [.044, .043, .047];
  const put = (p, s, d, h, band, t, color, u = s / 3.2 + .11) => {
    const x = p.x + s * p.dx - d * p.dz, z = p.z + s * p.dz + d * p.dx;
    const o = tile(p), i = o.pos.length / 3;
    o.pos.push(x, groundHeight(x, z) + h, z);
    o.uv.push(u, 1 - (band + .05 + .90 * t) / 4);
    o.col.push(...color);
    return i;
  };
  const quad = (p, a, b, c, d) => tile(p).idx.push(a, b, c, a, c, d);
  const ribbon = (p, a, b) => {
    for (let i = 0; i < a.length; i++) {
      const j = (i + 1) % a.length;
      quad(p, a[i], b[i], b[j], a[j]);
    }
  };
  function run(p) {
    const { start, end, w, r0, r1, height, mount, fill } = p;
    const step = lean ? 2 : 4, n = Math.max(1, Math.ceil((end - start - r0 - r1) / 1.9));
    const ring = (inset, h, row, color, cap = false) => {
      const left = [], right = [];
      const station = (s, d) => {
        const a = put(p, s, -d, h, row, .5 - .5 * d / w, color);
        const b = put(p, s, d, h, row, .5 + .5 * d / w, color);
        if (cap && left.length) quad(p, left.at(-1), right.at(-1), b, a);
        left.push(a); right.push(b);
      };
      const tip = (r, x, dir, k) => {
        const t = k / step * Math.PI * .5, rad = Math.max(.01, r - inset);
        station(x + dir * (inset + rad * (1 - Math.cos(t))), w - inset - rad * (1 - Math.sin(t)));
      };
      for (let i = 0; i <= step; i++) tip(r0, start, 1, i);
      for (let i = 1; i < n; i++) station(start + r0 + (end - r1 - start - r0) * i / n, w - inset);
      for (let i = step; i >= 0; i--) tip(r1, end, -1, i);
      return left.concat(right.reverse());
    };
    const lip = Math.min(mount ? .155 : .045, w * .4);
    const trim = Math.min(lip + .14, w * .68, (end - start) * .26);
    const low = ring(0, -.018, 0, dark);
    const edge = ring(lip * .75, height - .02, 0, fill === 'Y' ? rubber : shade);
    const top = ring(lip, height, 0, fill === 'Y' ? rubber : curb);
    const inside = ring(trim, height, 0, fill === 'Y' ? rubber : white);
    ribbon(p, low, edge);
    ribbon(p, edge, top);
    ribbon(p, top, inside);
    const band = fill === 'B' ? 2 : fill === 'P' || fill === 'Y' ? 0 : 1;
    const center = ring(trim + .024, height - .018, band, fill === 'G' ? grass : fill === 'Y' ? rubber : shade, true);
    ribbon(p, inside, center);
    if (fill === 'Y') {
      const stripe = [1, .62, .08];
      const corner = (s, d) => put(p, s, d, height + .003, 0, .5, stripe, .7);
      for (let s = start + .4; s < end - .37; s += .83) {
        quad(p, corner(s, -.155), corner(s + .11, .155), corner(s + .34, .155), corner(s + .23, -.155));
      }
    }
  }
  // Rounded return with a sloped walk and a scored border around the bed.
  function extension(p) {
    const { start, end, w, lead, tail } = p;
    const stations = [start, start + .36 * lead, start + .7 * lead, start + lead,
      end - tail, end - .7 * tail, end - .36 * tail, end];
    if (p.ramp) stations.push(-1.72, -1.01, 1.01, 1.72);
    for (let s = start + 1.8; s < end - 1; s += 1.8) if (!p.ramp || Math.abs(s) > 1.93) stations.push(s);
    stations.sort((a, b) => a - b);
    for (let i = stations.length - 1; i > 0; i--) if (stations[i] - stations[i - 1] < .01) stations.splice(i, 1);
    const crossSection = (s, fill) => {
      const h = ramp(p, s), top = .17 - h * .148, scale = taper(p, s);
      const face = -.075 + (w + .075) * scale, lip = face - .05, inner = Math.max(-.138, lip - Math.max(.003, .155 * scale));
      const band = fill ? 1 : 0;
      const shoulder = .17 - h * .148 * Math.max(0, inner / w);
      const slab = fill ? grass : white;
      return [
        put(p, s, -.16, .17, band, .05, slab),
        put(p, s, inner, shoulder, band, .88, slab),
        put(p, s, inner + .012 * Math.max(.09, scale), shoulder + .003, 0, .7, curb),
        put(p, s, lip, top + .003, 0, .84, curb),
        put(p, s, face, top - .018, 0, .88, shade),
        put(p, s, face + .016, -.014, 0, .9, dark)
      ];
    };
    for (let i = 1; i < stations.length; i++) {
      const a = stations[i - 1], b = stations[i], mid = (a + b) / 2;
      const fill = p.fill === 'G' && (!p.ramp || Math.abs(mid) > 1.72);
      const aa = crossSection(a, fill), bb = crossSection(b, fill);
      for (let j = 0; j + 1 < aa.length; j++) quad(p, aa[j], aa[j + 1], bb[j + 1], bb[j]);
    }
    if (p.ramp) {
      const depth = Math.min(.55, w * .47);
      const at = (s, t) => {
        const d = w - .255 - (1 - t) * depth;
        return put(p, s, d, .182 - .148 * d / w, 3, t, white, s / 2.8);
      };
      quad(p, at(-.92, 0), at(-.92, 1), at(.92, 1), at(.92, 0));
    }
  }

  // Sparse, knee-low groundcover. Root and tip colours share the curb atlas.
  function bed(p) {
    if (lean || p.fill !== 'G' || p.w < .51) return;
    let seed = Math.floor(p.x * 3107 + p.z * 19);
    const random = () => (seed = Math.imul(1664525, seed) + 1013904223 >>> 0) / 4294967296;
    const root = [.05, .11, .025], tip = [.3, .48, .14];
    const n = Math.floor((p.end - p.start) * Math.min(1.6, p.w) * .76);
    for (let i = 0; i < n; i++) {
      const s = p.start + random() * (p.end - p.start);
      const d = p.bulb ? p.w * (.12 + random() * .61) : (random() - .5) * p.w;
      if (p.bulb && (ramp(p, s) || (p.ramp && Math.abs(s) < 1.95))) continue;
      if (inset(p, p.x + s * p.dx - d * p.dz, p.z + s * p.dz + d * p.dx) < .38) continue;
      const h = p.height - .024, size = .16 + .23 * random();
      for (let j = 0; j < 11; j++) {
        const a = j * 2.4 + random() * .18, spread = size * (.3 + .55 * random());
        const u = Math.cos(a), v = Math.sin(a), w = .025 + random() * .025;
        const k = put(p, s + v * w, d - u * w, h, 0, .3, root);
        const l = put(p, s - v * w, d + u * w, h, 0, .3, root);
        const m = put(p, s + spread * u, d + spread * v, h + size * (.66 + random() * .44), 0, .4, tip);
        tile(p).idx.push(k, l, m);
      }
    }
  }
  for (const p of pieces) {
    if (!p.height) continue;
    if (p.bulb) extension(p);
    else run(p);
    bed(p);
  }
  for (const p of crossings) {
    if (p.width < .75) continue;
    // Detectable warning panels are flush. No lip across the pedestrian path.
    const half = p.width * .5, depth = Math.min(.56, half * .77);
    const slab = (s, d) => put(p, s, d, .014, 0, .5 + .85 * d / p.width, shade);
    quad(p, slab(-GAP, -half), slab(-GAP, half), slab(GAP, half), slab(GAP, -half));
    if (!p.lo) continue;
    for (const d of [-half, half - depth]) {
      const pad = (s, t) => put(p, s, d + t * depth, .018, 3, t, white, s / 2.8);
      quad(p, pad(-1.22, 0), pad(-1.22, 1), pad(1.22, 1), pad(1.22, 0));
    }
  }
  const mat = new THREE.MeshStandardNodeMaterial({ map: pavingMap(), vertexColors: true, roughness: .92 });
  for (const t of tiles.values()) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(t.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(t.col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(t.uv, 2));
    g.setIndex(t.idx);
    g.computeVertexNormals();
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, mat);
    mesh.name = 'StreetRefuges';
    mesh.userData.cullDistance = lean ? 155 : 330;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
}

export { buildStreetEdges };
