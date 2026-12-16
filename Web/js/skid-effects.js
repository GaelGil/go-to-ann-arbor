import * as THREE from 'three/webgpu';
import { random } from '../lamp-game.js';
import { uv, smoothstep, attribute } from 'three/tsl';
import { drawOver } from './terrain.js';
import { createPuffMaterial } from './tsl-materials.js';
import { blockAt } from './city-config.js';
import { ROAD_LAYER_PULL, LIFT } from './ground-lifts.js';
import { BLADE } from './special-vehicles.js';

// Rubber and smoke from the player's car when its back tires slide (the handbrake, or the tail stepping out): a dark
// streak laid behind each back wheel, fading the longer it's been on the road, and white tire smoke boiling up from
// the wheels, swelling and drifting as it thins. `car.skid` (controllers.js) says how hard they slide, 0 to 1. On a wet
// road (`car.roadWet`, road-feel.js) the back wheels throw up a thin spray at speed instead, low and short-lived, the
// slide's smoke is that spray too, and the rubber laid is fainter. A burnout (`car.burnout`) smokes and darkens the road
// under the back wheels on the spot, and filling the nitrous bottle at a gas station ends in a puff of vapour. On a
// snowy road (`car.roadSnow`) the back wheels leave tracks wherever they go, grey lines pressed in the snow and slush
// that last a couple of minutes, and a slide there lays more tracks, not rubber. A snowplow's blade wipes the tracks and
// streaks it passes over off the road (`plow`), and its own back wheels, rolling where the blade has just been, leave
// none in the snow.

const MAX_MARKS = 5000, MAX_SMOKE = 320;
const MARK_WIDTH = 0.26, MARK_FADE = 40; // m, seconds a streak takes to fade from the road
const SEGMENT = 0.35; // m between the points of a streak
const TRACK_WIDTH = 0.26, TRACK_FADE = 150, TRACK_SEGMENT = 0.7; // the same for tracks in the snow
const WIPE_FADE = 0.25; // s a streak the plow's blade passes over takes to go
const CHUNK = 64; // streaks laid one after another, which lie near each other: the blade looks only in the chunks it's near

