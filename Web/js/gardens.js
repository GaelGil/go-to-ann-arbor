// Plant just the front gardens visible at street level. The porch plans
// live with the streamed houses, the lawn outlines with the grass. No
// city-wide instance arrays or extra requests for model assets.
import * as THREE from 'three/webgpu';
import { attribute, color, dot, length, max, min, mix, normalViewGeometry, positionLocal,
  positionWorld, sin, smoothstep, texture, time, uniform, uv, varying, vec3 } from 'three/tsl';
import { bedPlan, gardenSite, habit, withinYard } from './garden-plan.js';
import { perennial, veins } from './perennials.js';
import { groundHeight, riverDepth } from './terrain.js';
import { LIFT } from './ground-lifts.js';
import { onSeason } from './seasons.js';
import { TIER } from './device-tier.js';
import { cityUniforms, treeWind } from './tsl-materials.js';
import { groundSky } from './street-reflections.js';

let day;
onSeason(d => { day = d; });
const FAR = 1e5;
const LIMIT = 512;
const KINDS = ['Hostas', 'Grasses', 'Salvia', 'Daisies', 'SeedHeads', 'Stubble'];

// Keep the whole clump together in the wind. Use the viewers, including
// in the shadow pass, so the leaves and their shadows fade in unison.
function gardenFinish(eyes, reach) {
  const mat = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, roughness: .76 });
  mat.userData.snow = 0;
  const detail = veins();
  mat.addEventListener('dispose', () => detail.dispose());
  const site = attribute('plantSite', 'vec4'), ink = attribute('plantInk', 'vec4');
  const tone = attribute('plantTone', 'vec4'), p = positionLocal.sub(site.xyz);
  const range = min(length(site.xyz.sub(eyes.first)), length(site.xyz.sub(eyes.other)));
  const show = smoothstep(reach * .59, reach, range).oneMinus();
  const gust = sin(dot(site.xz, treeWind.dir).mul(1.32).sub(time.mul(2.3)));
  const flutter = sin(p.x.mul(9).add(p.z.mul(13)).add(time.mul(3.8)));
  const tip = max(p.y, 0);
  const delta = gust.mul(.078).add(flutter.mul(.023)).add(.041).mul(treeWind.strength).mul(tip.mul(tip));
  const sway = treeWind.dir.mul(delta);
  const sink = cityUniforms.uSnow.mul(.12).add(show.oneMinus().mul(.064));
  mat.positionNode = site.xyz.add(p.add(vec3(sway.x, 0, sway.y)).mul(show)).sub(vec3(0, sink, 0));

  const petal = ink.w.greaterThan(.5).and(ink.w.lessThan(1.5));
  const leaf = ink.w.greaterThan(1.5);
  const faded = color(0xb09759).mul(ink.g.mul(4.4).add(.059));
  const base = varying(petal.select(ink.rgb.mul(tone.rgb), mix(ink.rgb, faded, tone.w)).mul(site.w));
  const rib = texture(detail, uv()).rgb.mul(2);
  mat.colorNode = base.mul(mix(vec3(1), rib, varying(leaf.select(.91, 0))));
  mat.normalNode = normalViewGeometry;
  mat.aoNode = groundSky(cityUniforms, positionWorld);
  return mat;
}

function sitesFor(entry, yards, blocked) {
  const rows = new Map();
  for (const p of bedPlan(entry)) {
    const key = Math.floor(p.x / 500) * 100000 + Math.floor(p.z / 500);
    if (!rows.has(key)) rows.set(key, []);
    rows.get(key).push(p);
  }
  return Promise.all(Array.from(rows, async ([key, sites]) => {
    const { lawns, paved } = await yards(key);
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const { x, z, r } of sites) {
      x0 = Math.min(x0, x - r); x1 = Math.max(x1, x + r);
      z0 = Math.min(z0, z - r); z1 = Math.max(z1, z + r);
    }
    const close = o => o.x1 >= x0 && o.x0 <= x1 && o.z1 >= z0 && o.z0 <= z1;
    const grass = lawns.filter(close), hard = paved.filter(close);
    const exclude = (a, b) => blocked(a, b) || hard.some(o => withinYard(o, a, b));
    const visible = [];
    for (const p of sites) {
      const { x, z } = p;
      if (!gardenSite(p, grass, exclude)) continue;
      if (riverDepth(x, z) > .01) continue;
      p.y = groundHeight(x, z) + LIFT.lawn;
      visible.push(p);
    }
    return visible;
  })).then(groups => groups.flat());
}

