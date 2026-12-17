import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { log, random } from '../lamp-game.js';
import { asset } from './city-asset.js';
import { groundHeight } from './terrain.js';
import { blockLift } from './wheel-support.js';
import { loosePose, launch, tumble } from './bike-motion.js';
import { fitRacks, apart, STAND_GAP } from './rack-layout.js';
import { cycleStations, fixture, standGeometry } from './cycle-station.js';
import { MOTO_SPECS, buildMotoGeometry, distantRackBike, createMotoMaterial } from './motorcycles.js';

// Lamp: Ann Arbor's bike racks where OpenStreetMap has them (data/bike-racks.json, Assets/Tools/build-bike-racks.py),
// each a row of galvanized inverted-U stands with bicycles locked to some of them, and the e-bike docks by the Diag: a
// row of dock posts with a fleet of e-bikes and a kiosk under a little solar panel at one end. The stands and docks
// are all drawn; the bikes only within REACH of the camera. On foot, F beside a bike borrows it (`nearest`, `take`:
// controllers.js enterOrExit, main.js getInOrOut), and it's gone from its stand for the rest of the visit. A car (or
// a bike) run into a parked one sends it flying, tumbling, to land on its side and lie there (`strike`); it can still
// be picked up and ridden from there. So can one thrown off a car's rack (`toss`: car-bikes.js).

const REACH = 220;
const SHOWN = 240;
const NEAR = 45;
const DOCK_GAP = 1.0;
const FLEET = 0x3d5a80; // the docks' e-bikes, plain muted blue
const BIKE_PAINTS = MOTO_SPECS.bicycle.paints;

const hash = (a, b) => { const v = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return v - Math.floor(v); };

// Parked wheels sit on the actual slab. Match the grade at both tyres.
function restBike(slot, floor) {
  const axle = MOTO_SPECS[slot.kind].axle;
  const dx = Math.sin(slot.yaw) * axle, dz = Math.cos(slot.yaw) * axle;
  const front = floor(slot.x + dx, slot.z + dz), rear = floor(slot.x - dx, slot.z - dz);
  slot.y = (front + rear) / 2 + 0.002;
  slot.pitch = Math.atan2(rear - front, 2 * axle);
}

// The shackle wraps around the frame's top tube and the stand. Each
// bike takes its lock with it, even when two bikes share one stand.
function lockGeometry() {
  const bend = new THREE.CatmullRomCurve3([
    [-0.045, 0.064], [0.178, 0.064], [0.23, 0.047], [0.247, 0],
    [0.23, -0.047], [0.178, -0.064], [-0.045, -0.064]
  ].map(([x, y]) => new THREE.Vector3(x, y, 0)));
  const shackle = new THREE.TubeGeometry(bend, 12, 0.009, 5);
  const body = new THREE.CylinderGeometry(0.019, 0.019, 0.162, 8).translate(-0.045, 0, 0);
  return mergeGeometries([shackle, body]);
}

