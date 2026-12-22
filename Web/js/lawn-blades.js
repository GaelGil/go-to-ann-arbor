import * as THREE from 'three/webgpu';
import { Fn, Discard, attribute, cameraPosition, color, cos, dot, fract, length, mix, normalViewGeometry, step, texture, uv, vec4,
  positionGeometry, positionWorld, sin, smoothstep, time, varying, vec2, vec3 } from 'three/tsl';
import { cityUniforms, treeWind } from './tsl-materials.js';
import { TIER } from './device-tier.js';
import { rootZonesAt } from './root-zones.js';
import { groundSky } from './street-reflections.js';
import { groundHeight, riverDepth, riverbedHeight } from './terrain.js';
import { LIFT } from './ground-lifts.js';
import { onB2B } from './b2b-route.js';
import { nearFootballField } from './football-fields.js';
import { layOutHoles } from './golf.js';
import { GEO } from './world-geodata.js';
import { ACCESS_LANES } from './airport-district-data.js';
import { worldHas } from './world-pack.js';
import { TRAILS } from './hiking-trails.js';
import { PATCH, lawnExclusions, plantPatch } from './lawn-patches.js';

// Four different sprays of fine fescue between the larger modelled
// blades. Store coverage in green and its weighted brightness in red,
// so the tips stay light as the smaller mip levels are used.
function fineGrass() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = 'black';
  g.fillRect(0, 0, 256, 256);
  let seed = 719;
  const rand = () => ((seed = Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
  for (let k = 0; k < 4; k++) {
    g.save();
    g.translate((k % 2) * 128, (k >> 1) * 128);
    for (let i = 0; i < 63; i++) {
      const x = 16 + rand() * 96, w = 0.78 + rand() * 1.25;
      const dx = (rand() - 0.5) * 51 + (x - 64) * 0.14;
      const tx = Math.max(3, Math.min(125, x + dx));
      const mx = x + 0.22 * (tx - x) + (rand() - 0.5) * 11;
      const ty = 123 - (53 + 56 * rand()) * (1 - Math.abs(dx) * 0.01) * (1 - Math.abs(x - 64) * 0.005);
      const my = ty + (123 - ty) * (0.24 + 0.22 * rand());
      g.fillStyle = 'rgb(' + Math.floor(134 + 121 * rand()) + ',255,0)';
      g.beginPath();
      g.moveTo(x - w, 125);
      g.quadraticCurveTo(mx - w, my, tx, ty);
      g.quadraticCurveTo(mx + w, my, x + w, 125);
      g.fill();
    }
    g.restore();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.NoColorSpace;
  tex.anisotropy = 2;
  return tex;
}

// Each spray bends across two planes. Individual longer blades break the
// silhouette above it. The bases dip below the turf on sloping ground.
function tuft() {
  const p = [], normals = [], tint = [], tex = [], index = [];
  for (let i = 0; i < 4; i++) {
    const a = i * 2.185, x = Math.cos(a), z = Math.sin(a), k = p.length / 3;
    for (let j = 0; j < 3; j++) {
      const d = (i - 1.5) * 0.046 + (j === 1 ? 0.023 : -0.014), w = (j - 1) * 0.185;
      for (const top of [0, 1]) {
        const r = d + top * 0.026;
        p.push(x * r - z * w, top ? 0.118 : -0.022, z * r + x * w);
        normals.push(x * 0.29, 0.96, z * 0.29);
        tint.push(top ? 1.61 : 0.67);
        tex.push(((i % 2) + 0.014 + 0.486 * j) / 2, ((i >> 1) + (top ? 0.986 : 0.014)) / 2);
      }
      if (j < 2) {
        const m = k + 2 * j;
        index.push(m, m + 2, m + 1, m + 1, m + 2, m + 3);
      }
    }
  }
  for (let i = 0; i < 7; i++) {
    const a = 2.4 * i, x = Math.cos(a), z = Math.sin(a), k = p.length / 3;
    const r = 0.035 + 0.092 * ((i * 0.618) % 1);
    const h = 0.088 + 0.029 * ((i * 0.374) % 1);
    const lean = 0.027 + 0.061 * ((i * 0.527) % 1);
    const add = (d, y, w, light) => {
      p.push(x * (r + d) - z * w, y, z * (r + d) + x * w);
      normals.push(x * 0.41, 0.91, z * 0.41);
      tint.push(light);
      tex.push(0, 0);
    };
    const turn = (i % 2 ? 1 : -1) * lean;
    for (const side of [-1, 1]) add(0, -0.016, side * 0.0054, 0.28);
    if (i < 3) {
      for (const side of [-1, 1]) add(lean * 0.32, h * 0.73, turn * 0.36 + side * 0.003, 0.86);
      index.push(k, k + 2, k + 1, k + 1, k + 2, k + 3, k + 2, k + 4, k + 3);
    } else index.push(k, k + 2, k + 1);
    add(lean, h, turn, 1.21);
  }
  return { position: new THREE.Float32BufferAttribute(p, 3), normal: new THREE.Float32BufferAttribute(normals, 3),
    uv: new THREE.Float32BufferAttribute(tex, 2), bladeTone: new THREE.Float32BufferAttribute(tint, 1),
    index: new THREE.Uint16BufferAttribute(index, 1) };
}

function grassMaterial(reach) {
  const fine = fineGrass();
  const mat = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, roughness: 1, alphaToCoverage: TIER.antialias });
  mat.addEventListener('dispose', () => fine.dispose());
  mat.userData.snow = 0; // the blades themselves sink under the snow
  const root = attribute('grassRoot', 'vec4'), p = positionGeometry;
  const angle = fract(dot(root.xz, vec2(19.47, 31.17))).mul(6.283);
  const xz = p.xz.mul(cos(angle)).add(vec2(p.z.negate(), p.x).mul(sin(angle)));
  const gust = sin(dot(root.xz, treeWind.dir).mul(1.32).sub(time.mul(2.3)));
  const wind = treeWind.dir.mul(treeWind.strength).mul(gust.mul(0.08).add(0.12));
  const mask = rootZonesAt(root.xz);
  const clear = smoothstep(0.12, 0.42, mask.r).max(smoothstep(0.1, 0.5, mask.g));
  const visible = smoothstep(reach * 0.52, reach, length(root.xyz.sub(cameraPosition))).oneMinus().mul(clear.oneMinus());
  const growth = visible.mul(smoothstep(0.05, 0.82, cityUniforms.uSnow).oneMinus()).mul(root.w);
  const tip = p.y.max(0).mul(growth).mul(0.68);
  const offset = xz.mul(visible).mul(root.w.mul(0.32).add(1.08)).add(wind.mul(tip.mul(tip).mul(15)));
  mat.positionNode = root.xyz.add(vec3(offset.x, tip.add(p.y.min(0)).sub(0.007), offset.y));
  const seed = fract(dot(root.xz, vec2(5.31, 7.78)));
  const green = mix(color(0x526b28), color(0x8a9141), seed);
  const straw = mix(color(0x8a7c45), color(0xb6ac6d), seed);
  const base = varying(mix(green, straw, cityUniforms.uLawnDormant).mul(attribute('bladeTone', 'float')));
  mat.colorNode = Fn(() => {
    const f = texture(fine, uv());
    const spray = step(0.001, uv().x);
    const cover = mix(1, f.g, spray);
    const light = mix(1, f.r.div(f.g.max(0.001)), spray);
    Discard(cover.lessThan(TIER.antialias ? 0.05 : 0.5));
    return vec4(base.mul(light), cover);
  })();
  mat.normalNode = normalViewGeometry;
  mat.aoNode = groundSky(cityUniforms, positionWorld);
  return mat;
}

