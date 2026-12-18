import * as THREE from 'three/webgpu';
import { log } from '../lamp-game.js';
import { TIER, XBOX } from './device-tier.js';
import { BODY_SPECS } from './cars.js';
import { PersonCrowd, PersonRig, PERSON_STYLE } from './pedestrians.js';
import { groundHeight } from './terrain.js';
import { LIFE } from './street-life.js';
import { inLot } from './parked-cars.js';

// The town's parked cars come and go. Now and then, near the player, someone walks up to a car parked at the curb or in
// a lot, opens its door and gets in, and the car pulls out (backing out of a lot's stall first, down the aisle and out
// onto the street) and drives off as one of the town's traffic; and a car in traffic signals, pulls over and parks in an
// empty stall (backing into one at the curb, nosing into one in a lot), and its driver gets out and walks off. A stall
// is either holding its car or empty (parked-cars.js `occ`), so no two cars are ever parked in one, and a car's path in
// and out is checked against the parked cars, the buildings, posts and trees before it starts.
//
// Kept cheap: only within a short way of the camera, a few at a time, by the device (device-tier.js): on the Xbox and a
// phone one at a time, and seldom. The person is drawn by a crowd of its own a few people big (pedestrians.js), the
// door that swings open by a mesh or two that are hidden the rest of the time.

const SLOW = XBOX || TIER.name === 'phone';
// most at once, and seconds between a start and the next try
const BUDGET = SLOW ? { most: 1, every: 15 } : TIER.name === 'slow' ? { most: 1, every: 10 } : TIER.name === 'light' ? { most: 2, every: 7 } : { most: 3, every: 5 };
const NEAR = 20, FAR = SLOW ? 95 : 130; // the stalls looked at, metres from the camera
const WALK = 1.3; // m/s on foot
const HIT_SPEED = 2.5, MOST_DOWN = 2; // knocked down by the player: going faster than a walk, and at most this many down at once
const RISE = 1.15, RISEN = 2.5; // the dive's push-up, from lying flat to stood (PersonRig.update's diveTime)
const SIDEWALK_Y = 0.22, ROAD_Y = 0.03, LOT_Y = 0.24; // feet over the ground (as pedestrian-system.js stands them)
const LAWN = 0.184; // a lot's height over the ground, as parked-cars.js stands its cars

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const wrap = (a) => a - Math.round(a / (Math.PI * 2)) * Math.PI * 2;
const ease = (t) => t * t * (3 - 2 * t);
// a design curve of cars.js ([z, value], z falling), read at z
function curve(arr, z) {
  if (!arr?.length) return 0;
  if (z >= arr[0][0]) return arr[0][1];
  for (let i = 1; i < arr.length; i++) {
    if (z >= arr[i][0]) { const [z0, v0] = arr[i - 1], [z1, v1] = arr[i]; return v1 + (v0 - v1) * (z - z1) / (z0 - z1 || 1); }
  }
  return arr[arr.length - 1][1];
}

// ---------------------------------------------------------------------------------------------------------------
// A path: pieces of cubic curve, each driven forward or backing up, at up to its own speed; the car's place, heading
// and wheels read off it by the distance gone
function piece(x0, z0, h0, x1, z1, h1, { back = false, vmax = 3, k = 0.75, y0 = 0, y1 = 0, road = false } = {}) {
  // (h: the way the car moves along it; backing up, its nose points the other way)
  const L = Math.hypot(x1 - x0, z1 - z0) * k;
  const p = { x0, z0, x1, z1, mx0: Math.sin(h0) * L, mz0: Math.cos(h0) * L, mx1: Math.sin(h1) * L, mz1: Math.cos(h1) * L, back, vmax, y0, y1, road };
  const N = 24;
  p.ts = new Float32Array(N + 1); p.ls = new Float32Array(N + 1);
  let px = x0, pz = z0, len = 0;
  for (let i = 1; i <= N; i++) {
    const t = i / N, q = pointOf(p, t, {});
    len += Math.hypot(q.x - px, q.z - pz);
    px = q.x; pz = q.z;
    p.ts[i] = t; p.ls[i] = len;
  }
  p.len = len;
  return p;
}
function pointOf(p, t, out) {
  const t2 = t * t, t3 = t2 * t;
  const a = 2 * t3 - 3 * t2 + 1, b = t3 - 2 * t2 + t, c = -2 * t3 + 3 * t2, d = t3 - t2;
  out.x = a * p.x0 + b * p.mx0 + c * p.x1 + d * p.mx1;
  out.z = a * p.z0 + b * p.mz0 + c * p.z1 + d * p.mz1;
  const da = 6 * t2 - 6 * t, db = 3 * t2 - 4 * t + 1, dc = -6 * t2 + 6 * t, dd = 3 * t2 - 2 * t;
  const dx = da * p.x0 + db * p.mx0 + dc * p.x1 + dd * p.mx1, dz = da * p.z0 + db * p.mz0 + dc * p.z1 + dd * p.mz1;
  out.h = Math.atan2(dx, dz) + (p.back ? Math.PI : 0);
  out.y = p.y0 + (p.y1 - p.y0) * ease(t);
  return out;
}
function poseAt(p, s, out) {
  s = clamp(s, 0, p.len);
  let i = 1;
  while (i < p.ls.length - 1 && p.ls[i] < s) i++;
  const l0 = p.ls[i - 1], l1 = p.ls[i];
  const t = p.ts[i - 1] + (p.ts[i] - p.ts[i - 1]) * ((s - l0) / (l1 - l0 || 1));
  return pointOf(p, t, out);
}

// whether two boxes (middle x, z, heading h, half length hl, half width hw) overlap
function overlap(a, b) {
  const dx = a.x - b.x, dz = a.z - b.z;
  for (const body of [a, b]) for (const [ax, az] of [[Math.cos(body.h), -Math.sin(body.h)], [Math.sin(body.h), Math.cos(body.h)]]) {
    const ra = a.hw * Math.abs(ax * Math.cos(a.h) - az * Math.sin(a.h)) + a.hl * Math.abs(ax * Math.sin(a.h) + az * Math.cos(a.h));
    const rb = b.hw * Math.abs(ax * Math.cos(b.h) - az * Math.sin(b.h)) + b.hl * Math.abs(ax * Math.sin(b.h) + az * Math.cos(b.h));
    if (Math.abs(dx * ax + dz * az) >= ra + rb) return false;
  }
  return true;
}

