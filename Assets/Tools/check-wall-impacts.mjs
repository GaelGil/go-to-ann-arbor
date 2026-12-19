// node Assets/Tools/check-wall-impacts.mjs
// Hit a thin face on flat ground using the player's normal collision path.
import assert from 'node:assert/strict';
import './offline-scene.mjs';

const motion = { matches: false };
globalThis.matchMedia = () => motion;
const THREE = await import('three/webgpu');
const { ThirdPersonControllerManager } = await import('../../Web/js/controllers.js');
const { tumbleBody, tumbleHooks, tumbleFootprint, kickWallTumble } = await import('../../Web/js/car-tumble.js');
const { groundHeight } = await import('../../Web/js/terrain.js');
const { createTrafficSystem } = await import('../../Web/js/traffic.js');
const { createWallDebris } = await import('../../Web/js/wall-debris.js');
const { createSkidEffects } = await import('../../Web/js/skid-effects.js');
const { CityAudioSystem } = await import('../../Web/js/audio-system.js');
globalThis.__menorahWatch?.unref();

const x = 885, z = 5904, y = groundHeight(x, z);
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, a + ' vs ' + b);
const mph = 0.44704;
function hit(speed, { kind = 'supercar', angle = 0, yaw = 0, polygon = false, box = false, edge = 0, object, car, effects } = {}) {
  const sn = Math.sin(yaw), cs = Math.cos(yaw), a = angle * Math.PI / 180;
  const pt = (u, v) => ({ x: x + cs * u + sn * v, z: z - sn * u + cs * v });
  const face = { minX: x - 101, maxX: x + 101, minZ: z - 101, maxZ: z + 101, minY: y - 1, maxY: y + 20,
    wall: { look: 'brick', hex: 0x923113 }, ...object };
  const lo = edge > 0 ? edge : -100, hi = edge < 0 ? edge : 100;
  const center = pt((lo + hi) * .5, .075);
  if (box) Object.assign(face, { minX: x + lo, maxX: x + hi, minZ: z, maxZ: z + .15 });
  else if (polygon) face.polygon = { outer: [pt(lo, 0), pt(hi, 0), pt(hi, .15), pt(lo, .15)], holes: [] };
  else face.obb = { cx: center.x, cz: center.z, hx: (hi - lo) * .5, hz: .075, sn, cs };
  const body = tumbleBody(kind), boxW = body.size[0] * .5, boxL = body.size[2] * .5;
  const start = pt(0, .06 - boxW * Math.abs(Math.sin(a)) - boxL * Math.abs(Math.cos(a)));
  const c = { type: 'car', kind, heading: yaw + a, speed: speed * mph, boxW, boxL, vx: 0, vz: 0,
    position: new THREE.Vector3(start.x, y, start.z), drive: { mass: 1550 }, ...car };
  const impacts = [];
  const cm = Object.assign(Object.create(ThirdPersonControllerManager.prototype), {
    activeMode: 'car', entities: { car: c }, keys: {}, carLook: { kind, hex: 0xffce00 },
    colliders: [face], getGroundHeight: () => y, isPointOnSidewalk: () => false, ...effects
  });
  cm.setCollisionListener(e => impacts.push({ ...e }));
  cm.resolveHorizontalCollision(c.position, 1.35, c);
  return { cm, c, t: c.tumble, impacts, sn, cs };
}

// A parking bump, the existing low-speed wall hop and a fast scrape.
const nudge = hit(9);
assert.ok(!nudge.t && !nudge.cm.hitStop && !nudge.c.lastCollisionSpark.wall);
const slow = hit(25);
near(slow.t.v.z, -25 * mph * .18);
near(slow.t.v.y, 1 + (25 * mph - 11) * 2.2 / 30);
assert.ok(!slow.t.launchSpeed && !slow.cm.hitStop && slow.cm.jolt === 1);
assert.ok(!hit(40).t.launchSpeed && hit(41).t.wallImpact);
const skim = hit(180, { angle: 84 });
assert.ok(!skim.t && skim.c.speed > 70 && !skim.cm.hitStop && skim.cm.jolt <= 1);
const back = hit(-115, { angle: 180 });
assert.ok(back.t.v.z < 0 && back.t.w.x > 0 && back.t.v.y > 5);
const left = hit(175, { angle: -19 }), right = hit(175, { angle: 19 });
near(left.t.v.x, -right.t.v.x);
near(left.t.w.y, -right.t.w.y);
near(left.t.w.z, -right.t.w.z);
assert.ok(right.t.v.x > 5 && right.t.v.z < -5 && Math.abs(right.t.w.y) > 1);

