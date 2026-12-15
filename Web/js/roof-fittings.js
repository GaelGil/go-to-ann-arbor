// Low roof furniture, batched with the architectural detail stream. All
// shapes are built once in a unit footprint with their foot at y = 0.
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { abs, attribute, color, fract, fwidth, length, max, mix, positionGeometry, smoothstep, vec2 } from 'three/tsl';

function kit(draw) {
  const parts = [];
  function put(g, tint, x, y, z) {
    const c = new THREE.Color(tint);
    const colors = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < colors.length; i += 3) c.toArray(colors, i);
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    parts.push(g.translate(x, y, z));
  }
  const box = (tint, x, y, z, w, h, d, pitch = 0) =>
    put(new THREE.BoxGeometry(w, h, d).rotateX(pitch), tint, x, y, z);
  const cap = (tint, x, y, z, top, base, h) => {
    const g = new THREE.CylinderGeometry(top, base, h, 12, 1, true);
    put(g.scale(1 / 2.8, 1, 1), tint, x, y, z);
  };
  draw(box, cap);
  const merged = mergeGeometries(parts);
  for (const g of parts) g.dispose();
  return merged;
}

function vents(box, cap) {
  // Two upblast exhaust cowls and a folded sheet-metal duct between them.
  box(0x343637, 0, 0.092, 0, 0.86, 0.20, 0.52);
  box(0x858883, 0, 0.29, 0, 0.81, 0.22, 0.43);
  for (const x of [-0.09, 0.09]) box(0x505458, x, 0.30, 0, 0.009, 0.24, 0.45);
  for (const x of [-0.29, 0.29]) {
    box(0x626461, x, 0.24, 0, 0.32, 0.5, 0.9);
    box(0xb3b6b5, x, 0.51, 0, 0.342, 0.081, 0.958);
    cap(0x303638, x, 0.69, 0, 0.3, 0.32, 0.32);
    cap(0x9a9c98, x, 0.82, 0, 0.416, 0.435, 0.22);
    cap(0xd6d7cb, x, 0.956, 0, 0.28, 0.417, 0.066);
    cap(0x232528, x, 0.955, 0, 0, 0.284, 0.08);
  }
}

function skylight(box) {
  box(0x353a3d, 0, 0.13, 0, 1, 0.28, 1);
  box(0xa4a393, 0, 0.33, 0, 0.974, 0.16, 0.97);
  for (const side of [-1, 1]) {
    const tilt = Math.atan(0.74) * side;
    box(0x2c4754, 0, 0.57, side * 0.235, 0.96, 0.075, 0.584, tilt);
    for (let i = -2; i <= 2; i++) {
      box(0xa9aeab, i * 0.237, 0.63, side * 0.235, 0.014, 0.115, 0.62, tilt);
    }
    box(0x858882, 0, 0.43, side * 0.476, 0.984, 0.09, 0.035);
    box(0x27343c, side * 0.475, 0.51, 0, 0.012, 0.25, 0.49);
  }
  box(0xc8c7c0, 0, 0.81, 0, 0.979, 0.09, 0.055);
}

