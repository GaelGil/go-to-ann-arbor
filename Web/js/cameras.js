import * as THREE from 'three/webgpu';
import { driverView } from './cockpit-layout.js';
import { transferView } from './door-transfer.js';
import { coachView } from './bus-layout.js';
import { TIER, XBOX } from './device-tier.js';
import { footbridgeTop, groundHeight, riverbedHeight, stadiumGround, waterLevel, riverDepth } from './terrain.js';
import { hot, log } from '../lamp-game.js';
import { polygonContains } from './building-collision.js';

// Lamp: the camera systems made, kept through a change of this file (lamp-game.js, "Changes while it's played"), so a
// changed preset is put on the camera in use at once (the end of this file).
const live = hot(import.meta);
const systems = (live.data.systems ??= new Set());

// Under a street or railway bridge's deck: the ground's height there is the deck's (terrain.js groundHeight), which a
// camera following someone well below it (more than UNDER_DECK, on the water or the river's bed) mustn't stand on; it
// stays DECK_DEPTH under the deck's top, below its girders
const UNDER_DECK = 1.5, DECK_DEPTH = 1.3;
const floorUnder = (x, z, y) => {
  const g = groundHeight(x, z);
  return g > y + UNDER_DECK ? Math.min(g, riverbedHeight(x, z)) : g;
};

// Lamp: scenic views placed at street level, which stand on the ground where they are
const clamp01 = (t) => Math.max(0, Math.min(1, t));
const angleDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

// The jump camera that rides along with a car or motorbike in the air (CameraSystem.updateJumpCam). `u` is how far
// through the flight it is, 0 at the cut and 1 on landing. The angle off the tail eases from a rear three-quarter
// (35°) out toward the side by the top of the arc and comes all the way behind in time to see the landing ahead.
// It sits a little above the car at the start, lags a metre below it through the climb so the car
// rises over the skyline, and comes up again to show the ground it lands on, never under 0.8 m above the ground or
// water there. `r` is how far out, `lift` how much higher to stay clear of something.
const DEG = Math.PI / 180;
const ORBIT_START = 35 * DEG;
// how far out and how much higher to try, in turn, when something hides the car (as a fraction of the full radius)
const ORBIT_TRIES = [1, 0, .82, 0, 1, 1.5, .64, 0, .64, 1.5];
const ORBIT_AT = new THREE.Vector3();
const ease = (t) => t * t * (3 - 2 * t);
// Accelerate over the first quarter and brake over the last. With
// more ground to cover on the way back this keeps the peak speed down.
const sweep = t => t < .25 ? t * t / .375 : t > .75 ? 1 - (1 - t) ** 2 / .375 : (t - .125) / .75;
function jumpOrbit(o, side, u, px, py, pz, r, lift, out) {
  const up = u < o.apex;
  const f = up ? ease(u / o.apex) : sweep(Math.min(1, (u - o.apex) / (o.behind - o.apex)));
  const angle = up ? ORBIT_START + (o.peak - ORBIT_START) * f : o.peak * (1 - f);
  const back = Math.cos(angle) * r, across = Math.sin(angle) * r * side;
  const x = px - o.fx * back + o.sx * across, z = pz - o.fz * back + o.sz * across;
  const rise = up ? .8 - 1.8 * f : -1 + 3.1 * f;
  return out.set(x, Math.max(py + rise + lift, o.above(x, z) + .8), z);
}
// clear for the camera: not in a building, a tree or the ground, with nothing between it and the car
function orbitClear(o, x, y, z, px, py, pz) {
  return !o.hides(x, y, z) && !o.solidAt?.(x, y, z) && o.sees(x, y, z, px, py + .6, pz);
}

// The follow views' feel of speed and of a hit (CameraSystem.feel): the view widens with speed, up to this many degrees
// (less on the Xbox, whose drawing budget a wider view strains); a hit shakes it briefly, a fast car hums it faintly
// and it leans a touch into a bend. The shake, hum and lean are left out for a player who asks their system for
// reduced motion
const SPEED_FOV = XBOX ? 5 : 10, NOS_FOV = XBOX ? 2 : 4;
const reducedMotion = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;

const STREET_VIEWS = new Set(['diag', 'mainStreet', 'stateLiberty', 'burtonTower', 'burtonTop', 'bigHouse', 'arbRiver']);

// Chase, cockpit, fixed-location and aerial cameras, with mouse/touch orbit and zoom.

const CAMERA_PRESETS = [
  { id: 'chase',       name: '3rd-Person Chase',         category: 'follow', fov: 56 },
  { id: 'pov',         name: 'First-Person / Cockpit',   category: 'follow', fov: 68 },
  { id: 'diag', name: 'The Diag',       category: 'scenic', fov: 52 },
  { id: 'mainStreet',    name: 'Main Street',   category: 'scenic', fov: 48 },
  { id: 'stateLiberty', name: 'State & Liberty',  category: 'scenic', fov: 58 },
  { id: 'burtonTower', name: 'Burton Tower & Ingalls Mall', category: 'scenic', fov: 50 },
  { id: 'burtonTop', name: 'Atop Burton Tower',   category: 'scenic', fov: 52 },
  { id: 'bigHouse',  name: 'The Big House',       category: 'scenic', fov: 52 },
  { id: 'arbRiver',  name: 'Arb & Huron River',     category: 'scenic', fov: 46 },
  { id: 'drone',       name: 'Auto-Director Aerial',     category: 'scenic', fov: 50 }
];

// Leave the landmarks and the drone in the camera menu. Cycling from
// a fixed view returns to the player in either direction.
const FOLLOW_CAMERAS = CAMERA_PRESETS.filter(p => p.category === 'follow').map(p => p.id);
function nextFollowCamera(id, step = 1) {
  const i = FOLLOW_CAMERAS.indexOf(id);
  const n = FOLLOW_CAMERAS.length;
  return i < 0 ? 'chase' : FOLLOW_CAMERAS[(i + step + n) % n];
}

class CameraSystem {
  static makeCamera() {
    return new THREE.PerspectiveCamera(
      56,
      window.innerWidth / window.innerHeight,
      0.35,
      TIER.far || 60000 // at 1:1 the countryside runs out ~20-40 km to the fogged horizon (reversed float depth keeps
      // precision); on the Xbox only as far as the haze at street level hides (device-tier.js)
    );
  }

  // Lamp: the game's code ran again and this system goes with that run; the camera it drove is kept (main.js).
  release() { systems.delete(this); }

  constructor(domElement, controllerManager, camera = CameraSystem.makeCamera()) {
    systems.add(this);
    this.domElement = domElement;
    this.controllerManager = controllerManager;

    this.camera = camera;

    this.activePresetId = 'chase';
    this.orbitYawOffset = 0.0;
    this.orbitPitchOffset = 0.09;
    this.zoomMultiplier = 1.0;
    this.isDragging = false;
    this.userOrbitTimer = 0;

    this.currentPos = new THREE.Vector3(0, 10, 380);
    this.currentLookAt = new THREE.Vector3(0, 8, 440);
    this.initialized = false;

    // The chase camera is smoothed relative to the followed entity, see update()
    this.followEntity = null;
    this.followOffset = new THREE.Vector3();
    this.followLookOffset = new THREE.Vector3();
    this.followBaseY = 0;
    this.smoothedSpeed = 0;
    this._desiredPos = new THREE.Vector3();
    this._desiredLook = new THREE.Vector3();
    this.seat = { pivot: null, forward: 0, side: 0, height: 0 };

    this.bindPointerControls();
  }

