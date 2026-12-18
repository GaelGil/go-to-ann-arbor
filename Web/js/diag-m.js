// js/diag-m.js — the bronze block M set in the paving where the Diag's walks meet, in a diamond of cut stone.
// Students say stepping on it before your first blue book exam means you'll fail it.
import * as THREE from 'three/webgpu';
import { positionWorld, texture, vec3 } from 'three/tsl';
import { bumpNormal, gravel } from './surface-tile.js';
import { drawOver } from './terrain.js';
import { LIFT } from './ground-lifts.js';
import { MOBILE } from './device-tier.js';

// the open middle of the Diag's web of walks (its widest clear spot, from the survey's paving)
const AT = { x: 839.5, z: 300.5 };
const WIDTH = 2.4;

// the varsity block M, 1 wide and 0.75 tall, with its feet and shoulders
const M = [
  [0, 0], [0.38, 0], [0.38, 0.16], [0.31, 0.16], [0.31, 0.52], [0.5, 0.25], [0.69, 0.52], [0.69, 0.16], [0.62, 0.16],
  [0.62, 0], [1, 0], [1, 0.16], [0.92, 0.16], [0.92, 0.84], [1, 0.84], [1, 1], [0.72, 1], [0.5, 0.68], [0.28, 1],
  [0, 1], [0, 0.84], [0.08, 0.84], [0.08, 0.16], [0, 0.16]
];

// The centre sits across a small crown in the terrain. Give both the metal
// and the cut stone to the same ground cutter as the brick, in world XZ.
function buildDiagM(group, offsetPolygon) {
  const top = LIFT.paving + .014;
  const angle = -.026, c = Math.cos(angle), s = Math.sin(angle);
  const pos = [], colors = [], tint = new THREE.Color();
  // A narrow joint around each flag, with a dark bedding course below.
  function flag(points, shade, inset = .009, y = top) {
    tint.setHex(shade);
    const cx = points.reduce((a, p) => a + p[0], 0) / points.length;
    const cz = points.reduce((a, p) => a + p[1], 0) / points.length;
    for (let i = 2; i < points.length; i++) {
      for (const [x, z] of [points[0], points[i], points[i - 1]]) {
        const u = x + (cx - x) * inset, v = z + (cz - z) * inset;
        pos.push(AT.x + u * c - v * s, y, AT.z + u * s + v * c);
        colors.push(tint.r, tint.g, tint.b);
      }
    }
  }
  const h = 1.5, r = 3.9;
  flag([[0, -r], [r, 0], [0, r], [-r, 0]], 0x3a3937, 0, top - .003);
  flag([[-h, -h], [h, -h], [h, h], [-h, h]], 0x88867e, .004);
  for (let i = 0; i < 4; i++) {
    const rotate = points => points.map(([x, z]) => [[x, z], [-z, x], [-x, -z], [z, -x]][i]);
    const d = r - h;
    flag(rotate([[-h, -h], [0, -r], [0, -h]]), 0x86847b);
    flag(rotate([[0, -r], [h, -h], [0, -h]]), 0x9e9a8c);
    flag(rotate([[0, -r], [h, -d], [h, -h]]), 0x77756f, .014);
    flag(rotate([[-h, -d], [0, -r], [-h, -h]]), 0x77756f, .014);
    flag(rotate([[h, -d], [d, -h], [h, -h]]), 0x696561, .016);
  }
  const glyph = M.map(([u, v]) => [(u - .5) * WIDTH, (v - .5) * WIDTH * .75]);
  // Mitre the thin reveal so it also closes around the toes of the letter.
  const reveal = offsetPolygon(glyph.map(([x, z]) => ({ x, z })), -.026).map(p => [p.x, p.z]);
  for (let i = 0; i < glyph.length; i++) {
    const j = (i + 1) % glyph.length;
    flag([glyph[i], reveal[i], reveal[j], glyph[j]], 0x393027, 0, top + .002);
  }
  const stone = new THREE.BufferGeometry();
  stone.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  stone.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  stone.computeVertexNormals();
  const mat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: .82 });
  // Speckled granite, sharing the curb stone's filtered aggregate.
  const grit = texture(gravel(), positionWorld.xz.mul(1.36));
  const stain = texture(gravel(), positionWorld.xz.mul(.18)).g.sub(.5);
  const fleck = grit.a.sub(.46).mul(.36).add(grit.b.sub(.5).mul(.66)).add(stain.mul(.32));
  mat.colorNode = vec3(fleck.add(.92));
  mat.normalNode = bumpNormal(fleck.mul(.0008));
  mat.userData.snowSurface = 'walk';
  const inlay = new THREE.Mesh(stone, drawOver(mat));
  inlay.name = 'DiagMStone';

  // The top of the letter points toward Hatcher. Leave a fine dark seam
  // at the casting's edge, and a satin finish on the worn bronze.
  const shape = new THREE.Shape(glyph.map(([x, z]) => new THREE.Vector2(x, -z)));
  // Flush bronze has no exposed side wall to shine through a blanket of snow.
  const geo = new THREE.ShapeGeometry(shape);
  geo.rotateX(-Math.PI / 2);
  geo.rotateY(-angle);
  geo.translate(AT.x, top + .003, AT.z);
  const bronze = new THREE.MeshStandardNodeMaterial({ color: 0xb28030, metalness: .66, roughness: .45 });
  bronze.roughnessNode = grit.g.mul(.2).add(.35);
  bronze.userData.snowSurface = 'walk';
  const letter = new THREE.Mesh(geo, drawOver(bronze));
  letter.name = 'DiagBlockM';
  inlay.receiveShadow = letter.receiveShadow = true;
  if (MOBILE) inlay.userData.cullDistance = letter.userData.cullDistance = 1500;
  group.add(inlay, letter);
}

export { AT as DIAG_M, buildDiagM };
