// Lamp: Ann Arbor's brick streets (Detroit St and N Fourth and Fifth Aves by Kerrytown, Kingsley, First, Carey and
// the few others OpenStreetMap tags paving_stones, sett or bricks) and its concrete ones (stretches of State, Ann
// Arbor-Saline, Jackson, Maple, Ellsworth, Huron Pkwy and more, OSM surface=concrete; brick-streets-data.js): their
// roadways paved over the asphalt the city's road layer lays there, curb to curb at the game's own width of each
// (GEO.roads), 3 mm over it and cut along the same triangles of the ground (main.js setOnTerrain), so the road's
// paint, 5 mm up, still lies on top. In the weather they take the asphalt's rain (its damp patches, wet film and
// puddles, from the same field, so a puddle runs on across the join) each darkening and taking a gloss as its own
// material does, and the plowed streets' slush (snow-cover.js), which follows their lanes.
import * as THREE from 'three/webgpu';
import { texture, uv, attribute, vec2, vec3, float, floor, fract, sin, dot, mix, smoothstep, step, clamp, max, min, abs, pow, fwidth, normalize,
  dFdx, dFdy, cameraPosition, positionWorld } from 'three/tsl';
import { drawOver } from './terrain.js';
import { cityUniforms, roadPuddleField, roadWetMasks } from './tsl-materials.js';
import { localReflections, groundSky } from './street-reflections.js';
import { markWetPaving } from './wet-reflections.js';
import { ROAD_LAYER_PULL } from './ground-lifts.js';
import { GEO } from './world-geodata.js';
import { BRICK_STREETS, CONCRETE_STREETS } from './brick-streets-data.js';
import { phoneCanvas, uploadOnce } from './device-tier.js';

const REACH = 420; // drawn out to this far (scene-culling.js)

// Running-bond street brick, the bricks laid across the street: red to brown, worn rounded edges, sandy joints, the
// odd darker or patched brick
function brickTexture() {
  const S = 512, c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  g.fillStyle = '#7b6f62';
  g.fillRect(0, 0, S, S);
  const bw = S / 6, bh = S / 12;
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let row = 0; row < 12; row++) {
    const off = row % 2 ? bw / 2 : 0;
    for (let k = -1; k < 7; k++) {
      const x = k * bw + off, y = row * bh;
      const r = rnd();
      const base = r < 0.08 ? [92, 54, 42] : r < 0.16 ? [148, 92, 70] : [120 + rnd() * 22, 62 + rnd() * 14, 46 + rnd() * 10];
      g.fillStyle = `rgb(${base.map((v) => Math.round(v)).join(',')})`;
      g.beginPath();
      g.roundRect(x + 2.5, y + 2.5, bw - 5, bh - 5, 5);
      g.fill();
      // a worn, lighter face
      g.fillStyle = `rgba(200,170,140,${0.06 + rnd() * 0.1})`;
      g.fillRect(x + 6, y + 5, bw - 14, bh * 0.35);
    }
  }
  // grime and tyre wear: soft dark blotches
  for (let i = 0; i < 90; i++) {
    g.fillStyle = `rgba(30,25,20,${0.04 + rnd() * 0.06})`;
    g.beginPath();
    g.arc(rnd() * S, rnd() * S, 8 + rnd() * 40, 0, Math.PI * 2);
    g.fill();
  }
  const tex = uploadOnce(new THREE.CanvasTexture(phoneCanvas(c)));
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

// The game's width of the street nearest a point (GEO.roads: [name, width, ..., [x, z, ...]]), its own name's
// taken first wherever one lies within 8 m (so a way's end inside a crossing keeps its own width, not the wider
// street's it meets), from a grid of the roads' segments
const CELL = 25;
function roadIndex() {
  const roadCells = new Map();
  for (const r of GEO.roads || []) {
    const p = r[5];
    for (let i = 0; i + 3 < p.length; i += 2) {
      const x0 = Math.floor(Math.min(p[i], p[i + 2]) / CELL), x1 = Math.floor(Math.max(p[i], p[i + 2]) / CELL);
      const z0 = Math.floor(Math.min(p[i + 1], p[i + 3]) / CELL), z1 = Math.floor(Math.max(p[i + 1], p[i + 3]) / CELL);
      for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) {
        const k = cx * 100003 + cz;
        let list = roadCells.get(k);
        if (!list) roadCells.set(k, (list = []));
        list.push(r, i);
      }
    }
  }
  return roadCells;
}
function widthAt(cells, x, z, name) {
  const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
  let best = null, own = null;
  for (let ix = cx - 1; ix <= cx + 1; ix++) for (let iz = cz - 1; iz <= cz + 1; iz++) {
    const list = cells.get(ix * 100003 + iz);
    if (!list) continue;
    for (let j = 0; j < list.length; j += 2) {
      const r = list[j], p = r[5], i = list[j + 1];
      const ax = p[i], az = p[i + 1], dx = p[i + 2] - ax, dz = p[i + 3] - az, l2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
      const d = Math.hypot(x - ax - t * dx, z - az - t * dz);
      if (!best || d < best.d) best = { d, w: r[1] };
      if (r[0] === name && (!own || d < own.d)) own = { d, w: r[1] };
    }
  }
  if (own && own.d < 8) return own.w;
  return best && best.d < 10 ? best.w : 9;
}

