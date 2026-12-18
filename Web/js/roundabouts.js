import * as THREE from 'three/webgpu';
import { texture, uv, mix, smoothstep, float, vec3, uniform } from 'three/tsl';
import { log } from '../lamp-game.js';
import { groundHeight } from './terrain.js';
import { ROUNDABOUTS } from './roundabout-data.js';
import { cityUniforms, createParkLawnMaterial } from './tsl-materials.js';
import { MOBILE, phoneCanvas, uploadOnce } from './device-tier.js';

// Lamp: Ann Arbor's roundabouts (roundabout-data.js, from OpenStreetMap's rings: Earhart Rd's three, Geddes Rd's,
// N Maple's, Nixon's...). Each gets its central island: a raised, curbed disc of lawn inside a truck apron of red
// pavers a few centimetres over the road, which a bus or a truck may run its back wheels over, the island itself solid,
// unless it's hit hard: then it's a jump.
// road-network.js sends the traffic round it (counterclockwise, keeping right). Four draws for all of them: the
// apron's brick, the curb's granite, the lawn (the city's own, green in summer and straw in winter) and, on the
// bigger islands, a few low drifts of ornamental grass in their mulch beds.

// the island's lawn: a dome from its curb's top (24 cm) to 84 cm in the middle, driven up and flown off when taken fast
const DOME = 0.6;
const lawnAt = (d, curb) => { const R = curb - 0.18, t = Math.min(1, d / R); return 0.24 + DOME * (1 - t * t); };

// the island a point is on ({ x, z, curb }), or null
function islandAt(x, z) {
  for (let i = 0; i < ROUNDABOUTS.length; i += 3) {
    const dx = x - ROUNDABOUTS[i], dz = z - ROUNDABOUTS[i + 1];
    if (Math.abs(dx) > 16 || Math.abs(dz) > 16) continue;
    const { curb } = islandOf(ROUNDABOUTS[i + 2]);
    if (dx * dx + dz * dz < curb * curb) return { x: ROUNDABOUTS[i], z: ROUNDABOUTS[i + 1], curb };
  }
  return null;
}

// the top of an island's lawn at a point, or -Infinity off every island: the ground for a car driven onto one
// (controllers.js getGroundHeight)
function islandTop(x, z) {
  const o = islandAt(x, z);
  return o ? groundHeight(x, z) + lawnAt(Math.hypot(x - o.x, z - o.z), o.curb) : -Infinity;
}

// the island's outer edge (the apron's) from the ring's nearest centre-line radius, and its curb's
const islandOf = (r) => {
  const apron = Math.max(2.2, r - 2.6);
  return { apron, curb: Math.max(1.2, apron - 1.6) };
};

// a small seeded random, so every island is laid the same each time
const seeded = (seed) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

