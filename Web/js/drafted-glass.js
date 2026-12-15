// Match the windows of the procedural houses. Preserve the draft's
// sash sizes, physical muntins and shutters during the city merge.
import * as THREE from 'three/webgpu';
import {
  attribute, cameraPosition, dot, float, fwidth, mix, normalWorldGeometry,
  max, normalize, positionWorld, smoothstep, step, uv, vec2, vec3
} from 'three/tsl';
import { houseGlass } from './house-glass.js';
import { cityUniforms } from './tsl-materials.js';
import { localReflections } from './street-reflections.js';
import { tex } from './drafted/generator.js';

export function tagPane(o, g) {
  if (!o.material.map || o.geometry.type !== 'PlaneGeometry' || o.material.map !== tex('glass')) return false;
  const { width, height } = o.geometry.parameters;
  const e = o.matrixWorld.elements;
  const key = Math.sin(e[12] * 8.331 + e[13] * 4.11 + e[14] * 1.37) * 35843.7;
  const salt = o.userData.doorLight ? .66 + .32 * (key - Math.floor(key)) : key - Math.floor(key);
  const data = new Float32Array(g.attributes.position.count * 4);
  const bottom = o.position.y - .5 * height;
  for (let i = 0; i < data.length; i += 4) {
    data[i] = width;
    data[i + 1] = height;
    data[i + 2] = salt;
    data[i + 3] = bottom;
  }
  g.setAttribute('sash', new THREE.BufferAttribute(data, 4));
  return true;
}

export function sashMaterial() {
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: .27, metalness: .07 });
  const rect = attribute('sash', 'vec4');
  const salt = rect.z;
  const dusk = smoothstep(.7, 1.45, cityUniforms.uInteriorGlow);
  const lamp = step(.60, salt).mul(dusk);
  const wash = mix(vec3(.026, .040, .052), vec3(.109, .151, .197), uv().y);
  mat.colorNode = localReflections ? wash.mul(.13) : wash;
  // The plane's U axis points right seen from outside. The room
  // shader measures along the normal crossed with world up.
  const x = float(.5).sub(uv().x).mul(rect.x), y = uv().y.mul(rect.y);
  const normal = normalWorldGeometry;
  mat.emissiveNode = localReflections ? houseGlass(cityUniforms, {
    mask: float(1), x, y, bottom: float(0), top: rect.y, hw: rect.x.mul(.5),
    normal, eye: normalize(positionWorld.sub(cameraPosition)), tangent: vec3(normal.z.negate(), 0, normal.x),
    height: rect.w.add(y), salt, lamp, dusk, fw: vec2(fwidth(x), fwidth(y)), trim: vec3(.63, .58, .50)
  }) : vec3(.47, .31, .17).mul(lamp);
  return mat;
}

// Carry an offset to the nearest lantern through the merge. A
// continuous falloff across a wall, its door, trim and porch costs no
// new lights, meshes, shadow passes or draw calls.
export function porchOffsets(g, lamps, finish) {
  const p = g.attributes.position;
  const data = new Int16Array(p.count * 4);
  const scale = 32767 / 48;
  if (lamps?.length) {
    const v = new THREE.Vector3();
    let best, dist = Infinity;
    g.computeBoundingBox();
    g.boundingBox.getCenter(v);
    for (const lamp of lamps) {
      const d = lamp.distanceToSquared(v);
      if (d < dist) { best = lamp; dist = d; }
    }
    if (g.boundingBox.distanceToPoint(best) < 2.1) {
      for (let i = 0; i < p.count; ++i) {
        v.fromBufferAttribute(p, i).sub(best).clampScalar(-48, 48);
        data[4 * i] = Math.round(v.x * scale);
        data[4 * i + 1] = Math.round(v.y * scale);
        data[4 * i + 2] = Math.round(v.z * scale);
        data[4 * i + 3] = finish?.getZ(i) === 1 ? 32767 : 16384;
      }
    }
  }
  g.setAttribute('lantern', new THREE.Int16BufferAttribute(data, 4, true));
}

export function porchMaterial(m) {
  const mat = new THREE.MeshStandardNodeMaterial({ side: m.side, map: m.map, flatShading: m.flatShading });
  const light = attribute('lantern', 'vec4');
  const offset = light.xyz.mul(vec3(48, 40, 48));
  const d2 = dot(offset, offset);
  const hood = smoothstep(.07, .4, offset.y).mul(-.86).add(1);
  const reach = smoothstep(.68, 2.4, d2).oneMinus().div(d2.mul(8.1).add(1));
  const night = smoothstep(.35, 1.3, cityUniforms.uInteriorGlow);
  const paint = max(attribute('color', 'vec3'), vec3(.07));
  const pool = paint.mul(vec3(1.42, .86, .37)).mul(hood).mul(reach);
  mat.emissiveNode = mix(pool, vec3(3.2, 1.86, .65), step(.76, light.w)).mul(night).mul(step(.1, light.w));
  return mat;
}
