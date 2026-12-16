// Run with node Assets/Tools/check-scene-geometry.mjs. No game, GPU,
// network access or assets outside this checkout are needed.
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { stopIndex, linesAt, nextBuses } from '../../Web/js/stop-routes.js';
import { createSeats } from '../../Web/js/seats.js';
import { shelterPlan, HIP, WALK_Y } from '../../Web/js/transit-shelter.js';
import { busBays } from '../../Web/js/bus-bays.js';
import { TRACE_END, waterReads } from '../../Web/js/water-reads.js';
import { installNodeFrameIds } from '../../Web/js/node-frame-ids.js';
import { FIELD_SIZE, DISTANCE_SCALE, rasterStreetField } from '../../Web/js/street-field.js';
import { railGrid } from '../../Web/js/rail-grid.js';
import { railApproachHeight, railProfiles, RAIL_TOP } from '../../Web/js/rail-profile.js';
import { Y, back, edge, ends, entrance, platformTop, stationPlan, west, east } from '../../Web/js/depot-site.js';
import { anchorFrame, seatContacts } from '../../Web/js/park-ground.js';
import { PAD_LIFT, parkPavilions, pavilionIndex, pavilionRoofs } from '../../Web/js/pavilion-sites.js';
import { BUS_DOORS, DRIVER, RIDER, WHEEL, busDriver, coachView, fleetNumber } from '../../Web/js/bus-layout.js';
import { brakeMotion, drivingPosition, leverAngle, seatedDriver, driverView } from '../../Web/js/cockpit-layout.js';
import { laneField, SIZE as LANE_PIXELS, TILE, WIDTH } from '../../Web/js/lane-field.js';
import { stepSuspension, treeStrike } from '../../Web/js/car-suspension.js';
import { treeGive, trunkContact, trunkRadius, fallingLog, followTrunk, poseLog, rideLogs } from '../../Web/js/tree-contact.js';
import { reflectedPaint, SIDE, SPAN } from '../../Web/js/reflected-paint.js';
import { instrumentCluster } from '../../Web/js/gearbox.js';
import { CURB_DEPTH, drivewayCuts, flareWidth, rollOnApron } from '../../Web/js/driveway-cuts.js';
import { fitDraft, draftEntries } from '../../Web/js/drafted-steps.js';
import { bedPlan, gardenSite, habit, withinYard } from '../../Web/js/garden-plan.js';
import { bracket } from '../../Web/js/shop-blades.js';
import { entryGrade, lowerFloors, upperStorey } from '../../Web/js/entry-grade.js';
import { soleField, STRIDE_MAP } from '../../Web/js/sole-field.js';
register(new URL('./kit-hooks.mjs', import.meta.url));
const THREE = await import('three/webgpu');
const { fallenTree, foldBranches } = await import('../../Web/js/fallen-tree.js');
const { MIRROR_LIMIT, mirrorTraffic } = await import('../../Web/js/mirror-traffic.js');
const { carCasters, SHADE_REACH, shadeCapacity } = await import('../../Web/js/car-shade.js');
const { axleContact, fitAxles, settleWheels, footprint, instancedFootprints, parkedFootprint } = await import('../../Web/js/axle-contact.js');
const { eaveModel, gutterRun, installGutters, selectGutters } = await import('../../Web/js/house-gutters.js');
const { postbox } = await import('../../Web/js/postbox.js');
const { carFittings, electricBody } = await import('../../Web/js/coachwork.js');
const { cockpitModel } = await import('../../Web/js/cockpit-model.js');
const { PersonCrowd } = await import('../../Web/js/pedestrians.js');
const { multiRange } = await import('../../Web/js/multi-range.js');
const { canopy, shopAwning } = await import('../../Web/js/shop-awning.js');
const { corniceGeometry, facadeTrim } = await import('../../Web/js/facade-trim.js');
const { treePits, pitTile } = await import('../../Web/js/tree-pits.js');
const { perennial, veins } = await import('../../Web/js/perennials.js');
const { cartGeometry, bagGeometry } = await import('../../Web/js/cart-model.js');
const { cartRest } = await import('../../Web/js/cart-rest.js');
const { singlePost, twinLamp } = await import('../../Web/js/globe-lamps.js');
const { asphaltTile } = await import('../../Web/js/road-finish.js');

const { pavilionModel } = await import('../../Web/js/park-pavilions.js');

const { dogRig, legs, LEG, stepDog } = await import('../../Web/js/dog-stride.js');
const { dogModel } = await import('../../Web/js/dog-model.js');
const { shelterModel, K: signs } = await import('../../Web/js/shelter-model.js');
const { busCabin, TRIM } = await import('../../Web/js/bus-cabin.js');
const { umbrellaModel } = await import('../../Web/js/crowd-props.js');

function close(a, b, epsilon = 1e-5) {
  assert.ok(Math.abs(a - b) < epsilon, `expected ${b} ± ${epsilon}, got ${a}`);
}

// Shared positions need not imply shared normals. Retain any attribute
// still used by an unmerged mesh. The merged index is in bytes, while a
// plain vertex range starts in vertices.
function ranges() {
  const group = new THREE.Group(), mat = new THREE.MeshBasicMaterial();
  const vertices = a => new THREE.Float32BufferAttribute(a, 3);
  const p = vertices([1, 2, 3, 7, 5, 6, 9, 11, 13, 1, 8, 18, 12, 22, 9]);
  const a = vertices(p.array.map(x => x + 1)), b = vertices(p.array.map(x => x * 3));
  function add(pos, normal, index, material = mat) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', pos);
    g.setAttribute('normal', normal);
    if (index) g.setIndex(index);
    const mesh = new THREE.Mesh(g, material);
    group.add(mesh);
    return mesh;
  }
  const parts = [add(p, a, [0, 1, 2]), add(p, b, [0, 3, 1]), add(p, a, [2, 3, 4]), add(p, b, [1, 3, 2])];
  const rows = (g, ids) => ['position', 'normal'].map(k => Array.from(ids, i => g.attributes[k].getY(i)));
  const before = parts.map(o => rows(o.geometry, o.geometry.index.array));
  const separate = add(p, a, [1, 2, 3], new THREE.MeshBasicMaterial());
  add(vertices([9, 8, 7, 6, 5, 4, 3, 2, 1]), vertices(9));
  const last = add(vertices([6, 7, 8, 10, 10, 10, 2, 2, 1]), vertices(9));
  const backend = { isWebGLBackend: true, hasFeature: name => name === 'WEBGL_multi_draw' };
  assert.equal(multiRange(group, { backend }).length, 2);
  assert.equal(parts[0].multiRange.mesh.geometry.attributes.position.count, 10);
  parts.forEach((part, i) => {
    const { mesh, start, count } = part.multiRange, g = mesh.geometry;
    const base = start / g.index.array.BYTES_PER_ELEMENT;
    assert.deepEqual(rows(g, g.index.array.subarray(base, base + count)), before[i]);
    assert.ok(part.geometry.boundingSphere.radius > 0);
  });
  assert.equal(b.array.length, 0);
  assert.equal(separate.geometry.attributes.position.getY(1), 5);
  assert.equal(separate.geometry.attributes.normal.getY(1), 6);
  assert.equal(last.multiRange.start, 3);
  assert.equal(last.multiRange.mesh.geometry.attributes.position.getX(3), 6);
}

// Building height, wall direction and nearby treetops stay put on
// either side of a 48 m field update, including negative coordinates.
function reflections() {
  const pts = [[-18.5, -25.5], [11.5, -25.5], [11.5, 31.5], [-18.5, 31.5]].map(([x, z]) => ({ x, z }));
  const tower = { minX: -19, minZ: -26, maxX: 12, maxZ: 32, facade: 1, footprints: [{ pts, h: 42.5 }] };
  const data = new Uint8Array(FIELD_SIZE * FIELD_SIZE * 4);
  for (const offset of [-160, -112]) {
    const at = (x, z) => {
      const i = 4 * ((z - offset) * FIELD_SIZE + x - offset);
      return Array.from(data.subarray(i, i + 4));
    };
    rasterStreetField(data, offset, offset, [tower], [14.5, .5, 4]);
    assert.deepEqual(at(14, 0), [3 * DISTANCE_SCALE, 85, 129, 96]);
    assert.deepEqual(at(-4, -28), [2 * DISTANCE_SCALE, 85, 1, 0]);
    rasterStreetField(data, offset, offset, [], []);
    assert.deepEqual(at(14, 0), [255, 0, 0, 0]);
  }
}

function rail() {
  const approach = [-130, 0, -55, 0, -20, 0], deck = [-20, 0, 20, 0];
  const exit = [20, 0, 130, 0], underneath = [0, -120, 0, 120];
  const tracks = [[approach, false], [deck, true], [exit, false], [underneath, false]];
  const ground = (x, z) => Math.abs(x) > 24 ? 5 : 0;
  const bridge = { kind: 1, level: true, points: [[20, 0, 0, 6.1], [-20, 0, 0, 6.1]] };
  const road = { flat: underneath, road: { dx: 1, dz: 0 }, x: 0, z: 60, sin: 1, half: 6 };
  const { lines, route } = railProfiles(tracks, [bridge], [], ground, [road]);
  close(railApproachHeight(tracks, [-20, 0], ground), 4.875);
  assert.ok(lines.get(deck).y.every(y => y === 6));
  close(lines.get(approach).y.at(-1), 6);
  close(lines.get(exit).y[0], 6);
  const cross = lines.get(underneath);
  close(cross.y[cross.z.indexOf(0)], 0);
  // The smoothing pass brings the raised sidewalk slightly into this
  // narrow road. Stay within the panel, between paving and curb height.
  const crown = cross.y[cross.z.indexOf(60)] + RAIL_TOP;
  assert.ok(crown >= .05 && crown < .14);
  close(cross.y[cross.z.indexOf(66)] + RAIL_TOP, .222, .01);
  for (let i = 1; i < cross.y.length; i++)
    assert.ok(Math.abs(cross.y[i] - cross.y[i - 1]) <= .06 * (cross.d[i] - cross.d[i - 1]));
  const along = route(approach.concat(deck.slice(2), exit.slice(2)));
  const reverse = route([130, 0, 20, 0, -20, 0, -55, 0, -130, 0]);
  assert.deepEqual([...along.y], [...reverse.y].reverse());
  close(along.length, 260);
  const near = railGrid({ tracks });
  assert.ok(near(-21, 1, 2));
  assert.ok(!near(11, 0, 2));
  assert.ok(near(40, 24, 25));
}

