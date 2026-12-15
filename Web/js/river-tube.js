import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import { grid, line, mesh, coating, ringPoints } from './watercraft.js';

const TAU = 2 * Math.PI;
const INK = 0x14191d, SEAM = 0x30313a, CORD = 0xecac43;
const VINYL = { rough: .39 };
export const TUBE_SEAT = new THREE.Vector3(0, .046, -.085);

function at(a, t, h = 0) {
  const r = .19 + h, radius = .5 + r * Math.cos(t);
  return [Math.sin(a) * radius, .07 + r * Math.sin(t), Math.cos(a) * radius];
}

// A heat-welded float with a shallow seat suspended just above
// the waterline. The riders' calves go over the forward arc.
export function floatRing(detail) {
  const g = new THREE.TorusGeometry(.5, .19, detail ? 20 : 10, detail ? 96 : 40)
    .rotateX(-Math.PI / 2).translate(0, .07, 0);
  const p = g.attributes.position, color = [];
  for (let i = 0; i < p.count; i++) {
    const a = Math.atan2(p.getX(i), p.getZ(i));
    const f = Math.cos(4 * a) ** 6;
    const v = .97 - .48 * f;
    color.push(v, v, v);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  return g;
}

function inflated(b) {
  const g = floatRing(true), color = g.attributes.color;
  b.add(g, 0xffffff, { paint: 1, ...VINYL });
  g.setAttribute('color', color);
  b.add(grid(28, 3, (u, v) => {
    const a = u * TAU, r = .001 + .327 * v;
    return [r * Math.sin(a), .024 + .061 * v * v, r * Math.cos(a)];
  }, false, true), INK, { rough: .71 });
  for (const [r, y, d, tint] of [[.683, .136, .008, INK], [.674, .164, .005, SEAM], [.31, .092, .008, SEAM]]) {
    line(b, ringPoints(36, a => [r * Math.sin(a), y, r * Math.cos(a)]), d, tint, VINYL, true, 72);
  }
  // Raised hand loops with reinforcement pads and pairs of reflective marks.
  for (let i = 0; i < 4; i++) {
    const a = (i + .5) * Math.PI * .5;
    for (const side of [-1, 1]) {
      b.add(grid(5, 14, (u, v) => at(a + side * (.207 + u * .031), .12 + v * 2.91, .0035), side > 0),
        side < 0 ? CORD : 0xf9ebc4, VINYL);
      b.blob(.058, .017, .058, ...at(a + side * .145, 1.24), INK);
      b.blob(.036, .018, .036, ...at(a + side * .145, 1.24, .008), SEAM);
    }
    const strap = [];
    for (let j = -5; j <= 5; j++) {
      strap.push(at(a + .152 * j / 5, 1.24, .015 + .042 * (1 - (j / 5) ** 6)));
    }
    line(b, strap, .015, INK, VINYL, false, 14);
    line(b, strap.slice(2, 9), .017, SEAM, VINYL, false, 8);
  }
  // Lanyard and capped inflation valve on the back.
  b.add(new THREE.CylinderGeometry(.034, .042, .037, 12).translate(0, .271, -.53), INK);
  b.add(new THREE.CylinderGeometry(.027, .027, .012, 12).translate(0, .294, -.53), SEAM);
  line(b, [[0, .298, -.546], [.035, .317, -.553], [.069, .285, -.568], [.019, .26, -.561]], .004, CORD);
  for (const side of [-1, 1]) {
    line(b, [[side * .067, .172, -.648], [side * .09, .179, -.71],
      [side * .065, .161, -.748], [0, .166, -.764]], .011, CORD);
  }
}

export function riverTube() {
  const paint = uniform(new THREE.Color(0x18191b));
  const ring = mesh(inflated, 'River tube', coating(paint));
  return { ring, recolor(hex) { paint.value.setHex(hex ?? 0x18191b); } };
}