// The door that swings open (the car's own is painted on: cars.js): its skin from the sill up to the belt and the
// window's frame up to the roof, leaning in with the glass, rounded at its edges; one shape per kind of car
const doorGeos = new Map();
function doorOf(kind) {
  if (doorGeos.has(kind)) return doorGeos.get(kind);
  const spec = BODY_SPECS[kind];
  let made = null;
  if (spec?.doors?.length >= 2) {
    const z0 = spec.doors[0] - 0.01, z1 = spec.doors[1] + 0.01, zm = (z0 + z1) / 2;
    let hw = 0;
    for (let z = z1; z <= z0; z += 0.1) hw = Math.max(hw, curve(spec.halfWidth, z));
    const sill = curve(spec.sill, zm) + 0.03;
    const belt = Math.max(sill + 0.3, curve(spec.edge || spec.shoulder, zm) - 0.02);
    const cab = spec.cabin;
    const top = cab ? curve(cab.roofY, Math.min(zm, cab.roofFront ?? zm)) - 0.06 : belt + 0.42;
    // the frame's front edge runs up the windscreen's pillar from where it meets the belt to the roof's front
    const zA = Math.min(z0, cab?.cowl ?? z0), zR = clamp(cab?.roofFront ?? z0 - 0.3, z1 + 0.3, zA - 0.05);
    const shape = new THREE.Shape();
    const r = 0.06;
    shape.moveTo(z1, sill + r);
    shape.quadraticCurveTo(z1, sill, z1 + r, sill);
    shape.lineTo(z0 - r, sill);
    shape.quadraticCurveTo(z0, sill, z0, sill + r);
    shape.lineTo(z0, belt);
    shape.lineTo(zA, belt);
    shape.lineTo(zR, top);
    shape.lineTo(z1 + r, top);
    shape.quadraticCurveTo(z1, top, z1, top - r);
    shape.lineTo(z1, sill + r);
    const hole = new THREE.Path();
    const f = 0.055, slope = (zR - zA) / (top - belt || 1);
    hole.moveTo(z1 + f, belt + 0.04);
    hole.lineTo(zA - f * 1.4 + slope * 0.04, belt + 0.04);
    hole.lineTo(zR - f * 1.4 + slope * -f, top - f);
    hole.lineTo(z1 + f, top - f);
    hole.lineTo(z1 + f, belt + 0.04);
    shape.holes.push(hole);
    const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.05, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 3, curveSegments: 8 });
    // (shape x, y, depth) to the car's (z, y, x): its outer face at the body's side
    geo.rotateY(-Math.PI / 2);
    geo.translate(hw + 0.05, 0, 0);
    // the frame leaning in with the side glass, toward the roof's rail
    const rail = cab?.rail?.[0] ?? hw - 0.2, lean = Math.max(0, (hw - rail - 0.04) / Math.max(0.2, top - belt));
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      if (y > belt) pos.setX(i, pos.getX(i) - (y - belt) * lean);
    }
    geo.computeVertexNormals();
    // the dark of the doorway behind it, over the painted door
    const way = new THREE.PlaneGeometry(z0 - z1 - 0.05, belt - sill - 0.04, 4, 4).rotateY(Math.PI / 2).translate(hw + 0.004, (sill + belt) / 2, zm);
    made = { geo, way, hinge: [hw + 0.025, z0], z0, z1, hw };
  }
  doorGeos.set(kind, made);
  return made;
}

