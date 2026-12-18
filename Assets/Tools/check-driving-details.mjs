// node Assets/Tools/check-driving-details.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import './offline-scene.mjs';
const THREE = await import('three/webgpu');
const { BODY_SPECS, carLayout } = await import('../../Web/js/cars.js');
const { WIPER, windscreenSweep } = await import('../../Web/js/cockpit-layout.js');

// Signed distance to the driver's rounded glass seal in cars.js.
// Both blades are symmetric, so test one side at full width.
const join = (a, b) => Math.max(a, b) + Math.max(.052 - Math.abs(a - b), 0) ** 2 / (.052 * 4);
for (const spec of Object.values(BODY_SPECS)) {
  const shape = carLayout(spec), { base, scale, stop } = windscreenSweep(shape);
  const span = spec.cabin.cowl - spec.cabin.roofFront, w = shape.belt.cowl.x, dw = shape.rail.front.x - w;
  assert(stop > 1.25 && stop < 1.62 && scale > 0, spec.name);
  let gap = Infinity;
  for (let i = 0; i <= 120; i++) {
    const a = WIPER.park + (stop - WIPER.park) * i / 120;
    for (const r of [0, .16, .414, .447, .48, WIPER.tip]) for (const side of [-1, 1]) {
      const q = side * (r > .4 && r < .5 ? .015 : r < .159 ? .005 : .008);
      const x = w * (WIPER.pivot - r * Math.cos(a) + q * Math.sin(a));
      const h = base + (r * Math.sin(a) + q * Math.cos(a)) / scale;
      const pillar = (x - w - dw * h) / Math.hypot(1, dw / span) + .011;
      const d = join(join(.036 - (1 - h) * span, pillar), .041 - h * span);
      gap = Math.min(gap, -d, x);
    }
  }
  assert(gap > 0, `${spec.name} blade crossed the seal by ${-gap}`);
}

// Drop off a roof with a hard nose-first landing, including a roll either
// way. Project the tyre treads into the moving body at every substep.
const { stepSuspension } = await import('../../Web/js/car-suspension.js');
for (const spec of Object.values(BODY_SPECS)) {
  const body = carLayout(spec).body, local = new THREE.Matrix4(), tread = new THREE.Vector3();
  for (const rollVel of [-2, 0, 2]) {
    const c = { chassisPivot: new THREE.Group(), bodySpec: spec, pitchVel: 3, rollVel, heaveY: 0, heaveVel: -4 };
    const pivot = c.chassisPivot;
    let drop = 0, rebound = 0;
    for (let i = 0; i < 180; ++i) {
      stepSuspension(c, 0, 0, false, 1 / 120);
      drop = Math.max(drop, -c.heaveY);
      rebound = Math.max(rebound, c.heaveY);
      pivot.position.y = c.heaveY;
      pivot.updateMatrix();
      local.copy(pivot.matrix).invert();
      for (const side of [-1, 1]) for (const axle of [-1, 1]) {
        tread.set(side * (spec.wheelX + .22 * spec.wheelRadius), 2 * spec.wheelRadius, axle * spec.wheelZ).applyMatrix4(local);
        assert(tread.y < body(tread.z).yE - .01, spec.name + ' tyre above wing on landing');
      }
    }
    assert(drop > .01 && rebound > .001, spec.name + ' suspension should compress and rebound');
    assert(Math.abs(c.heaveY) + Math.abs(pivot.rotation.x) + Math.abs(pivot.rotation.z) < .001, spec.name + ' should settle');
  }
}

