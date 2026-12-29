// node Assets/Tools/check-downtown-counts.mjs [full|light|slow|phone|xbox]
import assert from 'node:assert/strict';
import './offline-scene.mjs';

location.search = '?world=ann-arbor&tier=' + (process.argv[2] || 'full');
globalThis.Path2D = class extends Path2D { roundRect() {} arc() {} };
const THREE = await import('three/webgpu');
const { COUNTERS, bikeway } = await import('../../Web/js/downtown-counts.js');
const { createBikeways, buildBikeways, bikewayLimit } = await import('../../Web/js/downtown-riders.js');
const { buildMoreLandmarks } = await import('../../Web/js/more-landmarks.js');
const { createPedestrianRoutes } = await import('../../Web/js/pedestrian-routes.js');
const { createTrailRides } = await import('../../Web/js/b2b-riders.js');
const { streetEdges } = await import('../../Web/js/street-plan.js');
const { blockAt, signalPhase } = await import('../../Web/js/city-config.js');
const { createTrafficSystem } = await import('../../Web/js/traffic.js');
const { crowdShares, trafficShare } = await import('../../Web/js/town-clock.js');
globalThis.__menorahWatch?.unref();

// The real street network on the offline test's flat ground. An empty live
// closure list deliberately leaves all approaches available for this pass.
let seed = 1234;
Math.random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
const colliders = [];
const built = buildMoreLandmarks(new THREE.Group(), colliders, [], [], [], []);
assert(built.includes('Tower Plaza'));
const obstacles = colliders.filter(c => !c.obb && (c.minY ?? 0) < 3.5);
const traffic = createTrafficSystem(new THREE.Group(), [], obstacles, [], []);
const net = traffic.network, rides = createTrailRides(), paths = buildBikeways(net);
const ways = createBikeways(net);
assert.deepEqual(paths.map(p => p.name), COUNTERS.map(c => c.name));
assert.deepEqual(paths.map(p => p.stops.length), [4, 4, 3, 3]);
assert(paths.reduce((sum, w) => sum + w.len, 0) > 3000);
assert(paths[0].perDay > paths[1].perDay && paths[1].perDay > paths[2].perDay && paths[2].perDay > paths[3].perDay);
assert.equal(paths[3].perDay, 6189 / 30); // the First post started on October 2
const autumn = { hour: 17.5, day: 4, date: '2026-10-15', term: 'class' };
const rate = overrides => crowdShares({ ...autumn, ...overrides }).counts;
assert(rate({}).bike > rate({ hour: 12.5 }).bike);
assert(rate({ hour: 18.5 }).walk > rate({ hour: 6.5 }).walk);
assert(rate({ hour: 17.5, day: 6 }).bike < rate({}).bike);
assert(rate({ date: '2026-12-15' }).bike < 0.34 * rate({}).bike);
assert(rate({ hour: 3 }).bike < 0.1 * rate({}).bike);
const targets = COUNTERS.map(({ x, z }) => {
  ways.refresh(x, z);
  ways.setRate(rate({}).bike);
  const peak = ways.target();
  assert(peak > 0);
  ways.setRate(rate({ date: '2026-12-15' }).bike * .6);
  assert(ways.target() < peak);
  return peak;
});
assert(targets[0] > targets[3]);
const winter = Array.from({ length: 40 }, (_, i) => ways.target(90 * i)).filter(Boolean);
assert(winter.length > 0 && winter.length < 20, 'quiet blocks have occasional winter riders');
ways.refresh(4000, 4000);
assert.equal(ways.target(), 0);