function createParkedLife(group, { parked, traffic, blockedAt, playerAt, player = null, onHit = null }) {
  if (!parked?.streamed || !traffic?.laneBeside) return { update() {}, reset() {}, stats: () => ({}) };
  const jobs = [];
  let wait = 4 + Math.random() * 4, lastKind = 'arrive';
  // the people: drawn by a crowd of their own, a few big
  const crowd = new PersonCrowd(BUDGET.most + 1 + MOST_DOWN, { farDistance: 34 });
  for (const m of crowd.meshes) group.add(m);
  let seed = 1;
  function person(x, z, yaw, ground) {
    const r = Math.random;
    const female = r() < 0.5, hr = r();
    const rig = new PersonRig({ seed: (seed++ * 2.618 + 0.29) % 97, female, scale: (female ? 0.91 : 0.97) + r() * 0.1, girth: 0.9 + r() * 0.24,
      hair: female ? (hr < 0.68 ? 1 : 0.3 + hr * 0.25) : hr < 0.08 ? 1 : hr * 0.35, armSwing: 0.75 + r() * 0.5, stride: 0.94 + r() * 0.12 });
    rig.setStyle((r() < 0.15 ? PERSON_STYLE.MAIZE_BLUE : 0) + (r() < 0.55 ? PERSON_STYLE.CASUAL : 0));
    const p = { rig, x, z, yaw, ground, shown: true, way: [], at: 0 };
    rig.reset(x, z, yaw, groundOf, p);
    return p;
  }
  const groundOf = (p, x, z) => groundHeight(x, z) + p.ground(x, z);
  // the doors: a door and its doorway for each at once, hidden while shut
  const doors = [];
  for (let i = 0; i < BUDGET.most; i++) {
    const mat = new THREE.MeshStandardNodeMaterial({ color: 0x888888, roughness: 0.32, metalness: 0.35 });
    const door = new THREE.Mesh(new THREE.BufferGeometry(), mat);
    const way = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardNodeMaterial({ color: 0x17181a, roughness: 0.85 }));
    for (const m of [door, way]) { m.matrixAutoUpdate = false; m.visible = false; m.frustumCulled = false; group.add(m); }
    door.castShadow = true;
    doors.push({ door, way, job: null });
  }
  const m4 = new THREE.Matrix4(), hingeM = new THREE.Matrix4(), rotM = new THREE.Matrix4();
  function drawDoor(j) {
    const d = j.door, c = j.car;
    if (!d) return;
    const g = doorOf(c.kind);
    if (!g || j.open <= 0.002 || c.gone) { d.door.visible = d.way.visible = false; return; }
    if (d.made !== g) { d.made = g; d.door.geometry = g.geo; d.way.geometry = g.way; d.door.material.color.setHex(c.hex); }
    const [hx, hz] = g.hinge;
    // swung out on its front hinge: car * hinge * turn * back from the hinge
    m4.copy(c.mat).multiply(hingeM.makeTranslation(hx, 0, hz)).multiply(rotM.makeRotationY(-j.angle * ease(j.open))).multiply(hingeM.makeTranslation(-hx, 0, -hz));
    d.door.matrixWorld.copy(m4);
    d.way.matrixWorld.copy(c.mat);
    d.door.visible = d.way.visible = true;
  }

  // ---- the car's place, local to world: x to its left (the driver's side), z ahead
  const toWorld = (c, lx, lz, out = {}) => {
    const cs = Math.cos(c.yaw), sn = Math.sin(c.yaw);
    out.x = c.x + cs * lx + sn * lz; out.z = c.z - sn * lx + cs * lz;
    return out;
  };
  // where the driver stands to open the door (behind its swing), and where they sit
  const doorStand = (c, out = {}) => { const s = BODY_SPECS[c.kind]; return toWorld(c, c.halfW + 0.5, s.doors[1] - 0.2, out); };
  const doorSeat = (c, out = {}) => { const s = BODY_SPECS[c.kind]; return toWorld(c, c.halfW - 0.1, (s.doors[0] + s.doors[1]) / 2, out); };

  // ---- checking a path before it's driven: the car's box along it clear of the parked cars (not `self`) and of the
  // buildings, posts and trees
  const near = [];
  let nearX = NaN, nearZ = NaN, nearT = -1, tick = 0;
  const boxA = { x: 0, z: 0, h: 0, hl: 0, hw: 0 }, boxB = { x: 0, z: 0, h: 0, hl: 0, hw: 0 }, q = {};
  function clearPath(pieces, self, kind, x, z) {
    const spec = BODY_SPECS[kind];
    const mid = (spec.zFront + spec.zRear) / 2, hl = (spec.zFront - spec.zRear) / 2;
    // (the parked cars round about looked up once for all the ways tried from one stall)
    if (nearX !== x || nearZ !== z || nearT !== tick) { parked.carsNear(x, z, 90, near); nearX = x; nearZ = z; nearT = tick; }
    boxA.hl = hl + 0.1; boxA.hw = 0.97;
    for (const p of pieces) {
      for (let s = 0; s <= p.len + 0.01; s += 0.9) {
        poseAt(p, s, q);
        const sn = Math.sin(q.h), cs = Math.cos(q.h);
        boxA.x = q.x + sn * mid; boxA.z = q.z + cs * mid; boxA.h = q.h;
        for (const o of near) {
          if (o === self) continue;
          const ob = o.collider.obb;
          if (Math.abs(ob.cx - boxA.x) > 7 || Math.abs(ob.cz - boxA.z) > 7) continue;
          boxB.x = ob.cx; boxB.z = ob.cz; boxB.h = o.yaw; boxB.hl = o.halfL; boxB.hw = o.halfW;
          if (overlap(boxA, boxB)) return false;
        }
        for (const [lx, lz] of [[0.9, hl], [-0.9, hl], [0.9, -hl], [-0.9, -hl], [0, 0], [0.9, 0], [-0.9, 0]]) {
          if (blockedAt(boxA.x + cs * lx + sn * lz, boxA.z - sn * lx + cs * lz)) return false;
        }
      }
    }
    return true;
  }
  // nothing else in the way of a stall: the player, their car or bike left there, anyone else's
  function stallFree(s, list) {
    const pl = playerAt();
    if (pl && Math.hypot(pl.x - s.x, pl.z - s.z) < 7) return false;
    for (const b of list || []) if (b.position && Math.hypot(b.position.x - s.x, b.position.z - s.z) < 6) return false;
    return true;
  }

  // ---- a curb stall: the lane beside it, and the path from the stall out into it (forward, round the car ahead);
  // backed along, it's the way in
  function curbPlan(s, kind, leaving = true) {
    const fx = Math.sin(s.yaw), fz = Math.cos(s.yaw);
    const lane = s.ln || (s.ln = traffic.laneBeside(s.x, s.z, fx, fz, 5.5));
    if (!lane || Math.abs(lane.off) < 1.6) return null;
    const { e } = lane;
    const he = Math.atan2(e.dx, e.dz);
    const at = (sl) => ({ x: e.sx + e.dx * sl + e.rx * e.lanes[lane.lane], z: e.sz + e.dz * sl + e.rz * e.lanes[lane.lane], h: he });
    // out (or, backed along it, in): round the car parked ahead, as sharply as it needs, to its lane alongside or past it
    for (const ahead of [7.5, 9, 11, 13]) {
      if (lane.s + ahead + 8 > e.len) break;
      const j = at(lane.s + ahead);
      for (const k of [0.95, 0.75, 0.55]) {
        const out = piece(s.x, s.z, s.yaw, j.x, j.z, he, { vmax: 4, k, road: true });
        if (clearPath([out], s.occ, kind, s.x, s.z)) return { lane, out, sj: lane.s + ahead, j };
      }
    }
    if (leaving) return null;
    // (coming in with no room ahead: nosed in from behind, where there's room)
    for (const behind of [8, 10, 13]) {
      if (lane.s - behind < 8) break;
      const b = at(lane.s - behind);
      for (const k of [0.95, 0.75, 0.55]) {
        const inn = piece(b.x, b.z, he, s.x, s.z, s.yaw, { vmax: 3, k, road: true });
        if (clearPath([inn], null, kind, s.x, s.z)) return { lane, inn, sj: lane.s - behind, j: b };
      }
    }
    return null;
  }
  // ---- a lot's stall: the aisle in front of it, the way along it to its end nearest a street, and that street's lane
  // (turning right out of the lot, or in), with the paths in and out
  function lotPlan(s, kind, leaving) {
    const best = lotRoute(s);
    return best ? lotPaths(s, kind, leaving, best) : null;
  }
  // (found once a stall: the streets don't move)
  function lotRoute(s) {
    if (s.route === undefined) s.route = findRoute(s);
    return s.route;
  }
  function findRoute(s) {
    const { lot, aisle } = s;
    const ux = lot.ax, uz = lot.az;
    let best = null;
    for (const dir of [1, -1]) {
      // along the aisle to its end
      let t = 0;
      while (t < 90 && inLot(lot.rings, aisle.x + ux * dir * (t + 2.5), aisle.z + uz * dir * (t + 2.5))) t += 1.5;
      if (t < 4) continue;
      const ex = aisle.x + ux * dir * t, ez = aisle.z + uz * dir * t;
      // the street beside its end: a lane with the lot on its right, near
      for (const h of [Math.atan2(ux * dir, uz * dir) + Math.PI / 2, Math.atan2(ux * dir, uz * dir) - Math.PI / 2, Math.atan2(ux * dir, uz * dir)]) {
        const lane = traffic.laneBeside(ex, ez, Math.sin(h), Math.cos(h), 26);
        if (!lane || lane.off < 2 || lane.lane !== lane.e.lanes.length - 1) continue;
        const d = Math.abs(lane.off) + t * 0.3;
        if (!best || d < best.d) best = { d, dir, t, ex, ez, lane };
      }
    }
        return best;
  }
  function lotPaths(s, kind, leaving, best) {
    const { lot, aisle } = s;
    const ux = lot.ax, uz = lot.az;
    const { dir, ex, ez, lane } = best, e = lane.e;
    const hu = Math.atan2(ux * dir, uz * dir), he = Math.atan2(e.dx, e.dz);
    const cs = Math.cos(s.yaw), sn = Math.sin(s.yaw);
    const facesAisle = sn * (aisle.x - s.x) + cs * (aisle.z - s.z) > 0;
    const yl = LAWN;
    if (leaving) {
      const sj = lane.s + 9;
      if (sj + 6 > e.len) return null;
      const jx = e.sx + e.dx * sj + e.rx * e.lanes[lane.lane], jz = e.sz + e.dz * sj + e.rz * e.lanes[lane.lane];
      for (const back of [3.2, 4.6]) {
        const qx = aisle.x + ux * dir * (facesAisle ? 3.5 : -back), qz = aisle.z + uz * dir * (facesAisle ? 3.5 : -back);
        // out of the stall: backing out into the aisle, its nose round toward the street; or driving out of one backed into
        const first = facesAisle ? piece(s.x, s.z, s.yaw, qx, qz, hu, { vmax: 1.6, k: 0.7, y0: yl, y1: yl })
          : piece(s.x, s.z, s.yaw + Math.PI, qx, qz, hu + Math.PI, { back: true, vmax: 1.2, k: 0.7, y0: yl, y1: yl });
        const along = piece(qx, qz, hu, ex, ez, hu, { vmax: 3.5, k: 0.4, y0: yl, y1: yl });
        const onto = piece(ex, ez, hu, jx, jz, he, { vmax: 3.5, k: 0.6, y0: yl, y1: 0, road: true });
        onto.gate = true; // (stopped at the street's edge until the lane's clear)
        if (along.len < 1 || !clearPath([first, along, onto], s.occ, kind, s.x, s.z)) continue;
        return { lane, pieces: [first, along, onto], sj, j: { x: jx, z: jz, h: he } };
      }
      return null;
    }
    // coming in: off the lane, into the lot's aisle, along it and nose first into the stall
    const sa = lane.s - 9;
    if (sa < 8) return null;
    const ax = e.sx + e.dx * sa + e.rx * e.lanes[lane.lane], az = e.sz + e.dz * sa + e.rz * e.lanes[lane.lane];
    const into = Math.atan2(-ux * dir, -uz * dir);
    const qx = aisle.x + ux * dir * 4.2, qz = aisle.z + uz * dir * 4.2;
    const off = piece(ax, az, he, ex, ez, into, { vmax: 3.5, k: 0.6, y0: 0, y1: yl, road: true });
    const along = piece(ex, ez, into, qx, qz, into, { vmax: 3.5, k: 0.4, y0: yl, y1: yl });
    const yaw = Math.atan2(s.x - aisle.x, s.z - aisle.z);
    const park = piece(qx, qz, into, s.x, s.z, yaw, { vmax: 1.6, k: 0.8, y0: yl, y1: yl });
    if (along.len < 1 || !clearPath([off, along, park], null, kind, s.x, s.z)) return null;
    return { lane, pieces: [off, along, park], sa, a: { x: ax, z: az, h: he }, yaw };
  }

  // ---- the driver's walk: the ground under each step (sidewalk, street or lot)
  function curbGround(s) {
    const [nx, nz, w] = s.curb;
    return (x, z) => ((x - s.x) * nx + (z - s.z) * nz > w / 2 + 0.05 ? SIDEWALK_Y : ROAD_Y);
  }
  const lotGround = () => LOT_Y;
  // the way between a curb stall's car's door and the sidewalk 15-20 m off (the end out of sight if it can be): around
  // the car's front, which has room (the way it pulls out)
  function curbWalk(s, c) {
    const [nx, nz, w] = s.curb;
    const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
    const side = w / 2 + 1.5; // out along the sidewalk
    const lx = Math.cos(c.yaw), lz = -Math.sin(c.yaw);
    const doorOnCurb = lx * nx + lz * nz > 0;
    const D = doorStand(c);
    const way = [D];
    if (!doorOnCurb) {
      way.push(toWorld(c, c.halfW + 0.6, c.mid + c.halfL + 0.7), toWorld(c, -c.halfW - 0.5, c.mid + c.halfL + 0.7));
    }
    // onto the sidewalk abreast of there, and along it
    const last = way[way.length - 1];
    const along = (last.x - s.x) * fx + (last.z - s.z) * fz;
    way.push({ x: s.x + fx * along + nx * side, z: s.z + fz * along + nz * side });
    let pick = null;
    for (const d of [18, -18, 24, -24, 14]) {
      const x = s.x + fx * (along + d) + nx * side, z = s.z + fz * (along + d) + nz * side;
      if (!pick) pick = { x, z };
      if (!traffic.inView(x, z, 1.5)) { pick = { x, z }; break; }
    }
    way.push(pick);
    return way;
  }
  // in a lot: from the door out to the aisle at the car's end facing it, and down the aisle 16-22 m
  function lotWalk(s, c) {
    const { aisle, lot } = s;
    const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
    const end = fx * (aisle.x - c.x) + fz * (aisle.z - c.z) > 0 ? 1 : -1;
    const way = [doorStand(c), toWorld(c, c.halfW + 0.45, c.mid + end * (c.halfL + 0.8))];
    const b = way[1];
    let pick = null;
    for (const d of [19, -19, 24, -24, 15]) {
      const x = aisle.x + lot.ax * d, z = aisle.z + lot.az * d;
      if (!inLot(lot.rings, x, z) || blockedAt(x, z)) continue;
      if (!pick) pick = { x, z };
      if (!traffic.inView(x, z, 1.5)) { pick = { x, z }; break; }
    }
    way.push({ x: aisle.x + (b.x - aisle.x) * 0.15, z: aisle.z + (b.z - aisle.z) * 0.15 });
    way.push(pick || { x: aisle.x + lot.ax * 15, z: aisle.z + lot.az * 15 });
    return way;
  }
  // how wide the door can swing: all the way with room beside it, partly beside another car
  function swing(c) {
    const p = toWorld(c, c.halfW + 0.7, c.mid + 0.6);
    parked.carsNear(p.x, p.z, 6, near); nearT = -1;
    boxA.x = p.x; boxA.z = p.z; boxA.h = c.yaw; boxA.hl = 0.7; boxA.hw = 0.55;
    for (const o of near) {
      if (o === c) continue;
      boxB.x = o.collider.obb.cx; boxB.z = o.collider.obb.cz; boxB.h = o.yaw; boxB.hl = o.halfL; boxB.hw = o.halfW;
      if (overlap(boxA, boxB)) return 0.55;
    }
    return 1.1;
  }

  // ---- starting one
  const stalls = [];
  const stats = { out: 0, in: 0, tries: 0 };
  function start(cx, cz, still) {
    const leaving = lastKind === 'arrive';
    parked.stallsNear(cx, cz, FAR, stalls);
    // looked at in a shuffled order, the ones in view first
    for (let i = stalls.length - 1; i > 0; i--) { const k = Math.floor(Math.random() * (i + 1)); [stalls[i], stalls[k]] = [stalls[k], stalls[i]]; }
    let tries = SLOW ? 4 : 8;
    for (const s of stalls) {
      if (tries <= 0) break;
      const d = Math.hypot(s.x - cx, s.z - cz);
      if (d < NEAR || reserved(s)) continue;
      // (a car driven off where the player can see it go; one comes in to park wherever near: it's seen coming)
      if (leaving && d > 50 && !traffic.inView(s.x, s.z, 3)) continue;
      if (leaving) {
        const c = s.occ;
        if (!c || c.gone || c.tumble || c.charge || (c.cargo && c.cargoOn) || parked.isDriven(c) || !BODY_SPECS[c.kind] || !doorOf(c.kind)) continue;
        if (Math.hypot(c.x - s.x, c.z - s.z) > 0.3) continue; // (shoved off its stall)
        tries--;
        if (!stallFree(s, still)) continue;
        const plan = s.street ? curbPlan(s, c.kind) : s.aisle ? lotPlan(s, c.kind, true) : null;
        if (!plan) continue;
        if (s.street) plan.pieces = [plan.out];
        const p = person(0, 0, 0, s.street ? curbGround(s) : lotGround);
        const way = (s.street ? curbWalk(s, c) : lotWalk(s, c)).reverse();
        p.x = way[0].x; p.z = way[0].z;
        p.rig.reset(p.x, p.z, Math.atan2(way[1].x - p.x, way[1].z - p.z), groundOf, p);
        p.way = way; p.at = 1;
        jobs.push({ kind: 'out', stage: 'walk', stall: s, car: c, plan, p, t: 0, open: 0, angle: swing(c), d: 0, v: 0, piece: 0, waited: 0 });
        lastKind = 'leave';
        stats.out++;
        return true;
      }
      if (s.occ || !doorOf('sedan')) continue;
      if (!stallFree(s, still)) continue;
      // a car coming along the lane beside it, of a kind that can park, at an easy speed; then the way in checked for
      // its kind
      let ln = null, at = 0;
      if (s.street) {
        ln = s.ln || (s.ln = traffic.laneBeside(s.x, s.z, Math.sin(s.yaw), Math.cos(s.yaw), 5.5));
        at = ln ? ln.s : 0;
      } else if (s.aisle) {
        const r = lotRoute(s);
        ln = r?.lane; at = ln ? ln.s - 9 : 0;
      }
      if (!ln || Math.abs(ln.off) < 1.6) continue;
      let v = traffic.carComing(ln.e, ln.lane, at - 200, at - 26);
      if (!v || !doorOf(v.bodyType)) continue;
      tries--;
      const plan = s.street ? curbPlan(s, v.bodyType, false) : lotPlan(s, v.bodyType, false);
      if (!plan) continue;
      const { e, lane } = plan.lane;
      if (e !== ln.e || lane !== ln.lane) continue;
      const stopAt = s.street ? plan.sj : plan.sa;
      // (that one too far on to pull in nose first behind the car parked ahead: another further back, of a kind its way
      // in was checked for)
      if (traffic.comingAt(v, e, lane) > stopAt - 25) {
        v = traffic.carComing(e, lane, stopAt - 200, stopAt - 25);
        if (!v || !doorOf(v.bodyType) || BODY_SPECS[v.bodyType].zFront - BODY_SPECS[v.bodyType].zRear > 5) continue;
      }
      v.parking = true;
      jobs.push({ kind: 'in', stage: 'come', stall: s, car: null, veh: v, e, lane, stopAt, plan, p: null, t: 0, open: 0, angle: 1.1, d: 0, v: 0, piece: 0 });
      lastKind = 'arrive';
      stats.in++;
      return true;
    }
    lastKind = leaving ? 'leave' : 'arrive'; // (none to be found: try the other next time)
    return false;
  }

  // ---- following a path: speed up to each piece's own, slowing for a stop where it backs up after or it ends
  const pose = {};
  function follow(j, dt, endSpeed = 0) {
    const pieces = j.plan.pieces;
    const p = pieces[j.piece];
    const next = pieces[j.piece + 1];
    const left = p.len - j.d;
    const onTo = next ? (next.back !== p.back || (next.gate && !j.cleared) ? 0 : next.vmax) : endSpeed;
    let target = Math.min(p.vmax, Math.sqrt(onTo * onTo + 2 * 1.8 * Math.max(0, left - 0.05)));
    j.v = j.v < target ? Math.min(target, j.v + 1.6 * dt) : Math.max(target, j.v - 3 * dt);
    if (left < 0.04 && !next && endSpeed === 0) j.v = 0;
    j.d += Math.max(j.v, left < 0.15 ? 0.3 : 0) * dt;
    if (j.d >= p.len) {
      if (!next) { j.d = p.len; poseAt(p, p.len, pose); return true; }
      j.d -= p.len; j.piece++;
      if (next.back !== p.back) { j.d = 0; j.v = 0; }
      return follow(j, 0, endSpeed);
    }
    poseAt(p, j.d, pose);
    return false;
  }
  // (off its stall, out where traffic sees it and stops for it: parked-cars.js loose)
  const outOf = (j, c) => { c.out = Math.hypot(c.x - j.stall.x, c.z - j.stall.z) > 0.4; };
  // its front wheels turned to the bend it's on
  function steerFor(j, c) {
    const p = j.plan.pieces[j.piece];
    const a = poseAt(p, Math.max(0, j.d - 0.4), {}), b = poseAt(p, Math.min(p.len, j.d + 0.4), {});
    const spec = BODY_SPECS[c.kind];
    const ds = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    const k = wrap(b.h - a.h) / ds * (p.back ? -1 : 1);
    const want = clamp(Math.atan(k * spec.wheelZ * 2), -0.6, 0.6);
    j.steer = (j.steer || 0) + (want - (j.steer || 0)) * Math.min(1, 6 * (1 / 60));
    return j.steer;
  }
  const lampsOf = (j, left, right) => {
    const blink = (j.t % 0.8) < 0.4 ? 1 : 0;
    return [j.v < 0.3 || j.braking ? 1 : 0, left ? blink : 0, right ? blink : 0];
  };

  // ---- the person: along their way, then stood still
  function walkOn(p, dt) {
    const w = p.way[p.at];
    if (!w) return true;
    const dx = w.x - p.x, dz = w.z - p.z, d = Math.hypot(dx, dz);
    const step = WALK * dt;
    if (d <= step) { p.x = w.x; p.z = w.z; p.at++; return p.at >= p.way.length; }
    p.x += (dx / d) * step; p.z += (dz / d) * step;
    p.yaw = Math.atan2(dx, dz);
    return false;
  }
  function drawPerson(p, dt, cx, cz) {
    if (!p || !p.shown) return;
    p.rig.update(dt, p.x, p.z, p.yaw, groundOf, p, 0, true);
    crowd.add(p.rig, Math.hypot(p.x - cx, p.z - cz));
  }

  function finish(j, why = null) {
    if (j.veh?.parking) j.veh.parking = false;
    if (j.car && parked.isDriven(j.car)) parked.stop(j.car);
    if (j.door) { j.door.job = null; j.door.door.visible = j.door.way.visible = false; }
    if (why) log(`[parked-life] ${why}`);
    jobs.splice(jobs.indexOf(j), 1);
  }
  function takeDoor(j) {
    if (j.door) return true;
    const d = doors.find((t) => !t.job);
    if (!d) return false;
    d.job = j; j.door = d;
    d.made = null; // (set to the car's own on its first draw)
    return true;
  }
  function stepJob(j, dt, cx, cz) {
    j.t += dt;
    const c = j.car;
    // (the car shoved by a crash or taken by the player: whoever's about leaves it be)
    if (c && (c.gone || (j.stage !== 'walk' && j.stage !== 'away' && j.stage !== 'come' && !parked.isDriven(c) && j.started))) {
      if (j.p && j.p.shown && j.stage !== 'away') { j.stage = 'away'; j.p.way = [{ x: j.p.x + Math.sin(j.p.yaw) * 25, z: j.p.z + Math.cos(j.p.yaw) * 25 }]; j.p.at = 0; return; }
      if (j.stage !== 'away') return finish(j);
    }
    if (j.kind === 'out') {
      const p = j.p;
      switch (j.stage) {
        case 'walk':
          // (the car taken meanwhile, or someone parked across its way out: the walk goes on by)
          if (c.gone) { j.stage = 'away'; p.way = [{ x: p.x + Math.sin(p.yaw) * 25, z: p.z + Math.cos(p.yaw) * 25 }]; p.at = 0; break; }
          if (walkOn(p, dt)) { j.stage = 'open'; j.t = 0; takeDoor(j); }
          break;
        case 'open': {
          const s = doorSeat(c);
          p.yaw += wrap(Math.atan2(s.x - p.x, s.z - p.z) - p.yaw) * Math.min(1, dt * 5);
          if (j.t < 0.35) break;
          j.open = Math.min(1, j.open + dt / 0.8);
          if (j.open >= 1) { j.stage = 'in'; j.t = 0; j.from = { x: p.x, z: p.z }; }
          break;
        }
        case 'in': {
          // stepping in between the door and the car, turning to sit facing ahead
          const s = doorSeat(c), k = ease(Math.min(1, j.t / 0.9));
          p.x = j.from.x + (s.x - j.from.x) * k; p.z = j.from.z + (s.z - j.from.z) * k;
          p.yaw += wrap(c.yaw - p.yaw) * Math.min(1, dt * 4);
          if (j.t > 0.9) { p.shown = false; j.stage = 'shut'; j.t = 0; }
          break;
        }
        case 'shut':
          j.open = Math.max(0, j.open - dt / 0.45);
          if (j.open <= 0) { j.stage = 'start'; j.t = 0; j.started = true; parked.drive(c, c.x, c.z, c.yaw, c.y, 0, [1, 0, 0]); }
          break;
        case 'start': {
          // the engine on, lamps lit, signalling out; then off once the lane's clear (or the stall's way out stays shut)
          const s = j.stall, curbLeft = s.street && (Math.cos(c.yaw) * s.curb[0] - Math.sin(c.yaw) * s.curb[1]) > 0;
          parked.drive(c, c.x, c.z, c.yaw, c.y, 0, lampsOf(j, s.street && !curbLeft, s.street && curbLeft));
          if (j.t < 1.6) break;
          const ln = j.plan.lane;
          const ok = s.street ? traffic.laneFree(ln.e, ln.lane, ln.s - 6, j.plan.sj + 6) : true;
          if (ok) { j.stage = 'drive'; j.t = 0; j.v = 0; }
          else if (j.t > 40) { finish(j, 'gave up waiting to pull out'); }
          break;
        }
        case 'drive': {
          const pieces = j.plan.pieces, last = pieces[pieces.length - 1];
          // (out of a lot: stopped at the street's edge until the lane's clear)
          if (j.piece === pieces.length - 1 && last.gate && !j.cleared) {
            const ln = j.plan.lane;
            if (!traffic.laneFree(ln.e, ln.lane, ln.s - 4, j.plan.sj + 6)) {
              j.v = 0; j.braking = true;
              parked.drive(c, c.x, c.z, c.yaw, c.y, j.steer || 0, lampsOf(j, false, true));
              break;
            }
            j.cleared = true;
          }
          j.braking = false;
          const done = follow(j, dt, 4);
          const right = !j.stall.street && j.piece === pieces.length - 1;
          parked.drive(c, pose.x, pose.z, pose.h, pose.y, steerFor(j, c), lampsOf(j, j.stall.street, right));
          outOf(j, c);
          if (done) {
            // on the road: one of the town's cars from here, as it looks
            const ln = j.plan.lane;
            const look = { kind: c.kind, hex: c.hex, style: c.style, deco: c.deco || 0, ...(c.rack ? { rack: c.rack, bikeHex: c.bikeHex, bike: c.bike } : {}) };
            const v = traffic.joinFromPark(look, ln.e, ln.lane, j.plan.sj, Math.max(3, j.v));
            if (v) { parked.depart(c); return finish(j); }
            j.stage = 'strand'; j.t = 0;
          }
          break;
        }
        case 'strand': {
          // (none of the town's cars free to be it: on down the lane until it's out of sight)
          const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
          j.v = Math.min(9, j.v + 1.5 * dt);
          parked.drive(c, c.x + fx * j.v * dt, c.z + fz * j.v * dt, c.yaw, 0, 0, lampsOf(j, false, false));
          if ((!traffic.inView(c.x, c.z, 4) && j.t > 1) || j.t > 25) { parked.depart(c); return finish(j); }
          break;
        }
        case 'away':
          if (walkOn(p, dt) || (!traffic.inView(p.x, p.z, 1.5) && j.t > 3)) return finish(j);
          break;
      }
      return;
    }
    // --- coming in to park
    switch (j.stage) {
      case 'come': {
        const v = j.veh;
        // (gone another way, or round the corner into another lane)
        const along = traffic.comingAt(v, j.e, j.lane);
        if (along == null || v.held || j.stall.occ) return finish(j);
        // signalling toward the curb, and pulling out of traffic at an easy braking distance before the stop
        v.parkSignal = j.plan.lane.off > 0 ? 1 : -1; v.parkSignalUntil = traffic.clock + 0.5;
        const slow = j.stall.street && !j.plan.inn ? 0 : 3;
        const brakeAt = j.stopAt - Math.max(0, v.speed * v.speed - slow * slow) / (2 * 2.2) - 3;
        if (along < brakeAt || v.edge !== j.e) { if (j.t > 40) return finish(j); break; }
        if (along > brakeAt + 6) return finish(j); // (onto the street too late to stop for it)
        const look = traffic.leaveToPark(v);
        if (!look) return finish(j);
        v.parking = false;
        const c = parked.arrive(j.stall, look, look.x, look.z, look.yaw);
        if (!c) { j.stage = 'gone'; return finish(j, 'no room to draw one more parked car'); }
        j.car = c; j.started = true;
        j.v = look.speed; j.steer = look.steer;
        // to the stop beside the stall, then backed in (at the curb), or off the street, down the aisle and nose in
        const ln = j.plan.lane;
        if (j.stall.street && j.plan.inn) {
          const b = j.plan.j;
          const come = piece(c.x, c.z, c.yaw, b.x, b.z, b.h, { vmax: Math.max(4, look.speed), k: 0.5, road: true });
          j.plan = { pieces: [come, j.plan.inn], lane: ln };
        } else if (j.stall.street) {
          const stop = j.plan.j;
          const come = piece(c.x, c.z, c.yaw, stop.x, stop.z, stop.h, { vmax: Math.max(4, look.speed), k: 0.5, road: true });
          const back = piece(stop.x, stop.z, stop.h + Math.PI, j.stall.x, j.stall.z, j.stall.yaw + Math.PI, { back: true, vmax: 1.3, k: 0.55, road: true });
          j.plan = { pieces: [come, back], lane: ln };
          j.yaw = j.stall.yaw;
        } else {
          const a = j.plan.a;
          const come = piece(c.x, c.z, c.yaw, a.x, a.z, a.h, { vmax: Math.max(4, look.speed), k: 0.5, road: true });
          j.yaw = j.plan.yaw;
          j.plan = { pieces: [come, ...j.plan.pieces], lane: ln };
        }
        j.stage = 'park'; j.t = 0; j.d = 0; j.piece = 0;
        break;
      }
      case 'park': {
        const c = j.car;
        // (stopped for the player in its way)
        const pl = playerAt();
        const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw), back = j.plan.pieces[j.piece].back ? -1 : 1;
        if (pl && Math.hypot(pl.x - c.x, pl.z - c.z) < 7 && ((pl.x - c.x) * fx + (pl.z - c.z) * fz) * back > 0) {
          j.v = 0; j.braking = true;
          parked.drive(c, c.x, c.z, c.yaw, c.y, j.steer || 0, lampsOf(j, false, true));
          break;
        }
        j.braking = false;
        const done = follow(j, dt, 0);
        const curbRight = j.plan.lane.off > 0;
        parked.drive(c, pose.x, pose.z, pose.h, pose.y, steerFor(j, c), lampsOf(j, !curbRight, curbRight));
        outOf(j, c);
        if (done) { j.stage = 'off'; j.t = 0; j.v = 0; }
        break;
      }
      case 'off': {
        const c = j.car;
        parked.drive(c, c.x, c.z, c.yaw, c.y, j.steer *= 0.9, [1, 0, 0]);
        if (j.t < 1.2) break;
        parked.stop(c);
        // the driver gets out and walks off
        const s = j.stall;
        const way = s.street ? curbWalk(s, c) : lotWalk(s, c);
        const seat = doorSeat(c);
        const p = j.p = person(seat.x, seat.z, c.yaw, s.street ? curbGround(s) : lotGround);
        p.shown = false;
        p.way = way; p.at = 0;
        j.angle = swing(c);
        takeDoor(j);
        j.stage = 'open'; j.t = 0; j.started = false;
        break;
      }
      case 'open': {
        const c = j.car, p = j.p;
        j.open = Math.min(1, j.open + dt / 0.8);
        if (j.open > 0.6 && !p.shown) { p.shown = true; p.rig.reset(p.x, p.z, c.yaw, groundOf, p); }
        if (p.shown) {
          // stepping out to stand beside the car
          const w = p.way[0];
          const k = Math.min(1, dt * 1.6);
          p.x += (w.x - p.x) * k; p.z += (w.z - p.z) * k;
          p.yaw += wrap(Math.atan2(w.x - p.x, w.z - p.z) - p.yaw) * Math.min(1, dt * 4);
          if (Math.hypot(w.x - p.x, w.z - p.z) < 0.08) { p.at = 1; j.stage = 'shut'; j.t = 0; }
        }
        break;
      }
      case 'shut':
        j.open = Math.max(0, j.open - dt / 0.45);
        if (j.open <= 0) { j.stage = 'away'; j.t = 0; }
        break;
      case 'away': {
        const p = j.p;
        const done = walkOn(p, dt);
        if ((done && !traffic.inView(p.x, p.z, 1.5)) || (p.at >= p.way.length - 1 && !traffic.inView(p.x, p.z, 1.5) && j.t > 4) || j.t > 60) return finish(j);
        if (done) { p.way.push({ x: p.x + Math.sin(p.yaw) * 10, z: p.z + Math.cos(p.yaw) * 10 }); }
        break;
      }
    }
  }

  // ---- struck by the player's car or bike, as the town's pedestrians are (pedestrian-system.js strike): anyone out of
  // their car inside its outline while it goes faster than a walk goes limp, flung along with it. Their errand ends
  // there (the car stays parked, its door shut); they lie still a few seconds, then get up and walk off.
  const fallen = [];
  function strike(j) {
    const p = j.p, pl = player;
    if (!p?.shown || !pl?.active || (pl.mode !== 'car' && pl.mode !== 'cyclist') || pl.entity?.dogPassenger || pl.entity?.dogRider) return false;
    const speed2 = pl.vx * pl.vx + pl.vz * pl.vz;
    if (speed2 < HIT_SPEED * HIT_SPEED) return false;
    const dx = p.x - pl.x, dz = p.z - pl.z;
    const across = dx * pl.fz - dz * pl.fx, along = dx * pl.fx + dz * pl.fz;
    if (Math.abs(across) > pl.halfW + 0.25 || Math.abs(along) > pl.halfL + 0.25) return false;
    const speed = Math.sqrt(speed2);
    const side = Math.sign(across) || 1, push = Math.min(3, speed * 0.2);
    p.rig.startRagdoll(pl.vx * 1.1 + pl.fz * side * push, Math.min(6.5, 1.2 + speed * 0.28), pl.vz * 1.1 - pl.fx * side * push, side * Math.min(6, speed * 0.35));
    p.rig.rag.done = false;
    p.rise = -1;
    p.hitAt = tick;
    if (j.car && parked.isDriven(j.car)) parked.stop(j.car);
    finish(j);
    if (fallen.length >= MOST_DOWN) fallen.shift();
    fallen.push(p);
    onHit?.(p.x, p.z, speed);
    return true;
  }
  function stepFallen(p, dt, cx, cz) {
    const rig = p.rig, seen = traffic.inView(p.x, p.z, 2);
    if (rig.ragdolling) {
      // (knocked again by the car still on them)
      const pl = player;
      if (pl?.active && tick - p.hitAt > 20 && (pl.vx * pl.vx + pl.vz * pl.vz) > HIT_SPEED * HIT_SPEED
        && Math.abs((p.x - pl.x) * pl.fz - (p.z - pl.z) * pl.fx) < pl.halfW + 0.25 && Math.abs((p.x - pl.x) * pl.fx + (p.z - pl.z) * pl.fz) < pl.halfL + 0.25) {
        p.hitAt = tick; rig.rag.done = false; rig.kickRagdoll(pl.vx * 0.6, 1.5, pl.vz * 0.6);
      }
      if (!rig.rag.done) rig.rag.done = rig.stepRagdoll(dt, groundOf, p, seen);
      else rig.rag.time += dt;
      p.x = rig.x; p.z = rig.z;
      if (!rig.rag.done || rig.rag.time < 4) return crowd.add(rig, Math.hypot(p.x - cx, p.z - cz)), true;
      if (!seen) return false;
      // up through the dive's push-up, facing the way they lay
      rig.ragdolling = false; rig.rag.done = false;
      p.yaw = rig.ragdollHeading();
      p.rise = RISE;
    }
    if (p.rise >= 0) {
      p.rise += dt;
      if (p.rise < RISEN) { rig.update(dt, p.x, p.z, p.yaw, groundOf, p, 0, seen, p.rise); crowd.add(rig, Math.hypot(p.x - cx, p.z - cz)); return true; }
      // then off, away from the street
      p.rise = -1; p.t = 0;
      p.way = [{ x: p.x + Math.sin(p.yaw) * 30, z: p.z + Math.cos(p.yaw) * 30 }]; p.at = 0;
    }
    p.t += dt;
    if (walkOn(p, dt) || (!seen && p.t > 3) || p.t > 40) return false;
    drawPerson(p, dt, cx, cz);
    return true;
  }

  // ---- each frame: the ones under way, and now and then another
  function update(dt, camera, still) {
    dt = Math.min(dt, 0.1);
    tick++;
    crowd.begin();
    const cx = camera.position.x, cz = camera.position.z;
    // (only on the ground: from high up, or by day and evening more than at night)
    const low = camera.position.y - groundHeight(cx, cz) < 60;
    for (let i = jobs.length - 1; i >= 0; i--) {
      const j = jobs[i];
      // (left far behind: let go as it is)
      const at = j.car || j.p || j.veh;
      if (at && Math.hypot(at.x - cx, at.z - cz) > FAR + 120) {
        if (j.car && j.kind === 'out' && j.stage !== 'walk') { if (parked.isDriven(j.car)) parked.stop(j.car); }
        finish(j);
        continue;
      }
      stepJob(j, dt, cx, cz);
      if (jobs.includes(j)) strike(j);
    }
    for (let i = fallen.length - 1; i >= 0; i--) {
      const p = fallen[i];
      if (Math.hypot(p.x - cx, p.z - cz) > FAR + 120 || !stepFallen(p, dt, cx, cz)) fallen.splice(i, 1);
    }
    for (const j of jobs) { drawPerson(j.p, dt, cx, cz); drawDoor(j); }
    crowd.end();
    wait -= dt;
    if (wait > 0 || !low || jobs.length >= BUDGET.most) return;
    const h = LIFE.hour;
    const night = h < 6 || h >= 23 ? 3 : h < 7 || h >= 21 ? 1.6 : 1;
    wait = BUDGET.every * night * (0.7 + Math.random() * 0.6);
    stats.tries++;
    start(cx, cz, still);
  }
  const reserved = stall => jobs.some(j => j.stall === stall);

  function reset() {
    for (const j of [...jobs]) finish(j);
    fallen.length = 0;
  }
  const debugPeople = () => [...jobs.map((j) => j.p).filter(Boolean), ...fallen];
  return { update, reset, reserved, debugPeople, stats: () => ({ ...stats, now: jobs.map((j) => `${j.kind} ${j.stage}`) }) };
}

export { createParkedLife };
