// Main and Liberty's twin globes. Keep the same pole, arm and globe
// centres at both distances, and the same site for the pooled light.
import * as THREE from 'three/webgpu';
import { color, mix, smoothstep, dot, normalize, normalWorldGeometry, cameraPosition,
  positionWorld, reflect } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

function moulding(profile, segments, x = 0) {
  return new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), segments).translate(x, 0, 0);
}

export function twinLamp(level) {
  const detailed = level === 'near';
  const mobile = level === 'mobile';
  const pieces = [];
  const arms = [-0.48, 0.48];
  if (detailed) {
    // Octagonal plinth, necks and weather rings. The finial once sat
    // unsupported above the arm, at the height of the two globes.
    pieces.push(moulding([
      [0.208, -0.02], [0.208, 0.097], [0.192, 0.116], [0.19, 0.137], [0.147, 0.19],
      [0.133, 0.86], [0.156, 0.90], [0.156, 0.945], [0.108, 0.991],
      [0.092, 1.08], [0.062, 3.98], [0.103, 4.04], [0.077, 4.10],
      [0.123, 4.25], [0.126, 4.36], [0.074, 4.425], [0.055, 4.496],
      [0.078, 4.52], [0.031, 4.61], [0, 4.806]
    ], 10));
    for (const x of arms) {
      const pts = [[0.04, 3.96], [0.37, 4.29], [0.76, 4.23], [0.82, 4.12],
        [0.65, 4.09], [0.61, 4.144]].map(([t, y]) => new THREE.Vector3(x * t, y, 0));
      pieces.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 9, 0.019, 4, false));
      pieces.push(moulding([[0.042, 4.283], [0.053, 4.34], [0.079, 4.431],
        [0.12, 4.464], [0.13, 4.521], [0.095, 4.534]], 9, x));
    }
  } else {
    pieces.push(moulding([[0.17, 0], [0.13, 0.9], [0.088, 1], [0.068, 4.32]], mobile ? 8 : 5));
    if (mobile) pieces.push(moulding([[0.12, 4.23], [0.086, 4.36], [0.043, 4.51], [0, 4.80]], 7));
    for (const x of arms) pieces.push(new THREE.CylinderGeometry(0.114, 0.052, 0.2, 5, 1, true).translate(x, 4.415, 0));
  }
  pieces.push(new THREE.BoxGeometry(1.074, 0.067, 0.07).translate(0, 4.319, 0));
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
  const milky = mix(color(0x777469), color(0xcacfd5), base);
  const day = milky.add(u.uSunColor.mul(lit.mul(0.54).add(glint.mul(0.83))));
  const opal = mix(color(0xffbc68), color(0xffebc8), center).mul(center.mul(1.86).add(0.83));
  m.colorNode = mix(day, opal, smoothstep(0.4, 1.1, u.uInteriorGlow));
  return m;
}
