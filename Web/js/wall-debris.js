import * as THREE from 'three/webgpu';
import { random } from '../lamp-game.js';
import { groundHeight } from './terrain.js';

// What a car driven hard into a building knocks off it (controllers.js smashWall): a burst of pieces of its wall
// thrown back out from where it was hit, of what that wall is made of: short broken lengths of a house's clapboard in
// its own colour with some white trim, its shingles, its brick, stone or stucco and mortar, a big block's concrete
// and brick, with a few shards of window glass. A hard car-to-car hit uses the same boxes for bent panels,
// loose trim, hubcaps and safety glass. Each piece flies, tumbles, lands,
// skids and lies where it stops for half a minute, then sinks away. The wall itself isn't changed: no hole.

const MAX = 320;
const G = 9.8;
const LIE = 30;

// the pieces' looks: siding's paints (where the house's own isn't known), trim, concrete, brick and mortar, and glass
const SIDING = [0xe9e6dc, 0xd8d4c6, 0xc9cfd2, 0xb9c3b0, 0xd9c9a3, 0xa9b4bd, 0xf1efe8];
const TRIM = [0xf2f0ea, 0xe8e6df, 0xf6f5f1];
const CONCRETE = [0xb9b6ae, 0xa7a49c, 0xc6c3bb];
// a colour a little lighter or darker, as a broken piece of the wall catches the light
const channel = (v, k) => Math.max(0, Math.min(255, Math.round(v * k)));
const shade = (hex, k) => (channel(hex >> 16 & 255, k) << 16) | (channel(hex >> 8 & 255, k) << 8) | channel(hex & 255, k);
const BRICK = [0x8a4a3a, 0x7a3f33, 0x995a45, 0x6e3a2e];
const MORTAR = [0xb8b2a6, 0xa59f93];
const GLASS = [0xa9bcc4, 0xc4d2d6];
const SAFETY_GLASS = [0xd5f1fc, 0x91b3cd, 0xf4ffff, 0xadc6d8];
const CHASSIS = [0x1b1c20, 0x303238, 0x44484f, 0x101114];

