import * as THREE from 'three/webgpu';
import { attribute, mix, smoothstep, step, texture, uv } from 'three/tsl';
import { cityUniforms } from './tsl-materials.js';
import { metalwork } from './metalwork.js';
import { plate, guide, stopArt } from './stop-art.js';
import { TIER } from './device-tier.js';

const steel = { metal: .65, rough: .37 }, enamel = { metal: .29, rough: .44 };
const flint = 0x293b46, cast = 0x52616c, silver = 0xbbc3c9;
const sign = { metal: .07, rough: .56, kind: 1 }, paper = { metal: .08, rough: .32, kind: 1 };

function post(fine) {
  const b = metalwork(), { box, rod, face } = b;
  const shaft = (from, to, r, col, end = r, f = enamel) =>
    rod([0, from, 0], [0, to, 0], r, col, f, fine ? 10 : 6, end, false);
  shaft(-.03, .39, .075, flint, .058);
  shaft(.38, 3.037, .045, cast);
  rod([0, 2.987, 0], [0, 3.038, 0], .053, flint, enamel, 10);
  rod([0, 3.038, 0], [0, 3.068, 0], .053, silver, steel, 10, .018);
  if (fine) {
    box(.212, .057, .212, 0, .163, 0, cast, steel);
    for (const x of [-.077, .077]) for (const z of [-.077, .077]) {
      rod([x, .187, z], [x, .212, z], .016, silver, steel, 6);
    }
    shaft(.34, .395, .072, silver, .057, steel);
    shaft(.58, .67, .046, 0xdde0d1);
    shaft(.688, .707, .046, 0xdde0d1);
  }
  // Double-faced enamel flag on two stub brackets. The reverse
  // has its own UV winding so the type reads from either direction.
  box(.578, .91, .028, .365, 2.545, 0, cast, steel);
  for (const y of [2.165, 2.922]) {
    shaft(y - .035, y + .035, .053, silver, .053, steel);
    box(.12, .044, .038, .073, y, 0, silver, steel);
  }
  for (const s of [1, -1]) {
    const a = .365 - s * .282, d = .365 + s * .282, z = s * .016;
    face([a, 2.098, z], [d, 2.098, z], [d, 2.992, z], [a, 2.992, z], 0xffffff, sign, plate);
    if (fine) for (const y of [2.165, 2.922]) rod([.107, y, z], [.107, y, s * .025], .011, silver, steel);
  }
  // A lockable case at eye height, opening onto the sidewalk.
  box(.076, .67, .397, .082, 1.562, 0, flint, enamel);
  box(.012, .636, .364, .122, 1.562, 0, silver, steel);
  const p = (s, y) => [.13, y, -s * .174];
  face(p(-1, 1.256), p(1, 1.256), p(1, 1.868), p(-1, 1.868), 0xffffff, paper, guide);
  if (fine) {
    box(.099, .022, .416, .085, 1.904, 0, cast, steel);
    box(.026, .054, .013, .12, 1.55, -.194, silver, steel);
    for (const y of [1.34, 1.77]) {
      rod([.115, y, .194], [.115, y + .065, .194], .011, silver, steel);
      shaft(y, y + .041, .054, silver, .054, steel);
      box(.024, .04, .31, .04, y + .02, 0, cast, steel);
    }
  }
  return b.geometry();
}

// All flags, fasteners, poles and guide cases share one instanced
// draw. A small floor to retroreflective whites keeps them readable
// in shadow and under a street lamp.
export function drawStops(group, slots) {
  const art = stopArt(), f = attribute('finish', 'vec4');
  const geo = post(TIER.name === 'full');
  const base = new THREE.InstancedBufferAttribute(new Float32Array(slots * 2), 2);
  geo.setAttribute('stopOffset', base);
  const m = new THREE.MeshStandardNodeMaterial();
  const ink = texture(art.map, uv().add(attribute('stopOffset', 'vec2'))).rgb;
  const printed = step(.002, f.b);
  m.colorNode = mix(attribute('color', 'vec3'), ink, printed);
  m.roughnessNode = f.r;
  m.metalnessNode = f.g;
  m.emissiveNode = ink.mul(printed).mul(smoothstep(.42, 1.24, cityUniforms.uInteriorGlow).mul(.16).add(.055));
  m.addEventListener('dispose', () => art.map.dispose());
  const mesh = new THREE.InstancedMesh(geo, m, slots);
  mesh.name = 'BusStopSigns';
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.visible = false;
  mesh.count = 0;
  group.add(mesh);
  return visible => {
    art.assign(visible);
    for (let i = 0; i < visible.length; ++i) {
      const st = visible[i];
      mesh.instanceMatrix.array.set(st.m, i * 16);
      art.offset(st, base, i);
    }
    mesh.count = visible.length;
    mesh.visible = !!mesh.count;
    if (mesh.visible) {
      mesh.instanceMatrix.needsUpdate = base.needsUpdate = true;
      mesh.computeBoundingSphere();
    }
  };
}
