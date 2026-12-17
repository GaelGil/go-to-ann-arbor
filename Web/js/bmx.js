import * as THREE from 'three/webgpu';
import { PEDALLED } from './cycle-transfer.js';

const LOAD = .135, AIR = 4.2;
const { clamp, smoothstep } = THREE.MathUtils;

// Sample the real landing zone once per takeoff. The deck, bowl and
// downhill side of a jump give very different amounts of time to spin.
function landingTime(c, cm) {
  const vx = Math.sin(c.heading) * c.speed + c.vx;
  const vz = Math.cos(c.heading) * c.speed + c.vz;
  const { x, y, z } = c.position;
  for (let i = 1; i <= 32; i++) {
    const t = i * .05;
    const floor = cm.getGroundHeight(x + vx * t, z + vz * t, 'car');
    if (y + c.vy * t - 4.9 * t * t <= floor) return c.flightTime + t;
  }
  return c.flightTime + 1.6;
}

// The same flight and collision body as a borrowed bicycle. Rotate the
// frame, pedals and rider around their combined centre of mass while
// momentum and the chase camera carry straight through a 360.
export class BmxRide {
  constructor(chassis) {
    this.pivot = new THREE.Group();
    this.frame = new THREE.Group();
    this.pivot.position.y = .72;
    this.frame.position.y = -.72;
    this.pivot.add(this.frame);
    chassis.add(this.pivot);
    this.stance = { ...PEDALLED.bmx, seat: PEDALLED.bmx.seat.clone() };
    this.reset();
  }

  reset() {
    this.held = this.flying = this.trick = false;
    this.load = this.landing = this.spin = this.table = this.show = 0;
    this.start = this.tableAt = this.end = this.progress = 0;
    this.label = '';
    this.pivot.rotation.set(0, 0, 0, 'YXZ');
    this.stance.seat.copy(PEDALLED.bmx.seat);
    this.stance.counterLean = 0;
  }

  get spinning() { return !!this.spin && this.end - this.start > .43; }
  get banked() { return !!this.table && this.end - this.tableAt > .34; }

  // One press, one hop. A quick tap gets the same spring as a hold.
  input(c, keys, bars, dt) {
    const held = !!(keys.up || keys.boost);
    const press = held && !this.held;
    this.held = held;
    if (press && !this.load && !c.airborne && this.landing < .5) {
      this.load = LOAD;
      this.show = 0;
    }
    // A new press just after riding off a lip can start a trick, too.
    // Carrying the button across landings must not trigger another one.
    if (this.load || (press && c.airborne && c.flightTime < .24)) this.trick = true;
    if (this.load || (this.trick && held && c.airborne && c.flightTime < .24)) {
      const t = c.airborne ? c.flightTime : 0;
      if (!this.spin && Math.abs(bars) > .32) {
        this.spin = Math.sign(bars);
        this.start = t;
      }
      if (keys.boost && !this.table) {
        this.table = this.spin || 1;
        this.tableAt = t;
      }
    }
    if (this.load) {
      this.load = Math.max(0, this.load - dt);
      if (c.airborne) this.load = 0;
      else if (!this.load) {
        c.vy = AIR + clamp((c.vy || 0) * .28, -.55, .85);
        c.airPitch = c.groundPitch || 0;
        c.airRoll = c.groundRoll || 0;
        c.angularVel = c.steerAngle = c.flightTime = 0;
        c.airborne = true;
      }
    }
    // Lean before the hop to pick a side. No steering torque off the ground.
    return this.load || c.airborne ? 0 : bars;
  }

  pose(c, cm, dt) {
    this.show = Math.max(0, this.show - dt);
    this.landing = Math.max(0, this.landing - dt * 4.8);
    let tuck = .16 * Math.sin(Math.PI * this.landing);
    let yaw = 0, pitch = 0, roll = 0;
    if (c.airborne) {
      if (!this.flying) {
        this.flying = true;
        this.load = 0;
        c.angularVel = 0;
        this.end = landingTime(c, cm);
      }
      const t = c.flightTime;
      const u = clamp(t / this.end, 0, 1);
      const arc = Math.sin(Math.PI * u);
      // Draw the knees up and level the cranks under the rider. A
      // tabletop banks the frame beneath the rider's upper body.
      tuck = .135 * arc;
      pitch = -.14 * Math.sin(2 * Math.PI * u);
      if (this.banked) {
        const flat = smoothstep(t, this.tableAt, this.tableAt + .36 * (this.end - this.tableAt)) * (1 - smoothstep(u, .62, .96));
        roll = this.table * flat * 1.02;
        yaw = this.table * flat * .39;
      }
      if (this.spinning) {
        this.progress = smoothstep(t, this.start, this.end - .07);
        yaw += this.spin * 2 * Math.PI * this.progress;
      }
    } else if (this.flying) {
      this.flying = false;
      this.landing = 1;
      const spin = this.spin && this.progress > .91;
      if (this.trick && this.end > .34) {
        this.label = spin ? (this.banked ? '360 tabletop' : '360') : this.banked ? 'Tabletop' : 'Bunny hop';
        this.show = 1.2;
      }
      this.trick = false;
      this.spin = this.table = this.start = this.tableAt = this.progress = 0;
    } else if (this.load) {
      const pull = 1 - this.load / LOAD;
      tuck = .18 * Math.sin(Math.PI * pull * .88);
    }
    this.pivot.rotation.set(pitch, yaw, roll, 'YXZ');
    const seat = this.stance.seat;
    seat.y = PEDALLED.bmx.seat.y - tuck;
    seat.z = PEDALLED.bmx.seat.z + .36 * tuck;
    this.stance.counterLean = -roll * .62;
  }
}
