// Front (+Z) toward the street, wheels against the curb. The bin, wheels,
// lid and print share one batch so they roll together if a car clips one.
import * as THREE from 'three/webgpu';
import { attribute, mix, texture, uv, vec2, vec3 } from 'three/tsl';
import { lettering, metalwork, print } from './metalwork.js';

const shell = { rough: .58, metal: 0 };
const lid = { rough: .48, metal: 0 };
const rubber = { rough: .83, metal: 0, kind: 1 };
const hub = { rough: .49, metal: 0, kind: 1 };
const steel = { rough: .39, metal: .72, kind: 1 };
const ink = { rough: .53, metal: 0, kind: 2 };
const paper = { rough: .94, metal: 0 };
const WHITE = 0xffffff;

export const routes = { trash: [0x202f42, 0], recycling: [0x1a589f, .25], compost: [0x694c35, .5] };

// Opaque transfer ink on the plastic, alpha inside the atlas only.
// One quarter of the sheet per stream. The symbols stay readable
// when the lettering shrinks to a line.
function transfers() {
  const art = lettering('Ann Arbor collection', 384, 1024);
  let rect;
  for (const [i, name] of ['TRASH', 'RECYCLING', 'COMPOST'].entries()) {
    const mark = art.tile(384, 256, (c, w) => {
      const white = '#e8e7d6';
      c.translate(w / 2, 0);
      print(c, 'A N N   A R B O R', 0, 22, 205, 19, white);
      print(c, name, 0, 226, i ? 239 : 154, 30, white);
      c.fillStyle = white;
      c.strokeStyle = white;
      c.translate(0, 119);
      c.lineJoin = 'round';
      c.lineCap = 'round';
      c.lineWidth = 9;
      if (i === 0) {
        c.stroke(new Path2D('M -44 -33 L -37 56 H 37 L 44 -33 Z M -53 -49 H 53 M -18 -49 V -62 H 18 V -49 M -14 -13 L -12 34 M 14 -13 L 12 34'));
      } else if (i === 1) {
        for (let k = 0; k < 3; k++) {
          c.fill(new Path2D('M -68 24 L -52 52 Q -48 61 -36 61 H 13 V 75 L 45 49 L 13 22 V 36 H -45 Q -62 36 -68 24'));
          c.rotate(Math.PI * 2 / 3);
        }
      } else {
        c.fill(new Path2D('M -33 41 Q -68 -18 -1 -40 Q 38 -52 60 -69 Q 73 47 -21 46 L 29 -23 Q -9 7 -33 41'));
        c.stroke(new Path2D('M -6 6 Q -40 40 -51 66'));
      }
    });
    rect ??= mark;
  }
  return { rect, map: art.map };
}

export function collectionFinish() {
  const { rect, map } = transfers();
  const mat = new THREE.MeshStandardNodeMaterial();
  const f = attribute('finish', 'vec4'), tint = attribute('cartTint', 'vec4');
  const part = f.z.mul(255);
  const paint = part.greaterThan(.5).and(part.lessThan(1.5)).select(vec3(1), tint.rgb);
  const decal = texture(map, uv().add(vec2(0, tint.w)));
  mat.colorNode = mix(attribute('color', 'vec3').mul(paint), decal.rgb, part.greaterThan(1.5).select(decal.a, 0));
  mat.roughnessNode = f.x;
  mat.metalnessNode = f.y;
  return { mat, rect };
}

// Small flats either side of each rounded corner keep the moulding
// highlights off the large, almost planar panels of the body.
function oval(y, x, z, r, fine, cx = 0, cz = 0) {
  const ring = [];
  for (let k = 0; k < 4; k++) {
    const u = k < 2 ? 1 : -1, v = !k || k === 3 ? 1 : -1;
    const steps = fine ? [-.09, 0, Math.PI / 4, Math.PI / 2, Math.PI / 2 + .09] : [0, Math.PI / 2];
    for (const a of steps) {
      const b = k * Math.PI / 2 + a;
      ring.push([cx + u * (x - r) + Math.sin(b) * r, y, cz + v * (z - r) + Math.cos(b) * r]);
    }
  }
  return ring;
}

