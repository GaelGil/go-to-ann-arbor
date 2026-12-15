// A local frame on each authored entry slab. The door already stands
// 75 mm out of the wall. Use its actual size, trim and paint colours.
import * as THREE from 'three/webgpu';
import { tex } from './drafted/generator.js';
import { doorstep } from './drafted-steps.js';

let glass;
const bronze = 0x483c2c, brass = 0xc7a46a, iron = 0x2c2b29;
const pinch = (c, scale) => new THREE.Color(c).multiplyScalar(scale).getHex();

function lampSite(spec, m, o, dir) {
  const width = dir.nz ? m.w : m.d, along = o.x + o.w / 2;
  const y = o.y + 1.76;
  if (m.open || y + .23 > m.wall_h) return;
  for (const s of [1, -1]) {
    const u = s * (o.w * .5 + .316);
    const t = along + (dir.nz ? -dir.nz : dir.nx) * u;
    if (t < .16 || t > width - .16) continue;
    // Leave clearance for projecting shutters, trim and the number.
    if (spec.openings.some(q => {
      if (q.mass !== o.mass || q.face !== o.face || y < q.y - .35 || y > q.y + q.h + .35) return false;
      const gap = .225 + (q.shutters ? Math.min(.45, q.w / 2) : 0);
      return t >= q.x - gap && t <= q.x + q.w + gap;
    })) continue;
    const n = spec.number;
    if (n && n.mass === o.mass && n.face === o.face && Math.abs(n.y - y) < .43 && t > n.x - .2 && t < n.x + .72) continue;
    const x = dir.x - dir.nz * u + dir.nx * .12, z = dir.z + dir.nx * u + dir.nz * .12;
    const overlap = b => x > b.x - .144 && x < b.x + b.w + .144 && z > b.z - .144 && z < b.z + b.d + .144;
    if (spec.masses.some(q => q !== m && !q.open && q.base_h < y + .25 && q.wall_h > y && overlap(q))) continue;
    if (spec.boxes.some(b => b.y < y + .25 && b.y + b.h > y - .25 && overlap(b))) continue;
    return u;
  }
}

export function entryDoor(model, a, spec, o, full) {
  const m = spec.masses.find(m => m.id === o.mass), mid = model.userData.center;
  if (!m || o.w < .58 || o.h < 1.56) return;
  const dir = doorstep(o, m), { x, z, nx, nz } = dir;
  const point = (u, y, d) => [x - mid.x - nz * u + nx * d, o.y + y, mid.z - z - nx * u - nz * d];
  const box = (u, y, depth, w, h, d, tint, f) =>
    a.box(nx ? d : w, h, nx ? w : d, ...point(u, y, depth), tint, f);
  const h = o.h, w = o.w, frame = o.frame, base = o.color;
  const stop = pinch(frame, .78);
  for (const side of [-1, 1]) box(side * (w / 2 + .018), h / 2, .073, .04, h, .052, stop);
  box(0, h + .037, .068, w + .14, .08, .061, frame);
  box(0, h + .09, .063, w + .207, .029, .145, stop);
  box(0, .019, .108, w + .078, .039, .161, 0x827a6a);
  const side = w * .5 - .083;
  box(side, .974, .092, .079, .202, .032, bronze);
  box(side, .971, .133, .046, .037, .09, brass);
  box(side - .057, .974, .18, .153, .027, .028, brass);
  if (full) {
    a.rod(point(side, 1.138, .075), point(side, 1.138, .106), .04, brass, undefined, 8, .034);
    box(side, 1.137, .107, .008, .021, .005, bronze);
  }
  // A light-catching bevel on each of the raised panels. End the
  // field inside the original slab so the outline never floats.
  const dark = pinch(base, .52), paint = pinch(base, 1.08);
  function panel(u, v, width, height) {
    const rim = (r, d) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(
      ([i, j]) => point(u + i * (width / 2 - r), v + j * (height / 2 - r), d));
    if (!full) {
      a.face(...rim(0, .083), dark);
      a.face(...rim(.025, .091), paint);
      return;
    }
    const rings = [rim(0, .074), rim(.014, .091), rim(.031, .079), rim(.051, .096)];
    for (let i = 1; i < rings.length; ++i) {
      const A = rings[i - 1], B = rings[i];
      for (let k = 0; k < 4; ++k) {
        const j = (k + 1) % 4;
        a.face(A[k], A[j], B[j], B[k], i === 2 ? dark : base);
      }
    }
    a.face(...rings[3], paint);
  }
  const style = Math.abs(Math.floor(model.userData.lotSeed + 13 * o.x)) % 6;
  const W = w - .32;
  const glazed = style > 1;
  for (const s of [-1, 1]) {
    const u = s * W * .268;
    panel(u, h * (glazed ? .304 : .225), W * .457, h * (glazed ? .436 : .272));
    if (!glazed) {
      panel(u, h * .565, W * .457, h * .294);
      panel(u, h * .842, W * .457, h * .154);
    }
  }
  if (glazed) {
    const width = W + .052, H = h * .315, Y = h * .744;
    const g = new THREE.PlaneGeometry(width, H);
    glass ||= new THREE.MeshStandardMaterial({ map: tex('glass') });
    const pane = new THREE.Mesh(g, glass);
    pane.rotation.y = Math.atan2(nx, -nz);
    pane.position.set(...point(0, Y, .09));
    pane.userData.doorLight = true;
    model.add(pane);
    for (const s of [-1, 1]) {
      box(s * (width + .027) / 2, Y, .092, .033, H + .053, .047, base);
      box(0, Y + s * (H + .027) / 2, .092, width, .032, .047, base);
      if (style === 3) box(s * width / 6, Y, .103, .022, H, .029, stop);
    }
    if (style !== 3 && style !== 4) box(0, Y, .103, .021, H, .022, base);
    if (style !== 4) box(0, Y + (style === 2 ? H * .19 : 0), .103, width, .023, .025, style === 3 ? stop : base);
  }
  if (!full || o.y > 1.6 || spec.boxes.some(b => /entry (?:light|lantern)|door light|wall-mounted light/i.test(b.label))) return;
  const u = lampSite(spec, m, o, dir);
  if (u === undefined) return;
  box(u, 1.79, .022, .133, .231, .055, iron);
  box(u, 1.88, .102, .035, .032, .196, iron);
  box(u, 1.748, .187, .144, .225, .136, 0xffe7b1, { kind: 255 });
  box(u, 1.626, .187, .18, .026, .171, iron);
  box(u, 1.881, .187, .212, .045, .21, iron);
  box(u, 1.929, .187, .139, .058, .134, iron);
  box(u, 1.975, .187, .043, .052, .045, brass);
  for (const i of [-1, 1]) for (const j of [-1, 1])
    box(u + i * .07, 1.748, .187 + j * .067, .016, .23, .016, iron);
  (model.userData.porchLights ||= []).push(new THREE.Vector3(...point(u, 1.748, .187)));
}
