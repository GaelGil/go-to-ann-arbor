import * as THREE from 'three/webgpu';
import { Fn, smoothstep, mix, float, texture, attribute, uniform } from 'three/tsl';
import { GEO } from './world-geodata.js';
import { REAL_BUILDINGS } from './building-geodata.js';
import { groundHeight } from './terrain.js';
import { cityUniforms } from './tsl-materials.js';
import { phoneCanvas, uploadOnce } from './device-tier.js';
import { builder } from './campus-landmarks.js';

// Lamp: the marquees out over the sidewalk at the State Theatre and the Michigan Theater, after photos of them. The
// survey drew each as a small commercial outline, under 70 m² and 6 m tall, which buildings.js would draw as a shed: a
// white garage with a pitched roof standing in front of the doors, the traffic signal coming up through its roof. A
// small outline whose centre is within a few metres of a theater's sign (GEO.signs) is drawn here instead, as an open
// canopy at shopfront height: three faces, the ends angled back to the wall, a lit soffit with bulbs over the doors.
//   The State's faces are white backlit letterboards between deep bands of yellow bulbs, and over it stands its tall
// fin, two faces angled to the street each spelling STATE, on a base lettered THEATRE: cream, red and green by day,
// red and green neon at night. The Michigan's are black letterboards in a gold frame of bulbs, its name on a panel
// raised over the front with a blue M on top, and beside it, out from the wall, the tall blue blade spelling MICHIGAN
// down both faces in a gold border of bulbs. People walk under them; only the canopies and signs are solid.

const NEAR = 2.5; // m from the outline's centre to the theater's sign
// poles at the curb under an outline (traffic-controls.js puts them there; it's built after the landmarks)
const KEEP_CLEAR = [[632.13, 25.55]];
const BULB = [1.0, 0.78, 0.45];
const SOFFIT = [1.0, 0.86, 0.62];
const FONT = 'Futura, Avenir Next Condensed, Helvetica Neue, Arial, sans-serif';

// the outlines, each with its theater's sign: { b, name, x, z, nx, nz } (found once, from the data alone, so the
// building filter and the shop signs can ask before or after the marquees are built)
const area = (ring) => {
  let a = 0;
  for (let i = 0; i < ring.length; i++) { const p = ring[i], q = ring[(i + 1) % ring.length]; a += p.x * q.z - q.x * p.z; }
  return Math.abs(a) / 2;
};
const MARQUEES = [];
if (GEO.signs?.list) {
  const { names, list } = GEO.signs;
  const theaters = [];
  for (let i = 0; i < list.length / 7; i++) {
    const name = names[list[i * 7 + 5]];
    if (/theat(er|re)/i.test(name)) theaters.push({ i, name, x: list[i * 7], z: list[i * 7 + 1], deg: list[i * 7 + 2] });
  }
  for (const s of theaters) {
    for (const b of REAL_BUILDINGS) {
      if ((b.kind || 1) === 1 || b.height >= 6 || Math.hypot(b.cx - s.x, b.cz - s.z) > NEAR) continue;
      if (b.polygons.reduce((t, p) => t + area(p.outer), 0) >= 70) continue;
      const a = (s.deg * Math.PI) / 180;
      MARQUEES.push({ b, sign: s.i, name: s.name, nx: Math.sin(a), nz: Math.cos(a) });
      break;
    }
  }
}
// (the theaters' own boards on the wall behind, which the canopy now carries the name of)
export const marqueeSigns = new Set(MARQUEES.map((m) => m.sign));

