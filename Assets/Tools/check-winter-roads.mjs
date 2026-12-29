// node Assets/Tools/check-winter-roads.mjs
import assert from 'node:assert/strict';
import './offline-scene.mjs';
const { GEO } = await import('../../Web/worlds/ann-arbor/js/city-geodata.js');
const { fingerprint, SIDE, STEP, WEST, NORTH } = await import('../../Web/js/road-field.js');
const { winterKey, winterRoutes } = await import('../../Web/js/winter-routes.js');
const { treatmentAt } = await import('../../Web/js/road-map.js');
const { cityUniforms } = await import('../../Web/js/tsl-materials.js');
const { roadCondition, setRoadWeather } = await import('../../Web/js/road-feel.js');

assert.equal(fingerprint(GEO.roadGraph), winterKey, 'regenerate winter routes after a map update');
assert.equal(winterRoutes.length, GEO.roadGraph.links.length);
assert.match(winterRoutes, /^[-sp]+$/);
for (const [i, e] of GEO.roadGraph.links.entries()) {
  if (e[7] === 0 || e[7] === 5) assert.equal(winterRoutes[i], '-', 'no municipal treatment on freeway or ramp');
  if (winterRoutes[i] === '-') continue;
  for (const n of e.slice(0, 2)) {
    const x = GEO.roadGraph.nodes[n * 2] - WEST, z = GEO.roadGraph.nodes[n * 2 + 1] - NORTH;
    assert(x > STEP && x < (SIDE - 1) * STEP && z > STEP && z < (SIDE - 1) * STEP);
  }
}

const miller = { x: -1116, z: -864 }, local = { x: -718, z: 1132 }, neutral = { x: 7500, z: 3010 };
const read = p => ({ ...roadCondition(p) });
assert.equal(treatmentAt(miller.x, miller.z), 1);
assert.equal(treatmentAt(local.x, local.z), -1);
assert.equal(treatmentAt(neutral.x, neutral.z), 0);
assert.equal(treatmentAt(-715, 1248), 1, 'Pauline is clear across Hutchins');
assert.equal(treatmentAt(-715, 1229), -1);
let previous = treatmentAt(-715, 1210);
for (let z = 1210; z < 1280; z += .25) {
  const value = treatmentAt(-715, z);
  assert(Math.abs(value - previous) < .09, 'no grip step through a junction');
  previous = value;
}

for (const kind of ['rain', 'storm', 'clear', null]) {
  setRoadWeather(kind && { kind });
  cityUniforms.uSnow.value = kind ? 0 : 1;
  assert.deepEqual(read(miller), read(local));
  assert.deepEqual(read(local), read());
  assert.equal(read(miller).brake, kind === 'storm' || kind === 'rain' ? .8 : 1);
}
for (const kind of ['clear', 'snow']) {
  setRoadWeather({ kind });
  cityUniforms.uSnow.value = 1;
  const s = read(miller), p = read(local);
  assert.deepEqual(read(neutral), read());
  assert(s.snow < p.snow && p.snow <= 1);
  for (const part of ['brake', 'pull', 'grip']) assert(p[part] < s[part] && p[part] > 0 && s[part] < 1);
  if (kind === 'clear') assert(s.snow < .35 && p.snow > .35);
  else assert.equal(p.snow, 1);
}

// A wheel can be moving sideways even at zero forward speed.
// Exercise the same contact transforms and instanced data as the game.
const THREE = await import('three/webgpu');
const { createSkidEffects } = await import('../../Web/js/skid-effects.js');
const scene = new THREE.Scene(), cam = new THREE.Camera();
const tracks = createSkidEffects(scene);
const group = scene.getObjectByName('SkidEffects'), marks = group.children[0];
const { dark, rut, join } = marks.geometry.attributes;
const car = { axles:{}, wheelRadius:.35, speed:0, skid:0, roadSnow:0, wheels:[],
  position:new THREE.Vector3(7500,0,3010), heading:0 };
