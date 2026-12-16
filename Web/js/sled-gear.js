import * as THREE from 'three/webgpu';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createContactShadowMaterial } from './tsl-materials.js';

// Bake the small fittings into the same mesh as the painted wood.
function parts() {
  const pieces = [];
  function add(g, color) {
    if (g.index) g = g.toNonIndexed();
    g.deleteAttribute('uv');
    const tint = new THREE.Color(color), colors = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < colors.length; i += 3) tint.toArray(colors, i);
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    pieces.push(g);
  }
  function box(color, x, y, z, w, h, d, radius = 0) {
    const geo = radius ? new RoundedBoxGeometry(w, h, d, 1, radius) : new THREE.BoxGeometry(w, h, d);
    add(geo.translate(x, y, z), color);
  }
  function tube(color, width, points) {
    const line = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)));
    add(new THREE.TubeGeometry(line, 4 * points.length, width, 7, false), color);
  }
  function mesh(name) {
    const obj = new THREE.Mesh(mergeGeometries(pieces), new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: .6 }));
    obj.name = name;
    obj.castShadow = obj.receiveShadow = true;
    return obj;
  }
  return { add, box, tube, mesh };
}

export function makeSled() {
  const { add, box, tube, mesh } = parts();
  const red = 0xc51e22, cherry = 0x801219, steel = 0xa8b4c0, brass = 0xffbc59;
  // Five ash slats bent round the upturned nose, with a red outer pair.
  for (let i = -2; i <= 2; i++) {
    const g = new THREE.BoxGeometry(.091, .03, 1.58, 1, 1, 38);
    const p = g.attributes.position;
    for (let j = 0; j < p.count; j++) {
      const z = p.getZ(j) + .065, r = .19 - p.getY(j);
      const a = Math.max(0, z - .49) / .19;
      p.setXYZ(j, i * .096 + p.getX(j), .34 - r * Math.cos(a), Math.min(z, .49) + r * Math.sin(a));
    }
    g.computeVertexNormals();
    add(g, Math.abs(i) === 2 ? red : i ? 0xe8a658 : 0xffce85);
  }
  for (const z of [-.63, -.13, .35]) box(cherry, 0, .107, z, .51, .058, .071, .009);
  box(red, 0, .399, .668, .51, .05, .046, .012);
  box(0x4b1719, 0, .181, -.266, .42, .037, .56, .018);
  box(0x92242b, 0, .201, -.26, .405, .022, .53, .01);
  for (const s of [-1, 1]) {
    const x = s * .193;
    box(cherry, x, .054, -.126, .048, .071, 1.2, .015);
    box(steel, x, .013, -.127, .044, .017, 1.19, .008);
    tube(red, .021, [[x, .03, .37], [x, .06, .51], [x, .15, .62], [x, .25, .67]]);
    // Raised side rails with dark grips just under the rider's palms.
    const u = s * .252;
    tube(red, .019, [[u, .135, -.61], [u, .266, -.51], [u, .272, -.154], [u, .268, .17], [u, .13, .32]]);
    box(0x342930, u, .272, -.116, .045, .044, .235, .02);
    for (const z of [-.24, .009]) box(brass, u, .272, z, .046, .046, .014, .006);
    for (const z of [-.66, .33]) add(new THREE.CylinderGeometry(.011, .011, .008, 8).translate(x, .166, z), brass);
    tube(0xe8bd82, .009, [[x, .4, .655], [u, .29, .39], [u, .18, .29], [u, .25, .13]]);
    box(0xffc894, x, .15, -.727, .072, .012, .006);
  }
  const sled = mesh('Toboggan');
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.23, 2.18).rotateX(-Math.PI / 2), createContactShadowMaterial({ round: true }));
  shadow.position.set(0, .016, -.09);
  shadow.renderOrder = 998;
  sled.add(shadow);
  return sled;
}