  bindPointerControls() {
    const canvas = this.domElement;
    const pointers = new Map();
    canvas.style.touchAction = 'none';

    canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || pointers.size >= 2) return;
      // Only two touch pointers may share a gesture; mouse and pen drags stay independent.
      if (pointers.size && (e.pointerType !== 'touch' || pointers.values().next().value.type !== 'touch')) return;
      e.preventDefault();
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, type: e.pointerType });
      canvas.setPointerCapture(e.pointerId);
      this.isDragging = true;
      this.userOrbitTimer = 4.0;
    });

    canvas.addEventListener('pointermove', (e) => {
      const pointer = pointers.get(e.pointerId);
      if (!pointer) return;
      e.preventDefault();
      const dx = e.clientX - pointer.x;
      const dy = e.clientY - pointer.y;
      const pair = pointers.size === 2 ? [...pointers.values()] : null;
      const previousDistance = pair ? Math.hypot(pair[0].x - pair[1].x, pair[0].y - pair[1].y) : 0;
      pointer.x = e.clientX;
      pointer.y = e.clientY;

      if (pair) {
        const distance = Math.hypot(pair[0].x - pair[1].x, pair[0].y - pair[1].y);
        if (previousDistance > 1 && distance > 1) {
          this.zoomMultiplier = Math.max(0.45, Math.min(2.4, this.zoomMultiplier * previousDistance / distance));
        }
      } else {
        this.orbitYawOffset -= dx * 0.0065;
        this.orbitPitchOffset = Math.max(-0.32, Math.min(0.68, this.orbitPitchOffset + dy * 0.005));
      }
      this.userOrbitTimer = 4.0;
    });

    const releasePointer = (id) => {
      if (!pointers.delete(id)) return;
      this.isDragging = pointers.size > 0;
      if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
    };
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      canvas.addEventListener(type, (e) => releasePointer(e.pointerId));
    }
    const clearPointers = () => {
      for (const id of pointers.keys()) releasePointer(id);
    };
    this._clearPointers = clearPointers;
    window.addEventListener('blur', clearPointers);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) clearPointers();
    });

    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.zoomMultiplier = Math.max(0.45, Math.min(2.4, this.zoomMultiplier + e.deltaY * 0.001));
    }, { passive: false });
  }

  setCameraPreset(presetId, snapImmediately = false) {
    // Older saves can still refer to the retired shoulder view.
    const preset = CAMERA_PRESETS.find((p) => p.id === presetId) || CAMERA_PRESETS[0];
    if (this.jumpCam && this.activePresetId !== preset.id) this.jumpCam = null;
    this.activePresetId = preset.id;
    this.setFov(preset.fov);
    if (snapImmediately) {
      this.initialized = false;
    }
  }

  applyGamepadInput(lookX, lookY, zoom, dt) {
    if (!(dt > 0) || !Number.isFinite(dt)) return;
    if (this.activePresetId !== 'chase' && this.activePresetId !== 'pov') return;
    // POV uses the orbit angles, but only chase renders a zoomed camera distance.
    if (this.activePresetId !== 'chase') zoom = 0;
    if (!lookX && !lookY && !zoom) return;
    this.orbitYawOffset -= lookX * 2.0 * dt;
    this.orbitPitchOffset = Math.max(-0.32, Math.min(0.68, this.orbitPitchOffset + lookY * 1.25 * dt));
    this.zoomMultiplier = Math.max(0.45, Math.min(2.4, this.zoomMultiplier + zoom * 0.9 * dt));
    this.userOrbitTimer = 4.0;
  }

  resetOrbit() {
    this.orbitYawOffset = 0;
    this.riseYaw = 0;
    this.orbitPitchOffset = 0.09;
    this.zoomMultiplier = 1;
    this.userOrbitTimer = 0;
    this.lookUp = 0;
  }

  resetForTeleport() {
    this._pickup = null;
    // Arrive with a fresh chase view, without carrying a previous drive or gesture into the destination.
    this._clearPointers();
    this.isDragging = false;
    this.resetOrbit();
    this.smoothedSpeed = 0;
    this.followEntity = null;
    this.followOffset.set(0, 0, 0);
    this.followLookOffset.set(0, 0, 0);
    this.followBaseY = 0;
    // a landmark flyover or a jump camera ends here too, or it keeps watching the old place (main.js puts the
    // champion card away once the player is well clear of the tree)
    this.flyover = null;
    this.jumpCam = null;
    this.swingCam = null;
    this._jumpLooked = false;
    this.setCameraPreset('chase', true);
  }

  // A real jump in the car cuts to a camera set down low beside where it will come down, which turns to follow it
  // through the air and holds a moment after it lands. Return to the selected view, gliding back in chase or
  // cutting straight to the driver's seat in first person. Ignore curbs and bumps. The same for the player
  // flung hard off a bike or a motorbike, or out of a moving car: a big wipeout, followed by the body until it settles.
  updateJumpCam(entity, dt) {
    const followView = FOLLOW_CAMERAS.includes(this.activePresetId);
    let jc = this.jumpCam;
    const rag = entity.type === 'person' && entity.fallen && entity.rig?.ragdolling ? entity.rig.rag : null;
    // Hitting a wall mid-trick hands control from the bike to its fallen
    // rider. Keep the same shot through impact instead of cutting to an
    // upright pedestrian view while the rider is still in the air.
    if (jc && followView && jc.entity.bike && rag && entity.fallen.launch && rag.time < .2) {
      const launch = entity.fallen.launch;
      launch.looked = true;
      jc = this.jumpCam = { entity, pos: jc.pos, after: 0, flight: Math.max(.1, launch.vy / 4.9) };
    }
    if (jc && (entity !== jc.entity || !followView)) return this.endJumpCam(), false;
    // where to watch: the car, or the thrown body's pelvis (the player's own position stays on the ground meanwhile)
    const at = (out) => (rag ? out.set(rag.p[0], rag.p[1] - 0.4, rag.p[2]) : out.copy(entity.position));
    // a jump that touched down and took off again on a flight too short for a new cut: its numbers once it settles
    const carry = this._jumpCarry;
    if (!jc && carry) {
      if (entity.airborne) {
        const q = entity.position;
        carry.high = Math.max(carry.high, q.y - groundHeight(q.x, q.z));
        carry.air = entity.flightTime || 0;
        carry.still = 0;
      } else if ((carry.still = (carry.still || 0) + dt) > 0.5) {
        this._jumpCarry = null;
        const q = entity.position, air = carry.done + (carry.air || 0);
        const ft = Math.hypot(q.x - carry.x0, q.z - carry.z0) * 3.281;
        this.onJumpStats?.({ air, distanceFt: ft, heightFt: carry.high * 3.281 });
        log(`[jump cam] landed: ${air.toFixed(1)} s in the air, ${Math.round(ft)} ft, ${Math.round(carry.high * 3.281)} ft up`);
      }
    }
    if (!jc) {
      const launch = rag && entity.fallen.launch;
      if (!launch && ((entity.type !== 'car' && !entity.sled) || !entity.airborne)) { this._jumpLooked = false; return false; }
      // A first-person 360 would whip the camera through a full turn in
      // under a second. Use the existing side shot just for the trick.
      const trick = this.activePresetId === 'pov' && (entity.bmx?.spinning || entity.bmx?.banked);
      if (launch ? launch.looked || rag.time > 0.2 : this._jumpLooked || (!trick && (entity.flightTime || 0) < (entity.sled ? .12 : .3))) return false;
      if (!followView) return false;
      // Hold a steep launch through the lip, with the player still in the chase view or cockpit.
      if (!launch && !trick && entity.type === 'car' && entity.vy > 15 && entity.flightTime < .72) return false;
      if (launch) launch.looked = true; else this._jumpLooked = true;
      // the ground a car lands on there (the stadium's stands and field included)
      const surface = (x, z) => this.controllerManager.getGroundHeight?.(x, z, 'car') ?? groundHeight(x, z);
      const p = at(this._jumpAt || (this._jumpAt = new THREE.Vector3()));
      let vx, vy, vz;
      if (launch) ({ vx, vy, vz } = launch);
      else {
        const sn = Math.sin(entity.heading), cs = Math.cos(entity.heading);
        vy = entity.vy || 0;
        vx = sn * entity.speed + (entity.sled ? 0 : entity.vx || 0);
        vz = cs * entity.speed + (entity.sled ? 0 : entity.vz || 0);
      }
      const h = Math.max(0, p.y - surface(p.x, p.z));
      let tLeft = (vy + Math.sqrt(vy * vy + 19.6 * h)) / 9.8;
      // Lamp: where the arc really comes down, the ground ahead followed along it (the stadium's stands rising ahead of
      // a car that left the field land it in a moment, not where flat ground would), so a hop up a slope isn't taken
      // for a flight and the camera is set beside the one there is
      if (!launch) {
        for (let t = 0.05; t < tLeft; t += 0.05) {
          if (p.y + vy * t - 4.9 * t * t <= surface(p.x + vx * t, p.z + vz * t)) { tLeft = t; break; }
        }
      }
      // only the big ones: well over a second still to fly, or a body flung fast and far (it tumbles on past where it
      // first comes down, so the camera's mark is a little farther along)
      const hv = Math.hypot(vx, vz);
      // (a sled off a bank: smaller and slower than a car's, but worth the same shot)
      if (!trick && (launch ? hv < 9 || hv * tLeft < 6 : entity.sled ? tLeft < .45 || hv < 5 : tLeft < 1.1 || hv < 8)) return false;
      // A thrown rider strikes the first facade in their path. A
      // ballistic prediction past it can put the whole shot on the
      // far side of the building, with an empty wall in view.
      let wall = Infinity;
      if (launch && this.controllerManager.solidAt) {
        for (let d = .25; d <= hv * (tLeft + .35); d += .5) {
          const t = d / hv;
          if (this.controllerManager.solidAt(p.x + vx * t, p.y + .4 + Math.max(0, vy * t - 4.9 * t * t), p.z + vz * t)) {
            wall = Math.max(0, d - .75) / hv;
            break;
          }
        }
      }
      const reach = launch ? Math.min(wall - 2 / hv, tLeft * .75 + .35) : tLeft * .62;
      // beside the arc, a little past its middle, on whichever side has open ground
      const ax = p.x + vx * reach, az = p.z + vz * reach;
      const sx = hv > .01 ? vz / hv : Math.cos(entity.heading);
      const sz = hv > .01 ? -vx / hv : -Math.sin(entity.heading);
      // Looking up at a high take-off from the bottom of a hill puts
      // the skyline right across the car. Keep the camera level with the arc.
      const driveBy = !launch && !trick && entity.type === 'car';
      // A longer shot needs enough standoff for the pan, then a narrower
      // field of view so the car still reads clearly against the skyline.
      const highArc = driveBy ? Math.max(0, Math.min(1, (hv * tLeft - 105) / 100)) : 0;
      const side = trick ? 4.1 + hv * .15 : wall < Infinity ? 5.4
        : launch ? Math.min(11, 6 + hv * .2) : Math.min(16, 8 + hv * .25) + 10 * highArc;
      // never below the arc's lower end (the take-off or where it lands), so a bowl or a dip doesn't hide it
      const end = Math.min(tLeft, wall);
      const landY = surface(p.x + vx * end, p.z + vz * end);
      // and over the river, above its water (the ground there is its bed), so the car is seen going in, not landing
      // on what looks like dry ground under the surface
      const above = (x, z) => (riverDepth(x, z) > 0 ? Math.max(surface(x, z), waterLevel(x, z) ?? -Infinity) : surface(x, z));
      const baseline = Math.min(p.y, Math.max(landY, above(p.x + vx * end, p.z + vz * end))) + 1.4;
      const apexY = p.y + Math.max(0, vy) ** 2 / 19.6;
      const floorY = baseline + Math.max(0, apexY - baseline) * highArc;
      // Where it can see the flight from: either side, near or a little farther back, and low (the best look) or up to
      // 14 m higher and farther out. Each is tried for what hides the car from it at the take-off's end of the view, the
      // top of the arc and where it comes down: a building (or the camera inside one), a tree's crown or trunk, a pole
      // or sign, or a rise of the ground. The lowest that sees all three, or failing that the one that sees the most
      const at3 = (t) => {
        const s = Math.max(0, Math.min(wall, t));
        const x = p.x + vx * s, z = p.z + vz * s;
        return [x, Math.max(p.y + vy * t - 4.9 * t * t, surface(x, z)) + .6, z];
      };
      const marks = [at3(driveBy ? 0 : Math.min(.15, tLeft * .2)),
        at3(Math.min(tLeft, Math.max(0, vy / 9.8))), at3(reach), at3(tLeft)];
      // The broad query around a long jump can include whole blocks.
      // A sightline stays above the lower endpoint and inside the strip
      // from the flight path to the farthest camera (1.56 times side).
      const low = Math.min(floorY, ...marks.map(m => m[1]));
      const near = this.controllerManager.nearColliders(ax, az, side * 2.2 + hv * end * .6).filter(k => {
        if (k.knock?.down) return false;
        const t = k.knock?.kind === 'tree' ? k.knock : null;
        if ((t ? t.g + (t.height || 8) : k.maxY) < low) return false;
        const dx = (t ? t.x : (k.minX + k.maxX) / 2) - ax, dz = (t ? t.z : (k.minZ + k.maxZ) / 2) - az;
        const radius = t ? Math.max(1.5, (t.height || 8) * .26)
          : (Math.abs(sx) * (k.maxX - k.minX) + Math.abs(sz) * (k.maxZ - k.minZ)) / 2;
        return Math.abs(dx * sx + dz * sz) <= side * 1.56 + radius;
      });
      const hides = (x, y, z) => {
        if (y < surface(x, z) + 0.15) return true;
        for (const k of near) {
          const tree = k.knock?.kind === 'tree' ? k.knock : null;
          if (tree) {
            // its crown (a column round the trunk from a third of the way up) and its trunk
            const g = tree.g, height = tree.height || 8;
            if (y >= g + height) continue;
            const r = y > g + height * .3 ? Math.max(1.4, height * .26) : Math.max(.35, tree.trunk || 0);
            if ((x - tree.x) ** 2 + (z - tree.z) ** 2 < r * r) return true;
            continue;
          }
          if (x < k.minX || x > k.maxX || z < k.minZ || z > k.maxZ || y > k.maxY || y < (k.minY ?? -Infinity)) continue;
          if (k.polygon && !polygonContains(k.polygon, x, z)) continue;
          return true;
        }
        return false;
      };
      const sees = (x, y, z, mx, my, mz) => {
        const dx = mx - x, dy = my - y, dz = mz - z, len = Math.hypot(dx, dy, dz), n = Math.ceil(len / 0.8);
        // (not the last metre or so round the car itself)
        for (let i = 1; i < n; i++) {
          const f = i / n;
          if (len * (1 - f) < 1.5) break;
          if (hides(x + dx * f, y + dy * f, z + dz * f)) return false;
        }
        return true;
      };
      // A tree can pass right across a fast car between two clear frames.
      // Project each trunk onto the path from this camera, and check the
      // height where the view sweeps through it. Include the rollout.
      const treeInPan = (x, y, z) => {
        const width = (p.x - x) * sx + (p.z - z) * sz;
        const along = (p.z - z) * sx - (p.x - x) * sz;
        for (const k of near) {
          const tree = k.knock;
          if (tree?.kind !== 'tree') continue;
          const dx = tree.x - x, dz = tree.z - z;
          // f = 0 at the lens, 1 on the line of flight.
          const f = (dx * sx + dz * sz) / width;
          if (f <= 0 || f >= 1) continue;
          const t = ((dz * sx - dx * sz) / f - along) / hv;
          if (t < -.08 || t > tLeft + .7) continue;
          const h = t < tLeft ? p.y + vy * t - 4.9 * t * t : landY;
          const sight = y + (h + .6 - y) * f;
          if (sight > tree.g - .2 && sight < tree.g + (tree.height || 8)) return true;
        }
        return false;
      };
      let best = null;
      const weights = [1, 2, 1.5, 2]; // favour the apex and the landing
      // On tree-lined streets try just inside the trees before climbing higher.
      // A bike and its rider read better from the nearer position.
      const ride = driveBy && entity.dogPassenger?.out > .62;
      const nearBike = driveBy && entity.bike && hv <= 43;
      search: for (const lift of nearBike ? [1.2, 0, 4, 8, 14] : [0, 1.2, 4, 8, 14]) {
        const close = lift === 1.2;
        if (close && (!driveBy || hv > 43)) continue;
        const out = close ? .63 : 1 + lift * .04;
        for (const back of [0, -.3, .35]) {
          for (const s of ride ? [-1, 1] : [1, -1]) {
            const x = ax + sx * side * out * s + sz * side * back, z = az + sz * side * out * s - sx * side * back;
            const y = Math.max(above(x, z) + 1.1, floorY) + lift;
            if (hides(x, y, z)) continue;
            let missed = 0;
            for (let i = 0; i < marks.length; i++) {
              if (!sees(x, y, z, marks[i][0], marks[i][1], marks[i][2])) missed += weights[i];
              if (best && missed * 10 >= best.n) break;
            }
            if (driveBy && treeInPan(x, y, z)) missed += 1;
            const n = missed * 10 + lift * 0.35 + Math.abs(back) * 0.5;
            if (!best || n < best.n) best = { x, y, z, n, missed, lift, close };
            if (missed === 0) break search;
          }
        }
      }
      if (launch && (!best || best.missed >= 6.5)) return false;
      best ??= { x: ax + sx * side, y: floorY + 8, z: az + sz * side, missed: -1, lift: 8 };
      const cx = best.x, cz = best.z, camY = best.y;
      jc = this.jumpCam = { entity, after: 0, pos: new THREE.Vector3(cx, camY, cz),
        flight: launch ? tLeft : 0, trick, close: best.close || highArc > .6 };
      // Lamp: for the jump's numbers once it lands (a car's: airtime, how far, how high): where it left the ground, back
      // along its flight so far, and the highest it gets over the ground under it
      if (!launch && !trick) {
        const ft = entity.flightTime || 0;
        // (a jump that touched down a moment and took off again carries on as one: its take-off, airtime and height)
        const carry = this._jumpCarry;
        this._jumpCarry = null;
        jc.stats = carry ? { ...carry, air: 0, surface } : { x0: p.x - vx * ft, z0: p.z - vz * ft, high: h, done: 0, surface };
      }
      this.currentPos.copy(jc.pos);
      this.currentLookAt.set(p.x, p.y + 0.6, p.z);
      jc.wideFov = (nearBike ? 35 : 40) - 16 * highArc;
      // A car or motorbike off a real jump gets a camera that rides along with it instead, sweeping slowly from behind
      // one rear corner out to nearly side-on over the top and back toward the rear for the landing (jumpOrbit). The
      // stationary shot just chosen stays as the fallback if buildings or trees close in on the moving one.
      let orbit = null;
      if (driveBy && hv > .01) {
        const t0 = entity.flightTime || 0;
        orbit = {
          t0, tLeft, u: 0, side: 1, blocked: 0, lift: 0,
          fx: vx / hv, fz: vz / hv, sx, sz,
          // Leave time for the longer return sweep. On a short hop
          // shorten the arc so it never has to whip around the car.
          apex: Math.max(.25, Math.min(.42, vy / 9.8 / tLeft)),
          behind: 1 - Math.min(.10, .34 / tLeft),
          peak: Math.min(80 + 15 * highArc, 48 * tLeft) * DEG,
          R: entity.bike ? Math.min(8, 6 + hv * .035 + highArc) : Math.min(10.5, 7.5 + hv * .045 + 1.5 * highArc),
          hides, sees, above, solidAt: this.controllerManager.solidAt?.bind(this.controllerManager)
        };
        orbit.r = orbit.R;
        // the side with the clearer path for the whole flight; with a dog leaning out of the passenger window, that
        // side when it's clear, so the dog is seen in profile from a few metres off
        const misses = (side) => {
          let m = 0;
          for (let i = 0; i <= 8; i++) {
            const t = tLeft * i / 8;
            const x = p.x + vx * t, y = p.y + vy * t - 4.9 * t * t, z = p.z + vz * t;
            const c = jumpOrbit(orbit, side, i / 8, x, y, z, orbit.R, 0, ORBIT_AT);
            if (!orbitClear(orbit, c.x, c.y, c.z, x, y, z)) m++;
          }
          return m;
        };
        const first = entity.dogPassenger?.out > .4 ? -1 : 1;
        const a = misses(first), b = a ? misses(-first) : 9;
        orbit.side = b < a ? -first : first;
        if (Math.min(a, b) > 4) orbit = null;
      }
      if (orbit) {
        jc.orbit = orbit;
        jc.panClose = jc.close;
        jc.close = true;
        jumpOrbit(orbit, orbit.side, 0, p.x, p.y, p.z, orbit.r, 0, this.currentPos);
        this.setFov(45 - 3 * highArc);
        log(`[jump cam] circling slowly on the ${orbit.side > 0 ? 'left' : 'right'} for about ${tLeft.toFixed(1)} s in the air`);
      } else {
        this.setFov(jc.wideFov);
        log((launch ? `[jump cam] cut to the side of a wipeout at ${Math.round(hv * 2.237)} mph` : `[jump cam] cut to the side for about ${tLeft.toFixed(1)} s in the air`) + `, ${best.lift} m up${best.missed ? ' (partly hidden)' : ''}`);
      }
    }
    // a body is down once it lies still (or has tumbled a good while), a car once it lands
    const s = jc.stats;
    if (s && entity.airborne) {
      const q = entity.position;
      // off the ground again after touching down: the same jump carries on; if it's heading well away from the camera,
      // cut to a new spot beside this flight (keeping the jump's numbers)
      if (s.down) {
        s.done += s.air || 0;
        s.air = 0;
        s.down = false;
        jc.after = 0;
        const sp = Math.hypot(entity.speed || 0, entity.vy || 0);
        if (q.distanceTo(jc.pos) > 25 || sp > 15) {
          this._jumpCarry = { x0: s.x0, z0: s.z0, high: s.high, done: s.done };
          this.endJumpCam();
          this._jumpLooked = false;
          return false;
        }
      }
      s.high = Math.max(s.high, q.y - s.surface(q.x, q.z));
      s.air = entity.flightTime || 0;
    }
    if (jc.flight ? !rag || rag.still > 0.25 || rag.time > jc.flight + 2.5 : !entity.airborne) {
      if (s) s.down = true;
      jc.after += dt;
      // settled (half a second down, not a bounce on the way): the numbers, once (main.js shows them: onJumpStats)
      if (s && !s.told && jc.after > 0.5) {
        s.told = true;
        const q = entity.position, air = s.done + (s.air || 0);
        const ft = Math.hypot(q.x - s.x0, q.z - s.z0) * 3.281;
        this.onJumpStats?.({ air, distanceFt: ft, heightFt: s.high * 3.281, sled: !!entity.sled });
        log(`[jump cam] landed: ${air.toFixed(1)} s in the air, ${Math.round(ft)} ft, ${Math.round(s.high * 3.281)} ft up`);
      }
    }
    // Lamp: a police cruiser chasing them that follows them off it (main.js gives the chasing cruisers: pursuers) is
    // kept in the shot too: the nearest one coming after them or in the air behind them, and the shot held until it's
    // down as well (a couple of seconds at most past the car's own landing)
    const p = at(this._jumpAt);
    let cop = null;
    if (!jc.flight && !jc.trick) {
      let best = Infinity;
      for (const u of this.pursuers?.() ?? []) {
        const d = Math.hypot(u.x - p.x, u.z - p.z);
        if (d < best && d < (u.airborne ? 90 : 55)) { best = d; cop = u; }
      }
      if (cop?.airborne) jc.copFlew = true;
      // (counted from its touchdown: held 0.6 s after it's down, not while it drives on near them)
      if (cop?.airborne) jc.copSeen = 0; else jc.copSeen = (jc.copSeen ?? 0) + dt;
    }
    const copHolds = cop && jc.copFlew && (cop.airborne || jc.copSeen < 0.6) && jc.after < 3;
    if (jc.after > (jc.trick ? .16 : jc.stats ? 1.0 : 0.8) && !copHolds) return this.endJumpCam(), false;
    // The camera riding along: progress through the flight sets the angle off the tail, held at the landing's angle
    // once down. Pull in or rise a little, eased, when something closes in on it or its view of the car; with no way
    // clear for a moment, or a cruiser following them off the jump, glide over to the stationary shot instead.
    const o = jc.orbit;
    if (o && cop?.airborne) this.leaveOrbit(jc, 'a cruiser follows them off it');
    else if (o) {
      // A roof or rise can end the jump early. Finish at a bounded
      // pace over the hold, keeping the same easing into the tail view.
      o.u = entity.airborne ? Math.max(o.u, Math.min(1, ((entity.flightTime || 0) - o.t0) / o.tLeft))
        : Math.min(1, o.u + dt * (o.behind - o.apex) / .95);
      let want = -1, wantLift = 0;
      for (let i = 0; i < ORBIT_TRIES.length; i += 2) {
        const r = Math.max(5.4, o.R * ORBIT_TRIES[i]), lift = ORBIT_TRIES[i + 1];
        const c = jumpOrbit(o, o.side, o.u, p.x, p.y, p.z, r, lift, ORBIT_AT);
        if (orbitClear(o, c.x, c.y, c.z, p.x, p.y, p.z)) { want = r; wantLift = lift; break; }
      }
      if (want < 0 && (o.blocked += dt) > .2) this.leaveOrbit(jc, 'its view closed in');
      else {
        if (want > 0) o.blocked = 0;
        const k = 1 - Math.exp(-dt * 3);
        if (want > 0) { o.r += (want - o.r) * k; o.lift += (wantLift - o.lift) * k; }
        jumpOrbit(o, o.side, o.u, p.x, p.y, p.z, o.r, o.lift, this.currentPos);
        this.currentLookAt.set(p.x, p.y + 0.6, p.z);
        // the leaves and branches between it and the car fade away, as for the follow views
        this.camera.userData.sightLine = this.currentLookAt;
        this.camera.position.copy(this.currentPos);
        this.camera.lookAt(this.currentLookAt);
        return true;
      }
    }
    // Stationary camera pans with the car. For an airborne cruiser,
    // aim between the two and open wide enough to hold both.
    if (jc.glide) this.currentPos.lerp(jc.pos, 1 - Math.exp(-dt * 2.5));
    else this.currentPos.copy(jc.pos);
    this._desiredLook.set(p.x, p.y + 0.6, p.z);
    if (cop) {
      const c = jc.pos;
      const ax = p.x - c.x, ay = p.y - c.y, az = p.z - c.z, bx = cop.x - c.x, by = cop.y - c.y, bz = cop.z - c.z;
      const la = Math.hypot(ax, ay, az) || 1, lb = Math.hypot(bx, by, bz) || 1;
      const apart = Math.acos(Math.max(-1, Math.min(1, (ax * bx + ay * by + az * bz) / (la * lb)))) * 180 / Math.PI;
      if (apart < 70) {
        const w = 0.38;
        this._desiredLook.set(p.x * (1 - w) + cop.x * w, (p.y * (1 - w) + cop.y * w) + 0.6, p.z * (1 - w) + cop.z * w);
        const fov = Math.min(68, Math.max(40, apart * 1.25 + 14));
        if (Math.abs(fov - this.baseFov) > 0.5) { this.baseFov += (fov - this.baseFov) * (1 - Math.exp(-dt * 4)); this.projectFov(); }
        if (!jc.copLogged && jc.copFlew) { jc.copLogged = true; log('[jump cam] a cruiser follows them off it'); }
      }
    }
    // Follow a little faster on a close pass so the nose stays in frame.
    this.currentLookAt.lerp(this._desiredLook, 1 - Math.exp(-dt * (jc.close ? 16 : 9)));
    this.camera.position.copy(this.currentPos);
    this.camera.lookAt(this.currentLookAt);
    return true;
  }

  // A slow circling flyover around a point (a champion tree, main.js): `height` is how tall it is and `spread` how wide,
  // so the circle is wide enough to see all of it, a little above its middle, looking at it. Swoops in from where the
  // camera is; endFlyover() glides back to the view in use.
  startFlyover(x, z, height, spread) {
    const g = groundHeight(x, z);
    this.flyover = {
      x, z, g, height,
      radius: Math.max(16, spread * 0.85, height * 0.95),
      angle: Math.atan2(this.currentPos.x - x, this.currentPos.z - z),
      t: 0
    };
    log(`[camera] flyover at ${Math.round(x)}, ${Math.round(z)}`);
  }
  endFlyover() {
    if (!this.flyover) return;
    this.flyover = null;
    this.followEntity = null; // the follow view re-anchors from where the flyover left it and glides back
  }
  // A view another part sets while it's on (golf-play.js: down the line, then after the ball): `override(dt, pos,
  // look)` fills where the camera goes and what it looks at and returns how quickly to ease there, or false
  updateOverride(dt) {
    const rate = this.override?.(dt, this._desiredPos, this._desiredLook);
    if (!rate) return false;
    if (this.jumpCam) this.jumpCam = null;
    const k = 1 - Math.exp(-dt * rate);
    this.currentPos.lerp(this._desiredPos, k);
    this.currentLookAt.lerp(this._desiredLook, k);
    this.camera.position.copy(this.currentPos);
    this.camera.lookAt(this.currentLookAt);
    this.followEntity = null; // the follow view re-anchors from here once it's over
    return true;
  }

  updateFlyover(dt) {
    const f = this.flyover;
    if (!f) return false;
    f.t += dt;
    f.angle += dt * 0.22;
    // rises and falls a little as it goes round
    const alt = f.g + f.height * (0.75 + 0.18 * Math.sin(f.t * 0.3)) + 4;
    const r = f.radius * (1 + 0.08 * Math.sin(f.t * 0.17));
    const px = f.x + Math.sin(f.angle) * r, pz = f.z + Math.cos(f.angle) * r;
    this._desiredPos.set(px, Math.max(alt, groundHeight(px, pz) + 3), pz);
    this._desiredLook.set(f.x, f.g + f.height * 0.5, f.z);
    const k = 1 - Math.exp(-dt * (f.t < 2.5 ? 1.6 : 6));
    this.currentPos.lerp(this._desiredPos, k);
    this.currentLookAt.lerp(this._desiredLook, k);
    this.camera.position.copy(this.currentPos);
    this.camera.lookAt(this.currentLookAt);
    return true;
  }

  // Lamp: on a playground swing (controllers.js boardSwing) or sat down anywhere (sitDown: a bench, a cafe chair, a
  // picnic table, the bleachers), from the chase view, the camera eases well back and up behind them, a wide
  // view out over what they face, and looks slowly about it, side to side and a little up and down, as someone taking
  // in the scenery would; the follow view glides back when they're up again
  updateSwingCam(entity, dt) {
    const cm = this.controllerManager, person = entity.type === 'person';
    const sw = person && cm.swings ? entity.swing : null, sit = person && !sw ? entity.sitting : null;
    const followView = this.activePresetId === 'chase';
    let sc = this.swingCam;
    const what = sw ? sw.seat : sit ? sit.seat : null;
    if (!what || !followView) {
      if (sc) { this.swingCam = null; this.followEntity = null; this.setCameraPreset(this.activePresetId); }
      return false;
    }
    // where they are and the way they face
    let ox, oz, fx, fz;
    if (sw) {
      const st = cm.swings.state(sw.seat, this._swingSt || (this._swingSt = { pivot: new THREE.Vector3(), along: new THREE.Vector3(), point: new THREE.Vector3(), vel: new THREE.Vector3() }));
      ox = st.pivot.x; oz = st.pivot.z; fx = st.along.x * sw.side; fz = st.along.z * sw.side;
    } else {
      ox = what.x; oz = what.z; fx = Math.sin(what.yaw); fz = Math.cos(what.yaw);
    }
    if (!sc || sc.what !== what) {
      sc = this.swingCam = { what, t: 0 };
      this.setFov(what.covered ? 61 : 55);
    }
    sc.t += dt;
    if (sit && what.tableView) {
      const { x, z, tx, tz } = what.tableView;
      const k = 1 - Math.exp(-dt * 3.5);
      this._desiredPos.set(x, what.baseY + 1.62, z);
      this._desiredLook.set(tx, what.baseY + 1.06, tz);
      this.currentPos.lerp(this._desiredPos, k);
      this.currentLookAt.lerp(this._desiredLook, k);
      cm.walkIns.keepIndoors(this.currentPos, this.currentLookAt, what, dt);
      this.camera.position.copy(this.currentPos);
      this.camera.lookAt(this.currentLookAt);
      return true;
    }
    // The tall glass windbreaks are deliberately thin, so the usual
    // building test would pass straight through them. Keep the camera
    // in the open aisle, framing the bench and the departure board.
    if (sit && what.covered) {
      const bench = what.box?.obb;
      const x = bench?.cx ?? ox, z = bench?.cz ?? oz;
      const across = .46 + .42 * Math.sin(sc.t * .216 + .38);
      const distance = 3.58 + .065 * Math.sin(sc.t * .38);
      this._desiredPos.set(x + fx * distance + fz * across, what.baseY + 1.39, z + fz * distance - fx * across);
      this._desiredLook.set(x + fz * .32, what.baseY + 1.33, z - fx * .32);
      // Coming from first person or the far side, don't swing through
      // the roof. Ease in from a normal approach across the sidewalk.
      const front = (this.currentPos.x - x) * fx + (this.currentPos.z - z) * fz;
      const ease = front > 1.5 ? 1 - Math.exp(-dt * 4.2) : 1;
      this.currentPos.lerp(this._desiredPos, ease);
      this.currentLookAt.lerp(this._desiredLook, ease);
      this.camera.position.copy(this.currentPos);
      this.camera.lookAt(this.currentLookAt);
      return true;
    }
    // looking about: two slow swings of the head that never quite repeat, and the eyes rising and falling a little
    const a = 0.45 * Math.sin(sc.t * 0.16) + 0.2 * Math.sin(sc.t * 0.41 + 1.3);
    const ca = Math.cos(a), sa = Math.sin(a);
    const dx = fx * ca - fz * sa, dz = fx * sa + fz * ca;
    // (sat inside a shop walked into, more-landmarks.js: from its floor, near, and kept in its rooms below)
    const indoors = sit && what.y != null ? cm.walkIns?.roomAt(ox, what.y, oz)?.room : null;
    const g0 = indoors ? indoors.floor : groundHeight(ox, oz);
    // (the camera swings round behind them less than the view turns, so they stay in the lower middle of it)
    const b2 = a * 0.35, cb = Math.cos(b2), sb = Math.sin(b2);
    const bx = fx * cb - fz * sb, bz = fx * sb + fz * cb;
    // (closer in where a building or a wall stands behind them: sat at a cafe table against a shopfront). How far is
    // clear behind them and before them is found once as they sit, finely enough (every 15 cm, either side of
    // straight back as far as the view swings) that no wall is stepped over
    if (sc.clearBack == null) {
      const clearAlong = (sx, sz) => {
        if (!cm.solidAt || indoors) return 12;
        let most = 12;
        for (const turn of [-0.22, 0, 0.22]) {
          const c = Math.cos(turn), s2 = Math.sin(turn), dx = sx * c - sz * s2, dz = sx * s2 + sz * c;
          for (let t = 0.3; t < most; t += 0.15) {
            if (cm.solidAt(ox + dx * t, g0 + 1.6 + (1.3 * t) / 12, oz + dz * t)) { most = t; break; }
          }
        }
        return most;
      };
      sc.clearBack = clearAlong(-fx, -fz);
      // (their back to a wall, with room before them: the view from the open side, looking back at them)
      sc.facing = !indoors && sc.clearBack < 3.5 ? clearAlong(fx, fz) : 0;
      sc.front = sc.facing > sc.clearBack + 1;
    }
    let back = indoors ? 3.2 : sc.front ? Math.min(5, sc.facing - 0.5) : Math.max(1.2, Math.min(12, sc.clearBack - 0.5));
    sc.back = sc.back == null ? back : sc.back + (back - sc.back) * Math.min(1, dt * 2);
    const side = sc.front ? -1 : 1;
    const cx = ox - bx * sc.back * side, cz = oz - bz * sc.back * side;
    // (low enough, under 3 m, to see out under the park's trees rather than from inside their leaves)
    this._desiredPos.set(cx, Math.max(indoors ? g0 + 1.7 : groundHeight(cx, cz) + 1.7, g0 + 1.6 + 1.3 * sc.back / 12), cz);
    if (sc.front) this._desiredLook.set(ox - dz * a * 0.6, g0 + 1.0, oz + dx * a * 0.6);
    else this._desiredLook.set(ox + dx * 30, g0 + (indoors ? 1.2 : 2.2) + 1.3 * Math.sin(sc.t * 0.11 + 0.7), oz + dz * 30);
    if (sit?.motion && !what.covered) {
      // Keep a shoulder view of the turn. The approach can start
      // opposite the scenic view. Swing round in an arc so the camera
      // never moves straight through the sitter to reach it.
      const p = entity.position, m = sit.motion, math = THREE.MathUtils;
      if (!sc.arc) {
        const x = this.currentPos.x - p.x, z = this.currentPos.z - p.z;
        const radius = Math.max(1.2, Math.hypot(x, z)), angle = Math.atan2(x, z);
        const side = Math.sin(angle - what.yaw) < 0 ? -1 : 1;
        const look = this.currentLookAt.clone().sub(this.currentPos).setLength(radius).add(this.currentPos).sub(p);
        sc.arc = { angle, radius, look, y: this.currentPos.y - p.y, side, rest: 0 };
      }
      const v = sc.arc;
      if (m.seated === 1 && !m.leaving) v.rest = Math.min(4.6, v.rest + dt);
      else v.rest = Math.max(0, v.rest - dt * 5.5);
      const focus = this._sight ??= new THREE.Vector3();
      focus.copy(p); focus.y += 1 - .2 * m.seated;
      this.camera.userData.sightLine = focus;
      const wide = math.smoothstep(v.rest, .25, 4.6);
      if (wide < 1 || m.leaving) {
        const ease = 1 - Math.exp(-dt * 2.5);
        const turn = m.leaving ? 1 : math.smoothstep(v.rest, .1, 2.85);
        const threeQuarter = what.yaw + v.side * 1.08;
        const dest = m.leaving ? m.from.heading + Math.PI : Math.atan2(cx - ox, cz - oz);
        const goal = threeQuarter + angleDiff(dest, threeQuarter) * turn;
        const speed = m.leaving ? 1.9 : 1.22;
        v.angle += math.clamp(angleDiff(goal, v.angle) * ease, -speed * dt, speed * dt);
        const sx = Math.sin(v.angle), sz = Math.cos(v.angle);
        let dist = math.lerp(m.leaving ? entity.chaseDistance : 3.25, sc.back, wide);
        for (let r = .7; r < dist && cm.solidAt; r += .22) {
          if (cm.solidAt(p.x + r * sx, p.y + 1.3 + .13 * r, p.z + r * sz)) {
            dist = Math.max(1, r - .2); break;
          }
        }
        v.radius += (dist - v.radius) * (dist < 3 ? 1 : ease);
        v.y += (math.lerp(m.leaving ? entity.chaseHeight : 1.54, this._desiredPos.y - p.y, wide) - v.y) * ease;
        const x = p.x + sx * v.radius, z = p.z + sz * v.radius;
        this.currentPos.set(x, Math.max(p.y + v.y, floorUnder(x, z, p.y) + .65), z);
        // Keep the target at the same depth as the sitter while
        // easing the gaze out toward the horizon.
        this._desiredLook.sub(this.currentPos).setLength(v.radius).add(this.currentPos).sub(p);
        const target = this._desiredPos.set(0, 1.08 - .21 * m.seated, 0).lerp(this._desiredLook, wide);
        v.look.lerp(target, ease);
        this.currentLookAt.copy(p).add(v.look);
        this.camera.position.copy(this.currentPos);
        this.camera.lookAt(this.currentLookAt);
        return true;
      }
      v.angle = Math.atan2(this.currentPos.x - p.x, this.currentPos.z - p.z);
      v.radius = Math.hypot(this.currentPos.x - p.x, this.currentPos.z - p.z);
      v.y = this.currentPos.y - p.y;
      v.look.subVectors(this.currentLookAt, this.currentPos).setLength(v.radius).add(this.currentPos).sub(p);
    }
    const k = 1 - Math.exp(-dt * (sc.t < 3 ? 0.8 : 1.8));
    this.currentPos.lerp(this._desiredPos, k);
    this.currentLookAt.lerp(this._desiredLook, k);
    if (indoors) cm.walkIns.keepIndoors(this.currentPos, this.currentLookAt, { x: ox, y: indoors.floor + 0.1, z: oz }, dt);
    this.camera.position.copy(this.currentPos);
    this.camera.lookAt(this.currentLookAt);
    return true;
  }

  // from the jump camera riding along to the stationary one beside the arc, glided over rather than cut
  leaveOrbit(jc, why) {
    jc.orbit = null;
    jc.glide = true;
    jc.close = jc.panClose;
    this.setFov(jc.wideFov);
    log(`[jump cam] over to the side: ${why}`);
  }

  endJumpCam() {
    this.jumpCam = null;
    this.followEntity = null; // chase glides back, first person snaps to the seat
    this.setCameraPreset(this.activePresetId);
  }

  getActivePreset() {
    return CAMERA_PRESETS.find((p) => p.id === this.activePresetId) || CAMERA_PRESETS[0];
  }

  // `widen`: a window narrower than 16:9 opens the vertical view so the sides seen stay as wide as a 16:9 window's
  // (a phone held upright, a narrow window: the road ahead and the car aren't cropped to a sliver); a wider one keeps
  // the vertical view and just sees more to the sides.
  onResize(width, height, widen = false) {
    this.camera.aspect = width / height;
    this.widen = widen;
    this.setFov(this.baseFov ?? this.camera.fov);
  }

  // the view a preset or the jump camera asks for, opened for a narrow window (`onResize`)
  setFov(fov) {
    this.baseFov = fov;
    this.fovExtra = 0;
    this.projectFov();
  }

  // baseFov opened by fovExtra (the follow views' speed, feel), for a narrow window too
  projectFov() {
    const fov = this.baseFov + (this.fovExtra || 0);
    const a = this.camera.aspect, wide = 16 / 9;
    this.camera.fov = this.widen && a < wide
      ? Math.min(120, 2 * Math.atan(Math.tan(fov * Math.PI / 360) * wide / a) * 180 / Math.PI)
      : fov;
    this.camera.updateProjectionMatrix();
  }

  // The follow camera drawn in toward the player along the line from their head until no building is in the way
  // (controllers.js solidAt), at once, and let back out slowly once the way is clear; not for the helicopter, which flies
  // over them, nor inside a parking structure, which keeps its own camera between its decks
  pullClear(entity, dt) {
    const cm = this.controllerManager;
    let clear = 1, throughShop = false;
    const parking = cm.parking;
    if (entity.type === 'dog') clear = cm.dogSight(entity.position, this.currentPos);
    else if (cm.solidAt && entity.type !== 'helicopter' && !(parking && parking.inside(entity.position.x, entity.position.z))) {
      const hx = entity.position.x, hy = entity.position.y + 1.2, hz = entity.position.z;
      const dx = this.currentPos.x - hx, dy = this.currentPos.y - hy, dz = this.currentPos.z - hz;
      // Skimming parallel to a facade, a corner of the lens can be
      // inside even if the centre line clears. Test the width of the
      // walking lens in the same sweep, including on a wide display.
      const distance = Math.hypot(dx, dz);
      const width = entity.type === 'person' && distance > .001
        ? this.camera.near * Math.tan(this.camera.fov * Math.PI / 360) * this.camera.aspect + .018 : 0;
      const wx = width ? width * dz / distance : 0, wz = width ? -width * dx / distance : 0;
      // a sample every meter or so, and the camera's own spot last
      const n = Math.max(3, Math.min(10, Math.ceil(distance)));
      for (let i = 1; i <= n; i++) {
        const t = i / n;
        const x = hx + dx * t, y = hy + dy * t, z = hz + dz * t;
        // On foot we only call pullClear once outside. An open doorway
        // is a gap in the walls, but the camera must come out with us
        // before the leaf swings shut between us and the street.
        throughShop = entity.type === 'person' && !!cm.walkIns?.roomAt(x, y, z);
        if (throughShop || cm.solidAt(x, y, z) ||
            (width && (cm.solidAt(x + wx, y, z + wz) || cm.solidAt(x - wx, y, z - wz)))) {
          let last = (i - 1) / n;
          // On the steps a one-metre sample would jump a full stride.
          // Find the doorway on this interval and clear its outer face.
          if (throughShop) {
            let end = t;
            for (let j = 0; j < 5; j++) {
              const mid = (last + end) / 2;
              if (cm.walkIns.roomAt(hx + dx * mid, hy + dy * mid, hz + dz * mid)) end = mid;
              else last = mid;
            }
          }
          // When backed up flush to a wall, 12% of the follow distance
          // can already be on its other side, especially when zoomed out.
          const min = entity.type === 'person' && !throughShop ? Math.min(.12, .32 / distance) : .12;
          clear = Math.max(min, last - (throughShop ? .44 / distance : .05));
          break;
        }
      }
    }
    this.wallPull = clear < (this.wallPull ?? 1) ? clear : (this.wallPull ?? 1) + (clear - (this.wallPull ?? 1)) * (1 - Math.exp(-dt * 2.5));
    if (this.wallPull >= 0.999) return;
    // At a doorway the near plane can come within a shoulder's width
    // of the player. Carry the camera over their head through the gap.
    const k = this.wallPull;
    const lift = entity.type === 'person' ? clamp01((.4 - k) / .28) : 0;
    if (entity.type === 'dog') {
      this.currentLookAt.x += (entity.position.x-this.currentLookAt.x)*(1-k);
      this.currentLookAt.z += (entity.position.z-this.currentLookAt.z)*(1-k);
    }
    const hy = entity.position.y + (entity.type === 'dog' ? 1.42 : throughShop ? 2.03 : 1.2 + .83 * lift);
    this.currentPos.set(
      entity.position.x + (this.currentPos.x - entity.position.x) * k,
      hy + (this.currentPos.y - hy) * k,
      entity.position.z + (this.currentPos.z - entity.position.z) * k
    );
    // When the handler crosses the shot, the elevated, shortened
    // boom would point down at the dog just as it spots a squirrel.
    if (entity.type === 'dog' && entity.nose?.watch) {
      entity.nose.watchSquirrel(this.currentPos, this.currentLookAt, 1 - k*k);
    }
  }

  // The chase view of a rig (a tractor or pickup and its trailer, controllers.js `trailer`): behind the trailer's end,
  // turned with the trailer (eased: a trailer swinging about shouldn't swing the view as hard), looking up the rig to
  // the cab; backing up (or about to), higher and further back, looking down at the trailer's end and the ground
  // behind it, so a dock or a parking spot can be aimed at. The orbit drag and looking back turn it as any chase view.
  rigChase(entity, dt, back) {
    const t = entity.trailer, s = t.spec, keys = this.controllerManager.keys || {};
    const backing = entity.speed < -0.3 || (keys.backward && entity.speed < 0.6);
    // the view's heading eases after the trailer's (its own swing, unwrapped)
    let want = t.yaw + this.orbitYawOffset + back;
    const now = performance.now();
    if (this._rigYaw === undefined || this._snap || now - (this._rigAt ?? -1e9) > 500) { this._rigYaw = want; this._rigBack = backing ? 1 : 0; }
    this._rigAt = now;
    this._rigBack += ((backing ? 1 : 0) - this._rigBack) * (1 - Math.exp(-dt * 1.4));
    const k = this._rigBack;
    want = this._rigYaw + Math.atan2(Math.sin(want - this._rigYaw), Math.cos(want - this._rigYaw));
    this._rigYaw += (want - this._rigYaw) * (1 - Math.exp(-dt * 2.2));
    const yaw = this._rigYaw, sn = Math.sin(yaw), cs = Math.cos(yaw);
    // the trailer's end
    const ex = t.hx + Math.sin(t.yaw) * s.rear, ez = t.hz + Math.cos(t.yaw) * s.rear;
    const y = entity.position.y;
    const zoom = this.zoomMultiplier;
    const dist = (6 + entity.chaseDistance * 0.45 + k * 6) * zoom;
    // high enough, going forward, to see over the trailer's roof (or its load) to the road and the cab ahead, as the
    // view over a tall van does; backing up, higher again to look down behind it
    const over = (s.top ?? 4) + 2.6 + dist * 0.16;
    const height = (over + k * (3 + s.halfL * 0.25)) * zoom + Math.sin(this.orbitPitchOffset) * dist;
    let px = ex - sn * dist, pz = ez - cs * dist, py = y + height;
    // backed up to a wall (a loading dock), the view can't be behind it: it comes in over the trailer's end and up
    const cm = this.controllerManager;
    if (cm.solidAt) {
      const top = y + 4.6;
      let clear = 1;
      for (let i = 1; i <= 8; i++) {
        const f = i / 8;
        if (cm.solidAt(ex + (px - ex) * f, top + (py - top) * f, ez + (pz - ez) * f)) { clear = (i - 1) / 8; break; }
      }
      this._rigClear = clear < (this._rigClear ?? 1) ? clear : (this._rigClear ?? 1) + (clear - (this._rigClear ?? 1)) * (1 - Math.exp(-dt * 2));
      const c = this._rigClear;
      if (c < 1) {
        px = ex + (px - ex) * c - sn * 0; pz = ez + (pz - ez) * c;
        // (and over the trailer, a little ahead of its end, looking down along the rig)
        const inward = (1 - c) * s.halfL * 1.1;
        px += sn * inward; pz += cs * inward;
        py += (1 - c) * 8;
      }
    }
    this._desiredPos.set(px, Math.max(floorUnder(px, pz, y) + 0.65, py), pz);
    // looking up the rig (forward) or down at the end of the trailer (backing)
    // (forward, a point on the road just ahead of the cab; backing, the trailer's end)
    const fx = entity.position.x + Math.sin(entity.heading) * 6, fz = entity.position.z + Math.cos(entity.heading) * 6;
    let lx = fx + (ex - fx) * k, lz = fz + (ez - fz) * k;
    // (with the view brought in over the trailer, it looks on past the cab instead)
    const blocked = 1 - (this._rigClear ?? 1);
    if (blocked > 0) {
      const hx = entity.position.x + Math.sin(entity.heading) * 10, hz = entity.position.z + Math.cos(entity.heading) * 10;
      lx += (hx - lx) * blocked * (1 - k); lz += (hz - lz) * blocked * (1 - k);
    }
    this._desiredLook.set(lx, y + 1.2 * (1 - k) + 0.5, lz);
  }

  // Traffic advances after the cameras, which it uses for culling. Latch
  // the passenger to the very same transform sent to the bus mesh.
  followBus() {
    coachView(this.busFrame, true, this.currentPos, this.currentLookAt, this.orbitYawOffset, this.orbitPitchOffset, this._back || 0);
    this.camera.position.copy(this.currentPos);
    this.camera.lookAt(this.currentLookAt);
    this.camera.updateMatrixWorld();
  }

  // A nose-in rental faces the other way on release. Follow the rider
  // around the bike, keeping the horizontal arc even when the throttle
  // shortens the animation. A straight lerp cuts through the rider.
  pickupTurn(entity, dt) {
    const move = this.controllerManager.cycleMove;
    if (move && move !== this._pickup) {
      this._pickup = move;
      this._pickupTime = 0;
    }
    const m = this._pickup;
    if (!m) return 0;
    if (entity.type !== 'car' || m.chassis !== entity.chassisPivot || entity.tumble || entity.airborne) {
      this._pickup = null;
      return 0;
    }
    this._pickupTime = Math.min(move ? move.t : 1, this._pickupTime + dt * 1.15);
    const f = THREE.MathUtils.smoothstep(this._pickupTime, .028, .94);
    if (f === 1 && !move) this._pickup = null;
    return 1 - f;
  }

  // The driver steadies their gaze over paving seams and stop/start
  // throttle. Filter the car's inclination in its own frame, leaving
  // steering, looking around and forward travel instantaneous. Keep
  // the eye close to the headrest even on a steep change of grade.
  steadyDriver(car, dt, eye, at) {
    const s = this.seat, pivot = car.chassisPivot, m = pivot.matrixWorld.elements;
    const strength = 1 - THREE.MathUtils.smoothstep(Math.abs(car.speed), 7, 19);
    if (!strength || car.airborne || car.tumble || car.treeJolt > 0 || this.controllerManager.jolt > .15) {
      s.pivot = null;
      return;
    }
    if (s.pivot !== pivot || !this.initialized) {
      s.pivot = pivot;
      s.forward = m[9]; s.side = m[1]; s.height = eye.y;
      return;
    }
    const k = 1 - Math.exp(-dt * 5);
    s.forward += (m[9] - s.forward) * k;
    s.side += (m[1] - s.side) * k;
    s.height += (eye.y - s.height) * (1 - Math.exp(-dt * 10));
    const yaw = this.orbitYawOffset;
    const incline = (s.forward - m[9]) * Math.cos(yaw) + (s.side - m[1]) * Math.sin(yaw);
    const dy = THREE.MathUtils.clamp(s.height - eye.y, -.016, .016) * strength * .8;
    eye.y += dy;
    at.y += dy + at.distanceTo(eye) * THREE.MathUtils.clamp(incline, -.032, .032) * strength * .88;
  }

  update(dt, elapsed) {
    this.busFrame = null;
    this.camera.userData.sightLine = null;
    const entity = this.controllerManager.getActiveEntity();
    const desiredPos = this._desiredPos;
    const desiredLook = this._desiredLook;

    if (this.userOrbitTimer > 0 && !this.isDragging) {
      this.userOrbitTimer = Math.max(0, this.userOrbitTimer - dt);
    }

    if (!this.isDragging && this.userOrbitTimer <= 0 && Math.abs(entity.speed) > 0.5) {
      this.orbitYawOffset -= Math.round(this.orbitYawOffset / (Math.PI * 2)) * (Math.PI * 2);
      this.orbitYawOffset += (0.0 - this.orbitYawOffset) * (1 - Math.exp(-dt * 2.2));
    }
    // a teleport to a tall landmark looks up at it (lookUp, in meters), and eases down once the player moves off
    if (this.lookUp && (this.isDragging || Math.abs(entity.speed) > 0.5)) {
      this.lookUp *= Math.exp(-dt * 2.5);
      if (this.lookUp < 0.05) this.lookUp = 0;
    }

    // The follow cameras pull back with speed, eased so that they drift back as the entity speeds up (and in as it
    // slows down); speedLag is about how far their former world-space smoothing left them trailing at 60 FPS
    this.smoothedSpeed += (Math.abs(entity.speed) - this.smoothedSpeed) * (1 - Math.exp(-dt * 3.0));
    // A superbike can cover ten metres in the old follower's lag
    // alone. Keep the rider readable as the field of view opens up.
    const motorbike = entity.bike && !entity.quiet;
    const speedLag = motorbike ? Math.min(1.68, this.smoothedSpeed * .036) : this.smoothedSpeed * .1;

    // looking back (X, the left stick's click, held: controllers.js keys.lookBack): every follow view turned to see
    // what's behind, at once (a glance, not a pan), and back as it's let go
    const back = this.controllerManager.keys?.lookBack ? Math.PI : 0;
    if (back !== (this._back || 0)) { this._back = back; this._snap = true; }
    const pickup = this.pickupTurn(entity, dt);
    const yaw = entity.heading + (pickup ? pickup * this._pickup.yaw : 0);
    // Keep the same side when walking away from a seat part way through a turn.
    if (this.activePresetId === 'chase' && this.swingCam?.arc && !entity.sitting && entity.type === 'person') {
      this.orbitYawOffset = angleDiff(this.swingCam.arc.angle - Math.PI, yaw + back);
    }
    // Standing up can turn the rider around in one frame. If that
    // would pin the chase view between their shoulders and a wall,
    // keep the clear side of the fall until they start moving.
    const view = yaw + this.orbitYawOffset + back;
    if (entity.type !== 'person' || this.activePresetId !== 'chase') this.riseYaw = 0;
    else if (entity.fallen?.getUp === 0 && !back && !this.isDragging) {
      const p = entity.position, eye = this.currentPos;
      if (this.controllerManager.solidAt?.(p.x - Math.sin(view) * 2, p.y + 1.5, p.z - Math.cos(view) * 2)) {
        this.riseYaw = angleDiff(Math.atan2(p.x - eye.x, p.z - eye.z), view);
      }
    } else if (this.riseYaw && Math.abs(entity.speed) > .5) this.riseYaw *= Math.exp(-dt * 2.2);
    const totalYaw = view + (this.riseYaw || 0);
    const ahead = yaw + back;
    // Use the outside lens, audio and mirror state for the entire cinematic shot.
    // Resolve the cut first so the cockpit comes back on the very frame the shot ends.
    const cut = this.updateOverride(dt) || this.updateJumpCam(entity, dt);
    this.controllerManager.viewInside = this.activePresetId === 'pov' && !cut;
    // Only now is this frame's lens known. In the controller update
    // the LCD would still be using the previous frame's camera.
    const car = this.controllerManager.entities?.car;
    car?.bikeDial?.update(car, dt, entity === car && this.controllerManager.viewInside && !back);
    // Clear the driver's head while keeping the headliner and side
    // glass inside the frustum. Restore the street lens on exit.
    const transfer = this.controllerManager.doorMove;
    const helmet = entity.bike && (!entity.quiet || entity.bmx) && entity.riderMesh?.visible;
    // Keep the eye and the corners of its near plane inside the 48 cm
    // walking radius. Otherwise walking up to a facade can see through it.
    const walking = !cut && FOLLOW_CAMERAS.includes(this.activePresetId) && entity.type === 'person' &&
      !transfer && !entity.onBus && !entity.sled && !entity.sitting && !entity.swing;
    const inside = this.controllerManager.viewInside && !back;
    const layout = entity.cockpit?.layout || entity.cab?.layout;
    if (!inside || transfer || !layout) this.seat.pivot = null;
    // The upper hand passes close to the paddler's face on each recovery.
    const near = entity.type === 'dog' ? .055 : walking ? .1 : entity.boat === 'kayak' && inside ? .075 : (layout || transfer || helmet) && inside ? .142 : .35;
    if (this.camera.near !== near) {
      this.camera.near = near;
      this.camera.updateProjectionMatrix();
    }

    if (cut) return;
    if (this.updateFlyover(dt)) return;
    if (this.updateSwingCam(entity, dt)) return;

    switch (this.activePresetId) {
      case 'chase': {
        const ride = entity.dogPassenger || (entity.passenger?.exiting && entity.passenger);
        if (ride && (ride.exiting || (transfer && Math.abs(entity.speed) < .1))) {
          ride.doorView(desiredPos, desiredLook);
          break;
        }
        if (entity.type === 'dog') {
          entity.view(desiredPos, desiredLook, totalYaw, this.orbitPitchOffset, this.zoomMultiplier, false);
          break;
        }
        if (entity.sled) {
          // Follow the grade from a low angle and keep the rider
          // in frame when the camera orbits the sled.
          // The dog sits between the rider's boots. Look past one
          // shoulder from behind, easing back to the normal orbit at
          // the sides and front. Keep the aim down the actual slope.
          const pair = entity.dogRider;
          const angle = pair ? totalYaw + .49 * Math.max(0, Math.cos(totalYaw - yaw)) ** 2 : totalYaw;
          const p = entity.position, s = Math.sin(angle), c = Math.cos(angle);
          const dist = (3.25 + this.smoothedSpeed * .044) * this.zoomMultiplier;
          const d = Math.cos(this.orbitPitchOffset) * dist;
          const x = p.x - s * d, z = p.z - c * d;
          const rise = groundHeight(x, z) - groundHeight(p.x, p.z);
          const y = p.y + rise + 1.71 * this.zoomMultiplier + Math.sin(this.orbitPitchOffset) * dist;
          desiredPos.set(x, Math.max(y, p.y + rise + .57), z);
          const lead = pair ? 1.8 * THREE.MathUtils.smoothstep(this.zoomMultiplier, .48, 1) : 3.2;
          desiredLook.set(p.x + Math.sin(totalYaw) * lead, p.y + (pair ? .55 : .39) - rise * lead / dist,
            p.z + Math.cos(totalYaw) * lead);
          break;
        }
        // Lamp: a semi or a pickup towing (trailers.js): the view is of the whole rig, from behind its trailer, and
        // backing up it rises and pulls back over the trailer's end to show where it's going (rigChase)
        if (entity.trailer?.placed) { this.rigChase(entity, dt, back); break; }
        if (entity.type === 'kayak' && entity.dogRider) {
          // See past the paddler to the bow. Keep the target on the
          // boat during a full orbit, even at the closest zoom.
          // The motorboat's helm is on the opposite side to the pedal boat.
          const motor = entity.boat === 'motorboat';
          const over = totalYaw + (motor ? -.28 : .34);
          const canoe = entity.boat === 'canoe', tube = entity.boat === 'tube';
          const range = motor ? 8.35 : canoe ? 6.35 : tube ? 4.15 : 5.65;
          // At full zoom a whole canoe still has to fit across the view.
          const wide = THREE.MathUtils.smoothstep(this.zoomMultiplier, .45, 1);
          const distance = range * this.zoomMultiplier + (canoe ? .84 : motor ? .64 : 0) * (1-wide);
          const arm = Math.cos(this.orbitPitchOffset)*distance;
          const x = entity.position.x - Math.sin(over)*arm;
          const z = entity.position.z - Math.cos(over)*arm;
          const eye = entity.position.y + .72 + (.386+.85*Math.sin(this.orbitPitchOffset))*distance;
          desiredPos.set(x,Math.max(floorUnder(x,z,entity.position.y)+.65,eye),z);
          const lead = (canoe ? .38 : .68) * wide;
          desiredLook.set(entity.position.x + Math.sin(ahead)*lead,
            entity.position.y + (canoe ? .44 : .56) + .15*distance*wide,entity.position.z + Math.cos(ahead)*lead);
          break;
        }
        // Frame both skydivers. Pivot about the pair so that orbiting
        // or turning under the canopy keeps the smaller one in shot.
        if (entity.chute && this.controllerManager.dog?.companion.air?.diving) {
          const q = this.controllerManager.dog.position;
          const open = entity.chute.open;
          // Start just below the tail and frame the split. Ease up
          // once both jumpers are clear of the departing aircraft.
          const rise = ease(clamp01((entity.chute.t - .54) / .68));
          const range = (7 + 6 * open + 3 * (1-rise) * (1-open)) * this.zoomMultiplier;
          const lift = -.48 + rise * (4.08 - 2.45 * open);
          const arm = Math.cos(this.orbitPitchOffset) * range;
          desiredLook.lerpVectors(entity.position, q, .42);
          desiredLook.y = entity.position.y + .47 + 2.37 * open;
          desiredPos.set(desiredLook.x - Math.sin(totalYaw) * arm,
            entity.position.y + lift * this.zoomMultiplier + Math.sin(this.orbitPitchOffset) * range,
            desiredLook.z - Math.cos(totalYaw) * arm);
          break;
        }
        // (back a little further on a car's nitrous, as it pulls away from the view)
        const dist = entity.chaseDistance * this.zoomMultiplier * (1 + Math.min(0.25, this.smoothedSpeed * 0.01) + (entity.nos?.on || 0) * 0.1);
        const height = entity.chaseHeight * this.zoomMultiplier + Math.sin(this.orbitPitchOffset) * dist * 0.85;
        const horizDist = Math.cos(this.orbitPitchOffset) * dist + speedLag;

        desiredPos.set(
          entity.position.x - Math.sin(totalYaw) * horizDist,
          Math.max(floorUnder(entity.position.x - Math.sin(totalYaw) * horizDist, entity.position.z - Math.cos(totalYaw) * horizDist, entity.position.y) + 0.65, entity.position.y + height),
          entity.position.z - Math.cos(totalYaw) * horizDist
        );

        const lookUpBias = entity.type === 'helicopter' ? 0.2 : (entity.type === 'car' ? 0.52 : 1.55);
        // Orbit the look-ahead at close range, including a turn
        // around the aircraft to see the dog in the side window.
        const viewYaw = entity.type === 'person' || entity.type === 'cyclist' || entity.bike ||
          entity.special === 'buggy' || entity.dogRider ? totalYaw : ahead;
        desiredLook.set(
          entity.position.x + Math.sin(viewYaw) * 5.2,
          entity.position.y + entity.cameraTargetOffset.y + lookUpBias + (this.lookUp || 0),
          entity.position.z + Math.cos(viewYaw) * 5.2
        );
        if (entity.fall?.pose) {
          // Keep the hip and the fallen bike together while lifting.
          const lifting = 1 - THREE.MathUtils.smoothstep(entity.fall.lift, .24, .94);
          desiredLook.lerp(entity.fall.pose.hip, lifting);
          desiredPos.y += .41 * lifting;
        }
        break;
      }

      case 'pov': {
        if (entity.type === 'dog') {
          entity.view(desiredPos, desiredLook, totalYaw, this.orbitPitchOffset, 1, true);
          break;
        }
        if (transfer && !back) {
          const { car, person } = this.controllerManager.entities;
          transferView(transfer, car, person, desiredPos, desiredLook, this.orbitYawOffset, this.orbitPitchOffset);
          break;
        }
        if (layout) {
          entity.chassisPivot.updateWorldMatrix(true, false);
          driverView(layout, entity.chassisPivot.matrixWorld, desiredPos, desiredLook,
            this.orbitYawOffset, this.orbitPitchOffset, back);
          if (!back) this.steadyDriver(entity, dt, desiredPos, desiredLook);
          break;
        }
        if (entity.train && this.controllerManager.railways.cabView(
          entity.train, desiredPos, desiredLook, this.orbitYawOffset, this.orbitPitchOffset, back
        )) break;
        if (entity.special === 'bus' || entity.onBus) {
          const pivot = entity.chassisPivot;
          if (pivot) pivot.updateWorldMatrix(true, false);
          const frame = pivot?.matrixWorld || entity.busFrame;
          if (frame) {
            if (entity.onBus) this.busFrame = frame;
            coachView(frame, !!entity.onBus, desiredPos, desiredLook, this.orbitYawOffset, this.orbitPitchOffset, back);
            break;
          }
        }
        if (helmet && !back) {
          // Look past the bars as the rider tucks and banks. Keep the
          // horizon steady even when the front wheel is high in the air.
          const eye = entity.riderMesh.position;
          const s = Math.sin(totalYaw), c = Math.cos(totalYaw);
          const pitch = (entity.bmx ? .34 : .258) - (entity.wheelie || 0) * .14 + Math.sin(this.orbitPitchOffset) * .78;
          desiredPos.set(eye.x - s * .207, eye.y - .032, eye.z - c * .207);
          desiredLook.set(desiredPos.x + 6 * s, desiredPos.y - 6 * pitch, desiredPos.z + 6 * c);
          break;
        }
        let fwdOffset = 0.35;
        let eyeY = 1.68;
        if (entity.sled) {
          const p = entity.position;
          const s = Math.sin(totalYaw), c = Math.cos(totalYaw);
          const drop = groundHeight(p.x, p.z) - groundHeight(p.x + 6 * s, p.z + 6 * c);
          // Follow the rider's tuck and side lean. Look along the next
          // few metres of slope to keep little bumps out of the horizon.
          const head = entity.rig.headPosition;
          desiredPos.set(head.x + s * .074, head.y + .102, head.z + c * .074);
          desiredLook.set(desiredPos.x + 6 * s, desiredPos.y - .97 - drop - Math.sin(this.orbitPitchOffset) * 4, desiredPos.z + 6 * c);
          break;
        }
        if (walking) {
          // Offset toward the view, even when looking back, so the camera
          // never aims through the player's own head.
          fwdOffset = .24;
        } else if (entity.type === 'person' && entity.sitting) {
          const t = entity.sitting.motion?.seated ?? 1;
          fwdOffset -= .214 * t;
          eyeY += (entity.sitting.hipY + .765 * (entity.rig?.s ?? 1) - eyeY) * t;
        } else if (entity.type === 'car') {
          fwdOffset = .55 - .2 * pickup;
          eyeY = 1.52 + (pickup ? (.16 + this._pickup.startY) * pickup : 0);
        } else if (entity.type === 'cyclist') {
          fwdOffset = 0.35;
          eyeY = 1.55;
        } else if (entity.type === 'helicopter') {
          fwdOffset = 1.65;
          eyeY = 1.65;
        } else if (entity.type === 'kayak') {
          // (a canoe's paddler sits at its stern, a rowboat's rower faces back: the eye just behind their head)
          fwdOffset = entity.pov ? entity.pov.z : entity.boat === 'motorboat' ? -0.25 : -0.05;
          eyeY = entity.pov ? entity.pov.y : entity.boat === 'motorboat' ? 1.36 : 0.98;
        }

        const eyeYaw = walking ? totalYaw : yaw;
        desiredPos.set(
          entity.position.x + Math.sin(eyeYaw) * fwdOffset,
          entity.position.y + eyeY,
          entity.position.z + Math.cos(eyeYaw) * fwdOffset
        );
        desiredLook.set(
          entity.position.x + Math.sin(totalYaw) * 40.0,
          entity.position.y + eyeY + Math.sin(-this.orbitPitchOffset) * 18.0 + 1.5,
          entity.position.z + Math.cos(totalYaw) * 40.0
        );
        break;
      }

      case 'diag': {
        // The Diag: across the crossing paths toward the Hatcher Graduate Library
        const sway = Math.sin(elapsed * 0.22) * 3.5;
        desiredPos.set(930.0 + sway, 9.0, 220.0);
        desiredLook.set(820.0, 6.0, 360.0);
        break;
      }

      case 'mainStreet': {
        // Main Street at William, looking north up downtown's shopfronts
        const sway = Math.sin(elapsed * 0.25) * 1.8;
        desiredPos.set(-27.0 + sway, 5.5, 250.0);
        desiredLook.set(-12.0, 8.0, -150.0);
        break;
      }

      case 'stateLiberty': {
        // State & Liberty, looking at the Michigan Theater's marquee
        const sway = Math.sin(elapsed * 0.3) * 3.0;
        desiredPos.set(600.0 + sway, 5.0, 40.0);
        desiredLook.set(500.0, 10.0, -15.0);
        break;
      }

      case 'burtonTower': {
        // Ingalls Mall, looking up at Burton Memorial Tower beside Hill Auditorium
        const sway = Math.cos(elapsed * 0.22) * 2.5;
        desiredPos.set(830.0 + sway, 4.0, 180.0);
        desiredLook.set(797.0, 30.0, 23.0);
        break;
      }

      case 'burtonTop': {
        // From the top of Burton Tower, panning across campus and downtown
        const pan = Math.sin(elapsed * 0.18) * 500.0;
        desiredPos.set(797.0, 61.0, 23.0);
        desiredLook.set(200.0 + pan, 5.0, 100.0);
        break;
      }

      case 'bigHouse': {
        // High over the Big House's north rim, looking down into the bowl and along the field
        const sway = Math.sin(elapsed * 0.25) * 20.0;
        const g = stadiumGround();
        desiredPos.set(-29.0 + sway, g + 75.0, 1330.0);
        desiredLook.set(-29.0, g - 15.0, 1560.0);
        break;
      }

      case 'arbRiver': {
        // High over the Nichols Arboretum and the Huron River, looking back at the city
        const drift = Math.sin(elapsed * 0.15) * 60.0;
        desiredPos.set(2350.0, 70.0, -500.0 + drift);
        desiredLook.set(400.0, 0.0, 0.0);
        break;
      }

      case 'drone': {
        const angle = elapsed * 0.07 + 0.65;
        const radius = 720.0 + Math.sin(elapsed * 0.23) * 140.0;
        const alt = 300.0 + Math.cos(elapsed * 0.19) * 60.0;
        desiredPos.set(
          Math.cos(angle) * radius + 350.0,
          alt,
          Math.sin(angle) * radius + 300.0
        );
        desiredLook.set(350.0, 250.0, 300.0);
        break;
      }
    }

    // Lamp: the street-level views stand on the ground where they are (terrain.js)
    if (STREET_VIEWS.has(this.activePresetId)) {
      const ground = groundHeight(desiredPos.x, desiredPos.z);
      desiredPos.y += ground;
      desiredLook.y += ground;
    }

    if (pickup && FOLLOW_CAMERAS.includes(this.activePresetId)) {
      const m = this._pickup;
      const x = (m.startX * m.cs + m.startZ * m.sn) * pickup;
      const z = (m.startZ * m.cs - m.startX * m.sn) * pickup;
      desiredPos.x += x; desiredLook.x += x;
      desiredPos.z += z; desiredLook.z += z;
    }

    // A snap into chase still has to clear the walls on its very first frame.
    const snap = !this.initialized || (entity.fall?.lift > 0 && this.followEntity !== entity);
    this.initialized = true;
    if ((snap && this.activePresetId !== 'chase') || this.activePresetId === 'pov') {
      this.currentPos.copy(desiredPos);
      this.currentLookAt.copy(desiredLook);
      this.followEntity = null; // the follow cameras re-anchor from here
    } else if (this.activePresetId === 'chase') {
      // Smoothed in the followed entity's frame rather than in world space. A world-space follower trails a moving
      // target by a distance that depends on the frame time (about speed x dt), so with uneven frame times the camera
      // surged back and forth behind an accelerating or fast car. Relative to the entity a steady drive keeps the
      // camera steady, while turns, orbit drags, zoom & the speed pull-back are still eased. The entity's height is
      // eased in world space (curbs, park lawns, jumps, the helicopter climbing).
      if (snap) this.wallPull = 1;
      if (snap || this.followEntity !== entity) {
        // preset or mode switch: start from where the camera is and glide over to the new framing
        this.followEntity = entity;
        this.followBaseY = entity.position.y;
        this.followOffset.subVectors(this.currentPos, entity.position);
        this.followLookOffset.subVectors(this.currentLookAt, entity.position);
      }
      // (looking back or ahead again: there at once)
      const k = snap || this._snap ? 1 : 1 - Math.exp(-dt * 8.5);
      if (k === 1 || entity.type !== 'kayak') this.bridgeDip = 0;
      this._snap = false;
      this.followBaseY += (entity.position.y - this.followBaseY) * k;
      // falling out of the helicopter (free or under the canopy): the height is kept with the player, not eased, or a
      // fall of 50 m/s leaves them below the frame
      if (entity.chute) this.followBaseY = entity.position.y;
      this.followOffset.lerp(desiredPos.sub(entity.position), k);
      this.followLookOffset.lerp(desiredLook.sub(entity.position), k);
      this.currentPos.set(entity.position.x, this.followBaseY, entity.position.z).add(this.followOffset);
      this.currentLookAt.set(entity.position.x, this.followBaseY, entity.position.z).add(this.followLookOffset);
      this.currentPos.y = Math.max(floorUnder(this.currentPos.x, this.currentPos.z, entity.position.y) + 0.55, this.currentPos.y);
      // under a street or railway bridge with the player (the kayak, a swimmer, a car on the river's bed): kept under its
      // deck rather than lifted up through it
      {
        const deck = groundHeight(this.currentPos.x, this.currentPos.z), under = riverbedHeight(this.currentPos.x, this.currentPos.z);
        // (a deck: the ground there is well over the bed under it, which only a bridge's is; not a hill behind them)
        if (deck > entity.position.y + UNDER_DECK && deck > under + 1) {
          const bed = under + 0.4;
          this.currentPos.y = Math.max(bed, Math.min(this.currentPos.y, deck - DECK_DEPTH));
          this.currentLookAt.y = Math.min(this.currentLookAt.y, deck - DECK_DEPTH);
        }
      }
      // inside a shop walked into (more-landmarks.js buildWalkIns): eased in close over their shoulder, as the room's
      // too small for the street's framing, rather than snapping in and out against its walls and counters; the
      // shop's own rooms keep it in below (keepIndoors), so the buildings' test isn't wanted there
      const walkIns = entity.type === 'person' ? this.controllerManager.walkIns : null;
      const inShop = Boolean(walkIns?.roomAt(entity.position.x, entity.position.y, entity.position.z));
      this.indoorK = (this.indoorK ?? 0) + ((inShop ? 1 : 0) - (this.indoorK ?? 0)) * (1 - Math.exp(-dt * 3));
      if (this.indoorK > 0.001) {
        const k = this.indoorK, ex = entity.position.x, ez = entity.position.z, head = entity.position.y + 1.5;
        const dx = this.currentPos.x - ex, dz = this.currentPos.z - ez, len = Math.hypot(dx, dz);
        const want = len + (Math.min(len, 2.9) - len) * k, s = len > 1e-4 ? want / len : 1;
        this.currentPos.set(ex + dx * s, this.currentPos.y + (Math.min(this.currentPos.y, head + 0.55) - this.currentPos.y) * k, ez + dz * s);
        this.currentLookAt.y += (Math.min(this.currentLookAt.y, head) - this.currentLookAt.y) * k;
      }
      // not into a building behind the player (their back to a wall, a car backed up to a storefront): drawn in along
      // the line from them until it's clear, at once, and eased back out once there's room again
      const crossing = walkIns?.followDoor?.(this.currentPos, entity.position);
      if (inShop || crossing) this.wallPull = 1;
      else this.pullClear(entity, dt);
      if (entity.type === 'kayak' && !entity.ashore && !entity.beached) this.clearFootbridge(entity.position, dt);
      // inside a parking structure: kept between the deck the player is on and the one over them, wherever the
      // camera is, so it never looks down through a deck from the floor above or up from the one below
      const parking = this.controllerManager.parking;
      if (parking && entity.type !== 'helicopter' && (parking.inside(entity.position.x, entity.position.z) || parking.inside(this.currentPos.x, this.currentPos.z))) {
        const ey = entity.position.y;
        const roof = Math.min(parking.ceiling(entity.position.x, entity.position.z, ey), parking.ceiling(this.currentPos.x, this.currentPos.z, ey));
        if (roof < Infinity) {
          const floor = Math.max(ey, parking.top(this.currentPos.x, this.currentPos.z, ey + 0.4));
          this.currentPos.y = Math.max(floor + 0.6, Math.min(this.currentPos.y, roof - 0.35));
          this.currentLookAt.y = Math.min(this.currentLookAt.y, roof - 0.4);
        }
      }
      // inside a shop walked into (more-landmarks.js buildWalkIns): kept in its rooms and under its ceiling
      if (!crossing) walkIns?.keepIndoors(this.currentPos, this.currentLookAt, entity.position, dt);
      // a car or bike driven into the river: once its roof is under, the camera goes under with it
      const level = entity.type === 'kayak' || entity.type === 'helicopter' ? null : waterLevel(entity.position.x, entity.position.z);
      if (level != null && riverDepth(entity.position.x, entity.position.z) > 0.2 && entity.position.y + 1.3 < level) {
        const bed = floorUnder(this.currentPos.x, this.currentPos.z, entity.position.y) + 0.4;
        this.currentPos.y = Math.max(bed, Math.min(this.currentPos.y, level - 0.4));
        this.currentLookAt.y = Math.min(this.currentLookAt.y, level - 0.5);
      }
    } else {
      this.followEntity = null;
      const k = 1 - Math.exp(-dt * 8.5);
      this.currentPos.lerp(desiredPos, k);
      this.currentLookAt.lerp(desiredLook, k);
    }

    if (entity.train && this.activePresetId === 'chase') {
      entity.train.roofFollow(this.currentPos, this.currentLookAt, this.orbitYawOffset, back);
    }
    this.camera.position.copy(this.currentPos);
    this.camera.lookAt(this.currentLookAt);
    this.feel(entity, dt, elapsed);
    const nose = entity.type === 'dog' && entity.nose;
    if (nose?.target && nose.watch > .5) {
      // Let the ordinary foliage fade follow the dog's gaze. Stay
      // inside the 18 m foreground limit even on a long sight line.
      const at = this._sight ??= new THREE.Vector3();
      at.copy(nose.target);
      at.y += .14;
      at.sub(this.currentPos).clampLength(0,17.9).add(this.currentPos);
      this.camera.userData.sightLine = at;
    } else if (this.activePresetId === 'chase') {
      // Aim through foreground leaves at the player. Use the visible
      // hip while walking a bike out, before rider and bike coincide.
      const at = entity.fall?.pose?.hip || this.controllerManager.cycleMove?.pose.hip;
      const focus = this._sight ??= new THREE.Vector3();
      if (at) focus.copy(at);
      else {
        focus.copy(entity.position);
        focus.y += entity.type === 'dog' ? .58*entity.rig.breed.scale : entity.type === 'kayak' ? .55 : 1;
      }
      this.camera.userData.sightLine = focus;
    }
  }

  // Unlike street bridges the wooden spans aren't in groundHeight. Ease
  // down before the boat reaches one and stay low until the eye clears
  // the last beam. Probe the actual sightline so orbit and X work too.
  clearFootbridge(p, dt, topAt = footbridgeTop) {
    const eye = this.currentPos, dx = eye.x - p.x, dz = eye.z - p.z, len = Math.hypot(dx, dz);
    const ux = dx / (len || 1), uz = dz / (len || 1);
    let dip = 0, required = 0;
    for (let d = -6; d <= len + 6; d++) {
      const deck = topAt(p.x + ux * d, p.z + uz * d);
      if (!Number.isFinite(deck) || deck <= p.y + 1) continue;
      // The beams reach .69 m below the boards. Leave the lens room too.
      const lower = eye.y - Math.max(p.y + .65, deck - 1.12);
      const gap = Math.max(-d, d - len, 0);
      dip = Math.max(dip, lower * (1 - THREE.MathUtils.smoothstep(gap, .75, 6)));
      if (gap < .75) required = Math.max(required, lower);
    }
    const prev = this.bridgeDip ?? 0;
    this.bridgeDip = Math.max(required, dip + (prev - dip) * Math.exp(-dt * 10));
    const drop = Math.min(this.bridgeDip, Math.max(0, eye.y - p.y - .65));
    eye.y -= drop;
    this.currentLookAt.y -= Math.min(drop, Math.max(0, this.currentLookAt.y - p.y - .7));
  }

  // Speed and hits felt in the follow views (SPEED_FOV): in the car or on the bike the chase view widens
  // from about 18 mph to 67 mph (eased with smoothedSpeed, over the preset's own view: projectFov); a hit in the car
  // (controllers.js feelHit sets `jolt`) shakes the view a few centimetres and a fraction of a degree, gone in about
  // 0.3 s; past about 56 mph the car's view hums faintly; and it leans a degree or two into a bend
  feel(entity, dt, elapsed) {
    const cm = this.controllerManager;
    const follow = this.activePresetId === 'chase';
    const riding = entity.type === 'car' || entity.type === 'cyclist';
    // (and a few degrees more with the nitrous open, as it eases open and shut: none for reduced motion)
    const nos = follow && riding && !reducedMotion?.matches ? entity.nos?.on || 0 : 0;
    const visor = cm.viewInside && entity.bike && (!entity.quiet || entity.bmx) && !this._back;
    // Wait for the dog to turn before narrowing the lens on the squirrel.
    const focus = entity.type === 'dog' && !reducedMotion?.matches ? entity.nose?.watch || 0 : 0;
    // An impact has its own clock. During hit-stop the city clock stands still
    // while the camera continues to move. Keep the lens on the normal speed
    // curve, briefly squeezing at contact and widening as the cars separate.
    const canFeel = !reducedMotion?.matches && (follow || this.activePresetId === 'pov') && riding;
    if (!canFeel) this._impact = 0;
    else if (cm.jolt > 1) {
      this._impact = Math.min(1, (cm.jolt - 1) / 3);
      this._impactAge = this._releaseAge = 0;
    } else if (this._impact) {
      this._impactAge += dt;
      if (!cm.hitStop) this._releaseAge += dt;
      if (this._impactAge >= 0.55) this._impact = 0;
    }
    const age = this._impactAge || 0, release = this._releaseAge || 0;
    const weight = Math.sqrt(this._impact || 0);
    const punch = weight * (cm.hitStop ? -1.8
      : 5.8 * THREE.MathUtils.smoothstep(release, 0, 0.07) * (1 - THREE.MathUtils.smoothstep(release, 0.07, 0.47)));
    const extra = punch + (focus ? -(follow ? 29 : 38)*focus*focus
      : visor ? 11 + (reducedMotion?.matches ? 0 : clamp01((this.smoothedSpeed - 12) / 30) * 4 + (entity.nos?.on || 0) * 3)
      : follow && riding ? SPEED_FOV * clamp01((this.smoothedSpeed - 8) / 22) + NOS_FOV * nos : 0);
    if (Math.abs(extra - (this.fovExtra || 0)) > 0.05 || (extra === 0 && this.fovExtra)) {
      this.fovExtra = extra;
      this.projectFov();
    }
    this._shake = Math.max((this._shake || 0) * Math.exp(-dt * 10), Math.min(1, cm.jolt || 0));
    cm.jolt = 0;
    // the turn it's making, eased (rad/s)
    const turn = this._lastHeading === undefined ? 0 : Math.atan2(Math.sin(entity.heading - this._lastHeading), Math.cos(entity.heading - this._lastHeading)) / Math.max(dt, 1e-3);
    this._lastHeading = entity.heading;
    this._turn = (this._turn || 0) + (turn - (this._turn || 0)) * (1 - Math.exp(-dt * 4));
    if (!canFeel) { this._shake = 0; return; }
    // Let the chase camera dip and recover with a fraction of the
    // suspension movement. The cockpit already rides the full motion.
    if (follow && entity.treeJolt > 0 && entity.chassisPivot) {
      const body = entity.chassisPivot.rotation;
      this.camera.rotateX(-body.x * entity.treeJolt * .17);
      this.camera.rotateZ(-body.z * entity.treeJolt * .12);
    }
    const shake = this._shake, v = Math.abs(entity.speed || 0);
    const hum = entity.type === 'car' ? 0.004 * clamp01((v - 25) / 20) : 0;
    const a = shake * 0.05 + hum;
    if (a > 1e-4) {
      this.camera.position.x += (Math.sin(elapsed * 71) + Math.sin(elapsed * 113) * 0.5) * a;
      this.camera.position.y += (Math.sin(elapsed * 83 + 1.3) + Math.sin(elapsed * 127) * 0.5) * a;
      this.camera.position.z += (Math.sin(elapsed * 67 + 2.1) + Math.sin(elapsed * 109) * 0.5) * a;
    }
    const kick = weight * (1 - age / 0.55) ** 2;
    if (kick > 0) {
      // One coherent displacement on top of the small road vibration.
      this.camera.position.x += Math.sin(85 * age + 0.4) * 0.09 * kick;
      this.camera.position.y += Math.cos(72 * age) * 0.12 * kick;
      this.camera.position.z += Math.sin(97 * age) * 0.085 * kick;
    }
    // (into the bend: rolling the way it turns; looking back, the other way)
    const lean = Math.max(-0.03, Math.min(0.03, this._turn * Math.min(v, 30) * 0.0011)) * (this._back ? -1 : 1);
    const roll = lean + shake * 0.008 * Math.sin(elapsed * 59) + kick * 0.041 * Math.cos(age * 32);
    if (Math.abs(roll) > 1e-4) this.camera.rotateZ(roll);
  }
}

// Lamp: a change to how the cameras follow and frame the player, or to CAMERA_PRESETS, goes into the running city; one
// to the drag and wheel handling the constructor set up opens the page again.
live.accept((next, { changed }) => {
  // The camera is kept while the game's code runs again, which makes it anew once this file has changed.
  if (changed.includes('CameraSystem.makeCamera')) return false;
  if (changed.some((name) => /\.bindPointerControls$/.test(name))) return false;
  // The field of view is copied from the preset as it's chosen: the one in use takes the new preset now.
  for (const system of systems) system.setCameraPreset(system.activePresetId);
});

export { CAMERA_PRESETS, FOLLOW_CAMERAS, nextFollowCamera, CameraSystem };
