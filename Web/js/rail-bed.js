// Rail sections, ballast, timber sleepers and the rubber crossing panels.
// Coordinates are in metres, measured along and across each surveyed line.
import * as THREE from 'three/webgpu';
import { attribute, color, float, mix, positionWorld, smoothstep, texture, uv, vec2 } from 'three/tsl';
import { gravel, bumpNormal } from './surface-tile.js';
import { timberMaterial, board } from './timber.js';
import { RAIL_TOP as TOP } from './rail-profile.js';

export const TIE_STEP = .71;
const HEAD = (1.435 + .07) / 2;

function ballast(weather) {
  const mat = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide });
  const chip = texture(gravel(), positionWorld.xz.mul(.64));
  const soil = texture(gravel(), positionWorld.xz.mul(.056));
  const x = uv().x.abs(), near = x.sub(HEAD).abs();
  const mass = smoothstep(1.28, 2.19, x.add(soil.g.sub(.5).mul(.39)).add(chip.a.mul(.16)));
  const patina = smoothstep(.05, .53, near).oneMinus().mul(soil.g.mul(.85).add(.25));
  const between = uv().y.sub(.3).div(TIE_STEP).add(.5).fract().sub(.5).abs();
  const tie = smoothstep(.14, .31, between).oneMinus()
    .mul(smoothstep(1.18, 1.38, x).oneMinus()).mul(smoothstep(.08, .4, uv().y.fwidth()).oneMinus());
  const shade = tie.mul(-.49).add(.99).sub(smoothstep(.02, .25, near).oneMinus().mul(.3));
  const wet = weather.uRoadWetness.mul(soil.g.mul(.42).add(.58));
  const rock = mix(color(0x49423f), color(0x908880), chip.a);
  const shoulder = mix(rock, color(0x766245), mass);
  const bed = mix(shoulder, color(0x744327), patina.mul(.51));
  const light = chip.r.mul(.49).add(chip.b.mul(.51)).add(soil.g.mul(.48)).add(.035);
  mat.colorNode = bed.mul(light).mul(shade).mul(wet.mul(-.44).add(1));
  mat.normalNode = bumpNormal(chip.r.mul(.009).add(chip.b.mul(.0023)).sub(tie.mul(.004)));
  mat.roughnessNode = float(.94).sub(wet.mul(.42));
  mat.userData.snowSurface = 'dirt';
  return mat;
}

function railSteel(weather) {
  const mat = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide });
  const ox = texture(gravel(), positionWorld.xz.mul(.33).add(positionWorld.y.mul(2)));
  const polish = smoothstep(TOP - .014, TOP - .002, uv().y);
  const track = smoothstep(.011, .035, uv().x.abs()).oneMinus();
  const rust = mix(color(0x3b2c23), color(0x865237), ox.g.mul(.74).add(ox.b.mul(.26)));
  const metal = mix(color(0x85837d), color(0xd0cec7), track.mul(.78).add(ox.g.mul(.22)));
  mat.colorNode = mix(rust, metal, polish);
  mat.roughnessNode = float(.71).sub(polish.mul(.45)).sub(weather.uRoadWetness.mul(.12));
  mat.metalnessNode = polish.mul(.54).add(.22);
  mat.userData.snow = .15;
  return mat;
}