// Lamp: one course of the apron's pavers (10 by 20 cm, laid long way round), eight bricks long: red-brown clay with a little variety, a cut joint of
// grey sand between them, each brick's edges bevelled (the side the light comes from catching, the other shaded) and
// its face flecked and a little worn
const BRICKS = 8;
function paverTexture() {
  const W = 1024, H = 64, c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = '#6f675d'; // the sand in the joints
  g.fillRect(0, 0, W, H);
  const rnd = seeded(97);
  const bw = W / BRICKS, J = 5, B = 7; // joint and bevel, px
  for (let k = 0; k < BRICKS; k++) {
    const x = k * bw + J / 2, y = J / 2, w = bw - J, h = H - J;
    const r = rnd();
    const base = r < 0.12 ? [88, 52, 42] : r < 0.22 ? [132, 86, 66] : [106 + rnd() * 18, 62 + rnd() * 10, 48 + rnd() * 8];
    const css = (k2, a = 1) => `rgba(${base.map((v) => Math.round(Math.min(255, v * k2))).join(',')},${a})`;
    g.fillStyle = css(1);
    g.beginPath();
    g.roundRect(x, y, w, h, 4);
    g.fill();
    // the bevel: lit along the top and left, shaded along the bottom and right
    g.fillStyle = css(1.22);
    g.fillRect(x + 3, y + 1, w - 6, B * 0.6);
    g.fillRect(x + 1, y + 3, B * 0.6, h - 6);
    g.fillStyle = css(0.68);
    g.fillRect(x + 3, y + h - B * 0.7, w - 6, B * 0.7 - 1);
    g.fillRect(x + w - B * 0.7, y + 3, B * 0.7 - 1, h - 6);
    // the face: flecks of darker and lighter clay, and a worn, paler middle
    for (let i = 0; i < 70; i++) {
      g.fillStyle = rnd() < 0.5 ? css(0.8, 0.5) : css(1.15, 0.45);
      g.fillRect(x + B + rnd() * (w - 2 * B), y + B + rnd() * (h - 2 * B), 1 + rnd() * 3, 1 + rnd() * 2);
    }
    g.fillStyle = `rgba(210,180,150,${0.05 + rnd() * 0.07})`;
    g.beginPath();
    g.ellipse(x + w / 2, y + h / 2, w * 0.32, h * 0.26, 0, 0, Math.PI * 2);
    g.fill();
  }
  const tex = uploadOnce(new THREE.CanvasTexture(phoneCanvas(c)));
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

// Lamp: grey granite, fine-grained: black mica, white feldspar and a little pink in a pale grey ground, as a curb
// that's been out in the weather
function graniteTexture() {
  const S = 256, c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  g.fillStyle = '#aeaaa2';
  g.fillRect(0, 0, S, S);
  const rnd = seeded(41);
  for (let i = 0; i < 2600; i++) {
    const r = rnd();
    g.fillStyle = r < 0.42 ? `rgba(40,38,38,${0.35 + rnd() * 0.4})` : r < 0.8 ? `rgba(235,232,226,${0.3 + rnd() * 0.4})` : `rgba(176,136,124,${0.25 + rnd() * 0.3})`;
    g.fillRect(rnd() * S, rnd() * S, 1 + rnd() * 2.5, 1 + rnd() * 2);
  }
  for (let i = 0; i < 30; i++) {
    g.fillStyle = `rgba(60,58,52,${0.03 + rnd() * 0.04})`;
    g.beginPath();
    g.arc(rnd() * S, rnd() * S, 10 + rnd() * 30, 0, Math.PI * 2);
    g.fill();
  }
  const tex = uploadOnce(new THREE.CanvasTexture(phoneCanvas(c)));
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

// a textured, vertex-coloured stone that darkens and turns glossy in the rain, as the road does
// (cityUniforms.uRoadWetness, lighting.js)
function stoneMaterial(map, dry, wetRough) {
  const mat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: dry, side: THREE.DoubleSide });
  const wet = smoothstep(0.12, 0.8, cityUniforms.uRoadWetness);
  mat.colorNode = texture(map, uv()).rgb.mul(mix(float(1), float(0.62), wet));
  mat.roughnessNode = mix(uniform(dry), uniform(wetRough), wet);
  return mat;
}

