import * as THREE from 'three/webgpu';
import {
  Fn, If, attribute, cameraPosition, color, cos, dot, float, frontFacing, fwidth, length, mix,
  normalGeometry, normalWorld, normalize, positionGeometry, positionWorld, reflect, sin, smoothstep,
  step, texture, uniform, uv, varying, vec2, vec3, vertexStage
} from 'three/tsl';
import { carLayout, buildCarCabin } from './cars.js';
import { localReflections, streetRadiance } from './street-reflections.js';
import { bumpNormal, dropletTile } from './surface-tile.js';
import { cityUniforms as u } from './tsl-materials.js';
import { brakeMotion, drivingPosition, hornPressure, leverAngle, seatedDriver, steeringMotion, WIPER, windscreenSweep } from './cockpit-layout.js';
import { cockpitModel, TRIM } from './cockpit-model.js';
import { dashboardArt, mapDisplay } from './cockpit-art.js';
import { mirrorFaces, mirrorKit } from './driving-mirrors.js';
import { instrumentCluster } from './gearbox.js';

const kind = () => attribute('finish', 'vec4').b.mul(255).round();

function cabinMaterial(art, display, drive, parking, press) {
  const m = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide });
  const k = kind(), f = attribute('finish', 'vec4');
  const select = i => float(k.equal(i));
  const speed = drive.x.round().clamp(0, 999);
  const place = f.a.mul(255).round();
  const divisor = mix(mix(1, 10, step(.5, place)), 100, step(1.5, place));
  const numeral = mix(speed.div(divisor).floor().mod(10), 10, step(.5, place).mul(step(divisor, speed).oneMinus()));
  const slot = select(TRIM.DIGIT).mul(numeral).add(select(TRIM.GEAR).mul(drive.y));
  const offset = varying(vertexStage(slot.mul(80 / 1024)));
  m.positionNode = Fn(() => {
    const p = positionGeometry.toVar();
    // The leather cap and its badge sink into the seam together.
    p.z.addAssign(select(TRIM.HORN).mul(press).mul(.003));
    const blank = step(100, speed).oneMinus().add(step(10, speed).oneMinus());
    p.x.addAssign(select(TRIM.DIGIT).mul(blank).mul(.0085));
    If(k.equal(TRIM.MPH).or(k.equal(TRIM.REV)), () => {
      const value = mix(drive.x.div(160), drive.z, select(TRIM.REV)).clamp();
      const t = value.mul(-4.62).add(2.31);
      const x = uv().x.mul(-.004).add(.002), y = uv().y.mul(-.065).add(.053);
      p.x.addAssign(x.mul(cos(t)).add(y.mul(sin(t))).sub(x));
      p.y.addAssign(y.mul(cos(t)).sub(x.mul(sin(t))).sub(y));
    });
    return p;
  })();

  const face = texture(art.map, uv().add(vec2(offset, 0))).rgb;
  const screen = texture(display.map, uv()).rgb;
  const powered = drive.w;
  const night = smoothstep(.39, 1.29, u.uInteriorGlow);
  const atlas = select(TRIM.PRINT).add(select(TRIM.DIGIT)).add(select(TRIM.GEAR)).add(select(TRIM.BRAKE));
  const map = select(TRIM.MAP);
  const readout = atlas.add(map);
  const light = select(TRIM.LIGHT).add(select(TRIM.REV)).add(select(TRIM.MPH));
  const paint = attribute('color', 'vec3');
  let base = mix(mix(paint, face, atlas), screen, map);
  if (localReflections) {
    const p = positionGeometry;
    const grain = texture(dropletTile(), p.xy.add(p.z.mul(vec2(.847, .698))).mul(3.127));
    const relief = grain.g.sub(.5).mul(.27).add(grain.b.sub(.5).mul(select(TRIM.FABRIC).mul(.6)));
    // Staggered perforations on the leather side grips. The pattern
    // turns with the wheel and fades when a pixel spans a row.
    const grid = p.xy.add(p.z.mul(vec2(.577, .281))).mul(247);
    const cell = vec2(grid.x.add(grid.y.floor().mul(.5)), grid.y).fract().sub(.5);
    const span = fwidth(grid).length();
    const grip = select(TRIM.RIM).mul(smoothstep(.10, .131, p.x.abs())).mul(smoothstep(.94, .38, span));
    const dots = smoothstep(.176, .035, cell.dot(cell)).mul(grip);
    const grainHeight = relief.mul(readout.oneMinus()).mul(f.g.oneMinus());
    m.normalNode = bumpNormal(grainHeight.mul(.00048).sub(dots.mul(.00016)));
    base = base.mul(grainHeight.add(1).sub(dots.mul(.55)));
  }
  const lit = readout.mul(.872).add(light.mul(1.17)).add(select(TRIM.ACCENT).mul(night).mul(.415));
  const lamp = base.mul(lit.mul(powered).mul(night.mul(-.384).add(1))
    .add(night.mul(.215).add(.058).mul(readout.oneMinus())));
  // At the driver's eye the head restraint is just behind the lens.
  // Looking over a shoulder should see the back window. Only clip it
  // in that view (any other view must still see the complete seat).
  m.maskNode = k.notEqual(TRIM.REST).or(positionWorld.sub(cameraPosition).length().greaterThan(.52))
    .and(k.notEqual(TRIM.BRAKE).or(parking.greaterThan(.5)));
  m.envMapIntensity = .37;
  m.colorNode = base.mul(mix(.728, .147, readout));
  m.emissiveNode = lamp;
  m.roughnessNode = f.r;
  m.metalnessNode = f.g;
  return m;
}

