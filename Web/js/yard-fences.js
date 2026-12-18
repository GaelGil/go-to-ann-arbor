import * as THREE from 'three/webgpu';
import { asset } from './city-asset.js';
import { groundHeight } from './terrain.js';
import { LIFT } from './ground-lifts.js';
import { TIER } from './device-tier.js';
import { chainLinkMaterial } from './ball-diamonds.js';
import { createShrubs } from './trees.js';
import { dropBuffers } from './gpu-only.js';

// The fences and hedges between the houses' yards (Assets/Tools/build-yard-fences.py): along the lot lines the city's
// parcels share, behind the houses' fronts, where the USGS's aerial LiDAR shows a fence or a hedge standing (or, under
// the trees where it can't see, where the same lot's other lines have one), and OpenStreetMap's mapped ones. Drawn the
// way drafted-yards.js draws a drafted house's fences, post by post, in three draws a 500 m square: the wood and the
// steel posts and rails as boxes (one material, coloured by instance), the chain link's mesh (ball-diamonds.js) and the
// hedges in the trees' own leaves (trees.js createShrubs). The squares come and go with the player as the houses do,
// nearer on a phone, and each fence is solid in panels of 3 to 4 m: walked and run into, and leapt only by a big dog
// over a low one (its jump clears about 1.3 m), and knocked flat by a car going fast enough (knockdowns.js).

const SQ = 500;
// kinds as the builder writes them
const CEDAR = 0, PINE = 1, SILVER = 2, PICKET = 3, CHAIN = 4, HEDGE = 5;
const WOOD = ['#9a6a47', '#b99a6c', '#8d8982'];
const POST_STEP = 2.4, PANEL = 3.5;
// how near the squares are built and how far past that they're let go: a phone (or an Xbox) the nearest few blocks
const PHONE = TIER.name === 'phone';
const REACH = PHONE ? 300 : Math.min(TIER.stream || 600, 600);
const KEEP = REACH + (PHONE ? 120 : Math.min(TIER.keepBeyond ?? 120, 120));

// 'YFN1', squares, then each square's sx, sz (int16), count (uint32) and 12 bytes a fence (build-yard-fences.py)
function readFences(buf) {
  const view = new DataView(buf);
  if (view.getUint32(0, true) !== 0x314e4659) throw new Error('not YFN1');
  const squares = new Map();
  let at = 8;
  for (let s = view.getUint32(4, true); s > 0; s--) {
    const sx = view.getInt16(at, true), sz = view.getInt16(at + 2, true), n = view.getUint32(at + 4, true);
    at += 8;
    squares.set(sx * 100000 + sz, { sx, sz, bytes: new Uint8Array(buf, at, n * 12), n });
    at += n * 12;
  }
  return squares;
}