// The geometry the islands are built into: positions, colours, uvs and triangles
function part() {
  const p = { pos: [], col: [], uv: [], idx: [] };
  p.vert = (x, y, z, c, u = 0, v = 0) => { p.pos.push(x, y, z); p.col.push(c[0], c[1], c[2]); p.uv.push(u, v); return p.pos.length / 3 - 1; };
  p.quad = (a, b, c, d) => p.idx.push(a, b, c, a, c, d);
  p.mesh = (mat, name) => {
    if (!p.idx.length) return null;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(p.pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(p.col, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(p.uv, 2));
    geo.setIndex(p.idx);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = name;
    mesh.receiveShadow = true;
    return mesh;
  };
  return p;
}

// Lamp: one tuft of ornamental grass (little bluestem, prairie dropseed): a fountain of thin, arching blades from a
// tight crown, a metre's third tall, each blade tapered and bent in five pieces, its colour a ramp from the shaded
// crown to the lit tips (the season's colour is the material's: seasonal below)
function tuftGeometry() {
  const pos = [], col = [], idx = [];
  const rnd = seeded(13);
  const N = 16, S = 5;
  for (let b = 0; b < N; b++) {
    const a = (b / N) * Math.PI * 2 + rnd() * 0.4, lean = 0.25 + rnd() * 0.55, h = 0.75 + rnd() * 0.25, w = 0.012 + rnd() * 0.006;
    const ca = Math.cos(a), sa = Math.sin(a), base = pos.length / 3;
    for (let k = 0; k <= S; k++) {
      const t = k / S;
      // out along a, rising and arching over
      const out = lean * t * t * 0.5 + 0.02, y = h * Math.sin(t * Math.PI * 0.42) / Math.sin(Math.PI * 0.42) - lean * t * t * t * 0.18;
      const half = w * (1 - t * 0.85);
      const x = ca * out, z = sa * out;
      pos.push(x - sa * half, y, z + ca * half, x + sa * half, y, z - ca * half);
      const shade = 0.45 + t * 0.6;
      col.push(shade, shade, shade, shade, shade, shade);
    }
    for (let k = 0; k < S; k++) { const q = base + k * 2; idx.push(q, q + 1, q + 3, q, q + 3, q + 2); }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

function buildRoundabouts(group) {
  const SEG = MOBILE ? 64 : 128; // a 15 m island's edge within 2 cm on a phone, 5 mm elsewhere
  const lin = (c) => c.map((v) => v ** 2.2);
  // One city-wide bound kept every brick course on screen, even from Main
  // Street. Give each island a separate bound on phones, sharing materials.
  const batches = [];
  const gy = (x, z) => groundHeight(x, z);
  const tufts = [];
  const colliders = [];
  let n = 0, drifts = 0;
  for (let i = 0; i < ROUNDABOUTS.length; i += 3) {
    if (MOBILE || !batches.length) batches.push([part(), part(), part(), part()]);
    const [apronP, graniteP, lawnP, bedP] = batches[batches.length - 1];
    const cx = ROUNDABOUTS[i], cz = ROUNDABOUTS[i + 1], r = ROUNDABOUTS[i + 2];
    const { apron, curb } = islandOf(r);
    const rnd = seeded(Math.abs(Math.round(cx * 7 + cz * 13)) % 2147483646 + 1);
    const at = (t, rad) => [cx + Math.cos(t) * rad, cz + Math.sin(t) * rad];

    // --- the apron: brick in courses round the island, 10 cm over the road, its outer edge a narrow bevel down to
    // the road. Each course is its own ring, a whole number of bricks round, laid half a brick on from the last, so
    // its joints run straight out from the middle. The outer courses darker where the trucks' back tyres ride up:
    // rubber in a broken band, heavier in places
    const BEVEL = 0.06, COURSE = 0.1;
    const courses = Math.max(2, Math.round((apron - BEVEL - curb) / COURSE));
    const cw = (apron - BEVEL - curb) / courses;
    const scuff = (t) => 0.75 + 0.25 * Math.sin(t * 3 + rnd() * 6) * Math.sin(t * 7.3 + 1.7);
    const phase = [rnd() * 6, rnd() * 6];
    const tyre = (t, k) => {
      // (k: courses in from the bevel) how dark the rubber leaves it
      const band = Math.max(0, 1 - k / 7) * (0.65 + 0.35 * Math.sin(t * 2 + phase[0]) * Math.sin(t * 5 + phase[1]));
      return 1 - 0.58 * band * scuff(t);
    };
    for (let k = 0; k < courses; k++) {
      const a = curb + k * cw, b = a + cw, mid = (a + b) / 2;
      const bricks = BRICKS * Math.max(1, Math.round((2 * Math.PI * mid) / (0.2 * BRICKS)));
      const off = (k % 2) * (0.5 / BRICKS) + Math.floor(rnd() * BRICKS) / BRICKS; // half a brick on, course by course (and the eight bricks of the picture started at a different one each course, so no pattern runs across them)
      const fromEdge = courses - 1 - k;
      const base = apronP.pos.length / 3;
      for (let s = 0; s <= SEG; s++) {
        const t = (s / SEG) * Math.PI * 2, u = (s / SEG) * (bricks / BRICKS) + off;
        const c = lin([1, 1, 1]).map((v) => v * tyre(t, fromEdge));
        const [xa, za] = at(t, a), [xb, zb] = at(t, b);
        apronP.vert(xa, gy(xa, za) + 0.1, za, c, u, 0);
        apronP.vert(xb, gy(xb, zb) + 0.1, zb, c, u, 1);
      }
      for (let s = 0; s < SEG; s++) { const q = base + s * 2; apronP.quad(q, q + 2, q + 3, q + 1); }
    }
    // the bevel and the apron's edge down to the road, scuffed darkest of all
    {
      const rows = [[apron - BEVEL, 0.1], [apron - BEVEL * 0.35, 0.088], [apron, 0.06], [apron, -0.3]];
      const base = apronP.pos.length / 3;
      for (let s = 0; s <= SEG; s++) {
        const t = (s / SEG) * Math.PI * 2;
        const c = lin([0.92, 0.92, 0.92]).map((v) => v * tyre(t, -0.6));
        rows.forEach(([rad, y], j) => { const [x, z] = at(t, rad); apronP.vert(x, gy(x, z) + y, z, c, (s / SEG) * 40, 0.15 + j * 0.25); });
      }
      for (let s = 0; s < SEG; s++) {
        for (let j = 0; j + 1 < rows.length; j++) { const q = base + s * rows.length + j; apronP.quad(q, q + rows.length, q + rows.length + 1, q + 1); }
      }
    }

    // --- the curb: granite blocks a metre or so long, each its own stone a slightly different grey, set with a hair
    // of a joint between them; 24 cm tall on the apron's side, its top edge chamfered, as wide as the lawn's edge
    {
      const blocks = Math.max(8, Math.round((2 * Math.PI * curb) / 1.05));
      const gap = 0.008 / curb; // (radians)
      // the stone's section, from the foot of its face on the apron round over its top to the lawn
      const prof = [[curb, -0.3], [curb, 0.205], [curb - 0.012, 0.232], [curb - 0.035, 0.24], [curb - 0.18, 0.24], [curb - 0.18, 0.2]];
      const pl = [0];
      for (let j = 1; j < prof.length; j++) pl.push(pl[j - 1] + Math.hypot(prof[j][0] - prof[j - 1][0], prof[j][1] - prof[j - 1][1]));
      const PER = 6; // pieces along a block
      for (let b = 0; b < blocks; b++) {
        const t0 = (b / blocks) * Math.PI * 2 + gap / 2, t1 = ((b + 1) / blocks) * Math.PI * 2 - gap / 2;
        const tone = 0.86 + rnd() * 0.2, warm = rnd() * 0.04;
        const c = lin([0.98 * tone + warm, 0.97 * tone, 0.95 * tone - warm]);
        const u0 = rnd() * 4;
        const base = graniteP.pos.length / 3;
        for (let s = 0; s <= PER; s++) {
          const t = t0 + (t1 - t0) * (s / PER);
          prof.forEach(([rad, y], j) => {
            const [x, z] = at(t, rad);
            graniteP.vert(x, gy(x, z) + y, z, c, u0 + (t - t0) * curb * 1.4, pl[j] * 1.4);
          });
        }
        const L = prof.length;
        for (let s = 0; s < PER; s++) for (let j = 0; j + 1 < L; j++) { const q = base + s * L + j; graniteP.quad(q, q + 1, q + L + 1, q + L); }
        // its two ends, a shade darker (the joint's shadow)
        for (const [t, flip] of [[t0, 1], [t1, 0]]) {
          const e0 = graniteP.pos.length / 3, cd = c.map((v) => v * 0.55);
          const [xc, zc] = at(t, curb - 0.09);
          const centre = graniteP.vert(xc, gy(xc, zc) + 0.05, zc, cd, u0, 0.5);
          prof.forEach(([rad, y], j) => { const [x, z] = at(t, rad); graniteP.vert(x, gy(x, z) + y, z, cd, u0 + j * 0.05, pl[j] * 1.4); });
          for (let j = 0; j + 1 < L; j++) {
            if (flip) graniteP.idx.push(centre, e0 + 2 + j, e0 + 1 + j);
            else graniteP.idx.push(centre, e0 + 1 + j, e0 + 2 + j);
          }
          graniteP.idx.push(centre, flip ? e0 + 1 : e0 + L, flip ? e0 + L : e0 + 1);
        }
      }
    }

    // --- the lawn's dome, in rings from the middle out (the city's lawn: createParkLawnMaterial)
    {
      const R = curb - 0.18, STEPS = 12, ring0 = lawnP.pos.length / 3;
      const white = [1, 1, 1];
      const [x0, z0] = [cx, cz];
      const centre = lawnP.vert(x0, gy(x0, z0) + lawnAt(0, curb), z0, white);
      for (let k = 1; k <= STEPS; k++) {
        const rad = (R * k) / STEPS;
        for (let s = 0; s < SEG; s++) { const [x, z] = at((s / SEG) * Math.PI * 2, rad); lawnP.vert(x, gy(x, z) + lawnAt(rad, curb), z, white); }
      }
      for (let s = 0; s < SEG; s++) lawnP.idx.push(centre, ring0 + 1 + ((s + 1) % SEG), ring0 + 1 + s);
      for (let k = 1; k < STEPS; k++) {
        const a = ring0 + 1 + (k - 1) * SEG, b = a + SEG;
        for (let s = 0; s < SEG; s++) { const s1 = (s + 1) % SEG; lawnP.quad(a + s, a + s1, b + s1, b + s); }
      }
    }

    // --- on the bigger islands, a few low drifts of ornamental grass, each a long, soft-edged bed of dark mulch
    // following the dome, set out from the middle and planted thick with tufts a foot or so tall, their tops under
    // a driver's eye at a metre over the road, so the traffic coming round is still seen across the island
    if (curb >= 9) {
      const count = curb >= 12 ? 3 : 2, R = curb - 0.18;
      const start = rnd() * Math.PI * 2;
      for (let d = 0; d < count; d++) {
        const ta = start + (d / count) * Math.PI * 2 + (rnd() - 0.5) * 0.6;
        const dist = R * (0.38 + rnd() * 0.2);
        const len = Math.min(R * 0.55, 3.4 + rnd() * 2), wid = 1.4 + rnd() * 0.6;
        const bx = cx + Math.cos(ta) * dist, bz = cz + Math.sin(ta) * dist;
        const ux = -Math.sin(ta), uz = Math.cos(ta); // along the bed: round the island
        const wob = [rnd() * 6, rnd() * 6, 0.12 + rnd() * 0.1];
        const edge = (a) => 1 + wob[2] * Math.sin(a * 2 + wob[0]) + 0.07 * Math.sin(a * 5 + wob[1]);
        const top = (x, z) => gy(x, z) + lawnAt(Math.hypot(x - cx, z - cz), curb);
        // the bed: rings out from its middle to its wavy edge, a centimetre and a half over the lawn
        const RINGS = 4, A = 48, b0 = bedP.pos.length / 3;
        const mulch = lin([0.24, 0.17, 0.12]);
        const bedAt = (a, k) => {
          const e = edge(a) * k, ca = Math.cos(a), sa = Math.sin(a);
          return [bx + ux * ca * (len / 2) * e - Math.cos(ta) * sa * (wid / 2) * e, bz + uz * ca * (len / 2) * e - Math.sin(ta) * sa * (wid / 2) * e];
        };
        bedP.vert(bx, top(bx, bz) + 0.015, bz, mulch);
        for (let k = 1; k <= RINGS; k++) {
          for (let s = 0; s < A; s++) {
            const [x, z] = bedAt((s / A) * Math.PI * 2, (k / RINGS) * 1.12);
            const m = mulch.map((v) => v * (k === RINGS ? 0.85 : 1) * (0.9 + rnd() * 0.2));
            bedP.vert(x, top(x, z) + (k === RINGS ? 0.006 : 0.015), z, m);
          }
        }
        for (let s = 0; s < A; s++) bedP.idx.push(b0, b0 + 1 + ((s + 1) % A), b0 + 1 + s);
        for (let k = 1; k < RINGS; k++) {
          const a = b0 + 1 + (k - 1) * A, b = a + A;
          for (let s = 0; s < A; s++) { const s1 = (s + 1) % A; bedP.quad(a + s, a + s1, b + s1, b + s); }
        }
        // the tufts, on a jittered grid inside the bed's edge
        for (let gx = -len / 2; gx <= len / 2; gx += 0.32) {
          for (let gz = -wid / 2; gz <= wid / 2; gz += 0.32) {
            const jx = gx + (rnd() - 0.5) * 0.2, jz = gz + (rnd() - 0.5) * 0.2;
            const a = Math.atan2(-jz / (wid / 2), jx / (len / 2)), k = Math.hypot(jx / (len / 2), jz / (wid / 2));
            if (k > edge(a) * 0.92) continue;
            const x = bx + ux * jx + Math.cos(ta) * jz, z = bz + uz * jx + Math.sin(ta) * jz;
            tufts.push([x, top(x, z) + 0.01, z, rnd() * Math.PI * 2, 0.3 + rnd() * 0.1, 1 + rnd() * 0.35]);
          }
        }
        drifts++;
      }
    }

    let g = Infinity;
    for (let k = 0; k < 8; k++) { const t = (k / 8) * Math.PI * 2; g = Math.min(g, groundHeight(cx + Math.cos(t) * curb, cz + Math.sin(t) * curb)); }
    // solid: the curbed island (the apron is drivable); a car that hits its curb hard enough mounts it, and flies off
    // the top of the dome (`jump`: controllers.js)
    const outer = [];
    for (let k = 0; k < 16; k++) { const t = (k / 16) * Math.PI * 2; outer.push({ x: cx + Math.cos(t) * curb, z: cz + Math.sin(t) * curb }); }
    colliders.push({ minX: cx - curb, maxX: cx + curb, minZ: cz - curb, maxZ: cz + curb, minY: g - 1, maxY: g + 0.9, polygon: { outer, holes: [] }, jump: { x: cx, z: cz, r: curb } });
    n++;
  }
  if (n) {
    const finishes = [
      [stoneMaterial(paverTexture(), 0.88, 0.34), 'Roundabout aprons'],
      [stoneMaterial(graniteTexture(), 0.62, 0.22), 'Roundabout curbs'],
      [createParkLawnMaterial(false), 'Roundabout lawns'],
      [new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 1 }), 'Roundabout beds']
    ];
    for (const batch of batches) for (let i = 0; i < batch.length; i++) {
      const mesh = batch[i].mesh(...finishes[i]);
      if (!mesh) continue;
      if (MOBILE) mesh.userData.cullDistance = 2000;
      group.add(mesh);
    }
    if (tufts.length) {
      // the grass's colour by the season: fresh green through the summer, copper and straw from late fall, standing
      // through the winter (cityUniforms.uLawnDormant, seasons.js)
      const mat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide });
      mat.colorNode = mix(vec3(0.13, 0.2, 0.06), vec3(0.45, 0.24, 0.09), cityUniforms.uLawnDormant);
      const mesh = new THREE.InstancedMesh(tuftGeometry(), mat, tufts.length);
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), s = new THREE.Vector3();
      tufts.forEach(([x, y, z, rot, h, w], k) => {
        q.setFromAxisAngle(up, rot);
        mesh.setMatrixAt(k, m4.compose(p.set(x, y, z), q, s.set(w * 0.75, h, w * 0.75)));
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      mesh.name = 'Roundabout grasses';
      if (MOBILE) mesh.userData.cullDistance = 1100;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
  }
  log(`[roundabouts] ${n} central islands, ${drifts} drifts of grass (${tufts.length} tufts)`);
  return { colliders, count: n };
}

export { buildRoundabouts, islandOf, islandTop, islandAt };
