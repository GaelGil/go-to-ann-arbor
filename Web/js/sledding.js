import * as THREE from 'three/webgpu';
import { rumble } from '../lamp-game.js';
import { SLED_HILLS, grade, newRun, slide } from './sled-run.js';
import { makeSled } from './sled-gear.js';
import { openSnow, pathLift, runnerTracks, snowHeight } from './sled-snow.js';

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
    this.collide = this.collide.bind(this);
    this.tip = new THREE.Vector3();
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
    grade(this.run, p.position, snowHeight);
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
    p.shadow.visible = true;
    p.speed = 0;
    p.rig.placed = false;
    this.run = null;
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
      if (loss * run.speed > 2.5) rumble(0, .45, .7, .12);
      run.speed *= Math.max(0, 1 - loss * 1.15);
      run.slide = 0;
    }
  }

  place(p) {
    const r = this.run, pose = this.pose;
    p.heading = r.heading;
    p.speed = r.speed;
    this.root.position.copy(p.position);
    this.root.position.y += pathLift(p.position.x, p.position.z);
    this.root.rotation.set(r.pitch, r.heading, r.roll, 'YXZ');
    this.root.updateMatrixWorld(true);
    // Lean into the turn, tuck low behind raised knees and drop the
    // boots outside the runners to drag them through the snow.
    const lift = THREE.MathUtils.smoothstep(r.pushAge, .12, .62);
    const boots = Math.max(1 - lift, r.brake);
    const shove = Math.sin(Math.PI * Math.min(1, r.pushAge / .42));
    pose.shoulder[2] = -.22 + .18 * r.tuck - .12 * r.brake + .055 * shove;
    pose.lean = -.31 * r.steer;
    pose.head[0] = .35 * r.steer;
    pose.head[1] = .075 - r.pitch * .62;
    pose.foot[0] = .123 + .252 * boots;
    pose.foot[1] = .24 - .16 * boots + .145 * Math.sin(Math.PI * boots);
    pose.foot[2] = .396 - .14 * (1 - lift) - .18 * shove;
    pose.footPitch = -.085 - .07 * r.brake;
  }

  update(dt) {
    if (!this.open) return;
    const cm = this.cm, p = cm.entities.person, pos = p.position;
    if (this.run && (cm.activeMode !== 'person' || p.fallen || p.chute || p.onBus || !near(pos, this.root.position, 2))) this.quit();
    if (!this.run) {
      if (this.hill) {
        if (near(pos, this.root.position, 55)) return;
        this.clearHill();
      }
      const h = cm.activeMode === 'person' && SLED_HILLS.find(h => near(pos, h, 45));
      if (h && this.waiting !== h) {
        const root = this.sled(), r = newRun(h);
        root.position.set(h.x, 0, h.z);
        grade(r, root.position, snowHeight);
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
    slide(r, pos, cm.keys, dt, snowHeight, this.collide, openSnow);
    this.place(p);
    if (r.started) {
      this.tracks.trace(pos, r);
      this.skids.powder(dt, pos, r);
    }
  }

  dispose() {
    this.quit();
    this.clearHill();
    remove(this.root);
    remove(this.tracks?.mesh);
  }
}
