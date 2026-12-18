import * as THREE from 'three/webgpu';
import { BODY_SPECS, carLayout } from './cars.js';
import { groundHeight } from './terrain.js';
import { cityUniforms } from './tsl-materials.js';
import { blockLift } from './wheel-support.js';

// Each of the four pairs goes rear to front, with -x in the high byte.
// The parked slot and the driver's uniform use the same quantization.
function pair(q, j) {
  return Math.round(q[2 * j] * 255) * 256 + Math.round(q[2 * j + 1] * 255);
}

export function writeCarSnow(attr, i, c) {
  const q = c.snowPatches;
  if (!q) {
    attr.array.fill(Math.round((c.snow ?? 1) * 255) * 257, i * 4, i * 4 + 4);
  } else {
    for (let j = 0; j < 4; j++) attr.array[i * 4 + j] = pair(q, j);
  }
}

function refresh(c) {
  let sum = 0;
  for (let i = 0; i < 8; ++i) sum += c.snowPatches[i];
  c.snow = sum / 8;
  if (c.uniform) {
    for (let j = 0; j < 4; ++j) c.uniform.setComponent(j, pair(c.snowPatches, j) / 65535);
    if (!sum) delete c.look.snowPatches;
  } else {
    const attr = c.slot?.geometry.attributes.carSnow;
    if (!attr) return;
    writeCarSnow(attr, c.n, c);
    attr.addUpdateRange(c.n * 4, 4);
    attr.needsUpdate = true;
  }
}

const validCoat = q => Array.isArray(q) && q.length === 8 && q.every(v => Number.isFinite(v) && v >= 0 && v <= 1);
// A little wind strips the loose edges first. Stubborn patches ride farther.
const shedAt = [3, 8, 16, 11, 24, 32, 42, 20];
const lastPatch = Math.max(...shedAt);
const MAX = 96;
const clamp = v => Math.max(0, Math.min(1, v));
const band = i => ((i >> 1) - 1.5) * 1.12;

// Sample the same sections the body mesh uses. At the glasshouse, snow
// starts on the rounded roof and slides over the rail, not out of a door.
function surface(spec, z) {
  const layout = carLayout(spec), cab = spec.cabin;
  if (z > cab.cowl || (z < cab.deck && !spec.cargo)) {
    const b = layout.body(z);
    return { y: b.yT, edge: b.W - .04 };
  }
  const s = layout.cabin(spec.cargo ? Math.max(cab.roofRear, z) : z);
  let y = layout.cabinTop(s, .39);
  if (spec.cargo) {
    const rise = spec.cargo.rise;
    for (let i = 1; i < rise.length; i++) {
      const [a, h] = rise[i - 1], [b, k] = rise[i];
      y += (k - h) * clamp((a - z) / (a - b));
    }
  }
  return { y, edge: s.railX + .035 };
}

