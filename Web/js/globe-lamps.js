// Main and Liberty's twin globes. Keep the same pole, arm and globe
// centres at both distances, and the same site for the pooled light.
import * as THREE from 'three/webgpu';
import { color, mix, smoothstep, dot, normalize, normalWorldGeometry, cameraPosition,
  positionWorld, reflect } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const IRON = 0x383d3d, TOE = 0x23282a, EDGE = 0x545953, BRONZE = 0x94744a;

// Tint the cast sections in the same mesh. A profile row can carry
// its own colour, including the worn upper edges and the dark reveals.
function finish(g, tint = IRON) {
  const c = new THREE.Color(tint), p = g.attributes.position;
  const rgb = new THREE.Float32BufferAttribute(new Float32Array(p.count * 3), 3);
  for (let i = 0; i < p.count; i++) rgb.setXYZ(i, c.r, c.g, c.b);
  g.setAttribute('color', rgb);
  return g;
}

function moulding(profile, segments, x = 0, fluted = false) {
  const g = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), segments);
  const p = g.attributes.position, c = new THREE.Color();
  const rgb = new THREE.Float32BufferAttribute(new Float32Array(p.count * 3), 3);
  for (let i = 0; i < p.count; i++) {
    const row = profile[i % profile.length], facet = Math.floor(i / profile.length);
    const hollow = fluted && facet % 3 === 1;
    c.setHex(row[2] ?? IRON);
    if (hollow) {
      c.multiplyScalar(.56);
      const s = 1 - .008 / row[0];
      p.setXYZ(i, p.getX(i) * s, p.getY(i), p.getZ(i) * s);
    }
    rgb.setXYZ(i, c.r, c.g, c.b);
  }
  if (fluted) g.computeVertexNormals();
  g.setAttribute('color', rgb);
  return g.translate(x, 0, 0);
}

// The single and double lights share a plinth anchored below the slab.
// Ribs are real relief close to the eye, simplified to a taper at range.
function post(pieces, top) {
  pieces.push(
    // Also close the underside, visible if the post has gone over.
    moulding([[0, -.12, TOE], [.212, -.12, TOE], [.217, -.114, TOE],
      [.217, .053, TOE], [.211, .066, EDGE], [.177, .066],
      [.177, .12], [.157, .151, EDGE], [.151, .19, TOE]], 12),
    moulding([[.152, .187], [.137, .808]], 36, 0, true),
    moulding([[.14, .805, TOE], [.149, .817], [.15, .858], [.156, .863, BRONZE],
      [.156, .876, BRONZE], [.15, .881], [.149, .906, EDGE], [.113, .939],
      [.093, .99, TOE], [.105, 1.014, EDGE], [.105, 1.035], [.094, 1.052, TOE]], 14),
    moulding([[.095, 1.05], [.063, top]], 24, 0, true)
  );
  // Hex nuts around the flange.
  for (let i = 0; i < 6; i++) {
    const a = i * Math.PI / 3;
    pieces.push(finish(new THREE.CylinderGeometry(.014, .017, .022, 6)
      .translate(.194 * Math.sin(a), .076, .194 * Math.cos(a)), EDGE));
  }
  // The access hatch and its stepped reveal face the walk.
  pieces.push(finish(new THREE.BoxGeometry(.128, .31, .026).translate(0, .46, .141), TOE),
    finish(new THREE.BoxGeometry(.109, .288, .013).translate(0, .46, .157), EDGE),
    finish(new THREE.BoxGeometry(.094, .274, .012).translate(0, .46, .16)));
  for (const y of [.345, .575]) {
    pieces.push(finish(new THREE.CylinderGeometry(.009, .012, .009, 6).rotateX(Math.PI / 2)
      .translate(0, y, .169), BRONZE));
  }
}

export function singlePost(level) {
  if (level !== 'near') {
    return moulding([[.185, -.12, TOE], [.185, .11], [.147, .19], [.14, .91],
      [.09, 1.015], [.063, 3.48], [.132, 3.616], [.132, 3.667, EDGE]], level === 'mobile' ? 8 : 6);
  }
  const pieces = [];
  post(pieces, 3.46);
  pieces.push(moulding([[.067, 3.45, TOE], [.095, 3.48, EDGE], [.075, 3.517],
    [.098, 3.57], [.136, 3.603], [.136, 3.64], [.14, 3.646, BRONZE],
    [.14, 3.66, BRONZE], [.126, 3.673]], 14));
  return mergeGeometries(pieces);
}

export function castIron() {
  return new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: .45, metalness: .32 });
}

export function twinLamp(level) {
  const detailed = level === 'near';
  const mobile = level === 'mobile';
  const pieces = [];
  const arms = [-0.48, 0.48];
  if (detailed) {
    post(pieces, 3.98);
    pieces.push(moulding([[.064, 3.97], [.103, 4.04, EDGE], [.077, 4.10],
      [.123, 4.25], [.126, 4.36], [.074, 4.425, EDGE], [.055, 4.496],
      [.078, 4.52, BRONZE], [.031, 4.61], [0, 4.806, EDGE]], 12));
    for (const x of arms) {
      const pts = [[0.04, 3.96], [0.37, 4.29], [0.76, 4.23], [0.82, 4.12],
        [0.65, 4.09], [0.61, 4.144]].map(([t, y]) => new THREE.Vector3(x * t, y, 0));
      pieces.push(finish(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 12, .021, 6, false)));
      pieces.push(moulding([[0.042, 4.283], [0.053, 4.34], [0.079, 4.431],
        [.12, 4.464], [.126, 4.501], [.13, 4.51, BRONZE],
        [.13, 4.523, BRONZE], [.095, 4.534, EDGE]], 12, x));
    }
  } else {
    pieces.push(moulding([[.191, -.12, TOE], [.141, .9], [.088, 1], [.068, 4.32]], mobile ? 8 : 5));
    if (mobile) pieces.push(moulding([[0.12, 4.23], [0.086, 4.36], [0.043, 4.51], [0, 4.80]], 7));
    for (const x of arms) pieces.push(finish(new THREE.CylinderGeometry(0.114, 0.052, 0.2, 5, 1, true).translate(x, 4.415, 0)));
  }
  pieces.push(finish(new THREE.BoxGeometry(1.074, 0.067, 0.07).translate(0, 4.319, 0)));
  const [r, w, h] = detailed ? [0.21, 14, 10] : mobile ? [0.21, 10, 8] : [0.221, 6, 4];
  const bulbs = arms.map(x => new THREE.SphereGeometry(r, w, h).translate(x, 4.68, 0));
  return { pole: mergeGeometries(pieces), glass: mergeGeometries(bulbs) };
}

export function frostedGlass(u) {
  const m = new THREE.MeshBasicNodeMaterial();
  const n = normalWorldGeometry;
  const v = normalize(cameraPosition.sub(positionWorld));
  const center = dot(n, v).clamp();
  const lit = dot(n, u.uSkySunDir).clamp();
  const glint = dot(reflect(v.negate(), n), u.uSkySunDir).clamp().pow(28);
  const base = smoothstep(-0.95, 0.35, n.y);
  const rim = center.oneMinus().pow(3);
  const milky = mix(color(0x524e48), color(0xb1c4d6), base).mul(rim.mul(.26).add(.86));
  const day = milky.add(u.uSunColor.mul(lit.mul(.48).add(glint.mul(1.17))));
  const opal = mix(color(0xffab4f), color(0xffedcc), center).mul(center.mul(1.96).add(.73));
  m.colorNode = mix(day, opal, smoothstep(0.4, 1.1, u.uInteriorGlow));
  return m;
}