// The clear surface sits just behind the existing gaskets. Two
// opposing blades sweep in glass coordinates, so their contact line
// and the band of newly cleared rain follow even a curved windscreen.
function glassMaterial(pane, drive, passenger, sweep) {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
  m.forceSinglePass = true;
  // The glass shares the shell vertices. Bias *away* from the eye
  // on either side so water and tint only show in the cut openings.
  m.polygonOffset = true;
  m.polygonOffsetFactor = 1;
  m.polygonOffsetUnits = 2;
  const p = positionGeometry;
  const outer = float(frontFacing);
  const v = normalize(cameraPosition.sub(positionWorld));
  const n = normalize(normalWorld);
  const grazing = dot(v, n).abs().clamp().oneMinus().pow(2.83);
  const dark = smoothstep(.41, 1.37, u.uInteriorGlow);
  const ray = reflect(v.negate(), n);
  const night = mix(color(0x192b3c), color(0x050a0e), dark);
  let sky = mix(night, u.uSkyHorizonColor, smoothstep(-.09, .67, ray.y));
  if (localReflections) {
    sky = Fn(() => {
      const env = vec3(0).toVar();
      If(frontFacing, () => { env.assign(streetRadiance(u, positionWorld, ray, p.y)); });
      return env;
    })();
  }
  const height = pane.x.sub(p.z).mul(pane.y);
  const front = step(0, height).mul(step(height, 1)).mul(smoothstep(.91, .618, normalGeometry.x.abs()));
  let rain = float(0), blade = float(0), metal = float(0);
  if (localReflections) {
    const t = u.uWindscreen;
    const windowUV = vec2(mix(p.z, p.x, front), mix(p.y, height.mul(.834), front));
    const beads = texture(dropletTile(), windowUV.mul(2.18));
    const w = vec2(float(WIPER.pivot).sub(p.x.abs().mul(pane.z)), height.sub(sweep.x).mul(sweep.y));
    const phase = t.z.div(.94).add(.5).clamp().mul(drive.w);
    const angle = phase.mul(sweep.z.sub(WIPER.park)).add(WIPER.park);
    const travel = dot(w, vec2(cos(angle), sin(angle)));
    const dist = dot(w, vec2(sin(angle).negate(), cos(angle)));
    const r = length(w);
    const range = smoothstep(.111, .137, r).mul(smoothstep(WIPER.tip, WIPER.tip - .017, r));
    const arc = smoothstep(-.012, .012, w.x.sub(w.y.mul(sweep.w))).mul(smoothstep(-.006, .012, w.y));
    const touched = range.mul(arc).mul(front).mul(drive.w);
    rain = smoothstep(.09, .81, beads.r).mul(t.x).mul(touched.mul(smoothstep(0, .62, dist.abs()).mul(.23).oneMinus()).oneMinus());
    const width = fwidth(dist).max(.001);
    const thick = mix(.005, .008, step(.159, travel));
    const hinge = smoothstep(.033, .018, travel.sub(.447).abs());
    const edge = smoothstep(.002, .006, dist).mul(smoothstep(.005, -.003, dist.sub(.006)));
    metal = hinge.mul(.28).add(edge.mul(.52));
    const lip = thick.add(hinge.mul(.007));
    blade = smoothstep(lip.add(width), lip.sub(width), dist.abs())
      .mul(smoothstep(0, .012, travel)).mul(smoothstep(WIPER.tip, WIPER.tip - .011, travel)).mul(front);
  }
  const inside = mix(.156, .024, front);
  const outside = mix(.521, .296, front).add(grazing.mul(.426)).mul(dark.mul(-.25).add(1));
  const mirror = mix(night, sky.mul(vec3(.66, .854, .936)), outer.mul(grazing.mul(.463).add(.471)));
  // The rear window carries narrow heater wires. Integrate their
  // width across a pixel and fade before a whole row is subpixel.
  const rear = smoothstep(-.098, -.318, normalGeometry.z).mul(smoothstep(.84, .46, normalGeometry.x.abs()));
  const wire = p.y.mul(24).fract().sub(.5).abs().div(24);
  const size = fwidth(p.y).max(.00025);
  const heater = smoothstep(size.mul(.6).add(.0011), size.mul(-.6).add(.0011), wire)
    .mul(size.reciprocal().mul(.002).min(1)).mul(smoothstep(.024, .01, size)).mul(rear);
  const glass = mix(mirror, color(0x3f291f), heater.mul(.83));
  const wet = mix(glass, vec3(.39, .424, .478).mul(dark.mul(-.84).add(1)), rain.mul(.82));
  // A lowered passenger pane cuts only the front right side glass,
  // including the rain on it. The shell still supplies pillars and seals.
  const rolled = step(p.x, -.47).mul(step(passenger.x, p.z)).mul(step(p.z, pane.x))
    .mul(step(passenger.y, p.y)).mul(step(.61, normalGeometry.x.abs()));
  m.opacityNode = mix(mix(inside, outside, outer).add(heater.mul(.34)).add(rain.mul(.526)).clamp(), 1, blade).mul(rolled.oneMinus());
  m.colorNode = mix(wet, mix(color(0x0f1117), color(0x56616c), metal.mul(dark.mul(-.69).add(1))), blade);
  return m;
}