function createBikeRacks(group, data, colliders, trees, paved) {
  const bikeFloor = (x, z) => groundHeight(x, z) + blockLift(x, z, paved);
  const dockFloor = (x, z) => bikeFloor(x, z) + .024;
  const obstacles = [];
  group.name = 'BikeRacks';
  const list = data?.racks || [];
  const racks = [];
  let standCount = 0;
  for (let i = 0; i + 4 < list.length; i += 5) {
    const [x, z, yaw, n, kind] = list.slice(i, i + 5);
    const dock = kind === 1;
    racks.push({ x, z, yaw, n, dock, g: bikeFloor(x, z) });
    if (!dock) standCount += n;
  }

  fitRacks(racks, colliders, trees);
  // the stands and dock posts, every one in town (one draw each)
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(0, 0, 0, 'YXZ');
  const pos = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
  const steel = new THREE.MeshStandardNodeMaterial({ vertexColors: true, metalness: 0.54, roughness: 0.38 });
  const stands = new THREE.InstancedMesh(standGeometry(), steel, Math.max(1, standCount));
  stands.castShadow = stands.receiveShadow = true;
  stands.userData.keepArrays = true; // both feet of a tipping rack
  let si = 0;
  // each rack's slots: where a bike would stand, its heading, and whether one's there
  for (const [r, rack] of racks.entries()) {
    const floor = rack.dock ? dockFloor : bikeFloor;
    rack.g = floor(rack.x, rack.z);
    const gap = rack.dock ? DOCK_GAP : STAND_GAP;
    const sx = Math.sin(rack.yaw), sz = Math.cos(rack.yaw);
    rack.slots = [];
    for (let k = 0; k < rack.n; k++) {
      const u = (k - (rack.n - 1) / 2) * gap, x = rack.x + sx * u, z = rack.z + sz * u;
      if (rack.dock) {
        // the e-bike in front of its post, its front wheel in the lock; most docks are full
        if (hash(r * 7.1 + k, 3.3) < 0.8) rack.slots.push({ x: x + sz * 0.95, z: z - sx * 0.95, yaw: rack.yaw - Math.PI / 2, kind: 'ebike', hex: FLEET, lean: 0, dock: k });
      } else {
        const left = floor(x - sz * .34, z + sx * .34), right = floor(x + sz * .34, z - sx * .34);
        q.setFromEuler(e.set(0, rack.yaw, Math.atan2(right - left, .68)));
        m4.compose(pos.set(x, (left + right) * .5, z), q, one);
        const first = rack.slots.length;
        // a bicycle locked to either side of the stand, now and then
        for (const side of [-1, 1]) {
          if (hash(r * 3.7 + k * 1.3, side) > 0.32) continue;
          const reverse = hash(r + k, side * 2.1) >= 0.5;
          const head = rack.yaw + Math.PI / 2 + (reverse ? Math.PI : 0);
          rack.slots.push({ x: x + sx * side * 0.24, z: z + sz * side * 0.24, yaw: head, kind: 'bicycle',
            hex: BIKE_PAINTS[Math.floor(hash(r * 1.9 + k, side * 5.3) * BIKE_PAINTS.length)], lean: (reverse ? side : -side) * 0.06, side });
        }
        const end = rack.slots.length;
        obstacles.push(fixture(stands, si++, m4, rack.yaw, 'rack', .37, .044, .87, first < end ?
          (dx, dz, v) => {
            for (let j = first; j < end; j++) dislodge(rack.slots[j], dx, dz, v);
          } : null));
      }
    }
    for (const slot of rack.slots) restBike(slot, floor);
  }
  stands.count = si;
  stands.userData.fixedCount = true;
  stands.computeBoundingSphere();
  group.add(stands);
  cycleStations(group, racks, dockFloor, obstacles, dislodge);

  // the bikes near the camera, bicycles and e-bikes, each its own paint: in full detail and casting shadows within
  // NEAR, plainer and shadowless beyond (a few hundred full bikes by the Diag were millions of triangles a pass)
  const bikeMesh = (kind, detail) => {
    const g = detail ? buildMotoGeometry(MOTO_SPECS[kind]) : distantRackBike(MOTO_SPECS[kind]);
    g.setAttribute('paintColor', new THREE.InstancedBufferAttribute(new Float32Array(SHOWN * 3), 3));
    g.setAttribute('carState', new THREE.InstancedBufferAttribute(new Float32Array(SHOWN * 4), 4));
    const m = new THREE.InstancedMesh(g, createMotoMaterial(null, { parked: true }), SHOWN);
    m.count = 0;
    m.visible = false;
    m.frustumCulled = false;
    m.castShadow = detail;
    if (detail) m.userData.keepArrays = true; // tyre and grip support during a fall
    group.add(m);
    return m;
  };
  const meshes = { bicycle: [bikeMesh('bicycle', true), bikeMesh('bicycle', false)], ebike: [bikeMesh('ebike', true), bikeMesh('ebike', false)] };
  const locks = new THREE.InstancedMesh(lockGeometry(), new THREE.MeshStandardNodeMaterial({
    color: 0x35383d, roughness: 0.35, metalness: 0.5
  }), SHOWN);
  locks.frustumCulled = locks.visible = false;
  locks.count = 0;
  group.add(locks);
  const lockMatrix = new THREE.Matrix4();
  const camAt = { x: 0, z: 0 };
  const paint = new THREE.Color();
  const taken = new Set();
  let regather = 0;
  const near = []; // racks within reach
  const shownSlots = [];

  function draw() {
    const n = { bicycle: [0, 0], ebike: [0, 0] };
    shownSlots.length = 0;
    locks.count = 0;
    for (const rack of near) {
      for (const s of rack.slots) {
        if (taken.has(s) || (s.loose && !rack.loose)) continue;
        if (s.loose && (Math.abs(s.x - camAt.x) > REACH || Math.abs(s.z - camAt.z) > REACH)) continue;
        const far = (s.x - camAt.x) ** 2 + (s.z - camAt.z) ** 2 > NEAR * NEAR ? 1 : 0;
        const m = meshes[s.kind][far], i = n[s.kind][far];
        if (i >= SHOWN) continue;
        if (s.fly || s.rest) loosePose(m4, s);
        else {
          e.set(s.pitch, s.yaw, s.lean);
          q.setFromEuler(e);
          m4.compose(pos.set(s.x, s.y, s.z), q, one);
        }
        m.setMatrixAt(i, m4);
        if (!far && s.side && !s.loose) {
          lockMatrix.makeRotationY(s.lean > 0 ? Math.PI : 0);
          lockMatrix.setPosition(0, 0.84, -Math.sign(s.lean) * 0.057);
          locks.setMatrixAt(locks.count++, m4.multiply(lockMatrix));
        }
        paint.setHex(s.hex);
        m.geometry.attributes.paintColor.setXYZ(i, paint.r, paint.g, paint.b);
        n[s.kind][far] = i + 1;
        shownSlots.push(s);
      }
    }
    locks.visible = locks.count > 0;
    locks.instanceMatrix.needsUpdate = true;
    for (const kind of Object.keys(meshes)) {
      meshes[kind].forEach((m, far) => {
        m.count = n[kind][far];
        m.visible = m.count > 0;
        m.instanceMatrix.needsUpdate = true;
        m.geometry.attributes.paintColor.needsUpdate = true;
      });
    }
  }

  // Dislodged bikes live in the world, independent of the original
  // rack's visibility, even if they skidded into a different block.
  const loose = { slots: [], loose: true };
  const flying = new Set();
  let tookAt = null;
  function dislodge(s, dx, dz, speed) {
    if (taken.has(s) || s.fly || s.rest) return;
    const side = s.side || (random() > .5 ? 1 : -1);
    fling(s, dx, dz, Math.max(2, speed * .69), side);
  }

  function fling(s, dx, dz, speed, side) {
    const wasDown = !!s.rest;
    if (!wasDown) {
      s.release?.();
      s.loose = true;
      loose.slots.push(s);
    }
    const along = Math.min(26, speed * (.76 + random() * .31));
    const across = side * along * (.17 + random() * .39);
    const up = Math.min(6, (wasDown ? .48 : .88) + speed * .25);
    launch(s, dx * along + dz * across, up, dz * along - dx * across);
    flying.add(s);
    cue?.('crash', { x: s.x, y: s.y, z: s.z }, Math.min(.68, .15 + speed * .022));
  }

  // Compare both oriented bodies, including the two wheels extending
  // in front of and behind the frame. A broadside slide can hit too.
  function strike(ent, mode) {
    if (!ent || (mode !== 'car' && mode !== 'cyclist')) return;
    const sn = Math.sin(ent.heading), cs = Math.cos(ent.heading);
    const vx = sn * ent.speed + (ent.vx || 0), vz = cs * ent.speed + (ent.vz || 0);
    const speed = Math.hypot(vx, vz);
    const { x, y, z } = ent.position;
    if (tookAt && (Math.hypot(x - tookAt.x, z - tookAt.z) > 4 || !ent.bike)) tookAt = null;
    if (speed < 2.2) return;
    const rider = mode === 'cyclist' || ent.bike;
    const body = { x, z, cs, sn, hx: ent.boxW ?? (rider ? .32 : .86), hz: ent.boxL ?? (rider ? .84 : 2.18) };
    let hits = 0;
    for (const rack of near) {
      if (!rack.loose && (Math.abs(rack.x - x) > 30 || Math.abs(rack.z - z) > 30)) continue;
      for (const s of rack.slots) {
        if (s.fly || taken.has(s) || (s.loose && !rack.loose)) continue;
        if (Math.abs(s.x - x) > body.hz + 2 || Math.abs(s.z - z) > body.hz + 2) continue;
        if (tookAt && Math.hypot(s.x - tookAt.x, s.z - tookAt.z) < 2.6) continue;
        if (y > s.y + (s.rest ? .12 : .98) || y + 1.29 < s.y) continue;
        const bike = { cs: Math.cos(s.yaw), sn: Math.sin(s.yaw), hx: s.rest ? .49 : .108, hz: MOTO_SPECS[s.kind].zFront };
        if (apart(body, s.x, s.z, bike)) continue;
        const side = Math.sign((s.x - x) * vz - (s.z - z) * vx) || 1;
        fling(s, vx / speed, vz / speed, speed, side);
        hits++;
      }
    }
    if (!hits) return;
    const keep = Math.pow(rider ? .63 : .976, hits);
    ent.speed *= keep;
    if (ent.vx) ent.vx *= keep;
    if (ent.vz) ent.vz *= keep;
  }

  const stations = racks.filter(r => r.dock);
  function dockLift(x, z) {
    for (const r of stations) {
      if (Math.abs(x - r.x) > 8 || Math.abs(z - r.z) > 8) continue;
      const sn = Math.sin(r.yaw), cs = Math.cos(r.yaw);
      const u = (x - r.x) * sn + (z - r.z) * cs, d = (x - r.x) * cs - (z - r.z) * sn;
      if (d >= -.355 && d <= 2.285 && u >= -r.n / 2 - 1.18 && u <= r.n / 2) return .024;
    }
    return 0;
  }
  const landingFloor = (x, z) => bikeFloor(x, z) + dockLift(x, z);
  function fly(dt) {
    for (const s of flying) {
      const p = meshes[s.kind][0].geometry.attributes.position.array;
      tumble(s, dt, p, landingFloor, api.confine, cue);
      if (!s.fly) flying.delete(s);
    }
    draw();
  }

  let cue = null;
  function update(dt, cam, ent = null, mode = null, sound = null) {
    cue = sound;
    strike(ent, mode);
    if (flying.size) fly(dt);
    regather -= dt;
    if (!cam || (regather > 0 && Math.abs(camAt.x - cam.x) < 22 && Math.abs(camAt.z - cam.z) < 22)) return;
    regather = 0.5;
    camAt.x = cam.x; camAt.z = cam.z;
    near.length = 0;
    for (const rack of racks) if (Math.abs(rack.x - cam.x) < REACH && Math.abs(rack.z - cam.z) < REACH) near.push(rack);
    near.sort((a, b) => Math.hypot(a.x - cam.x, a.z - cam.z) - Math.hypot(b.x - cam.x, b.z - cam.z));
    near.push(loose);
    draw();
  }

  // A bike thrown off a car (car-bikes.js). Bound the number of
  // these extra bikes without losing any of the mapped bicycles.
  const cargo = [];
  function toss(x, y, z, yaw, hex, vx, vy, vz) {
    const s = { x, y, z, yaw, pitch: 0, lean: 0, kind: 'bicycle', hex, loose: true };
    launch(s, vx, vy, vz);
    loose.slots.push(s);
    cargo.push(s);
    flying.add(s);
    if (cargo.length > 16) {
      const old = cargo.shift();
      loose.slots.splice(loose.slots.indexOf(old), 1);
      flying.delete(old);
      taken.delete(old);
    }
    if (!near.includes(loose)) near.push(loose);
    return s;
  }

  // Pull the front wheel free and turn out of a dock. A bike locked
  // beside a U sits too close to it to pedal, so centre it in the gap.
  const runs = [2, 1.5, .8], sideSteps = [.4, -.4, .76, -.76];
  function mount(s, clear, out) {
    let { x, z, yaw } = s;
    if (!s.rest && s.dock != null) {
      yaw += Math.PI;
      x += .27 * Math.sin(yaw); z += .27 * Math.cos(yaw);
    } else if (!s.rest && s.side) {
      const step = (STAND_GAP / 2 - .24) * Math.sign(s.lean);
      x += step * Math.cos(yaw); z -= step * Math.sin(yaw);
    }
    if (clear && clear(x, z, yaw, s.kind, 0)) {
      // Face away from a wall if the frame fits but there's no
      // room to roll forward. Test the swept path, not just its end.
      for (const d of runs) {
        if (clear(x, z, yaw, s.kind, d)) break;
        if (clear(x, z, yaw, s.kind, -d)) { yaw += Math.PI; break; }
      }
    } else if (clear) {
      // A bicycle may have come to rest against a post or a vehicle.
      let found = false;
      for (const d of sideSteps) {
        const u = x + Math.cos(yaw) * d, v = z - Math.sin(yaw) * d;
        if (clear(u, v, yaw, s.kind, 0)) { x = u; z = v; found = true; break; }
      }
      if (!found) return null;
    }
    const at = out ?? {};
    at.x = x; at.z = z; at.yaw = yaw;
    return at;
  }

  function nearest(x, z, reach, facing = () => 1, clear, out) {
    let best = null, score = Infinity;
    for (const s of shownSlots) {
      if (s.fly || taken.has(s)) continue;
      const d = Math.hypot(s.x - x, s.z - z);
      if (d >= reach) continue;
      const sc = (d / reach) * facing(s.x, s.z);
      if (!(sc < score)) continue;
      const at = mount(s, clear, out);
      if (!at) continue;
      score = sc;
      best = at; best.slot = s; best.d = d;
    }
    return best;
  }

  // borrow it: gone from its stand, and its look for the player's ride
  function take(slot) {
    slot.release?.();
    taken.add(slot);
    tookAt = { x: slot.x, z: slot.z };
    draw();
    return { kind: slot.kind, hex: slot.hex, style: 0 };
  }

  // A parked swap or the player's own saved bike can still be
  // standing in the bay next time. Keep its lock empty on load.
  function reserve(kind, x, z, active = false) {
    if (kind !== 'bicycle' && kind !== 'ebike') return;
    let closest = null, best = .46;
    for (const r of racks) {
      if (Math.abs(x - r.x) > 8 || Math.abs(z - r.z) > 8) continue;
      for (const s of r.slots) {
        if (s.kind !== kind || s.loose) continue;
        const d = Math.hypot(x - s.x, z - s.z);
        if (d < best) { best = d; closest = s; }
      }
    }
    if (!closest) return;
    closest.release?.();
    taken.add(closest);
    if (active) tookAt = { x, z };
    regather = 0;
  }

  log(`[bike racks] ${racks.length - stations.length} racks of ${si} stands, ${stations.length} e-bike stations by the Diag`);
  const api = { update, nearest, take, toss, reserve, dockLift, obstacles, count: racks.length, spots: racks };
  return api;
}

async function loadBikeRacks() {
  try {
    return JSON.parse(new TextDecoder().decode(await asset('data/bike-racks.json')));
  } catch (error) { log(`[bike racks] no rack data: ${error}`); }
  return null;
}

function buildBikeRacks(group, { data, colliders = [], trees, paved } = {}) {
  return createBikeRacks(group, data, colliders, trees, paved);
}

export { buildBikeRacks, loadBikeRacks };