// A continuous surface from the sidewalk through both doorways. No
// collision deck in the train's loading gauge or beyond either ramp.
function depot() {
  const top = (x, z) => platformTop(...stationPlan(x, z));
  for (let z = 3; z < 27.999; z += .061) close(top(entrance, z), Y - Math.max(0, z - 26) * .055);
  for (let x = west + .01; x < east; x += .169) {
    close(top(x, edge + .01), Y);
    close(top(x, back - .01), Y);
    assert.equal(top(x, edge - .01), -Infinity);
  }
  for (const [foot, head, drop] of ends) {
    for (let i = 0; i < 100; i++) close(top(head + (foot - head) * i / 100, 4), Y - drop * i / 100);
    assert.equal(top(foot + Math.sign(foot), 4), -Infinity);
  }
}

// Rigid seat, separate feet and contacts. A step across one corner
// must never turn into an inclined plane across the whole footprint.
function furniture() {
  const surface = (x, z) => 4 + .078 * x - .055 * z;
  for (const kind of ['picnic', 'bench']) for (let k = 0; k < 32; k++) {
    const yaw = k * Math.PI / 16, x = 12, z = 1;
    const frame = anchorFrame(kind === 'picnic' ? 'table' : kind, x, z, yaw, 4, surface);
    const item = { kind, x, z, yaw, baseY: frame.y, feet: frame.feet };
    const patches = [];
    seatContacts(item, 1, (...p) => patches.push(p));
    assert.equal(patches.length, 5);
    for (const [u, y, v, c, s, w, d, dx, dz] of patches) {
      close(y, surface(u, v) + (w > 1 ? .015 : .01));
      close(dx, .078 * c + .055 * s);
      close(dz, .078 * s - .055 * c);
    }
    item.feet[2] -= .14;
    seatContacts(item, 1, (...p) => patches.push(p));
    assert.equal(patches.length, 9);
    for (const p of patches.slice(5)) assert.ok(p[5] < 1 && p[7] === 0 && p[8] === 0);
  }
}

function shelters() {
  // A ten by eight metre shelter across a cell boundary.
  const x = 39.9, z = -39.9, yaw = .685, c = Math.cos(yaw), s = Math.sin(yaw);
  const world = (u, v) => ({ x: x + u * c + v * s, z: z - u * s + v * c });
  const outer = [world(-5, -4), world(-5, 4), world(5, 4), world(5, -4)];
  const block = { minX: x - 7, minZ: z - 7, maxX: x + 7, maxZ: z + 7,
    polygons: [{ outer, holes: [] }], height: 4.19, kind: 6 };
  const locate = (b, taken = [], more = []) =>
    parkPavilions([x, z, 6, 9, ...more], [b], taken, [], () => true);
  const { replaces, sites } = locate(block);
  assert.ok(replaces.has(block));
  assert.equal(sites.length, 1);
  assert.equal(locate(block, [{ replaces: [block] }]).sites.length, 0);
  assert.equal(locate({ ...block, kind: 0 }).sites.length, 0);
  assert.equal(locate({ ...block, height: 9 }).sites.length, 0);
  const site = sites[0], { top, clear } = pavilionIndex(sites);
  const [shelter] = pavilionRoofs(sites, () => 10);
  close(top(x, z, 10), 10 + PAD_LIFT);
  close(top(...site.world(-4.6, -3.7), 10), 10 + PAD_LIFT);
  assert.equal(top(...site.world(4.9, 0), 10), -Infinity);
  for (const p of outer) for (const [nx, nz, d] of shelter.planes) assert.ok(nx * p.x + nz * p.z < d + 1e-6);
  close(site.a, 5); close(site.b, 4);
  for (const p of outer) assert.ok(!clear(p.x, p.z, .1));
  assert.ok(clear(...site.world(.8, 4.8), .1));
  assert.equal(site.tables.length, 4);
  // Each centred aisle must run all the way out of the pavilion.
  for (const [u, v] of site.posts) assert.ok(Math.min(Math.abs(u), Math.abs(v)) > .66);
  for (const [u, v] of site.tables) assert.ok(Math.abs(u) > 1.424 && Math.abs(v) > 1.234);
  const [u, v] = site.world(...site.tables[0]);
  assert.ok(locate(block, [], [u, v, 2, 9]).sites[0].tables.length < site.tables.length);
  const slope = (u, v) => 3 + .05 * (v - z) - .03 * (u - x);
  for (const fine of [true, false]) {
    const { canopy, pad, base } = pavilionModel(site, slope, fine, {});
    for (const mesh of [canopy, pad]) {
      const p = mesh.attributes.position;
      assert.ok(p.array.every(Number.isFinite));
      assert.ok(mesh.index.array.every(i => i < p.count));
      mesh.computeBoundingBox();
    }
    assert.ok(canopy.boundingBox.max.y > site.eave + .5);
    assert.ok(pad.boundingBox.max.y + base > slope(x, z));
  }
}

function walkers() {
  // The three rows of each bone carry the bind joint to the next
  // joint exactly. This checks contact against the displayed paw,
  // independently of the solver's foot targets.
  function apply(d, i, p) {
    const a = d.pose;
    const at = k => a[k] * p.x + a[k + 1] * p.y + a[k + 2] * p.z + a[k + 3];
    return new THREE.Vector3(at(12 * i), at(12 * i + 4), at(12 * i + 8));
  }
  for (const scale of [.55, .95]) {
    const d = dogRig(0);
    d.breed = { scale, long: 1 };
    const floor = (x, z) => z < 2 ? .03 * x : .15 + .03 * x;
    const last = d.paws.map(() => new THREE.Vector3());
    for (let tick = 0; tick < 432; tick++) {
      const z = Math.min(252, tick) * .021;
      stepDog(d, 1 / 60, 0, z, 0, 1, floor, true, 1, true);
      assert.ok(d.pose.every(Number.isFinite));
      for (let i = 0; i < 4; i++) {
        const { p, swing } = d.paws[i];
        if (swing) last[i].planted = false;
        else {
          if (last[i].planted) close(last[i].distanceTo(p), 0);
          last[i].copy(p); last[i].planted = true;
          close(p.y, floor(p.x, p.z));
          const foot = apply(d, LEG + i * 4 + 3, legs[i][3]);
          foot.y -= .038 * scale;
          close(foot.distanceTo(p), 0);
        }
      }
    }
    assert.ok(d.paws.every(f => !f.swing));
  }
  for (const g of [dogModel('hound'), dogModel('pointed'), dogModel('curly'), dogModel('hound', false),
    dogModel('pointed', false), dogModel('curly', false),
    umbrellaModel(true), umbrellaModel(false)]) {
    const p = g.attributes.position;
    for (const a of Object.values(g.attributes)) {
      assert.equal(a.count, p.count);
      assert.ok(a.array.every(Number.isFinite));
    }
    assert.ok(g.index.array.every(id => id < p.count));
  }
  const field = soleField(), mark = { px: 0, pz: 0, contact: 1, side: 1, yaw: 0, paw: true };
  field.advance(0); field.add(mark, 1); field.advance(.1);
  const data = new Uint8Array(STRIDE_MAP ** 2 * 4);
  field.paint(data, 0, 0, 0);
  assert.ok(data.some(v => v > 0));
  assert.ok(data.filter(v => v > 0).length < 240);
}

function riverViews() {
  const camera = new THREE.PerspectiveCamera(62, 16 / 9, .35, 24000);
  const farAbove = 1480;
  camera.position.set(0, farAbove, 0);
  camera.updateMatrixWorld();
  const triangle = [95, 4, 97, 103, 4, 79, 102, 5, 91];
  const test = waterReads(triangle);
  let renderId = 1;
  assert.equal(test({ camera, renderId }), false);
  // Put a corner of the triangle just inside a screen edge, even
  // where that point is hundreds of metres from a wide-angle camera.
  for (const aspect of [.53, .96, 1.777, 3.2]) {
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    for (let i = 0; i < 60; ++i) {
      camera.rotation.set(Math.sin(i), i * .112, .09, 'YXZ');
      const z = TRACE_END - .002;
      const p = camera.projectionMatrix.elements, sign = (i % 2) * 2 - 1;
      camera.position.set(sign * z / p[0], z / p[5], z).applyQuaternion(camera.quaternion);
      camera.position.add(new THREE.Vector3(...triangle.slice(3, 6)));
      camera.updateMatrixWorld();
      assert.equal(test({ camera, renderId: ++renderId }), true);
    }
  }
  let copies = 0, references = 0;
  class Frame {
    updateNode() {}
    updateBeforeNode() { ++copies; }
  }
  const frame = new Frame(), renderer = { _nodes: { nodeFrame: frame } };
  installNodeFrameIds(renderer);
  frame.camera = camera; frame.renderer = renderer;
  frame.material = { userData: { needsViewport: test } };
  const node = { isOutputTextureNode: true, updateReference() { ++references; }, getUpdateBeforeType() {} };
  frame.renderId = ++renderId;
  renderer._precompilationState = {};
  frame.updateBeforeNode(node);
  renderer._precompilationState = null;
  frame.updateBeforeNode(node);
  camera.position.set(0, farAbove, 0);
  camera.updateMatrixWorld();
  frame.renderId = ++renderId;
  frame.updateBeforeNode(node);
  assert.equal(references, 2);
  assert.equal(copies, 1);
}