// --- the faces, painted ---------------------------------------------------------------------------------------------
// a canvas at about 110 pixels to the metre, for a face w by h metres
function canvas(w, h) {
  const ppm = Math.min(110, 2048 / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.max(16, Math.round(w * ppm)); c.height = Math.max(16, Math.round(h * ppm));
  return c;
}
function toTexture(c) {
  const tex = uploadOnce(new THREE.CanvasTexture(phoneCanvas(c)));
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}
function text(g, s, x, y, maxW, size, fill) {
  g.font = `bold ${size}px ${FONT}`;
  const w = g.measureText(s).width;
  if (w > maxW) g.font = `bold ${Math.floor((size * maxW) / w)}px ${FONT}`;
  g.fillStyle = fill; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(s, x, y);
}
function dots(g, x0, y0, x1, y1, step, r, fill) {
  const n = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / step));
  g.fillStyle = fill;
  for (let k = 0; k <= n; k++) {
    g.beginPath(); g.arc(x0 + ((x1 - x0) * k) / n, y0 + ((y1 - y0) * k) / n, r, 0, Math.PI * 2); g.fill();
  }
}
// the State's letterboard: bands of bulbs over and under a white board of black letters
function stateBoard(w, h, lines) {
  const c = canvas(w, h), g = c.getContext('2d'), W = c.width, H = c.height, band = H * 0.2;
  g.fillStyle = '#c98a1e'; g.fillRect(0, 0, W, H);
  for (const top of [0, H - band]) for (let r = 0; r < 3; r++) {
    const y = top + band * (0.2 + r * 0.3);
    dots(g, band * 0.15, y, W - band * 0.15, y, band * 0.3, band * 0.1, '#fff1b6');
  }
  g.fillStyle = '#c98a1e'; g.fillRect(W / 2 - band * 2.2, band * 0.22, band * 4.4, band * 0.56);
  text(g, 'NOW PLAYING', W / 2, band * 0.5, band * 4.2, band * 0.4, '#2fd06a');
  g.fillStyle = '#eef3f8'; g.fillRect(0, band, W, H - band * 2);
  g.strokeStyle = '#ccd6e0'; g.lineWidth = Math.max(1, H * 0.006);
  for (let k = 1; k < 6; k++) { const y = band + ((H - band * 2) * k) / 6; g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
  const mid = (H - band * 2) / 2;
  text(g, lines[0], W / 2, band + mid * 0.5, W * 0.9, mid * 0.62, '#141414');
  text(g, lines[1], W / 2, band + mid * 1.5, W * 0.9, mid * 0.62, '#141414');
  return toTexture(c);
}
// the Michigan's: black boards of white letters in a gold frame of bulbs (one line, or two)
function michiganBoard(w, h, lines) {
  const c = canvas(w, h), g = c.getContext('2d'), W = c.width, H = c.height, f = Math.min(H * 0.14, W * 0.1);
  g.fillStyle = '#c9983a'; g.fillRect(0, 0, W, H);
  dots(g, f / 2, f / 2, W - f / 2, f / 2, f * 0.85, f * 0.26, '#fff0b4');
  dots(g, f / 2, H - f / 2, W - f / 2, H - f / 2, f * 0.85, f * 0.26, '#fff0b4');
  dots(g, f / 2, f * 1.4, f / 2, H - f * 1.4, f * 0.85, f * 0.26, '#fff0b4');
  dots(g, W - f / 2, f * 1.4, W - f / 2, H - f * 1.4, f * 0.85, f * 0.26, '#fff0b4');
  g.fillStyle = '#121212'; g.fillRect(f, f, W - f * 2, H - f * 2);
  const ih = H - f * 2;
  if (lines.length === 1) text(g, lines[0], W / 2, H / 2, W - f * 3, ih * 0.7, '#f6f2e6');
  else lines.forEach((s, k) => text(g, s, W / 2, f + (ih * (k + 0.5)) / lines.length, W - f * 3, (ih / lines.length) * 0.62, '#f6f2e6'));
  return toTexture(c);
}
// the blue M over the Michigan's name, on a disc of gold bulbs (cut out round)
function michiganMedallion() {
  const c = document.createElement('canvas'), S = 256;
  c.width = c.height = S;
  const g = c.getContext('2d');
  g.fillStyle = '#c9983a'; g.beginPath(); g.arc(S / 2, S / 2, S * 0.48, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#fff0b4';
  for (let k = 0; k < 18; k++) { const a = (k / 18) * Math.PI * 2; g.beginPath(); g.arc(S / 2 + Math.cos(a) * S * 0.41, S / 2 + Math.sin(a) * S * 0.41, S * 0.035, 0, Math.PI * 2); g.fill(); }
  g.fillStyle = '#1d47b8'; g.beginPath(); g.arc(S / 2, S / 2, S * 0.34, 0, Math.PI * 2); g.fill();
  text(g, 'M', S / 2, S / 2 + S * 0.02, S * 0.5, S * 0.42, '#ffffff');
  return toTexture(c);
}
// letters stacked down a tall face, in the lower part of it
function stack(g, word, x, y0, y1, maxW, fill, stroke) {
  const cell = (y1 - y0) / word.length, size = Math.min(maxW, cell * 0.86);
  g.font = `bold ${size}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
  [...word].forEach((ch, k) => {
    const y = y0 + cell * (k + 0.5);
    if (stroke) { g.strokeStyle = fill; g.lineWidth = size * 0.07; g.strokeText(ch, x, y); } else { g.fillStyle = fill; g.fillText(ch, x, y); }
  });
}
const glowing = (g, colour, blur) => { g.shadowColor = colour; g.shadowBlur = blur; };
// the State's fin, one face: by day cream with red letters in a green border; at night the same in neon on dark red
function stateFin(w, h, night) {
  const c = canvas(w, h), g = c.getContext('2d'), W = c.width, H = c.height;
  g.fillStyle = night ? '#240604' : '#efdca2'; g.fillRect(0, 0, W, H);
  const red = night ? '#ff4a2a' : '#c42a1c', green = night ? '#46ff7a' : '#2b8a57';
  if (night) glowing(g, green, W * 0.08);
  g.strokeStyle = green; g.lineWidth = W * 0.05;
  g.strokeRect(W * 0.08, W * 0.08, W * 0.84, H - W * 0.16);
  if (night) glowing(g, red, W * 0.1);
  g.strokeStyle = red; g.lineWidth = W * 0.045;
  for (let k = 0; k < 5; k++) { // the chevrons up top
    const y = H * 0.04 + W * 0.2 + k * W * 0.16;
    g.beginPath(); g.moveTo(W * 0.24, y + W * 0.12); g.lineTo(W / 2, y); g.lineTo(W * 0.76, y + W * 0.12); g.stroke();
  }
  stack(g, 'STATE', W / 2, H * 0.2, H * 0.97, W * 0.62, red, night);
  return toTexture(c);
}
// the fin's narrow front, between its faces: stripes up it
function stateStrip(w, h, night) {
  const c = canvas(w, h), g = c.getContext('2d'), W = c.width, H = c.height;
  g.fillStyle = night ? '#240604' : '#efdca2'; g.fillRect(0, 0, W, H);
  const red = night ? '#ff4a2a' : '#c42a1c', green = night ? '#46ff7a' : '#2b8a57';
  [[0.2, green], [0.4, red], [0.6, red], [0.8, green]].forEach(([x, col]) => {
    if (night) glowing(g, col, W * 0.15);
    g.fillStyle = col; g.fillRect(W * x - W * 0.04, H * 0.02, W * 0.08, H * 0.96);
  });
  return toTexture(c);
}
// THEATRE, on the angled faces of the fin's base
function stateBase(w, h, night) {
  const c = canvas(w, h), g = c.getContext('2d'), W = c.width, H = c.height;
  g.fillStyle = night ? '#2c0705' : '#ad2419'; g.fillRect(0, 0, W, H);
  if (night) glowing(g, '#46ff7a', H * 0.25);
  text(g, 'THEATRE', W / 2, H / 2, W * 0.9, H * 0.62, night ? '#46ff7a' : '#36b968');
  return toTexture(c);
}
// the Michigan's blade, one face: white letters on blue in a gold border of bulbs
function michiganBlade(w, h, night) {
  const c = canvas(w, h), g = c.getContext('2d'), W = c.width, H = c.height, f = W * 0.13;
  g.fillStyle = night ? '#6a4814' : '#c9983a'; g.fillRect(0, 0, W, H);
  const bulb = night ? '#ffe39a' : '#f7e7b0';
  dots(g, f / 2, f / 2, f / 2, H - f / 2, f * 0.9, f * 0.27, bulb);
  dots(g, W - f / 2, f / 2, W - f / 2, H - f / 2, f * 0.9, f * 0.27, bulb);
  dots(g, f * 1.5, f / 2, W - f * 1.5, f / 2, f * 0.9, f * 0.27, bulb);
  dots(g, f * 1.5, H - f / 2, W - f * 1.5, H - f / 2, f * 0.9, f * 0.27, bulb);
  g.fillStyle = night ? '#0b1842' : '#1c3b8f'; g.fillRect(f, f, W - f * 2, H - f * 2);
  if (night) glowing(g, '#fff4dc', W * 0.06);
  stack(g, 'MICHIGAN', W / 2, f * 2, H - f * 2, (W - f * 2) * 0.78, night ? '#fff6e2' : '#f5f2ea');
  return toTexture(c);
}
// a face's material: its day look, and its night look glowing up as the lights come on (lo by day, hi at night)
function faceMaterial(day, night = day, lo = 0.12, hi = 1.3, cut = false) {
  const mat = new THREE.MeshStandardNodeMaterial({ map: day, roughness: 0.5, transparent: cut, alphaTest: cut ? 0.5 : 0 });
  mat.emissiveNode = texture(night).rgb.mul(mix(uniform(lo), uniform(hi), smoothstep(0.35, 1.3, cityUniforms.uInteriorGlow)));
  return mat;
}

// --- the canopies ---------------------------------------------------------------------------------------------------
function buildTheaterMarquees(group, colliders) {
  if (!MARQUEES.length) return false;
  const B = builder();
  const lit = { pos: [], col: [] };
  const signs = new THREE.Group();
  signs.name = 'TheaterMarqueeSigns';
  for (const m of MARQUEES) {
    const michigan = /michigan/i.test(m.name);
    const { nx, nz } = m, tx = nz, tz = -nx; // out to the street, and along the wall (to the right, facing the doors)
    const ring = m.b.polygons[0].outer;
    // the outline in the sign's frame: u along the wall, d out from it
    let u0 = Infinity, u1 = -Infinity, d0 = Infinity, d1 = -Infinity;
    for (const p of ring) {
      const u = p.x * tx + p.z * tz, d = p.x * nx + p.z * nz;
      u0 = Math.min(u0, u); u1 = Math.max(u1, u); d0 = Math.min(d0, d); d1 = Math.max(d1, d);
    }
    const wall = d0;
    // (the back runs into the building's wall a little, so no gap shows against it)
    d0 -= 0.15;
    // (and the front stops short of a pole standing in the outline, as the signal at State and Liberty does)
    for (const [x, z] of KEEP_CLEAR) {
      const u = x * tx + z * tz, d = x * nx + z * nz;
      if (u > u0 - 0.3 && u < u1 + 0.3 && d > d0 + 1.8 && d < d1 + 0.3) d1 = Math.min(d1, d - 0.35);
    }
    const P = (u, y, d) => [tx * u + nx * d, y, tz * u + nz * d];
    let g = -Infinity;
    for (const [u, d] of [[u0, d0], [u1, d0], [u0, d1], [u1, d1], [(u0 + u1) / 2, (d0 + d1) / 2]]) {
      const p = P(u, 0, d);
      g = Math.max(g, groundHeight(p[0], p[2]));
    }
    // a solid of a convex outline in the frame (anticlockwise from the wall), from y0 to y1
    const prism = (pts, y0, y1, col, mesh = B.stone) => {
      const lo = pts.map(([u, d]) => P(u, y0, d)), hi = pts.map(([u, d]) => P(u, y1, d));
      for (let i = 0; i < pts.length; i++) { const j = (i + 1) % pts.length; B.quad(mesh, lo[i], lo[j], hi[j], hi[i], col); }
      for (let i = 1; i < pts.length - 1; i++) { B.tri(mesh, hi[0], hi[i + 1], hi[i], col); B.tri(mesh, lo[0], lo[i], lo[i + 1], col); }
    };
    // the outline moved out by e (in by -e)
    const grow = (pts, e) => pts.map((p, i) => {
      const a = pts[(i + pts.length - 1) % pts.length], b = pts[(i + 1) % pts.length];
      const out = (s, t) => { const l = Math.hypot(t[0] - s[0], t[1] - s[1]); return [(t[1] - s[1]) / l, -(t[0] - s[0]) / l]; };
      const n1 = out(a, p), n2 = out(p, b), k = e / (1 + n1[0] * n2[0] + n1[1] * n2[1]);
      return [p[0] + (n1[0] + n2[0]) * k, p[1] + (n1[1] + n2[1]) * k];
    });
    // a painted face on the edge a→b of an outline, from y0 to y1, facing out
    const face = (a, b, y0, y1, mat, inset = 0.03) => {
      const eu = b[0] - a[0], ed = b[1] - a[1], l = Math.hypot(eu, ed), ou = ed / l, od = -eu / l;
      const wx = tx * ou + nx * od, wz = tz * ou + nz * od;
      const p = P((a[0] + b[0]) / 2 + ou * 0.012, (y0 + y1) / 2, (a[1] + b[1]) / 2 + od * 0.012);
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(l - inset * 2, y1 - y0 - inset * 2), mat);
      mesh.position.set(p[0], p[1], p[2]);
      mesh.rotation.y = Math.atan2(wx, wz);
      mesh.receiveShadow = true;
      signs.add(mesh);
      return l;
    };
    const len = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
    const solid = (pts, y0, y1) => {
      const outer = pts.map(([u, d]) => { const p = P(u, 0, d); return { x: p[0], z: p[2] }; });
      const xs = outer.map((p) => p.x), zs = outer.map((p) => p.z);
      colliders.push({ minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs),
        minY: y0, maxY: y1, polygon: { outer, holes: [] }, keepsSurvey: true, replaces: [m.b] });
    };

    // the canopy: three faces, its ends angled back to the wall
    const Y0 = g + 3.6, Y1 = g + (michigan ? 5.2 : 5.4);
    const depth = d1 - d0, k = Math.min(depth * 0.4, (u1 - u0) * 0.18);
    const plan = [[u0, d0], [u1, d0], [u1 - k, d1], [u0 + k, d1]];
    const gold = michigan ? [0.79, 0.6, 0.24] : [0.8, 0.54, 0.14];
    prism(plan, Y0, Y1, gold);
    prism(grow(plan, 0.06).map(([u, d]) => [u, Math.max(d, d0)]), Y1, Y1 + 0.1, michigan ? gold : [0.55, 0.1, 0.07]); // a cap
    // the lit soffit, and bulbs under it over the doors
    const under = grow(plan, -0.25);
    prism(under, Y0 - 0.03, Y0 - 0.01, SOFFIT, lit);
    for (let d = d0 + 0.6; d < d1 - 0.35; d += 0.8) {
      const t = (d - d0) / depth, ua = u0 + k * t + 0.45, ub = u1 - k * t - 0.45;
      for (let u = ua; u <= ub; u += 0.8) prism([[u - 0.07, d - 0.07], [u + 0.07, d - 0.07], [u + 0.07, d + 0.07], [u - 0.07, d + 0.07]], Y0 - 0.13, Y0 - 0.03, BULB, lit);
    }
    const boards = michigan
      ? [['SILENT FILMS', 'LIVE ORGAN'], ['TONIGHT 7:30', 'CLASSIC FILM NIGHT'], ['MEMBERS', 'WELCOME']]
      : [['COMING SOON', 'LATE SHOWS FRI SAT'], ['FIRST RUN FILMS', 'MATINEES DAILY'], ['NOW SHOWING', 'TICKETS INSIDE']];
    for (let e = 1; e <= 3; e++) {
      const a = plan[e], b = plan[(e + 1) % 4], w = len(a, b);
      if (w < 0.8) continue;
      const tex = michigan ? michiganBoard(w, Y1 - Y0, boards[e - 1]) : stateBoard(w, Y1 - Y0, boards[e - 1]);
      face(a, b, Y0, Y1, faceMaterial(tex, tex, 0.12, michigan ? 1.0 : 0.5)); // (the State's white boards, backlit, read at night only below a glare)
    }
    solid(plan, Y0 - 0.13, Y1 + 0.1);

    const um = (u0 + u1) / 2;
    if (michigan) {
      // its name on a raised panel over the front, and the blue M on top of that
      const pw = (u1 - u0 - 2 * k) * 0.62, panel = [[um - pw / 2, d1 - 0.3], [um + pw / 2, d1 - 0.3], [um + pw / 2, d1], [um - pw / 2, d1]];
      prism(panel, Y1, Y1 + 0.62, gold);
      face(panel[2], panel[3], Y1, Y1 + 0.62, faceMaterial(michiganBoard(pw, 0.62, ['MICHIGAN']), undefined, 0.15, 1.35), 0.01);
      const disc = new THREE.Mesh(new THREE.PlaneGeometry(0.85, 0.85), faceMaterial(michiganMedallion(), undefined, 0.2, 1.6, true));
      const dp = P(um, Y1 + 0.62 + 0.38, d1 - 0.14);
      disc.position.set(dp[0], dp[1], dp[2]);
      disc.rotation.y = Math.atan2(nx, nz);
      signs.add(disc);
      prism([[um - 0.06, d1 - 0.2], [um + 0.06, d1 - 0.2], [um + 0.06, d1 - 0.08], [um - 0.06, d1 - 0.08]], Y1 + 0.6, Y1 + 0.7, gold);
      // the blade, out from the wall beside the canopy, on the doors' left
      const ub = u0 - 1.2, out = 1.6, by0 = Y1 + 0.3, by1 = by0 + 9.5;
      const blade = [[ub - 0.2, wall - 0.1], [ub + 0.2, wall - 0.1], [ub + 0.2, wall + out], [ub - 0.2, wall + out]];
      prism(blade, by0, by1, gold);
      const day = michiganBlade(out, by1 - by0, false), night = michiganBlade(out, by1 - by0, true);
      const bm = faceMaterial(day, night, 0.05, 1.5);
      face(blade[1], blade[2], by0, by1, bm, 0.02);
      face(blade[3], blade[0], by0, by1, bm, 0.02);
      for (let y = by0 + 0.2; y < by1 - 0.1; y += 0.32) prism([[ub - 0.06, wall + out], [ub + 0.06, wall + out], [ub + 0.06, wall + out + 0.08], [ub - 0.06, wall + out + 0.08]], y - 0.05, y + 0.05, BULB, lit);
      // its crown: a gold cap stepped in, and a finial
      prism(grow(blade, 0.08), by1, by1 + 0.3, gold);
      prism(grow(blade, -0.05), by1 + 0.3, by1 + 0.75, [0.85, 0.66, 0.28]);
      prism([[ub - 0.1, wall + out / 2 - 0.1], [ub + 0.1, wall + out / 2 - 0.1], [ub + 0.1, wall + out / 2 + 0.1], [ub - 0.1, wall + out / 2 + 0.1]], by1 + 0.75, by1 + 1.3, gold);
      solid(blade, by0, by1 + 1.3);
    } else {
      // the fin over the canopy: two faces angled to the street, a narrow front between them, on a base
      const fd = Math.min(1.7, (d1 - wall) * 0.7);
      const fin = [[um - 1.7, wall - 0.1], [um + 1.7, wall - 0.1], [um + 0.45, wall + fd], [um - 0.45, wall + fd]];
      const base = grow(fin, 0.3).map(([u, d]) => [u, Math.max(d, wall - 0.1)]);
      const f0 = Y1 + 0.1, f1 = f0 + 0.9, f2 = f1 + 9.4;
      prism(base, f0, f1, [0.6, 0.12, 0.08]);
      for (const e of [1, 3]) {
        const a = base[e], b = base[(e + 1) % 4], w = len(a, b);
        face(a, b, f0, f1, faceMaterial(stateBase(w, 0.9, false), stateBase(w, 0.9, true), 0.05, 1.5));
      }
      prism(fin, f1, f2, [0.9, 0.84, 0.62]);
      const fw = len(fin[1], fin[2]);
      const fm = faceMaterial(stateFin(fw, f2 - f1, false), stateFin(fw, f2 - f1, true), 0.04, 1.6);
      face(fin[1], fin[2], f1, f2, fm, 0.02);
      face(fin[3], fin[0], f1, f2, fm, 0.02);
      face(fin[2], fin[3], f1, f2, faceMaterial(stateStrip(0.9, f2 - f1, false), stateStrip(0.9, f2 - f1, true), 0.04, 1.6), 0.02);
      // its top, stepped in and rounded off
      const top = grow(fin, -0.12);
      prism(top, f2, f2 + 0.35, [0.88, 0.8, 0.55]);
      prism(grow(fin, -0.35).map(([u, d]) => [u * 0.8 + um * 0.2, d]), f2 + 0.35, f2 + 0.6, [0.55, 0.1, 0.07]);
      solid(base, f0, f2 + 0.6);
    }
  }

  const mesh = (m, mat, name, shadows = true) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(m.pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(m.col, 3));
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    const out = new THREE.Mesh(geo, mat);
    out.name = name;
    out.castShadow = shadows;
    out.receiveShadow = true;
    return out;
  };
  const box = mesh(B.stone, new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.6, side: THREE.DoubleSide, flatShading: true }), 'TheaterMarquees');
  const bulbMat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.4, side: THREE.DoubleSide });
  bulbMat.emissiveNode = Fn(() => attribute('color', 'vec3').mul(mix(float(0.25), float(3.0), smoothstep(0.35, 1.3, cityUniforms.uInteriorGlow))))();
  group.add(box, mesh(lit, bulbMat, 'TheaterMarqueeBulbs', false), signs);
  signs.updateMatrixWorld(true);
  return true;
}

export { buildTheaterMarquees };
