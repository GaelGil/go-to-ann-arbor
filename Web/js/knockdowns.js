import * as THREE from 'three/webgpu';
import { groundHeight, groundSlope } from './terrain.js';
import { parkSolid } from './park-solids.js';
import { cartRest } from './cart-rest.js';
import { treeGive, fallingLog, poseLog, hasShaft } from './tree-contact.js';
import { blockLift } from './wheel-support.js';
import { blockAt, TOWN_BOUNDS } from './city-config.js';
import { random } from '../lamp-game.js';

// Trees, lamp posts, signal poles and sign posts a car can knock over (main.js gives each its collider). Whether a hit
// fells one depends on how fast the car comes at it head on, how heavy the car is, and how stout it is: a sign post
// gives at a crawl, a young street tree at about 30 km/h, a big old oak only to a fast, heavy car. It then tips over the
// way the car was going, about its foot, speeding up as it goes as a falling pole does, and lands with a bounce; it
// lies there from then on, in the way where it lies (main.js onLie). The car loses some of its speed in the hit. A
// fire hydrant is made to break off its flange at a bump: it's thrown ahead of the car, tumbling, bounces along the ground and comes to rest;
// a mailbox (a collection box, or a house's on its post), a trash can, a curb cart (curb-carts.js), a park bench or a
// downtown parking meter or pay station (parking-meters.js) is thrown the same way. A ball diamond's fence panel
// (ball-diamonds.js) is pushed over flat, the low ones easily, the tall backstop's at a brisker speed. A wooden utility
// pole takes a car at about 30 mph, and brings its wires down with it (utility-poles.js). In the parks a flagpole, a
// drinking fountain or a bike rack is tipped over, a grill snapped off its post and thrown, and a picnic shelter that
// loses a post slumps over onto that side, its roof askew.

const G = 9.8;
// The speed (m/s) at which a 1500 kg car fells each kind head on; a tree's grows with its trunk
const GIVE = { sign: 3.5, lamp: 9, signal: 12, hydrant: 2.2, mailbox: 3, postbox: 2, trash: 1.2, cart: 1.0, bench: 2.6, chair: 0.8, table: 1.4, picnic: 3, parasol: 2, fence: 4, backstop: 6, utility: 13,
  flagpole: 6, fountain: 4.5, rack: 3, cycleDock: 3.6, cycleKiosk: 6, grill: 2.5, shelter: 8,
  goalpost: 9, hoop: 7.5, net: 1.3,
  // a yard's fence panel (drafted-yards.js): wood breaks off its posts at about 18 mph, chain link at about 25
  yardfence: 8, chainlink: 11.2,
  // a public pool's chain-link fence (pools.js), at about 25 mph
  poolfence: 11.2,
  // a gas pump (gas-stations.js), sheared off its island at about 19 mph
  pump: 8.5,
  // downtown's parking meters (parking-meters.js): a single meter's head on its pipe post snaps off at a bump, a pay
  // station's cabinet tears off its anchor bolts at about 10 mph
  meter: 2, paystation: 4.5 };
