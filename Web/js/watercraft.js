// Shared fittings, parametric surfaces and wet finishes for the boats on the Huron.
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { attribute, mix, positionGeometry, smoothstep, texture, vec2, vec3 } from 'three/tsl';
import { bikeParts as parts } from './motorcycles.js';
import { dropletTile, bumpNormal } from './surface-tile.js';

const TAU = 2 * Math.PI;
const MATTE = { rough: .79 };
const V = p => new THREE.Vector3(...p);

function grid(n, m, sample, reverse = false, loop = false) {
  const p = [], index = [], stride = loop ? n : n + 1;
  for (let j = 0; j <= m; j++) for (let i = 0; i < stride; i++) {
    p.push(...sample(i / n, j / m, i, j));
    if (!j || i === n) continue;
    const a = (j - 1) * stride + i, b = a + stride, c = (j - 1) * stride + (i + 1) % stride, d = c + stride;
    if (reverse) index.push(a, c, b, c, d, b);
    else index.push(a, b, c, c, b, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

function line(b, points, radius, tint, finish = MATTE, loop = false, segments = points.length * 2) {
  const path = new THREE.CatmullRomCurve3(points.map(V), loop);
  b.add(new THREE.TubeGeometry(path, segments, radius, radius <= .008 ? 4 : 6, loop), tint, finish);
}
function pad(b, w, h, d, x, y, z, tint, finish = MATTE, radius = .005, yaw = 0) {
  const g = new RoundedBoxGeometry(w, h, d, 1, radius);
  b.add(g.rotateY(yaw).translate(x, y, z), tint, finish);
}
function ringPoints(count, point) {
  return Array.from({ length: count }, (_, i) => point(TAU * i / count));
}

function coating(paint) {
  const mat = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide });
  const part = attribute('motoPart', 'vec4');
  const p = positionGeometry;
  const tap = texture(dropletTile(), p.xz.add(p.y.mul(vec2(.67, -.84))).mul(2.42));
  const damp = smoothstep(.16, .9, tap.r).mul(smoothstep(.36, .58, part.w).oneMinus());
  const fleck = tap.g.sub(.5);
  mat.colorNode = attribute('color', 'vec3').mul(mix(vec3(1), paint, part.x))
    .mul(fleck.mul(.064).add(1).sub(damp.mul(.22)));
  mat.roughnessNode = mix(part.w.add(tap.b.sub(.5).mul(.049)), .08, damp);
  mat.metalnessNode = part.z;
  mat.normalNode = bumpNormal(damp.mul(.00135).add(fleck.mul(.00008)));
  return mat;
}

// Every boat of a kind shares the same geometry and bead map.
const shapes = new Map();
function shape(build, name) {
  let geo = shapes.get(name);
  if (!geo) {
    const b = parts(false);
    build(b);
    shapes.set(name, geo = mergeGeometries(b.parts));
  }
  return geo;
}
function mesh(build, name, mat) {
  const object = new THREE.Mesh(shape(build, name), mat);
  object.name = name;
  object.castShadow = object.receiveShadow = true;
  return object;
}

export { grid, line, pad, ringPoints, shape, mesh, coating };