// Clip just one end of the bumper. Both the kick and the effects should
// come from that end, even if the car was driving square to the wall.
for (const shape of [{ polygon: true, yaw: .74 }, { yaw: .74 }, { box: true }]) {
  for (const edge of [-.48, .48]) {
    const { c, t, sn, cs, impacts } = hit(145, { ...shape, edge });
    const spark = c.lastCollisionSpark;
    const offset = Math.sign(edge) * (c.boxW + Math.abs(edge)) * .5;
    near((spark.x - x) * cs - (spark.z - z) * sn, offset);
    near(impacts[0].x, spark.x); near(impacts[0].z, spark.z);
    assert.ok(t.w.y * edge > .5);
  }
}
let sprays = 0;
const combo = hit(150, { effects: { _smashAt: performance.now(), _smashSpeed: 12,
  wallDebris: { smash() {}, smashCar() { sprays++; } } } });
assert.ok(combo.cm.hitStop && sprays === 1, 'a recent scrape must not mask a heavy impact');
const concrete = hit(150, { box: true, object: { wall: null, solid: true }, effects: {
  wallDebris: { smash() { assert.fail('untagged walls have no cladding'); }, smashCar() { sprays++; } }
} });
assert.ok(concrete.t.wallImpact && concrete.cm.hitStop && sprays === 2);

// Poles, fences, barriers and bikes keep their own contact paths.
for (const opts of [{ object: { thin: true } }, { object: { barrier: true } },
  { object: { wall: null, maxY: y + .6 } }, { car: { bike: true } }, { car: { trailer: {} } }]) {
  const { c, cm, t, impacts } = hit(160, opts);
  assert.ok(!t?.launchSpeed && !cm.hitStop && !c.lastCollisionSpark?.wall && impacts[0].kind === 'building');
}

let slams = 0, cases = 0;
tumbleHooks.slam = () => slams++;
const point = new THREE.Vector3();
for (const kind of ['supercar', 'sedan', 'suv', 'pickup', 'van', 'buggy']) {
  for (const hz of [20, 30, 60, 120]) {
    for (const [speed, angle] of [[60, 0], [60, 45], [105, -27], [150, 0], [200, 0], [200, 5], [200, -34]]) {
      const { cm, c, t, sn, cs } = hit(speed, { kind, angle, yaw: .48, polygon: hz === 30 || hz === 120 });
      const label = [kind, hz, speed, angle].join(' ');
      const normal = speed * mph * Math.cos(angle * Math.PI / 180);
      assert.ok(t.wallImpact && t.v.x * sn + t.v.z * cs < 0 && t.v.y > 0, label);
      assert.ok(cm.jolt > 1 && cm.jolt <= 4 && !!cm.hitStop === (normal > 42), label);
      let high = 0, up = 1;
      slams = 0;
      const { size, h } = t.body;
      for (let i = 0; i < hz * 13 && c.tumble; i++) {
        cm.tumbleStep(c, 1 / hz);
        high = Math.max(high, t.p.y - y - h);
        up = Math.min(up, point.set(0, 1, 0).applyQuaternion(t.q).y);
        for (let j = 0; j < 8; j++) {
          point.set((j & 1 ? .5 : -.5) * size[0], (j & 2 ? size[1] : 0) - h,
            (j & 4 ? 1 : -1) * (size[2] / 2 - .25)).applyQuaternion(t.q).add(t.p);
          assert.ok((point.x - x) * sn + (point.z - z) * cs < .02 && point.y > y - .055, label);
        }
      }
      assert.ok(!c.tumble && !c.airborne && high <= 5, label);
      near(c.position.y, y);
      if (speed === 200 && !angle) assert.ok(high > 4 && up < -.8 && slams > 0, label);
      cases++;
    }
  }
}
tumbleHooks.slam = null;
motion.matches = true;
assert.ok(!hit(200).cm.hitStop);
motion.matches = false;

