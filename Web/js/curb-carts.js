// Trash, recycling and compost carts out at the curb on pickup day. The City of Ann Arbor picks up each house's trash
// and recycling on the same weekday, by zone (its Collection Routes, written into data/collection-days.json by
// Assets/Tools/build-humps-carts-champions.py); compost goes out the same day from April to mid-December. So on a
// weekday, every house and duplex in that day's zone (its address points, on single- and two-family land) has a dark blue
// trash cart and a royal blue recycling cart in the street at its curb, and about a third a brown compost cart too. A car
// sends them flying (knockdowns.js: main.js makes each one's collider from `obstacles`).
import * as THREE from 'three/webgpu';
import { blockAt, nearestRoads } from './city-config.js';
import { blockLift } from './wheel-support.js';
import { landUseAt, LAND_USE } from './districts.js';
import { drawOver, groundHeight, groundSlope } from './terrain.js';
import { ROAD_LAYER_PULL } from './ground-lifts.js';
import { createContactShadowMaterial } from './tsl-materials.js';
import { detailRange } from './scene-culling.js';
import { TIER, XBOX } from './device-tier.js';
import { collectionFinish, routes, cartGeometry, bagGeometry } from './cart-model.js';
import { curbParking } from './parked-cars.js';
import { ACTIVE_WORLD } from './world-pack.js';

// Which weekday it is in Ann Arbor (1 Monday ... 7 Sunday), and whether compost is being picked up
function today() {
  const now = Date.now();
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: ACTIVE_WORLD.timeZone, weekday: 'short', month: 'numeric', day: 'numeric' })
    .formatToParts(now);
  const get = (t) => parts.find((p) => p.type === t)?.value;
  const day = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(get('weekday')) + 1;
  const month = +get('month'), date = +get('day');
  const compost = month >= 4 && (month < 12 || date <= 15);
  // leaf season (the city's fall leaf collection, early October to mid December): paper yard bags of leaves too
  const leafBags = month >= 10 && (month < 12 || date <= 12);
  return { day, compost, leafBags, name: ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'][day] };
}

function inRing(ring, x, z) {
  let inside = false;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const xi = ring[i], zi = ring[i + 1], xj = ring[j], zj = ring[j + 1];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

// the street in front of (x, z), within 40 m: the nearest point on its middle, its direction and width
function streetBeside(x, z) {
  const near = nearestRoads(x, z, 40)[0];
  if (!near || near.road.highway) return null;
  const { pts, w } = near.road;
  let best = null;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], dx = pts[i + 1].x - a.x, dz = pts[i + 1].z - a.z, L2 = dx * dx + dz * dz || 1e-9;
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / L2));
    const px = a.x + t * dx, pz = a.z + t * dz, d = Math.hypot(px - x, pz - z);
    if (!best || d < best.d) { const L = Math.sqrt(L2); best = { x: px, z: pz, ux: dx / L, uz: dz / L, d }; }
  }
  return best && { ...best, w: w || 8, name: near.road.name };
}

// Miller's two-way bikeway takes most of one side. The westbound
// lane runs right up to the opposite curb. Use the verge on both
// sides, following the actual block edge even where the street widens.
function vergeOffset(x, z, nx, nz, half) {
  let lo = half - 1.5, hi = half + 1.5;
  const block = blockAt(x + nx * hi, z + nz * hi);
  if (!block || block.median || blockAt(x + nx * lo, z + nz * lo)) return null;
  for (let i = 0; i < 8; i++) {
    const mid = (lo + hi) / 2;
    if (blockAt(x + nx * mid, z + nz * mid) === block) hi = mid;
    else lo = mid;
  }
  return hi + .56;
}

// a steady number in 0..1 for a place, so the same house always puts out the same carts
const hash = (x, z, k) => {
  const s = Math.sin(x * 12.9898 + z * 78.233 + k * 37.719) * 43758.5453;
  return s - Math.floor(s);
};