// Concrete roadway in slabs a lane wide and 4.5 m long: pale, weathered gray, a sawn and sealed joint at each slab's
// edges and darker tyre tracks. The stains and cracks are a sheet of their own (concreteStains), each slab taking its
// own piece of it
function concreteTexture() {
  const S = 512, c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  g.fillStyle = '#a3a19b';
  g.fillRect(0, 0, S, S);
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 2600; i++) {
    const v = 140 + rnd() * 40;
    g.fillStyle = `rgba(${v},${v - 2},${v - 6},0.25)`;
    g.fillRect(rnd() * S, rnd() * S, 2 + rnd() * 3, 2 + rnd() * 3);
  }
  // tyre tracks down each slab, a third and two thirds across
  for (const u of [0.3, 0.7]) {
    const grd = g.createLinearGradient(S * (u - 0.08), 0, S * (u + 0.08), 0);
    grd.addColorStop(0, 'rgba(70,68,64,0)'); grd.addColorStop(0.5, 'rgba(70,68,64,0.12)'); grd.addColorStop(1, 'rgba(70,68,64,0)');
    g.fillStyle = grd; g.fillRect(S * (u - 0.08), 0, S * 0.16, S);
  }
  // the joints, sealed dark, at the slab's edges
  g.fillStyle = 'rgba(45,44,42,0.85)';
  g.fillRect(0, 0, S, 4); g.fillRect(0, 0, 3, S);
  const tex = uploadOnce(new THREE.CanvasTexture(phoneCanvas(c)));
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

// The slabs' stains, white where clean, over two slabs by two and wrapping on all sides: soft round blots of oil and
// old water of every size, each with a darker worn rim or none, a few rust-brown, and hairline cracks wandering from
// edge to edge. A slab shows a quarter of it from its own corner, turned as its number says (concreteMaterial)
function concreteStains() {
  const S = 512, c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, S, S);
  let seed = 23;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  // (each drawn at its wrapped copies too, so the sheet repeats without a seam)
  const wrapped = (x, y, r, draw) => {
    for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) if (x + ox > -r && x + ox < S + r && y + oy > -r && y + oy < S + r) draw(x + ox, y + oy);
  };
  // (each stain a clump of a few soft blobs, so none reads as a drawn circle; a dried one keeps a faint tide line)
  for (let i = 0; i < 70; i++) {
    const x = rnd() * S, y = rnd() * S, r = 6 + Math.pow(rnd(), 1.6) * 70, a = 0.035 + rnd() * 0.08, rust = rnd() < 0.15, rim = rnd() < 0.15;
    const col = rust ? '120,86,60' : '60,58,54';
    const blobs = 2 + Math.floor(rnd() * 4);
    for (let b = 0; b < blobs; b++) {
      const ang = rnd() * Math.PI * 2, d = b ? r * (0.2 + rnd() * 0.45) : 0, br = r * (b ? 0.35 + rnd() * 0.45 : 0.75), ba = a * (b ? 0.5 + rnd() * 0.6 : 1);
      wrapped(x + Math.cos(ang) * d, y + Math.sin(ang) * d * 0.8, br, (px, py) => {
        const grd = g.createRadialGradient(px, py, 0, px, py, br);
        grd.addColorStop(0, `rgba(${col},${ba})`);
        grd.addColorStop(0.55, `rgba(${col},${ba * 0.7})`);
        if (rim && !b) grd.addColorStop(0.9, `rgba(${col},${ba * 0.95})`);
        grd.addColorStop(1, `rgba(${col},0)`);
        g.fillStyle = grd; g.beginPath(); g.arc(px, py, br, 0, Math.PI * 2); g.fill();
      });
    }
  }
  g.strokeStyle = 'rgba(55,54,50,0.4)'; g.lineWidth = 1.2;
  for (let k = 0; k < 2; k++) {
    let x = rnd() * S, y = rnd() * S;
    const pts = [[x, y]];
    for (let j = 0; j < 9; j++) { x += (rnd() - 0.5) * 50; y += 12 + rnd() * 26; pts.push([x, y]); }
    for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
      g.beginPath(); g.moveTo(pts[0][0] + ox, pts[0][1] + oy);
      for (const [px, py] of pts) g.lineTo(px + ox, py + oy);
      g.stroke();
    }
  }
  const tex = uploadOnce(new THREE.CanvasTexture(phoneCanvas(c)));
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

