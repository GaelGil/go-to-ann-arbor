// node Assets/Tools/check-steps.mjs
import assert from 'node:assert/strict';
import './offline-scene.mjs';
const THREE = await import('three/webgpu');
const { PersonRig, PERSON_BONES: B } = await import('../../Web/js/pedestrians.js');
const { ThirdPersonControllerManager } = await import('../../Web/js/controllers.js');
const { stairSpeed } = await import('../../Web/js/step-contact.js');
const { createShoeContacts } = await import('../../Web/js/shoe-contact.js');
const { soleField, STRIDE_MAP, PRESSURE } = await import('../../Web/js/sole-field.js');
const { entryTop, entryStair, onEntryStair, setEntrySolids } = await import('../../Web/js/houses.js');
globalThis.__menorahWatch?.unref();

// The ankle can be clear while the separate toe bone intersects a tread.
const v = new THREE.Vector3(), q = new THREE.Quaternion(), origin = new THREE.Vector3();
const sole = [-.078, -.045, 0, .04, .09, .13, .165, .192, .203];
function gap(rig, i, ground) {
  const ankle = i ? B.FOOT_R : B.FOOT_L, a = rig.pose;
  let clearance = Infinity;
  for (const t of sole) {
    const b = t <= .13 ? ankle : ankle + 1;
    const o = b * 8;
    v.copy(rig.bind[ankle]);
    v.y -= t > .2 ? .075 : t > .19 ? .079 : .08;
    v.z += t;
    v.applyQuaternion(q.fromArray(a, o)).multiplyScalar(a[o + 7]).add(origin.fromArray(a, o + 4));
    clearance = Math.min(clearance, v.y - ground(v.x, v.z));
  }
  return clearance;
}

function walk(fps, n, rate, down, yaw, start = 1.78, tread = .3) {
  // Approach a flight along +z. The top landing starts at the origin.
  const edge = -(n - 1) * tread, rise = .18;
  const steps = { n, y0: n * rise, tread, riser: rise, ux: 0, uz: -1, ox: 0, oz: 0 };
  // A porch landing can overhang the first tread by three centimetres.
  const lip = n > 1 ? -.03 : 0;
  const floor = (x, z) => z < edge ? 0 : z >= lip ? n * rise : (n + Math.floor(z / tread)) * rise;
  const flights = (x, z) => n > 1 && z >= edge && z < 0 ? steps : null;
  const heading = (down ? Math.PI : 0) + yaw, sin = Math.sin(heading), cos = Math.cos(heading);
  const rig = new PersonRig({ scale: 1, seed: 4.2 });
  const pos = new THREE.Vector3(0, 0, down ? start : edge - start);
  const p = { position: pos, heading, speed: 0, rig };
  const environment = { stairAt: flights };
  const at = (_, x, z) => floor(x, z);
  rig.soleFloor = floor;
  rig.reset(pos.x, pos.z, heading, at, environment);
  let worst = 0, mid = 0, air = 0, crossed = false;
  for (let j = 1; j <= fps * 11; j++) {
    const requested = stairSpeed(p, rate, flights);
    p.speed += Math.max(-12 / fps, Math.min(5.5 * requested / (fps * 8.2), requested - p.speed));
    pos.x += sin * p.speed / fps;
    pos.z += cos * p.speed / fps;
    rig.update(1 / fps, pos.x, pos.z, heading, at, environment);
    for (const [i, f] of rig.feet.entries()) {
      const d = gap(rig, i, floor);
      if (!f.swing && f.contact > .6) {
        worst = Math.min(worst, d);
        air = Math.max(air, d);
      } else mid = Math.min(mid, d);
    }
    if (down ? pos.z < edge - 1.5 : pos.z > 1.5) {
      crossed = true;
      break;
    }
  }
  assert(crossed);
  assert(worst > -.01 && mid > -.025, 'Shoe below ground ' + [worst, mid]);
  if (rate < 2) assert(air < .04, 'Planted shoe too high ' + air);
  return [worst, mid];
}

// A walkable flight should never exempt an entire spatial cell
// from house-wall collision. An unreachable tread has no support.
const run = { minX: 1, maxX: 3, minZ: 1, maxZ: 2.2, obb: { cx: 2, cz: 1.6, hx: 1, hz: .6, cs: 1, sn: 0 },
  walk: { stair: true, ox: 2, oz: 1, ux: 0, uz: 1, n: 5, riser: .18, tread: .3, y0: .9 } };
setEntrySolids([run], true);
assert(!onEntryStair(4, 1.1, 0));
assert(!onEntryStair(2, 1.1, 0));
assert.equal(entryStair(2, 1.45, .2), run.walk);
assert.equal(entryTop(2, 1.1, .36), .72);
assert.equal(entryTop(2, 1.1, 0), -Infinity);
setEntrySolids([run], false);
assert.equal(entryStair(2, 1.45, .2), null);

