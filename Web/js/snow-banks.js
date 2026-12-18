import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { log } from '../lamp-game.js';
import { PARKING_LOTS } from './city-config.js';
import { groundHeight } from './terrain.js';
import { BLADE } from './special-vehicles.js';
import { MOBILE } from './device-tier.js';
import { detailRange } from './scene-culling.js';

// The heaps the plows leave in the corners of the parking lots on a snowy day: a steep, lumpy mound of pushed-up snow
// two metres or so high, grey with grit at its foot, in a corner or two of each lot of any size, along its longer side.
// Shown only while snow lies on the town (snow-cover.js, `show`); each is driven up like a ramp then
// (controllers.js rampTop, `top`), a near-straight cone like the road work's jump piles, so a car taking one at speed
// leaves its top in the air. The parked cars keep off them whether or not there's snow (`keepOut`).
// A snowplow driven through snow (`plowStep`) makes its own: the snow off its blade's trailing end left as a low, lumpy
// windrow beside its way, and what it carries on the blade left as a heap wherever it stops or backs off, as big as
// the way it pushed it, which it picks up again if it drives back into it. These are driven over and jumped as the lots'
// heaps are; the newest few hundred metres of windrow and the last forty heaps are kept.

const HEAP = { w: 8, d: 5.6, h: 2.3 }; // m: along the lot's side, out from it, high
// a lower shoulder slumped off its end toward the corner: where it sits on the heap (in its half widths) and its own
// size (in the heap's)
const SHOULDER = { x: -0.32, z: -0.12, w: 0.62, d: 0.72, h: 0.55 };
const MARGIN = 1.2; // m clear of the lot's edges
const MIN_AREA = 1800, TWO_AREA = 8000; // m² of lot for one heap, and for two
const SPACING = 30; // m between two heaps in a lot
const SHOW_AT = 0.15; // the share of the town white (uSnow) at which the plows have been out
const CELL = 32;
const RIDGE = { len: 3.6, wid: 1.7, h: 0.6, every: 1.0 }; // a windrow piece, m; one laid each `every` m the blade goes
const MAX_RIDGE = 1200, MAX_PILES = 40;
const FULL = 25; // m pushed for a full-sized heap on the blade
const BLADE_HALF = BLADE.W / 2 * Math.cos(BLADE.yaw); // m, half the width the blade sweeps

const hash = (a, b, c = 0) => {
  const s = Math.sin(a * 12.9898 + b * 78.233 + c * 37.719) * 43758.5453;
  return s - Math.floor(s);
};
function inside(poly, x, z) {
  let yes = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.z > z) !== (b.z > z) && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) yes = !yes;
  }
  return yes;
}
const onLot = (rings, x, z) => inside(rings[0], x, z) && !rings.slice(1).some((hole) => inside(hole, x, z));