// Per-player materials survive vehicle swaps. Only meshes built for
// the individual shell are disposed when the player changes cars.
export function driverMaterials() {
  const motion = uniform(new THREE.Vector4());
  const parking = uniform(0), press = uniform(0);
  const pane = uniform(new THREE.Vector3()), passenger = uniform(new THREE.Vector2(0,4));
  const sweep = uniform(new THREE.Vector4());
  const art = dashboardArt(), display = mapDisplay();
  return { motion, pane, art, mirrors: mirrorKit(), parking, press, trim: cabinMaterial(art, display, motion, parking, press),
    passenger, sweep, windows: glassMaterial(pane, motion, passenger, sweep), radar: display.update };
}

export function outfitCar(pivot, spec, kit) {
  const shape = carLayout(spec), layout = drivingPosition(spec, shape);
  const model = cockpitModel(spec, shape, layout, kit.art, localReflections);
  function add(g, m, name, parent = pivot) {
    const mesh = new THREE.Mesh(g, m);
    g.userData.carOwned = true;
    mesh.name = name;
    mesh.receiveShadow = m === kit.trim;
    parent.add(mesh);
    return mesh;
  }
  const cabin = add(model.fittings, kit.trim, 'Cabin');
  const column = new THREE.Group();
  const { wheel } = layout;
  column.position.set(wheel.x, wheel.y, wheel.z);
  column.rotation.x = wheel.tilt;
  pivot.add(column);
  const rim = add(model.rim, kit.trim, 'SteeringWheel', column);
  const lever = add(model.lever, kit.trim, 'Handbrake');
  lever.position.copy(layout.brake);
  lever.rotation.x = -leverAngle(0);
  const windows = add(buildCarCabin(spec), kit.windows, 'Windows');
  const mirrors = add(mirrorFaces(spec, shape, layout), kit.mirrors.material, 'Mirrors');
  kit.pane.value.set(spec.cabin.cowl, 1 / (spec.cabin.cowl - spec.cabin.roofFront), 1 / shape.belt.cowl.x);
  const { base, scale, stop } = windscreenSweep(shape);
  kit.sweep.value.set(base, scale, stop, 1 / Math.tan(stop));
  const seat = new THREE.Group();
  seat.position.copy(layout.seat);
  pivot.add(seat);
  const instrument = instrumentCluster();
  const pose = seatedDriver(layout);
  kit.passenger.value.set(spec.doors[1],4);
  const steer = steeringMotion();
  const animateBrake = brakeMotion();
  let clock = 0, pull = 0;
  kit.motion.value.set(0, 0, 0, 0);
  kit.press.value = kit.parking.value = 0;
  return {
    layout, seat, motion: kit.motion, radar: kit.radar, mirrors: kit.mirrors,
    panels: { spec, shape, cabin, windows, mirrors },
    horn: 0,
    lowerWindow(amount) {
      kit.passenger.value.y = amount ? layout.top+.04-(layout.top+.18-shape.belt.cowl.y)*amount : 4;
    },
    driver() { return pose(rim.rotation.z, pull, this.horn); },
    update(car, dt, active, handbrake = false, pedal = 0) {
      rim.rotation.z = steer(active, car.steerAngle, dt);
      pull = animateBrake(active, handbrake, dt);
      lever.rotation.x = -leverAngle(pull);
      kit.parking.value = active && handbrake ? 1 : 0;
      kit.press.value = active ? hornPressure(this.horn) : 0;
      const m = kit.motion.value;
      if (!active) { m.set(0, 0, 0, 0); return; }
      clock += dt;
      m.x = Math.abs(car.speed) * 2.237;
      if (layout.electric) {
        m.y = car.speed < -.2 ? 1 : 2;
        // First quarter of the sweep is regenerative braking. Mechanical
        // handbrake input is separate and lights the red indicator above.
        const load = car.speed * pedal < 0 ? -.25 : .75;
        const target = .25 + Math.abs(pedal) * load;
        m.z = m.w ? m.z + (target - m.z) * (1 - Math.exp(-12 * dt)) : target;
      } else {
        this.reading = instrument(car, spec.name, clock);
        m.y = this.reading.index;
        m.z = this.reading.rpm / 8000;
      }
      m.w = 1;
    }
  };
}
