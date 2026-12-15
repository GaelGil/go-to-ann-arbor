// The still meshes of a part that share a material (and their shadows, draw order and place) drawn as one: each mesh
// is still culled on its own, by the camera, its distance and its own visibility, but its triangles are a range of one
// merged geometry, and the ranges of all those in sight go to the GPU in a single multi-draw (three-fork's
// `multiRange`: RenderList.pushMultiRange). A draw costs the renderer far more than its triangles do; the GPU draws no
// more than it did. Only for a part that never changes once built (main.js `still`): the meshes' own vertex data is let
// go as they're merged, so a mesh can't be drawn on its own afterwards.
import * as THREE from 'three/webgpu';

// (a key for each material object: one made with Object.create from another shares its id)
const keys = new WeakMap();
let lastKey = 0;
const materialKey = (m) => keys.get(m) ?? (keys.set(m, ++lastKey), lastKey);

function signature(g) {
  return Object.entries(g.attributes).map(([k, a]) => `${k}${a.itemSize}${a.normalized ? 'n' : ''}${a.array.constructor.name}`)
    .sort().join(',') + (g.index ? ':i' : ':p');
}

function mergeable(o, users) {
  const g = o.geometry, m = o.material;
  return o.isMesh && !o.isInstancedMesh && !o.isBatchedMesh && !o.isSkinnedMesh && !o.multiRange && !o.userData.keepArrays && m && !Array.isArray(m) &&
    !m.transparent && g?.attributes.position && users.get(g) === 1 && !g.userData.shared && !g.userData.keepArrays && !g.groups.length &&
    !Object.keys(g.morphAttributes).length && !o.onBeforeRender?.length && !o.onAfterRender?.length &&
    Object.values(g.attributes).every((a) => !a.isInterleavedBufferAttribute && !a.isInstancedBufferAttribute && a.array.length === a.count * a.itemSize && a.array.length) &&
    !(g.drawRange.start > 0 || g.drawRange.count < (g.index ?? g.attributes.position).count);
}

// A few single meshes extend across the entire city. Let the frustum
// reject their parts separately. Only their index ranges differ, all
// normals and colours along a tile boundary remain shared. This runs
// after making the shadow copies and before merging the visible parts.
function tileDraws(mesh) {
  const source = mesh.geometry, cell = mesh.userData.drawCell;
  const pos = source.attributes.position, index = source.index?.array;
  const count = index ? index.length : pos.count;
  const cells = new Map(), tiles = [], owners = new Uint32Array(count / 3);
  const p = pos.array;
  for (let i = 0; i < count; i += 3) {
    const a = (index ? index[i] : i) * 3;
    const b = (index ? index[i + 1] : i + 1) * 3;
    const c = (index ? index[i + 2] : i + 2) * 3;
    const x = Math.floor((p[a] + p[b] + p[c]) / (3 * cell));
    const z = Math.floor((p[a + 2] + p[b + 2] + p[c + 2]) / (3 * cell));
    const key = x * 65536 + z;
    let tile = cells.get(key);
    if (!tile) {
      tile = { number: tiles.length, count: 0, bounds: new THREE.Box3(), indices: null };
      cells.set(key, tile);
      tiles.push(tile);
    }
    owners[i / 3] = tile.number;
    tile.count += 3;
  }
  if (tiles.length < 2) return;
  for (const t of tiles) {
    t.indices = new Uint32Array(t.count);
    t.count = 0;
  }
  const point = new THREE.Vector3();
  for (let i = 0; i < count; i += 3) {
    const tile = tiles[owners[i / 3]];
    for (let j = i; j < i + 3; j++) {
      const k = index ? index[j] : j;
      tile.indices[tile.count++] = k;
      tile.bounds.expandByPoint(point.fromBufferAttribute(pos, k));
    }
  }
  const parent = mesh.parent;
  for (const t of tiles) {
    const g = new THREE.BufferGeometry();
    for (const name in source.attributes) g.setAttribute(name, source.attributes[name]);
    g.setIndex(new THREE.BufferAttribute(t.indices, 1));
    g.boundingBox = t.bounds;
    g.boundingSphere = t.bounds.getBoundingSphere(new THREE.Sphere());
    const piece = new THREE.Mesh(g, mesh.material);
    piece.name = mesh.name;
    piece.castShadow = mesh.castShadow;
    piece.receiveShadow = mesh.receiveShadow;
    piece.renderOrder = mesh.renderOrder;
    piece.layers.mask = mesh.layers.mask;
    piece.visible = mesh.visible;
    piece.frustumCulled = mesh.frustumCulled;
    piece.position.copy(mesh.position);
    piece.quaternion.copy(mesh.quaternion);
    piece.scale.copy(mesh.scale);
    piece.userData.terrain = mesh.userData.terrain;
    parent.add(piece);
  }
  mesh.removeFromParent();
  source.dispose();
}

