// Batch panels, shafts and fittings into one indexed mesh, with a
// compact per-vertex finish. A different finish never costs a draw.
import * as THREE from 'three/webgpu';
import { MOBILE } from './device-tier.js';

const TAU = Math.PI * 2;
const steel = { rough: .47, metal: .5 };
const byte = x => Math.round(x * 255);

export function metalwork() {
  const pos = [], index = [], tint = [], code = [], uv = [];
  const hues = new Map();
  function corner(p, hex, f, u = 0, v = 0) {
    let c = hues.get(hex);
    if (!c) hues.set(hex, c = new THREE.Color(hex));
    pos.push(...p);
    tint.push(c.r, c.g, c.b);
    code.push(byte(f.rough ?? .54), byte(f.metal ?? .14), f.kind || 0, byte(f.shine ?? 0));
    uv.push(Math.round(u * 65535), Math.round(v * 65535));
  }
  // Four corners anticlockwise, starting from lower left. Artwork is
  // a normalized rectangle on a single atlas, measured from its top.
  function face(a, b, c, d, hex, f = steel, rect) {
    const n = pos.length / 3;
    const [u, v, w, h] = rect || [0, 0, 0, 0];
    corner(a, hex, f, u, v + h);
    corner(b, hex, f, u + w, v + h);
    corner(c, hex, f, u + w, v);
    corner(d, hex, f, u, v);
    index.push(n, n + 1, n + 2, n, n + 2, n + 3);
  }
  function triangle(a, b, c, hex, f, uvA, uvB, uvC) {
    const n = pos.length / 3;
    corner(a, hex, f, ...uvA);
    corner(b, hex, f, ...uvB);
    corner(c, hex, f, ...uvC);
    index.push(n, n + 1, n + 2);
  }
  function box(w, h, l, x, y, z, hex, f, rotate = 0) {
    const cs = Math.cos(rotate), sn = Math.sin(rotate);
    const p = (a, b, c) => [x + .5 * (a * w * cs - b * h * sn), y + .5 * (b * h * cs + a * w * sn), z + .5 * c * l];
    const a = p(-1, -1, 1), b = p(1, -1, 1), c = p(1, 1, 1), d = p(-1, 1, 1);
    const e = p(-1, -1, -1), g = p(1, -1, -1), j = p(1, 1, -1), k = p(-1, 1, -1);
    face(a, b, c, d, hex, f);
    face(g, e, k, j, hex, f);
    face(b, g, j, c, hex, f);
    face(e, a, d, k, hex, f);
    face(d, c, j, k, hex, f);
    face(b, a, e, g, hex, f);
  }
  // Each row goes around the outside. Turning through the rows
  // produces a round shaft, a rolled sheet or a continuous roof.
  // Optionally project each point onto an atlas tile.
  function skin(rows, hex, f = steel, closed = true, reverse = false, uvAt = null) {
    const n = rows[0].length;
    for (let i = 0; i < rows.length; i++) {
      const base = pos.length / 3;
      for (let k = 0; k < n; k++) {
        if (uvAt) corner(rows[i][k], hex, f, ...uvAt(rows[i][k]));
        else corner(rows[i][k], hex, f);
        if (!i || (!closed && k === n - 1)) continue;
        const a = base + k, b = base + (k + 1) % n;
        if (reverse) index.push(a - n, a, b - n, b - n, a, b);
        else index.push(a - n, b - n, a, a, b - n, b);
      }
    }
  }
  function cap(points, hex, f = steel, reverse = false) {
    const n = pos.length / 3;
    for (let i = 0; i < points.length; i++) {
      corner(points[i], hex, f);
      if (i >= 2) {
        if (reverse) index.push(n, n + i, n + i - 1);
        else index.push(n, n + i - 1, n + i);
      }
    }
  }
  // A straight round shaft, with optional taper and end caps.
  function rod(a, b, radius, hex, f, sides = 6, end = radius, caps = true) {
    const dir = new THREE.Vector3(...b).sub(new THREE.Vector3(...a)).normalize();
    const u = Math.abs(dir.y) < .94 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, 0, 1);
    u.cross(dir).normalize();
    const v = new THREE.Vector3().crossVectors(dir, u);
    const ring = (p, r) => Array.from({ length: sides }, (_, i) => {
      const s = r * Math.sin(TAU * i / sides), c = r * Math.cos(TAU * i / sides);
      return [p[0] + u.x * c + v.x * s, p[1] + u.y * c + v.y * s, p[2] + u.z * c + v.z * s];
    });
    const x = ring(a, radius), y = ring(b, end);
    skin([x, y], hex, f);
    if (caps) { cap(x, hex, f, true); cap(y, hex, f); }
  }
  function geometry() {
    const g = new THREE.BufferGeometry();
    g.setIndex(index);
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(tint, 3));
    g.setAttribute('finish', new THREE.Uint8BufferAttribute(code, 4, true));
    g.setAttribute('uv', new THREE.Uint16BufferAttribute(uv, 2, true));
    g.computeVertexNormals();
    return g;
  }
  return { face, triangle, box, skin, cap, rod, geometry, get count() { return pos.length / 3; } };
}

// A few square centimetres to a metre of printed detail. One atlas
// for an entire assembly, with a clear gutter around every inscription.
export function lettering(name, width, height) {
  const canvas = document.createElement('canvas');
  // Draw the larger sign sheets directly at phone resolution. The
  // painters (including later kiosk updates) and UVs stay in design units.
  const scale = MOBILE && Math.max(width, height) >= 1024 ? 0.5 : 1;
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext('2d');
  if (scale !== 1) ctx.scale(scale, scale);
  const map = new THREE.CanvasTexture(canvas);
  map.name = name;
  map.colorSpace = THREE.SRGBColorSpace;
  map.flipY = false;
  map.anisotropy = 4;
  let x = 0, y = 0, row = 0;
  function tile(w, h, draw) {
    if (x + w > width) { x = 0; y += row; row = 0; }
    if (y + h > height) throw new RangeError(`Full lettering atlas: ${name}`);
    const pad = 4;
    ctx.save();
    ctx.translate(x + pad, y + pad);
    ctx.beginPath();
    ctx.rect(0, 0, w - 2 * pad, h - 2 * pad);
    ctx.clip();
    draw(ctx, w - 2 * pad, h - 2 * pad);
    ctx.restore();
    const rect = [(x + pad) / width, (y + pad) / height, (w - pad * 2) / width, (h - pad * 2) / height];
    row = Math.max(row, h);
    x += w;
    map.needsUpdate = true;
    return rect;
  }
  return { map, tile };
}

export function print(ctx, text, x, y, width, height, ink, font = 'bold 80px Arial') {
  ctx.save();
  ctx.fillStyle = ink;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.font = font;
  const m = ctx.measureText(text);
  const ascent = m.actualBoundingBoxAscent || 57;
  const descent = m.actualBoundingBoxDescent || 0;
  ctx.translate(x, y);
  ctx.scale(width / m.width, height / (ascent + descent));
  ctx.fillText(text, 0, (ascent - descent) / 2);
  ctx.restore();
}