async function unzipped(url) {
  const packed = await asset(url);
  if (!packed) return null;
  const head = new Uint8Array(packed, 0, 2);
  return head[0] === 0x1f && head[1] === 0x8b
    ? await new Response(new Response(packed).body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
    : packed;
}

// One square's fences, decoded: { x0, z0, x1, z1, h, kind, width, seed, osm, bridged }
function fencesOf(sq) {
  const v = new DataView(sq.bytes.buffer, sq.bytes.byteOffset, sq.bytes.byteLength), out = [];
  const ox = sq.sx * SQ, oz = sq.sz * SQ;
  for (let i = 0; i < sq.n; i++) {
    const o = i * 12, k = v.getUint8(o + 9);
    out.push({ x0: ox + (v.getUint16(o, true) - 5000) / 100, z0: oz + (v.getUint16(o + 2, true) - 5000) / 100,
      x1: ox + (v.getUint16(o + 4, true) - 5000) / 100, z1: oz + (v.getUint16(o + 6, true) - 5000) / 100,
      h: v.getUint8(o + 8) / 10, kind: k & 15, osm: !!(k & 64), bridged: !!(k & 128), width: v.getUint8(o + 10) / 10,
      seed: v.getUint8(o + 11) / 255 });
  }
  return out;
}

const col = new THREE.Color();
function vary(hex, seed, amount = 0.08) {
  col.set(hex);
  const r = Math.sin(seed * 12.9898 + 1.7) * 43758.5453, f = 1 + ((r - Math.floor(r)) - 0.5) * 2 * amount;
  return new THREE.Color(Math.min(1, col.r * f), Math.min(1, col.g * f), Math.min(1, col.b * f));
}
const lawn = (x, z) => groundHeight(x, z) + LIFT.lawn;

// What a square's fences are made of: the boxes, the chain link, the hedges' pieces, and the panels a car knocks over
function collect(list) {
  const boxes = [], links = [], hedges = [], panels = [], solids = [];
  const box = (x, y, z, yaw, w, h, len, color, panel) => boxes.push({ x, y, z, yaw, w, h, len, color, panel });
  list.forEach((f, n) => {
    const dx = f.x1 - f.x0, dz = f.z1 - f.z0, len = Math.hypot(dx, dz);
    if (len < 0.5) return;
    const ux = dx / len, uz = dz / len, yaw = Math.atan2(ux, uz), h = f.h;
    const at = (t) => [f.x0 + ux * t, f.z0 + uz * t];
    if (f.kind === HEDGE) {
      // clipped pieces about 1.3 m long, each on the ground under it, solid to walkers and dogs (a car pushes through)
      const pieces = Math.max(1, Math.round(len / 1.3)), w = Math.max(0.6, f.width || 1);
      const green = f.seed < 0.7 ? '#3d5a2c' : '#4a6131';
      for (let k = 0; k < pieces; k++) {
        const [x, z] = at(len * (k + 0.5) / pieces);
        hedges.push({ x, y: lawn(x, z) - 0.05, z, yaw, w, h, len: len / pieces, color: vary(green, n + k * 0.37, 0.06) });
      }
      const [cx, cz] = at(len / 2);
      solids.push({ x: cx, z: cz, yaw, len, h, w, hedge: true });
      return;
    }
    const style = f.kind;
    const wood = style <= SILVER ? WOOD[style] : style === PICKET ? (f.seed < 0.8 ? '#ecebe3' : WOOD[CEDAR]) : '#8a8c8a';
    // panels of 3 to 4 m, each with its own posts, boards, pickets or chain link, knocked over by itself
    const count = Math.max(1, Math.round(len / PANEL)), plen = len / count, own = [];
    for (let k = 0; k < count; k++) {
      const [cx, cz] = at(plen * (k + 0.5));
      own.push({ x: cx, z: cz, yaw, len: plen, h, chain: style === CHAIN, boxes: [], links: [] });
    }
    panels.push(...own);
    const panelAt = (t) => own[Math.min(count - 1, Math.max(0, Math.floor(t / plen - 1e-6)))];
    // posts about every 2.4 m and at both ends, each on the ground under it
    const posts = Math.max(1, Math.round(len / POST_STEP)), pw = style === CHAIN ? 0.06 : style === PICKET ? 0.09 : 0.1;
    for (let k = 0; k <= posts; k++) {
      const t = len * k / posts, [x, z] = at(t);
      box(x, lawn(x, z), z, yaw, pw, h + (style === CHAIN ? 0.03 : 0.08), pw, vary(wood, n + k * 0.13, 0.05), panelAt(t));
    }
    for (const P of own) {
      const y = lawn(P.x, P.z), c = vary(wood, n + P.x * 0.01);
      if (style === CHAIN) {
        box(P.x, y + h - 0.04, P.z, yaw, 0.045, 0.045, plen, c, P);
        links.push({ x: P.x, y: y + 0.03, z: P.z, yaw, h: h - 0.06, len: plen, panel: P });
      } else if (style === PICKET) {
        for (const r of [0.22, 0.72]) box(P.x - Math.cos(yaw) * 0.04, y + h * r, P.z + Math.sin(yaw) * 0.04, yaw, 0.04, 0.07, plen, c, P);
      } else {
        // a privacy fence: boards close together from a hand above the grass to the top, a cap along it, and its
        // rails behind
        box(P.x, y + 0.05, P.z, yaw, 0.03, h - 0.05, plen, c, P);
        box(P.x, y + h - 0.02, P.z, yaw, 0.09, 0.04, plen, vary(wood, n + 3.1, 0.1), P);
        for (const r of [0.2, 0.75]) box(P.x - Math.cos(yaw) * 0.05, y + h * r, P.z + Math.sin(yaw) * 0.05, yaw, 0.04, 0.09, plen, c, P);
      }
    }
    if (style === PICKET) {
      for (let t = 0.1; t < len - 0.05; t += 0.14) {
        const [x, z] = at(t);
        box(x + Math.cos(yaw) * 0.02, lawn(x, z), z - Math.sin(yaw) * 0.02, yaw, 0.02, h - 0.02, 0.075, vary(wood, n + t, 0.04), panelAt(t));
      }
    }
  });
  return { boxes, links, hedges, panels, solids };
}

// the shared pieces: one unit box, a chain link panel 3.5 m by 1.2 m with its weave in metres (stretched a little to
// each panel), and the materials (the wood's the drafted yards', so its shader is theirs)
let shared = null;
function sharedParts() {
  if (shared) return shared;
  const unit = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  unit.userData.shared = true;
  const link = new THREE.PlaneGeometry(PANEL, 1.2).translate(0, 0.6, 0).rotateY(Math.PI / 2);
  const uv = link.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * PANEL, uv.getY(i) * 1.2);
  link.userData.shared = true;
  shared = { unit, link, wood: new THREE.MeshStandardNodeMaterial({ color: 0xffffff, roughness: 0.85 }), chain: chainLinkMaterial() };
  return shared;
}

