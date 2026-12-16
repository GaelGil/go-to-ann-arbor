// node Assets/Tools/check-park-impacts.mjs
import assert from 'node:assert/strict';
import './offline-scene.mjs';
const THREE = await import('three/webgpu');
const { cityUniforms } = await import('../../Web/js/tsl-materials.js');
const { parkFixtures } = await import('../../Web/js/park-fixtures.js');
const { createKnockdowns } = await import('../../Web/js/knockdowns.js');
const { groundHeight } = await import('../../Web/js/terrain.js');
const { blockLift } = await import('../../Web/js/wheel-support.js');
const { createSeats, seatInPlace } = await import('../../Web/js/seats.js');
const { ThirdPersonControllerManager } = await import('../../Web/js/controllers.js');
globalThis.__menorahWatch?.unref();

const clear = (x, z) => groundHeight(x, z) + blockLift(x, z);
const position = new THREE.Vector3(), m = new THREE.Matrix4();
const kinds = { bench: ['bench', .91, .273, .6], picnic: ['table', .944, .754, .8], trash: ['trash', .3, .3, .3] };
const x = 462.1, z = -1112.4;

function place(kit, kind, wall = false) {
  const [name, hx, hz, r] = kinds[kind], baseY = clear(x, z);
  const mesh = new THREE.InstancedMesh(kit.shapes[name], kit.material, 1);
  mesh.setMatrixAt(0, m.makeTranslation(x, baseY, z));
  const item = { kind, x, z, g: groundHeight(x, z), yaw: 0, r, height: .8, baseY, down: false,
    parts: [mesh, 0], feet: kind === 'trash' ? null : [0, 0, 0, 0] };
  const box = { knock: item, thin: true, minX: x - hx, maxX: x + hx, minZ: z - hz, maxZ: z + hz,
    minY: baseY - 1, maxY: baseY + 6 };
  if (item.feet) box.obb = { cx: x, cz: z, cs: 1, sn: 0, hx, hz };
  const colliders = [box];
  if (wall) colliders.push({ minX: x - 20, maxX: x + 20, minZ: z + 3, maxZ: z + 4, minY: baseY - 2, maxY: baseY + 12 });
  const cm = Object.assign(Object.create(ThirdPersonControllerManager.prototype), { colliders, activeMode: 'car', feelHit() {} });
  const sim = cm.knockdowns = createKnockdowns({ onProp: f => cm.settleProp(f), onRest: (_, c) => cm.refreshCollider(c) });
  const seats = createSeats({ benches: kind === 'bench' ? [item] : [],
    seats: kind === 'picnic' ? [{ x, z, y: baseY + .46, yaw: 0, kind: 'picnic table' }] : [], boxOf: () => box });
  return { item, box, mesh, seats, cm, sim };
}

let landings = 0, gap = 0, miss = 0;
for (const fine of [false, true]) {
  const kit = parkFixtures(cityUniforms, fine);
  for (const kind of Object.keys(kinds)) for (const fps of [24, 60, 120]) {
    for (const angle of [0, .5, 1.3, Math.PI]) {
      const { mesh, box, sim, item, seats, cm } = place(kit, kind);
      const seat = seats.nearest(x, z, .3)?.seat;
      assert.equal(!!seat, kind !== 'trash');
      for (const speed of [8, 2]) {
        mesh.getMatrixAt(0, m);
        const start = m.clone();
        assert(sim.hit(box, speed, 1500, Math.sin(angle), Math.cos(angle)));
        if (seat) assert(!seatInPlace(seat));
        assert(!seats.nearest(x, z, .5));
        sim.poseFlying(item);
        mesh.getMatrixAt(0, m);
        assert(m.equals(start), 'Pose changed on release');
        for (let i = 0; i < 5 * fps && sim.flying.length; i++) sim.update(1 / fps);
        assert(item.loose && !item.down && !sim.flying.length);
        assert((!seat || !seatInPlace(seat)) && !seats.nearest(x, z, .5));
        assert(cm.nearColliders(item.x, item.z, .4).includes(box));
        assert.equal(box.obb.cx, item.x);
        assert.equal(box.obb.cz, item.z);
        assert(Math.abs(Math.hypot(box.obb.cs, box.obb.sn) - 1) < 1e-6);
        // Compare the final pose with the actual detail mesh. The game
        // has discarded its vertex data by the time a player gets here.
        const p = mesh.geometry.attributes.position;
        mesh.getMatrixAt(0, m);
        let min = Infinity, outside = 0;
        for (let i = 0; i < p.count; i++) {
          const v = position.fromBufferAttribute(p, i).applyMatrix4(m);
          min = Math.min(min, v.y - clear(v.x, v.z));
          outside = Math.max(outside, box.minX - v.x, box.minZ - v.z, box.minY - v.y, v.x - box.maxX, v.z - box.maxZ, v.y - box.maxY);
        }
        gap = Math.max(gap, Math.abs(min)); miss = Math.max(miss, outside);
        assert(Math.abs(min) < .005, 'Ground clearance ' + min);
        assert(outside < .005, 'Outside collider ' + outside);
        landings++;
      }
    }
  }
}

// Pin loose furniture to a wall with the bumper. The object cannot
// pass through the wall or the moving car, even after the first bounce.
const kit = parkFixtures(cityUniforms, true);
for (const kind of Object.keys(kinds)) for (const fps of [24, 60, 120]) {
  const { box, item, cm, sim } = place(kit, kind, true);
  const p = new THREE.Vector3(x, clear(x, z - 4), z - 4);
  const car = { type: 'car', position: p, heading: 0, speed: 10, boxW: .94, boxL: 2.22, drive: { mass: 1500 },
    mesh: new THREE.Group(), chassisPivot: new THREE.Group(), vx: 0, vz: 0, angularVel: 0 };
  cm.entities = { car };
  for (let i = 0; i < 3 * fps; i++) {
    sim.update(1 / fps);
    for (let j = 0; j < 120 / fps; j++) {
      p.z += (car.speed + car.vz) / 120;
      p.y = clear(p.x, p.z);
      cm.resolveHorizontalCollision(p, 1.35, car);
    }
    if (!item.fly) continue;
    const b = item.down ? item.fly.bounds : box;
    assert(b.maxZ <= z + 3.0001, kind + ' went through wall by ' + (b.maxZ - z - 3));
    assert(item.fly.z > p.z + car.boxL, kind + ' passed through bumper');
  }
  assert(item.loose && !item.down, kind + ' still airborne');
  assert(car.speed < .1, 'Car continues to drive through obstacle');
}
console.log(landings, 'landings at 24/60/120 Hz, max gap', Math.ceil(gap * 1000), 'mm, bounds within', Math.ceil(miss * 1000), 'mm, nine wall strikes');