function rootLevel(x, z) {
  if (onB2B(x, z, 0.2) || riverDepth(x, z) > 0.04) return NaN;
  const y = riverbedHeight(x, z);
  if (groundHeight(x, z) > y + 0.08) return NaN;
  return y + LIFT.lawn;
}

// Ten-metre patches live just around the player's feet. Only
// their roots change when travelling. Reuse the buffers, build closest
// first and cap the work per frame after a teleport.
export function createLawnBlades(scene, yards, courts, onAirfield, pavilions) {
  const full = TIER.name === 'full';
  if (!full && TIER.name !== 'light') return null;
  const reach = full ? 15 : 11, rows = full ? 37 : 28;
  const exclusions = lawnExclusions({ ...GEO, trails: TRAILS, parking: GEO.parking.concat(worldHas('airport') ? ACCESS_LANES : []) }, GEO.golf && layOutHoles(GEO.golf), courts, pavilions);
  const blades = tuft(), mat = grassMaterial(reach);
  const group = new THREE.Group();
  group.name = 'NearGrass';
  scene.add(group);
  const tiles = new Map(), spare = [], queue = [];
  function fresh() {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', blades.position);
    g.setAttribute('normal', blades.normal);
    g.setAttribute('uv', blades.uv);
    g.setAttribute('bladeTone', blades.bladeTone);
    g.setIndex(blades.index);
    g.setAttribute('grassRoot', new THREE.InstancedBufferAttribute(new Float32Array(rows * rows * 4), 4));
    g.boundingSphere = new THREE.Sphere();
    const mesh = new THREE.Mesh(g, mat);
    mesh.name = 'GrassBlades';
    mesh.receiveShadow = true;
    mesh.visible = false;
    group.add(mesh);
    return mesh;
  }
  function fill({ x, z, yard }, mesh) {
    const g = mesh.geometry, a = g.attributes.grassRoot, p = a.array;
    const n = plantPatch(p, rows, x, z, yard, exclusions(x, z), rootLevel);
    if (!n) return false;
    let lo = Infinity, hi = -Infinity;
    for (let i = 1; i < n * 4; i += 4) { lo = Math.min(lo, p[i]); hi = Math.max(hi, p[i]); }
    g.boundingSphere.center.set(x + PATCH / 2, (lo + hi) / 2, z + PATCH / 2);
    g.boundingSphere.radius = Math.hypot(PATCH / Math.SQRT2, (hi - lo) / 2) + 0.55;
    a.clearUpdateRanges();
    a.addUpdateRange(0, n * 4);
    a.needsUpdate = true;
    g.instanceCount = n;
    mesh.visible = true;
    return true;
  }
  // Centre on a four-metre grid. The farthest the viewer gets from
  // that rounded centre is sqrt(8) m, hence the three-metre overlap.
  const focus = (p) => {
    if (!p || cityUniforms.uSnow.value >= 0.82 || p.y - groundHeight(p.x, p.z) > reach + 3) return null;
    return Math.round(p.x / 4) * 100000 + Math.round(p.z / 4);
  };
  function want(wanted, p) {
    const x = Math.round(p.x / 4) * 4, z = Math.round(p.z / 4) * 4, r = reach + 3;
    for (let i = Math.floor((x - r) / PATCH); i <= Math.floor((x + r) / PATCH); i++) {
      for (let j = Math.floor((z - r) / PATCH); j <= Math.floor((z + r) / PATCH); j++) {
        const x0 = i * PATCH, z0 = j * PATCH, dx = x0 + PATCH / 2 - x, dz = z0 + PATCH / 2 - z;
        const dist = Math.hypot(Math.max(0, Math.abs(dx) - PATCH / 2), Math.max(0, Math.abs(dz) - PATCH / 2));
        if (dist > r) continue;
        const key = i * 100000 + j;
        if (wanted.has(key)) continue;
        wanted.add(key);
        const current = tiles.get(key);
        if (current) { current.dist = dist; continue; }
        const tile = { x: x0, z: z0, dist };
        tiles.set(key, tile);
        if (onAirfield(x0 + PATCH / 2, z0 + PATCH / 2) || nearFootballField(x0 + PATCH / 2, z0 + PATCH / 2)) continue;
        queue.push(tile);
        yards(Math.floor(x0 / 500) * 100000 + Math.floor(z0 / 500)).then((yard) => { tile.yard = yard; });
      }
    }
  }
  let a;
  function update(at) {
    const f = focus(at);
    if (f !== a) {
      a = f;
      const wanted = new Set();
      if (f !== null) want(wanted, at);
      for (const [key, t] of tiles) if (!wanted.has(key)) {
        if (t.mesh) { t.mesh.visible = false; spare.push(t.mesh); }
        t.dropped = true;
        tiles.delete(key);
      }
      queue.sort((u, v) => u.dist - v.dist);
    }
    if (!queue.length) return;
    const until = performance.now() + 0.9;
    for (let i = 0; i < queue.length;) {
      const t = queue[i];
      if (t.dropped) { queue.splice(i, 1); continue; }
      if (!t.yard) { i++; continue; }
      queue.splice(i, 1);
      const mesh = spare.pop() || fresh();
      if (fill(t, mesh)) t.mesh = mesh; else spare.push(mesh);
      t.yard = null;
      if (performance.now() >= until) break;
    }
  }
  function dispose() {
    group.removeFromParent();
    for (const mesh of group.children) mesh.geometry.dispose();
    mat.dispose();
  }
  return { update, dispose };
}