const tmpM = new THREE.Matrix4(), tmpQ = new THREE.Quaternion(), tmpP = new THREE.Vector3(), tmpS = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);

// A square's fences built: its group (to add to the scene) and its colliders
function buildSquare(list, { shadows = TIER.shadows !== false } = {}) {
  const { unit, link, wood, chain } = sharedParts();
  const { boxes, links, hedges, panels, solids } = collect(list);
  const group = new THREE.Group();
  group.name = 'YardFences';
  const place = (geo, mat, items, name, cast) => {
    if (!items.length) return null;
    const mesh = new THREE.InstancedMesh(geo, mat, items.length);
    items.forEach((b, i) => {
      tmpQ.setFromAxisAngle(UP, b.yaw);
      mesh.setMatrixAt(i, tmpM.compose(tmpP.set(b.x, b.y, b.z), tmpQ, geo === link ? tmpS.set(1, b.h / 1.2, b.len / PANEL) : tmpS.set(b.w, b.h, b.len)));
      if (b.color) mesh.setColorAt(i, b.color);
      b.panel?.[geo === link ? 'links' : 'boxes'].push(mesh, i);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    mesh.castShadow = cast && shadows;
    mesh.receiveShadow = true;
    mesh.name = name;
    group.add(mesh);
    return mesh;
  };
  place(unit, wood, boxes, 'YardFenceBoxes', true);
  place(link, chain, links, 'YardFenceChainLink', false);
  if (hedges.length) {
    const leaves = createShrubs(null, { hedges });
    for (const m of leaves.children) m.castShadow = m.castShadow && shadows;
    group.add(leaves);
  }
  // each panel a thin turned box: solid to a car, and knocked flat by one fast enough (about 18 mph for wood, 25 for
  // chain link: knockdowns.js), solid too to walkers and dogs up to its top (a big dog jumps a low one)
  const colliders = [];
  for (const P of panels) {
    const parts = [...P.boxes, ...P.links];
    if (!parts.length) continue;
    const g = groundHeight(P.x, P.z), cs = Math.cos(P.yaw), sn = Math.sin(P.yaw), hx = 0.08, hz = P.len / 2;
    const ex = Math.abs(cs) * hx + Math.abs(sn) * hz, ez = Math.abs(sn) * hx + Math.abs(cs) * hz;
    const nx = cs, nz = -sn;
    const aim = (dx, dz) => (dx * nx + dz * nz >= 0 ? [nx, nz] : [-nx, -nz]);
    colliders.push({ minX: P.x - ex, maxX: P.x + ex, minZ: P.z - ez, maxZ: P.z + ez, minY: g - 0.2, maxY: g + LIFT.lawn + P.h,
      obb: { cx: P.x, cz: P.z, hx, hz, cs, sn }, thin: true, yardFence: true,
      knock: { kind: P.chain ? 'chainlink' : 'yardfence', x: P.x, z: P.z, g: g + LIFT.lawn, height: P.h, parts, aim, down: false } });
  }
  // a hedge stops a walker or a dog, not a car
  const carThrough = (x, z, y, mode) => mode === 'car';
  for (const H of solids) {
    const g = groundHeight(H.x, H.z), cs = Math.cos(H.yaw), sn = Math.sin(H.yaw), hx = H.w / 2, hz = H.len / 2;
    const ex = Math.abs(cs) * hx + Math.abs(sn) * hz, ez = Math.abs(sn) * hx + Math.abs(cs) * hz;
    colliders.push({ minX: H.x - ex, maxX: H.x + ex, minZ: H.z - ez, maxZ: H.z + ez, minY: g - 0.2, maxY: g + LIFT.lawn + H.h,
      obb: { cx: H.x, cz: H.z, hx, hz, cs, sn }, thin: true, yardFence: true, hedge: true, stepOn: carThrough });
  }
  return { group, colliders, boxes: boxes.length, links: links.length, hedges: hedges.length };
}

// A built square let go: its meshes' own buffers and render objects, and a panel still falling left with nothing to
// move (knockdowns.js keeps it till it lands)
function disposeSquare(made) {
  made.group.removeFromParent();
  made.group.traverse((o) => {
    if (!o.isMesh) return;
    const own = !o.geometry.userData.shared;
    dropBuffers([...(own ? [...Object.values(o.geometry.attributes), o.geometry.index] : []), o.instanceMatrix, o.instanceColor]);
    if (own) o.geometry.dispose();
    o.dispose?.();
    o.dispatchEvent({ type: 'dispose' });
  });
  for (const c of made.colliders) if (c.knock) c.knock.parts.length = 0;
}

// The streamed fences: `update(x, z)` builds the nearest square within reach still to build (one a call) and lets go
// those past KEEP; `onColliders(added, removed)` hears of each square's panels (main.js puts them in and takes them out)
async function createYardFences(scene, { x = 0, z = 0 } = {}) {
  const buf = await unzipped('data/yard-fences.bin.gz').catch(() => null);
  const squares = buf ? readFences(buf) : new Map();
  const keys = [...squares.keys()];
  const built = new Map();
  const group = new THREE.Group();
  group.name = 'YardFenceSquares';
  scene.add(group);
  const api = { group, built, onColliders: null, count: 0, update, prime, squares, get reach() { return REACH; }, get keep() { return KEEP; } };
  const distance = (k, px, pz) => {
    const sq = squares.get(k), x0 = sq.sx * SQ, z0 = sq.sz * SQ;
    const dx = Math.max(x0 - px, 0, px - x0 - SQ), dz = Math.max(z0 - pz, 0, pz - z0 - SQ);
    return Math.sqrt(dx * dx + dz * dz);
  };
  function build(k) {
    const made = buildSquare(fencesOf(squares.get(k)));
    group.add(made.group);
    made.group.updateMatrixWorld(true);
    built.set(k, made);
    api.count += made.colliders.length;
    api.onColliders?.(made.colliders, NONE);
  }
  const NONE = [];
  function update(px, pz) {
    for (const [k, made] of built) {
      if (distance(k, px, pz) <= KEEP) continue;
      disposeSquare(made);
      built.delete(k);
      api.count -= made.colliders.length;
      api.onColliders?.(NONE, made.colliders);
    }
    let next = null, nd = REACH;
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (built.has(k)) continue;
      const d = distance(k, px, pz);
      if (d < nd) { nd = d; next = k; }
    }
    if (next !== null) build(next);
  }
  // every square within reach at once, before the first frame
  function prime(px, pz) {
    for (const k of keys) if (!built.has(k) && distance(k, px, pz) < REACH) build(k);
  }
  prime(x, z);
  console.info(`[yard fences] ${keys.reduce((n, k) => n + squares.get(k).n, 0)} fences and hedges in ${keys.length} squares, ${built.size} built near the start (within ${REACH} m, let go past ${KEEP} m)`);
  return api;
}

export { createYardFences, readFences, fencesOf, buildSquare, disposeSquare, collect };
