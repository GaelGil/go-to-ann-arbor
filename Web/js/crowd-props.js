// The walkers' umbrellas are a single draw, including frame and fabric.
import * as THREE from 'three/webgpu';
import { attribute, color, float, mix, positionGeometry, smoothstep, step, texture, vec2, vec3 } from 'three/tsl';
import { metalwork } from './metalwork.js';
import { dropletTile, bumpNormal } from './surface-tile.js';
export { createDogs } from './dog-walking.js';

const black = 0x24252a, nickel = 0xb1b7bb, wood = 0x734432;
const steel = { rough: .28, metal: .58 }, rubber = { rough: .52, metal: .02 };
const shades = [0x202129, 0x1c2930, 0x1f304b, 0x00274c, 0xeab529, 0x812f33, 0x255846, 0x878a91, 0x252528, 0x472c58];
const crown = .944;
const up = new THREE.Vector3(0, 1, 0), axis = new THREE.Vector3();
const q = new THREE.Quaternion(), matrix = new THREE.Matrix4(), dye = new THREE.Color();

// The steel ribs have a continuous bow. The gores end in a scalloped
// hem pulled tight against each ferrule. All sections share an apex.
export function umbrellaModel(fine) {
  const b = metalwork(), ribs = 8, radial = fine ? 6 : 3;
  const point = (v, t, h = 0) => {
    const a = v * Math.PI * 2 / ribs;
    const u = v - Math.floor(v), ease = 4 * u * (1 - u);
    const r = .608 * t * (1 - ease * (.025 + .074 * t ** 5));
    const y = crown - .044 * t - .251 * t ** 2.56 +
      ease * (.015 * Math.sin(Math.PI * t) + .018 * t ** 6);
    return [Math.cos(a) * r, y + h, Math.sin(a) * r];
  };
  const line = (i, t) => Array.from({ length: radial + 1 }, (_, k) => point(i + k / radial, t));
  const cuts = fine ? [.018, .21, .44, .63, .785, .879, .953, .986, 1] : [.018, .46, .76, .947, .982, 1];
  for (let i = 0; i < ribs; i++) {
    const cloth = { kind: 1 + (i % 2), rough: .439, metal: 0 };
    b.skin(cuts.slice(0, -1).map(t => line(i, t)), 0xffffff, cloth, false);
    b.skin([line(i, cuts.at(-2)), line(i, 1)], 0xe1ded5, { ...cloth, kind: 3 }, false);
    // A folded seam follows the top of the rib. Separate piping keeps
    // the underside dark against the sky when viewed from below.
    const seam = cuts.map(t => {
      const a = i * Math.PI / 4, dx = .0025 * Math.sin(a), dz = .0025 * Math.cos(a);
      const [x, y, z] = point(i, t, .0013);
      return [[x + dx, y, z - dz], [x - dx, y, z + dz]];
    });
    if (fine) b.skin(seam, 0x919390, cloth, false);
    // Attach at actual fabric vertices. On the coarser canopy a
    // support ending halfway along a chord can poke through the top.
    const rib = t => point(i, t, -.008);
    const run = fine ? [.018, .21, .44, .63, .785, 1.025] : [.018, .46, .76, 1.025];
    for (let j = 0; j + 1 < run.length; j++)
      b.rod(rib(run[j]), rib(run[j + 1]), .0039, black, steel, 4, .0039, false);
    b.rod([0, .631, 0], rib(fine ? .63 : .46), .0036, nickel, steel, 4, .0036, false);
    if (fine) b.rod(rib(.996), rib(1.031), .008, black, rubber, 5, .005);
  }
  b.rod([0, .024, 0], [0, crown + .035, 0], .0081, nickel, steel, 8, .006);
  for (const [y, h, r, tint] of [[.617, .056, .017, black], [.619, .011, .024, nickel],
    [.926, .026, .031, black], [crown + .007, .036, .012, black], [.036, .018, .018, nickel]]) {
    b.rod([0, y, 0], [0, y + h, 0], r, tint, rubber, 8, r * .83);
  }
  // Crook curving out of the fist, with a bright end cap.
  b.rod([0, -.092, 0], [0, .039, 0], .016, wood, rubber, 8);
  const curve = [];
  const count = fine ? 10 : 5;
  for (let i = 0; i <= count; i++) {
    const a = Math.PI * i / count;
    curve.push(Array.from({ length: 7 }, (_, k) => {
      const r = .047 + .014 * Math.cos(k * Math.PI * 2 / 7);
      return [.014 * Math.sin(k * Math.PI * 2 / 7), -.092 - r * Math.sin(a), .047 - r * Math.cos(a)];
    }));
  }
  b.skin(curve, wood, rubber);
  b.rod([0, -.096, .094], [0, -.071, .094], .015, nickel, steel, 7);
  return b.geometry();
}