function buses() {
  const fleet = new Set();
  for (const um of [true, false]) for (let id = 0; id < 32; id++) fleet.add(fleetNumber(um, id));
  assert.equal(fleet.size, 64);
  for (const fine of [true, false]) {
    const { trim, glass } = busCabin(fine, {});
    for (const g of [trim, glass]) {
      const { position: p, finish: f } = g.attributes;
      for (const a of Object.values(g.attributes)) {
        assert.equal(a.count, p.count);
        assert.ok(a.array.every(Number.isFinite));
      }
      const kinds = new Set(), doors = new Set();
      for (let t = 0; t < g.index.count; t += 3) {
        let leaf, part;
        for (const j of g.index.array.subarray(t, t + 3)) {
          assert.ok(j < p.count);
          const kind = Math.round(f.getZ(j) * 255);
          part ??= kind;
          assert.equal(kind, part);
          kinds.add(kind);
          if (kind !== TRIM.DOOR) continue;
          // A triangle spanning a doorway would stretch as it opens.
          const z = p.getZ(j), centre = BUS_DOORS[z > 0 ? 0 : 1];
          const id = centre + Math.sign(z - centre);
          leaf ??= id;
          assert.equal(leaf, id);
          doors.add(id);
        }
      }
      assert.equal(doors.size, 4);
      assert.ok(kinds.has(g === trim ? TRIM.RIM : TRIM.WINDSCREEN));
    }
  }
  const driver = busDriver(), frame = new THREE.Object3D();
  const eye = new THREE.Vector3(), look = new THREE.Vector3();
  for (let i = -40; i <= 40; ++i) {
    frame.position.set(i * 98, i / 5, -3333);
    frame.rotation.set(.19 * Math.cos(i), i * .15, .09 * Math.sin(i), 'YXZ');
    frame.updateMatrixWorld();
    for (const rider of [true, false]) {
      const seat = rider ? RIDER : DRIVER;
      coachView(frame.matrixWorld, rider, eye, look, i * .02, .1, 0);
      close(eye.distanceTo(look), 40);
      eye.applyMatrix4(frame.matrixWorld.clone().invert());
      close(eye.x, seat.x);
      assert.ok(eye.y > seat.y + 1 && eye.y < seat.y + 1.3);
      assert.ok(Math.abs(eye.z - seat.z) < .15);
    }
    for (const [x, h, d] of driver(i * .09).hands) {
      const y = h + DRIVER.y - WHEEL.y, z = d + DRIVER.z - WHEEL.z;
      close(Math.hypot(x, y, z), WHEEL.r);
      close(y * WHEEL.cos - z * WHEEL.sin, 0);
    }
  }
}

function timetable() {
  const names = ['North', 'South'], stops = [['Plaza', 0, 0], ['Gate', 0, 6], ['Library', 0, 15]];
  const trips = [[0, 0, 1, 0, 1, 0, 800, 815, 1, 830, 850, 2, 900, 900],
    [0, 1, 0, 0, 2, 2, 1000, 1015, 1, 1030, 1040, 0, 1100, 1100],
    [0, 0, 1, 0, 1, 0, 1200, 1215, 1, 1230, 1250, 2, 1300, 1300]];
  const { calls, service } = stopIndex({ trips, stops }, t => ({ short: '5', headsign: names[t[2]] }));
  assert.deepEqual([...calls[1]], [0, 8, 1, 8, 2, 8]);
  assert.equal(service(2).departures, 1);
  assert.deepEqual(service(1).routes[0].destinations, ['South', 'North']);
  close(service(0).yaw, 0);
  const signs = [1, 0].map(stop => ({ stop, service: service(stop),
    sched: { um: false, departures: i => [{ short: '5', headsign: 'South', secs: i ? 55 : 40 }] } }));
  assert.equal(linesAt(signs)[0].calls, 5);
  assert.equal(nextBuses(signs, 0).length, 1);
  assert.equal(nextBuses(signs, 0)[0].secs, 40);
}

function boarding() {
  // Include stops on both sides of a grid-cell boundary, at any heading.
  for (let a = 0; a < Math.PI * 2; a += .07) {
    const nx = Math.cos(a), nz = Math.sin(a);
    const stop = { x: 15.97, z: -16.03, nx, nz };
    const stall = (u, v = -1.2) => ({
      x: stop.x + nz * u + nx * v, z: stop.z - nx * u + nz * v, nx, nz, length: 6.5
    });
    const at = stall(0), approach = stall(-10.8), nose = stall(7);
    const opposite = { ...at, nx: -nx, nz: -nz };
    const cross = { ...at, nx: nz, nz: -nx };
    const stalls = [approach, opposite, stall(-12), nose, cross, stall(0, 5), at, stall(8), stall(2, -6)];
    const clear = busBays(stalls, [stop, { ...stop }]);
    assert.deepEqual([...clear], [approach, nose, at]);
    assert.equal(busBays(stalls, []).size, 0);
  }
}

function busShelters() {
  const rect = [0, 0, 1, 1];
  for (const fine of [true, false]) {
    const { fixtures, glass } = shelterModel({ times: rect, poster: rect, banner: rect }, fine);
    for (const geo of [fixtures, glass]) {
      const { position, normal, finish } = geo.attributes;
      for (const a of Object.values(geo.attributes)) {
        assert.equal(a.count, position.count);
        assert.ok(a.array.every(Number.isFinite));
      }
      for (let i = 0; i < geo.index.count; i += 3) {
        const [j, k, l] = geo.index.array.subarray(i, i + 3);
        const [p, q, r] = [j, k, l].map(n => new THREE.Vector3().fromBufferAttribute(position, n));
        const n = q.sub(p).cross(r.sub(p));
        assert.ok(n.length() > 1e-8);
        const kind = Math.round(finish.getZ(j) * 255);
        if (kind === signs.ROOF && Math.abs(p.x) > 1.957 && Math.abs(n.normalize().x) > .95) assert.ok(n.x * p.x > 0);
        if (kind === signs.SASH || kind === signs.DISPLAY) assert.ok(normal.getZ(j) > .99);
        if (kind === signs.POSTER) assert.ok(Math.abs(normal.getX(j)) > .99);
      }
      geo.dispose();
    }
  }
  const block = {}, space = { clear: () => true, nearCut: () => false };
  const world = { blockAt: () => block, ground: () => 12, space };
  // Rotate the pad across tile boundaries. A sign on the opposite
  // pavement must never win, even if more trips serve it.
  for (let a = 0; a < 6.28; a += .14) {
    const x = 23.89, z = -47.96, c = Math.cos(a), s = Math.sin(a);
    const pads = [[x, z, a, 5.4]];
    const st = { x: x + 3 * c + 4 * s, z: z - 3 * s + 4 * c, nx: -s, nz: -c, calls: 200 };
    const boxes = [], routes = [];
    const stops = [{ ...st, nx: s, nz: c, calls: 500 }, st, { ...st, calls: 100 }];
    const b = shelterPlan(stops, world, boxes, q => routes.push(q), pads);
    assert.equal(b.sites.length, 1);
    const p = b.sites[0];
    assert.equal(p.stop, st);
    assert.equal(routes.length, 1);
    assert.equal(b.seats.length, 3);
    assert.equal(boxes.length, 5);
    for (const seat of b.seats) {
      assert.ok(seat.covered && boxes.includes(seat.box));
      close(b.top(seat.x, seat.z), seat.y - HIP);
      for (const [u, v, k] of p.roof.planes) assert.ok(u * seat.x + v * seat.z < k);
    }
    const station = createSeats({ seats: b.seats });
    const trySit = (u, v) => {
      const a = p.point(u, v);
      return station.nearest(a.x, a.z, 1.5, p.y);
    };
    assert.ok(trySit(-.4, .72)?.seat.covered);
    assert.equal(trySit(-.4, -1), null);
    assert.equal(trySit(-2, 0), null);
    const walk = p.point(.92, 4.95), clear = p.point(1.24, 4.9);
    close(b.top(walk.x, walk.z), 12 + WALK_Y);
    assert.equal(b.top(clear.x, clear.z), -Infinity);
    for (const obstacle of [{ space: { clear: () => false } }, { ground: (x, z) => x + z },
      { space: { ...space, nearCut: () => true } }, { blockAt: () => null }]) {
      const empty = shelterPlan([st], { ...world, ...obstacle }, [], () => assert.fail(), pads);
      assert.equal(empty.sites.length, 0);
    }
  }
}

function aprons() {
  // An oblique opening crossing a hash-cell boundary. Both the
  // mailbox exclusion radius and the ramp must span that boundary.
  const rows = new Float32Array([20, -40, -.6, .8, 3.2]);
  const index = drivewayCuts(rows);
  assert.equal(index, drivewayCuts(rows));
  assert.ok(index.near(19, -41));
  assert.ok(index.near(21, -39));
  assert.ok(!index.near(22, -42));
  const height = (d, s) => index.support(20 + .6 * d + .8 * s, -40 - .8 * d + .6 * s,
    .6, -.8, .35, () => .208);
  close(height(0, 0), rollOnApron(0, 1, .35, 0, .208));
  assert.ok(height(0, 1.57) > height(0, 0));
  assert.equal(height(0, 1.64), -1);
  close(flareWidth(3.2), .42);
  close(flareWidth(1), .2);
  // Independent reference: rest a circular tyre on the road, cut
  // and paving samples, and find the highest point of first contact.
  for (const r of [.29, .46]) for (const f of [.24, .72, 1]) for (const lip of [0, .105]) {
    let last = 0;
    for (let i = 0; i <= 36; ++i) {
      const d = -r + i / 36 * (r + CURB_DEPTH);
      let high = 0;
      for (let j = 0; j <= 3000; ++j) {
        const t = j / 3000 * r, p = d + t * f;
        if (p < 0) continue;
        const y = p >= CURB_DEPTH ? .208 : Math.max(lip, .15 * p / CURB_DEPTH);
        high = Math.max(high, y + Math.sqrt(r * r - t * t) - r);
      }
      const value = rollOnApron(d, f, r, lip, .208);
      close(value, high, .0007);
      assert.ok(value >= last - 1e-6 && value <= .208001);
      last = value;
    }
    close(last, .208);
  }
}