let walks = 0, plant = 0, sweep = 0;
for (const n of [1, 4, 9]) for (const tread of n === 1 ? [.3] : [.24, .298, .34]) {
  for (const fps of [24, 60, 120]) for (const yaw of [0, .29, .61]) {
    for (const down of [false, true]) for (const rate of [1.65, 8.2]) for (const start of [.72, 1.21, 2.23, 3.33]) {
      const [a, b] = walk(fps, n, rate, down, yaw, start, tread);
      plant = Math.max(plant, -a);
      sweep = Math.max(sweep, -b);
      walks++;
    }
  }
}
console.log(walks, 'curb and stair crossings at 24/60/120 Hz. Worst sole penetration in mm',
  Math.ceil(plant * 1000), 'planted,', Math.ceil(sweep * 1000), 'swinging');

// Test the skinned knees as well as the targets. On a slope both feet
// used to stay on the right side while the folded knee flipped across.
const { STADIUM, N, AISLE_EVERY, WALL_TOP, SEAT_TOP, RIM_Y, AISLE_IN, CONCOURSE,
  STADIUM_ROWS, RIM_STEPS, stadiumTread, radiiAt, carSurface } = await import('../../Web/js/stadium-shape.js');
const support = (x, z) => stadiumTread(x, z) ?? carSurface(x, z);
const bowl = (_, x, z) => support(x, z);
const venue = { stairAt: () => null };
function side(rig, bone, pos, sn, cs) {
  const o = bone * 8, a = rig.pose;
  v.copy(rig.bind[bone]).applyQuaternion(q.fromArray(a, o)).multiplyScalar(a[o + 7]).add(origin.fromArray(a, o + 4));
  return (v.x - pos.x) * cs - (v.z - pos.z) * sn;
}
let knees = 1, feet = 1, worst = 0;
function aisle(k, fps, down, angle = 0) {
  const a = (k + .5) * 2 * Math.PI / N, [inside, outside] = radiiAt(a);
  const r = down ? outside - CONCOURSE - 3 : inside + AISLE_IN + 2;
  const heading = Math.PI / 2 - a + (down ? Math.PI : 0) + angle;
  const sn = Math.sin(heading), cs = Math.cos(heading);
  const pos = new THREE.Vector3(STADIUM.cx + r * Math.cos(a), 0, STADIUM.cz + r * Math.sin(a));
  const rig = new PersonRig({ scale: 1, seed: 4.2 });
  const p = { rig, position: pos, heading, speed: 0 };
  rig.soleFloor = support;
  rig.reset(pos.x, pos.z, heading, bowl, venue);
  const start = support(pos.x, pos.z);
  for (let j = 0; j < fps * 7; j++) {
    pos.y = carSurface(pos.x, pos.z);
    const requested = stairSpeed(p, 8.2, venue.stairAt);
    p.speed += Math.max(-12 / fps, Math.min(5.5 * requested / (fps * 8.2), requested - p.speed));
    pos.x += sn * p.speed / fps;
    pos.z += cs * p.speed / fps;
    rig.update(1 / fps, pos.x, pos.z, heading, bowl, venue);
    const sep = (l, r) => side(rig, l, pos, sn, cs) - side(rig, r, pos, sn, cs);
    knees = Math.min(knees, sep(B.SHIN_L, B.SHIN_R));
    feet = Math.min(feet, sep(B.FOOT_L, B.FOOT_R));
    if (!angle) worst = Math.min(worst, gap(rig, 0, support), gap(rig, 1, support));
  }
  if (!angle) assert((support(pos.x, pos.z) - start) * (down ? -1 : 1) > 4, 'Must still run on the steps');
}
for (let k = 0; k < N; k += AISLE_EVERY) {
  // Centre of each drawn tread, including the steps through the fascia.
  for (let i = 0; i < STADIUM_ROWS + RIM_STEPS - 1; i++) {
    const cap = i >= STADIUM_ROWS - 1;
    const t = (cap ? STADIUM_ROWS - 1 + (i - STADIUM_ROWS + 1.5) / RIM_STEPS : i + .5) / STADIUM_ROWS;
    const height = cap ? SEAT_TOP + (RIM_Y - SEAT_TOP) * (i - STADIUM_ROWS + 1) / RIM_STEPS
      : WALL_TOP + (SEAT_TOP - WALL_TOP) * (i + 1) / STADIUM_ROWS;
    let x = STADIUM.cx, z = STADIUM.cz;
    for (const j of [k, k + 1]) {
      const r = (STADIUM.rIn[j] + AISLE_IN) * (1 - t) + (STADIUM.rOut[j] - CONCOURSE) * t;
      x += Math.cos(j * Math.PI * 2 / N) * r * .5;
      z += Math.sin(j * Math.PI * 2 / N) * r * .5;
    }
    assert(Math.abs(stadiumTread(x, z) - height) < 1e-6);
  }
  for (const down of [false, true]) {
    for (const fps of [24, 60, 120]) aisle(k, fps, down);
    for (const yaw of [-.4, .4]) aisle(k, 30, down, yaw);
  }
}
console.log('Stadium, minimum knee and ankle spacing and worst penetration (mm)', ...[knees, feet, -worst].map(x => Math.round(1000 * x)));
assert(knees > .10 && feet > .10 && worst > -.025);