// Walkers pass behind Tower Plaza's three actual columns. Both directions
// of every bikeway stay on the street, including offset junctions.
const william = net.edges.find(e => bikeway(e) === COUNTERS[0] && e.sx > 430 && e.sx < 440);
const routes = createPedestrianRoutes(net, blockAt).along(william);
assert(routes.some(t => t.az < 196 && t.len > 60));
const posts = obstacles.filter(c => c.polygon && c.minX > 480 && c.maxX < 512 && c.minZ > 194 && c.maxZ < 196);
assert.equal(posts.length, 3);
for (const path of paths) for (const dir of [1, -1]) {
  const v = {};
  for (let s = 0; s < path.len; s += 0.4) {
    rides.start(v, path, s, 6, 0, dir);
    const { x, z } = v;
    assert(!streetEdges.occupied(x, z, .31) && !blockAt(x, z) && net.walkable(x - .36, x + .36, z - .36, z + .36), path.name + ' blocked at ' + [x, z]);
  }
  for (const { n, before, after, major } of path.stops) {
    const line = dir > 0 ? before : after;
    const phase = color => {
      for (let i = 0; i < 130; i++) if (signalPhase(i, major, n.leftPhase) === color) return i - n.offset;
      assert.fail('missing ' + color);
    };
    const red = phase('red'), green = phase('green');
    rides.start(v, path, line - dir, 7, red, dir);
    assert.equal(v.speed, 0, 'placed moving at a red light');
    assert(bikewayLimit(v.ride, green) > 0);
    rides.start(v, path, line + dir * .1, 5, red, dir);
    assert(bikewayLimit(v.ride, red) > 0, 'stopped inside crossing');
  }
  // Ride through a full intersection cycle, past the far end and back.
  rides.start(v, path, dir > 0 ? 2 : path.len - 2, 8.4, 0, dir);
  let turns = 0;
  for (let i = 0; i < 8800 && !turns; i++) {
    const { x, z } = v, from = v.ride.s, t = i * .05;
    assert(rides.step(v, .05, v, [], null, t));
    assert(Math.hypot(v.x - x, v.z - z) < .54, 'jump at lane seam');
    if (v.ride.dir !== dir) turns++;
    for (const l of path.stops) {
      const s = dir > 0 ? l.before : l.after;
      if ((s - from) * dir > 0 && (v.ride.s - s) * dir >= 0) {
        assert.notEqual(signalPhase(t + l.n.offset, l.major, l.n.leftPhase), 'red');
      }
    }
  }
  assert(turns, 'stuck on ' + path.name);
}

// A live closure is on the routing graph only. The line under the drums
// mustn't be joined back into a single route through the work zone.
const first = net.edges.find(e => bikeway(e) === COUNTERS[3] && e.sz > -140 && e.sz < 0 && e.len > 30);
first.closed = true;
const pieces = buildBikeways(net).filter(p => p.name === 'First');
assert.equal(pieces.length, 2);
assert(pieces.every(p => p.pts.every(pt => pt[1] > first.sz + first.dz * first.len / 2) ||
  p.pts.every(pt => pt[1] < first.sz + first.dz * first.len / 2)));
first.closed = false;

// Ordinary traffic, existing bicycle pool. The player can still take a
// separated rider's bike. Changing the hour in place releases unseen slots.
globalThis.document = undefined;
const total = traffic.cars.length;
const trailSlots = traffic.cars.filter(v => v.onTrail);
let t = 70;
function visit(c, duration) {
  for (let i = 0; i < duration * 25; i++) traffic.update(.04, t += .04, c);
  assert.equal(traffic.cars.length, total);
  return traffic.cars.filter(v => v.edge && v.ride?.way.stops);
}
traffic.setCrowdBusy(1, crowdShares(autumn));
traffic.setTrafficShare(trafficShare(autumn));
let found = 0, last;
for (const c of COUNTERS) {
  const out = visit(c, .2);
  for (const v of out) {
    assert(['bicycle', 'ebike'].includes(v.bodyType));
    assert(!trailSlots.includes(v) && !v.riderOff);
    last = v;
  }
  if (out.length) found++;
}
assert(found > 0, 'no riders on protected lanes');
const taken = traffic.takeCar(last.x, last.z, 3, null, last);
assert.equal(taken.kind, last.bodyType);
assert(!last.ride && !last.edge);
const night = { ...autumn, hour: 3 };
traffic.setCrowdBusy(1, crowdShares(night));
traffic.setTrafficShare(trafficShare(night));
assert.equal(visit(COUNTERS[3], 5).length, 0);
console.log('Downtown walks, protected lanes, lights, closures, seasonal demand and bike pickup passed.');
