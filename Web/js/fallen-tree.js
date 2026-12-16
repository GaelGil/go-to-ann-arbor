// A sapling's branches fold into the ground as it lands. Draw the
// trunk and crown separately up close so the wood under the wheels
// stays round. Both draws reuse the original vertex and index buffers.
import * as THREE from 'three/webgpu';

export function fallenTree(group, model, material, end, shadows) {
  function part(name, first, count) {
    const g = new THREE.BufferGeometry();
    for (const [key, a] of Object.entries(model.attributes)) g.setAttribute(key, a);
    g.setIndex(model.index);
    g.setDrawRange(first, count);
    g.boundingBox = model.boundingBox;
    g.boundingSphere = model.boundingSphere;
    const tint = new THREE.InstancedBufferAttribute(new Float32Array(4), 4);
    g.setAttribute('aTreeData', tint);
    const mesh = new THREE.InstancedMesh(g, material, 1);
    mesh.name = name;
    mesh.visible = false;
    mesh.castShadow = shadows;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  }
  const trunk = part('FallenTrunk', 0, end);
  const crown = part('FallenCrown', end, model.index.count - end);
  const parts = [trunk, crown];
  function show(visible, data, i) {
    for (const mesh of parts) {
      mesh.visible = visible;
      if (!visible) continue;
      const a = mesh.geometry.attributes.aTreeData;
      a.setXYZW(0, data[i], data[i + 1], data[i + 2], data[i + 3]);
      a.needsUpdate = true;
    }
  }
  function pose(stem, brush) {
    for (const mesh of parts) {
      mesh.setMatrixAt(0, mesh === trunk ? stem : brush);
      mesh.instanceMatrix.needsUpdate = true;
      mesh.boundingSphere = null;
    }
  }
  function dispose() {
    for (const mesh of parts) {
      mesh.removeFromParent();
      const g = mesh.geometry;
      for (const key of Object.keys(model.attributes)) g.deleteAttribute(key);
      g.setIndex(null);
      g.dispose();
      mesh.dispose();
    }
  }
  return { show, pose, dispose };
}

// Squash towards the plane of the slope. Keep the roots of the
// branches near the stem and spread the lighter twigs out sideways.
export function foldBranches(m, tree) {
  const { dx, dz, log } = tree;
  const t = Math.min(1, Math.max(0, (tree.angle - log.rest + .54) / .51));
  const press = t * t * (3 - 2 * t) * .94;
  const a = m.elements;
  const base = tree.g + log.rise;
  for (let i = 0; i < 16; i += 4) {
    const along = dx * a[i] + dz * a[i + 2];
    const cross = dz * a[i] - dx * a[i + 2];
    const rise = i === 12 ? base : log.slope * along;
    a[i + 1] += press * (rise - a[i + 1]);
    if (i < 12) {
      a[i] += dz * cross * .14 * press;
      a[i + 2] -= dx * cross * .14 * press;
    }
  }
  return m;
}
