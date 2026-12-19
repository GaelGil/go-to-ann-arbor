import * as THREE from 'three/webgpu';
import { cameraPosition, positionWorld, smoothstep, uniform } from 'three/tsl';
import { createCarSnow, writeCarSnow } from './car-snow.js';
import { carCasters, shadeCapacity, SHADE_REACH } from './car-shade.js';
import { SHADOW_PROXY_LAYER } from './scene-culling.js';
import { footprint, instancedFootprints, parkedFootprint } from './axle-contact.js';
import { log } from '../lamp-game.js';
import { curbCuts, curbCutTest } from './yards.js';
import { PARKING_LOTS } from './city-config.js';
import { GEO } from './world-geodata.js';
import { BODY_SPECS, buildCarGeometry, buildCarProxyGeometry, buildSteerableWheelGeo, carAttributes, createLoftedCarMaterial, createCarWheelMaterial, annArborCar, kindNow } from './cars.js';
import { MOTO_SPECS, buildMotoGeometry, createMotoMaterial } from './motorcycles.js';
import { groundHeight, groundTilt } from './terrain.js';
import { curbStalls } from './curb-parking.js';
import { vehicleContact, resolveVehicleContact } from './vehicle-physics.js';
import { createContactShadowMaterial } from './tsl-materials.js';
import { TIER, MOBILE } from './device-tier.js';
import { decoOf, createCarDecor } from './holidays.js';
import { rackOf, bikeHexOf, createCarBikes } from './car-bikes.js';
import { cargoOf, cargoHexOf, createCarCargo } from './car-cargo.js';
import { OTHER_TUMBLE_DV, tumbleBody, createTumble, kickTumble, pushTumble, stepTumble, poseOf, tumbleMatrix } from './car-tumble.js';

// Parked cars: about two in five stalls of a small surface parking lot and one in four of a big one (in the stalls parking-stripes.js paints: rows
// off the lot's longest edge, back to back every 18 m), and the curb lanes of the main streets downtown, around campus
// and in Kerrytown where the street is wide enough beside its traffic lanes. Each is a solid box to the player, a body
// of its own weight that a car hitting it shoves along and spins (handbrake on, so it slides to a stop: step()), drawn with the traffic's car models, in full near the camera and as the light stand-in further off,
// re-sorted a few times a second around wherever the camera is. Streamed (a phone, a Mac with less memory:
// device-tier.js), only the cars within STREAM_R of the camera are made, in cells filled in and let go as it moves, their
// boxes handed to the player's colliders then (`onColliders`); the cars the player takes or leaves are remembered by
// where they stood.

const STALL_W = 2.7, MODULE = 18;
const NEAR = 55, FAR = Math.round(320 * (TIER.farCut || 1)), SORT_STEP = 12;
// Keep the active physics neighbourhood wider than the visible cars and the parking manoeuvres.
// On phones, build smaller blocks so crossing into a dense lot doesn't create hundreds of cars at once.
const CELL = MOBILE ? 125 : 250, STREAM_R = MOBILE ? 205 : 550, LET_GO = MOBILE ? 280 : 750;
const VISIT_R = 300;
const LAWN_Y = LIFT.lawn + 0.004; // Lamp: the driveways' height (city-grid.js, LAWN_Y + 0.004)
import { LIFT } from './ground-lifts.js';

const MASS = { muscle: 1600, supercar: 1500, roadster: 1050, coupe: 1450, gt: 1800, sedan: 1600, suv: 2100, minivan: 2000, pickup: 2400, van: 2700, sports: 1450, evsedan: 1850, evhatch: 2100, wedgetruck: 3100, evsuv: 2700, evpickup: 3000 };
// (Lamp: three electric sedans, two electric hatchbacks and the odd wedge truck in every 40)
const RARE = ['muscle', 'roadster', 'muscle', 'roadster', 'supercar', 'gt'];
const KINDS = ['sedan', 'evsedan', 'suv', 'sedan', 'suv', 'minivan', 'evhatch', 'pickup', 'sedan', 'suv', 'van', 'sedan', 'suv', 'pickup', 'sports',
  'sedan', 'suv', 'evsedan', 'coupe', 'suv', 'minivan', 'suv', 'pickup', 'sedan', 'evhatch', 'van', 'sedan', 'suv', 'pickup', 'sedan',
  'evsedan', 'suv', 'sedan', 'evsuv', 'wedgetruck', 'sedan', 'suv', 'minivan', 'evpickup', 'sedan'];
// a car's body, or a two-wheeler's (a bike the player rode, left standing where they got off it)
const specOf = (kind) => BODY_SPECS[kind] || MOTO_SPECS[kind];
const hash = (x, z, k = 0) => { const v = Math.sin(x * 12.9898 + z * 78.233 + k * 37.719) * 43758.5453; return v - Math.floor(v); };

function inside(ring, x, z) {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j];
    if ((a.z > z) !== (b.z > z) && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) c = !c;
  }
  return c;
}
const inLot = (rings, x, z) => inside(rings[0], x, z) && !rings.slice(1).some((h) => inside(h, x, z));

// The lot's frame, as parking-stripes.js draws its stalls: its longest edge's start, along it, and into the lot
function lotFrame(ring) {
  let best = 0, ox = 0, oz = 0, ax = 1, az = 0, cx = 0, cz = 0;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i], q = ring[(i + 1) % ring.length];
    cx += p.x; cz += p.z;
    const L = Math.hypot(q.x - p.x, q.z - p.z);
    if (L > best) { best = L; ox = p.x; oz = p.z; ax = (q.x - p.x) / L; az = (q.z - p.z) / L; }
  }
  cx /= ring.length; cz /= ring.length;
  const s = (cx - ox) * -az + (cz - oz) * ax >= 0 ? 1 : -1;
  return { ox, oz, ax, az, nx: -az * s, nz: ax * s };
}

// `free`: the stalls left empty, for a driver to pull into now and then (parked-life.js); each stall of a lot keeps its
// lot (`lot`: its outline, the way along its aisles and the middle of the aisle in front of the stall)
function lotCars(out, free = null) {
  // A stall is taken once where mapped lots overlap. Use the same 2.2 m grid
  // for both passes without storing a temporary key on every parked-life stall.
  const stallKey = (x, z) => Math.round(x / 2.2) * 100000 + Math.round(z / 2.2);
  const used = new Set();
  // and none stands on a light pole (the lots' post-top lamps: GEO.streetlights, which street-details.js puts up)
  const poles = new Map(), L = GEO.streetlights || [];
  for (let i = 0; i + 3 < L.length; i += 4) {
    const k = Math.floor(L[i] / 10) * 100000 + Math.floor(L[i + 1] / 10);
    if (!poles.has(k)) poles.set(k, []);
    poles.get(k).push(L[i], L[i + 1]);
  }
  const onPole = (x, z, f) => {
    const gx = Math.floor(x / 10), gz = Math.floor(z / 10);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const c = poles.get((gx + i) * 100000 + gz + j);
      if (c) for (let k = 0; k < c.length; k += 2) {
        const dx = c[k] - x, dz = c[k + 1] - z;
        if (Math.abs(dx * f.ax + dz * f.az) < 1.05 + 0.35 && Math.abs(dx * f.nx + dz * f.nz) < 2.5 + 0.35) return true;
      }
    }
    return false;
  };
  for (const rings of PARKING_LOTS) {
    const ring = rings[0];
    if (ring.length < 3) continue;
    const f = lotFrame(ring);
    // about two in five stalls of a small lot are taken, and one in four of a big one (a mall's, a stadium's)
    let area = 0;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) area += ring[j].x * ring[i].z - ring[i].x * ring[j].z;
    area = Math.abs(area) / 2;
    const fill = area > 20000 ? 0.25 : area > 6000 ? 0.32 : 0.42;
    let uMax = 0, vMax = 0, uMin = 0;
    for (const p of ring) {
      const u = (p.x - f.ox) * f.ax + (p.z - f.oz) * f.az, v = (p.x - f.ox) * f.nx + (p.z - f.oz) * f.nz;
      uMin = Math.min(uMin, u); uMax = Math.max(uMax, u); vMax = Math.max(vMax, v);
    }
    const lot = { rings, ax: f.ax, az: f.az };
    for (let m = 0; m * MODULE < vMax; m++) {
      // a row facing in off each module's start, and one backed onto the next module's
      for (const [vc, facing] of [[m * MODULE + 2.9, -1], [m * MODULE + 15.25, 1]]) {
        // (the aisle between the two rows: its middle, from this row's stall)
        const toAisle = m * MODULE + 9.075 - vc;
        for (let u = Math.floor(uMin / STALL_W) * STALL_W + STALL_W / 2; u < uMax; u += STALL_W) {
          const x = f.ox + f.ax * u + f.nx * vc, z = f.oz + f.az * u + f.nz * vc;
          const empty = hash(x, z, 1) > fill;
          if (empty && !free) continue;
          const key = stallKey(x, z);
          if (used.has(key)) continue;
          let ok = true;
          for (const [du, dv] of [[-1.05, -2.5], [1.05, -2.5], [1.05, 2.5], [-1.05, 2.5]]) {
            if (!inLot(rings, x + f.ax * du + f.nx * dv, z + f.az * du + f.nz * dv)) { ok = false; break; }
          }
          if (!ok || onPole(x, z, f)) continue;
          // (the aisle in front of it in the lot too, or it's a row along the lot's edge with nowhere to drive)
          const aisle = { x: x + f.nx * toAisle, z: z + f.nz * toAisle };
          const inAisle = inLot(rings, aisle.x, aisle.z);
          if (empty) {
            if (inAisle) free.push({ x, z, yaw: Math.atan2(f.nx * -Math.sign(toAisle), f.nz * -Math.sign(toAisle)), y: LAWN_Y, lot, aisle });
            continue;
          }
          // most pull in nose first, some back in
          used.add(key);
          const way = hash(x, z, 2) < 0.8 ? facing : -facing;
          out.push({ x, z, yaw: Math.atan2(f.nx * way, f.nz * way), y: LAWN_Y, ...(inAisle ? { lot, aisle } : {}) });
        }
      }
    }
  }
  // (an empty stall where another lot mapped over this one parks a car is no empty stall)
  if (free) {
    // Keep the last duplicate, in the original order, in one backwards pass.
    let start = free.length;
    for (let i = free.length - 1; i >= 0; i--) {
      const s = free[i], k = stallKey(s.x, s.z);
      if (used.has(k)) continue;
      used.add(k);
      free[--start] = s;
    }
    if (start) free.splice(0, start);
  }
}

