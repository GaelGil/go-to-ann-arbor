// Open alloys for the car being driven. A tyre, barrel, vented disc,
// hub, spokes and lugs merge into the existing spinning mesh. One draw
// per wheel, one material shared across sizes, no per-frame wheel builds.
import * as THREE from 'three/webgpu';
import { Fn, If, attribute, float, length, max, mix, abs, sin, cos, atan, fract, smoothstep, fwidth } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { LoftGeometry } from 'three/addons/geometries/LoftGeometry.js';
import { mirrorSection } from './vehicles.js';

const TYRE = 0, LINER = 1, DISC = 2, STEEL = 3, POLISHED = 4;

export function buildDriverWheel(spec, side, style) {
  const r = spec.wheelRadius;
  const kind = (style >> 6) & 3;
  const police = (style & 7) === 1;
  const black = ((style >> 4) & 3) === 2 || kind === 3 || police;
  const metal = black ? 0x41464b : 0x929ba6;
  const edge = black ? 0x666c73 : 0xc7ced2;
  const pieces = [];
  // Work in tyre radii, revolving around Y, then put the axle along X.
  const add = (g, tint, finish) => {
    const p = g.attributes.position, c = new THREE.Color(tint);
    const data = new Float32Array(p.count * 4);
    for (let i = 0; i < p.count; i++) {
      data[4 * i] = c.r;
      data[4 * i + 1] = c.g;
      data[4 * i + 2] = c.b;
      data[4 * i + 3] = finish;
      g.attributes.uv.setXY(i, Math.hypot(p.getX(i), p.getZ(i)), p.getY(i));
    }
    g.setAttribute('wheelFinish', new THREE.BufferAttribute(data, 4));
    pieces.push(g);
  };
  const turn = (profile, tint, finish) => add(
    new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)), 40), tint, finish);
  const drum = (radius, height, y, segments, tint, finish) => add(
    new THREE.CylinderGeometry(radius, radius, height, segments).translate(0, y, 0), tint, finish);
  turn([[0.66,-0.26],[0.82,-0.334],[0.928,-0.312],[0.988,-0.254],[1,-0.19],[1,0.19],
    [0.989,0.245],[0.97,0.282],[0.92,0.32],[0.825,0.341],[0.737,0.329],[0.65,0.285]], 0x292b2d, TYRE);
  turn([[0.676,0.28],[0.598,0.236],[0.607,-0.245],[0.69,-0.265]], 0x292c32, LINER);
  turn([[0.697,0.29],[0.69,0.317],[0.659,0.32],[0.651,0.302],[0.611,0.291],[0.592,0.238]], edge, POLISHED);
  drum(0.514, 0.054, 0.055, 36, 0x65676b, DISC);
  drum(0.236, 0.08, 0.126, 24, 0x3e4248, STEEL);
  drum(0.637, 0.018, -0.225, 28, 0x101216, LINER);

  // Dished cast spokes. Each profile has its own chamfer so a sliver of
  // sky runs along the leading edge as the wheel turns.
  const count = police ? 10 : kind === 2 ? 7 : kind === 1 ? 10 : 5;
  const forked = kind !== 1 && !police;
  const profile = (z, y, w, sweep) => mirrorSection([
    [w * 0.89, y - 0.079], [w, y - 0.021], [w * 0.72, y]
  ], null, z).map(p => { p.x += sweep; return p; });
  for (let i = 0; i < count; i++) {
    for (const fork of forked ? [-1, 1] : [1]) {
      const s = forked ? (kind === 2 ? 0.089 : 0.129) * fork : 0.068;
      const w = police ? 0.11 : forked ? 0.041 : 0.061;
      const sections = [
        profile(0.096, 0.208, w * 1.18, 0),
        profile(0.26, 0.256, w, s * 0.29),
        profile(0.55, 0.298, w * 0.72, s * 0.85),
        profile(0.656, 0.289, w * 1.4, s)
      ];
      const spoke = new LoftGeometry(sections, { closed: true, capStart: true, capEnd: true });
      add(spoke.rotateY(i * 2 * Math.PI / count), metal, STEEL);
    }
  }
  drum(0.184, 0.096, 0.19, 24, metal, STEEL);
  drum(0.083, 0.012, 0.243, 20, edge, POLISHED);
  drum(0.066, 0.012, 0.25, 20, 0x19222c, LINER);
  for (let i = 0; i < 5; i++) {
    const turn = i * Math.PI * 0.4;
    const bolt = new THREE.CylinderGeometry(0.026, 0.031, 0.027, 6);
    add(bolt.translate(Math.sin(turn) * 0.13, 0.244, Math.cos(turn) * 0.13), 0x424448, STEEL);
  }
  return mergeGeometries(pieces).scale(r, r, r).rotateZ(-side * Math.PI * 0.5);
}

let shared;

export function driverWheelMaterial() {
  if (shared) return shared;
  const mat = new THREE.MeshStandardNodeMaterial();
  const finish = attribute('wheelFinish', 'vec4');
  const p = attribute('position', 'vec3');
  const wheel = attribute('uv', 'vec2');
  const radius = wheel.x;
  const rubber = finish.a.lessThan(0.5);
  const disc = abs(finish.a.sub(DISC)).lessThan(0.5);
  mat.colorNode = Fn(() => {
    const c = finish.rgb.toVar();
    const fade = smoothstep(0.012, 0.003, length(fwidth(p))).toVar();
    If(rubber, () => {
      const angle = atan(p.y, p.z);
      const y = abs(wheel.y);
      const ribs = smoothstep(0.014, 0.005, abs(abs(radius.sub(0.798)).sub(0.044)));
      const ribbing = sin(angle.mul(145)).mul(0.12).add(0.86);
      const grooves = smoothstep(0.018, 0.009, abs(abs(y.sub(0.12)).sub(0.065)));
      const blocks = smoothstep(0.66, 0.98, cos(angle.mul(58).add(y.mul(8))));
      const tread = max(grooves, blocks.mul(0.74)).mul(smoothstep(0.89, 0.97, radius));
      const wall = mix(ribbing, float(1), smoothstep(0.82, 0.91, radius)).add(ribs.mul(0.55));
      c.mulAssign(mix(1, wall.mul(tread.mul(-0.76).add(1)), fade));
    }).ElseIf(disc, () => {
      const slot = fract(atan(p.y, p.z).mul(24 / (Math.PI * 2)).add(radius.mul(1.7)));
      const holes = smoothstep(0.12, 0.044, abs(slot.sub(0.5)))
        .mul(smoothstep(0.025, 0.01, abs(abs(radius.sub(0.411)).sub(0.05))));
      c.mulAssign(sin(radius.mul(172)).mul(0.085).add(1).mul(holes.mul(-0.86).add(1)).mul(fade).add(fade.oneMinus()));
    });
    return c;
  })();
  mat.roughnessNode = mix(0.79, 0.18, finish.a.mul(0.25));
  mat.metalnessNode = mix(0.025, 0.88, smoothstep(0.5, 2.1, finish.a));
  mat.envMapIntensity = 1.22;
  shared = mat;
  return mat;
}
