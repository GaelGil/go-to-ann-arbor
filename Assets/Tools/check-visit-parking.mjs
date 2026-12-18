// A teleport to an activity must leave the same drivable vehicle in a real vacancy.
import './offline-scene.mjs';
import assert from 'node:assert/strict';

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
console.log(`Visit parking checked at ${count} activity destinations, including occupied bays and fallback.`);