function streetCars(out, nearCut = curbCutTest(), free = null, busBays = null) {
  // about seven in ten of the stalls marked along the parking lanes (curb-parking.js), facing the way traffic goes;
  // on a residential street's unmarked curb about half, most driveways having room for the household's cars
  // (`free`: the stalls left empty, parked-life.js; `curb`: which way the curb is from the stall)
  for (const st of curbStalls()) {
    if (busBays?.has(st)) continue;
    const empty = hash(st.x, st.z, 3) > (st.marked === false ? 0.5 : 0.72);
    if ((empty && !free) || nearCut(st.x, st.z)) continue;
    const yaw = st.side > 0 ? Math.atan2(st.tx, st.tz) : Math.atan2(-st.tx, -st.tz);
    (empty ? free : out).push({ x: st.x, z: st.z, yaw, y: 0, street: true, curb: [st.nx, st.nz, st.lane] });
  }
}

// Lamp: a car in the driveway of about two in five homes with a garage (GEO.garageDoors, the wall a driveway meets),
// nose in a metre short of the door, and a second beside it at a double door now and then. Ann Arbor plugs in: about
// two in five are electric, and most of those are charging from a box on the wall beside the door, the cable run to
// the port on its side nearest it (`charge`: the box's place and facing, the port's place on the car)
const EVS = ['evsedan', 'evhatch', 'evsedan', 'evsuv', 'evhatch', 'evsedan', 'evpickup', 'wedgetruck'];
function drivewayCars(out) {
  const D = GEO.garageDoors || [], C = curbCuts();
  const cutGrid = new Map();
  for (let i = 0; i < C.length; i += 5) {
    const k = Math.floor(C[i] / 40) * 100000 + Math.floor(C[i + 1] / 40);
    if (!cutGrid.has(k)) cutGrid.set(k, []);
    cutGrid.get(k).push(C[i], C[i + 1]);
  }
  const nearestCut = (x, z) => {
    let best = null, bd = 45;
    const gx = Math.floor(x / 40), gz = Math.floor(z / 40);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const c = cutGrid.get((gx + a) * 100000 + gz + b);
      if (c) for (let k = 0; k < c.length; k += 2) { const d = Math.hypot(c[k] - x, c[k + 1] - z); if (d < bd) { bd = d; best = [c[k], c[k + 1], d]; } }
    }
    return best;
  };
  for (let i = 0; i < D.length; i += 4) {
    const ax = D[i], az = D[i + 1], bx = D[i + 2], bz = D[i + 3];
    const mx = (ax + bx) / 2, mz = (az + bz) / 2;
    if (hash(mx, mz, 21) > 0.4) continue;
    const W = Math.hypot(bx - ax, bz - az);
    if (W < 2.2 || W > 9) continue;
    const ux = (bx - ax) / W, uz = (bz - az) / W;
    // out from the wall: toward the curb cut its driveway runs to, with room for a car before it
    const cut = nearestCut(mx, mz);
    if (!cut || cut[2] < 8) continue;
    let nx = -uz, nz = ux;
    if ((cut[0] - mx) * nx + (cut[1] - mz) * nz < 0) { nx = -nx; nz = -nz; }
    // (only a door that faces down its driveway to the street: one on a wall the drive runs along, or a house's side
    // where the map's driveway happens to touch it, isn't where a car pulls up)
    const tx = (cut[0] - mx) / cut[2], tz = (cut[1] - mz) / cut[2];
    if (tx * nx + tz * nz < 0.8) continue;
    const yaw = Math.atan2(-nx, -nz);
    const two = W > 4.6 && hash(mx, mz, 22) < 0.35;
    // the wall box at the door's end on one side or the other
    const end = hash(mx, mz, 23) < 0.5 ? -1 : 1;
    const ex = (end < 0 ? ax : bx) + ux * end * 0.45 + nx * 0.08, ez = (end < 0 ? az : bz) + uz * end * 0.45 + nz * 0.08;
    let charger = false;
    for (const o of two ? [-1, 1] : [0]) {
      // (and in about one driveway in fifty a rare one, kept in the garage for fine weekends)
      const kind = hash(mx + o, mz, 27) < 0.03 ? RARE[Math.floor(hash(mx + o, mz, 28) * RARE.length)] : hash(mx + o, mz, 24) < 0.4 ? EVS[Math.floor(hash(mx + o, mz, 25) * EVS.length)] : KINDS[Math.floor(hash(mx + o, mz, 26) * KINDS.length)];
      const spec = BODY_SPECS[kind];
      if (!spec) continue;
      const back = spec.zFront + 1.0, side = o * W / 4;
      const s = { x: mx + nx * back + ux * side, z: mz + nz * back + uz * side, yaw, y: 0, kind, driveway: true };
      // the one on the box's side plugged in (if it's electric, and most nights)
      if (EVS.includes(kind) && !charger && (o === 0 || o === end) && hash(mx + o, mz, 27) < 0.8) {
        charger = true;
        const hw = 0.92, pz = spec.zFront - 0.95;
        // the car heads -n: its side toward the box is along u * end
        s.charge = { x: ex, z: ez, yaw: Math.atan2(nx, nz),
          px: s.x - nx * pz + ux * end * hw, pz: s.z - nz * pz + uz * end * hw };
      }
      out.push(s);
    }
  }
}

// Store ordinary stalls as six doubles and a reference to their lot until
// their first visit. Full precision matters: the car, its paint and its
// accessories are all chosen by hashing the exact coordinates. Keep special
// stalls (garage chargers, trailers, parking decks) intact.
function packStalls(cells) {
  for (const [k, list] of cells) {
    if (list.length < 8 || !list.every(s => (s.aisle && s.lot) || (s.street && s.curb))) continue;
    const data = new Float64Array(list.length * 6);
    for (let i = 0; i < list.length; i++) {
      const s = list[i], p = i * 6;
      data[p] = s.x; data[p + 1] = s.z; data[p + 2] = s.yaw;
      if (s.street) data.set(s.curb, p + 3);
      else { data[p + 3] = s.aisle.x; data[p + 4] = s.aisle.z; }
      list[i] = s.lot || null;
    }
    cells.set(k, { data, lots: list });
  }
}

// Unpack once. Parking jobs and reservations can retain the same stall
// object through a reload even though its occupant is streamed out.
function stallsIn(cells, k) {
  const record = cells.get(k);
  if (!record?.data) return record;
  const { data, lots } = record;
  for (let i = 0; i < lots.length; i++) {
    const p = i * 6, x = data[p], z = data[p + 1], yaw = data[p + 2];
    lots[i] = lots[i]
      ? { x, z, yaw, y: LAWN_Y, lot: lots[i], aisle: { x: data[p + 3], z: data[p + 4] } }
      : { x, z, yaw, y: 0, street: true, curb: [data[p + 3], data[p + 4], data[p + 5]] };
  }
  cells.set(k, lots);
  return lots;
}