// What's thrown rather than tipped: its centre of mass above its foot, how far that stays off the ground lying down,
// how fast it tumbles for its speed and how much of the car's speed it takes
const THROWN = {
  hydrant: { lift: 0.4, rest: 0.22, spin: 1, take: 0.5 },
  trash: { lift: 0.45, rest: 0.3, spin: 1.1, take: 0.15 },
  // a blue collection box: heavy steel, torn off its bolts, so it goes over and slides more than it flies
  // (`lie`: tall for its foot, it settles over onto its side as it slides, not stood on an end)
  mailbox: { lift: 0.6, rest: 0.3, spin: 0.6, take: 0.4, lie: true },
  // a house's mailbox on its wooden post, snapped off at the foot: light and top-heavy, so it's flung end over end
  postbox: { lift: 0.75, rest: 0.1, spin: 1.15, take: 0.08, lie: true },
  // a wheeled cart at the curb: light, and high for its foot, so it goes end over end
  cart: { lift: 0.55, rest: 0.33, spin: 1.25, take: 0.1 },
  transformer: { lift: .45, rest: .3, spin: .85, take: .42, fling: .55 },
  bench: { lift: 0.4, rest: 0.25, spin: 0.55, take: 0.45 },
  chair: { lift: 0.45, rest: 0.25, spin: 1.2, take: 0.08 },
  table: { lift: 0.4, rest: 0.3, spin: 0.8, take: 0.2 },
  picnic: { lift: 0.4, rest: 0.35, spin: 0.45, take: 0.5 },
  // a park grill's box off the top of its iron post
  grill: { lift: 0.55, rest: 0.25, spin: 0.9, take: 0.25 },
  // a gas pump sheared off its island: a heavy cabinet, so it topples and slides more than it flies, ending on its side
  pump: { lift: .85, rest: .3, spin: .38, take: .45, fling: .54 },
  // a single meter snapped off at its post's foot: the head high on a light pipe, so it goes end over end, coming to
  // rest on its side, the head holding the post a little off the ground
  meter: { lift: 0.85, rest: 0.1, spin: 1.3, take: 0.1, lie: true, fling: 0.6, curb: true },
  // a pay station off its bolts: a heavy steel cabinet with a solar panel on top, tumbling over once or twice and
  // sliding, ending on its back or its side
  paystation: { lift: 0.8, rest: 0.2, spin: 0.7, take: 0.35, lie: true, fling: 0.45, curb: true }
};
// How far over (radians) one tipped comes to rest, where not lying flat: a shelter only sags, on its other posts
const REST = { shelter: 0.3, yardfence: 1.5, chainlink: 1.5, poolfence: 1.5 };
// The ground a thrown thing lands on: the sidewalk's top on a curbed block for what's thrown off one (`curb`), else the ground
const floorOf = (kind, x, z, paved, bounds) => {
  const g = groundHeight(x, z);
  if (bounds) return g + blockLift(x, z, paved);
  if (kind === 'cart' || kind === 'transformer') return g + blockLift(x, z);
  if (!THROWN[kind]?.curb) return g;
  const b = blockAt(x, z);
  return g + (b && !b.median && !(b.park > 0.6) ? TOWN_BOUNDS.sidewalkHeight : 0);
};

// What's thrown can be hit again once it's come to rest, where it lies
const AGAIN = new Set(['cart', 'trash', 'mailbox', 'postbox', 'pump', 'meter', 'paystation', 'transformer']);
// ...and then gives far sooner than it did bolted down: a pump lying loose is a cabinet pushed along the ground
const LOOSE = { bench: .95, picnic: 1.36, trash: .7, pump: 2.5, meter: 1, paystation: 2, transformer: 3 };

