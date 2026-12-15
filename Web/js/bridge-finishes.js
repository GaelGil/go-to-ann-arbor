// The same poured concrete and painted steel from the highway down to
// the waterline. All weathering is fixed to the structure, even at a
// joint between two streaming cells.
import * as THREE from 'three/webgpu';
import { attribute, color, float, mix, normalWorldGeometry, positionWorld, smoothstep, texture, uniform, vec2, vec3 } from 'three/tsl';
import { surfaceGrain, surfaceTile, bumpNormal } from './surface-tile.js';

let cast;
function aggregate() {
  if (cast) return cast;
  const { noise, rand } = surfaceGrain(127061);
  const n = 256, data = new Uint8ClampedArray(n * n * 4);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const x = i / n, y = j / n, ii = (j * n + i) * 4;
      const grain = noise(x, y, 128) - .5, fleck = rand() - .5;
      const cloud = noise(x, y, 8) * .53 + noise(x, y, 16) * .29 + noise(x, y, 32) * .18;
      const warp = x + (cloud - .5) * .014;
      data[ii] = 133 + 122 * fleck + 113 * grain - (grain + fleck > .77 ? 232 : 0);
      data[ii + 1] = (cloud * .8 + noise(x, y, 64) * .2) * 255;
      data[ii + 2] = (noise(warp, y, 16, 2) * .56 + noise(warp, y, 64, 4) * .32 + noise(warp, y, 128, 8) * .12) * 255;
      data[ii + 3] = 126 + grain * 99 + fleck * 147 - (grain + fleck > .77 ? 254 : 0);
    }
  }
  cast = surfaceTile('Cast stone and runoff', new Uint8Array(data.buffer), n);
  return cast;
}

// Signed distances in metres. Use the actual pool, since piers either
// side of the Argo spillway stand in water at different elevations.
// A small cache covers repeated face corners and all points on a plumb line.
export function concreteDatum(g, top, level, bed) {
  const p = g.attributes.position, a = new Float32Array(p.count * 2);
  const xz = new Float64Array(16 * 4).fill(NaN);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), y = p.getY(i);
    const at = (((x * 101) ^ (z * 257)) & 15) * 4;
    if (xz[at] !== x || xz[at + 1] !== z) {
      xz[at] = x;
      xz[at + 1] = z;
      xz[at + 2] = top(x, z);
      const wl = level(x, z);
      xz[at + 3] = wl != null && bed(x, z) < wl + .45 ? wl : -1000;
    }
    a[2 * i] = Math.max(-10, Math.min(40, xz[at + 2] - y));
    a[2 * i + 1] = Math.min(20, y - xz[at + 3]);
  }
  g.setAttribute('datum', new THREE.BufferAttribute(a, 2));
  return g;
}

function faceUV() {
  const p = positionWorld, n = normalWorldGeometry.abs();
  const u = n.x.greaterThan(n.z).select(p.z, p.x);
  return n.y.greaterThan(.72).select(p.xz, vec2(u, p.y));
}

export function pouredConcrete(weather, fine = true) {
  const mat = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide });
  const p = faceUV(), datum = attribute('datum', 'vec2');
  const n = normalWorldGeometry.y.abs();
  const wall = smoothstep(.45, .85, n).oneMinus();
  const jointSpace = vec2(2.44, 1.22);
  const macro = texture(aggregate(), p.mul(.078));
  const streak = texture(aggregate(), p.mul(vec2(.28, .145)).add(.32));
  const grain = fine ? texture(aggregate(), p.mul(1.04)) : streak;
  const run = smoothstep(.47, .82, streak.b).mul(wall);
  const weathered = macro.g.sub(.49).mul(.8).add(run.mul(.48)).add(.35).clamp();
  const highWater = datum.y.add(streak.g.sub(.5).mul(.34)).add(grain.r.sub(.5).mul(.05));
  const algae = smoothstep(.11, .38, highWater).oneMinus();
  const lime = smoothstep(.012, .074, highWater.sub(.32).abs()).oneMinus().mul(streak.b);
  const shadow = smoothstep(.2, 1.5, datum.x);
  const dark = shadow.mul(.38).add(smoothstep(.25, .6, datum.x).mul(n).mul(.25));
  // Rust-marked form ties, pores, shutter joints and the thin pale line
  // above the old water level. Fade fine recesses before they sparkle.
  const px = p.fwidth().max(.0005);
  const distance = p.div(jointSpace).add(.5).fract().sub(.5).abs().mul(jointSpace);
  const groove = smoothstep(.002, px.mul(1.15).add(.008), distance).oneMinus()
    .mul(vec2(.018).div(px).min(1));
  const seam = groove.x.max(groove.y).mul(wall.mul(.76).add(.24));
  let plug = float(0), weep = float(0);
  if (fine) {
    const hole = distance.sub(vec2(.32, .255)), r = hole.length();
    const scale = px.x.max(px.y);
    plug = smoothstep(.013, scale.add(.023), r).oneMinus().mul(smoothstep(.012, .062, scale).oneMinus()).mul(wall);
    weep = smoothstep(.008, .055, hole.x.abs()).oneMinus().mul(smoothstep(.02, .23, hole.y.abs()).oneMinus()).mul(run);
  }
  const wet = algae.mul(.76).max(weather.uRoadWetness.mul(shadow.mul(-.65).add(1)).mul(run.mul(.38).add(.62)));
  const raw = mix(color(0xb2afa5), color(0x776e5b), weathered)
    .mul(grain.r.sub(.5).mul(.72).add(streak.g.sub(.5).mul(.43)).add(1));
  const stain = mix(raw, color(0x776e4f).mul(streak.g.add(.34)), algae.mul(.88))
    .add(lime.mul(.13)).mul(vec3(1, .80, .65).mul(weep).add(weep.oneMinus()));
  mat.colorNode = stain.mul(dark.oneMinus()).mul(wet.mul(-.5).add(1))
    .mul(seam.mul(-.46).add(1)).mul(plug.mul(-.68).add(1));
  mat.userData.snow = shadow.oneMinus();
  mat.roughnessNode = float(.87).sub(wet.mul(.53)).add(streak.g.sub(.5).mul(.14));
  if (fine) mat.normalNode = bumpNormal(grain.a.mul(.0017).sub(seam.mul(.0052)).sub(plug.mul(.006)));
  return mat;
}

export function bridgeSteel(base, weather, oxide = false) {
  const mat = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide });
  const p = faceUV(), t = texture(aggregate(), p.mul(vec2(.33, .12)));
  const detail = texture(aggregate(), p.mul(1.44));
  const rust = smoothstep(uniform(oxide ? .45 : .65), .835, t.b.mul(.58).add(t.g.mul(.42)).add(detail.a.sub(.5).mul(.21)));
  const wet = weather.uRoadWetness.mul(t.g.mul(.25).add(.75));
  const paint = base.isNode ? base : uniform(new THREE.Color(base));
  const skin = mix(paint, uniform(new THREE.Color(oxide ? 0x834626 : 0x735033)), rust)
    .mul(detail.r.sub(.5).mul(.33).add(t.g.sub(.5).mul(.57)).add(1));
  mat.colorNode = skin.mul(wet.mul(-.27).add(1));
  mat.roughnessNode = uniform(oxide ? .61 : .47).add(rust.mul(.25)).sub(wet.mul(.28));
  mat.metalnessNode = rust.mul(-.31).add(.42);
  return mat;
}