for (let i = 0; i < 4; i++) car.wheels.push({isFront:i<2, steerPivot:new THREE.Group()});
function step(x, z, angle = 0, driving = true) {
  const s = Math.sin(angle), c = Math.cos(angle);
  car.heading = angle;
  car.position.set(x,0,z);
  for (let i = 0; i < 4; i++) {
    const u = i%2 ? .81 : -.81, v = i<2 ? 1.36 : -1.36;
    car.wheels[i].steerPivot.position.set(x+c*u+s*v,car.wheelRadius,z+c*v-s*u);
  }
  tracks.update(.04,car,driving,cam);
  return marks.count;
}
setRoadWeather(null);
cityUniforms.uSnow.value = 1;
const sx = neutral.x, sz = neutral.z;
assert.equal(step(sx, sz), 0);
assert.equal(step(sx, sz + 1), 4, 'Rolling on visible snow under a preset sky');
for (let i = 0; i < 4; i++) {
  assert.equal(rut.getX(i), 1);
  assert.equal(rut.getY(i), 0);
}
const width = i => {
  const a = marks.instanceMatrix.array, j = i * 16;
  return Math.hypot(a[j], a[j+1], a[j+2]);
};
const m = new THREE.Matrix4();
const at = (i, start) => {
  marks.getMatrixAt(i,m);
  const p = new THREE.Vector3(.5, 0, start ? -.5 : .5).applyMatrix4(m);
  if (start) { p.x += join.getX(i)*.5; p.z += join.getY(i)*.5; }
  return p;
};
car.skid = 1;
assert.equal(step(sx+.28, sz+1.17), 8, 'A locked rear and sliding fronts leave four ruts at zero forward speed');
for (let i = 0; i < 4; i++) {
  assert.ok(rut.getY(i+4) > .75 && width(i+4) > width(i));
  assert.ok(at(i, false).distanceTo(at(i+4, true)) < .001, 'No breaks between rolling and sliding');
}
assert.equal(step(sx+.28, sz+1.17, .38), 12, 'Rotation moves all four tyres');
assert.equal(step(sx+.28, sz+1.17, .38), 12, 'No stationary stripes');
car.airborne = true;
assert.equal(step(sx+1, sz+1), 12);
car.airborne = false;
assert.equal(step(sx+2, sz+1), 12, 'No connecting strip through a jump');
assert.equal(step(sx+80, sz+1), 12, 'No connecting strip through a teleport');
assert.equal(tracks.plow(sx-3,sz,sx+3,sz,5),12);
car.skid = 0;
for (let i=0; i<8; i++) step(sx+80, sz+1);
assert.ok(dark.array.subarray(0,12).every(v=>v===0), 'Plow still erases snow tracks');
cityUniforms.uSnow.value = 0;
step(sx,sz);
assert.equal(step(sx,sz+1), 12, 'No tracks on dry pavement');
car.skid = 1;
step(sx,sz+2);
assert.equal(step(sx,sz+3),14, 'Two rubber streaks for a dry handbrake turn');
assert.equal(rut.getX(13),0);

// A switch of vehicles, a dismount or a crash must break the ribbon.
car.skid = 0;
cityUniforms.uSnow.value = 1;
step(miller.x,miller.z);
const salted = step(miller.x,miller.z+1);
assert.equal(salted,18);
assert.ok(rut.getX(salted-1) > 0 && rut.getX(salted-1) < .5, 'Less loose snow on a salted road');
const oldWheels = car.wheels;
car.wheels = oldWheels.slice();
assert.equal(step(miller.x,miller.z+2),salted);
assert.equal(step(miller.x,miller.z+3,0,false),salted);
assert.equal(step(miller.x,miller.z+4),salted);
car.tumble = true;
assert.equal(step(miller.x,miller.z+5),salted);
car.tumble = false;
assert.equal(step(miller.x,miller.z+6),salted);
car.bike = true;
car.wheels = [oldWheels[0], oldWheels[2]];
car.wheelie = .45;
tracks.update(.04,car,true,cam);
for (const wheel of car.wheels) wheel.steerPivot.position.z++;
tracks.update(.04,car,true,cam);
assert.equal(marks.count, salted+1, 'Only the rear tyre touches during a wheelie');
assert.ok(width(salted)<width(0), 'Motorbikes leave narrower tracks');
assert.equal(group.children.length, 2, 'Reuse the streak and puff batches');

console.log('Winter roads', winterRoutes.match(/s/g).length, 'salted and', winterRoutes.match(/p/g).length, 'plow-only game links');