function crossing(weather) {
  const mat = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide });
  const fine = texture(gravel(), positionWorld.xz.mul(1.72));
  const broad = texture(gravel(), positionWorld.xz.mul(.14));
  const x = uv().x.abs(), along = uv().y;
  const edge = smoothstep(1.185, 1.228, x);
  const channel = smoothstep(.63, .65, x).mul(smoothstep(.809, .824, x).oneMinus());
  const cut = along.div(1.83).fract().sub(.5).abs().oneMinus().sub(.5).mul(1.83);
  const line = cut.min(x.sub(.637).abs()).min(x.sub(1.21).abs());
  const seam = smoothstep(.004, line.fwidth().add(.012), line).oneMinus()
    .mul(smoothstep(.038, .18, line.fwidth()).oneMinus());
  const hole = vec2(x.sub(.537).abs().min(x.sub(1.096).abs()), cut.sub(.11)).length();
  const pin = smoothstep(.016, .028, hole).oneMinus().mul(smoothstep(.009, .037, hole.fwidth()).oneMinus());
  const inset = smoothstep(.024, .048, hole).oneMinus();
  const diamond = vec2(x.add(along), x.sub(along)).mul(16);
  const tread = smoothstep(.24, .43, diamond.fract().sub(.5).abs());
  const ridges = tread.x.max(tread.y)
    .mul(smoothstep(.06, .75, diamond.fwidth().x).oneMinus()).mul(edge.oneMinus());
  const wet = weather.uRoadWetness.mul(broad.g.mul(.45).add(.55));
  const apron = mix(color(0x383637), color(0x524f4b), broad.g).mul(fine.a.mul(.53).add(.7));
  const rubber = mix(color(0x272829), color(0x515154), broad.g).mul(fine.a.mul(.25).add(.83));
  const tint = mix(rubber, apron, edge).mul(fine.b.sub(.5).mul(.7).add(.92).add(ridges.mul(.23)));
  const shade = float(1).sub(channel.mul(.75)).sub(seam.mul(.64)).sub(inset.mul(.73)).max(.08);
  mat.colorNode = mix(tint.mul(shade), color(0x868078), pin).mul(wet.mul(-.37).add(1));
  mat.normalNode = bumpNormal(fine.b.mul(.0016).add(ridges.mul(.001)).sub(seam.mul(.004)).sub(inset.mul(.006)).add(pin.mul(.004)));
  mat.roughnessNode = float(.8).sub(pin.mul(.26)).sub(wet.mul(.49)).max(.16);
  mat.metalnessNode = pin.mul(.77);
  mat.userData.plowed = true;
  return mat;
}

// Timber checks and steel base plates, with two spikes each side
// of the rail. Keep the hardware within the sleeper's instance.
export function sleepers(count, weather) {
  const g = board(new THREE.BoxGeometry(2.6, .184, .238), 22, 2.6, false, false);
  const mat = timberMaterial(weather, 0x413123);
  const b = attribute('board', 'vec4').xy.abs().mul(vec2(2.6, .238));
  const dx = b.x.sub(HEAD).abs();
  const plate = smoothstep(.146, .163, dx).oneMinus().mul(smoothstep(.098, .108, b.y).oneMinus());
  const spike = vec2(dx.sub(.11), b.y.sub(.064)).length();
  const bolt = smoothstep(.013, spike.fwidth().add(.019), spike).oneMinus().mul(smoothstep(.01, .044, spike.fwidth()).oneMinus());
  const fill = plate.mul(smoothstep(.09, .4, dx.fwidth()).oneMinus());
  const metal = mix(color(0x332620), color(0x805637), smoothstep(.077, .151, dx)).add(bolt.mul(.112));
  mat.colorNode = mix(mat.colorNode.mul(.63), metal, fill);
  mat.roughnessNode = mat.roughnessNode.sub(bolt.mul(.22)).max(.18);
  mat.metalnessNode = fill.mul(.26).add(bolt.mul(.51));
  const mesh = new THREE.InstancedMesh(g, mat, count);
  mesh.name = 'RailTies';
  mesh.receiveShadow = true;
  mesh.userData.cullDistance = 270;
  return mesh;
}

