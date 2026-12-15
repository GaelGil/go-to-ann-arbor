import * as THREE from 'three/webgpu';
import {
  Fn, If, attribute, cameraPosition, color, cos, dot, float, fract, frontFacing, mix, normalize,
  normalWorld, positionGeometry, positionWorld, referenceAttribute, reflect, sin, smoothstep, step, texture, uv, varying, vec2, vec3, vec4, vertexStage
} from 'three/tsl';
import { localReflections, streetRadiance } from './street-reflections.js';
import { dropletTile } from './surface-tile.js';
import { cityUniforms as u } from './tsl-materials.js';
import { busCabin, TRIM, GAUGE } from './bus-cabin.js';
import { BUS_DOORS, WHEEL } from './bus-layout.js';
import { busGraphics } from './bus-graphics.js';

const white = 0xffffff;
const kind = () => attribute('finish', 'vec4').b.mul(255).round();
// Door travel, wheel angle, signed mph and fleet number. A negative
// number identifies a parked vehicle with the ignition turned off.
const motion = () => attribute('busMotion', 'vec4');
const powered = () => step(.5, motion().w);

// Doors first move away from the seals, then travel along the outside
// of the shell. Both the glass and the opaque frames use this motion.
function panelPosition(glass) {
  return Fn(() => {
    const p = positionGeometry, moved = p.toVar(), k = kind(), state = motion();
    If(k.equal(TRIM.DOOR), () => {
      const door = mix(BUS_DOORS[1], BUS_DOORS[0], step(0, p.z));
      moved.x.subAssign(smoothstep(0, .31, state.x).mul(.176));
      moved.z.addAssign(smoothstep(.24, 1, state.x).mul(.497).mul(p.z.sub(door).sign()));
    });
    if (!glass) {
      If(k.equal(TRIM.RIM), () => {
        const x = p.x.sub(WHEEL.x);
        const h = p.y.sub(WHEEL.y).mul(WHEEL.sin).add(p.z.sub(WHEEL.z).mul(WHEEL.cos));
        const a = state.y;
        const v = sin(a).mul(x).add(cos(a).mul(h)).sub(h);
        moved.x.assign(cos(a).mul(x).sub(sin(a).mul(h)).add(WHEEL.x));
        moved.y.addAssign(v.mul(WHEEL.sin));
        moved.z.addAssign(v.mul(WHEEL.cos));
      });
      If(k.equal(TRIM.NEEDLE), () => {
        const t = state.z.abs().mul(-4.64 / 80).clamp(-4.64, 0).add(2.32);
        const y = p.y.sub(GAUGE.y), x = p.x.sub(GAUGE.x);
        const dh = y.mul(cos(t)).sub(x.mul(sin(t))).sub(y);
        moved.x.assign(y.mul(sin(t)).add(x.mul(cos(t))).add(GAUGE.x));
        moved.y.addAssign(dh);
        moved.z.addAssign(dh.mul(GAUGE.rake));
      });
      If(k.equal(TRIM.ARM).or(k.equal(TRIM.BLADE)), () => {
        const amount = mix(p.y.sub(1.162).div(.692).clamp(), 1, float(k.equal(TRIM.BLADE)));
        const dx = mix(-.47, u.uWindscreen.z, powered());
        const dy = float(.692 ** 2).sub(dx.mul(dx)).sqrt().sub(.692);
        moved.addAssign(vec3(dx, dy, dy.mul(-.133)).mul(amount));
      });
    }
    // positionNode replaces the instanced position. Apply this bus's
    // transform to the articulated parts, including its pitch and roll.
    return referenceAttribute('instanceMatrix', 'mat4').mul(vec4(moved, 1)).xyz;
  })();
}