export function cartGeometry(rect, fine) {
  const { skin, cap, box, face, rod, geometry } = metalwork();
  const base = oval(.046, .261, .304, .082, fine);
  const rim = oval(.989, .314, .389, .092, fine);
  const seat = oval(1.022, .339, .411, .068, fine);
  const top = oval(1.072, .339, .411, .068, fine);
  const crown = oval(1.094, .303, .357, .066, fine);
  if (fine) {
    const waist = oval(.173, .275, .33, .085, true);
    skin([base, waist], 0xb6b6b0, shell);
    skin([waist, rim], WHITE, shell);
    // A rolled rim over a narrow dark reveal under the lid.
    const flange = oval(.985, .332, .403, .069, true);
    skin([rim, flange, oval(1.011, .332, .403, .069, true)], 0xf8f8f8, shell);
    skin([oval(1.01, .327, .398, .069, true), seat], 0x686867, shell);
  } else skin([base, rim, seat], WHITE, shell);
  cap(base, 0x6f6f70, shell, true);
  skin([seat, top], 0xe2e2e2, lid);
  skin([top, crown], 0xf7f7f6, lid);
  cap(crown, 0xededed, lid);
  // A printed mark on the front follows the slope of the mould.
  const front = y => .332 + (y - .173) * .059 / .816;
  face([-.191, .584, front(.584)], [.191, .584, front(.584)],
    [.191, .836, front(.836)], [-.191, .836, front(.836)], WHITE, ink, rect);
  if (!fine) {
    for (const x of [-.287, .287]) rod([x - .04, .135, -.309], [x + .04, .135, -.309], .135, 0x252627, rubber, 8);
    return geometry();
  }

  // Steel pickup bar between the two moulded sockets, axle and handle.
  rod([-.17, .421, .391], [.17, .421, .391], .016, 0x959996, steel, 10);
  rod([-.304, .135, -.309], [.304, .135, -.309], .021, 0x6d716e, steel);
  rod([-.305, 1.005, -.465], [.305, 1.005, -.465], .023, 0xb7b7ba, shell, 10);
  box(.255, .026, .035, 0, 1.044, .421, 0xe6e6e6, lid);
  box(.201, .015, .018, 0, 1.027, .418, 0x686867, shell);
  for (const sign of [-1, 1]) {
    const sx = sign * .181;
    const foot = oval(.002, .041, .052, .018, false, sx, .243);
    skin([foot, oval(.089, .052, .059, .02, false, sx, .243)], 0xababac, shell);
    cap(foot, 0x666667, shell, true);
    // Socket shoulders taper back into the wall of the bin.
    skin([[.101, .286, .006], [.313, .345, .021], [.397, .366, .039],
      [.446, .366, .039], [.526, .326, .007]].map(([y, z, r]) =>
      oval(y, .032, .045 + r, .014, false, sx, z - .026)), 0xf9f9f9, shell);
    // A pair of ribs on each flank and a raised bead down the lid.
    for (const z of [-.188, .188]) {
      const rows = [[.18, .252], [.29, .288], [.83, .316], [.96, .288]];
      skin(rows.map(([y, x]) => oval(y, .022, .045, .021, false, x * sign, z)), 0xf2f2f2, shell);
    }
    const rib = oval(1.111, .017, .267, .016, false, sx, -.022);
    skin([oval(1.092, .034, .295, .027, false, sx, -.022), rib], WHITE, lid);
    cap(rib, WHITE, lid);
    box(.046, .097, .153, sign * .247, .964, -.418, 0xc5c5c7, shell);
    rod([sign * .166, 1.005, -.465], [sign * .232, 1.005, -.465], .043, 0xdedede, lid, 12);
    box(.067, .062, .096, sign * .199, 1.036, -.424, 0xe2e2e2, lid);
    box(.084, .027, .006, sign * .186, 1.047, .412, 0xe5cd91, hub);
    const side = (a, b, r, color, finish, seg = 16) =>
      rod([sign * a, .135, -.309], [sign * b, .135, -.309], r, color, finish, seg);
    side(.245, .327, .135, 0x222425, rubber, 20);
    side(.325, .335, .086, 0x484b4b, hub);
    side(.334, .337, .068, 0x2b2b2a, hub);
    side(.333, .344, .031, 0xa3a29a, steel, 10);
    for (let k = 0; k < 6; k++) {
      const a = k * Math.PI / 3;
      rod([sign * .337, .135 + .03 * Math.cos(a), -.309 + .03 * Math.sin(a)],
        [sign * .337, .135 + .072 * Math.cos(a), -.309 + .072 * Math.sin(a)], .006, 0x414344, hub, 4, .009, false);
    }
  }
  return geometry();
}

// Each level of the bag creases differently. The gussets pinch closed
// at the fold, with a second ply turning down over the front.
export function bagGeometry(fine) {
  const { face, skin, cap, geometry } = metalwork();
  const a = oval(.002, .167, .12, .016, false);
  const b = oval(.4, .191, .147, .039, false);
  const c = oval(.774, .209, .026, .021, false, -.009, -.024);
  const d = oval(.841, .222, .026, .016, false, -.013, -.012);
  if (fine) {
    const rows = [a, oval(.109, .182, .131, .017, false), b, oval(.608, .183, .112, .03, false), c];
    const folds = rows.map((ring, i) => ring.flatMap(([x, y, z], k) => {
      const [u, , v] = ring[(k + 1) % 8];
      const r = Math.sin(17 * k + 9.1 * i);
      const shift = i && i < 4 ? r : 0;
      const tuck = k % 2 && i ? (i === 4 ? .046 : .013) * Math.sign(x) : 0;
      return [[x + .008 * shift, y, z - .009 * shift], [
        x + (u - x) * (.45 + .16 * r) - tuck, y + .069 * shift, (z + v) * .5 + .012 * shift]];
    }));
    for (let i = 1; i < folds.length; i++) {
      const lower = folds[i - 1], upper = folds[i];
      for (let j = 0; j < 16; j++) {
        const k = (j + 1) % 16;
        face(lower[j], lower[k], upper[k], upper[j], (j + 3 * i) % 5 ? WHITE : 0xf9f6eb, paper);
      }
    }
    // Crimped roll, shaded under the lip.
    // Close the pinched side folds under the roll as well.
    const roll = oval(.783, .214, .039, .019, false, -.01, -.016);
    skin([folds.at(-1), roll.flatMap((p, i) => [p, p.map((v, k) => (v + roll[(i + 1) % 8][k]) / 2)])], 0xc2b397, paper);
    skin([roll, d], 0xf7edde, paper);
  } else skin([a, b, c, d], WHITE, paper);
  cap(a, 0xaea296, paper, true);
  cap(d, WHITE, paper);
  const g = geometry().toNonIndexed();
  g.computeVertexNormals();
  return g;
}