function createKnockdowns({ onFall = null, onLand = null, onRest = null, onLie = null, onProp = null, paved = null } = {}) {
  const falling = [];
  const forestFloor = (x, z) => groundHeight(x, z) + blockLift(x, z, paved);
  const turn = new THREE.Matrix4();
  const toFoot = new THREE.Matrix4();
  const roll = new THREE.Matrix4();
  const fromFoot = new THREE.Matrix4();
  const m = new THREE.Matrix4();
  const axis = new THREE.Vector3();

  // The speed a car of `mass` must come at it to fell it
  const giveOf = (item, mass) => (item.kind === 'tree' ? treeGive(item.trunk)
    : (item.loose && LOOSE[item.kind]) || GIVE[item.kind] || 9) * Math.sqrt(1500 / mass);

  function pose(item) {
    axis.set(item.dz, 0, -item.dx);
    toFoot.makeTranslation(-item.x, -item.g, -item.z);
    const lift = item.log ? item.log.rise * Math.sin(item.angle) ** 2 : 0;
    fromFoot.makeTranslation(item.x, item.g + lift, item.z);
    turn.makeRotationAxis(axis, item.angle);
    if (item.log?.twist) {
      const t = Math.min(1, item.angle / item.rest);
      turn.multiply(roll.makeRotationY(item.log.twist * t * t * (3 - 2 * t)));
    }
    turn.premultiply(fromFoot).multiply(toFoot);
    if (item.log) poseLog(item, turn);
    if (item.pose) { item.pose(turn, item.log ? item : null, place); return; }
    const parts = item.parts;
    for (let k = 0; k < parts.length; k += 2) {
      m.fromArray(item.base, k * 8).premultiply(turn);
      place(parts[k], parts[k + 1], m);
    }
    // As the pole comes down the mounting tears loose. The last
    // instance is the can, still at the exact pose we just drew.
    if (item.transformer && item.angle >= item.rest - .32) {
      item.transformer = false;
      const can = { kind: 'transformer', parts: parts.slice(-2), height: .9, r: .41,
        dx: item.dx, dz: item.dz, side: item.canSide, down: true, loose: true };
      item.parts = parts.slice(0, -2);
      can.box = { knock: can, thin: true };
      throwThing(can, 0, m);
    }
    item.posed?.(turn); // (a utility pole's wires come down with it: utility-poles.js)
  }

  // Sets instance i of `mesh`, and wherever the culling moved it to be drawn (its chunk, scene-culling.js) and its
  // shadow's stand-in
  function place(mesh, i, matrix) {
    const moved = mesh.userData.movedTo?.[i];
    if (moved) place(moved[0], moved[1], matrix);
    else {
      mesh.setMatrixAt(i, matrix);
      mesh.instanceMatrix.needsUpdate = true;
      // (its bounds worked out again where it is now: a small chunk's are only about the things standing in it, and
      // one thrown out of them would be culled as out of sight)
      mesh.boundingSphere = null;
    }
    const shadow = mesh.userData.shadowCopy?.[i];
    const proxy = shadow?.[0].mesh;
    if (proxy) {
      proxy.setMatrixAt(shadow[1], matrix);
      proxy.instanceMatrix.needsUpdate = true;
    }
  }

  // A car (its mass) came at `collider`'s item at `speed` head on, going (dx, dz): true when it falls. The car's speed
  // is then multiplied by what's returned in `keep`.
  const result = { keep: 1 };
  function hit(collider, speed, mass, dx, dz, from = null) {
    const item = collider.knock;
    if (!item || item.down) return null;
    const give = giveOf(item, mass);
    if (speed < give) return null;
    item.down = true;
    item.box = collider;
    if (!hasShaft(item)) collider.maxY = -1e6;
    const len = Math.hypot(dx, dz) || 1;
    item.dx = dx / len;
    item.dz = dz / len;
    // (a utility pole falls clear of the building behind it: main.js)
    if (item.aim) [item.dx, item.dz] = item.aim(item.dx, item.dz);
    if (item.transformer && from) {
      // An off-centre blow kicks the can across the shaft away
      // from the bumper. A square hit can dislodge it either way.
      const side = (from.x - item.x) * item.dz - (from.z - item.z) * item.dx;
      item.canSide = Math.abs(side) > .08 ? -Math.sign(side) : 0;
    }
    item.angle = 0;
    if (THROWN[item.kind]) return throwThing(item, speed);
    // knocked into a spin about its foot: harder hits throw it over faster
    item.spin = Math.min(2.6, (speed - give * 0.7) / Math.max(2, item.height) * 1.6 + 0.3);
    item.bounced = false;
    item.rest = REST[item.kind] ?? (item.kind === 'tree' ? 1.42 : 1.53); // a crown or a lamp head keeps it a little off the ground
    if (item.kind === 'net') {
      item.catchNet(from);
      item.spin = Math.min(13, 3.7 + speed * .55);
    }
    if (hasShaft(item)) {
      item.log = fallingLog(item, forestFloor);
      if (item.log) {
        item.rest = item.log.rest;
        item.spin = item.kind === 'utility' ? Math.min(3.8, 1.48 + .081 * speed)
          : Math.min(6, 1.9 + 1.7 * speed / Math.max(4, item.height));
      }
    }
    if (!item.pose) {
      item.base = new Float32Array(item.parts.length * 8);
      for (let k = 0; k < item.parts.length; k += 2) {
        item.parts[k].getMatrixAt(item.parts[k + 1], m);
        m.toArray(item.base, k * 8);
      }
    }
    falling.push(item);
    item.out?.(speed); // a streetlight goes dark, a rack releases its bikes
    onFall?.(item, speed);
    // a sign post barely slows the car; a tree it only just fells, nearly stops it
    result.keep = item.kind === 'net' ? 1 - (item.onPost ? .26 : .11) * Math.sqrt(give / speed)
      : Math.max(0.15, 1 - 0.85 * (give / speed) ** 2);
    return result;
  }

  // Thrown off at about the car's speed, a little up, tumbling about an axis across its path; its centre of mass
  // (a little above its foot) flies as a ball does
  const flying = [];
  const spinQ = new THREE.Quaternion(), turnM = new THREE.Matrix4(), spinAxis = new THREE.Vector3();
  const up = new THREE.Vector3(), flat = new THREE.Vector3(), lieQ = new THREE.Quaternion();
  function throwThing(item, speed, released = null) {
    const T = THROWN[item.kind];
    // from where it stands, or, hit again, from where it came to rest
    const again = item.fly && item.last;
    item.base = again ? item.last.slice() : new Float32Array(16);
    if (released) released.toArray(item.base);
    else if (!again) { item.parts[0].getMatrixAt(item.parts[1], m); m.toArray(item.base, 0); }
    const fixture = parkSolid(item);
    const support = fixture || item.kind === 'cart' || item.kind === 'transformer' || item.kind === 'pump'
      ? cartRest(item, fixture, forestFloor) : null;
    const ox = support ? support.local.x : again ? item.fly.x : item.x;
    const oy = support ? support.local.y : again ? item.fly.y : m.elements[13] + T.lift;
    const oz = support ? support.local.z : again ? item.fly.z : item.z;
    // (`fling`: how far it carries for the car's speed, a heavy cabinet less than a light can)
    const fl = fixture?.fling ?? T.fling ?? 1;
    const along = speed * (0.95 + random() * 0.3) * fl, side = (random() - 0.5) * speed * 0.25 * fl;
    item.fly = {
      ox, oy, oz, x: ox, y: oy, z: oz,
      vx: item.dx * along - item.dz * side, vy: (2.5 + speed * 0.32 + random() * 1.5) * Math.sqrt(fl), vz: item.dz * along + item.dx * side,
      q: new THREE.Quaternion(), ax: item.dz, ay: (random() - 0.5) * 0.6, az: -item.dx,
      w: (6 + speed * 0.9) * T.spin, bounces: 0, rest: T.rest, support
    };
    // A cabinet or park fixture slides and rolls in front of the bumper.
    if (fixture || item.kind === 'pump') {
      item.fly.vy = Math.min(item.fly.vy, fixture?.launch ?? 3.25);
      item.fly.bounds = {};
      support.setBounds(item.fly.bounds, item.fly);
    }
    flying.push(item);
    if (released) {
      // Keep part of the downward speed and roll off to one side,
      // clear of the shaft. Subsequent hits use the ordinary throw.
      const across = (item.side || (random() < .5 ? -1 : 1)) * 3.55;
      Object.assign(item.fly, { vx: item.dx * 2.3 + item.dz * across, vz: item.dz * 2.3 - item.dx * across,
        vy: -8, w: 2.4 });
      return;
    }
    onFall?.(item, speed);
    result.keep = Math.max(0.6, 1 - T.take * (((item.loose && LOOSE[item.kind]) || GIVE[item.kind]) / speed));
    return result;
  }
  function poseFlying(item) {
    const f = item.fly;
    if (f.bounds) {
      const b = f.bounds, dx = f.x - b.obb.cx, dz = f.z - b.obb.cz;
      const dy = f.y - (b.minY + b.maxY) * .5;
      b.minY += dy; b.maxY += dy;
      b.minX += dx; b.maxX += dx; b.obb.cx = f.x;
      b.minZ += dz; b.maxZ += dz; b.obb.cz = f.z;
    }
    m.fromArray(item.base, 0);
    toFoot.makeTranslation(-f.ox, -f.oy, -f.oz);
    turnM.makeRotationFromQuaternion(f.q);
    fromFoot.makeTranslation(f.x, f.y, f.z);
    m.premultiply(toFoot).premultiply(turnM).premultiply(fromFoot);
    // (a pump's cabinet and its band, two copies posed as one)
    for (let k = 0; k < item.parts.length; k += 2) place(item.parts[k], item.parts[k + 1], m);
    if (f.bounds || AGAIN.has(item.kind)) m.toArray(item.last ??= new Float32Array(16), 0);
  }
  function updateFlying(dt) {
    for (let n = flying.length - 1; n >= 0; n--) {
      const it = flying[n], f = it.fly;
      f.vy -= G * dt;
      f.x += f.vx * dt; f.y += f.vy * dt; f.z += f.vz * dt;
      spinAxis.set(f.ax, f.ay, f.az).normalize();
      f.q.premultiply(spinQ.setFromAxisAngle(spinAxis, f.w * dt));
      if (f.bounds && !f.sliding) {
        f.support.setBounds(f.bounds, f);
        onProp?.(f);
      }
      const ground = floorOf(it.kind, f.x, f.z, paved, f.bounds);
      // Check a cart's actual supporting wheels, rim or body near the
      // surface. Once sliding, follow the ground over a crest or curb.
      const slope = f.support && (f.sliding || f.y < ground + 1) ? groundSlope(f.x, f.z, it.r) : null;
      const floor = f.sliding ? f.y : slope ? f.support.surface(f, ground, slope) : ground + f.rest;
      if (f.y < floor || f.sliding) {
        f.y = floor;
        // A rotating corner can reach the road while still rising.
        // Lift it clear without cancelling the launch or a rebound.
        if (f.support && f.vy > 0) {
          poseFlying(it);
          continue;
        } else if (f.vy < -1.2) {
          f.bounces++;
          if (f.bounces === 1) onLand?.(it, Math.min(3, -f.vy * 0.4));
          f.vy = -f.vy * (it.kind === 'transformer' ? .17 : .32);
          f.vx *= 0.62; f.vz *= 0.62; f.w *= 0.55;
        } else {
          // rolling and scraping to a stop on its side
          f.vy = 0;
          const k = Math.exp(-3.5 * dt);
          f.vx *= k; f.vz *= k; f.w *= Math.exp(-5 * dt);
          // (and one that lies down goes over onto its side, its top turned level the way it's leaning)
          let level = true;
          if (f.support) {
            f.sliding = true;
            f.w = 0;
            level = f.support.settle(f.q, ...slope, dt);
            // The outer edge can sweep into a wall as the body levels.
            if (f.bounds) {
              f.support.setBounds(f.bounds, f);
              onProp?.(f);
            }
            f.y = f.support.surface(f, ground, slope);
          } else if (THROWN[it.kind].lie) {
            up.set(0, 1, 0).applyQuaternion(f.q);
            if (Math.hypot(up.x, up.z) < 0.05) up.set(it.dx, 0.04, it.dz).normalize();
            flat.set(up.x, 0, up.z).normalize();
            lieQ.setFromUnitVectors(up, flat).multiply(f.q);
            f.w = 0;
            level = Math.abs(up.y) < 0.03;
            f.q.slerp(lieQ, 1 - Math.exp(-7 * dt));
          }
          if (Math.hypot(f.vx, f.vz) < 0.15 && f.w < 0.3 && level) {
            flying.splice(n, 1);
            if ((f.bounds || AGAIN.has(it.kind)) && it.box) {
              // lying where it stopped: solid there again, to be sent flying once more
              it.x = f.x; it.z = f.z; it.g = floorOf(it.kind, f.x, f.z, paved, f.bounds); it.down = false; it.loose = true;
              const c = it.box, r = it.r || 0.36;
              if (f.bounds) {
                f.support.setBounds(c, f);
                it.yaw = Math.atan2(c.obb.sn, c.obb.cs);
              } else {
                delete c.obb; // (its box where it stood no longer)
                c.minX = f.x - r; c.maxX = f.x + r; c.minZ = f.z - r; c.maxZ = f.z + r;
                c.minY = it.g - 1; c.maxY = it.g + 1.2;
              }
              onRest?.(it, c);
            }
          }
        }
      }
      poseFlying(it);
    }
  }

  function update(dt) {
    if (flying.length) updateFlying(dt);
    for (let n = falling.length - 1; n >= 0; n--) {
      const it = falling[n];
      // a rod tipping about its end: angular acceleration 3g sin(angle) / 2h
      it.spin += (3 * G / (2 * Math.max(1.5, it.height))) * Math.sin(Math.max(0.05, it.angle)) * dt;
      it.angle += it.spin * dt;
      if (it.angle >= it.rest) {
        it.angle = it.rest;
        if (!it.bounced && it.spin > 0.6) {
          it.bounced = true;
          onLand?.(it, it.spin);
          it.spin = -it.spin * (it.log ? .055 : .18);
        } else {
          it.spin = 0;
          falling.splice(n, 1);
          it.landed = true;
        }
      }
      pose(it);
      if (it.landed) onLie?.(it); // use the final position of every part
    }
  }

  // what's in the air or still sliding, each with `fly` { x, y, z, vx, vy, vz }, for main.js to see what it hits
  return { hit, update, flying, poseFlying, get falling() { return falling.length + flying.length; } };
}

export { createKnockdowns };