// Answers the merged meshes made (not in the scene: three draws them in place of their pieces)
export function multiRange(root, renderer) {
  if (!renderer?.backend?.isWebGLBackend || !renderer.backend.hasFeature?.('WEBGL_multi_draw')) return [];
  const wide = [];
  root.traverse(o => { if (o.userData.drawCell) wide.push(o); });
  for (const mesh of wide) tileDraws(mesh);
  root.updateMatrixWorld(true);
  const users = new Map();
  // Several geometries can refer to the very same attribute. For
  // example, the pieces of the surrounding countryside have different
  // indices into a single terrain grid. Keep every buffer until its
  // last reader has finished, including any unmerged meshes.
  const countUse = a => users.set(a, (users.get(a) || 0) + 1);
  root.traverse((o) => {
    const g = o.geometry;
    if (!g) return;
    countUse(g);
    if (g.index) countUse(g.index);
    for (const name in g.attributes) countUse(g.attributes[name]);
  });
  const sets = new Map();
  root.traverse((o) => {
    if (!mergeable(o, users)) return;
    const key = [materialKey(o.material), o.castShadow, o.receiveShadow, o.renderOrder, o.frustumCulled, signature(o.geometry), ...o.matrixWorld.elements].join('|');
    if (!sets.has(key)) sets.set(key, []);
    sets.get(key).push(o);
  });
  const made = [];
  for (const list of sets.values()) {
    if (list.length < 2) continue;
    const first = list[0], names = Object.keys(first.geometry.attributes), indexed = !!first.geometry.index;
    let verts = 0, idx = 0;
    // Share a vertex block only if *every* attribute is the same.
    // Pieces with common positions but different normals or colours
    // must still be copied separately.
    const offsets = new Map();
    const bases = list.map(({ geometry: g }) => {
      const key = indexed && users.get(g.attributes.position) > 1
        ? names.map(n => g.attributes[n].id).join(',') : g;
      if (indexed) idx += g.index.count;
      if (!offsets.has(key)) {
        offsets.set(key, verts);
        verts += g.attributes.position.count;
      }
      return offsets.get(key);
    });
    const geo = new THREE.BufferGeometry();
    for (const n of names) {
      const a = first.geometry.attributes[n];
      geo.setAttribute(n, new THREE.BufferAttribute(new a.array.constructor(verts * a.itemSize), a.itemSize, a.normalized));
    }
    const index = indexed ? new Uint32Array(idx) : null;
    const mesh = new THREE.Mesh(geo, first.material);
    let copied = 0, i = 0;
    for (let j = 0; j < list.length; j++) {
      const o = list[j], v = bases[j];
      const g = o.geometry, count = g.attributes.position.count;
      if (v === copied) {
        for (const n of names) geo.attributes[n].array.set(g.attributes[n].array, v * g.attributes[n].itemSize);
        copied += count;
      }
      if (indexed) {
        const src = g.index.array;
        for (let k = 0; k < src.length; k++) index[i + k] = src[k] + v;
        o.multiRange = { mesh, start: i * 4, count: src.length };
        i += src.length;
      } else {
        o.multiRange = { mesh, start: v, count };
      }
      // (its bounds, which three culls it by, kept; its vertex data, now in the merged geometry, let go)
      if (!g.boundingSphere) g.computeBoundingSphere();
      if (!g.boundingBox) g.computeBoundingBox();
      for (const a of [...Object.values(g.attributes), g.index]) {
        if (!a) continue;
        const remaining = users.get(a) - 1;
        if (remaining) users.set(a, remaining);
        else a.array = new a.array.constructor(0);
      }
    }
    if (indexed) geo.setIndex(new THREE.BufferAttribute(index, 1));
    geo.computeBoundingSphere();
    mesh.isMultiRangeMesh = true;
    mesh.name = `${first.name || 'Still'} (${list.length} merged)`;
    mesh.castShadow = first.castShadow;
    mesh.receiveShadow = first.receiveShadow;
    mesh.renderOrder = first.renderOrder;
    mesh.matrixAutoUpdate = mesh.matrixWorldAutoUpdate = false;
    mesh.matrix.copy(first.matrixWorld);
    mesh.matrixWorld.copy(first.matrixWorld);
    made.push(mesh);
  }
  return made;
}