function gradedPorches() {
  const spec = {
    masses: [{ id: 'front', x: 0, z: 0, w: 8, d: 10, base_h: 0 }],
    openings: [{ mass: 'front', face: 'front', x: 3.1, w: .95, kind: 'door', y: .45 }],
    boxes: [
      { x: 2.5, z: -1, y: 0, w: 1.8, d: 1, h: .45, label: 'front steps' },
      { x: 0, z: -4, y: 0, w: 8, d: .25, h: .37, label: 'stone retaining wall' },
      { x: 5, z: -4.8, y: 0, w: .3, d: .5, h: 1, label: 'mailbox' }
    ],
    number: { on: 'mailbox', box: 2 }
  };
  const grade = (x, z) => -.57 - x * .015 + z * .092;
  const plan = fitDraft(spec, grade);
  assert.equal(plan.flights.length, 1);
  assert.equal(plan.parts.length, 1);
  assert.equal(spec.boxes.length, 3);
  assert.equal(plan.spec.boxes[plan.spec.number.box], spec.boxes[2]);
  const p = plan.flights[0];
  assert.ok(p.n >= 7 && p.riser <= .19 && p.tread >= .265);
  close(p.top - p.n * p.riser, grade(p.x, p.z - p.length));
  assert.equal(plan.spec.boxes.filter(b => b.label === 'stair nosing').length, p.n - 1);
  for (const b of plan.stone) {
    assert.ok(b.h > 0 && b.y <= grade(b.x, b.z));
    if (b.label.includes('wall')) assert.ok(b.x + b.w < p.x - p.width / 2 || b.x > p.x + p.width / 2);
  }
  const rot = .934, c = Math.cos(rot), s = Math.sin(rot);
  const world = (x, z) => [-650 + c * x - s * z, 913 - s * x - c * z];
  const [porch, stair] = draftEntries(plan, 31, rot, world);
  close(porch.walk.flat, 31.45);
  close(stair.walk.ux, s);
  close(stair.walk.uz, c);
  close(stair.walk.y0 - stair.walk.riser, stair.maxY);
  const end = world(p.x, p.z - p.length);
  close(stair.obb.cx * 2 - stair.walk.ox, end[0]);
  close(stair.obb.cz * 2 - stair.walk.oz, end[1]);
  // The original run is already complete on a nearly level lot.
  assert.equal(fitDraft(spec, () => .28).flights.length, 0);
}

function tyreShadows() {
  const inst = instancedFootprints(2);
  assert.equal(inst.sizes, inst.geometry.getAttribute('axleSize'));
  assert.equal(inst.geometry.index.count, 6);
  const parked = instancedFootprints(1, 1, true);
  const { position } = parked.geometry.attributes;
  assert.equal(parked.geometry.index.count, 24);
  assert.equal(parked.geometry.getAttribute('roadTwist'), parked.bends);
  function corner(i, bend) {
    const p = new THREE.Vector3().fromBufferAttribute(position, i);
    p.y += 4 * p.x * p.z * bend;
    return p;
  }
  const bike = footprint({ moto: true, wb: 1.04, wheelRadius: .34, zFront: .86, zRear: -.86 });
  assert.deepEqual([bike.x, bike.z], [0, .52]);
  const board = footprint({ moto: true, wb: 0, side: .27, wheelRadius: .085, zFront: .085, zRear: -.085 });
  assert.deepEqual([board.x, board.z], [.27, 0]);
  const patch = new THREE.Matrix4();
  for (const spec of [
    { wheelX: .8, wheelZ: 1.4, wheelRadius: .35, zFront: 2.22, zRear: -2.28 },
    { wheelX: .91, wheelZ: 1.92, wheelRadius: .44, zFront: 2.7, zRear: -2.97 }
  ]) {
    const f = footprint(spec);
    assert.ok(f.w > f.x && f.l > f.z);
    const u = f.x / (2 * f.w), v = f.z / (2 * f.l);
    for (const yaw of [0, .52, -2.4]) for (const twist of [0, .016, -.016, .108, -.108]) {
      const wheels = [];
      for (const i of [-1, 1]) for (const j of [1, -1]) {
        const pos = new THREE.Vector3(i * f.x, 0, j * f.z).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
        pos.y = 14 + pos.x * .16 + pos.z * .09 + f.radius + i * j * twist;
        wheels.push(new THREE.Matrix4().setPosition(pos.x + 660, pos.y, pos.z - 820));
      }
      const bend = parkedFootprint(patch, f, wheels);
      const verts = parked.geometry.index.array;
      const surface = [];
      for (let i = 0; i < verts.length; i += 3) {
        const [a, b, c] = Array.from(verts.slice(i, i + 3), j => corner(j, bend).applyMatrix4(patch));
        const n = new THREE.Triangle(a, b, c).getNormal(new THREE.Vector3());
        assert.ok(n.y > 0);
        surface.push([a, b, c]);
      }
      for (let k = 0; k < 4; k++) {
        const tyre = new THREE.Vector3().setFromMatrixPosition(wheels[k]);
        const point = new THREE.Vector3(k < 2 ? -u : u, 0, k % 2 ? -v : v).applyMatrix4(patch);
        close(point.x, tyre.x);
        close(point.z, tyre.z);
        const ray = new THREE.Ray(tyre, new THREE.Vector3(0, -1, 0));
        const hit = new THREE.Vector3();
        assert.ok(surface.some(([a, b, c]) => ray.intersectTriangle(a, b, c, true, hit)));
        close(hit.y, tyre.y - f.radius + .03);
      }
    }
  }
  inst.geometry.dispose();
  parked.geometry.dispose();
}

function trunkImpacts() {
  const oak = { x: 0, z: 0, trunk: .303 }, radius = trunkRadius(oak);
  assert.ok(treeGive(oak.trunk) > 21 * Math.sqrt(2));
  assert.ok(treeGive(.148) < 13);
  for (const yaw of [0, .73, 2.8, -1.2]) {
    const sin = Math.sin(yaw), cos = Math.cos(yaw);
    const body = { hx: .94, hz: 2.29, centerZ: .08, sin, cos };
    const at = (a, b, out) => trunkContact(oak, a * cos + b * sin, b * cos - a * sin, body, out);
    for (const end of [-1, 1]) {
      const b = end * (body.hz + radius) - body.centerZ, hit = {};
      assert.ok(!at(.42, b + end * .008));
      assert.ok(at(.42, b - end * .008, hit));
      close(hit.depth, .008);
      close(hit.nx, sin * end);
      close(hit.nz, cos * end);
      assert.ok(!at(body.hx + radius - .03, b - end * .03)); // past a rounded corner
      assert.ok(at(body.hx + radius - .03, 0, hit));
      close(hit.depth, .03);
      close(hit.nx, cos);
      close(hit.nz, -sin);
    }
  }
  function hit(speed, x = 0, nz = -1, keep = 0, dt = 1 / 120) {
    const car = { chassisPivot: { rotation: { x: 0, z: 0 } }, position: { x: 0, z: 0 },
      speed, vx: 0, vz: 0, pitchVel: 0, rollVel: 0, heaveVel: 0, heaveY: 0 };
    const shake = treeStrike(car, { x, z: -2 * nz }, 0, 1, 0, nz, speed, keep);
    let pitch = 0, roll = 0, high = 0, low = 0, rebound = 0;
    for (let t = 0; t < 1.2; t += dt) {
      stepSuspension(car, 0, 0, false, dt);
      const { x, z } = car.chassisPivot.rotation;
      if (Math.abs(x) > Math.abs(pitch)) pitch = x;
      rebound = Math.max(rebound, x * nz);
      if (Math.abs(z) > Math.abs(roll)) roll = z;
      high = Math.max(high, car.heaveY);
      low = Math.min(low, car.heaveY);
    }
    assert.deepEqual([car.speed, car.vx, car.vz, car.position.x, car.position.z], [speed, 0, 0, 0, 0]);
    const r = car.chassisPivot.rotation;
    assert.ok(Math.abs(r.x) + Math.abs(r.z) + Math.abs(car.heaveY) < .003);
    return { shake, pitch, roll, high, low, rebound };
  }
  const direct = hit(10), brush = hit(1), tree = hit(14, .56, -1, .62);
  assert.equal(direct.roll, 0);
  // A visible second movement without stretching the rear axle away from the body.
  assert.ok(direct.pitch > .065 && direct.pitch < .105 && direct.rebound > .035);
  assert.ok(direct.high > .025 && direct.high < .06 && direct.low < -.01);
  assert.equal(hit(10, 0, 1).pitch, -direct.pitch);
  assert.ok(brush.high < .01 && brush.shake < 1.2);
  assert.ok(tree.shake > brush.shake && tree.roll < -.03);
  assert.equal(tree.roll, -hit(14, -.56, -1, .62).roll);
  assert.ok(hit(14, .56, -1, .98).high < tree.high);
  assert.ok(Math.abs(hit(10, 0, -1, 0, 1 / 180).pitch - direct.pitch) < .006);
}

function fallenTimber() {
  const wood = (x, y, z, r) => Object.assign(new THREE.Vector3(x, y, z), { r });
  const pin = { x: 0, z: 0, g: 0, dx: 0, dz: 1, trunk: .14, spin: 4,
    stem: () => [wood(0, 0, 0, .14), wood(0, 1.5, 0, .13), wood(0, 5, 0, .09)] };
  assert.equal(fallingLog({ ...pin, trunk: .27 }, () => 0), null);
  assert.equal(fallingLog(pin, (x, z) => .6 * z), null);
  pin.log = fallingLog(pin, () => 0);
  pin.rest = pin.log.rest;
  const body = { sin: 0, cos: 1, hx: .92, hz: 2.2 };
  const car = { position: { x: 0, z: -2.17 }, speed: 14, vx: 1, vz: 0 };
  const contact = {};
  assert.ok(trunkContact(pin, car.position.x, car.position.z, body, contact));
  followTrunk(car, body, pin, contact);
  close(car.position.z, -2.2 - trunkRadius(pin));
  close(car.speed, .36 * pin.spin);
  close(car.vx, 1);
  for (const t of [.2, .7, 1]) {
    pin.angle = t * pin.rest;
    const m = new THREE.Matrix4().makeRotationX(pin.angle).setPosition(0, pin.log.rise * Math.sin(pin.angle) ** 2, 0);
    poseLog(pin, m);
    assert.equal(pin.log.clear, t === 1);
    pin.stem().forEach((v, i) => close(v.applyMatrix4(m).distanceTo(pin.log.points[i]), 0));
    const brush = foldBranches(m.clone(), pin);
    if (t === 1) assert.ok(Math.abs(new THREE.Vector3(0, 2, -2).applyMatrix4(brush).y) < .25);
  }
  const source = new THREE.BoxGeometry(), group = new THREE.Group(), material = new THREE.MeshBasicMaterial();
  const parts = fallenTree(group, source, material, 12, true);
  parts.show(true, [1, 1, 1, 0], 0);
  parts.pose(new THREE.Matrix4(), new THREE.Matrix4());
  assert.deepEqual(group.children.map(m => m.geometry.drawRange), [{ start: 0, count: 12 }, { start: 12, count: 24 }]);
  parts.dispose();
  assert.ok(!group.children.length && source.index.count === 36 && source.attributes.position.count > 0);
  const set = { x: .8, z: 1.4, centerZ: .05, radius: .325, ground: new Float64Array(4) };
  const test = (x, z, heading, expected) => {
    const c = { position: { x, z }, heading, boxL: 2.2, boxW: .92 };
    set.ground.fill(0);
    assert.equal(rideLogs(c, set, [pin.log]), expected);
    for (let i = 0; i < 4; i++) assert.equal(set.ground[i] > .02, !!(expected & (1 << i)));
    set.ground.fill(0);
    assert.equal(rideLogs(c, set, [pin.log]), 0); // no second thump at rest
    return c;
  };
  test(0, 1.5, 0, 0); // straddled
  test(.8, -1, 0, 1);
  test(-.8, -1, 0, 2);
  test(.8, 2, 0, 5);
  test(.8, 5, 0, 4);
  test(-1.4, 2.5, Math.PI / 2, 3);
  test(1.4, 2.5, Math.PI / 2, 12);
  test(1.4, 2.5, -Math.PI / 2, 3);
  test(.8, -2.1, 0, 0); // before the leading edge
}