// `keepOut(x, z)`: where none is parked (a parked trailer rig stands there, trailers.js); `rigs`: the spots of the
// pickups that tow the parked trailers, a pickup in each
// `blocked(x, z)`: whether a building stands there (main.js, from the player's colliders), asked of a driveway's car
// when its cell is made: the map's garage doors aren't all where a car can pull up, so one that would stand in a house
// isn't parked
function buildParkedCars(group, nearTrack = null, decks = [], keepOut = null, rigs = [], blocked = null, busBays = null) {
  let spots = [], empty = [];
  lotCars(spots, empty);
  streetCars(spots, undefined, empty, busBays);
  drivewayCars(spots);
  if (keepOut) spots = spots.filter((s) => !keepOut(s.x, s.z));
  if (keepOut) empty = empty.filter((s) => !keepOut(s.x, s.z));
  for (const s of rigs) spots.push(s);
  // and the stalls up in the parking structures (parking-structures.js), level on their decks
  for (const s of decks) spots.push(s);
  // none parked across a railroad track (its middle and both ends of the car kept 3 m clear of the rails' middle)
  const offTrack = (s) => {
    const sn = Math.sin(s.yaw), cs = Math.cos(s.yaw);
    return ![0, 2.2, -2.2].some((d) => nearTrack(s.x + sn * d, s.z + cs * d, 3.2));
  };
  if (nearTrack) { spots = spots.filter(offTrack); empty = empty.filter(offTrack); }
  const streamed = TIER.stream > 0;
  const colliders = [];
  const byKind = {};
  // (a parking structure's floors stand stall over stall: each floor's car is picked by its height too, so a stack of them
  // isn't one car repeated)
  const lift = (s) => (s.deck || (s.y || 0) > 2 ? Math.round(s.y || 0) * 7.31 : 0);
  // (one parked car in about 100 a rare one: a muscle coupe, a supercar, a roadster or a grand tourer)
  const kindAt = (s) => s.kind || (hash(s.x + lift(s), s.z, 41) < 0.01 ? RARE[Math.floor(hash(s.x, s.z, 42) * RARE.length)]
    : KINDS[Math.floor(hash(s.x + lift(s), s.z, 4) * KINDS.length)]);
  const euler = new THREE.Euler(), quat = new THREE.Quaternion(), wpos = new THREE.Vector3(), wscale = new THREE.Vector3();
  const matrixOf = (c, m = new THREE.Matrix4()) => m.makeRotationFromEuler(euler.set(-c.pitch, c.yaw, -c.roll, 'YXZ'))
    .setPosition(c.x, c.g + c.y, c.z);
  // the full model's wheels are drawn on their own, as the traffic's are: the sedan's wheel scaled to this kind's
  const wheelsOf = (c, out = null) => {
    const spec = BODY_SPECS[c.kind];
    const r = spec.wheelRadius, sc = r / 0.35, cs = Math.cos(c.yaw), sn = Math.sin(c.yaw);
    const fresh = !out;
    if (fresh) out = [];
    let i = 0;
    for (let side = -1; side <= 1; side += 2) {
      for (let end = 1; end >= -1; end -= 2) {
        const wz = end * spec.wheelZ;
        const x = c.x + side * spec.wheelX * cs + wz * sn, z = c.z - side * spec.wheelX * sn + wz * cs;
        // each wheel keeps the turn it was parked at (shoved sideways, it slides rather than rolls)
        c.spins ??= [];
        c.spins[i] ??= hash(x, z, 9) * 6;
        const m = fresh ? new THREE.Matrix4() : out[i];
        // (the front ones turned as its driver steers: parked-life.js)
        m.compose(wpos.set(x, (c.deck ? c.g : groundHeight(x, z)) + c.y + r, z), quat.setFromEuler(euler.set(c.spins[i], c.yaw + (wz > 0 ? c.steer || 0 : 0), -c.roll, 'YXZ')),
          wscale.set(sc, sc, sc));
        if (fresh) out.push(m);
        i++;
      }
    }
    return out;
  };
  // One parked car: where it stands, how it's tilted on the ground and the box it is to the player
  const record = (s, kind, hex, style) => {
    const col = new THREE.Color(hex);
    const g = groundHeight(s.x, s.z);
    // one up on a parking structure's deck stands level on it, however the ground under it slopes
    const deck = s.deck || (s.y || 0) > 2;
    const [pitch, roll] = deck ? [0, 0] : groundTilt(s.x, s.z, s.yaw);
    // `home`: the spot it was parked in, which stays its own after a crash shoves it (taking it empties that spot)
    const car = { x: s.x, z: s.z, home: deck ? [s.x, s.z, s.y || 0] : [s.x, s.z], yaw: s.yaw, y: s.y || 0, street: s.street, kind, hex, deco: s.deco || 0, rack: s.rack || 0, bikeHex: s.bikeHex ?? 0x1f5fa8, bike: s.bike !== false, cargo: s.cargo || 0, cargoHex: s.cargoHex ?? 0xd9342b, cargoOn: s.cargoOn !== false, paint: [col.r, col.g, col.b], style, g, pitch, roll, deck, charge: s.charge, driveway: s.driveway };
    const spec = specOf(kind);
    const hz = (spec.zFront - spec.zRear) / 2, hx = spec.moto ? spec.halfWidth : 0.95, mid = (spec.zFront + spec.zRear) / 2;
    const cs = Math.cos(s.yaw), sn = Math.sin(s.yaw);
    const cx = s.x + sn * mid, cz = s.z + cs * mid;
    const ex = Math.abs(cs) * hx + Math.abs(sn) * hz, ez = Math.abs(sn) * hx + Math.abs(cs) * hz;
    car.collider = { minX: cx - ex, maxX: cx + ex, minZ: cz - ez, maxZ: cz + ez, minY: g + car.y, maxY: g + car.y + 1.6,
      obb: { cx, cz, hx, hz, cs, sn }, parked: car };
    if (s.spot) car.spot = s.spot;
    Object.assign(car, { mid, halfL: hz, halfW: hx, mass: MASS[kind] ?? spec.mass ?? 1600, vx: 0, vz: 0, w: 0 });
    car.mat = matrixOf(car);
    car.wheelMats = spec.moto ? null : wheelsOf(car); // (a bike's wheels are part of its model)
    return car;
  };
  // (its middle, its nose and its tail, and a metre past each end: a car nosed into a wall stands in it)
  const inHouse = (s) => {
    const sn = Math.sin(s.yaw), cs = Math.cos(s.yaw);
    try { return [0, 2.4, -2.4, 3.2, -3.2].some((d) => blocked(s.x + sn * d, s.z + cs * d)); } catch { return false; }
  };
  // Lamp: a car in a lot or at the curb with a building over it (a lot's outline in the map that runs under the garages
  // or carports beside it): its middle and a little toward each end, not past them, as a lot's stalls run up to walls
  const underRoof = (s) => {
    if (s.deck || (s.y || 0) > 0.5) return false;
    const sn = Math.sin(s.yaw || 0), cs = Math.cos(s.yaw || 0);
    try { return [0, 1.6, -1.6].some((d) => blocked(s.x + sn * d, s.z + cs * d)); } catch { return false; }
  };
  const carOf = (s) => {
    const kind = kindAt(s);
    const look = annArborCar(kind, Math.floor(hash(s.x + lift(s), s.z, 5) * 1000));
    // (a Christmas tree or antlers in their weeks: holidays.js)
    // (and now and then a bike on a roof rack or a hitch rack: car-bikes.js)
    return record({ ...s, spot: s, deco: decoOf(kind, hash(s.x + lift(s), s.z, 12), true), rack: s.deck ? 0 : rackOf(kind, hash(s.x + lift(s), s.z, 13), true),
      bikeHex: bikeHexOf(hash(s.x, s.z, 14)),
      // (or a kayak or a canoe on its roof, or lumber, a ladder or boxes on a pickup's bed: car-cargo.js)
      // (none on a pickup with a trailer hitched behind its tailgate: trailers.js)
      cargo: s.deck || s.rig ? 0 : cargoOf(kind, hash(s.x + lift(s), s.z, 15)), cargoHex: cargoHexOf(hash(s.x, s.z, 16)) }, kind, look.hex, look.style);
  };
  // streamed: the spots by cell, and the most cars of each kind there are ever within reach, for the meshes' room
  const cellKey = (x, z) => Math.floor(x / CELL) * 100000 + Math.floor(z / CELL);
  const spotCells = new Map();
  // the empty stalls by cell (streamed or not), for parked-life.js
  const emptyCells = new Map();
  for (const s of empty) {
    const k = cellKey(s.x, s.z);
    if (!emptyCells.has(k)) emptyCells.set(k, []);
    emptyCells.get(k).push(s);
  }
  const most = {};
  if (streamed) {
    const counts = new Map();
    for (const s of spots) {
      const k = cellKey(s.x, s.z);
      let list = spotCells.get(k);
      if (!list) { spotCells.set(k, (list = [])); counts.set(k, {}); }
      list.push(s);
      const kind = kindAt(s), c = counts.get(k);
      c[kind] = (c[kind] || 0) + 1;
    }
    const reach = Math.ceil(Math.max(LET_GO, VISIT_R) / CELL) + 1;
    for (const k of counts.keys()) {
      const cx = Math.floor(k / 100000 + 0.5), cz = k - cx * 100000;
      const sum = {};
      for (let ix = -reach; ix <= reach; ix++) for (let iz = -reach; iz <= reach; iz++) {
        const c = counts.get((cx + ix) * 100000 + cz + iz);
        if (c) for (const kind in c) sum[kind] = (sum[kind] || 0) + c[kind];
      }
      for (const kind in sum) most[kind] = Math.max(most[kind] || 0, sum[kind]);
    }
    for (const kind of Object.keys(most)) byKind[kind] = [];
    if (MOBILE) { packStalls(spotCells); packStalls(emptyCells); }
  } else {
    for (const s of spots) {
      const car = carOf(s);
      colliders.push(car.collider);
      (byKind[car.kind] ||= []).push(car);
    }
  }


  // per kind: the full model near the camera and the stand-in further off, with room for every car of the kind and a
  // few more (the cars the player leaves where they took another, made for a kind as it's first left); streamed, room
  // for the most there are ever within reach
  const SPARE = 12;
  const setFor = (kind, cars = []) => {
    const spec = specOf(kind);
    // traffic's material; each car's state turns its lamps off (put)
    const mat = spec.moto ? createMotoMaterial(null, { parked: true }) : createLoftedCarMaterial(spec);
    const capacity = (streamed ? most[kind] || 0 : cars.length) + SPARE;
    const make = (geo, shadow = true) => {
      carAttributes(geo, capacity, spec.moto ? null : 1);
      const m = new THREE.InstancedMesh(geo, mat, capacity);
      m.count = 0;
      m.frustumCulled = false;
      m.castShadow = shadow;
      m.receiveShadow = true;
      m.userData.terrain = 'set';
      group.add(m);
      return m;
    };
    return { kind, capacity, cars, left: [], moto: !!spec.moto, contact: footprint(spec),
      near: make(spec.moto ? buildMotoGeometry(spec, true) : buildCarGeometry(spec, false), true),
      far: make(spec.moto ? buildMotoGeometry(spec, false) : buildCarProxyGeometry(spec), false) };
  };
  const sets = Object.entries(byKind).map(([kind, cars]) => setFor(kind, cars));
  // the traffic's own wheel material (traffic.js), each wheel in its car's style (wheel design, blackout trim): the
  // same wheels as the stand-in's further off, and no shader of their own
  const wheelMat = createCarWheelMaterial({ instanced: true });
  const wheelRoom = Math.max(1, (streamed ? Math.min(1600, spots.length * 2) : spots.length * 2) + SPARE * 4);
  const wheelStyles = new THREE.InstancedBufferAttribute(new Float32Array(wheelRoom), 1);
  const wheelMesh = (side) => {
    const geo = buildSteerableWheelGeo(BODY_SPECS.sedan, side);
    geo.setAttribute('wheelStyle', wheelStyles);
    const m = new THREE.InstancedMesh(geo, wheelMat, wheelRoom);
    m.count = 0;
    m.frustumCulled = false;
    m.castShadow = false;
    group.add(m);
    return m;
  };
  const wheelL = wheelMesh(-1), wheelR = wheelMesh(1);
  // Keep the footprint when a car changes detail and when the sun is
  // hidden by a building. With sun shadows, ease its strength a little.
  // Fade only at the far end of the street, in world space per view, well
  // before the camera's next 12 m sort can drop it. On short ranges the
  // car and its footprint travel together all the way to the draw limit.
  const reach = Math.min(FAR, SHADE_REACH);
  const room = shadeCapacity(spots, reach);
  const casters = TIER.shadows ? carCasters(group, room, SHADOW_PROXY_LAYER) : null;
  const strength = uniform(TIER.shadows ? .74 : 1);
  const end = reach - SORT_STEP - 4; // include the length of the footprint beyond the car centre
  const weight = reach < 150 ? null : smoothstep(end * .68, end,
    positionWorld.xz.sub(cameraPosition.xz).length()).oneMinus();
  const { geometry, axles, sizes, bends } = instancedFootprints(room, strength, true);
  const patches = new THREE.InstancedMesh(geometry, createContactShadowMaterial({ axles, weight }), room);
  patches.name = 'ParkedCarShade';
  patches.count = 0;
  patches.renderOrder = 997;
  patches.frustumCulled = false;
  patches.visible = false;
  group.add(patches);
  const patch = new THREE.Matrix4();
  function placePatch(c) {
    let bend = 0;
    if (c.tumble) patch.makeScale(0, 0, 0);
    else if (c.wheelMats) bend = parkedFootprint(patch, c.set.contact, c.wheelMats);
    else {
      const { w, l } = c.set.contact;
      patch.makeScale(2 * w, 1, 2 * l).setPosition(0, .032, 0).premultiply(c.mat);
    }
    bends.setX(c.patch, bend);
    patches.setMatrixAt(c.patch, patch);
  }
  const decor = createCarDecor(group, 120), DECOR_FAR = 200;
  const carBikes = createCarBikes(group, 60);
  const carCargo = createCarCargo(group, 40);
  let onCargo = null, onCrash = null;
  // the colliders round a point (controllers.js nearColliders), for the cars beside one rolling: else every car's looked at
  let near = null;
  const beside = [];
  // the driveways' wall chargers, each with its green light, and the cables run from them to the cars plugged in
  // (a cable 8 lengths of cord hanging between them, drawn while the car is where it was parked)
  const CHARGE_FAR = 160, CORD = 8, CHARGERS = 80;
  const chargerMesh = (geo, mat, n) => {
    const m = new THREE.InstancedMesh(geo, mat, n);
    m.count = 0; m.frustumCulled = false; m.castShadow = false;
    group.add(m);
    return m;
  };
  const boxes = chargerMesh(new THREE.BoxGeometry(0.26, 0.36, 0.12).translate(0, 0, 0.06),
    new THREE.MeshStandardNodeMaterial({ color: 0x2a2d31, roughness: 0.5, metalness: 0.2 }), CHARGERS);
  const lamps = chargerMesh(new THREE.BoxGeometry(0.12, 0.025, 0.02).translate(0, 0.1, 0.125),
    new THREE.MeshBasicNodeMaterial({ color: 0x3dff7a }), CHARGERS);
  const cords = chargerMesh(new THREE.CylinderGeometry(0.014, 0.014, 1, 5).rotateX(Math.PI / 2).translate(0, 0, 0.5),
    new THREE.MeshStandardNodeMaterial({ color: 0x141414, roughness: 0.6 }), CHARGERS * CORD);
  const cm4 = new THREE.Matrix4(), cv = new THREE.Vector3(), cq = new THREE.Quaternion(), cs3 = new THREE.Vector3(), cA = new THREE.Vector3(), cB = new THREE.Vector3();
  const zAxis = new THREE.Vector3(0, 0, 1);
  function drawCharge(c) {
    const ch = c.charge, n = boxes.count;
    if (n >= CHARGERS) return;
    const gy = groundHeight(ch.x, ch.z) + 1.15;
    cm4.makeRotationY(ch.yaw).setPosition(ch.x, gy, ch.z);
    boxes.setMatrixAt(n, cm4); lamps.setMatrixAt(n, cm4);
    boxes.count++; lamps.count++;
    if (c.gone || Math.hypot(c.x - c.home[0], c.z - c.home[1]) > 0.05) return;
    // from under the box to the port, sagging to just off the ground between
    const ox = ch.x + Math.sin(ch.yaw) * 0.12, oz = ch.z + Math.cos(ch.yaw) * 0.12, oy = gy - 0.18;
    const g0 = groundHeight(ch.px, ch.pz), py = c.g + 0.85;
    const sag = Math.max(0, (oy + py) / 2 - (Math.min(g0, gy - 1.15) + 0.12));
    const at = (t, v) => v.set(ox + (ch.px - ox) * t, oy + (py - oy) * t - 4 * t * (1 - t) * sag, oz + (ch.pz - oz) * t);
    for (let k = 0; k < CORD; k++) {
      at(k / CORD, cA); at((k + 1) / CORD, cB);
      cv.subVectors(cB, cA);
      const L = cv.length();
      cq.setFromUnitVectors(zAxis, cv.normalize());
      cm4.compose(cA, cq, cs3.set(1, 1, L));
      cords.setMatrixAt(cords.count++, cm4);
    }
  }
  group.name = 'ParkedCars';
  group.userData.terrain = 'set';

  const put = (mesh, i, set, k) => {
    const n = mesh.count++;
    const c = set.cars[k];
    c.slot = mesh; c.n = n;
    mesh.setMatrixAt(n, c.mat);
    mesh.geometry.attributes.paintColor.array.set(c.paint, n * 3);
    const st = mesh.geometry.attributes.carState.array;
    // -1: engine off, lamps dark (a bike's tail lamp just unlit: its material reads the brake as a brightness); a
    // wreck knocked out of traffic (`lit`) keeps the lamps it was driving with
    st[n * 4] = set.moto || c.lit ? (c.lamps?.[0] ?? 0) : -1; st[n * 4 + 1] = c.lamps?.[1] ?? 0; st[n * 4 + 2] = c.lamps?.[2] ?? 0; st[n * 4 + 3] = c.style;
    const sn = mesh.geometry.attributes.carSnow;
    if (sn) writeCarSnow(sn, n, c);
  };
  const looseSnow = createCarSnow(group);
  const { shake } = looseSnow;
  // streamed: the cells within reach made, those well out of it let go; each set's cars are then its cells' and the ones
  // left by the player. `onColliders(added, removed)` hands the boxes to the player's colliders.
  const builtCells = new Map();
  const goneAt = new Set();
  // (a spot up on a parking structure's floor is that floor's: `y` its height, as `home` keeps it)
  const spotKey = (x, z, y = null) => `${Math.round(x * 2)},${Math.round(z * 2)}${y == null ? '' : `,${Math.round(y)}`}`;
  let onColliders = null;
  // Stalls live for the entire session. Their occupants (including arriving
  // traffic), colliders and wheel matrices belong only to the loaded cell.
  function releaseCell(cars) {
    for (const c of cars) {
      rolling.delete(c);
      driven.delete(c);
      c.slot = null;
      if (c.spot?.occ === c) c.spot.occ = null;
    }
  }
  // (px, pz): the camera's place; a cell is near or far by its distance from it
  function streamCells(px, pz, radius = STREAM_R) {
    let changed = false;
    const cellDist = (k) => {
      const cx = Math.floor(k / 100000 + 0.5), cz = k - cx * 100000;
      return Math.hypot(Math.max(cx * CELL - px, 0, px - (cx + 1) * CELL), Math.max(cz * CELL - pz, 0, pz - (cz + 1) * CELL));
    };
    for (const [k, cars] of builtCells) {
      if (cellDist(k) < Math.max(LET_GO, radius)) continue;
      releaseCell(cars);
      builtCells.delete(k);
      changed = true;
    }
    for (let i = Math.floor((px - radius) / CELL); i <= Math.floor((px + radius) / CELL); i++) {
      for (let j = Math.floor((pz - radius) / CELL); j <= Math.floor((pz + radius) / CELL); j++) {
        const k = i * 100000 + j;
        if (!builtCells.has(k) && spotCells.has(k) && cellDist(k) <= radius) fillCell(k, stallsIn(spotCells, k));
      }
    }
    function fillCell(k, list) {
      const cars = [];
      for (const s of list) {
        s.occ = null;
        if (goneAt.has(spotKey(s.x, s.z)) || goneAt.has(spotKey(s.x, s.z, s.y || 0))) continue;
        if (blocked && (s.driveway ? inHouse(s) : underRoof(s))) { s.roofed = true; continue; }
        cars.push(s.occ = carOf(s));
      }
      // (an empty stall is empty again as its cell is made, whoever parked in it before)
      for (const s of stallsIn(emptyCells, k) || []) { s.occ = null; if (blocked && s.roofed === undefined) s.roofed = underRoof(s); }
      builtCells.set(k, cars);
      changed = true;
    }
    if (!changed) return;
    for (const set of sets) set.cars = [...set.left];
    for (const cars of builtCells.values()) {
      for (const c of cars) {
        const set = sets.find((t) => t.kind === c.kind);
        if (set && set.cars.length < set.capacity) set.cars.push(c);
      }
    }
    // only the cars that are drawn are solid: what's handed on is what changed in that list
    const before = new Set(colliders);
    colliders.length = 0;
    for (const set of sets) for (const c of set.cars) colliders.push(c.collider);
    const now = new Set(colliders), added = [], removed = new Set();
    for (const c of colliders) if (!before.has(c)) added.push(c);
    for (const c of before) if (!now.has(c)) removed.add(c);
    if (added.length || removed.size) onColliders?.(added, removed);
  }

  // upload only the first `n` items of an attribute (as traffic.js does)
  function flagRange(attr, n) {
    attr.clearUpdateRanges();
    attr.addUpdateRange(0, n * attr.itemSize);
    attr.needsUpdate = true;
  }

  let lastX = Infinity, lastZ = Infinity;
  // Lamp: made all at once (not streamed), the cars are made before the buildings are solid to ask: the first time
  // they can be asked, the ones standing in a house's garage or under a building (a lot's outline running under the
  // garages beside it) are taken away, as the streamed cells leave them out when they're made
  let roofsCleared = streamed || !blocked;
  function clearRoofs() {
    try { blocked(0, 0); } catch { return; }
    roofsCleared = true;
    let n = 0;
    for (const set of sets) for (const c of set.cars) {
      if (c.gone || set.left.includes(c)) continue;
      const s = { x: c.home[0], z: c.home[1], y: c.home[2] ?? c.y, yaw: c.yaw, deck: c.deck };
      if (!(c.driveway ? inHouse(s) : underRoof(s))) continue;
      c.gone = true;
      c.collider.maxY = -Infinity;
      n++;
    }
    if (n) log(`[parked] ${n} cars that stood in a building taken away`);
  }

  function update(camera) {
    if (!roofsCleared) clearRoofs();
    const px = camera.position.x, pz = camera.position.z;
    if (Math.hypot(px - lastX, pz - lastZ) < SORT_STEP) return;
    lastX = px; lastZ = pz;
    if (streamed) streamCells(px, pz);
    const far2 = FAR * FAR, near2 = NEAR * NEAR;
    wheelL.count = 0; wheelR.count = 0; patches.count = 0;
    casters?.begin();
    decor.begin();
    carBikes.begin();
    carCargo.begin();
    boxes.count = lamps.count = cords.count = 0;
    for (const set of sets) {
      set.near.count = 0; set.far.count = 0;
      for (let k = 0; k < set.cars.length; k++) {
        const c = set.cars[k];
        c.slot = null; c.wn = -1; c.patch = -1; c.caster = -1; c.set = set; c.k = k;
        // (the box stays on the wall when the car's taken)
        if (c.charge && (c.charge.x - px) ** 2 + (c.charge.z - pz) ** 2 < CHARGE_FAR * CHARGE_FAR) drawCharge(c);
        if (c.gone) continue;
        const d2 = (c.x - px) ** 2 + (c.z - pz) ** 2;
        if (d2 > far2) continue;
        put(d2 < near2 ? set.near : set.far, 0, set, k);
        if (d2 <= reach * reach && patches.count < room) {
          if (casters && d2 >= near2 && !set.moto) c.caster = casters.add(BODY_SPECS[c.kind], c.mat);
          c.patch = patches.count++;
          const { w, l, x, z } = set.contact;
          sizes.setXYZW(c.patch, w, l, x, z);
          placePatch(c);
        }
        if (c.deco && d2 < DECOR_FAR * DECOR_FAR) decor.add(c.kind, c.deco, c.mat);
        if (c.rack && d2 < near2) carBikes.add(c.kind, c.rack, c.bikeHex, c.mat, c.bike);
        if (c.cargo && !c.rack && !c.deco && d2 < near2) carCargo.add(c.kind, c.cargo, c.cargoHex, c.mat, c.cargoOn);
        if (d2 < near2 && c.wheelMats && wheelL.count + 2 <= wheelL.instanceMatrix.count) {
          const w = c.wheelMats;
          c.wn = wheelL.count;
          wheelStyles.array[c.wn] = wheelStyles.array[c.wn + 1] = c.style;
          wheelL.setMatrixAt(wheelL.count++, w[0]); wheelL.setMatrixAt(wheelL.count++, w[1]);
          wheelR.setMatrixAt(wheelR.count++, w[2]); wheelR.setMatrixAt(wheelR.count++, w[3]);
        }
      }
      for (const m of [set.near, set.far]) {
        // an empty one isn't set up for a draw at all (most are, where few cars are within reach)
        // and only the cars drawn are sent again, none for an empty one
        m.visible = m.count > 0;
        if (!m.count) continue;
        flagRange(m.instanceMatrix, m.count);
        flagRange(m.geometry.attributes.paintColor, m.count);
        flagRange(m.geometry.attributes.carState, m.count);
        if (!set.moto) flagRange(m.geometry.attributes.carSnow, m.count);
      }
    }
    decor.end();
    carBikes.end();
    carCargo.end();
    for (const m of [boxes, lamps, cords]) { m.visible = m.count > 0; if (m.count) m.instanceMatrix.needsUpdate = true; }
    casters?.end();
    patches.visible = patches.count > 0;
    if (patches.count) {
      flagRange(patches.instanceMatrix, patches.count);
      flagRange(sizes, patches.count);
      flagRange(bends, patches.count);
    }
    wheelL.visible = wheelR.visible = wheelL.count > 0;
    if (wheelL.count) {
      flagRange(wheelL.instanceMatrix, wheelL.count);
      flagRange(wheelR.instanceMatrix, wheelR.count);
      flagRange(wheelStyles, wheelL.count);
    }
  }

  // The parked car nearest (x, z) within `reach` metres, or null
  // the nearest car within reach; `weigh(car)` scales how near each one counts (the player prefers the one they face)
  // `y`: the height of whoever's reaching, so only a car on their own floor of a parking structure is found, not the one
  // in the same stall a floor or more above or below
  function nearest(x, z, reach, weigh = null, y = null) {
    let best = null, bestD = reach * reach, bestS = Infinity;
    for (const set of sets) {
      for (const c of set.cars) {
        if (c.gone) continue;
        if (y != null && Math.abs(c.g + c.y - y) > 2.2) continue;
        const d = (c.x - x) ** 2 + (c.z - z) ** 2;
        if (!weigh) { if (d < bestD) { bestD = d; best = c; } continue; }
        const sc = d < reach * reach ? d * weigh(c) ** 2 : Infinity;
        if (sc < bestS) { bestS = sc; best = c; }
      }
    }
    return best;
  }

  // Cars shoved by a crash: each slides on its locked wheels (about 0.45 g: in park, not braked) and its spin dies down, knocks the parked cars
  // it runs into the same way, and is drawn where it is now. `wake` sets one going (its vx, vz and w already set);
  // `solid(car)` pushes it out of the buildings and posts around it. Says the boxes that moved, for the player's
  // colliders.
  const rolling = new Set(), moved = [];
  // Several substeps or neighbours can move one car in the same frame.
  // Refresh its mesh and the spatial index only once, at its final pose.
  let moveFrame = 0;
  function markMoved(car) {
    if (car.moveFrame === moveFrame) return;
    car.moveFrame = moveFrame;
    moved.push(car.collider);
  }
  const bodyA = {}, bodyB = {}, hit = {};
  const readBody = (c, b) => {
    const o = c.collider.obb;
    b.x = o.cx; b.z = o.cz; b.sin = o.sn; b.cos = o.cs;
    b.halfW = c.halfW; b.halfL = c.halfL; b.mass = c.mass;
    b.vx = c.vx; b.vz = c.vz; b.angularVel = c.w;
  };
  // move the box's centre by (dx, dz) and turn it by dYaw, keeping the car's pose, box and drawing together
  function place(c, dx, dz, dYaw) {
    const o = c.collider.obb;
    o.cx += dx; o.cz += dz;
    c.yaw += dYaw;
    o.cs = Math.cos(c.yaw); o.sn = Math.sin(c.yaw);
    c.x = o.cx - o.sn * c.mid; c.z = o.cz - o.cs * c.mid;
    const ex = Math.abs(o.cs) * o.hx + Math.abs(o.sn) * o.hz, ez = Math.abs(o.sn) * o.hx + Math.abs(o.cs) * o.hz;
    const col = c.collider;
    col.minX = o.cx - ex; col.maxX = o.cx + ex; col.minZ = o.cz - ez; col.maxZ = o.cz + ez;
    c.dirty = true;
  }
  // Move the collider and the rigid body together when another car pushes this one out.
  function displace(c, dx, dz) {
    place(c, dx, dz, 0);
    if (c.tumble) { c.tumble.p.x += dx; c.tumble.p.z += dz; }
  }
  function wake(c) {
    if (!c.gone) rolling.add(c);
  }
  // A car left by take() kept out of what's saved for the next play (a wreck: main.js); and one let go altogether
  function unsave(c) {
    const i = history.findIndex((h) => h.drop && Math.abs(h.drop.x - c.home[0]) < 1e-3 && Math.abs(h.drop.z - c.home[1]) < 1e-3);
    if (i >= 0) history.splice(i, 1);
  }
  function forget(c) {
    c.gone = true;
    c.tumble = null;
    c.collider.maxY = -Infinity;
    rolling.delete(c);
    // (out of the cars left by the player too, so the next refresh (lastX) drops it and its box altogether, rather
    // than a wreck cleared being carried for the rest of the drive)
    for (const set of sets) {
      const k = set.left.indexOf(c);
      if (k < 0) continue;
      set.left.splice(k, 1);
      const j = set.cars.indexOf(c);
      if (j >= 0) set.cars.splice(j, 1);
      const i = colliders.indexOf(c.collider);
      if (i >= 0) { colliders.splice(i, 1); onColliders?.([], new Set([c.collider])); }
    }
    lastX = Infinity;
  }
  // Its tree knocked off its roof (holidays.js): no longer drawn on it; answers its matrix as it was, or null
  function dropDeco(c) {
    if (c.deco !== 1) return null;
    c.deco = 0;
    lastX = Infinity;
    return c.mat.clone();
  }
  // Its bike knocked off its rack (car-bikes.js): no longer drawn on it, the rack left; answers its matrix, or null
  function dropBike(c) {
    if (!c.rack || !c.bike) return null;
    c.bike = false;
    lastX = Infinity;
    return c.mat.clone();
  }
  // Its cargo thrown off (car-cargo.js), going (vx, vy, vz): handed to `onCargo` as it was drawn; answers whether it was
  function spill(c, vx, vy, vz) {
    if (!c.cargo || !c.cargoOn || c.rack || c.deco || c.gone) return false;
    c.cargoOn = false;
    lastX = Infinity;
    onCargo?.(c.kind, c.cargo, c.cargoHex, c.mat.clone(), vx, vy, vz);
    return true;
  }
  // Hit hard (a change of speed `dv` along (nx, nz) at (hx, hz)), a car rides it out as a rigid body (car-tumble.js):
  // its tail or nose lifted, up on two wheels or over, then still where it comes to rest. Answers whether it does.
  // (`atY`: the height of the bumper that hit it)
  function tumble(c, nx, nz, dv, hx, hz, atY = null) {
    if (c.gone || c.deck || (c.tumble && !c.tumble.rested) || !BODY_SPECS[c.kind]) return false;
    // (one lying on its side or roof, hit again: knocked on from as it lies)
    if (c.tumble) { c.tumble.rested = false; c.tumble.still = 0; c.tumble.t = 0; c.tumble.lastSlam = -1; c.tumble.launchSpeed = 0; c.tumble.v.set(c.vx, 0, c.vz); }
    else c.tumble = createTumble(c.kind, { x: c.x, y: c.g + c.y, z: c.z, yaw: c.yaw, pitch: c.pitch, roll: c.roll, vx: c.vx, vz: c.vz, w: c.w });
    c.tumble.shoved = true;
    c.neutral = false;
    spill(c, c.vx + nx * dv * 0.7, 1.5 + dv * 0.12, c.vz + nz * dv * 0.7);
    kickTumble(c.tumble, nx, nz, dv, hx, hz, atY);
    rolling.add(c);
    return true;
  }
  const tumblePose = {}, tilt = [0, 0];
  // Keep even a thin fence or a post within a body's reach on long frames.
  function stepTumbling(c, dt, solid) {
    const T = c.tumble;
    const steps = T.launchSpeed ? Math.max(1, Math.ceil(dt * Math.sqrt(T.v.x * T.v.x + T.v.z * T.v.z) / 0.9)) : 1;
    for (let i = 0; i < steps && c.tumble && !T.rested; i++) tumbleSlice(c, dt / steps, solid);
    if (T.rested) rolling.delete(c);
  }
  function tumbleSlice(c, dt, solid) {
    const T = c.tumble;
    // (no one's in it: come to rest on its side or roof, it lies there)
    const state = stepTumble(T, dt, groundHeight, null, false);
    const pose = poseOf(T, tumblePose);
    place(c, pose.x + c.mid * Math.sin(pose.yaw) - c.collider.obb.cx,
      pose.z + c.mid * Math.cos(pose.yaw) - c.collider.obb.cz, pose.yaw - c.yaw);
    c.vx = T.v.x; c.vz = T.v.z; c.w = T.w.y;
    // kept out of the buildings, walls and posts round it, the speed into them gone (and what it knocks over as it
    // goes, slowing it: controllers.js settleParked)
    if (solid) {
      const bx = c.x, bz = c.z, vx = c.vx, vz = c.vz;
      solid(c); place(c, 0, 0, 0);
      if (c.vx !== vx || c.vz !== vz) { T.v.x = c.vx; T.v.z = c.vz; }
      pushTumble(T, c.x - bx, c.z - bz);
    }
    // and the parked cars it comes down on or slides into, shoved and spun, or set tumbling themselves
    bump(c);
    c.vx = T.v.x; c.vz = T.v.z;
    if (state !== 'resting' && state !== 'moving') { c.tumble = null; c.dirty = true; }
  }
  // its wheels, turned with it
  const tumbleWheels = (c) => {
    const spec = BODY_SPECS[c.kind], r = spec.wheelRadius, sc = r / 0.35;
    for (let i = 0; i < 4; i++) {
      wpos.set(i & 2 ? spec.wheelX : -spec.wheelX, r, i & 1 ? -spec.wheelZ : spec.wheelZ).applyMatrix4(c.mat);
      quat.setFromEuler(euler.set(c.spins?.[i] || 0, 0, 0)).premultiply(c.tumble.q);
      c.wheelMats[i].compose(wpos, quat, wscale.set(sc, sc, sc));
    }
  };
  // The parked cars `c` (rolling, or tumbling: its body in `c.tumble`) runs into: the two pushed apart and the impulse
  // between them shared, the other set going; one tumbling goes on as its body says, the other taking all the push,
  // and one hit hard enough rides it out as a rigid body too (tumble)
  function bump(c) {
    const T = c.tumble;
    readBody(c, bodyA);
    const reach = c.halfL * 2 + 1;
    beside.length = 0;
    if (near) { for (const col of near(c.x, c.z, reach)) if (col.parked) beside.push(col.parked); }
    else for (const set of sets) for (const o of set.cars) beside.push(o);
    for (const o of beside) {
      if (o === c || o.gone || Math.abs(o.x - c.x) > reach || Math.abs(o.z - c.z) > reach) continue;
      // (one a tumbling car is over or under, not beside: a car flying over the row; or one on another floor of a
      // parking structure)
      if (Math.abs(c.g + c.y - o.g - o.y) > 1.2
        || T?.clear > (o.tumble?.clear || 0) + tumbleBody(o.kind).size[1]
        || o.tumble?.clear > (T?.clear || 0) + tumbleBody(c.kind).size[1]) continue;
      readBody(o, bodyB);
      if (!vehicleContact(bodyA, bodyB, hit)) continue;
      const share = T ? 0 : o.mass / (c.mass + o.mass);
      if (share) place(c, hit.nx * hit.depth * share, hit.nz * hit.depth * share, 0);
      displace(o, -hit.nx * hit.depth * (1 - share), -hit.nz * hit.depth * (1 - share));
      readBody(c, bodyA);
      readBody(o, bodyB);
      const bvx = o.vx, bvz = o.vz;
      const closing = resolveVehicleContact(bodyA, bodyB, hit);
      if (closing > 0) {
        c.vx = bodyA.vx; c.vz = bodyA.vz; c.w = bodyA.angularVel;
        if (T) { T.v.x = bodyA.vx; T.v.z = bodyA.vz; T.w.y = c.w; }
        o.vx = bodyB.vx; o.vz = bodyB.vz; o.w = bodyB.angularVel;
        rolling.add(o);
        // (the change in its velocity, not only its speed: a car moving already, knocked sideways)
        const dv = Math.hypot(o.vx - bvx, o.vz - bvz);
        // (a wreck lying still is knocked on from as it lies)
        shake(o, dv, hit.x, hit.z, c.kind, c.mat);
        shake(c, hit.impulse / c.mass, hit.x, hit.z, o.kind, o.mat);
        if (closing > 20) onCrash?.(hit, closing, c, o);
        if (dv > OTHER_TUMBLE_DV && (!o.tumble || o.tumble.rested)) {
          tumble(o, -hit.nx, -hit.nz, dv, hit.x, hit.z, tumbleBody(c.kind).b);
        } else if (o.tumble && !o.tumble.rested) {
          o.tumble.v.x = o.vx; o.tumble.v.z = o.vz; o.tumble.w.y = o.w;
        }
      }
      markMoved(o);
    }
  }
  function step(dt, solid) {
    moveFrame++;
    moved.length = 0;
    // (the cars a driver is pulling out or in this frame, parked-life.js: drive)
    for (const c of driven) if (c.dirty && !c.gone) markMoved(c);
    if (!rolling.size && !moved.length) { looseSnow.update(dt); return moved; }
    for (const c of rolling) {
      if (c.gone) { rolling.delete(c); continue; }
      if (driven.has(c)) driven.delete(c); // (knocked: its driver gives up, parked-life.js finds)
      if (c.tumble) { stepTumbling(c, dt, solid); markMoved(c); continue; }
      let downhill = 0;
      if (c.neutral) {
        // pushed by someone on foot (controllers.js pushParked): out of gear, rolling on its wheels along its length,
        // slowed by its tyres' rolling resistance (about 0.012 g) and the slope, which can keep it going downhill
        const sn = Math.sin(c.yaw), cs = Math.cos(c.yaw);
        downhill = -9.8 * (groundHeight(c.x + sn, c.z + cs) - groundHeight(c.x - sn, c.z - cs)) / 2;
        c.pushed -= dt; // (still being pushed: not let stand, however slowly it's getting going)
        let v = c.vx * sn + c.vz * cs + downhill * dt;
        v = Math.sign(v) * Math.max(0, Math.abs(v) - 0.12 * dt);
        c.vx = sn * v; c.vz = cs * v; c.w = 0;
        place(c, c.vx * dt, c.vz * dt, 0);
      } else {
        const sp = Math.hypot(c.vx, c.vz);
        const slow = Math.max(0, sp - 4.5 * dt) / (sp || 1);
        c.vx *= slow; c.vz *= slow;
        c.w = Math.sign(c.w) * Math.max(0, Math.abs(c.w) - 3.2 * dt) * Math.exp(-1.5 * dt);
        place(c, c.vx * dt, c.vz * dt, c.w * dt);
      }
      // the parked cars beside it
      bump(c);
      if (solid) { solid(c); place(c, 0, 0, 0); }
      markMoved(c);
      if (Math.abs(c.vx) < 0.03 && Math.abs(c.vz) < 0.03 && Math.abs(c.w) < 0.03 && Math.abs(downhill) <= 0.12 && !(c.pushed > 0)) {
        c.vx = c.vz = c.w = 0;
        c.neutral = false;
        rolling.delete(c);
      }
    }
    // drawn where they are now, on the ground there
    for (const col of moved) {
      const c = col.parked;
      if (!c.dirty) continue;
      c.dirty = false;
      if (c.deck) {
        const at = c.g + c.y;
        c.g = groundHeight(c.x, c.z);
        c.y = at - c.g;
      } else {
        c.g = groundHeight(c.x, c.z);
        groundTilt(c.x, c.z, c.yaw, 4, 1.8, undefined, tilt);
        c.pitch = tilt[0]; c.roll = tilt[1];
        // Lamp: shoved off its spot (one in a yard's lot stands on it, a little over the ground), down on the ground as
        // a car driving there is: pushed out into the street it hovered there at the lot's height
        // (one being driven is at the height its driver's path gives it: parked-life.js)
        if (c.y && !driven.has(c) && Math.hypot(c.x - c.home[0], c.z - c.home[1]) > 1) c.y = 0;
      }
      col.minY = c.g + c.y; col.maxY = c.g + c.y + 1.6;
      if (!c.set) continue;
      matrixOf(c, c.mat);
      // its tree or antlers, bike or cargo drawn again with it, or its cable let go
      if (c.deco || c.charge || c.rack || (c.cargo && c.cargoOn)) lastX = Infinity;
      if (c.tumble) { tumbleMatrix(c.tumble, c.mat); c.dirty = true; }
      if (c.wheelMats) (c.tumble ? tumbleWheels(c) : wheelsOf(c, c.wheelMats));
      if (c.slot) {
        c.slot.setMatrixAt(c.n, c.mat);
        c.slot.instanceMatrix.needsUpdate = true;
        if (c.lamps) {
          const st = c.slot.geometry.attributes.carState;
          if (c.lit) st.array.set(c.lamps, c.n * 4);
          st.needsUpdate = true;
        }
      }
      if (c.caster >= 0) casters.move(c.caster, BODY_SPECS[c.kind], c.mat);
      if (c.patch >= 0) {
        placePatch(c);
        bends.addUpdateRange(c.patch, 1);
        bends.needsUpdate = true;
        patches.instanceMatrix.addUpdateRange(c.patch * 16, 16);
        patches.instanceMatrix.needsUpdate = true;
      }
      if (c.wn >= 0) {
        const w = c.wheelMats;
        wheelL.setMatrixAt(c.wn, w[0]); wheelL.setMatrixAt(c.wn + 1, w[1]);
        wheelR.setMatrixAt(c.wn, w[2]); wheelR.setMatrixAt(c.wn + 1, w[3]);
        wheelL.instanceMatrix.needsUpdate = true;
        wheelR.instanceMatrix.needsUpdate = true;
      }
    }
    looseSnow.update(dt);
    return moved;
  }

  // The player takes `car` and leaves their own (`drop`: { kind, hex, style, x, z, yaw, y }) parked where it stood (a
  // bike or scooter they rode, standing there, as solid and as takeable again as a car). Says
  // what the taken car looks like, and the box of the one left, for the player's colliders.
  const history = [];
  // (car null: only `drop` is left, when the player took a car out of traffic instead)
  function take(car, drop) {
    if (car?.gone || (!car && !drop)) return null;
    if (car) {
      car.gone = true;
      car.collider.maxY = -Infinity;
      goneAt.add(spotKey(car.home[0], car.home[1], car.home[2]));
    }
    let left = null;
    if (drop && specOf(drop.kind)) {
      let set = sets.find((s) => s.kind === drop.kind);
      if (!set) sets.push(set = setFor(drop.kind));
      if (set.cars.length < set.capacity) {
        left = record(drop, drop.kind, drop.hex, drop.style ?? 0);
        if (drop.lit) left.lit = true;
        // A car brought from moving traffic is bare. A recent departure
        // can still have part of the original coat on its roof or hood.
        looseSnow.park(left, drop);
        set.cars.push(left);
        set.left.push(left);
        colliders.push(left.collider);
      }
    }
    lastX = Infinity;
    history.push({ take: car ? [...car.home] : null, drop: drop ? {
      kind: drop.kind, hex: drop.hex, style: drop.style ?? 0, deco: drop.deco || 0,
      ...(drop.rack ? { rack: drop.rack, bikeHex: drop.bikeHex, bike: drop.bike !== false } : {}),
      ...(drop.cargo ? { cargo: drop.cargo, cargoHex: drop.cargoHex, cargoOn: drop.cargoOn !== false } : {}),
      x: drop.x, z: drop.z, yaw: drop.yaw, y: drop.y || 0, snow: left?.snow ?? 0,
      ...(left?.snowPatches ? { snowPatches: left.snowPatches } : {})
    } : null });
    if (history.length > 40) history.shift();
    // (what's on its roof or bed goes with it, as drawn: car-cargo.js)
    const cargo = car && car.cargo && car.cargoOn && !car.rack && !car.deco ? { cargo: car.cargo, cargoHex: car.cargoHex } : {};
    return { look: car ? { kind: car.kind, hex: car.hex, style: car.style, deco: car.deco || 0, ...(car.rack ? { rack: car.rack, bikeHex: car.bikeHex, bike: car.bike } : {}), ...cargo } : null, collider: left?.collider ?? null };
  }

  // The cars taken and left in an earlier play, again
  function replay(list) {
    const added = [];
    for (const step of Array.isArray(list) ? list : []) {
      if (!step || typeof step !== 'object') continue;
      const [x, z, y] = Array.isArray(step.take) ? step.take : [];
      const floor = Number.isFinite(y) ? y : null;
      const car = Number.isFinite(x) && Number.isFinite(z) ? nearest(x, z, 0.6, null, floor == null ? null : groundHeight(x, z) + floor) : null;
      // streamed, a car taken where no cell is made yet stays gone once one is
      if (step.take && !car && streamed) goneAt.add(spotKey(x, z, floor));
      if (step.take && !car && !streamed) continue;
      if (step.drop?.kind) step.drop.kind = kindNow(step.drop.kind);
      const done = take(car, step.drop);
      // a car taken that isn't made yet stays in the list: on the step take() just wrote, or on its own when there was
      // nothing for take() to do (no car left behind, as when the player stepped off a road-work machine)
      if (done && !car && step.take) history[history.length - 1].take = step.take;
      else if (!done && step.take) {
        history.push({ take: step.take, drop: null });
        if (history.length > 40) history.shift();
      }
      if (done?.collider) added.push(done.collider);
    }
    return added;
  }

  // The cars that may stand where traffic drives: the ones the player left, and the ones a crash has set rolling
  function loose(out = []) {
    out.length = 0;
    for (const set of sets) for (const c of set.left) if (!c.gone) out.push(c);
    for (const c of rolling) if (!c.gone && !out.includes(c)) out.push(c);
    // (and the ones pulling out or in, once off their stalls: one waiting in its stall to pull out isn't in the way)
    for (const c of driven) if (!c.gone && c.out && !out.includes(c)) out.push(c);
    return out;
  }

  // Lamp: the town's parked cars driven away and parked again (parked-life.js). A stall is { x, z, yaw, y, street |
  // lot, aisle, curb, occ }: `occ` the car in it, or null for an empty one, as long as its cell is made.
  const driven = new Set();
  // The stalls at the curbs and in the lots within r of (x, z), full and empty, in the cells made
  function stallsNear(x, z, r, out = [], vacancies = false) {
    out.length = 0;
    const r2 = r * r;
    for (let i = Math.floor((x - r) / CELL); i <= Math.floor((x + r) / CELL); i++) {
      for (let j = Math.floor((z - r) / CELL); j <= Math.floor((z + r) / CELL); j++) {
        const k = i * 100000 + j;
        if (spotCells.has(k) && !builtCells.has(k)) continue;
        for (const list of [vacancies ? null : stallsIn(spotCells, k), stallsIn(emptyCells, k)]) {
          if (list) for (const s of list) if ((s.street || s.aisle) && !s.roofed && (s.x - x) ** 2 + (s.z - z) ** 2 < r2) out.push(s);
        }
      }
    }
    return out;
  }
  // The parked cars standing within r of (x, z) (their boxes: `collider.obb`, half sizes halfW, halfL)
  // A trip can finish before the camera streams the neighbourhood. Check the
  // cars it will draw and only use bays that stay vacant after a reload.
  function visitStalls(x, z) {
    if (streamed) streamCells(x, z, Math.max(STREAM_R, VISIT_R));
    return stallsNear(x, z, VISIT_R, [], true);
  }

  function carsNear(x, z, r, out = []) {
    out.length = 0;
    for (const set of sets) for (const c of set.cars) {
      if (!c.gone && Math.abs(c.x - x) < r && Math.abs(c.z - z) < r) out.push(c);
    }
    return out;
  }
  // A parked car being driven: put at (x, z) heading yaw, `y` over the ground, its front wheels turned `steer`, and
  // its lamps ([brake, left, right], or null for dark)
  function drive(c, x, z, yaw, y, steer = 0, lamps = null, roll = 0) {
    if (c.gone || rolling.has(c)) { driven.delete(c); return false; }
    if (!driven.has(c)) { driven.add(c); lastX = Infinity; }
    const was = !!c.lit;
    c.lit = !!lamps;
    if (lamps) c.lamps = lamps;
    if (was !== c.lit) lastX = Infinity;
    const ds = Math.hypot(x - c.x, z - c.z) * Math.sign(Math.sin(yaw) * (x - c.x) + Math.cos(yaw) * (z - c.z) || 1);
    const spec = BODY_SPECS[c.kind];
    if (spec && c.spins) for (let i = 0; i < 4; i++) c.spins[i] += ds / spec.wheelRadius;
    c.steer = steer;
    c.y = y;
    const sn = Math.sin(yaw), cs = Math.cos(yaw);
    place(c, x + sn * c.mid - c.collider.obb.cx, z + cs * c.mid - c.collider.obb.cz, yaw - c.yaw);
    return true;
  }
  // Done driving it: parked where it is, lamps dark (or as it's left, `keep`)
  function stop(c) {
    if (!driven.delete(c)) return;
    c.out = false;
    c.lit = false; c.lamps = null; c.steer = 0;
    c.dirty = true;
    lastX = Infinity;
  }
  // The car driven off: out of its stall and out of the parked cars, its box let go. Says how it looks
  function depart(c) {
    driven.delete(c);
    const look = { kind: c.kind, hex: c.hex, style: c.style, deco: c.deco || 0, ...(c.rack ? { rack: c.rack, bikeHex: c.bikeHex, bike: c.bike } : {}) };
    if (c.spot?.occ === c) c.spot.occ = null;
    c.gone = true;
    c.collider.maxY = -Infinity;
    for (const cars of builtCells.values()) { const i = cars.indexOf(c); if (i >= 0) { cars.splice(i, 1); break; } }
    if (c.set) { const j = c.set.cars.indexOf(c); if (j >= 0) c.set.cars.splice(j, 1); }
    const i = colliders.indexOf(c.collider);
    if (i >= 0) { colliders.splice(i, 1); onColliders?.([], new Set([c.collider])); }
    lastX = Infinity;
    return look;
  }
  // A driver come to park in stall `s`: their car, as it looks (`look`), a parked car of the stall's from now on,
  // standing at (x, z) heading yaw until it's driven in. Null where there's no room for another of its kind
  function arrive(s, look, x, z, yaw) {
    if (!streamed || !specOf(look.kind) || s.occ) return null;
    const k = cellKey(s.x, s.z);
    if (spotCells.has(k) && !builtCells.has(k)) return null;
    let set = sets.find((t) => t.kind === look.kind);
    if (!set) sets.push(set = setFor(look.kind));
    if (set.cars.length >= set.capacity) return null;
    const c = record({ ...s, spot: s, yaw, deco: look.deco || 0, rack: look.rack || 0, bikeHex: look.bikeHex, bike: look.bike }, look.kind, look.hex, look.style ?? 0);
    c.set = set;
    s.occ = c;
    if (!builtCells.has(k)) builtCells.set(k, []);
    builtCells.get(k).push(c);
    set.cars.push(c);
    colliders.push(c.collider);
    onColliders?.([c.collider], new Set());
    drive(c, x, z, yaw, s.y || 0);
    return c;
  }
  const isDriven = (c) => driven.has(c);

  // Every car back as the play began (Reset game: main.js): the ones taken back in their spots, the ones left gone, the
  // boxes handed on as they change (`onColliders`). Streamed, the cells are made afresh, which also puts the shoved cars
  // back; otherwise a car shoved stays where it was shoved to.
  function reset() {
    looseSnow.reset();
    rolling.clear();
    driven.clear();
    goneAt.clear();
    if (streamed) {
      for (const set of sets) set.left.length = 0;
      for (const cars of builtCells.values()) releaseCell(cars);
      builtCells.clear();
      if (Number.isFinite(lastX)) {
        streamCells(lastX, lastZ);
      } else {
        const removed = [...colliders];
        colliders.length = 0;
        for (const set of sets) set.cars = [];
        if (removed.length) onColliders?.([], removed);
      }
    } else {
      const removed = [];
      for (const set of sets) {
        for (const c of set.left) removed.push(c.collider);
        if (set.left.length) set.cars = set.cars.filter((c) => !set.left.includes(c));
        set.left.length = 0;
        for (const c of set.cars) {
          if (c.snowPatches) { c.snowPatches = null; c.snow = 1; }
          if (c.gone) { c.gone = false; c.collider.maxY = c.g + c.y + 1.6; }
          if (c.cargo) c.cargoOn = true; // (what was thrown off is gone from the ground: main.js looseCargo.reset)
        }
      }
      if (removed.length) {
        const out = new Set(removed);
        const kept = colliders.filter((c) => !out.has(c));
        colliders.length = 0;
        colliders.push(...kept);
        onColliders?.([], removed);
      }
    }
    lastX = Infinity; // drawn again on the next update
    // (the cars standing in buildings, all back above, taken away again)
    roofsCleared = streamed || !blocked;
    if (!roofsCleared) clearRoofs();
  }

  console.info(`[parked] ${spots.length} parked cars, ${spots.filter((s) => s.street).length} on the streets`);
  const shade = (noSunShadows) => { strength.value = noSunShadows ? 1 : .74; };
  const leftRide = kind => sets.find(s => s.kind === kind)?.left.find(c => !c.gone) ?? null;
  return { group, colliders, shade, leftRide, update, step, wake, displace, shake, looseSnow, tumble, spill, dropDeco, dropBike, unsave, forget, count: spots.length, nearest, take, replay, reset, loose, history,
    streamed, stallsNear, visitStalls, carsNear, drive, stop, depart, arrive, isDriven,
    set onColliders(fn) { onColliders = fn; }, set onCargo(fn) { onCargo = fn; }, set onCrash(fn) { onCrash = fn; }, set near(fn) { near = fn; } };
}

// The curb stalls that hold a parked car, and the curb-cut test, for the curb carts to keep out of (curb-carts.js)
function curbParking() {
  const nearCut = curbCutTest(), spots = [];
  streetCars(spots, nearCut);
  return { spots, nearCut };
}

// Only traffic handed off as temporary wrecks belongs here. Regular parked
// cars keep their own persistence and streaming lifecycle.
function clearTrafficWrecks(wrecks, parkedCars, at) {
  for (let i = wrecks.length - 1; i >= 0; i--) {
    const p = wrecks[i];
    if (!p.gone && Math.hypot(p.x - at.x, p.z - at.z) <= 250) continue;
    if (!p.gone) parkedCars.forget(p);
    wrecks[i] = wrecks[wrecks.length - 1];
    wrecks.pop();
  }
}

export { buildParkedCars, curbParking, inLot, clearTrafficWrecks };