// The renderer the merges are for (main.js, once it's made)
let current = null;
export function setMultiRangeRenderer(renderer) { current = renderer; }

// Instanced meshes that share a material, a geometry's shape (all but their own instanced attributes) and their
// shadows, drawn as one: each is still culled on its own and keeps its own instances, which it may change at any time,
// and three draws them all with one program and one set of bindings, a plain instanced draw call for each in sight
// (three-fork: WebGLBackend._drawMultiRangeInstances). Answers the merged meshes made.
const instancedMerges = new Map();
export function multiRangeInstanced(meshes) {
  if (!current?.backend?.isWebGLBackend) return [];
  const made = [];
  for (const o of meshes) {
    const g = o.geometry, m = o.material;
    if (!o.isInstancedMesh || o.multiRange || !m || Array.isArray(m) || m.transparent || o.instanceColor || !g.index || g.groups.length) continue;
    const shared = Object.keys(g.attributes).filter((k) => !g.attributes[k].isInstancedBufferAttribute);
    const own = Object.keys(g.attributes).filter((k) => g.attributes[k].isInstancedBufferAttribute).sort();
    if (own.some((k) => g.attributes[k].isInterleavedBufferAttribute)) continue;
    o.updateMatrixWorld();
    const key = [materialKey(m), o.castShadow, o.receiveShadow, o.renderOrder, g.index.id, ...shared.map((k) => g.attributes[k].id), '|', ...own, ...o.matrixWorld.elements].join(',');
    let mesh = instancedMerges.get(key)?.deref();
    if (!mesh) {
      const geo = new THREE.BufferGeometry();
      for (const k of shared) geo.setAttribute(k, g.attributes[k]);
      for (const k of own) { const a = g.attributes[k]; geo.setAttribute(k, new THREE.InstancedBufferAttribute(new a.array.constructor(a.itemSize), a.itemSize, a.normalized)); }
      geo.setIndex(g.index);
      geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);
      // (more matrices than a uniform block holds, so three reads them as instanced attributes, which each piece's own
      // then stand in for; one drawn by three, none really)
      mesh = new THREE.InstancedMesh(geo, m, 4096);
      mesh.count = 1;
      mesh.isMultiRangeMesh = true;
      mesh.multiRangeInstanced = own;
      mesh.name = `${o.name.replace(/_-?\d+,-?\d+$/, '')} (merged)`;
      mesh.castShadow = o.castShadow;
      mesh.receiveShadow = o.receiveShadow;
      mesh.renderOrder = o.renderOrder;
      mesh.matrixAutoUpdate = mesh.matrixWorldAutoUpdate = false;
      mesh.matrix.copy(o.matrixWorld);
      mesh.matrixWorld.copy(o.matrixWorld);
      instancedMerges.set(key, new WeakRef(mesh));
      made.push(mesh);
    }
    o.multiRange = { mesh, instanced: true };
  }
  return made;
}