// Use the same short, soft footprint as the parked vehicles. One draw
// for both routes. A cart has no contact while airborne.
function collectionShade(group) {
  const mat = drawOver(createContactShadowMaterial(), ROAD_LAYER_PULL.shade);
  const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), mat, 512);
  mesh.name = 'CollectionShade';
  mesh.frustumCulled = false;
  mesh.renderOrder = 997;
  mesh.count = 0;
  group.add(mesh);
  const up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), scale = new THREE.Vector3();
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), tilt = new THREE.Quaternion();
  const first = new THREE.Vector3(Infinity, 0, 0);
  function collect(cm, eye) {
    for (const c of cm.nearColliders(eye.x, eye.z, 74)) {
      const k = c.knock;
      if (k?.kind !== 'cart' || k.down || mesh.count === mesh.instanceMatrix.count) continue;
      const { x, z, loose, last } = k, bag = k.r < .3;
      if ((x - eye.x) ** 2 + (z - eye.z) ** 2 > 70 ** 2) continue;
      const [dx, dz] = groundSlope(x, z, k.r);
      const yaw = loose ? Math.atan2(last[4], last[6]) : k.yaw;
      tilt.setFromUnitVectors(up, p.set(-dx, 1, -dz).normalize());
      q.setFromAxisAngle(up, yaw).premultiply(tilt);
      p.set(x, k.g + .009, z);
      if (bag) scale.set(.57, 1, loose ? 1.12 : .47);
      else scale.set(loose ? 1.05 : .89, 1, loose ? 1.45 : 1.04);
      mesh.setMatrixAt(mesh.count++, m.compose(p, q, scale));
    }
  }
  return {
    invalidate() { first.x = Infinity; },
    update(cm, eye) {
      if (first.distanceToSquared(eye) < 36) return;
      first.copy(eye);
      mesh.count = 0;
      collect(cm, first);
      mesh.visible = mesh.count > 0;
      if (mesh.visible) {
        mesh.instanceMatrix.clearUpdateRanges();
        mesh.instanceMatrix.addUpdateRange(0, mesh.count * 16);
        mesh.instanceMatrix.needsUpdate = true;
      }
    }
  };
}