// Package air handlers. Keep the original cabinet footprint and
// instance origin. The recessed coil, door, plinth and ventilated
// casing are visible from the next building as well as from the air.
export function airHandler() {
  const geo = kit((box) => {
    box(0x272b2d, 0, 0.048, 0, 0.945, 0.10, 0.96);
    box(0x777b80, 0, 0.149, 0, 0.98, 0.102, 0.974);
    box(0x232932, -0.098, 0.519, 0, 0.769, 0.66, 0.935);
    box(0x909593, 0.39, 0.506, 0, 0.193, 0.67, 0.964);
    box(0x686c6e, 0, 0.814, 0, 0.99, 0.065, 0.988);
    box(0xa3a4a1, 0, 0.89, 0, 0.977, 0.094, 0.971);
    box(0xb2b6b6, 0, 0.956, 0, 1, 0.047, 1);
    for (const s of [-1, 1]) {
      for (const x of [-0.471, -0.089, 0.291]) {
        box(0xa6a7a2, x, 0.50, 0.48 * s, 0.024, 0.63, 0.032);
      }
      box(0x333536, 0.341, 0.475, 0.487 * s, 0.012, 0.116, 0.021);
      box(0xe4e6dc, 0.424, 0.645, 0.483 * s, 0.066, 0.109, 0.006);
      box(0xd78636, 0.424, 0.677, 0.488 * s, 0.066, 0.032, 0.006);
      for (let i = 0; i < 8; i++) {
        box(0x656e70, -0.088, 0.236 + i * 0.074, s * 0.471, 0.755, 0.033, 0.038, s * 0.69);
      }
    }
    // A drip edge and cross braces above the two fan wells.
    for (const x of [-0.228, 0.228]) {
      box(0x929694, x, 0.995, 0, 0.011, 0.029, 0.51);
      box(0x929694, x, 0.995, 0, 0.381, 0.029, 0.013);
    }
  }).translate(0, -0.5, 0);
  const mat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, metalness: 0.3 });
  const p = positionGeometry;
  const radius = length(vec2(abs(p.x).sub(0.228), p.z.mul(0.73)));
  const aa = max(fwidth(radius), 0.002);
  const top = smoothstep(0.475, 0.478, p.y).mul(smoothstep(0.486, 0.482, p.y));
  const fan = smoothstep(aa.add(0.18), aa.negate().add(0.18), radius).mul(top);
  const rings = abs(fract(radius.mul(43)).sub(0.5));
  const grille = mix(smoothstep(0.19, 0.04, rings), 0.23, smoothstep(0.003, 0.014, aa));
  const hub = max(smoothstep(0.04, 0.029, radius), smoothstep(0.153, 0.166, radius));
  const well = mix(color(0x242931), color(0xb9bdbe), max(grille, hub));
  mat.colorNode = mix(color(0xffffff), well, fan);
  mat.roughnessNode = mix(0.46, 0.89, fan);
  return { geo, mat };
}

function flashing(box) {
  box(0x454244, 0, 0.38, 0, 0.999, 0.87, 0.84);
  box(0x999d9e, 0, 0.88, 0, 1, 0.24, 1);
}

export function roofFittings(group, glow, flagRange) {
  const metal = new THREE.MeshStandardNodeMaterial({ vertexColors: true, metalness: 0.38, roughness: 0.49 });
  const glass = new THREE.MeshStandardNodeMaterial({ vertexColors: true, metalness: 0.46 });
  const tint = attribute('color', 'vec3');
  const pane = smoothstep(0.035, 0.061, tint.b.sub(tint.r));
  glass.roughnessNode = mix(0.47, 0.125, pane);
  glass.emissiveNode = color(0xffbd78).mul(pane).mul(glow).mul(0.092);
  const pool = (name, make, mat, capacity) => {
    const mesh = new THREE.InstancedMesh(kit(make), mat, capacity);
    mesh.name = name;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    group.add(mesh);
    return mesh;
  };
  const rims = pool('RoofFlashing', flashing, metal, 2400);
  const ducts = pool('RoofVents', vents, metal, 510);
  const lights = pool('RoofSkylights', skylight, glass, 250);
  const sets = [rims, ducts, lights];
  const obj = new THREE.Object3D();
  function place(mesh, item) {
    if (mesh.count >= mesh.instanceMatrix.count) return;
    obj.rotation.y = item.ry;
    obj.position.set(item.x, item.y, item.z);
    obj.scale.set(item.w, item.h, item.d);
    obj.updateMatrix();
    mesh.setMatrixAt(mesh.count++, obj.matrix);
  }
  return function stream(nearby, away) {
    for (const mesh of sets) mesh.count = 0;
    for (const block of nearby) {
      const distance2 = away(block);
      if (distance2 > 370 * 370) break; // nearest first, for either player
      if (block.roofTrim) for (const edge of block.roofTrim) place(rims, edge);
      if (!block.plant) continue;
      // The half-metre cowls disappear well before the glazing or the roof line.
      for (const item of block.plant) {
        const range = item.skylight ? 315 : 225;
        if (distance2 < range * range) place(item.skylight ? lights : ducts, item);
      }
    }
    for (const mesh of sets) {
      mesh.visible = mesh.count > 0;
      flagRange(mesh.instanceMatrix, mesh.count);
    }
  };
}