const hash = (p, k) => fract(sin(dot(p, vec2(127.1 + k, 311.7 - k * 0.37))).mul(43758.5453));

// The asphalt's rain on a paving (tsl-materials.js roadWetMasks over the same puddle field, so pools and damp run on
// across a join with the asphalt): water darkens it, by `dark` [damp, pool, film] as its own material does, and glosses
// it from its dry roughness down to the asphalt's, and the pools mirror the street as the asphalt's do
function wetPaving(mat, dryColor, dryRough, dark) {
  if (localReflections) mat.aoNode = groundSky(cityUniforms, positionWorld);
  const field = roadPuddleField(positionWorld.x, positionWorld.z);
  const wet = roadWetMasks(field);
  markWetPaving(mat, wet, field, cityUniforms.uSnow);
  const damp = wet.x, puddle = wet.y, film = wet.z;
  const viewDir = normalize(cameraPosition.sub(positionWorld));
  const fresnel = pow(float(1).sub(clamp(viewDir.y, 0, 1)), 5).mul(0.98).add(0.02);
  const darken = mix(mix(float(1), float(dark[0]), damp.mul(float(1).sub(film.mul(0.4)))), float(dark[1]), puddle).mul(mix(float(1), float(dark[2]), film));
  mat.colorNode = vec3(dryColor).mul(darken);
  mat.roughnessNode = mix(mix(mix(dryRough, float(0.62), film.mul(0.75)), float(0.36), damp.mul(0.85)), float(0.08), puddle);
  mat.metalnessNode = clamp(fresnel.mul(1.6), 0, 0.85).mul(max(puddle, max(damp.mul(0.35), film.mul(0.15))));
  const sky = mix(cityUniforms.uSkyHorizonColor, cityUniforms.uSkyTopColor, 0.4).mul(0.1);
  mat.emissiveNode = sky.mul(max(puddle, film.mul(0.35))).mul(pow(clamp(float(1).sub(abs(viewDir.y)), 0, 1), 2.3)).mul(cityUniforms.uInteriorGlow).mul(0.07);
  return mat;
}

// Brick: wet brick goes a deep red-brown, its sandy joints darker still, and takes a soft sheen
function brickMaterial(tex) {
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.84, metalness: 0 });
  return wetPaving(mat, texture(tex, uv()).rgb, float(0.84), [0.72, 0.56, 0.76]);
}

// Concrete, slab by slab (uv: across in slab widths from the street's middle, along in slab lengths): each slab its own
// age, a little paler or darker and warmer or cooler, its own piece of the stain sheet, turned its own way, and now and
// then a slab poured anew, pale and clean with a fresh black seal round it, or an old joint sealed over with a ragged
// band of tar. Wet concrete darkens further than asphalt does
function concreteMaterial(tex, stains, tileU, tileV) {
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.86, metalness: 0 });
  const st = uv();
  const slab = floor(st);
  const f = fract(st);
  const age = hash(slab, 0), poured = step(hash(slab, 3.1), 0.06), tarred = step(hash(slab, 5.3), 0.14);
  const flip = vec2(step(0.5, hash(slab, 7.7)).mul(2).sub(1), step(0.5, hash(slab, 9.2)).mul(2).sub(1));
  // (sampled with the gradients of the slab's continuous coordinates, so the jump at each joint takes no blurred mip)
  const sUv = f.mul(flip).mul(0.5).add(vec2(hash(slab, 1.3), hash(slab, 2.9)));
  const stain = texture(stains, sUv).grad(dFdx(st).mul(flip).mul(0.5), dFdy(st).mul(flip).mul(0.5)).r;
  const tone = mix(float(0.92), float(1.06), age).add(poured.mul(0.08));
  const tint = mix(vec3(1.0, 0.99, 0.965), vec3(0.975, 0.985, 1.0), hash(slab, 4.4));
  let col = texture(tex, st).rgb.mul(tone).mul(tint).mul(mix(float(1), stain, mix(float(1), float(0.3), poured)));
  // the seal: a band of tar 4 to 7 cm wide over the slab's leading joint, its edge ragged, fresh and narrow round a
  // new slab
  const along = f.y.mul(tileV), across = f.x.mul(tileU);
  const px = fwidth(st.y).mul(tileV).max(0.004);
  const wobble = sin(st.x.mul(tileU).mul(7.3).add(hash(slab, 6.1).mul(6.28))).mul(0.012).add(sin(st.x.mul(tileU).mul(23.0)).mul(0.005));
  const band = float(0.035).add(hash(slab, 8.8).mul(0.03)).add(wobble);
  const tar = float(1).sub(smoothstep(band, band.add(px), along)).mul(tarred);
  const sealW = float(0.02).add(px);
  const fresh = float(1).sub(smoothstep(sealW, sealW.add(px), min(min(along, float(tileV).sub(along)), min(across, float(tileU).sub(across))))).mul(poured);
  col = col.mul(float(1).sub(max(tar.mul(0.72), fresh.mul(0.6))));
  const dry = float(0.86).sub(poured.mul(0.05)).sub(tar.mul(0.3)).add(age.sub(0.5).mul(0.04));
  return wetPaving(mat, col, dry, [0.68, 0.54, 0.72]);
}