function buildCurbCarts(group, data, addresses, busBays = []) {
  group.name = 'CurbCarts';
  const { day, compost, leafBags, name } = today();
  const rings = data?.zones?.[day] || [];
  const carts = [];
  const bags = []; // leaf season: a few paper bags of leaves beside some houses' carts
  if (rings.length && addresses?.length) {
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const r of rings) for (let i = 0; i < r.length; i += 2) {
      minX = Math.min(minX, r[i]); maxX = Math.max(maxX, r[i]); minZ = Math.min(minZ, r[i + 1]); maxZ = Math.max(maxZ, r[i + 1]);
    }
    const taken = new Map(); // 6 m squares of curb already holding a house's carts
    const free = (x, z) => {
      const k = Math.floor(x / 6) * 100000 + Math.floor(z / 6);
      if (taken.has(k)) return false;
      taken.set(k, true);
      return true;
    };
    // kept out of the stalls a parked car stands in and out of the driveways' mouths (parked-cars.js)
    const { spots, nearCut } = curbParking();
    // Keep bins out of the boarding area even when a stall is empty.
    for (const st of busBays) spots.push(st);
    const stallCells = new Map();
    for (const st of spots) {
      const k = Math.floor(st.x / 20) * 100000 + Math.floor(st.z / 20);
      if (!stallCells.has(k)) stallCells.set(k, []);
      stallCells.get(k).push(st);
    }
    const inStall = (x, z) => {
      const gx = Math.floor(x / 20), gz = Math.floor(z / 20);
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
        for (const st of stallCells.get((gx + i) * 100000 + gz + j) || []) if (Math.hypot(st.x - x, st.z - z) < 3.6) return true;
      }
      return false;
    };
    const clear = (x, z) => !inStall(x, z) && !nearCut(x, z, 3.2);
    for (let i = 0; i + 2 < addresses.length; i += 3) {
      const x = addresses[i], z = addresses[i + 1];
      if (x < minX || x > maxX || z < minZ || z > maxZ) continue;
      const use = landUseAt(x, z);
      if (use !== LAND_USE.SINGLE_FAMILY && use !== LAND_USE.TWO_FAMILY) continue;
      let inside = false;
      for (const r of rings) if (inRing(r, x, z)) inside = !inside;
      if (!inside) continue;
      const s = streetBeside(x, z);
      if (!s || s.d < 4) continue;
      // in the street at the curb on the house's side, just up the street from in front of it (clear of the drive)
      const side = Math.sign((x - s.x) * s.uz - (z - s.z) * s.ux) || 1;
      const nx = s.uz * side, nz = -s.ux * side; // from the street's middle toward the house
      const verge = s.name === 'Miller Ave';
      const kinds = ['trash', 'recycling'];
      if (compost && hash(x, z, 2) < 0.35) kinds.push('compost');
      // (and down the street from it, the drive's other side, where up the street is a parked car or the drive)
      const reach = (kinds.length - 1) * 0.4;
      const along = 2.2 + hash(x, z, 1) * 1.2;
      let cx = 0, cz = 0, ok = false;
      for (const a of [along, -along, along + 2.5, -along - 2.5]) {
        const ax = s.x + s.ux * a, az = s.z + s.uz * a;
        const off = verge ? vergeOffset(ax, az, nx, nz, s.w / 2) : s.w / 2 - .61;
        if (off === null) continue;
        cx = ax + nx * off; cz = az + nz * off;
        // Keep even the outer lid corners and wheels behind a curved curb.
        if (verge && (!blockAt(cx - nx * .49 - s.ux * (reach + .4), cz - nz * .49 - s.uz * (reach + .4)) ||
            !blockAt(cx - nx * .49 + s.ux * (reach + .4), cz - nz * .49 + s.uz * (reach + .4)))) continue;
        if (clear(cx - s.ux * reach, cz - s.uz * reach) && clear(cx + s.ux * reach, cz + s.uz * reach)) { ok = true; break; }
      }
      if (!ok || !free(cx, cz)) continue;
      // facing the street, side by side along the curb, each a little askew
      const yaw = Math.atan2(-nx, -nz);
      kinds.forEach((kind, k) => {
        const a = (k - (kinds.length - 1) / 2) * 0.8;
        carts.push({ kind, x: cx + s.ux * a, z: cz + s.uz * a, verge, yaw: yaw + (hash(x, z, 3 + k) - 0.5) * 0.35 });
      });
      // and in leaf season, about half the houses a row of 2 to 6 bags along the curb past them
      if (leafBags && hash(x, z, 9) < 0.5) {
        const n = 2 + Math.floor(hash(x, z, 10) * 5);
        const dir = hash(x, z, 11) < 0.5 ? 1 : -1;
        for (let b = 0; b < n; b++) {
          const a = dir * ((kinds.length - 1) * 0.4 + 0.7 + b * 0.5);
          const bx = cx + s.ux * a + nx * 0.15, bz = cz + s.uz * a + nz * 0.15;
          if (!clear(bx, bz) || (verge && !blockAt(bx - nx * .34, bz - nz * .34))) break;
          bags.push({ x: bx, z: bz, verge, yaw: yaw + (hash(x, z, 20 + b) - 0.5) * 0.8, s: 0.92 + hash(x, z, 30 + b) * 0.16, tone: hash(x, z, 40 + b) });
        }
      }
    }
  }

  const obstacles = [];
  if (carts.length || bags.length) {
    const { mat, rect } = collectionFinish();
    const fine = !XBOX && TIER.name !== 'phone' && TIER.name !== 'slow';
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), tilt = new THREE.Quaternion();
    const p = new THREE.Vector3(), scale = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    const normal = new THREE.Vector3(), color = new THREE.Color();
    const dark = new THREE.Color(0x7d5f3a);
    function place(list, bag) {
      if (!list.length) return;
      const make = detailed => bag ? bagGeometry(detailed) : cartGeometry(rect, detailed);
      const geo = make(fine);
      const tints = new THREE.InstancedBufferAttribute(new Float32Array(list.length * 4), 4);
      geo.setAttribute('cartTint', tints);
      const mesh = new THREE.InstancedMesh(geo, mat, list.length);
      mesh.name = bag ? 'LeafBags' : 'CurbCarts';
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.userData.cullDistance = fine ? 320 : 120 / Math.max(.1, TIER.farCut);
      if (fine) detailRange(mesh, make(false), bag ? 22 : 38);
      list.forEach(({ x, z, yaw, kind, tone, s, verge }, i) => {
        const [dx, dz] = groundSlope(x, z, bag ? .15 : .28);
        p.set(x, groundHeight(x, z) + (verge ? blockLift(x, z) : 0), z);
        tilt.setFromUnitVectors(up, normal.set(-dx, 1, -dz).normalize());
        q.setFromAxisAngle(up, yaw).premultiply(tilt);
        if (bag) {
          scale.set(s, s * (.94 + tone * .1), s);
          color.setHex(0xb28d5c).lerp(dark, tone * .7);
        } else {
          scale.setScalar(1);
          color.setHex(routes[kind][0]).multiplyScalar(.84 + .3 * hash(x, z, 66));
        }
        mesh.setMatrixAt(i, m.compose(p, q, scale));
        tints.setXYZW(i, color.r, color.g, color.b, bag ? 0 : routes[kind][1]);
        obstacles.push({ x, z, yaw, r: bag ? .24 : .36, kind: 'cart', height: bag ? .85 : 1.1, parts: [mesh, i] });
      });
      mesh.computeBoundingSphere();
      group.add(mesh);
    }
    place(carts, false);
    place(bags, true);
  }
  const shade = carts.length ? collectionShade(group) : null;
  return { count: carts.length, bags: bags.length, day: rings.length ? name : null, obstacles, shade };
}

// The weekday name whose carts would be out now (as buildCurbCarts's `day`), or null when no zone's are: main.js
// compares it with the carts built, when Ann Arbor's date turns over while it's played
function cartDay(data) {
  const { day, name } = today();
  return (data?.zones?.[day] || []).length ? name : null;
}

export { buildCurbCarts, cartDay };