// a heap: a lumpy, near-straight cone over an ellipse w × d, its peak h up, a little off its middle; the snow white
// on top and grey with grit and exhaust toward its foot
function coneGeo(seed, w, d, h, cx = 0, cz = 0) {
  const rings = 9, sectors = 30;
  const pos = [], col = [], idx = [];
  const wob = (a) => 1 + 0.05 * Math.sin(3 * a + seed) + 0.03 * Math.sin(5 * a + seed * 2.3) + 0.02 * Math.sin(9 * a + seed * 4.1);
  const lump = (x, z) => 0.1 * Math.sin(x * 1.7 + seed) * Math.sin(z * 2.3 - seed) + 0.05 * Math.sin(x * 4.3 + z * 3.7 + seed * 3)
    + 0.025 * Math.sin(x * 9.1 - z * 8.3 + seed * 5);
  const shade = (y, x, z) => {
    // white above, grey-brown at the foot, in uneven bands
    const dirt = Math.max(0, Math.min(1, 1.15 - y / (HEAP.h * 0.38) + 0.3 * Math.sin(x * 3.1 + z * 2.3 + seed)));
    const fleck = 0.04 * Math.sin(x * 17.3 + z * 13.1 + seed * 7) + 0.03 * Math.sin(x * 6.1 - z * 7.7 + seed);
    col.push(0.86 - 0.42 * dirt + fleck, 0.88 - 0.44 * dirt + fleck, 0.92 - 0.47 * dirt + fleck);
  };
  pos.push(cx, h * 0.97, cz); shade(h, cx, cz);
  for (let i = 1; i <= rings; i++) {
    const t = i / rings;
    for (let j = 0; j < sectors; j++) {
      const a = (j / sectors) * Math.PI * 2, r = t * (t < 1 ? wob(a) : 1.02);
      const x = Math.cos(a) * r * w / 2, z = Math.sin(a) * r * d / 2;
      // just under the cone `top` drives up (the wheels sink a little into it), rounded off at the peak; the foot sunk
      // into the lot
      const prof = (1 - t) * 0.92 + 0.08 * (1 - t * t);
      const y = t >= 1 ? -0.08 : h * prof + lump(x + cx, z + cz) * Math.min(1, t * 3) * (1 - t * 0.5);
      pos.push(x + cx, y, z + cz); shade(Math.max(0, y), x + cx, z + cz);
    }
  }
  for (let j = 0; j < sectors; j++) idx.push(0, 1 + ((j + 1) % sectors), 1 + j);
  for (let i = 1; i < rings; i++) for (let j = 0; j < sectors; j++) {
    const a = 1 + (i - 1) * sectors + j, b = 1 + (i - 1) * sectors + ((j + 1) % sectors), c = a + sectors, e = b + sectors;
    idx.push(a, b, c, b, e, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
const heapGeo = (seed) => mergeGeometries([coneGeo(seed, HEAP.w, HEAP.d, HEAP.h),
  coneGeo(seed + 1.3, HEAP.w * SHOULDER.w, HEAP.d * SHOULDER.d, HEAP.h * SHOULDER.h, HEAP.w / 2 * SHOULDER.x * 2, HEAP.d / 2 * SHOULDER.z * 2)]);

// Where a lot's heaps go: in its corners (no sharper than 50°, no blunter than 135°, between sides of 14 m or more),
// set in from both sides along the longer one, wholly on the lot; one in a lot of 1800 m² or more, two in one of
// 8000 m² or more, kept apart
function lotHeaps(rings, k) {
  const ring = rings[0], n = ring.length;
  let area = 0;
  for (let i = 0; i < n; i++) { const a = ring[i], b = ring[(i + 1) % n]; area += a.x * b.z - b.x * a.z; }
  area = Math.abs(area) / 2;
  if (area < MIN_AREA) return [];
  const found = [];
  for (let i = 0; i < n; i++) {
    const v = ring[i], p = ring[(i + n - 1) % n], q = ring[(i + 1) % n];
    const l1 = Math.hypot(p.x - v.x, p.z - v.z), l2 = Math.hypot(q.x - v.x, q.z - v.z);
    if (l1 < 14 || l2 < 14) continue;
    const e1x = (p.x - v.x) / l1, e1z = (p.z - v.z) / l1, e2x = (q.x - v.x) / l2, e2z = (q.z - v.z) / l2;
    const angle = Math.acos(Math.max(-1, Math.min(1, e1x * e2x + e1z * e2z)));
    if (angle < 0.87 || angle > 2.36) continue;
    // along the longer side, and in from it toward the other
    const [ux, uz, ox, oz] = l1 >= l2 ? [e1x, e1z, e2x, e2z] : [e2x, e2z, e1x, e1z];
    let vx = -uz, vz = ux;
    if (vx * ox + vz * oz < 0) { vx = -vx; vz = -vz; }
    const s = 0.85 + 0.3 * hash(v.x, v.z, k);
    const hw = HEAP.w / 2 * s, hd = HEAP.d / 2 * s;
    const sinA = Math.sin(angle), cotA = Math.cos(angle) / sinA;
    // (far enough along that the slanting other side is clear of it too)
    const along = hw + MARGIN + Math.max(0, (hd + MARGIN) * cotA) + (hd + MARGIN) / sinA * 0.15;
    const x = v.x + ux * along + vx * (hd + MARGIN), z = v.z + uz * along + vz * (hd + MARGIN);
    let fits = onLot(rings, x, z);
    for (let j = 0; fits && j < 16; j++) {
      const a = (j / 16) * Math.PI * 2, cx = Math.cos(a) * (hw + 0.6), cz = Math.sin(a) * (hd + 0.6);
      fits = onLot(rings, x + ux * cx + vx * cz, z + uz * cx + vz * cz);
    }
    if (fits) found.push({ x, z, ux, uz, vx, vz, s, order: hash(x, z, 7) });
  }
  found.sort((a, b) => a.order - b.order);
  const chosen = [];
  for (const f of found) {
    if (chosen.length >= (area >= TWO_AREA ? 2 : 1)) break;
    if (chosen.every((c) => Math.hypot(c.x - f.x, c.z - f.z) > SPACING)) chosen.push(f);
  }
  return chosen;
}

function buildSnowBanks(group) {
  group.name = 'SnowBanks';
  // (the lots' heaps, shown with the snow; the plow's own, always)
  const lots = new THREE.Group();
  lots.name = 'Lot snow heaps';
  lots.visible = false;
  group.add(lots);
  const heaps = [];
  PARKING_LOTS.forEach((rings, k) => {
    for (const f of lotHeaps(rings, k)) {
      heaps.push({ ...f, w: HEAP.w * f.s, d: HEAP.d * f.s, h: HEAP.h * f.s * (0.9 + 0.2 * hash(f.z, f.x, 3)), g: groundHeight(f.x, f.z),
        variant: Math.floor(hash(f.x, f.z, 5) * 3),
        // (whether the drawn heap's own z runs along v or against it: the shoulder's side of it, for `top`)
        zs: Math.sign(f.vz * f.ux - f.vx * f.uz) || 1 });
    }
  });
  // drawn as three shapes, each one instanced mesh
  const mat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.82, metalness: 0 });
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  for (let v = 0; v < 3; v++) {
    const mine = heaps.filter((hp) => hp.variant === v);
    if (!mine.length) continue;
    const mesh = new THREE.InstancedMesh(heapGeo(1.7 + v * 2.9), mat, mine.length);
    mesh.name = `Snow heaps ${v}`;
    // Draw only nearby lot heaps. The plow's movable piles and all
    // ramp/parking queries stay independent of visibility.
    if (MOBILE) {
      mesh.userData.cullDistance = 1500;
      detailRange(mesh);
    }
    mesh.castShadow = mesh.receiveShadow = true;
    mine.forEach((hp, i) => {
      // its local x along the lot's side (ux, uz), z out from it
      q.setFromAxisAngle(up, Math.atan2(-hp.uz, hp.ux));
      p.set(hp.x, hp.g, hp.z);
      sc.set(hp.s, hp.h / HEAP.h, hp.s);
      mesh.setMatrixAt(i, m.compose(p, q, sc));
    });
    mesh.computeBoundingSphere();
    lots.add(mesh);
  }
  // a coarse grid of them, for `top` and `keepOut`
  const grid = new Map();
  for (const hp of heaps) {
    const r = hp.w / 2 + 3;
    for (let cx = Math.floor((hp.x - r) / CELL); cx <= Math.floor((hp.x + r) / CELL); cx++)
      for (let cz = Math.floor((hp.z - r) / CELL); cz <= Math.floor((hp.z + r) / CELL); cz++) {
        const key = cx * 100000 + cz;
        if (!grid.has(key)) grid.set(key, []);
        grid.get(key).push(hp);
      }
  }
  const near = (x, z) => grid.get(Math.floor(x / CELL) * 100000 + Math.floor(z / CELL));
  // how far out (x, z) is across a heap, 0 at its peak and 1 at its foot, the foot taken out by `pad` metres (or across
  // its shoulder)
  const across = (hp, x, z, pad = 0, shoulder = false) => {
    let lx = (x - hp.x) * hp.ux + (z - hp.z) * hp.uz, lz = (x - hp.x) * hp.vx + (z - hp.z) * hp.vz;
    let hw = hp.w / 2, hd = hp.d / 2;
    if (shoulder) { lx -= hw * SHOULDER.x * 2; lz -= hd * SHOULDER.z * 2 * hp.zs; hw *= SHOULDER.w; hd *= SHOULDER.d; }
    return Math.hypot(lx / (hw + pad), lz / (hd + pad));
  };
  log(`[snow banks] ${heaps.length} plowed heaps in the corners of ${PARKING_LOTS.length} parking lots`);

  // ---- the plow's own: its windrow's pieces and its heaps, each a ring of instances, hidden ones scaled to nothing
  const zero = new THREE.Matrix4().makeScale(0, 0, 0);
  const pool = (geo, n, name) => {
    const mesh = new THREE.InstancedMesh(geo, mat, n);
    mesh.name = name;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false; // (anywhere in the town, wherever the plow has been)
    for (let i = 0; i < n; i++) mesh.setMatrixAt(i, zero);
    mesh.count = 0;
    group.add(mesh);
    return { mesh, items: new Array(n).fill(null), cursor: 0, n };
  };
  const ridges = pool(coneGeo(4.4, RIDGE.len, RIDGE.wid, RIDGE.h), MAX_RIDGE, 'Plowed windrow');
  const piles = pool(heapGeo(1.7), MAX_PILES, 'Plowed heaps');
  // (their own grid, as they come and go)
  const dgrid = new Map();
  const cellsOf = (it, fn) => {
    const r = it.w / 2 + 1;
    for (let cx = Math.floor((it.x - r) / CELL); cx <= Math.floor((it.x + r) / CELL); cx++)
      for (let cz = Math.floor((it.z - r) / CELL); cz <= Math.floor((it.z + r) / CELL); cz++) fn(cx * 100000 + cz);
  };
  const forget = (P, i) => {
    const it = P.items[i];
    if (!it) return;
    cellsOf(it, (key) => { const l = dgrid.get(key); const j = l?.indexOf(it) ?? -1; if (j >= 0) l.splice(j, 1); if (l && !l.length) dgrid.delete(key); });
    P.items[i] = null;
    P.mesh.setMatrixAt(i, zero);
    P.mesh.instanceMatrix.needsUpdate = true;
  };
  // one laid at (x, z) on ground `g`, its long side along (ux, uz), its size `s` of the drawn shape's across and `hs` up
  const put = (P, x, z, g, ux, uz, w, d, h, s, hs) => {
    const i = P.cursor;
    forget(P, i);
    P.cursor = (i + 1) % P.n;
    P.mesh.count = Math.max(P.mesh.count, i + 1);
    // (local z along v = (-uz, ux), so the shoulder's side needs no turning over: zs 1)
    const it = { x, z, g, ux, uz, vx: -uz, vz: ux, w: w * s, d: d * s, h: h * hs, zs: 1, slot: i, pool: P, shoulder: P === piles };
    P.items[i] = it;
    cellsOf(it, (key) => { if (!dgrid.has(key)) dgrid.set(key, []); dgrid.get(key).push(it); });
    q.setFromAxisAngle(up, Math.atan2(-uz, ux));
    P.mesh.setMatrixAt(i, m.compose(p.set(x, g, z), q, sc.set(s, hs, s)));
    P.mesh.instanceMatrix.needsUpdate = true;
    return it;
  };
  const coneTop = (it, x, z) => {
    let top = -Infinity;
    const t = across(it, x, z);
    if (t < 1) top = it.g + it.h * (1 - t);
    if (it.shoulder) { const ts = across(it, x, z, 0, true); if (ts < 1) top = Math.max(top, it.g + it.h * SHOULDER.h * (1 - ts)); }
    return top;
  };

  // what the plow driven has on its blade, how far it's pushed since it last dropped it, and where the blade and its
  // last windrow piece were
  const plow = { carried: 0, run: 0, bx: 0, bz: 0, on: false, rx: 0, rz: 0, laid: false };
  // the ground the plow stands on carried to (x, z) beside or ahead of it, if the ground there is about level with it
  // (not off a bridge's edge, nor down onto the road from a heap it's up on)
  const groundBy = (car, x, z) => {
    const g = groundHeight(x, z);
    return Math.abs(g - car.position.y) < 0.6 ? car.position.y - 0.02 : null;
  };
  function dump(car) {
    const s = Math.min(1, 0.35 + 0.65 * plow.carried / FULL);
    const sn = Math.sin(car.heading), cs = Math.cos(car.heading);
    // across the blade's face, a little ahead of it, the shoulder to the trailing end
    const reach = BLADE.z + 0.45 + HEAP.d / 2 * s * 0.75;
    const x = car.position.x + sn * reach, z = car.position.z + cs * reach, g = groundBy(car, x, z);
    plow.carried = 0; plow.run = 0;
    if (g == null) return;
    put(piles, x, z, g, cs, -sn, HEAP.w, HEAP.d, HEAP.h, s, s);
    log(`[snow banks] the plow left a heap ${(HEAP.h * s).toFixed(1)} m high`);
  }

  return {
    group, heaps,
    // (snow-cover.js's share of the town white: the heaps out once the plows have been)
    show(cover) {
      lots.visible = (cover || 0) >= SHOW_AT;
      log(`[snow banks] ${lots.visible ? 'heaped in the lots' : 'none: not enough snow'}`);
    },
    // The heaps' top at (x, z), or -Infinity off them (or with no snow): an even cone from foot to peak; and the plow's
    // windrows and heaps
    top(x, z) {
      let top = -Infinity;
      const list = lots.visible && near(x, z);
      if (list) for (const hp of list) top = Math.max(top, coneTop(hp, x, z));
      const mine = dgrid.get(Math.floor(x / CELL) * 100000 + Math.floor(z / CELL));
      if (mine) for (const it of mine) top = Math.max(top, coneTop(it, x, z));
      return top;
    },
    // Each frame (main.js): the snowplow the player drives, through snow lying or falling, pushes it up on its blade
    // and off the blade's trailing end into a windrow beside its way, picks up its own heaps and windrow it drives back
    // into, and leaves what it carries in a heap where it stops or backs off
    plowStep(dt, car, driving) {
      const on = driving && car?.special === 'snowplow' && !car.airborne && !car.tumble && ((car.roadSnow || 0) > 0.15 || lots.visible);
      if (!on) { plow.on = plow.laid = false; plow.carried = plow.run = 0; return; }
      const sn = Math.sin(car.heading), cs = Math.cos(car.heading), reach = BLADE.z + 0.45;
      const bx = car.position.x + sn * reach, bz = car.position.z + cs * reach;
      const close = plow.on && Math.hypot(bx - plow.bx, bz - plow.bz) < 6;
      const x0 = close ? plow.bx : bx, z0 = close ? plow.bz : bz;
      plow.on = true; plow.bx = bx; plow.bz = bz;
      const v = car.speed || 0;
      if (v > 1) {
        // what it drives into of its own is taken up on the blade: a heap once the blade reaches its near foot, a
        // windrow piece once the blade's over its middle
        const dx = bx - x0, dz = bz - z0, l2 = dx * dx + dz * dz;
        const keys = new Set();
        cellsOf({ x: bx, z: bz, w: 12 }, (key) => keys.add(key));
        for (const key of keys) for (const it of [...(dgrid.get(key) || [])]) {
          const ex = it.x - x0, ez = it.z - z0, t = l2 > 0 ? Math.max(0, Math.min(1, (ex * dx + ez * dz) / l2)) : 0;
          const reachIt = BLADE_HALF + (it.shoulder ? it.d / 2 * 0.7 : 0);
          if (Math.hypot(ex - dx * t, ez - dz * t) > reachIt) continue;
          plow.carried += it.shoulder ? FULL * (it.h / HEAP.h) ** 3 : 0.5;
          forget(it.pool, it.slot);
        }
        plow.run += v * dt;
        plow.carried = Math.min(FULL, plow.carried + v * dt);
        // the windrow: off the blade's trailing end (`bladeShove` throws cars that way too), building up over the first
        // few metres pushed
        const tx = -cs, tz = sn; // (toward the trailing end)
        const out = BLADE_HALF + RIDGE.wid / 2 - 0.15;
        const rx = bx + tx * out - sn * 1.2, rz = bz + tz * out - cs * 1.2;
        if (!plow.laid || Math.hypot(rx - plow.rx, rz - plow.rz) > 6) { plow.laid = true; plow.rx = rx; plow.rz = rz; }
        else if (Math.hypot(rx - plow.rx, rz - plow.rz) >= RIDGE.every) {
          const g = groundBy(car, rx, rz);
          if (g != null) {
            const k = hash(rx, rz, 11), grow = Math.min(1, 0.3 + plow.run / 10);
            put(ridges, rx, rz, g, sn, cs, RIDGE.len, RIDGE.wid, RIDGE.h, 0.85 + 0.3 * k, grow * (0.8 + 0.4 * hash(rz, rx, 12)));
          }
          plow.rx = rx; plow.rz = rz;
        }
      } else if (v < 0.4 && plow.carried > 2) dump(car);
    },
    // no car parked with its middle within a car's half length of a heap's foot
    keepOut(x, z) {
      const list = near(x, z);
      return !!list && list.some((hp) => across(hp, x, z, 2.4) < 1);
    }
  };
}

export { buildSnowBanks };
