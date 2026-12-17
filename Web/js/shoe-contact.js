// Local contact under the weight-bearing part of each shoe. The gait
// solver already knows when the heel comes up, when the toe leaves the
// floor and where the next step lands. One draw for the player and
// all the walkers around the camera, plus nearby seats on the same surface.
import * as THREE from 'three/webgpu';
import { attribute } from 'three/tsl';
import { TIER } from './device-tier.js';
import { groundHeight } from './terrain.js';
import { b2bTop } from './b2b-trail.js';
import { createSnowPrints, simplePawPrints } from './snow-prints.js';
import { cityUniforms, createContactShadowMaterial } from './tsl-materials.js';
import { seatContacts } from './park-ground.js';

const CAP = 224;
const REACH = 22;
export function createShoeContacts(scene) {
  if (TIER.name !== 'full' && TIER.name !== 'light') return simplePawPrints(scene, cityUniforms.uSnow, groundHeight);
  const snow = createSnowPrints();
  const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const weights = new THREE.InstancedBufferAttribute(new Float32Array(CAP), 1);
  weights.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('shoeLoad', weights);
  const mat = createContactShadowMaterial({ round: true, foot: true, weight: attribute('shoeLoad', 'float') });
  const mesh = new THREE.InstancedMesh(geo, mat, CAP);
  mesh.name = 'ShoeContacts';
  mesh.count = 0;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.renderOrder = 997;
  mesh.frustumCulled = false;
  scene.add(mesh);
  const m = new THREE.Matrix4();
  function slope(floor, x, y, z, a, b) {
    const dy = floor(x + a * .15, z + b * .15) - y;
    return Math.abs(dy) < .062 ? dy / .15 : 0;
  }
  function stamp(x, y, z, c, s, w, d, across, up, alpha) {
    if (mesh.count >= CAP) return;
    m.set(
      w * c, 0, d * s, x,
      w * across, 1, d * up, y,
      -w * s, 0, d * c, z,
      0, 0, 0, 1
    );
    weights.array[mesh.count] = alpha;
    mesh.setMatrixAt(mesh.count++, m);
  }
  function add(rig, fade, seated = false) {
    // The upper body keeps easing out of a jump after the first shoe
    // has planted. At a sprint that shoe can lift again before it ends.
    if (seated ? !rig.seatedFeet : !rig.placed || rig.diving || rig.ragdolling || rig.wasAirborne) return;
    const s = rig.s;
    for (const f of seated ? rig.seatedFeet : rig.feet) {
      if (f.swing || f.contact < .08 || mesh.count >= CAP) continue;
      const fx = Math.sin(f.yaw), fz = Math.cos(f.yaw);
      const pitch = Math.min(1, Math.max(-1, f.pitch * (f.pitch > 0 ? 2.4 : 5)));
      const forward = (.057 + .093 * pitch) * s;
      const w = s * .263, d = s * (.542 - .28 * Math.abs(pitch));
      // Follow the continuous terrain only. A curb or tread between
      // the two feet needs two distinct contact planes.
      const x = f.px, z = f.pz;
      const ground = groundHeight(x, z);
      const path = Math.abs(f.py - ground) > .22 ? b2bTop(x, z) : -Infinity;
      const onPath = Math.abs(path - f.py) < .03;
      const floor = onPath ? b2bTop : groundHeight, y = onPath ? path : ground;
      if (!seated) snow.stamp(f, s, y, rig.landImpact);
      const up = slope(floor, x, y, z, fx, fz), across = slope(floor, x, y, z, fz, -fx);
      stamp(x + fx * forward, f.py + .009 + up * forward, z + fz * forward,
        fz, fx, w, d, across, up, fade * (.24 + .76 * f.contact));
    }
  }
  function paws(d, fade) {
    const c = Math.cos(d.yaw), s = Math.sin(d.yaw), scale = d.breed.scale;
    // A diffuse patch under the rib cage only on continuous ground.
    const p = d.paws;
    const a = p[0].ground, b = p[1].ground, e = p[2].ground, f = p[3].ground;
    if (Math.max(a, b, e, f) - Math.min(a, b, e, f) < .075 &&
        Math.abs(a + b + e + f - 4 * d.y) < .064) {
      stamp(d.x, d.y + .014, d.z, c, s, .61 * scale, 1.12 * scale,
        (a + e - b - f) / (.34 * scale), (a + b - e - f) / (.87 * scale), .44 * fade);
    }
    for (let i = 0; i < p.length; i++) {
      const foot = p[i];
      if (foot.load < .07) continue;
      const { x, y, z } = foot.p;
      stamp(x + .029 * scale * s, foot.ground + .011, z + .029 * scale * c, c, s,
        .194 * scale, .262 * scale, 0, 0, fade * foot.load);
      if (cityUniforms.uSnow.value > .06 && !foot.swing && (!d.play || foot.plant)) {
        const mark = foot.print;
        if (mark.px !== x || mark.pz !== z) mark.floor = groundHeight(x, z);
        mark.px = x; mark.py = y; mark.pz = z; mark.yaw = d.yaw;
        snow.stamp(mark, scale, mark.floor);
      }
    }
  }
  function player(cm) {
    const p = cm.entities.person;
    if (p._charHidden || p.sled || p.fallen || p.swimming || p.chute || p.jumping || p.riding || p.onBus) return;
    if (!p.sitting) add(p.rig, .88);
    else if (p.sitting.footOffsets) add(p.rig, .88, true);
  }
  const near = (p, eye) => (p.x - eye.x) ** 2 + (p.z - eye.z) ** 2;
  // The chase camera can sit several metres behind the walker.
  // Include their next footfall and the trail back towards the lens.
  const focus = new THREE.Vector3();
  function center(cm, eye, out) {
    const p = cm.entities.person.position;
    if (cm.activeMode === 'dog') return out.copy(cm.dog.position).lerp(eye, .21);
    return cm.activeMode === 'person' && near(p, eye) < 256 ? out.copy(eye).lerp(p, .68) : eye;
  }
  // Reuse the collider grid only when the camera passes into new
  // territory.
  const seats = new Set(), last = { x: Infinity, z: 0 };
  function gather(cm, eye, pos) {
    pos.x = eye.x; pos.z = eye.z;
    for (const c of cm.nearColliders(pos.x, pos.z, 26)) {
      const k = c.knock;
      if (k?.feet && (k.kind === 'bench' || k.kind === 'picnic')) seats.add(k);
    }
  }
  function update(cm, people, eye, now) {
    snow.begin(now, cityUniforms.uSnow.value, center(cm, eye, focus));
    mesh.count = 0;
    player(cm);
    const dog = cm.dog;
    if (dog) {
      if (cm.activeMode === 'dog' && !dog.airborne && !dog.swim) paws(dog.rig, 1);
      const patch = dog.stain;
      if (patch.pending) {
        patch.pending = false;
        snow.stamp(patch, 1.07+.35*dog.rig.breed.scale, groundHeight(patch.px,patch.pz));
      }
      const pack = dog.friends.pack;
      if (pack) for (let i = 0; i < pack.length; i++) {
        const d = pack[i];
        if (d !== dog.friends.away && d.show && d.range < REACH) paws(d, Math.min(1, (REACH-d.range)/5));
      }
    }
    for (const p of people) {
      if (!p.placed || p.ragdoll || (p.seat && (!p.posed || p.seat.baseY == null))) continue;
      const r = near(p, eye);
      if (r < REACH * REACH) {
        const fade = Math.min(1, (REACH * REACH - r) / 295);
        add(p.rig, fade, !!p.seat);
        if (p.dog?.active) paws(p.dog, fade);
      }
    }
    if (near(eye, last) >= 16) {
      seats.clear();
      gather(cm, eye, last);
    }
    for (const item of seats) {
      if (item.down || item.loose) continue;
      const r = near(item, eye);
      if (r < 441) seatContacts(item, Math.min(1, (441 - r) / 272), stamp);
    }
    snow.end(now);
    mesh.visible = mesh.count > 0;
    if (mesh.visible) {
      mesh.instanceMatrix.clearUpdateRanges();
      mesh.instanceMatrix.addUpdateRange(0, mesh.count * 16);
      mesh.instanceMatrix.needsUpdate = true;
      weights.clearUpdateRanges();
      weights.addUpdateRange(0, mesh.count);
      weights.needsUpdate = true;
    }
  }
  return { update, dispose() {
    snow.dispose();
    mesh.removeFromParent();
    mesh.dispose();
    geo.dispose();
    mat.dispose();
  } };
}
