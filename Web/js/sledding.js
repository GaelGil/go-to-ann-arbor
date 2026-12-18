import * as THREE from 'three/webgpu';
import { rumble } from '../lamp-game.js';
import { SLED_HILLS, grade, newRun, slide } from './sled-run.js';
import { makeSled } from './sled-gear.js';
import { BANKS, openSnow, pathLift, rideHeight, runnerTracks, snowHeight } from './sled-snow.js';
import { bankMesh, planBanks } from './sled-banks.js';

function remove(group) {
  if (!group) return;
  group.removeFromParent();
  group.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); });
}

const near = (p, q, distance) => (p.x - q.x) ** 2 + (p.z - q.z) ** 2 < distance * distance;

// One set of gear, built on demand. Walking up to a launch works just
// like choosing it from the map. F leaves the sled where you got off.
export class Sledding {
  constructor({ scene, cm, cameraSystem, onChange, skids }) {
    Object.assign(this, { scene, cm, cameraSystem, onChange, skids });
    cm.sledding = this;
    this.collide = this.collide.bind(this);
    this.tip = new THREE.Vector3();
    this.banks = new Map();
    this.pose = { hip: [0, .21, -.26], shoulder: [0, .73, -.2], hand: [.252, .272, -.12],
      grip: [0, 0, 1], handRoll: .1, foot: [.122, .244, .396], knees: [[.23, 1, .4], [-.23, 1, .4]], head: [0, 0] };
  }

  get active() { return !!this.run; }

  setOpen(open) {
    this.open = open;
    if (open) return;
    this.quit(true);
    this.clearHill();
    this.waiting = null;
    if (this.root) this.root.visible = false;
    for (const meshes of this.banks.values()) meshes.forEach(remove);
    this.banks.clear();
    BANKS.length = 0;
  }

  // A hill's banks, once the player is near enough to see down it.
  planNear(pos) {
    for (const h of SLED_HILLS) {
      if (this.banks.has(h.id) || !near(pos, h, 400)) continue;
      const p = this.cm.entities.person;
      const blocked = (x, z) => {
        this.tip.set(x, snowHeight(x, z), z);
        this.cm.resolveHorizontalCollision(this.tip, 1.2, null, p);
        return Math.hypot(this.tip.x - x, this.tip.z - z) > .01;
      };
      const banks = planBanks(h, blocked);
      BANKS.push(...banks);
      const meshes = banks.map(bankMesh);
      this.scene.add(...meshes);
      this.banks.set(h.id, meshes);
    }
  }

  clearHill() {
    this.hill = null;
    this.tracks?.clear();
  }

  launchAt(pos) {
    if (!this.open) return null;
    if (this.hill && near(pos, this.root.position, 2.4)) return this.hill;
    return SLED_HILLS.find(h => near(pos, h, 3));
  }

  sled() {
    if (!this.root) {
      this.root = makeSled();
      this.tracks = runnerTracks();
      this.scene.add(this.root, this.tracks.mesh);
    }
    this.root.visible = true;
    return this.root;
  }

  start(hill) {
    if (!this.open) return;
    this.waiting = null;
    this.hill = hill;
    const dog = this.cm.dog;
    if (this.cm.activeMode === 'dog' && dog?.active) {
      dog.companion.board('person','sled');
      dog.select('person');
    }
    const p = this.cm.entities.person;
    p.shadow.visible = false;
    p.swimming = p.launched = p.jumping = false;
    p.jumpPrep = p.verticalVel = 0;
    p.grounded = true;
    this.sled();
    this.retry();
    this.onChange();
  }

  retry() {
    const p = this.cm.entities.person, h = this.hill;
    this.run = newRun(h);
    p.sled = { root: this.root, pose: this.pose, run: this.run };
    this.held = !!this.cm.keys.up;
    p.position.set(h.x, 0, h.z);
    p.prevX = h.x;
    p.prevZ = h.z;
    grade(this.run, p.position, rideHeight);
    this.tracks.clear();
    this.place(p);
    this.cameraSystem.setCameraPreset(this.cameraSystem.activePresetId, true);
    this.cameraSystem.orbitYawOffset = this.cameraSystem.orbitPitchOffset = 0;
  }

  quit(stepOff = false) {
    if (!this.run) return;
    const p = this.cm.entities.person;
    if (stepOff) {
      this.cm.resetInput();
      // Step clear of the rails, on whichever side has room.
      const pos = p.position;
      for (const side of [-.85, .85, -1.3, 1.3]) {
        const x = pos.x + Math.cos(p.heading) * side, z = pos.z - Math.sin(p.heading) * side;
        this.tip.set(x, pos.y, z);
        this.cm.resolveHorizontalCollision(this.tip, .48, null, p);
        if (Math.hypot(this.tip.x - x, this.tip.z - z) > .05) continue;
        pos.set(x, this.cm.personFloor(x, z), z);
        break;
      }
    }
    p.sled = null;
    p.airborne = false;
    p.vy = p.flightTime = 0;
    p.shadow.visible = true;
    p.speed = 0;
    p.rig.placed = false;
    this.run = null;
    const ride = this.cm.dog?.companion;
    if (ride?.activity === 'sled') {
      if (p.fallen) ride.thrown();
      else this.cm.setMode('dog');
    }
    this.onChange();
  }

