// Architectural fittings for the authored houses. Build in the same
// coordinates as the photo draft, then batch with its opaque trim.
import * as THREE from 'three/webgpu';
import { metalwork } from './metalwork.js';
import { entryDoor } from './drafted-door.js';
import { tex } from './drafted/generator.js';

const trim = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: .7, side: THREE.DoubleSide });
let masonry;

// Map the coursing in metres. Successive retaining wall sections
// share UVs even though their tops step down with the terrain.
export function stoneBase(model, b) {
  const mid = model.userData.center;
  const { x, z, w, d, h, y } = b;
  masonry ||= new THREE.MeshStandardNodeMaterial({
    vertexColors: true, map: tex('stone'), roughness: .92, side: THREE.DoubleSide
  });
  const g = new THREE.BoxGeometry(w, h, d);
  const { position: p, normal, uv } = g.attributes;
  const rgb = new Float32Array(3 * p.count);
  const tint = new THREE.Color(b.color || '#aaa69e');
  for (let i = 0; i < p.count; ++i) {
    const sx = x + w / 2 + p.getX(i), sy = y + h / 2 + p.getY(i), sz = z + d / 2 - p.getZ(i);
    uv.setXY(i, normal.getX(i) ? sz : sx, normal.getY(i) ? sz : sy);
    const shade = normal.getY(i) > .5 ? 1 : p.getY(i) > 0 ? .91 : .57;
    rgb.set([tint.r * shade, tint.g * shade, tint.b * shade], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
  const f = new THREE.Mesh(g, masonry);
  f.position.set(x + w / 2 - mid.x, y + h / 2, mid.z - z - d / 2);
  f.castShadow = f.receiveShadow = true;
  model.add(f);
}

function balusters(a, mid, p, full) {
  const { x, z, nx, nz, length, tread, riser, top, width } = p;
  const iron = 0x353739, paint = 0x242629;
  const hand = .91 - riser / 2;
  for (const sign of [-1, 1]) {
    const u = sign * (width * .5 - .066);
    const point = (d, y) => [x + nx * d - nz * u - mid.x, y, mid.z - (z + nz * d + nx * u)];
    const slope = d => top - riser * d / tread;
    const N = Math.ceil(length / 1.14);
    for (let k = 0; k <= N; ++k) {
      const d = .066 + (length - .132) * k / N;
      const base = top - Math.ceil(d / tread) * riser;
      const [X, , Z] = point(d, base);
      const y = slope(d) + hand;
      a.box(.05, y - base + .02, .05, X, (y + base) * .5, Z, paint);
      a.box(.102, .025, .102, X, base + .01, Z, iron);
      if (full) a.box(.07, .045, .07, X, y - .087, Z, iron);
    }
    for (const h of [hand, .126]) {
      const e = h === hand ? .101 : -.06;
      a.rod(point(-e, slope(-e) + h), point(length + e, slope(length + e) + h),
        h === hand ? .033 : .017, h === hand ? iron : paint, undefined, h === hand ? 7 : 4);
    }
    if (!full) continue;
    const count = Math.ceil(length / .125);
    for (let k = 1; k < count; ++k) {
      const d = length * k / count;
      if (Math.abs(d - (.066 + (length - .132) * Math.round(d * N / length) / N)) < .049) continue;
      a.box(.017, hand - .12, .017, ...point(d, slope(d) + (hand + .126) / 2), iron);
    }
  }
}

export function dressEntry(model, plan, full) {
  for (const b of plan.stone) stoneBase(model, b);
  const a = metalwork(), mid = model.userData.center;
  for (const o of plan.spec.openings) if (o.kind === 'door') entryDoor(model, a, plan.spec, o, full);
  for (const p of plan.flights) if (p.n >= 4) balusters(a, mid, p, full);
  const g = a.geometry();
  if (!g.attributes.position.count) return;
  g.deleteAttribute('uv');
  const f = new THREE.Mesh(g, trim);
  f.castShadow = f.receiveShadow = true;
  model.add(f);
}
