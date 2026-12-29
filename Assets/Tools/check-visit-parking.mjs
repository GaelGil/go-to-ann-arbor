// A teleport to an activity must leave the same drivable vehicle in a real vacancy.
import './offline-scene.mjs';
import assert from 'node:assert/strict';

if (process.argv.includes('--phone')) location.search = '?world=ann-arbor&season=12-15&tier=phone';

const THREE = await import('three/webgpu');
const { ThirdPersonControllerManager } = await import('../../Web/js/controllers.js');
const { TELEPORT_LOCATIONS: places, setSledHills } = await import('../../Web/js/city-config.js');
const { buildParkedCars } = await import('../../Web/js/parked-cars.js');
const { dogParkAt } = await import('../../Web/js/dog-park-sites.js');
globalThis.__menorahWatch?.unref();

setSledHills(true);
const parkedCars = buildParkedCars(new THREE.Group());
const car = { type:'car', leftEmpty:true, position:new THREE.Vector3(), mesh:new THREE.Group(),
  chassisPivot:new THREE.Group(), wheels:[], boxW:.94, boxL:2.4 };
const cm = Object.assign(Object.create(ThirdPersonControllerManager.prototype), {
  entities:{car}, parkedCars, colliders:parkedCars.colliders, _personStanding:new Set(),
  rampTop:()=>-Infinity, isPointOnSidewalk:()=>false
});
parkedCars.onColliders = () => { cm._colliderCells = null; };
const traffic = { nearestCar:()=>null };
const life = { reserved:()=>false };
const dist = (s, at=car.position) => Math.hypot(s.x-at.x, s.z-at.z);
let count = 0;
for (const [id, place] of Object.entries(places)) {
  if (!place.foot && !place.bike) continue;
  Object.assign(car, {speed:21, airborne:true, vy:9, coasting:true, spinSpeed:14, tumble:{}});
  assert.ok(cm.parkForVisit(place, traffic, life), id);
  assert.equal(car, cm.entities.car);
  assert.equal(car.leftEmpty, true);
  assert.equal(car.position.x, car.prevX);
  assert.equal(car.position.z, car.prevZ);
  assert.ok(!car.speed && !car.spinSpeed && !car.vy && !car.tumble && !car.coasting && !car.airborne, id);
  assert.ok(car.mesh.position.equals(car.position));
  assert.ok(!dogParkAt(car.position.x, car.position.z));
  assert.ok(cm.carExit(car), id);
  assert.ok(dist(place) >= 5 && dist(place) < 300, id);
  parkedCars.update({position:place});
  const bay = parkedCars.stallsNear(car.position.x,car.position.z,.2).find(s=>dist(s)<.01&&!s.occ);
  assert.ok(bay && (bay.street || bay.aisle) && !bay.roofed, id);
  assert.equal(car.heading, bay.yaw);
  count++;
}

const olson = places['olson-dogs'];
assert.ok(cm.parkForVisit(olson, traffic, life));
const first = car.position.clone();
assert.ok(dist(olson)<30);
assert.ok(cm.parkForVisit(olson, traffic, life, [car, {position:first, boxW:1, boxL:3}]));
assert.ok(dist(first)>5, 'avoid a trailer already parked there');
const busy = { reserved:s=>dist(s,first)<.05 };
assert.ok(cm.parkForVisit(olson, traffic, busy));
assert.ok(dist(first)>1, 'do not take a space an NPC is pulling into');
assert.ok(cm.parkForVisit(olson, {nearestCar:(x,z,r)=>Math.hypot(x-first.x,z-first.z)<r}, life));
assert.ok(dist(first)>=4.8, 'do not overlap traffic');
const here = car.position.clone();
assert.equal(cm.parkForVisit(olson, traffic, {reserved:()=>true}),false);
assert.ok(car.position.equals(here), 'leave the vehicle alone if all spaces are taken');
car.leftEmpty = false;
assert.equal(cm.parkForVisit(olson, traffic, life), false);
assert.ok(car.position.equals(here), 'do not move an occupied car');
car.leftEmpty = true;
car.trailer = {};
assert.equal(cm.parkForVisit(olson, traffic, life), false);
assert.ok(car.position.equals(here), 'keep attached trailers together');

// Leaving an area must release cars held by the permanent stalls, including
// an NPC parking in a previously empty one. A player-taken car stays gone.
const vacancies = parkedCars.visitStalls(-23, 228);
const downtown = parkedCars.stallsNear(-23, 228, 190).filter(s => s.occ);
assert.ok(downtown.length > 1);
const firstCar = downtown[0].occ;
parkedCars.take(firstCar);
const bay = vacancies.find(s => !s.occ);
const arriving = parkedCars.arrive(bay, { kind:'sedan', hex:0x404040 }, bay.x, bay.z, bay.yaw);
assert.ok(arriving && parkedCars.isDriven(arriving));
parkedCars.visitStalls(3989, 321);
assert.ok(downtown.every(s => s.occ === null), 'unloaded stalls retained their cars');
assert.equal(bay.occ, null);
assert.ok(!parkedCars.isDriven(arriving));
parkedCars.visitStalls(-23, 228);
assert.equal(downtown[0].occ, null);
assert.ok(downtown[1].occ, 'parking did not return');
const restored = downtown[1].occ;
parkedCars.reset();
assert.notEqual(downtown[1].occ, restored);
parkedCars.visitStalls(-23, 228);
assert.equal(downtown[0].occ.kind, firstCar.kind);
console.log(`Visit parking checked at ${count} activity destinations, including occupied bays and fallback.`);