const LIFT_UP = 0.003; // over the road layer, under its paint (ground-lifts.js: paint 5 mm)
const FOLLOW = 25; // metres over which a street's slush comes to follow its lanes from an end that joins asphalt

// Every brick and concrete way as a ribbon: its points, its half width at each (the game's width of the street there),
// metres along it, and how far its slush follows the lanes there (none at an end that meets the asphalt, all from
// FOLLOW metres in, and all the way to an end that meets another of these ways)
let ribbonList = null;
function ribbons() {
  if (ribbonList) return ribbonList;
  ribbonList = [];
  const cells = roadIndex(), ends = [];
  for (const [kind, ways] of [[0, BRICK_STREETS], [1, CONCRETE_STREETS]]) for (const [, ...flat] of ways) if (flat.length >= 4) ends.push([flat[0], flat[1]], [flat[flat.length - 2], flat[flat.length - 1]]);
  const joined = (x, z) => ends.filter(([ex, ez]) => Math.hypot(ex - x, ez - z) < 1.5).length > 1;
  for (const [kind, ways] of [[0, BRICK_STREETS], [1, CONCRETE_STREETS]]) {
    for (const [street, ...flat] of ways) {
      const n = flat.length / 2;
      if (n < 2) continue;
      const half = [], along = [0];
      for (let i = 0; i < n; i++) {
        half.push(widthAt(cells, flat[i * 2], flat[i * 2 + 1], street) / 2);
        if (i > 0) along.push(along[i - 1] + Math.hypot(flat[i * 2] - flat[i * 2 - 2], flat[i * 2 + 1] - flat[i * 2 - 1]));
      }
      const total = along[n - 1];
      const j0 = joined(flat[0], flat[1]), j1 = joined(flat[n * 2 - 2], flat[n * 2 - 1]);
      const follow = along.map((a) => Math.min(1, j0 ? 1 : a / FOLLOW, j1 ? 1 : (total - a) / FOLLOW));
      ribbonList.push({ kind, street, flat, half, along, follow });
    }
  }
  return ribbonList;
}

// Where a point lies on a brick or concrete street: [across from its middle (m), its half width, how far its slush
// follows the lanes, 1 on concrete]; zeros off them. road-paint.js gives it to the paint laid over them
let frameCells = null;
function frameAt(x, z) {
  if (!frameCells) {
    frameCells = new Map();
    for (const r of ribbons()) {
      for (let i = 0; i + 1 < r.half.length; i++) {
        const ax = r.flat[i * 2], az = r.flat[i * 2 + 1], bx = r.flat[i * 2 + 2], bz = r.flat[i * 2 + 3], pad = Math.max(r.half[i], r.half[i + 1]) + 1;
        for (let cx = Math.floor((Math.min(ax, bx) - pad) / CELL); cx <= Math.floor((Math.max(ax, bx) + pad) / CELL); cx++)
          for (let cz = Math.floor((Math.min(az, bz) - pad) / CELL); cz <= Math.floor((Math.max(az, bz) + pad) / CELL); cz++) {
            const k = cx * 100003 + cz;
            let list = frameCells.get(k);
            if (!list) frameCells.set(k, (list = []));
            list.push(r, i);
          }
      }
    }
  }
  const list = frameCells.get(Math.floor(x / CELL) * 100003 + Math.floor(z / CELL));
  let best = null, bd = Infinity;
  if (list) for (let j = 0; j < list.length; j += 2) {
    const r = list[j], i = list[j + 1];
    const ax = r.flat[i * 2], az = r.flat[i * 2 + 1], dx = r.flat[i * 2 + 2] - ax, dz = r.flat[i * 2 + 3] - az, l = Math.hypot(dx, dz) || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (l * l)));
    const lat = ((x - ax) * -dz + (z - az) * dx) / l; // (+ to the left of the way, as paving()'s side -1)
    const half = r.half[i] + (r.half[i + 1] - r.half[i]) * t;
    const d = Math.hypot(x - ax - t * dx, z - az - t * dz);
    if (d <= half + 0.3 && d < bd) { bd = d; best = [lat, half, r.follow[i] + (r.follow[i + 1] - r.follow[i]) * t, r.kind]; }
  }
  return best || [0, 0, 0, 0];
}