function suspension() {
  for (const r of [.3, .452]) {
    const wheels = Array.from({ length: 4 }, () => ({ steerPivot: new THREE.Group() }));
    const set = axleContact({ wheelX: .91, wheelZ: 1.47, wheelRadius: r, archGap: .032,
      zRear: -2.18, zFront: 2.38 });
    close(set.centerZ, .1);
    const { position, uv } = set.geometry.attributes;
    assert.ok(set.geometry.userData.keepArrays);
    assert.equal(set.geometry.index.count, 54);
    for (let i = 0; i < 16; i++) {
      close((uv.getX(i) * 2 - 1) * set.w, position.getX(i));
      close((1 - uv.getY(i) * 2) * set.l, position.getZ(i));
    }
    // A sloped road, a straight apron and each possible diagonal
    // across an 18 cm curb. The opposing diagonals share deflection.
    for (let mask = 0; mask < 16; ++mask) {
      for (let j = 0; j < 4; ++j) {
        set.ground[j] = 28 + (j < 2 ? -.075 : .075) + (j % 2 ? .031 : -.031) + ((mask >> j) & 1) * .18;
      }
      fitAxles(set, 28);
      settleWheels(set, wheels);
      if (mask === 0 || mask === 15) close(set.rise, mask ? .18 : 0);
      for (let i = 0; i < 4; i++) {
        const j = [9, 10, 5, 6][i];
        const dh = wheels[i].steerPivot.position.y - r;
        assert.ok(dh < set.gap && dh >= -.105001);
        close(position.getY(j), dh, .001);
        const centre = 28 + set.rise + position.getZ(j) * Math.tan(set.pitch)
          - position.getX(j) * Math.tan(set.roll);
        // With two opposing wheels on top of the curb, limit the
        // reach at the other two instead of detaching the tyres.
        const error = centre + dh - set.ground[i];
        if (mask === 6 || mask === 9) assert.ok(error > -1e-6 && error < .063);
        else close(error, 0);
      }
    }
    set.geometry.dispose();
  }
}

function drainage() {
  const group = new THREE.Group();
  const place = (g, m, n, tag) => {
    const mesh = new THREE.InstancedMesh(g, m, n);
    mesh.name = tag;
    group.add(mesh);
    return mesh;
  };
  const rows = [];
  const rgb = [.8, .7, .2];
  for (const vertical of [true, false]) {
    const g = eaveModel(vertical);
    assert.ok(g.userData.shared && g.userData.keepArrays);
    assert.ok(g.index.count / 3 < 90);
    const n = g.attributes.normal;
    for (let i = 0; i < n.count; ++i) close(new THREE.Vector3().fromBufferAttribute(n, i).length(), 1);
  }
  const A = { x: 0, z: 0 }, B = { x: 0, z: 10 };
  // A wing covers the middle. The porch covers the first corner.
  gutterRun(rows, A, B, 6, .3, rgb, [[3, 6]], null, { porch: { pw: 4 }, doorT: 2.4 }, true, () => 0);
  // The adjoining run at a hip must use the far end when this
  // corner already has a pipe.
  const corner = rows.slice();
  gutterRun(corner, B, { x: -8, z: 10 }, 6, .446, rgb, [], null, null, false, () => 0, 0);
  close(corner[22 + 6], 4 - .17);
  // One clear end. The other is against the garage surround.
  gutterRun(rows, { x: 240, z: 0 }, { x: 232, z: 0 }, 3, .3, rgb, [], [4, 7.65], null, true, () => .2);
  installGutters(group, rows, place, true);
  const lengths = group.getObjectByName('Eavestroughs'), pipes = group.getObjectByName('Downspouts');
  const M = new THREE.Matrix4();
  const at = (i, p) => { pipes.getMatrixAt(i, M); return new THREE.Vector3(...p).applyMatrix4(M); };
  assert.deepEqual([lengths.count, pipes.count], [3, 2]);
  selectGutters(group, 0, 0, 0);
  assert.deepEqual([lengths.count, pipes.count], [2, 1]);
  close(at(0, [0, 1, .52]).z, 9.83);
  close(at(0, [0, 1, .52]).y, 6 - .128);
  close(at(0, [0, 0, .32]).x, .32);
  close(at(0, [0, 0, .32]).y, .11);
  selectGutters(group, 0, 0, 0, 234, 0);
  assert.deepEqual([lengths.count, pipes.count], [3, 2]);
  selectGutters(group, 0, 234, 0);
  assert.deepEqual([lengths.count, pipes.count], [1, 1]);
  close(at(0, [0, 0, .32]).x, 239.83);
  close(at(0, [0, 0, .32]).y, .31);
}

function mailboxes() {
  const ray = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, -1, 0));
  for (const rich of [false, true]) for (const up of [false, true]) {
    const g = postbox(up, rich);
    const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial());
    const highest = x => {
      ray.ray.origin.set(x, 2, 0);
      return ray.intersectObject(mesh)[0]?.point.y;
    };
    // Check the outside of the curved crown, away from the latch.
    close(highest(0), 1.227, .003);
    assert.ok(highest(.08) < 1.19 && highest(.08) > 1.16);
    assert.equal(g.boundingBox.max.y > 1.29, up);
    assert.ok(g.boundingBox.min.y < 0 && g.boundingBox.max.z < .32);
    assert.ok(g.index.count / 3 <= (rich ? 600 : 150));
    if (rich) {
      const f = g.attributes.finish, n = g.attributes.normal;
      const faces = [];
      for (let i = 0; i < f.count; i++) if (Math.round(f.getZ(i) * 255) === 3) {
        faces.push([n.getX(i), n.getZ(i)]);
      }
      assert.equal(faces.filter(([x]) => x < -.999).length, 4);
      assert.equal(faces.filter(([, z]) => z > .999).length, 4);
    } else assert.ok(g.userData.keepArrays && g.userData.shared);
  }
}

function coachwork() {
  const shell = new THREE.BoxGeometry(1.8, .834, 4.48).translate(0, .689, 0);
  // Slope the fascia in both directions, away from its bumper.
  const p = shell.attributes.position;
  for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) * (1 - p.getY(i) * .049));
  const body = z => ({ xB: .81, ySill: .272, yB: Math.abs(z) === 1.4 ? .77 : .272, yT: 1.106 });
  const layout = { body, belt: { cowl: { y: .908 }, deck: { y: 1.03 } }, archR: .39 };
  for (const name of ['sedan', 'evsedan', 'wedgetruck', 'pickup']) {
    const ev = name === 'evsedan' || name === 'wedgetruck';
    const s = { name, zFront: 2.24, zRear: -2.24, wheelZ: 1.4, wheelX: .786, wheelRadius: .35,
      tail: { sill: [.18, .272] }, handles: [-.19, -.86], bedCover: name === 'pickup',
      cabin: { cowl: .86, deck: -1.74 }, grille: [.734, ev ? .001 : .36, .09],
      intake: [.395, .518, .065], plates: [.42, .64], taillight: [.59, .84, .245, .066] };
    assert.equal(electricBody(s), ev);
    for (const detail of [0, 1, 2]) {
      const g = carFittings(s, layout, shell, 10, detail);
      assert.equal(carFittings(s, layout, shell, 10, detail), g);
      assert.ok(g.index.count / 3 < [80, 460, 1600][detail]);
      const { position, partId, uv } = g.attributes;
      assert.equal(position.count, uv.count);
      assert.ok(partId.array.every(id => id === 10));
      assert.ok(uv.array.every(v => v >= 0 && v <= 1));
      g.computeBoundingBox();
      assert.ok(g.boundingBox.min.y > .077 && g.boundingBox.max.z < 2.34);
      let lip = 0;
      for (let i = 0; i < position.count; i++) {
        if (position.getY(i) < .320 && Math.abs(Math.abs(position.getX(i)) - .5) < .07 && position.getZ(i) < -2.13) lip++;
      }
      assert.equal(lip > 0, !ev && detail === 2);
      g.dispose();
    }
  }
  shell.dispose();
}

function laneTiles() {
  // A street across the wrap at the origin, with two worn wheel
  // paths and a bank against each curb.
  const paint = laneField([{ x0: -260, z0: 0, sx: -256, sz: 0, dx: 1, dz: 0,
    span: 520, len: 512, lanes: [-1.7, 1.7], half: 5 }]);
  const a = new Uint8Array(LANE_PIXELS ** 2 * 4);
  const wrap = x => (Math.floor(x * LANE_PIXELS / WIDTH) % LANE_PIXELS + LANE_PIXELS) % LANE_PIXELS;
  const read = (x, z, channel) => a[4 * (wrap(x) + wrap(z) * LANE_PIXELS) + channel];
  paint(a, 0, -TILE, -TILE);
  assert.ok(read(-.1, -.9, 0) > 230);
  assert.ok(read(.1, .9, 0) > 230);
  assert.ok(read(0, 4.4, 1) > 225);
  const before = a.slice();
  paint(a, 0, 0, 0);
  paint(a, 2, 2 * TILE, TILE);
  for (let x = -40; x < 40; x += .25) for (let z = -6; z < 6; z += .25) {
    const k = 4 * (wrap(x) + wrap(z) * LANE_PIXELS);
    assert.equal(a[k], before[k]);
    assert.equal(a[k + 1], before[k + 1]);
    assert.equal(a[k], a[k + 2]);
    assert.equal(a[k + 1], a[k + 3]);
  }
  // Moving one view a whole texture span replaces those tiles only.
  paint(a, 0, 0, WIDTH);
  assert.equal(read(.1, .9, 0), 0);
  assert.equal(read(0, 4.4, 1), 0);
  assert.ok(read(.1, .9, 2) > 230);
  paint(a, 0, -TILE, -TILE);
  assert.ok(read(-.1, -.9, 0) > 230);
}