// The landing pose still has most of the airborne blend. A running
// shoe can already be off the ground by the time that blend ends.
const scene = new THREE.Scene(), contacts = createShoeContacts(scene);
const shadows = scene.getObjectByName('ShoeContacts');
const snow = new Uint8Array(STRIDE_MAP * STRIDE_MAP * 4);
function jump(fps, speed) {
  const rig = new PersonRig({ seed: 4.2 }), field = soleField();
  const position = new THREE.Vector3(), person = { position, rig };
  const cm = { activeMode: 'person', entities: { person }, nearColliders: () => [] };
  const floor = () => 0, dt = 1 / fps;
  rig.reset(0, 0, 0, floor);
  for (const foot of rig.feet) field.add(foot, rig.s);
  for (let i = 1; i <= fps; i++) {
    const t = i * dt, air = Math.max(0, 5.2 * t - 7.25 * t * t);
    person.jumping = air > .005;
    position.set(0, air, speed * t);
    rig.update(dt, 0, position.z, 0, floor, null, air);
    contacts.update(cm, [], position, t);
    if (!person.jumping) break;
    assert.equal(shadows.count, 0);
    assert.equal(rig.landImpact, 0);
  }
  assert.ok(rig.landImpact > 0 && rig.airBlend > .2);
  assert.equal(shadows.count, speed ? 1 : 2);
  for (const foot of rig.feet) {
    assert.equal(field.add(foot, rig.s, rig.landImpact), !foot.swing, 'only stamp planted soles');
    assert.equal(field.add(foot, rig.s), false, 'standing on a print must not stamp it again');
  }
  // Check for extra pressure at the landing site in the actual tread map.
  snow.fill(0);
  field.paint(snow, 0, 0, position.z);
  let peak = 0;
  for (let k = 0; k < snow.length; k += 4) peak = Math.max(peak, snow[k]);
  assert.ok(peak > Math.round(255 / PRESSURE), 'a landing is deeper than a normal step');
  field.advance(80);
  assert.equal(field.near(position), false, 'the landing fades away with ordinary steps');
  rig.update(dt, 0, position.z + speed * dt, 0, floor);
  assert.equal(rig.landImpact, 0);
}
for (const fps of [20, 30, 60, 120]) for (const speed of [0, 4, 8.2]) jump(fps, speed);
contacts.dispose();
console.log('Snow landings in place, jogging and sprinting at 20/30/60/120 Hz.');

// Exercise real input, movement and stamina together on level ground.
for (const fps of [20, 30, 60, 120]) {
  const p = { position: new THREE.Vector3(), speed: 0, heading: 0, verticalVel: 0, jumpPrep: 0,
    cameraTargetOffset: new THREE.Vector3(), chaseDistance: 0, chaseHeight: 0 };
  const cm = Object.assign(Object.create(ThirdPersonControllerManager.prototype), {
    entities: { person: p }, keys: {}, resolveHorizontalCollision() {}, groundShadow() {},
    getGroundHeight: () => 0, personRoof: () => 0
  });
  function step(seconds, keys) {
    cm.keys = keys;
    for (let i = 0; i < Math.round(seconds * fps); i++) cm.updatePerson(1 / fps);
  }
  const walk = { forward: 1 }, run = { forward: 1, boost: true };
  step(2, walk);
  assert(p.speed >= 1.5 && p.speed < 2);
  const walking = p.speed, s = p.stamina;
  step(1, { forward: .5 });
  assert.equal(p.speed, walking / 2);
  step(1, { boost: true });
  assert.equal(p.speed, 0);
  step(1, { backward: 1, boost: true });
  assert(p.speed < 0 && p.speed > -walking);
  assert.equal(s.left, 1);
  step(3, run);
  assert(s.running && p.speed === 8.2 && s.left < .84 && s.left > .74);
  step(.2, { ...run, up: true });
  assert(p.jumping && p.speed === 8.2);
  step(1, run);
  assert(!p.jumping);
  step(11, run);
  assert(s.empty && !s.running && p.speed === walking && s.left > 0);
  step(1, run);
  assert.equal(p.speed, walking, 'no repeated acceleration on empty');
  step(1, walk);
  const rested = s.left;
  step(1, run);
  assert(p.speed > 5 && s.left < rested);
  step(10, walk);
  assert(!s.running && s.left === 1);
  cm.resolveHorizontalCollision = pos => { pos.z = p.prevZ; };
  step(2, run);
  assert(!s.running && p.speed === 0 && s.left === 1);
  p.sled = {};
  step(1, run);
  assert(!s.available && !s.running);
}
console.log('Walk, analog input, running jumps, stamina, stops and rest at 20/30/60/120 Hz.');