// One indexed strip per face. Share a pair of vertices down the length
// of a face, keeping the normal discontinuity across a flange or lip.
export function railBed(group, weather, ground, full) {
  const stone = ballast(weather), rail = railSteel(weather), panel = crossing(weather);
  const cells = new Map();
  function run(p, surface = true, steel = true) {
    const n = p.x.length;
    if (n < 2) return;
    const frame = [];
    let s = p.start || 0;
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
      const dx = p.x[b] - p.x[a], dz = p.z[b] - p.z[a], len = Math.hypot(dx, dz) || 1;
      if (i) s += Math.hypot(p.x[i] - p.x[a], p.z[i] - p.z[a]);
      const cell = Math.floor(p.x[i] / 380) * 10000 + Math.floor(p.z[i] / 380);
      const [nx, nz] = p.seams?.[i] || [-dz / len, dx / len];
      frame.push({ x: p.x[i], y: p.y[i], z: p.z[i], nx, nz, s, cell });
    }
    function strip(mat, cross, center = 0) {
      for (let k = 1; k < cross.length; k++) {
        let prev;
        for (let i = 0; i + 1 < n; i++) {
          if (mat !== rail && !!p.pad?.[i] !== (mat === panel)) { prev = null; continue; }
          const key = frame[i].cell * 3 + (mat === rail ? 0 : mat === stone ? 1 : 2);
          let g = cells.get(key);
          if (!g) cells.set(key, g = { mat, pos: [], tex: [], idx: [] });
          const pair = (f) => {
            for (let j = k - 1; j <= k; j++) {
              const [u, v] = cross[j], x = f.x + f.nx * (center + u), z = f.z + f.nz * (center + u);
              const y = v == null ? ground(x, z) + .027 : f.y + v;
              g.pos.push(x, y, z);
              if (mat === rail) g.tex.push(u, v);
              else g.tex.push(u, f.s);
            }
          };
          if (prev !== g) pair(frame[i]);
          const j = g.pos.length / 3 - 2;
          pair(frame[i + 1]);
          // With a left-to-right cross section, outward is above the bed.
          g.idx.push(j, j + 1, j + 2, j + 1, j + 3, j + 2);
          prev = g;
        }
      }
    }
    if (surface) {
      strip(stone, [[-2.32, -.046], [-1.54, .235], [1.54, .235], [2.32, -.046]]);
      if (p.pad?.some(Boolean)) {
        // Pavement tapers up to the panels. Keep an open slot for
        // wheel flanges, on the inside of each running rail.
        const half = [[.637, .41], [.645, .369], [.724, .369], [.808, .41], [1.21, .41], [2.95, null]];
        strip(panel, [...half.map(([o, h]) => [-o, h]).reverse(), ...half]);
        // Close the ends where the panels meet the open track.
        for (let i = 0; i < n; i++) {
          const before = p.pad[i - 1], after = p.pad[i];
          if (!!before === !!after) continue;
          const f = frame[i], g = cells.get(frame[before ? i - 1 : i].cell * 3 + 2);
          const j = g.pos.length / 3;
          for (const x of [-1.21, 1.21]) for (const h of [.17, .409]) {
            g.pos.push(f.x + f.nx * x, f.y + h, f.z + f.nz * x);
            g.tex.push(x, f.s + h);
          }
          g.idx.push(j, j + 1, j + 2, j + 1, j + 3, j + 2);
        }
      }
    }
    if (!steel) return;
    const side = full ? [[.035, TOP], [.035, .388], [.01, .373], [.01, .309], [.077, .281]]
      : [[.035, TOP], [.035, .281]];
    const profile = [...side.map(([o, h]) => [-o, h]).reverse(), ...side];
    for (const r of [-HEAD, HEAD]) strip(rail, profile, r);
  }

  function finish() {
    const first = new Map();
    for (const { mat, pos, tex, idx } of cells.values()) {
      const g = new THREE.BufferGeometry();
      g.setIndex(idx);
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(tex, 2));
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, mat);
      m.name = 'RailTrack';
      m.receiveShadow = true;
      m.userData.cullDistance = mat === rail ? 495 : 880;
      if (first.has(mat)) m.userData.sharesPipelineWith = first.get(mat);
      else first.set(mat, m);
      group.add(m);
    }
    cells.clear();
  }
  return { run, finish };
}