function reflectedLanes() {
  const stripes = reflectedPaint();
  stripes.add(90, -20, 90, 20, .11, true);
  stripes.add(96, -20, 96, 20, .30, false, 4, .5, -2, -1);
  stripes.add(80, 10, 128, 10, .36, false);
  stripes.add(-960, -18, 1590, -18, .13, true, 12, .5, 0, 1);
  const draw = stripes.finish(), data = new Uint8Array(SIDE * SIDE * 4);
  draw(data, 0, 96, 0);
  draw(data, 2, 108, 0);
  const pixel = (x, z, c) => {
    const s = SIDE / SPAN;
    const i = Math.floor((x - (c < 2 ? 96 : 108)) * s + SIDE / 2);
    const j = Math.floor(z * s + SIDE / 2);
    return data[(i + j * SIDE) * 4 + c];
  };
  assert.ok(pixel(90, 1.5, 0) > 54);
  assert.equal(pixel(90, 1.5, 1), 0);
  assert.ok(pixel(96, 4, 1) > 160);
  assert.equal(pixel(96, 6, 1), 0);
  assert.ok(pixel(119, 10, 3) > 200);
  assert.ok(pixel(102, -18, 0) > 110);
  assert.equal(pixel(108, -18, 0), 0);
  for (let x = 73; x < 131; x += .25) for (let z = -24; z < 24; z += .25) {
    for (const c of [0, 1]) assert.equal(pixel(x, z, c), pixel(x, z, c + 2));
  }
  draw(data, 0, -24, -48);
  assert.equal(pixel(90, 1.5, 0), 0);
  assert.ok(pixel(90, 1.5, 2) > 54);
}

function driverHands() {
  const driver = new PersonCrowd(1, { farDistance: Infinity });
  const mesh = driver.meshes[0], walk = mesh.geometry;
  driver.begin({ open: 1 });
  const g = mesh.geometry, n = g.attributes.position.count;
  assert.notEqual(g, walk);
  assert.equal(driver.lods[0].driver.value.w, 1);
  // In each pose each hand should be one closed surface. Count the
  // two windings of every edge, including the thumb and finger webs.
  const v = new THREE.Vector3();
  for (const bone of [15, 16]) {
    const edges = new Set(), index = g.index.array;
    let vertices = 0, faces = 0;
    for (let i = 0; i < n; i++) {
      if (g.attributes.skin.getX(i) !== bone) continue;
      vertices++;
      assert.equal(g.attributes.skin.getY(i), bone);
      for (const name of ['normal', 'extra']) close(v.fromBufferAttribute(g.attributes[name], i).length(), 1);
      for (const name of ['position', 'hairDelta']) assert.ok(v.fromBufferAttribute(g.attributes[name], i).length() < .13);
    }
    for (let i = 0; i < index.length; i += 3) {
      if (g.attributes.skin.getX(index[i]) !== bone) continue;
      faces++;
      for (let j = 0; j < 3; j++) {
        const a = index[i + j], b = index[i + (j + 1) % 3];
        assert.equal(g.attributes.skin.getX(b), bone);
        edges.add(a * n + b);
      }
    }
    assert.equal(edges.size, faces * 3);
    for (const id of edges) assert.ok(edges.has((id % n) * n + Math.floor(id / n)));
    assert.equal(vertices - edges.size / 2 + faces, 2);
  }
  driver.begin();
  assert.equal(mesh.geometry, walk);
  assert.equal(driver.lods[0].driver.value.w, -1);
  driver.begin({ open: .4 });
  assert.equal(mesh.geometry, g);
}

function cockpits() {
  driverHands();
  const q = new THREE.Object3D(), eye = new THREE.Vector3(), at = eye.clone(), v = eye.clone();
  const art = { keys: [], rev: [0, 0, .3, .3], speed: [.32, 0, .3, .3], power: [.65, 0, .21, .21] };
  for (const [name, beltY, top] of [['sports', .827, 1.21], ['van', 1.205, 2.02], ['evpickup', 1.17, 1.83]]) {
    const spec = { name, zRear: -2, cargo: name === 'van',
      cabin: { cowl: 1, deck: -1.21, roofFront: .1, roofRear: -.89, pillars: [-.39] } };
    const shape = { cabin: () => ({ beltX: .81, beltY, railY: top - .067, railX: .63 }),
      cabinTop: () => top, body: () => ({ yT: beltY, yE: beltY - .02, ySill: .144 }) };
    const l = drivingPosition(spec, shape), driver = seatedDriver(l);
    assert.ok(l.eye.x > 0 && l.eye.y > beltY && top - l.eye.y >= .164);
    for (const fine of [false, true]) {
      const { fittings, rim, lever } = cockpitModel(spec, shape, l, art, fine);
      assert.ok(fittings.index.count + rim.index.count < 33000);
      assert.ok(lever.index.count < 1500);
      for (const g of [fittings, rim, lever]) {
        for (const a of Object.values(g.attributes)) assert.ok(a.array.every(Number.isFinite));
        g.dispose();
      }
    }
    const centre = new THREE.Vector3().copy(l.wheel).sub(l.seat);
    for (const fps of [24, 60, 120]) {
      const motion = brakeMotion();
      const prev = v.clone().fromArray(driver(0).hands[1]);
      let pulled = false;
      for (let i = 0; i < 2 * fps; i++) {
        // A tap, reapplication during return, a hold and a full release
        // while steering changes direction. Only the right hand lets go.
        const now = i / fps;
        const t = motion(true, i === 0 || (now > .59 && now < 1.3), 1 / fps);
        const pose = driver(.65 * Math.sin(now * 4), t);
        close(v.fromArray(pose.hands[0]).distanceTo(centre), l.wheel.r);
        close(at.fromArray(pose.handAxes[1]).length(), 1);
        assert.ok(v.fromArray(pose.hands[1]).distanceTo(prev) < 4.5 / fps);
        prev.copy(v);
        if (t === 1 && now < .59) pulled = true;
        if (t === 0) close(v.distanceTo(centre), l.wheel.r);
        if (t >= .68) {
          const b = l.brake;
          close(v.add(l.seat).sub(b).addScaledVector(at, -b.grip).length(), 0);
          close(at.y, Math.sin(leverAngle(t)));
          close(pose.open, 0);
        }
        if (now > 1.05 && now < 1.3) close(t, 1);
        if (now > 1.75) close(t, 0);
      }
      assert.ok(pulled);
      motion(true, true, .12);
      close(motion(false, true, .01), 0);
      close(motion(true, false, .01), 0);
    }
    for (let i = -20; i <= 20; i++) {
      const pose = driver(i * .12);
      // The fingers meet the rim. The knuckle axis lies along its
      // tangent, even at full lock, where the rim slips in the hands.
      for (const side of [0, 1]) {
        v.fromArray(pose.hands[side]).sub(centre);
        close(v.length(), l.wheel.r);
        close(v.dot(at.fromArray(pose.handAxes[side])), 0);
        close(at.length(), 1);
      }
      q.rotation.set(.18 * Math.sin(i), .5 * i, -.09 * Math.cos(i));
      q.position.set(1778, i, -874);
      q.updateMatrixWorld();
      driverView(l, q.matrixWorld, eye, at, .19 * i, .05, 0);
      close(q.worldToLocal(eye).distanceTo(l.eye), 0);
      driverView(l, q.matrixWorld, eye, at, 0, 0, Math.PI);
      assert.ok(q.worldToLocal(eye).z < spec.zRear);
      assert.ok(q.worldToLocal(at).z < eye.z);
    }
  }
  const read = instrumentCluster();
  for (const [i, speed, gear] of [[0, 0, 'N'], [1, -1.5, 'R'], [2, 2, 'D1'], [3, 0, 'N']]) {
    assert.equal(read({ speed }, 'sports', i).gear, gear);
  }
  const rows = () => Array.from({ length: MIRROR_LIMIT }, () => new THREE.Vector4());
  const pos = rows(), axes = rows(), paint = rows();
  const gather = mirrorTraffic(pos, axes, paint);
  q.rotation.set(0, Math.PI / 2, 0);
  q.position.set(9, 0, 1);
  q.updateMatrixWorld();
  const car = { position: q.position, heading: q.rotation.y, chassisPivot: q };
  const cm = { entities: { car }, nearColliders: () => [] };
  const make = d => ({ edge: true, x: 9 - d, z: 1, halfL: 2, halfWidth: .85, yaw: Math.PI / 2, yawOffset: 0 });
  const vehicles = { cars: [make(-9), make(68), make(10)], buses: [] };
  assert.equal(gather(cm, vehicles), 1);
  close(pos[0].z, -10);
  close(axes[0].x, 1);
  cm.nearColliders = () => [{ parked: { x: 5, z: 1, yaw: 0, g: 0, y: 0, halfW: .86, halfL: 2, paint: [.2, .3, .4] } }];
  cm.parkedRevision = 1;
  assert.equal(gather(cm, vehicles), 2);
  close(pos[0].z, -4);
  assert.equal(paint[0].w, 0);

  // Shop glass uses world coordinates on either side of a viewer.
  // Include the car we drive and distinguish the unlit parked vehicle.
  const shop = mirrorTraffic(pos, axes, paint);
  cm.activeMode = 'car';
  cm.carLook = { hex: 0xff0000 };
  Object.assign(car, { boxW: .84, boxL: 2, cockpit: { layout: { top: 1.44 } } });
  assert.equal(shop(cm, vehicles, null, q.position), 4);
  assert.deepEqual(pos.slice(0, 4).map(v => v.x), [5, 18, -1, 9]);
  assert.deepEqual(paint.slice(0, 4).map(v => v.w), [-1, 1, 1, 1]);
  assert.deepEqual(paint[3].toArray(), [1, 0, 0, 1]);
  close(axes[3].x, 0);
  close(axes[3].y, 1);
  cm.activeMode = 'person';
  assert.equal(shop(cm, vehicles, null, q.position), 3);
  cm.nearColliders = () => [];
  cm.parkedRevision++;
  vehicles.cars = Array.from({ length: 32 }, (_, i) => make(36 - i));
  assert.equal(gather(cm, vehicles), MIRROR_LIMIT);
  assert.ok(pos.every(v => v.z >= -4.001 - MIRROR_LIMIT));
}

