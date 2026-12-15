// One front door per original porch lamp instance. Its local +X points in
// the direction of increasing wallInfo.x, and negative Z is outside.
import * as THREE from 'three/webgpu';
import { attribute, color, float, max, mix, smoothstep, step, vec2, vec3, texture } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

let pattern;
function fixture() {
  const parts = [];
  const enamel = 0xf4f0e6, steel = 0x372f29, brass = 0xb88646;
  const place = (geo, x, y, d, hex, role = 0) => {
    // Keep the existing transform, centred on the lamp mount.
    geo.translate(x + 0.9, y - 1.8, 0.08 - d);
    geo.deleteAttribute('uv');
    const tint = new THREE.Color(hex), count = geo.attributes.position.count;
    const a = new Float32Array(4 * count);
    for (let i = 0; i < count; i++) {
      tint.toArray(a, i * 4);
      a[4 * i + 3] = role;
    }
    geo.setAttribute('finish', new THREE.BufferAttribute(a, 4));
    parts.push(geo);
  };
  const box = (w, h, d, ...at) => place(new THREE.BoxGeometry(w, h, d), ...at);
  // Jambs, a raised stop, the head casing and a water-shedding top lip.
  for (const side of [-1, 1]) {
    box(0.137, 2.08, 0.062, side * 0.55, 1.04, 0.026, enamel, 1);
    box(0.03, 2.08, 0.03, side * 0.51, 1.04, 0.059, enamel, 1);
  }
  box(1.24, 0.16, 0.067, 0, 2.16, 0.029, enamel, 1);
  box(1.34, 0.035, 0.109, 0, 2.246, 0.048, enamel, 1);
  box(0.96, 0.028, 0.13, 0, 0.014, 0.060, 0x83776c);
  // Escutcheon, thumb latch, handle and separate cylinder.
  box(0.068, 0.206, 0.023, 0.394, 0.946, 0.010, steel);
  box(0.03, 0.037, 0.065, 0.394, 0.96, 0.044, brass, 2);
  box(0.126, 0.022, 0.025, 0.344, 0.96, 0.076, brass, 2);
  place(new THREE.CylinderGeometry(0.034, 0.038, 0.024, 8).rotateX(Math.PI / 2), 0.394, 1.114, 0.012, brass, 2);
  // A tapered glass lantern with a stamped cap, base and backplate.
  box(0.145, 0.248, 0.042, -0.9, 1.8, 0.018, steel);
  box(0.045, 0.045, 0.162, -0.9, 1.902, 0.104, steel);
  const taper = (r0, r1, h, y, c, role) => place(new THREE.CylinderGeometry(r0, r1, h, 4)
    .rotateY(Math.PI / 4), -0.9, y, 0.173, c, role);
  taper(0.126, 0.103, 0.233, 1.780, 0xffeac9, 3);
  taper(0.028, 0.165, 0.074, 1.932, steel, 2);
  taper(0.125, 0.051, 0.048, 1.641, steel, 2);
  taper(0.024, 0.039, 0.043, 1.987, brass, 2);
  for (const side of [-1, 1]) box(0.011, 0.238, 0.023, -0.9 + side * 0.077, 1.78, 0.25, steel);
  const g = mergeGeometries(parts);
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

export function entryGeometry(tints) {
  pattern ||= fixture();
  // Each streamed square owns and releases its copy, including its
  // instances' trim colours. The small template never reaches the GPU.
  const g = pattern.clone();
  g.setAttribute('entryTrim', new THREE.InstancedBufferAttribute(new Float32Array(tints), 3));
  return g;
}

export function entryMaterial(u) {
  const mat = new THREE.MeshStandardNodeMaterial();
  const finish = attribute('finish', 'vec4');
  const trim = step(0.5, finish.a).sub(step(1.5, finish.a));
  const glass = step(2.5, finish.a);
  const metal = step(1.5, finish.a).sub(glass);
  mat.colorNode = mix(finish.rgb, attribute('entryTrim', 'vec3'), trim);
  mat.metalnessNode = metal.mul(0.78);
  mat.roughnessNode = mix(float(0.66), 0.28, max(metal, glass));
  mat.emissiveNode = color(0xffc477).mul(smoothstep(0.35, 1.3, u.uInteriorGlow).mul(3.6).add(0.02)).mul(glass);
  return mat;
}

// Neutral relief, tinted by the enamel of each house. A glazed and a
// six-panel leaf share one mip chain. Texture coordinates include the
// whole door so the moulding still fits where it crosses a gable seam.
function reliefMap() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const g = canvas.getContext('2d');
  const rect = (paint, x, y, w, h) => {
    g.fillStyle = paint; g.fillRect(x, y, w, h);
  };
  const roll = (x, y, w, h, dark, light) => {
    const paint = g.createLinearGradient(0, y, 0, y + h);
    paint.addColorStop(0, dark); paint.addColorStop(1, light);
    rect(paint, x, y, w, h);
  };
  const panel = (x, y, w, h) => {
    rect('#7e7e7e', x, y, w, h);
    roll(x + 2, y + 1, w - 4, h - 2, '#898989', '#ffffff');
    rect('#555', x + 5, y + 5, w - 10, h - 10);
    roll(x + 6, y + 7, w - 12, h - 13, '#fff', '#757575');
    roll(x + 15, y + 16, w - 30, h - 32, '#e3e3e3', '#bdbdbd');
  };
  for (const left of [0, 256]) {
    roll(left, 0, 256, 512, '#bbb', '#e2e2e2');
    roll(left, 0, 256, 22, '#444', '#bbb');
    rect('#4c4c4c', left, 0, 4, 512);
    rect('#505050', left + 252, 0, 4, 512);
    rect('#787878', left + 1, 501, 254, 11);
    if (left) {
      // The opening in houses.js is 60 cm across, 1.30 to 1.85 m up.
      rect('#fff', 294, 47, 180, 154);
      roll(296, 49, 176, 150, '#757575', '#dedede');
      rect('#363636', 300, 53, 168, 142);
    }
    for (const x of [left + 27, left + 139]) {
      if (!left) {
        panel(x, 35, 90, 84);
        panel(x, 140, 90, 143);
        panel(x, 313, 90, 142);
      } else {
        panel(x, 224, 90, 234);
      }
    }
  }
  const map = new THREE.CanvasTexture(canvas);
  map.name = 'Residential door moulding';
  map.flipY = false;
  map.anisotropy = 4;
  return map;
}

export function doorPaint(x, y, glazed, accent) {
  const s = x.div(-0.96).add(0.5).clamp(0.008, 0.992).add(glazed).mul(0.5);
  const t = y.div(-2.08).add(1).clamp();
  return accent.mul(texture(reliefMap(), vec2(s, t)).r.mul(1.21));
}

// The porch light is only 17 cm off the wall. A short analytic pool
// gives the siding, trim and latch a warm response without a point light
// per house. Reuse the wall coordinates on the adjoining gable triangle.
export function porchWash(u, x, y, front, paint) {
  const dx = x.add(0.9), dy = y.sub(1.78);
  const light = smoothstep(0.35, 1.30, u.uInteriorGlow);
  const range = dx.mul(dx).mul(1.3).add(dy.mul(dy).mul(0.68));
  const shade = smoothstep(0.92, 1.68, range).oneMinus();
  const cone = smoothstep(0.05, 0.49, dy).mul(-0.76).add(1);
  const gain = front.mul(shade).mul(light).mul(cone).mul(1.57).div(range.mul(8.7).add(1));
  return vec3(1.0, 0.59, 0.25).mul(max(paint, vec3(0.075))).mul(gain);
}