function fitMaterial(art, fine) {
  const m = new THREE.MeshStandardNodeMaterial();
  const f = attribute('finish', 'vec4'), k = kind(), p = positionGeometry;
  const select = i => float(k.equal(i));
  const printed = select(TRIM.DIAL).add(select(TRIM.PAPER)).add(select(TRIM.SCREEN))
    .add(select(TRIM.AD)).add(select(TRIM.DIGIT)).add(select(TRIM.GEAR));
  const night = smoothstep(.39, 1.19, u.uInteriorGlow), power = powered();
  const instrument = select(TRIM.DIAL).add(select(TRIM.SCREEN)).add(select(TRIM.NEEDLE))
    .add(select(TRIM.DIGIT)).add(select(TRIM.GEAR)).add(select(TRIM.UNIT).mul(step(5, p.z)));
  const speed = motion().z.abs().round().min(99);
  const digit = mix(speed.mod(10), speed.div(10).floor(), step(WHEEL.x - .115, p.x));
  const place = f.a.mul(255).round();
  const divisor = mix(mix(1, 10, step(1, place)), mix(100, 1000, step(3, place)), step(2, place));
  const serial = motion().w.abs().div(divisor).floor().mod(10);
  const slot = digit.mul(select(TRIM.DIGIT)).add(serial.mul(select(TRIM.UNIT)))
    .add(select(TRIM.GEAR).mul(step(.11, motion().z.negate())).mul(2));
  const offset = varying(vertexStage(slot.mul(64 / 1024)));
  const printedColor = texture(art.map, uv().add(vec2(offset, 0)));
  const paint = attribute('color', 'vec3');
  const unit = mix(paint, paint.oneMinus(), printedColor.r);
  let base = mix(mix(paint, printedColor.rgb, printed), unit, select(TRIM.UNIT));
  if (fine) {
    const grain = texture(dropletTile(), p.xz.add(p.y.mul(vec2(.472, .842))).mul(2.28));
    const lint = grain.g.sub(.5).mul(.148).add(grain.b.sub(.5).mul(select(TRIM.CLOTH).mul(.62)));
    base = base.mul(lint.add(1));
  }
  const inside = smoothstep(1.219, 1.17, p.x.abs()).mul(smoothstep(5.774, 5.677, p.z))
    .mul(smoothstep(-6, -5.82, p.z)).mul(smoothstep(2.802, 2.704, p.y));
  const glow = inside.mul(night.mul(.259).add(.036)).add(instrument.mul(.554))
    .add(select(TRIM.LIGHT).mul(night.mul(1.44).add(.117))).mul(power);
  let lamp = base.mul(glow).mul(vec3(1, .965, .835));
  if (localReflections) {
    const silver = Fn(() => {
      const mirror = vec3(0).toVar();
      If(k.equal(TRIM.MIRROR), () => {
        const v = normalize(positionWorld.sub(cameraPosition));
        mirror.assign(streetRadiance(u, positionWorld, reflect(v, normalWorld), p.y));
      });
      return mirror;
    })();
    lamp = lamp.add(silver.mul(.65));
  }
  m.positionNode = panelPosition(false);
  m.colorNode = base.mul(float(1).sub(inside.mul(.289)));
  m.roughnessNode = f.r;
  m.metalnessNode = f.g;
  m.emissiveNode = lamp;
  return m;
}

function glassMaterial(fine) {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
  m.forceSinglePass = true;
  m.positionNode = panelPosition(true);
  const p = positionGeometry, outer = float(frontFacing);
  const front = float(kind().equal(TRIM.WINDSCREEN));
  const v = normalize(cameraPosition.sub(positionWorld));
  const n = normalize(normalWorld.add(vec3(0, fract(p.z.mul(.815)).sub(.5).mul(.022), 0)));
  const grazing = dot(v, n).abs().clamp().oneMinus().pow(2.6);
  const dark = smoothstep(.41, 1.37, u.uInteriorGlow);
  const r = reflect(v.negate(), n);
  const night = mix(color(0x243445), color(0x090e14), dark);
  let sky = mix(night, u.uSkyHorizonColor, smoothstep(-.09, .67, r.y));
  if (localReflections) {
    sky = Fn(() => {
      const env = vec3(0).toVar();
      If(frontFacing, () => { env.assign(streetRadiance(u, positionWorld, r, p.y)); });
      return env;
    })();
  }
  let rain = float(0);
  if (fine) {
    const t = u.uWindscreen;
    const tile = vec2(mix(p.z, p.x, front), p.y).mul(2.6);
    const beads = texture(dropletTile(), tile);
    // Two offset vertical blades leave a clear arc. Recover the bead
    // field behind the blade, rather than erasing the entire pane.
    const x = p.x.sub(step(0, p.x).mul(1.14).sub(.57)).sub(.046);
    const d = x.abs().min(.47);
    const centre = float(.692 ** 2).sub(d.mul(d)).sqrt().add(1.162);
    const inPath = smoothstep(.475, .466, x.abs()).mul(smoothstep(.452, .44, p.y.sub(centre).abs()));
    const passed = smoothstep(.01, .83, x.sub(t.z).abs()).mul(.225);
    const clear = inPath.mul(front).mul(powered()).mul(passed.oneMinus());
    rain = smoothstep(.074, .815, beads.r).mul(t.x).mul(clear.oneMinus());
  }
  const inside = mix(.136, .029, front);
  const outside = mix(.572, .297, front).add(grazing.mul(.393)).mul(dark.mul(-.32).add(1));
  const ambient = mix(night, sky.mul(vec3(.65, .834, .913)), outer.mul(grazing.mul(.475).add(.485)));
  m.opacityNode = mix(inside, outside, outer).add(rain.mul(.428)).clamp();
  m.colorNode = mix(ambient, color(white).mul(dark.mul(-.295).add(.335)), rain.mul(.75));
  return m;
}

let shared;
function fittings() {
  if (shared) return shared;
  const art = busGraphics(), fine = localReflections;
  const { trim, glass } = busCabin(fine, art);
  shared = { trim, glass, metal: fitMaterial(art, fine), tint: glassMaterial(fine) };
  return shared;
}

// One motion record per bus. The transit fleet is batched separately
// from each player's bus and the buses they leave parked.
export function outfitBuses(group, count) {
  const kits = fittings();
  const state = new THREE.InstancedBufferAttribute(new Float32Array(4 * count), 4);
  state.setUsage(THREE.DynamicDrawUsage);
  function add(g, material, name) {
    const own = new THREE.BufferGeometry();
    for (const [key, attr] of Object.entries(g.attributes)) own.setAttribute(key, attr);
    own.setIndex(g.index);
    own.setAttribute('busMotion', state);
    const mesh = new THREE.InstancedMesh(own, material, count);
    mesh.name = name;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  }
  const trim = add(kits.trim, kits.metal, 'BusFittings');
  const glass = add(kits.glass, kits.tint, 'BusWindows');
  return { trim, glass, state };
}