// In the survey the datum is set by the highest point of any wall.
// Every entrance still needs a complete bay and a usable threshold.
function entrances() {
  const at = (span, ground, nearby = [], pier = 0) =>
    entryGrade(0, 0, 0, 1, span, 21.7, 26, pier, 3, nearby, ground);
  const flat = () => 15;
  const foyer = at(15, flat);
  assert.equal(foyer.double, true);
  close(foyer.u, 7.5);
  close(foyer.level + 21.7, 15.103);
  assert.equal(at(15, flat, [], 1.2).double, false);
  assert.equal(at(2.7, flat), null);
  assert.equal(at(12, x => x * .17), null);
  assert.equal(at(12, (x, z) => z * .3), null);
  const obstruction = { x0: 6, z0: 0, x1: 9, z1: 2, polygons: [{ holes: [],
    outer: [{ x: 6, z: 0 }, { x: 9, z: 0 }, { x: 9, z: 2 }, { x: 6, z: 2 }] }] };
  const moved = at(15, flat, [obstruction]);
  close(Math.abs(moved.u - 7.5), 3);
  // The normal matters. A jamb remains on the high side of the grade
  // when the wall is turned and translated on the map.
  for (let i = 0; i < 16; i++) {
    const nx = Math.sin(i * .4), nz = Math.cos(i * .4);
    const grade = (x, z) => 8 + .04 * ((x - 37) * nz - (z + 23) * nx);
    const p = entryGrade(37, -23, nx, nz, 15, 12, 20, 0, 3, [], grade);
    close(p.u, 7.5);
    close(p.level + 12, 8 + .04 * (7.5 + .95) + .103);
  }
}

function hillside() {
  const style = { facadeFloorHeight: 3, facadeWindowWidth: 3, facadePier: 1 };
  const bays = (floor, base = .3) => lowerFloors(0, 0, 0, 1, 20, 12, base, style, floor);
  assert.equal(bays(() => 11), null);
  assert.equal(bays(() => 1, 9.1), null);
  assert.deepEqual(bays(() => 5), [{ end: 1, depth: 6 }]);
  const tiers = bays(x => 12 - .52 * x);
  assert.equal(tiers[0].depth, 0);
  assert.equal(tiers[tiers.length - 1].depth, 6);
  assert.equal(tiers[tiers.length - 1].end, 1);
  let start = 0;
  for (const { end, depth } of tiers) {
    assert.ok(end > start);
    if (start) close((20 * start - 1) % 3, 0);
    close(depth % 3, 0);
    start = end;
  }
  // One high spot at the far jamb precludes that bay only.
  const hill = bays(x => x > 6.7 && x < 7 ? 11 : 7);
  assert.deepEqual(hill, [{ end: .2, depth: 3 }, { end: .35, depth: 0 }, { end: 1, depth: 3 }]);
}

// Two parking structures, each on a four-cell corner. All their floors
// can be visible simultaneously, including when the players separate.
function carShadows() {
  const spots = [];
  for (const center of [-8 * SHADE_REACH, 0, 8 * SHADE_REACH]) {
    for (let i = 0; i < 420; i++) spots.push({ x: center + (i % 10 - 5) * 3, z: (i % 14 - 7) * 6, y: 3 * (i % 3) });
  }
  assert.ok(shadeCapacity(spots, SHADE_REACH, 1) >= 420);
  const room = shadeCapacity(spots, SHADE_REACH, 2);
  assert.ok(room >= 840 && room < spots.length);
  const group = new THREE.Group();
  const batch = carCasters(group, room, 3);
  const spec = { zFront: 2, zRear: -3, halfWidth: [[0, .92]], edge: [[0, .96]],
    sill: [[0, .25]], cabin: { roofY: [[0, 1.53]], roofFront: 0, roofRear: -1, deck: -2, cowl: 1 } };
  const van = { ...spec, cargo: { rise: [[0, .8]] } };
  const pose = new THREE.Matrix4(), out = new THREE.Matrix4();
  batch.begin();
  for (let i = 0; i < 840; i++) {
    const { x, y, z } = spots[i];
    assert.equal(batch.add(i % 2 ? van : spec, pose.makeTranslation(x, y, z)), i * 2);
  }
  batch.end();
  const [mesh] = group.children;
  assert.equal(group.children.length, 1);
  assert.ok(mesh.visible && mesh.castShadow && !mesh.layers.isEnabled(0) && mesh.layers.isEnabled(3));
  assert.equal(mesh.count, 1680);
  mesh.getMatrixAt(1679, out);
  close(out.elements[13] + out.elements[5], spots[839].y + 2.33);
  // A car sliding off its stall takes both halves of its shadow with it.
  batch.move(0, spec, pose.makeRotationY(Math.PI / 2).setPosition(8, 4, -3));
  for (const i of [0, 1]) {
    mesh.getMatrixAt(i, out);
    close(out.elements[12], 7.5);
    close(out.elements[14], -3);
  }
  batch.begin();
  batch.end();
  assert.ok(!mesh.visible && mesh.count === 0);
  mesh.geometry.dispose();
  mesh.material.dispose();
  mesh.dispose();
}

// The shader subtracts the mean of the value and relief channels, so
// the last mip leaves no change of brightness or height along the road.
function aggregate() {
  for (const n of [512, 256]) {
    const map = asphaltTile(n), { data } = map.image;
    assert.equal(map.wrapS, THREE.RepeatWrapping);
    assert.equal(map.wrapT, THREE.RepeatWrapping);
    assert.ok(map.generateMipmaps);
    assert.equal(data.length, n * n * 4);
    let exposed = 0;
    const sum = [0, 0, 0, 0];
    for (let i = 0; i < data.length; i += 4) {
      for (let j = 0; j < 4; j++) sum[j] += data[i + j];
      if (data[i + 3] > 205) exposed++;
    }
    for (const [channel, mean] of [.50, .52, .61, .055].entries()) {
      close(sum[channel] / (n * n * 255), mean, .012);
    }
    assert.ok(exposed > 0 && exposed < .025 * n * n);
    map.dispose();
  }
}

// Window geometry uses the same local coordinates and door mask as facadeCell.
function frontages() {
  const crown = corniceGeometry();
  crown.computeBoundingBox();
  const dimensions = crown.boundingBox.getSize(new THREE.Vector3());
  for (const extent of dimensions.toArray()) close(extent, 1);
  assert.ok(crown.attributes.color.count === crown.attributes.normal.count);
  crown.dispose();
  close(upperStorey(6, 4), 4);
  const pitch = upperStorey(10.6, 4);
  close(pitch, 3.24);
  for (let h = 6.9; h <= 90; h += .05) {
    const v = upperStorey(h, 4);
    assert.ok(v >= 2.72 && v <= 4.35);
    assert.ok(4 + v <= h - .12 + 1e-6);
  }
  const f = { x: 4, z: 8, nx: 1, nz: 0, ground: 30, height: 10.6,
    width: 11, pitch, shop: true, foyer: null };
  const mat = { facadeFloorHeight: 4, facadeWindowWidth: 2, facadePier: .5, facadeInset: { x: .25, y: .2 } };
  const blocks = [{ facade: 0, frontages: [f] }];
  for (const light of [true, false]) {
    const group = new THREE.Group();
    const stream = facadeTrim(group, [mat], (a, n) => assert.ok(n <= a.count), light);
    stream(blocks, 10, 4);
    const windows = group.getObjectByName('StoneLintels');
    assert.equal(windows.castShadow, !light);
    const plane = windows.geometry.attributes.wallPlane;
    assert.ok(plane.isInstancedBufferAttribute);
    assert.deepEqual([plane.getX(0), plane.getY(0), plane.getZ(0)], [1, 0, 4]);
    assert.equal(windows.count, 10);
    const out = new THREE.Matrix4();
    for (let i = 0; i < windows.count; i++) {
      windows.getMatrixAt(i, out);
      const el = out.elements;
      close(el[2], -1);
      close(el[5], .6 * pitch);
      close(el[8], 1);
      close(el[12], 4);
      close(el[13], 34 + (.2 + Math.floor(i / 5)) * pitch);
      close(el[14], 6.5 - (i % 5) * 2);
    }
    stream(blocks, -20, 0);
    assert.ok(group.children.every(m => !m.visible && m.count === 0));
    stream(blocks, -20, 0, 10, 4);
    assert.equal(windows.count, 10);
    f.shop = false;
    f.foyer = { u: 5.5, level: .1 };
    stream(blocks, 10, 4);
    assert.equal(windows.count, 14);
    windows.getMatrixAt(2, out);
    close(out.elements[14], .5); // skipped the centre door
    f.shop = true;
    f.foyer = null;
    const panels = group.getObjectByName('ShopFriezes');
    assert.equal(panels.count, 0);
    f.height = 6;
    f.pitch = upperStorey(6, 4);
    stream(blocks, 10, 4);
    assert.equal(windows.count, 0);
    assert.ok(panels.count > 1);
    for (let i = 0; i < panels.count; i++) {
      panels.getMatrixAt(i, out);
      const el = out.elements;
      assert.ok(el[13] > f.ground + 4 && el[13] + el[5] < f.ground + 6);
      assert.ok(el[14] - Math.abs(el[2]) / 2 > -3 && el[14] + Math.abs(el[2]) / 2 < 8);
    }
    f.shop = false;
    stream(blocks, 10, 4);
    assert.equal(panels.count, 0);
    f.shop = true;
    f.doors = [{ u: 3, level: .2, steps: 3, rise: .16, base: -.4 }];
    stream(blocks, 10, 4);
    const steps = group.getObjectByName('ShopSteps');
    assert.equal(steps.count, 3);
    const rails = group.getObjectByName('ShopHandrails');
    assert.equal(rails.count, 12);
    for (let i = 0; i < rails.count; i++) {
      rails.getMatrixAt(i, out);
      assert.ok(out.determinant() > 0);
    }
    for (let i = 0; i < 3; i++) {
      steps.getMatrixAt(i, out);
      const h = stream.stepTop(4.18 + i * .275, 5);
      close(h, 30.2 - i * .16);
      close(h, out.elements[13] + out.elements[5]);
    }
    assert.equal(stream.stepTop(4.2, 6.2), -Infinity);
    assert.equal(stream.stepTop(4.2, 5, 26), -Infinity);
    stream(blocks, 500, 500);
    assert.equal(stream.stepTop(4.2, 5), -Infinity);
    delete f.doors;
    Object.assign(f, { shop: true, height: 10.6, pitch });
    for (const mesh of group.children) {
      const { normal, position } = mesh.geometry.attributes;
      for (let i = 0; i < normal.count; i++) {
        close(new THREE.Vector3().fromBufferAttribute(normal, i).length(), 1);
        if (normal.getZ(i) > .99) assert.ok(position.getZ(i) > 0);
      }
      mesh.geometry.dispose();
      mesh.dispose();
    }
    windows.material.dispose();
  }
}