// (`ground`: the height of what a piece lands on at (x, z) from a little over `y`, a parking structure's deck included:
// controllers.js getGroundHeight; else the ground's)
function createWallDebris(scene, { ground = null } = {}) {
  // (made again with a change of the code: the last one's let go of)
  for (const old of scene.children.filter((c) => c.name === 'WallDebris')) { scene.remove(old); old.geometry.dispose(); old.material.dispose(); old.dispose(); }
  const mat = new THREE.MeshStandardNodeMaterial({ color: 0xffffff, roughness: 0.82, metalness: 0 });
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mat, MAX);
  mesh.name = 'WallDebris';
  mesh.frustumCulled = false;
  mesh.castShadow = true;
  mesh.count = 0;
  const col = new THREE.Color();
  for (let i = 0; i < MAX; i++) mesh.setColorAt(i, col.set(0xffffff));
  scene.add(mesh);
  const bits = Array.from({ length: MAX }, () => ({ live: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0,
    sx: 1, sy: 1, sz: 1, rx: 0, ry: 0, rz: 0, rest: 0, hex: 0, still: false, hub: false, shard: false, car: false, skew: 0 }));
  let cursor = 0;
  let live = 0; // (how many are out, and whether any is still moving: nothing written when none has changed)
  let moving = false;
  const dummy = new THREE.Object3D();
  const pick = (list) => list[Math.floor(random() * list.length)];

  // a piece of `look` ('siding', 'trim', 'brick', 'mortar', 'glass') at (x, y, z), thrown at (vx, vy, vz)
  function add(look, x, y, z, vx, vy, vz) {
    const b = bits[cursor];
    cursor = (cursor + 1) % MAX;
    b.live = true; b.still = false; b.rest = 0;
    b.hub = b.shard = b.car = false; b.skew = 0;
    moving = true;
    b.x = x; b.y = y; b.z = z; b.vx = vx; b.vy = vy; b.vz = vz;
    const spin = 4 + random() * 10;
    b.wx = (random() - 0.5) * spin; b.wy = (random() - 0.5) * spin; b.wz = (random() - 0.5) * spin;
    const r = random();
    // (clapboard: short broken lengths of board in the house's colour; trim: white-painted; shakes: small shingles)
    if (look === 'siding') { b.sx = 0.22 + r * 0.45; b.sy = 0.018; b.sz = 0.1 + random() * 0.05; b.hex = shade(b.paint, 0.9 + random() * 0.15); }
    else if (look === 'trim') { b.sx = 0.15 + r * 0.35; b.sy = 0.025; b.sz = 0.04 + random() * 0.04; b.hex = pick(TRIM); }
    else if (look === 'shake') { b.sx = 0.12 + r * 0.12; b.sy = 0.015; b.sz = 0.16 + random() * 0.12; b.hex = shade(b.paint, 0.85 + random() * 0.25); }
    else if (look === 'stucco') { b.sx = 0.06 + r * 0.2; b.sy = 0.03 + random() * 0.05; b.sz = 0.06 + random() * 0.16; b.hex = shade(b.paint, 0.9 + random() * 0.12); }
    else if (look === 'brick') { b.sx = 0.12 + r * 0.1; b.sy = 0.06; b.sz = 0.09; b.hex = b.paint != null && random() < 0.7 ? shade(b.paint, 0.85 + random() * 0.25) : pick(BRICK); }
    else if (look === 'stone') { b.sx = 0.08 + r * 0.18; b.sy = 0.06 + random() * 0.1; b.sz = 0.08 + random() * 0.14; b.hex = b.paint != null && random() < 0.6 ? shade(b.paint, 0.85 + random() * 0.25) : pick(MORTAR); }
    else if (look === 'concrete') { b.sx = 0.08 + r * 0.22; b.sy = 0.06 + random() * 0.12; b.sz = 0.08 + random() * 0.18; b.hex = pick(CONCRETE); }
    else if (look === 'mortar') { b.sx = 0.04 + r * 0.12; b.sy = 0.03 + random() * 0.08; b.sz = 0.04 + random() * 0.1; b.hex = pick(MORTAR); }
    else if (look === 'panel') {
      b.sx = 0.22 + r * 0.44; b.sy = 0.027; b.sz = 0.09 + random() * 0.16;
      b.skew = (random() - 0.5) * 0.96; b.hex = b.paint;
    }
    else if (look === 'chassis') { b.sx = 0.07 + r * 0.29; b.sy = 0.03 + random() * 0.07; b.sz = 0.045 + random() * 0.07; b.hex = pick(CHASSIS); }
    else if (look === 'hub') { b.hub = true; b.sx = 0.43; b.sy = 0.085; b.sz = 0.25; b.hex = 0x252832; b.wx *= 3; b.wz *= 3; }
    else if (look === 'shard') {
      b.shard = true; b.sx = 0.025 + r * 0.081; b.sy = 0.007; b.sz = 0.018 + random() * 0.051;
      b.hex = pick(SAFETY_GLASS); b.skew = (random() - 0.5) * 1.4;
    }
    else { b.sx = 0.06 + r * 0.16; b.sy = 0.006; b.sz = 0.05 + random() * 0.12; b.hex = pick(GLASS); }
  }

  // the wall hit at (x, z) (ground there `g`), its face turned toward (nx, nz), `strength` 0..1 how hard; `wall` what
  // it's made of (houses.js and buildings.js tag their colliders): { look: 'siding' | 'shake' | 'brick' | 'stone' |
  // 'stucco' | 'block', hex: the house's own wall colour }
  function smash(x, g, z, nx, nz, strength, wall) {
    const look = wall?.look || 'block';
    // (fewer off a house's thin skin than off masonry, and none of them big)
    const n = Math.round((look === 'block' || look === 'brick' || look === 'stone' ? 12 : 9) + strength * 22);
    const tx = -nz, tz = nx;
    const paint = wall?.hex ?? pick(SIDING);
    for (let k = 0; k < n; k++) {
      const r = random();
      // siding and shakes: mostly the wall's own boards, some white trim and a little glass; masonry: pieces and dust
      // of it with a little glass; a big block: concrete and brick, and more of its windows
      const piece = look === 'siding' ? (r < 0.72 ? 'siding' : r < 0.9 ? 'trim' : 'glass')
        : look === 'shake' ? (r < 0.75 ? 'shake' : r < 0.9 ? 'trim' : 'glass')
        : look === 'stucco' ? (r < 0.7 ? 'stucco' : r < 0.9 ? 'mortar' : 'glass')
        : look === 'stone' ? (r < 0.6 ? 'stone' : r < 0.9 ? 'mortar' : 'glass')
        : look === 'brick' ? (r < 0.6 ? 'brick' : r < 0.9 ? 'mortar' : 'glass')
        : (r < 0.4 ? 'concrete' : r < 0.65 ? 'brick' : r < 0.82 ? 'mortar' : 'glass');
      bits[cursor].paint = paint;
      const along = (random() - 0.5) * 2.2, up = 0.3 + random() * 1.7;
      // out of the wall, back the way the car came, and fanned out to the sides; harder hits throw them farther
      const out = (1.2 + random() * 4.5) * (0.45 + strength * 0.9);
      const side = (random() - 0.5) * 4 * (0.5 + strength);
      add(piece, x + nx * 0.25 + tx * along, g + up, z + nz * 0.25 + tz * along,
        nx * out + tx * side, 1 + random() * (1.8 + strength * 4), nz * out + tz * side);
    }
  }

  // Carry pieces into the other car with the incoming body. For a wall
  // the normal and velocity point back out, so keep the whole fan outside.
  function smashCar(x, y, z, vx, vz, nx, nz, closing, colorA, colorB, wall = false) {
    if (!(closing > 20)) return;
    const k = Math.min(1, (closing - 20) / 69);
    const count = Math.round(11 + 44 * k), hubs = k > 0.72 ? 2 : 1;
    for (let i = 0; i < count; i++) {
      const b = bits[cursor];
      const type = i < hubs ? 'hub' : i % 8 === 2 || i === 6 ? 'panel' : i % 3 === 0 ? 'chassis' : 'shard';
      const paint = (i === 6 || i % 16 === 10 ? colorB : colorA) ?? 0x66727e;
      b.paint = i < 8 ? paint : shade(paint, 0.64 + random() * 0.28);
      const lateral = (random() - 0.5) * 1.72;
      const side = (random() - 0.5) * (7 + 15 * k) * (type === 'shard' ? 1.32 : 0.8);
      const carry = 0.08 + random() * 0.32;
      const forward = (random() - (wall ? 0 : 0.3)) * (3 + 7 * k);
      add(type, x + nz * lateral, y + random() * 0.48, z - nx * lateral,
        vx * carry + nx * forward + nz * side, 1.25 + random() * (3.2 + 5.8 * k) * (type === 'shard' ? 1 : 0.7),
        vz * carry + nz * forward - nx * side);
      b.car = true;
      b.rx = random() * Math.PI; b.ry = random() * Math.PI; b.rz = random() * Math.PI;
    }
  }

  function update(dt) {
    if (dt <= 0 || (!moving && !live)) return;
    dt = Math.min(dt, 0.05);
    // (all lying still and none yet sinking: as they were drawn last)
    let sinking = false;
    if (!moving) {
      for (const b of bits) if (b.live && (b.rest += dt) > LIE) sinking = true;
      if (!sinking) return;
    }
    let n = 0, stirring = false;
    for (const b of bits) {
      if (!b.live) continue;
      if (!b.still) {
        stirring = true;
        b.vy -= G * dt;
        b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
        b.rx = (b.rx || 0) + b.wx * dt; b.ry = (b.ry || 0) + b.wy * dt; b.rz = (b.rz || 0) + b.wz * dt;
        const floor = (ground ? ground(b.x, b.z, b.y + 0.5) : groundHeight(b.x, b.z)) + b.sy * 0.5;
        if (b.y < floor) {
          b.y = floor;
          if (b.vy < -1.5) {
            // a bounce that dies quickly, the spin mostly gone
            b.vy = -b.vy * (b.hub ? 0.46 : 0.22);
            b.vx *= 0.55; b.vz *= 0.55;
            b.wx *= 0.4; b.wy *= 0.6; b.wz *= 0.4;
          } else {
            // a skid along the ground, however fast the frames come
            b.vy = 0;
            const k = Math.exp((b.car ? -5 : -36) * dt);
            b.vx *= k; b.vz *= k;
            b.wx *= Math.exp(-55 * dt); b.wy *= Math.exp(-30 * dt); b.wz *= Math.exp(-55 * dt);
          }
          if (Math.abs(b.vy) < 0.05 && Math.hypot(b.vx, b.vz) < 0.25) {
            b.still = true;
            // flat on the ground, turned as it came to rest, no spin left in it
            b.rx = 0; b.rz = 0;
            b.wx = b.wy = b.wz = 0;
          }
        }
      } else if (moving) b.rest += dt;
      // lain a while: sinks away into the ground over a second
      const sink = b.rest > LIE ? Math.max(0, 1 - (b.rest - LIE)) : 1;
      if (sink <= 0) { b.live = false; continue; }
      dummy.position.set(b.x, b.y - (1 - sink) * b.sy, b.z);
      dummy.rotation.set(b.rx || 0, b.ry || 0, b.rz || 0);
      dummy.scale.set(b.sx, b.sy * sink, b.sz);
      dummy.updateMatrix();
      if (n >= MAX) continue;
      // Shear the short edge in local space for the diagonal tear of a panel
      // or shard. The same unit box and instance attributes draw every piece.
      if (b.skew) {
        const e = dummy.matrix.elements;
        e[8] += b.skew * e[0]; e[9] += b.skew * e[1]; e[10] += b.skew * e[2];
      }
      col.set(b.hex);
      if (b.shard && !b.still && Math.abs(dummy.matrix.elements[5]) < b.sy * 0.16) col.multiplyScalar(2.6);
      mesh.setColorAt(n, col);
      mesh.setMatrixAt(n++, dummy.matrix);
      // Three overlapping slats share a transform to give a hubcap a round edge.
      if (b.hub && n + 2 <= MAX) {
        for (let i = 0; i < 2; i++) {
          dummy.rotateY(Math.PI / 3);
          dummy.scale.y *= 0.975;
          dummy.updateMatrix();
          mesh.setColorAt(n, col);
          mesh.setMatrixAt(n++, dummy.matrix);
        }
      }
    }
    live = n;
    moving = stirring;
    mesh.count = n;
    mesh.visible = n > 0;
    if (n) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  return { smash, smashCar, update };
}

export { createWallDebris };