function raincoat(fine) {
  const mat = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide });
  const part = attribute('finish', 'vec4'), palette = attribute('umbrellaStyle', 'vec4');
  const tint = attribute('color', 'vec3'), kind = part.z.mul(255).round();
  const panel = step(.5, kind), alternate = float(kind.equal(2));
  // Restrained piping on solid colours. Occasional two-tone panels.
  const piping = float(kind.equal(3)), second = step(.77, palette.a);
  const contrast = mix(color(0xdfd7c3), color(0xe8ba43), step(.91, palette.a));
  const tone = mix(palette.rgb, contrast, alternate.mul(second).add(piping.mul(.49)));
  let finish = mix(tint, tint.mul(tone), panel), rough = part.x;
  if (fine) {
    const p = positionGeometry;
    const t = texture(dropletTile(), p.xz.mul(2.66).add(palette.a.mul(vec2(6.3, 4.1))));
    const bead = smoothstep(.035, .858, t.r).mul(panel);
    const fleck = t.g.sub(.5).mul(panel);
    finish = finish.mul(fleck.mul(.119).add(1).sub(bead.mul(.29))).add(vec3(.04).mul(bead));
    rough = mix(rough, .095, bead);
    mat.normalNode = bumpNormal(bead.mul(.00194).add(fleck.mul(.000091)));
  }
  mat.colorNode = finish;
  mat.roughnessNode = rough;
  mat.metalnessNode = part.y;
  return mat;
}

export function createUmbrellas(max, fine = true) {
  const geo = umbrellaModel(fine);
  const paint = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4);
  paint.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('umbrellaStyle', paint);
  const mesh = new THREE.InstancedMesh(geo, raincoat(fine), max);
  mesh.name = 'Umbrellas';
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.count = 0;
  mesh.frustumCulled = mesh.visible = false;
  mesh.receiveShadow = true;
  mesh.castShadow = fine;
  let n = 0;
  return {
    mesh,
    begin() { n = 0; },
    add(hand, cx, cz, pick) {
      if (n >= max) return;
      // Tilt the shaft back toward the head from the actual hand.
      axis.set((cx - hand.x) * .59, crown, (cz - hand.z) * .59).normalize();
      q.setFromUnitVectors(up, axis);
      matrix.makeRotationFromQuaternion(q).setPosition(hand);
      mesh.setMatrixAt(n, matrix);
      dye.setHex(shades[Math.floor(pick * shades.length) % shades.length]);
      paint.setXYZW(n++, dye.r, dye.g, dye.b, (pick * 37.79) % 1);
    },
    end() {
      mesh.count = n;
      mesh.visible = n > 0;
      if (!n) return;
      mesh.instanceMatrix.clearUpdateRanges();
      mesh.instanceMatrix.addUpdateRange(0, n * 16);
      mesh.instanceMatrix.needsUpdate = true;
      paint.clearUpdateRanges();
      paint.addUpdateRange(0, n * 4);
      paint.needsUpdate = true;
    }
  };
}