export function createGardens(scene, near, yards, blocked, invalidate) {
  if (TIER.name !== 'full' && TIER.name !== 'light') return null;
  const full = TIER.name === 'full', reach = full ? 34 : 26;
  const group = new THREE.Group(), meshes = new Map();
  const eyes = { first: uniform(new THREE.Vector3()), other: uniform(new THREE.Vector3(FAR, FAR, FAR)) };
  const mat = gardenFinish(eyes, reach);
  group.name = 'ResidentialGardens';
  for (const kind of KINDS) for (const fine of [true, false]) {
    const name = fine ? kind : kind + 'Far';
    const g = perennial(kind, fine);
    for (const key of ['plantSite', 'plantTone']) g.setAttribute(key,
      new THREE.InstancedBufferAttribute(new Float32Array(LIMIT * 4), 4));
    const mesh = new THREE.InstancedMesh(g, mat, LIMIT);
    mesh.count = 1;
    mesh.name = 'Garden' + name;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    group.add(mesh);
    meshes.set(name, mesh);
  }
  scene.add(group);

  const cache = new WeakMap(), beds = [], seen = new Set();
  const last = new THREE.Vector4(), centers = new THREE.Vector4();
  const accent = new THREE.Color(), m = new THREE.Matrix4(), size = new THREE.Vector3();
  let stale = true, when = -1;
  const changed = () => { stale = true; invalidate(); };
  function draw(site, distance2) {
    const h = habit(site, day);
    site.cover = !h ? .48 : h.kind === 'Stubble' || h.kind === 'SeedHeads' ? .68 : 1;
    if (!h) return;
    const { kind, scale, dry } = h;
    const { x, y, z, yaw, hue, tone } = site;
    const limit = (full ? 13 : 9) + tone * 4;
    const mesh = meshes.get(distance2 < limit * limit ? kind : kind + 'Far');
    if (mesh.count >= LIMIT) return;
    const i = mesh.count++;
    if (kind === 'Salvia') accent.setHex(hue < .6 ? 0x8666d4 : 0xc26597);
    else accent.setHex(hue < .48 ? 0xffba22 : hue < .77 ? 0xfff6dc : 0xf47771);
    const { plantSite, plantTone } = mesh.geometry.attributes;
    plantSite.setXYZW(i, x, y, z, .77 + tone * .51);
    plantTone.setXYZW(i, accent.r, accent.g, accent.b, dry);
    size.set(scale, scale * (.83 + .37 * tone), scale);
    mesh.setMatrixAt(i, m.makeRotationY(yaw).scale(size).setPosition(x, y, z));
  }
  function collect(eye) {
    // Resolve the outlines well before a plant can become visible.
    for (const entry of near(eye.x, eye.z, 82)) {
      if (!entry.garden) continue;
      const a = entry.garden;
      if ((a.x - eye.x) ** 2 + (a.z - eye.z) ** 2 > 78 ** 2) continue;
      if (!cache.has(entry)) {
        cache.set(entry, []);
        sitesFor(entry, yards, blocked).then(sites => {
          if (!sites.length) return;
          cache.set(entry, sites);
          changed();
        });
      }
      for (const site of cache.get(entry)) {
        if (seen.has(site)) continue;
        const e = centers;
        const d2 = Math.min((site.x - e.x) ** 2 + (site.z - e.y) ** 2, (site.x - e.z) ** 2 + (site.z - e.w) ** 2);
        if (d2 > (reach + 8) ** 2) continue;
        seen.add(site);
        beds.push(site);
        draw(site, d2);
      }
    }
  }
  function update(first, second) {
    eyes.first.value.copy(first);
    if (second) eyes.other.value.copy(second);
    else eyes.other.value.setScalar(FAR);
    const e = centers.set(first.x, first.z, second?.x ?? FAR, second?.z ?? FAR);
    const high = first.y - groundHeight(first.x, first.z) > 48;
    const high2 = second && second.y - groundHeight(second.x, second.z) > 48;
    if (high) e.x = e.y = FAR;
    if (high2) e.z = e.w = FAR;
    if (!stale && when === day && Math.max(Math.abs(e.x - last.x), Math.abs(e.y - last.y),
      Math.abs(e.z - last.z), Math.abs(e.w - last.w)) < 5) return;
    stale = false;
    when = day;
    last.copy(e);
    beds.length = 0;
    seen.clear();
    for (const mesh of meshes.values()) mesh.count = 0;
    if (!high) collect(first);
    if (second && !high2) collect(second);
    for (const mesh of meshes.values()) {
      mesh.visible = mesh.count > 0;
      if (!mesh.visible) continue;
      const { plantSite, plantTone } = mesh.geometry.attributes;
      for (const a of [mesh.instanceMatrix, plantSite, plantTone]) {
        a.clearUpdateRanges();
        a.addUpdateRange(0, mesh.count * a.itemSize);
        a.needsUpdate = true;
      }
    }
  }
  function dispose() {
    group.removeFromParent();
    for (const mesh of meshes.values()) { mesh.dispose(); mesh.geometry.dispose(); }
    mat.dispose();
  }
  return { update, changed, beds, dispose };
}