function shopHardware() {
  for (const light of [false, true]) {
    const g = shopAwning(light);
    g.computeBoundingBox();
    const { min, max } = g.boundingBox;
    close(min.z, -.5);
    close(max.z, .5);
    assert.ok(min.x + .75 < 0 && min.y + 3.05 > 2.34);
    assert.ok(max.x + .75 < canopy.out + .022); // behind the name
    const n = g.attributes.normal;
    for (let i = 0; i < n.count; i++) close(new THREE.Vector3().fromBufferAttribute(n, i).length(), 1);
    g.dispose();
  }
  for (const round of [false, true]) {
    const check = (points, normal) => {
      const [a, b, c] = points.map(p => new THREE.Vector3(...p));
      close(b.sub(a).cross(c.sub(a)).normalize().dot(new THREE.Vector3(...normal)), 1);
    };
    let count = 0;
    const face = (points, normal, uv) => {
      check(points, normal);
      for (const [x, y, z] of points) {
        assert.ok(y >= 2.61 && y <= 3.62);
        assert.ok(-.8 * x + .6 * z > .3 && -.8 * x + .6 * z < 1.4);
      }
      const side = .6 * normal[0] + .8 * normal[2];
      // Texture reads left to right from both approaches.
      for (let i = 0; i < 3; i++) {
        const [x, , z] = points[i];
        close(uv[i][0], side * (.84 + .8 * x - .6 * z) / .5);
      }
      count++;
    };
    bracket({ face, quad: check }, { x: 0, z: 0, ux: .6, uz: .8, y: 3.11, radius: .5, round }, (s, t) => [s, t]);
    assert.equal(count, round ? 40 : 16);
  }
}

function lampPosts() {
  for (const quality of ['near', 'far', 'mobile']) {
    const post = singlePost(quality), { pole, glass } = twinLamp(quality);
    for (const g of [post, pole]) {
      const { color, normal, position } = g.attributes;
      assert.equal(color.count, position.count);
      assert.ok(position.array.every(Number.isFinite) && normal.array.every(Number.isFinite));
      g.computeBoundingBox();
      assert.ok(g.boundingBox.min.y <= -.09);
      if (quality !== 'near') assert.ok(g.index.count <= 130 * 3);
    }
    glass.computeBoundingBox();
    close(glass.boundingBox.getCenter(new THREE.Vector3()).y, 4.68);
    // Both shapes still meet the glass after the distance swap.
    assert.ok(post.boundingBox.max.y > 3.84 - .23 && post.boundingBox.max.y < 3.84);
    assert.ok(pole.boundingBox.max.y >= 4.3);
    const p = pole.attributes.position;
    assert.ok(Array.from({ length: p.count }, (_, i) => Math.hypot(p.getX(i) - .48, p.getY(i) - 4.68, p.getZ(i)))
      .some(r => r <= .21));
  }
}

function treeWells() {
  const group = new THREE.Group(), mat = new THREE.MeshBasicMaterial();
  const grade = (x, z) => x * .045 - z * .075;
  const a = { x: 15, z: 41, grate: false, pitRot: 1.17, pitS: .7 };
  treePits(group, [a, { ...a, noPit: true }, { ...a, grate: true, pitS: 1 }], mat, grade);
  assert.equal(group.children.length, 2);
  for (const mesh of group.children) {
    assert.equal(mesh.count, 1);
    const { position, normal, casting } = mesh.geometry.attributes;
    const frame = new THREE.Matrix4();
    mesh.getMatrixAt(0, frame);
    const point = new THREE.Vector3();
    let top = 0, soil = -Infinity, iron = Infinity;
    for (let i = 0; i < position.count; i++) {
      point.fromBufferAttribute(position, i).applyMatrix4(frame);
      const y = point.y - grade(point.x - a.x, point.z - a.z);
      close(y, position.getY(i));
      if (normal.getY(i) < .99) continue;
      top = Math.max(top, y);
      if (casting.getX(i) === 1) soil = Math.max(soil, y);
      if (casting.getX(i) === 2) {
        iron = Math.min(iron, y);
        assert.ok(Math.hypot(position.getX(i), position.getZ(i)) > .31);
      }
    }
    assert.ok(soil > .2 && soil < top);
    if (mesh.name === 'TreeGratings') assert.ok(iron > soil && iron < top);
    else assert.equal(iron, Infinity);
  }
  const simple = new THREE.Group();
  treePits(simple, [a, { ...a, grate: true }], mat, grade, false);
  for (const mesh of simple.children) {
    assert.ok(mesh.geometry.index.count <= 26 * 3);
    const { casting } = mesh.geometry.attributes;
    assert.equal(casting.getX(casting.count - 1), mesh.name === 'TreeGratings' ? 2 : 1);
  }
  const tile = pitTile(192);
  assert.ok(tile.generateMipmaps);
  assert.deepEqual(tile.image.data, pitTile(192).image.data);
}

function curbCollection() {
  const dx = .08, dz = -.14;
  for (const bag of [true, false]) for (const fine of [true, false]) {
    const geometry = bag ? bagGeometry(fine) : cartGeometry([0, 0, 1, .25], fine);
    const { position, normal } = geometry.attributes;
    const triangles = (geometry.index || position).count / 3;
    assert.ok(triangles <= (fine ? 1800 : 140));
    const v = new THREE.Vector3();
    for (let i = 0; i < position.count; i++) {
      close(v.fromBufferAttribute(normal, i).length(), 1);
      assert.ok(position.getY(i) >= 0);
    }
    const height = bag ? .85 : 1.1, r = bag ? .24 : .36;
    const base = new THREE.Matrix4().makeRotationY(-.7);
    if (bag) base.scale(new THREE.Vector3(.93, .86, .93));
    base.setPosition(1, 4, 8);
    for (let i = 0; i < 8; i++) {
      const roll = cartRest({ height, r, base: base.elements, parts: [{ geometry }] });
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(i, .35 * i, -1.71 * i));
      let frames = 0;
      while (!roll.settle(q, dx, dz, 1 / 60)) assert.ok(++frames < 60);
      const fall = new THREE.Matrix4().makeRotationFromQuaternion(q);
      const anchor = roll.local.clone().negate();
      base.premultiply(new THREE.Matrix4().makeTranslation(anchor)).premultiply(fall);
      base.elements[13] += roll.height(q, dx, dz);
      let lowest = Infinity;
      for (let k = 0; k < position.count; k++) {
        v.fromBufferAttribute(position, k).applyMatrix4(base);
        lowest = Math.min(lowest, v.y - dx * v.x - dz * v.z);
      }
      close(lowest, 0);
    }
  }
}

function frontGardens() {
  const lawn = { x0: 0, z0: -4, x1: 12, z1: 0, rings: [
    [0, -4, 12, -4, 12, 0, 0, 0], [2, -3, 3, -3, 3, -1, 2, -1]
  ] };
  const hard = x => x > 10;
  assert.equal(withinYard(lawn, 2.4, -2), false);
  assert.equal(gardenSite({ x: 1.91, z: -2, r: .2 }, [lawn], hard), false);
  assert.equal(gardenSite({ x: 9.92, z: -2, r: .2 }, [lawn], hard), false);
  let sites = 0;
  for (let i = 1; i <= 40; i++) {
    const home = { garden: { x: 0, z: 0, ux: 1, uz: 0, length: 12, door: 6, deck: 0,
      yard: 4, used: [[5, 7, 0, 4]], seed: i / 41 } };
    const plan = bedPlan(home);
    assert.deepEqual(plan, bedPlan(home));
    for (const p of plan) {
      if (!gardenSite(p, [lawn], hard)) continue;
      sites++;
      assert.ok(p.x + p.r <= 5 || p.x - p.r >= 7);
      assert.ok(p.x + p.r <= 10 && p.z - p.r >= -4 && p.z + p.r <= 0);
      assert.equal(habit(p, 190).kind, p.kind);
      for (const d of [0, 60, 337]) {
        const h = habit(p, d);
        assert.ok(!h || h.kind === 'Stubble' || h.kind === 'SeedHeads' || (h.kind === 'Grasses' && h.dry === 1));
      }
    }
  }
  assert.ok(sites > 120);
  for (const kind of ['Hostas', 'Grasses', 'Daisies', 'SeedHeads', 'Salvia', 'Stubble']) {
    const near = perennial(kind), far = perennial(kind, false);
    assert.ok(far.index.count < near.index.count && near.index.count <= 2100 * 3);
    for (const g of [near, far]) {
      for (const a of Object.values(g.attributes)) assert.ok(a.array.every(Number.isFinite));
      g.computeBoundingBox();
      assert.ok(g.boundingBox.min.y < 0 && g.boundingBox.max.y < 1);
    }
    assert.ok(Math.abs(near.boundingBox.max.y - far.boundingBox.max.y) < .05);
  }
  assert.ok(veins().generateMipmaps);
}

for (const test of [frontGardens, curbCollection, lampPosts, treeWells, shopHardware, frontages, ranges, reflections, rail, depot, furniture, shelters, walkers, buses, riverViews, timetable, boarding, busShelters, cockpits, laneTiles, reflectedLanes, coachwork, mailboxes, drainage, suspension, trunkImpacts, fallenTimber, carShadows, tyreShadows, gradedPorches, aprons, aggregate, entrances, hillside]) {
  test();
  console.log('Passed', test.name);
}