export function createCarSnow(group) {
  // One small draw for the entire row. Allocation, motion and uploads
  // are independent of the number of parked vehicles in the city.
  const snow = new THREE.MeshStandardNodeMaterial({ color: 0xedf1f7, roughness: .96 });
  snow.userData.snow = 0;
  const shape = new THREE.IcosahedronGeometry(1, 1);
  const p = shape.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = 1 + .16 * Math.sin(7 * x + 4 * y - z) + .13 * Math.cos(5 * z - 3 * y + x);
    p.setXYZ(i, x * k, y * k, z * k);
  }
  shape.computeVertexNormals();
  const mesh = new THREE.InstancedMesh(shape, snow, MAX);
  mesh.name = 'LooseCarSnow';
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  mesh.visible = false;
  mesh.count = 0;
  group.add(mesh);
  const chip = new THREE.Object3D(), jobs = new Map();
  const bits = Array.from({ length: MAX }, () => ({ live: false }));
  let next = 0, seed = 617;
  const rand = () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296;

  // Keep slides and chips already moving attached to the vehicle through
  // both changes of representation. Never keep a parked instance slot alive.
  let driver = null;
  function transfer(from, to) {
    const work = jobs.get(from);
    if (work) { jobs.delete(from); jobs.set(to, work); }
    for (const b of bits) if (b.c === from) b.c = to;
  }

  function seat(car, look, parked, saved) {
    if (!BODY_SPECS[look.kind]) return;
    const uniform = car.cockpit?.panels.shell.material.userData.carSnow?.value;
    if (!uniform) return;
    uniform.setScalar(0);
    // A plain array follows the look through a save or another parking
    // spot. Keep the renderer and its jobs out of storage.
    let q;
    if (parked) {
      const cover = parked.snow ?? 1;
      if (cityUniforms.uSnow.value <= 0 || cover <= 0) return;
      q = parked.snowPatches ? Array.from(parked.snowPatches) : Array(8).fill(cover);
    } else {
      // The saved car can load before the weather request has finished.
      if (!validCoat(saved) || !saved.some(v => v > 0)) return;
      q = saved.slice();
    }
    look.snowPatches = q;
    driver = { car, look, kind: look.kind, mat: car.chassisPivot.matrixWorld, uniform, snowPatches: q,
      vx: 0, vz: 0, exposure: 0 };
    refresh(driver);
    if (parked) transfer(parked, driver);
  }

  function park(left, drop) {
    left.snow = drop.snow ?? 0;
    if (!validCoat(drop.snowPatches)) return;
    // Share this new array with the parking history so slides that finish
    // after getting out also survive a reload.
    left.snowPatches = drop.snowPatches.slice();
    refresh(left);
    if (driver && driver.snowPatches === drop.snowPatches) transfer(driver, left);
  }

  function leave(car) {
    if (!driver || driver.car !== car) return;
    driver.uniform.setScalar(0);
    driver.gone = true;
    driver = null;
  }

  function impact(car, dv, hx, hz) {
    if (!driver || driver.car !== car) return;
    driver.x = car.position.x;
    driver.z = car.position.z;
    driver.yaw = car.heading;
    shake(driver, dv, hx, hz);
  }

  function slide(work, i, from, to, delay, dv, support = null) {
    if (work[i]) work[i].to = to;
    else work[i] = { from, to, t: -delay, duration: .37 + rand() * .29, dv, shed: 0, support };
  }

  function travel(c, dt) {
    const car = c.car;
    // Use world velocity (including tyre slip). Wind, a hard start, braking
    // and changes of direction loosen the coat. Standing still never does.
    const vx = Math.sin(car.heading) * car.speed + car.vx;
    const vz = Math.cos(car.heading) * car.speed + car.vz;
    const speed = Math.hypot(vx, vz);
    const dv = Math.min(dt * 12, Math.hypot(vx - c.vx, vz - c.vz));
    c.vx = vx; c.vz = vz;
    if (speed < .35 || !c.snow || c.exposure >= lastPatch || cityUniforms.uSnow.value <= 0) return;
    const before = c.exposure;
    c.exposure += dt * speed * (.55 + .045 * speed) + .55 * dv;
    for (let i = 0; i < 8; ++i) {
      if (before >= shedAt[i] || c.exposure < shedAt[i] || !c.snowPatches[i]) continue;
      const work = jobs.get(c) || [];
      slide(work, i, c.snowPatches[i], 0, .02, speed * .4);
      jobs.set(c, work);
    }
  }

  function shake(c, dv, hx = c.x, hz = c.z, otherKind, otherMatrix) {
    if (!(dv > .52) || c.gone || !BODY_SPECS[c.kind] || (c.snow ?? 1) <= 0 || cityUniforms.uSnow.value <= 0) return;
    // Localise by contact and impulse. A second hit can deepen a patch,
    // without starting the first slide over or bringing snow back.
    const dx = hx - c.x, dz = hz - c.z, cs = Math.cos(c.yaw), sn = Math.sin(c.yaw);
    const x = dx * cs - dz * sn, z = dx * sn + dz * cs;
    const coat = c.snowPatches ??= new Float32Array(8).fill(c.snow ?? 1);
    const work = jobs.get(c) || [];
    const support = otherMatrix && BODY_SPECS[otherKind] ? { matrix: otherMatrix, spec: BODY_SPECS[otherKind] } : null;
    for (let i = 0; i < 8; i++) {
      const d = Math.hypot(((i & 1 ? .51 : -.51) - x) * 1.28, band(i) - z);
      const loss = (dv - .32) * (.35 + .1 * rand()) / (1 + .47 * d * d);
      const to = Math.max(0, (work[i]?.to ?? coat[i]) - loss);
      if (coat[i] - to < .075) continue;
      slide(work, i, coat[i], to, .025 + d * .058 + rand() * .06, dv, support);
    }
    if (work.length) jobs.set(c, work);
  }

  function release(c, i, j) {
    const q = cityUniforms.uSnow.value;
    if (!(q > .08) || (!c.slot && !c.uniform)) return;
    const side = i & 1 ? 1 : -1, spec = BODY_SPECS[c.kind];
    const z = Math.max(spec.zRear + .25, Math.min(spec.zFront - .25, band(i) + (rand() - .5) * .76));
    const { y, edge } = surface(spec, z);
    const b = bits[next];
    next = (next + 1) % MAX;
    const r = (.021 + .1 * rand() ** 2) * Math.sqrt(q);
    Object.assign(b, { live: true, c, side, z, y, edge, x: edge * (.35 + .43 * rand()), t: 0,
      slide: .15 + .13 * rand(), speed: .52 + rand() * .95 + Math.min(j.dv * .09, .85),
      support: j.support, caught: false, r, w: .73 + rand() * .68, az: rand() * Math.PI, spin: (rand() - .5) * 17, rest: 0 });
  }

  // A piece may land on the other car. Keep that piece in its new
  // vehicle's frame until it has broken up, even as the car drives on.
  const inverse = new THREE.Matrix4(), local = new THREE.Vector3();
  function caught(b, dt) {
    const { matrix, spec } = b.support;
    local.set(b.x, b.y, b.z).applyMatrix4(inverse.copy(matrix).invert());
    if (local.z > spec.zFront - .1 || local.z < spec.zRear + .1 || Math.abs(local.x) > 1) return false;
    const { y, edge } = surface(spec, local.z);
    const drop = y - local.y;
    if (Math.abs(local.x) > edge || drop < -b.r * .2 || drop > .06 - b.vy * dt) return false;
    b.caught = true;
    b.x = local.x; b.y = y + b.r * .19; b.z = local.z;
    b.rest = dt;
    return true;
  }

  function update(dt) {
    if (driver) travel(driver, dt);
    if (!jobs.size && !mesh.count) return;
    for (const [c, work] of jobs) {
      if (c.gone) { jobs.delete(c); continue; }
      const coat = c.snowPatches;
      let pending = false, changed = false;
      for (let i = 0; i < work.length; i++) {
        const j = work[i];
        if (!j) continue;
        j.t += dt;
        if (j.t <= 0) { pending = true; continue; }
        const t = Math.min(1, j.t / j.duration);
        coat[i] = j.from + (j.to - j.from) * t * t * (3 - 2 * t);
        const loss = (j.from - coat[i]) * cityUniforms.uSnow.value;
        while (loss >= j.shed + .135) {
          release(c, i, j);
          j.shed += .135;
        }
        if (t === 1) work[i] = null;
        else pending = true;
        changed = true;
      }
      if (!pending) jobs.delete(c);
      if (changed) refresh(c);
    }

    // The chassis is animated below the car root. Place the sliding snow
    // using this frame's suspension pose, including before the first draw.
    if (driver) driver.car.chassisPivot.updateWorldMatrix(true, false);
    let n = 0;
    for (const b of bits) {
      if (!b.live) continue;
      if (b.c) {
        const c = b.c;
        if (c.gone) { b.live = false; b.c = b.support = null; continue; }
        const t = Math.min(1, (b.t += dt) / b.slide);
        const x = (b.x + (b.edge - b.x) * t * t) * b.side;
        chip.position.set(x, b.y + b.r * .22, b.z).applyMatrix4(c.mat);
        if (t === 1) {
          // Once the edge lets go the snow keeps some of the vehicle's
          // velocity. Gravity takes over, even if the vehicle stops.
          const m = c.mat.elements, speed = b.side * b.speed;
          b.x = chip.position.x; b.y = chip.position.y; b.z = chip.position.z;
          b.vx = c.vx * .64 + m[0] * speed + (rand() - .5) * .63;
          b.vz = c.vz * .64 + m[2] * speed + (rand() - .5) * .63;
          b.vy = m[1] * speed + rand() * .62;
          b.deck = c.deck ? c.g + c.y : null;
          if (c.car && !c.car.airborne && c.car.position.y > groundHeight(b.x, b.z) + 2) b.deck = c.car.position.y;
          b.t = 0; b.c = null;
        }
      } else if (!b.rest) {
        b.t += dt;
        b.x += b.vx * dt; b.z += b.vz * dt;
        b.y += (b.vy - 4.905 * dt) * dt;
        b.vy -= 9.81 * dt;
        if (!(b.support && b.vy < 0 && caught(b, dt))) {
          const floor = b.deck ?? groundHeight(b.x, b.z) + blockLift(b.x, b.z);
          if (b.y <= floor + b.r * .22 || b.t > 3) {
            b.y = floor + b.r * .19;
            b.rest = dt;
          }
        }
      } else if ((b.rest += dt) > 3.5) { b.live = false; b.support = null; continue; }
      if (!b.c) chip.position.set(b.x, b.y, b.z);
      if (b.caught) chip.position.applyMatrix4(b.support.matrix);
      const s = b.r * clamp(3.5 - b.rest);
      const tumble = b.rest || b.c ? 0 : b.t * b.spin;
      chip.rotation.set(tumble * .63, b.az, tumble, 'YXZ');
      chip.scale.set(s * b.w, s * (b.rest ? .24 : .37), s);
      chip.updateMatrix();
      mesh.setMatrixAt(n++, chip.matrix);
    }
    // Let the last clumps detach, then retire the driver until the next
    // snowy pickup. A bare car has no per-frame snow work.
    if (driver && !driver.snow && !n) driver = null;
    mesh.count = n;
    mesh.visible = n > 0;
    if (n) mesh.instanceMatrix.needsUpdate = true;
  }

  function reset() {
    if (driver) leave(driver.car);
    jobs.clear();
    for (const b of bits) { b.live = false; b.c = b.support = null; }
    mesh.visible = false;
    mesh.count = 0;
  }
  return { shake, update, reset, seat, park, leave, impact };
}