// one flat mesh of ribbons of the given kind, a texture tile tileU across and tileV along, carrying each point's frame
// across the street (roadFrame, as frameAt) for its slush
function paving(kind, tileU, tileV, name) {
  const pos = [], uv = [], frame = [], index = [];
  let way = 0;
  for (const { kind: k, flat, half: halves, along, follow } of ribbons()) {
    if (k !== kind) continue;
    const n = flat.length / 2;
    // (where two ways cross, one lies a hair over the other, so their overlap doesn't flicker between them in a saw edge)
    const lift = LIFT_UP + 0.0006 - 0.0012 * (way++ % 3);
    const base = pos.length / 3;
    for (let i = 0; i < n; i++) {
      const x = flat[i * 2], z = flat[i * 2 + 1], half = halves[i];
      // the mitred normal at the joint
      const px = flat[Math.max(0, i - 1) * 2], pz = flat[Math.max(0, i - 1) * 2 + 1];
      const qx = flat[Math.min(n - 1, i + 1) * 2], qz = flat[Math.min(n - 1, i + 1) * 2 + 1];
      let tx = qx - px, tz = qz - pz;
      const tl = Math.hypot(tx, tz) || 1;
      tx /= tl; tz /= tl;
      for (const side of [-1, 1]) {
        pos.push(x - tz * half * side, lift, z + tx * half * side);
        uv.push((side * half) / tileU, along[i] / tileV);
        frame.push(side * half, half, follow[i], kind);
      }
      if (i > 0) {
        const a = base + (i - 1) * 2, b = a + 1, c = a + 2, d = a + 3;
        index.push(a, b, c, b, d, c); // (facing up)
      }
    }
  }
  if (!pos.length) return null;
  let geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('roadFrame', new THREE.Float32BufferAttribute(frame, 4));
  geo.setIndex(index);
  geo = geo.toNonIndexed();
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(geo.attributes.position.count * 3).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  geo.computeBoundingSphere();
  // (drawn nearer than the asphalt under it, more so the flatter it's seen, so the road doesn't flicker through it far
  // off; the paint is pulled further, so it stays on top: ROAD_LAYER_PULL, ground-lifts.js)
  const made = kind ? concreteMaterial(concreteTexture(), concreteStains(), tileU, tileV) : brickMaterial(brickTexture());
  const mat = drawOver(made, ROAD_LAYER_PULL.paving);
  // plowed as the asphalt is, its slush following the lanes (snow-cover.js)
  mat.userData.snow = 0.18;
  mat.userData.plowed = true;
  mat.userData.roadFrame = attribute('roadFrame', 'vec4');
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = name;
  mesh.receiveShadow = true;
  mesh.userData.cullDistance = REACH;
  return mesh;
}

// The paving's meshes, flat at street level: main.js cuts them onto the ground (setOnTerrain) as the road is cut
function buildBrickStreets(group) {
  group.name = 'BrickStreets';
  const brick = paving(0, 1.2, 1.2, 'BrickStreetPaving');
  const concrete = paving(1, 3.6, 4.5, 'ConcreteStreetPaving');
  for (const m of [brick, concrete]) if (m) group.add(m);
  return { brick: BRICK_STREETS.length, concrete: CONCRETE_STREETS.length };
}

// The slush coordinates baked into saved road markings depend on these ribbons.
export function paintFrameInputs() {
  return ribbons().map(({ kind, flat, half, follow }) => Float64Array.from([kind, ...flat, ...half, ...follow]));
}

export { buildBrickStreets, frameAt };