const { buildCurbCarts } = await import('../../Web/js/curb-carts.js');
const { blockAt, nearestRoads } = await import('../../Web/js/city-config.js');
const { setDistricts } = await import('../../Web/js/districts.js');
const { blockLift } = await import('../../Web/js/wheel-support.js');
const { groundHeight } = await import('../../Web/js/terrain.js');
globalThis.__menorahWatch?.unref();
const data = name => JSON.parse(readFileSync(new URL('../../Web/data/' + name + '.json', import.meta.url), 'utf8'));
setDistricts(data('districts'));
const routes = data('collection-days'), houses = data('addresses');
const now = Date.now, matrix = new THREE.Matrix4();
try {
  // Friday routes with winter bins and again during leaf collection.
  for (const month of [11, 9]) {
    Date.now = () => Date.UTC(2026, month, month === 9 ? 30 : 18, 17);
    const { obstacles } = buildCurbCarts(new THREE.Group(), routes, houses);
    let carts = 0, bags = 0;
    for (const { x, z, yaw, r, parts: [mesh, i] } of obstacles) {
      const near = nearestRoads(x, z, 16)[0];
      if (!near || (near.road.name || near.road.raw) !== 'Miller Ave' || Math.cos(yaw) < .3 ||
          Math.abs(near.dist - near.road.w / 2) > 3) continue;
      const bag = r < .3;
      if (bag) bags++; else carts++;
      mesh.getMatrixAt(i, matrix);
      const p = new THREE.Vector3().setFromMatrixPosition(matrix);
      assert(Math.hypot(p.x - x, p.z - z) < .001, 'collider on the bin');
      assert(Math.abs(p.y - groundHeight(x,z) - blockLift(x,z)) < .001, 'sits on the verge');
      for (const a of [-1, 1]) for (const b of [-1, 1]) {
        p.set(a * (bag ? .21 : .339), 0, b * (bag ? .21 : .411)).applyMatrix4(matrix);
        assert(blockAt(p.x, p.z), `Miller cart corner over the road at ${p.x}, ${p.z}`);
      }
    }
    assert(carts > 100, 'keep the pickup route');
    assert(month === 9 ? bags > 0 : bags === 0, 'seasonal leaf collection');
  }
} finally { Date.now = now; }
// The walking lamps are a pair of shared batches, with the hot spot
// fixed to the actual moving brow and the light footprint ahead of it.
{
  const { createHeadlamps } = await import('../../Web/js/crowd-props.js');
  const { PersonRig } = await import('../../Web/js/pedestrians.js');
  const lights = createHeadlamps(2), [heads,beams] = lights.meshes;
  const rig = new PersonRig({scale:.96, female:true});
  const floor = () => .18;
  const head = new THREE.Matrix4(), lens = new THREE.Matrix4(), pool = new THREE.Matrix4();
  for (const dark of [false, true, false]) {
    lights.begin(dark ? 1.55 : .24);
    for (const yaw of [0,Math.PI/2,Math.PI]) {
      rig.reset(1,2,yaw,floor);
      rig.update(.04,1,2,yaw,floor,null,0,true);
      lights.add({rig},16,floor);
    }
    lights.end();
    assert.equal(heads.count,dark ? 2 : 0);
    assert.equal(beams.count,dark ? 6 : 0);
    for (let i=0; i<heads.count; i++) {
      heads.getMatrixAt(i,head);
      beams.getMatrixAt(i*3,lens);
      beams.getMatrixAt(i*3+2,pool);
      const from = new THREE.Vector3().setFromMatrixPosition(lens);
      assert(from.distanceTo(new THREE.Vector3(0,.163,.135).applyMatrix4(head)) < .0001);
      const spot = new THREE.Vector3().setFromMatrixPosition(pool);
      assert(Math.abs(spot.y-.216) < .001);
      assert(spot.sub(from).dot(new THREE.Vector3(0,0,1).transformDirection(head)) > 1);
    }
  }
}
// All three mirrors sample a single throttled draw. It must leave
// the sun, the car and the main target alone, even on a failed draw.
{
  const { mirrorKit } = await import('../../Web/js/driving-mirrors.js');
  const { TIER } = await import('../../Web/js/device-tier.js');
  const tier = TIER.name;
  try {
    for (const name of ['phone','slow','light','full']) {
      TIER.name = name;
      const kit = mirrorKit(), rear = kit.rear;
      if (name === 'phone' || name === 'slow') {
        assert.equal(rear,null);
        continue;
      }
      const chassisPivot = new THREE.Group(), mesh = new THREE.Group();
      const car = { chassisPivot, mesh, cockpit:{layout:{eye:{y:1.2,z:.13}}}, position:chassisPivot.position, speed:0 };
      chassisPivot.rotation.y = Math.PI/2;
      chassisPivot.updateMatrixWorld();
      const scene = new THREE.Scene(), main = {}, shadow = {autoUpdate:true,needsUpdate:true};
      let target = main, draws = 0, fail = false;
      const renderer = {
        samples:4, setRenderTarget(t) { target=t; }, getRenderTarget() { return target; },
        render(s,camera) {
          assert.equal(s,scene);
          assert.equal(target,rear.target);
          assert.equal(target.samples,this.samples);
          assert(target.width > 600 && target.height > 200);
          assert(!mesh.visible && !shadow.autoUpdate && !shadow.needsUpdate);
          assert(camera.getWorldDirection(new THREE.Vector3()).x < -.999);
          if (fail) throw Error('interrupted');
          draws++;
        }
      };
      const draw = t => rear.render(renderer,scene,car,shadow,t);
      assert.equal(rear.target.width,1);
      draw(0); draw(16);
      assert.equal(draws,1);
      assert.equal(rear.active.value,1);
      assert.equal(target,main);
      assert(mesh.visible && shadow.autoUpdate && shadow.needsUpdate);
      chassisPivot.position.x = 350;
      chassisPivot.updateMatrixWorld();
      draw(24);
      assert.equal(draws,2,'no stale image on arrival');
      kit.update({activeMode:'car',viewInside:false});
      assert.equal(rear.active.value,0);
      draw(32);
      assert.equal(draws,3,'fresh view on returning to the cockpit');
      fail = true;
      mesh.visible = shadow.autoUpdate = false;
      assert.throws(()=>draw(160),/interrupted/);
      assert.equal(target,main);
      assert(!mesh.visible && !shadow.autoUpdate && shadow.needsUpdate);
      rear.target.dispose();
    }
  } finally { TIER.name = tier; }
}
console.log('Passed windscreen sweeps, landing clearance, north Miller curb clearances, walking headlamps and cockpit mirrors');