function createSkidEffects(scene) {
  for (const old of scene.children.filter((c) => c.name === 'SkidEffects')) scene.remove(old);
  const group = new THREE.Group();
  group.name = 'SkidEffects';
  scene.add(group);

  // streaks: flat quads from one point to the next, their darkness in a per-instance attribute
  const markGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const dark = new THREE.InstancedBufferAttribute(new Float32Array(MAX_MARKS), 1);
  dark.setUsage(THREE.DynamicDrawUsage);
  markGeo.setAttribute('dark', dark);
  const markMat = new THREE.MeshStandardNodeMaterial({ color: 0x0b0b0c, roughness: 0.9, metalness: 0, transparent: true,
    depthWrite: false });
  // over the road, its paving and its paint, the more so the flatter it's seen (ROAD_LAYER_PULL)
  drawOver(markMat, ROAD_LAYER_PULL.marks);
  {
    // soft along the edges, a little patchy along its length
    const across = smoothstep(0.5, 0.25, uv().x.sub(0.5).abs());
    markMat.opacityNode = across.mul(attribute('dark', 'float'));
  }
  const marks = new THREE.InstancedMesh(markGeo, markMat, MAX_MARKS);
  marks.frustumCulled = false;
  marks.count = 0;
  marks.renderOrder = 1;
  const markAge = new Float32Array(MAX_MARKS), markStrength = new Float32Array(MAX_MARKS), markFade = new Float32Array(MAX_MARKS);
  let markCursor = 0, markCount = 0, sinceLaid = 0; // (s since the newest streak was laid)
  // each streak's middle, and the ground each chunk of them covers (minX, minZ, maxX, maxZ), for the plow's blade
  const markX = new Float32Array(MAX_MARKS), markZ = new Float32Array(MAX_MARKS);
  const chunkBox = new Float32Array(Math.ceil(MAX_MARKS / CHUNK) * 4);

  // smoke: soft round puffs turned to the camera
  const smokeGeo = new THREE.PlaneGeometry(1, 1);
  const fade = new THREE.InstancedBufferAttribute(new Float32Array(MAX_SMOKE), 1);
  fade.setUsage(THREE.DynamicDrawUsage);
  smokeGeo.setAttribute('fade', fade);
  const smokeMat = createPuffMaterial(0xe4e4e2, 0x101010, 1.6, 0.42);
  const smoke = new THREE.InstancedMesh(smokeGeo, smokeMat, MAX_SMOKE);
  smoke.frustumCulled = false;
  smoke.count = 0;
  smoke.renderOrder = 4;
  group.add(marks, smoke);
  const S = Array.from({ length: MAX_SMOKE }, () => ({ life: 0, age: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, r: 0, k: 1, grow: 3.2 }));
  let smokeCursor = 0, smokeCarry = 0;

  // where each back wheel's streak last left off
  const wheelsLast = [{ on: false, x: 0, y: 0, z: 0 }, { on: false, x: 0, y: 0, z: 0 }];
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3();
  const wp = new THREE.Vector3(), tilt = new THREE.Euler(0, 0, 0, 'YXZ');
  let liveMarks = false;
  // the back wheels, picked out once for each car (or bike) the player has
  let rearOf = null, rear = [];

  let wetNow = 0;
  function lay(a, x, y, z, strength, track = false) {
    const dx = x - a.x, dz = z - a.z, dy = y - a.y, len = Math.hypot(dx, dz);
    if (len < (track ? TRACK_SEGMENT : SEGMENT)) return;
    const i = markCursor; markCursor = (markCursor + 1) % MAX_MARKS; markCount = Math.min(MAX_MARKS, markCount + 1);
    sinceLaid = 0;
    // turned along the way it went, and tilted up or down the hill between its two ends
    q.setFromEuler(tilt.set(-Math.atan2(dy, len), Math.atan2(dx, dz), 0));
    p.set((x + a.x) / 2, (y + a.y) / 2, (z + a.z) / 2);
    markX[i] = p.x; markZ[i] = p.z;
    {
      // (a chunk starting over takes in only its first streak; one filling grows to take in each)
      const b = (i / CHUNK | 0) * 4, fresh = i % CHUNK === 0;
      chunkBox[b] = fresh ? p.x : Math.min(chunkBox[b], p.x); chunkBox[b + 1] = fresh ? p.z : Math.min(chunkBox[b + 1], p.z);
      chunkBox[b + 2] = fresh ? p.x : Math.max(chunkBox[b + 2], p.x); chunkBox[b + 3] = fresh ? p.z : Math.max(chunkBox[b + 3], p.z);
    }
    // (end to end, never overlapping: the see-through streak drawn twice where two pieces overlap shows as a dark band
    // across it)
    sc.set(track ? TRACK_WIDTH : MARK_WIDTH, 1, Math.hypot(len, dy));
    marks.setMatrixAt(i, m.compose(p, q, sc));
    markAge[i] = 0;
    markStrength[i] = track ? (0.5 + 0.3 * strength) * (0.85 + random() * 0.15)
      : (0.35 + 0.45 * strength * (0.8 + random() * 0.2)) * (1 - 0.6 * wetNow);
    markFade[i] = track ? TRACK_FADE : MARK_FADE;
    a.x = x; a.y = y; a.z = z;
    marks.instanceMatrix.needsUpdate = true;
  }

  // The streaks within `r` of the way from (x0, z0) to (x1, z1) wiped off the road: each fades out in a moment from
  // however dark it is now
  function plow(x0, z0, x1, z1, r) {
    if (!markCount) return 0;
    const dx = x1 - x0, dz = z1 - z0, l2 = dx * dx + dz * dz, r2 = r * r;
    const lox = Math.min(x0, x1) - r, loz = Math.min(z0, z1) - r, hix = Math.max(x0, x1) + r, hiz = Math.max(z0, z1) + r;
    let wiped = 0;
    for (let c = 0; c * CHUNK < markCount; c++) {
      const b = c * 4;
      if (chunkBox[b] > hix || chunkBox[b + 2] < lox || chunkBox[b + 1] > hiz || chunkBox[b + 3] < loz) continue;
      const end = Math.min(markCount, (c + 1) * CHUNK);
      for (let i = c * CHUNK; i < end; i++) {
        if (markFade[i] <= WIPE_FADE || markAge[i] >= markFade[i]) continue; // (wiped already, or faded)
        const ex = markX[i] - x0, ez = markZ[i] - z0;
        const t = l2 > 0 ? Math.max(0, Math.min(1, (ex * dx + ez * dz) / l2)) : 0;
        const fx = ex - dx * t, fz = ez - dz * t;
        if (fx * fx + fz * fz > r2) continue;
        markStrength[i] *= 1 - markAge[i] / markFade[i];
        markAge[i] = 0; markFade[i] = WIPE_FADE;
        wiped++;
      }
    }
    return wiped;
  }
  // where the driven plow's blade was last frame
  const bladeLast = { on: false, x: 0, z: 0 };

  // (the count last seen, and on which car: a different car's count is only taken in, never a purge)
  let ventedSeen = null, ventedCar = null, puffing = false;
  function vent(car) {
    puffing = true;
    const sin = Math.sin(car.heading), cos = Math.cos(car.heading), back = (car.boxL || 2.2) - 0.3;
    for (let i = 0; i < 9; i++) {
      const s = S[smokeCursor]; smokeCursor = (smokeCursor + 1) % MAX_SMOKE;
      const across = (random() - 0.5) * 1.2;
      s.x = car.position.x - sin * back + cos * across; s.z = car.position.z - cos * back - sin * across;
      s.y = car.position.y + 0.55 + random() * 0.2; s.age = 0;
      // thrown out sideways and up from the purge, and slowed fast by the air
      const out = 1.2 + random() * 1.4;
      s.vx = cos * Math.sign(across || 1) * out - sin * 0.6; s.vz = -sin * Math.sign(across || 1) * out - cos * 0.6;
      s.vy = 0.7 + random() * 0.8;
      s.r = 0.22 + random() * 0.14; s.life = 0.8 + random() * 0.5; s.k = 0.85; s.grow = 4;
    }
  }

  function update(dt, car, driving, camera) {
    dt = Math.min(dt, 0.05);
    // none while the car rides out a crash (controllers.js tumbleStep) or is off the ground: its wheels aren't on the
    // road, and the slide it had going in is left over in car.skid, which only the driving sets
    const skid = driving && car && !car.tumble && !car.airborne ? car.skid || 0 : 0;
    const wet = wetNow = driving && car && !car.bike && !car.airborne ? car.roadWet || 0 : 0;
    // tracks in the snow, wherever the wheels roll (not on a crash's tumble, nor in the air)
    // (but not a snowplow's: its back wheels roll where its blade has just cleared)
    const plowing = driving && car?.special === 'snowplow' && !car.tumble && !car.airborne;
    const tracking = driving && car && !plowing && !car.tumble && !car.airborne && (car.roadSnow || 0) > 0.15 && Math.abs(car.speed || 0) > 0.4;
    const fast = Math.abs(car?.speed || 0);
    const spraying = wet > 0.3 && fast > 7;
    // the nitrous bottle filled under a gas station's canopy (controllers.js, `nos.vented` counts them): a short puff
    // of white vapour from the back of the car, rising and gone in a second or so
    const vented = car?.nos?.vented || 0;
    if (car?.nos !== ventedCar) { ventedCar = car?.nos ?? null; ventedSeen = null; }
    if (driving && vented !== ventedSeen && ventedSeen != null) vent(car);
    ventedSeen = vented;
    // nothing sliding, spraying, laid or drifting: nothing to do
    if (skid < 0.15 && !tracking && !spraying && !markCount && !smoke.count && !puffing) { wheelsLast[0].on = wheelsLast[1].on = false; return; }
    if (rearOf !== (car?.wheels ?? null)) { rearOf = car?.wheels ?? null; rear = rearOf?.filter((w) => !w.isFront) || []; }
    for (let k = 0; k < 2; k++) {
      const a = wheelsLast[k], w = rear[k];
      if ((skid < 0.15 && !tracking) || !w) { a.on = false; continue; }
      w.steerPivot.getWorldPosition(wp);
      // on the road under the wheel (its axle a wheel's radius up), not at the car's middle: downhill the back wheels
      // stand higher than that, uphill lower
      // (and on a block, a mall's or a plaza's parking lot, a lawn, laid a little over the road's level the car keeps:
      // up on it, not under it)
      const y = wp.y - (car.wheelRadius ?? 0.35) + 0.03 + (blockAt(wp.x, wp.z) ? LIFT.lawn + 0.01 : 0);
      if (!a.on) { a.on = true; a.x = wp.x; a.y = y; a.z = wp.z; continue; }
      if (Math.hypot(wp.x - a.x, wp.z - a.z) > 6) { a.x = wp.x; a.y = y; a.z = wp.z; continue; } // a teleport
      if (tracking) { lay(a, wp.x, y, wp.z, skid, true); continue; }
      // a burnout on the spot: the spinning tire darkens a short patch of road under it, every few tenths of a second
      if ((car.burnout || 0) > 0.3 && Math.hypot(wp.x - a.x, wp.z - a.z) < SEGMENT && (a.patch = (a.patch || 0) + dt) > 0.3) {
        a.patch = 0;
        const sin = Math.sin(car.heading), cos = Math.cos(car.heading);
        a.x = wp.x + sin * 0.25; a.z = wp.z + cos * 0.25; a.y = y;
        lay(a, wp.x - sin * 0.25, y, wp.z - cos * 0.25, skid);
        a.x = wp.x; a.z = wp.z;
        continue;
      }
      lay(a, wp.x, y, wp.z, skid);
    }
    // smoke boils off both back tires, more the harder they slide; on a wet road a spray comes off them instead, thrown
    // back the way the car came, and more of it the faster it goes
    const spray = wet > 0.5 || (spraying && skid <= 0.25);
    // (the nitrous open throws up more of it, and further)
    const boost = spraying ? car.nos?.on || 0 : 0;
    const rate = (skid > 0.25 ? 46 * skid : 0) + (spraying ? 45 * wet * Math.min(1, (fast - 7) / 18) * (1 + 1.4 * boost) : 0);
    if (rate > 0 && rear.length) {
      smokeCarry += dt * rate;
      const sin = Math.sin(car.heading), cos = Math.cos(car.heading);
      while (smokeCarry >= 1) {
        smokeCarry--;
        rear[smokeCursor % rear.length].steerPivot.getWorldPosition(wp);
        const s = S[smokeCursor]; smokeCursor = (smokeCursor + 1) % MAX_SMOKE;
        s.x = wp.x + (random() - 0.5) * 0.3; s.z = wp.z + (random() - 0.5) * 0.3; s.age = 0;
        if (spray) {
          // (it starts out moving with the car and falls behind it)
          const along = fast * (0.55 + random() * 0.15) * Math.sign(car.speed || 1);
          s.x -= sin * 0.4; s.z -= cos * 0.4; s.y = car.position.y + 0.12;
          s.vx = sin * along + (random() - 0.5) * 1.5; s.vz = cos * along + (random() - 0.5) * 1.5; s.vy = 0.3 + random() * 0.5;
          s.vy += boost * random() * 0.8;
          s.r = (0.5 + random() * 0.3) * (1 + 0.3 * boost); s.life = (0.55 + random() * 0.4) * (1 + 0.5 * boost); s.k = 0.75; s.grow = 2.4;
        } else {
          s.y = car.position.y + 0.25;
          s.vx = (random() - 0.5) * 1.2; s.vz = (random() - 0.5) * 1.2; s.vy = 0.5 + random() * 0.6;
          s.r = 0.6 + random() * 0.4; s.life = 1.6 + random() * 1.2; s.k = 1; s.grow = 3.2;
        }
      }
    }

    // the plow's blade wipes what it passes over, the way its middle went since last frame and the width it sweeps
    // (the blade turned across the way, BLADE.yaw)
    if (plowing) {
      const sn = Math.sin(car.heading), cs = Math.cos(car.heading), reach = BLADE.z + 0.45;
      const bx = car.position.x + sn * reach, bz = car.position.z + cs * reach;
      const near = bladeLast.on && Math.hypot(bx - bladeLast.x, bz - bladeLast.z) < 6;
      if (markCount) plow(near ? bladeLast.x : bx, near ? bladeLast.z : bz, bx, bz, BLADE.W / 2 * Math.cos(BLADE.yaw));
      bladeLast.on = true; bladeLast.x = bx; bladeLast.z = bz;
    } else bladeLast.on = false;

    // streaks fade over time
    if (markCount) sinceLaid += dt;
    // all of them faded off the road: none left to fade, send or draw
    if (markCount && sinceLaid > TRACK_FADE) { markCount = markCursor = 0; }
    if (markCount) {
      for (let i = 0; i < markCount; i++) {
        markAge[i] += dt;
        dark.array[i] = markStrength[i] * Math.max(0, 1 - markAge[i] / markFade[i]);
      }
      marks.count = markCount;
      dark.needsUpdate = true;
      liveMarks = true;
    } else if (liveMarks) { marks.count = 0; liveMarks = false; }

    let n = 0;
    const drag = Math.exp(-1.6 * dt);
    for (const s of S) {
      if (s.life <= 0) continue;
      s.age += dt;
      if (s.age >= s.life) { s.life = 0; continue; }
      s.vx *= drag; s.vz *= drag; s.vy *= Math.exp(-0.6 * dt);
      s.x += (s.vx + 0.5) * dt; s.y += s.vy * dt; s.z += (s.vz + 0.2) * dt; // the same light breeze as the hydrants'
      const t = s.age / s.life, r = s.r * (1 + t * s.grow);
      p.set(s.x, s.y + r * 0.3, s.z);
      sc.set(r, r, r);
      smoke.setMatrixAt(n, m.compose(p, camera.quaternion, sc));
      fade.array[n] = Math.min(1, s.age / (s.k < 1 ? 0.05 : 0.15)) * (1 - t) * (1 - t) * s.k;
      n++;
    }
    smoke.count = n;
    puffing = false;
    if (n) { smoke.instanceMatrix.needsUpdate = true; fade.needsUpdate = true; }
  }

  // A low fan of loose snow off the runners, thrown wider and higher
  // when the rider drags a boot. Share the existing puff batch.
  let snowCarry = 0;
  function powder(dt, pos, run) {
    if (run.speed < 1) return;
    const spray = Math.min(1, run.brake + Math.abs(run.slide) * .42);
    const sn = Math.sin(run.heading), cs = Math.cos(run.heading);
    snowCarry += dt * run.speed * (4 + 8 * spray);
    while (snowCarry >= 1) {
      snowCarry--;
      const p = S[smokeCursor];
      smokeCursor = (smokeCursor + 1) % MAX_SMOKE;
      const side = random() < .5 ? -1 : 1;
      const out = side * (.17 + random() * (.6 + 1.8 * spray));
      const back = .49 + random() * .21;
      p.x = pos.x - sn * back + cs * side * .22;
      p.z = pos.z - cs * back - sn * side * .22;
      p.y = pos.y + Math.sin(run.pitch) * back + .024;
      p.vx = cs * out - sn * .34;
      p.vz = -sn * out - cs * .34;
      p.vy = .16 + random() * (.36 + spray * .84);
      p.r = .072 + random() * (.19 + .2 * spray);
      p.life = .26 + random() * .32;
      p.age = 0; p.k = .65 + .3 * spray; p.grow = 2.4;
      puffing = true;
    }
  }

  return { update, plow, powder };
}

export { createSkidEffects };
