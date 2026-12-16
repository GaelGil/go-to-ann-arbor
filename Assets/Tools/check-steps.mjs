// node Assets/Tools/check-steps.mjs
import assert from 'node:assert/strict';
import './offline-scene.mjs';
const THREE = await import('three/webgpu');
const { PersonRig, PERSON_BONES: B } = await import('../../Web/js/pedestrians.js');
const { stairSpeed } = await import('../../Web/js/step-contact.js');
const { createShoeContacts } = await import('../../Web/js/shoe-contact.js');
const { soleField, STRIDE_MAP } = await import('../../Web/js/sole-field.js');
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
  let impact = 0;
  for (let k = 2; k < snow.length; k += 4) impact += snow[k];
  assert.ok(impact > 0);
  field.advance(80);
  assert.equal(field.near(position), false, 'the landing fades away with ordinary steps');
  rig.update(dt, 0, position.z + speed * dt, 0, floor);
  assert.equal(rig.landImpact, 0);
}
for (const fps of [20, 30, 60, 120]) for (const speed of [0, 4, 8.2]) jump(fps, speed);
contacts.dispose();
console.log('Snow landings in place, jogging and sprinting at 20/30/60/120 Hz.');