// Exercise the actual pools, including delivery through traffic's spark queue.
// A second wall in the path of the recoil must stop the tumbling car too.
const yard = new THREE.Group(), camera = new THREE.PerspectiveCamera();
const wallDebris = createWallDebris(yard), skidEffects = createSkidEffects(yard);
let seed = 4321;
Math.random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
const traffic = createTrafficSystem(new THREE.Group(), [], [], [], []);
for (const v of traffic.cars) { v.edge = null; v.held = true; }
const debris = yard.getObjectByName('WallDebris');
const smoke = yard.getObjectByName('SkidEffects').children.find(m => m.geometry?.attributes.fade);
const sparks = traffic.group.getObjectByName('CollisionSparks');
const pools = [debris, smoke, sparks];
const stores = pools.map(m => [m.geometry, m.material, m.instanceMatrix.array]);
const pivot = new THREE.Group();
pivot.position.set(x, y, z - 2.28);
const textureID = new THREE.Texture().id, materialID = new THREE.MeshBasicMaterial().id;
const crash = hit(200, { car: { chassisPivot: pivot }, effects: { wallDebris, skidEffects } });
const { cm, c } = crash;
near(cm.hitStop, .05);
assert.equal(crash.impacts[0].kind, 'wall');
assert.ok(c.lastCollisionSpark.wall);
globalThis.document = undefined;
traffic.update(.016, 1, c.position, c, 'car');
wallDebris.update(.016);
skidEffects.update(.016, c, false, camera);
assert.ok(debris.count >= 85 && sparks.count >= 80 && smoke.count >= 20);
for (const mesh of pools) {
  for (let i = 0; i < mesh.count; i++) assert.ok(mesh.instanceMatrix.array[i * 16 + 14] < z, mesh.name + ' inside wall');
}
const color = new THREE.Color();
assert.ok(Array.from({ length: debris.count }, (_, i) => {
  debris.getColorAt(i, color);
  return color.getHex();
}).includes(cm.carLook.hex));
assert.equal(new THREE.Texture().id, textureID + 1);
assert.equal(new THREE.MeshBasicMaterial().id, materialID + 1);

const other = { minX: x - 30, maxX: x + 30, minY: y - 1, maxY: y + 20, minZ: z - 11, maxZ: z - 10.85 };
cm.colliders.push(other);
cm._colliderCells = null;
let nearest = 0;
for (let i = 0; i < 260 && c.tumble; i++) {
  cm.tumbleStep(c, .05);
  nearest = Math.max(nearest, z - c.position.z);
  pivot.position.copy(c.position);
  skidEffects.update(.05, c, false, camera);
}
assert.ok(nearest > 7 && nearest < 9 && !c.tumble, 'no tunneling on rebound');
for (let i = 0; i < 37; i++) skidEffects.update(.05, c, false, camera);
assert.ok(smoke.count > 0 && smoke.count < 20, 'resting car still steaming');
c.position.x += 50;
for (let i = 0; i < 40; i++) {
  skidEffects.update(.05, c, false, camera);
  traffic.update(.05, 2 + i * .05, c.position, null, 'person');
}
for (let i = 0; i < 800; i++) wallDebris.update(.05);
assert.equal(smoke.count + debris.count + sparks.count, 0, 'teleport clears steam and all effects expire');
pools.forEach((m, i) => {
  assert.ok(m.geometry === stores[i][0] && m.material === stores[i][1] && m.instanceMatrix.array === stores[i][2]);
});
for (const fn of [kickWallTumble, tumbleFootprint]) {
  assert.doesNotMatch(fn.toString(), /\bnew\b|=>|\.clone\(|\bof\s*\[|=\s*[\[{]\s*[\]}]/);
}

globalThis.document = { hidden: false };
const sounds = [];
const audio = Object.assign(Object.create(CityAudioSystem.prototype), {
  ready: true, enabled: true, haveListener: true, context: { state: 'running', currentTime: 0 },
  listener: { x, y, z }, sources: { controllers: cm }, collisionPairs: new WeakMap(), collisionSequence: 0,
  emit(kind, source, options) { sounds.push([kind, options.heavy]); return true; }
});
for (const strike of [slow, skim, hit(115), crash]) audio.crash(strike.impacts[0]);
assert.deepEqual(sounds.map(s => s[0]), ['crash', 'crash', 'crash', 'crash']);
assert.ok(!sounds[0][1] && !sounds[1][1] && sounds[2][1] > 0 && sounds[2][1] < 1 && sounds[3][1] === 1);
console.log(`Wall impacts passed. ${cases} rollouts, light bumps, scrapes, reverse, secondary hits, effects, audio and cleanup.`);