  // Check both ends against the same trunks, posts and fences as a
  // walker. A square impact stops the sled. A graze scrubs speed.
  collide(run, pos) {
    const p = this.cm.entities.person;
    const s = Math.sin(run.heading), c = Math.cos(run.heading);
    for (let side = 1; side >= -1; side -= 2) {
      const x = pos.x + s * .36 * side, z = pos.z + c * .36 * side;
      this.tip.set(x, pos.y, z);
      this.cm.resolveHorizontalCollision(this.tip, .4, null, p);
      const dx = this.tip.x - x, dz = this.tip.z - z, delta = Math.hypot(dx, dz);
      if (delta < .00001) continue;
      pos.x += dx;
      pos.z += dz;
      const loss = Math.max(0, -(s * dx + c * dz) / delta);
      const hit = loss * (run.air ? run.hs : run.speed);
      if (hit > 2.5) rumble(0, .45, .7, .12);
      // Square into a trunk or a bench fast: the rider goes on without the sled.
      if (hit > 6.5) run.crash = Math.max(run.crash || 0, run.air ? Math.hypot(run.hs, run.vy) : run.speed);
      run.speed *= Math.max(0, 1 - loss * 1.15);
      run.hs *= Math.max(0, 1 - loss * 1.15);
      run.slide = 0;
    }
  }

  place(p) {
    const r = this.run, pose = this.pose;
    p.heading = r.heading;
    p.speed = r.air ? r.hs : r.speed;
    // (the jump camera follows a big flight as it does a car's)
    p.airborne = r.air;
    p.vy = r.air ? r.vy : 0;
    p.flightTime = r.air ? r.flight : 0;
    this.root.position.copy(p.position);
    this.root.position.y += pathLift(p.position.x, p.position.z);
    this.root.rotation.set(r.pitch, r.heading, r.roll, 'YXZ');
    this.root.updateMatrixWorld(true);
    // Lean into the turn, tuck low behind raised knees and drop the
    // boots outside the runners to drag them through the snow.
    const lift = THREE.MathUtils.smoothstep(r.pushAge, .12, .62);
    const boots = r.air ? 0 : Math.max(1 - lift, r.brake);
    const shove = Math.sin(Math.PI * Math.min(1, r.pushAge / .42));
    // Make space between the boots for the dog, even during push-off.
    const together = p.dogRider;
    pose.hip[2] = together ? -.314 : -.26;
    pose.shoulder[2] = -.22 + .18 * r.tuck - .12 * r.brake + .055 * shove - (together ? .092 : 0);
    pose.lean = -.31 * r.steer;
    pose.head[0] = .35 * r.steer;
    pose.head[1] = .075 - r.pitch * .62;
    pose.foot[0] = .123 + .252 * boots + (together ? .092 * (1 - boots) : 0);
    pose.foot[1] = .24 - .16 * boots + .145 * Math.sin(Math.PI * boots);
    pose.foot[2] = .396 - .14 * (1 - lift) - .18 * shove;
    pose.footPitch = -.085 - .07 * r.brake;
  }

  update(dt) {
    if (!this.open) return;
    const cm = this.cm, p = cm.entities.person, pos = cm.activeMode === 'dog' ? cm.dog.position : p.position;
    this.planNear(pos);
    if (this.run && (cm.activeMode !== 'person' || p.fallen || p.chute || p.onBus || !near(pos, this.root.position, 2))) this.quit();
    if (!this.run) {
      if (this.hill) {
        if (near(pos, this.root.position, 55)) return;
        this.clearHill();
      }
      const h = (cm.activeMode === 'dog' || cm.activeMode === 'person') && SLED_HILLS.find(h => near(pos, h, 45));
      if (h && this.waiting !== h) {
        const root = this.sled(), r = newRun(h);
        root.position.set(h.x, 0, h.z);
        grade(r, root.position, rideHeight);
        root.position.y += pathLift(h.x, h.z);
        root.rotation.set(r.pitch, h.heading, r.roll, 'YXZ');
        root.updateMatrixWorld(true);
      } else if (!h && this.root) this.root.visible = false;
      this.waiting = h;
      return;
    }
    if (cm.keys.up && !this.held) { this.retry(); return; }
    this.held = !!cm.keys.up;
    const r = this.run;
    slide(r, pos, cm.keys, dt, rideHeight, this.collide, openSnow);
    if (r.crash) { this.crash(); return; }
    if (r.land > 3) rumble(0, Math.min(1, r.land / 9), Math.min(1, r.land / 7), .18);
    r.land = 0;
    this.place(p);
    if (r.started && !r.air) {
      this.tracks.trace(pos, r);
      this.skids.powder(dt, pos, r);
    }
  }

  // Thrown forward off the sled, which stays where it stopped.
  crash() {
    const p = this.cm.entities.person, r = this.run, v = r.crash;
    const s = Math.sin(r.heading), c = Math.cos(r.heading), up = r.air ? Math.max(0, r.vy) : 0;
    const x = p.position.x, z = p.position.z;
    const ride = this.cm.dog?.companion;
    if (ride?.activity === 'sled') ride.thrown();
    this.quit();
    this.root.position.set(x, rideHeight(x, z) + pathLift(x, z), z);
    this.root.updateMatrixWorld(true);
    rumble(0, 1, 1, .35);
    this.cm.knockDown(s * v * .8, 1.6 + v * .12 + up, c * v * .8, (Math.random() - .5) * 3, 1.4 + v * .2);
  }

  dispose() {
    this.setOpen(false);
    this.quit();
    this.clearHill();
    remove(this.root);
    remove(this.tracks?.mesh);
  }
}
