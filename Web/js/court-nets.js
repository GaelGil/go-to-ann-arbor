import * as THREE from 'three/webgpu';
import { abs, color, float, fract, fwidth, max, min, mix, smoothstep, uv } from 'three/tsl';
import { drawOver, groundHeight } from './terrain.js';
import { equipmentBatch } from './sports-posts.js';

const N = 20;
const HALF_PI = Math.PI / 2;
const clamp = t => Math.min(1, Math.max(0, t));
const matrix = new THREE.Matrix4(), axis = new THREE.Vector3(), up = new THREE.Vector3();
const matPoint = new THREE.Vector3();

// Keep a cord a pixel wide in the distance. The white tape and strap
// share the weave's vertices so they can't separate when the net folds.
function weave() {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: .9, side: THREE.DoubleSide, transparent: true, depthWrite: false });
  const cell = uv().div(.045), fw = fwidth(cell).max(1e-4);
  const grid = abs(fract(cell.sub(.5)).sub(.5)).div(fw);
  const cord = float(1).sub(min(grid.x, grid.y).min(1));
  const tiny = smoothstep(.3, .9, max(fw.x, fw.y));
  const tape = max(smoothstep(.06, .05, uv().y), smoothstep(.031, .021, abs(uv().x)));
  m.colorNode = mix(color(0x141517), color(0xf2f2ee), tape);
  m.opacityNode = mix(mix(cord.mul(.95), float(.45), tiny), 1, tape);
  // Match the court paint's depth bias when the tape is down.
  return drawOver(m);
}

// A soft catch in the webbing, more resistance at the steel supports.
// Travel across the net is measured from the part the bumper hit.
function catchNet(from) {
  const { ux, uz, half } = this;
  this.side = this.dx * ux + this.dz * uz >= 0 ? 1 : -1;
  this.hitAt = from ? Math.max(-half, Math.min(half, (from.x - this.x) * uz - (from.z - this.z) * ux)) : 0;
  this.onPost = Math.abs(this.hitAt) > half - .9;
}

function pose(turn, owner, place) {
  const { x, z, ux, uz, half, lift, edge, mid, low, geometry, first, pole, index } = this;
  const { position, uv } = geometry.attributes;
  const t = turn ? Math.min(1, this.angle / this.rest) : 0;
  const side = this.side || 1;
  const angle = b => {
    // The impact bows the top tape first, then pulls the posts over.
    const d = Math.abs(b - (this.hitAt || 0)) / (2 * half);
    const u = clamp(t * 1.55 - d * .47 - .07 * Math.abs(b / half));
    return HALF_PI * (u + .46 * u * (1 - u));
  };
  // The mesh follows the slope even when lying flat. Only its owner
  // writes these rows. Neighbouring games in the same cell stay put.
  for (let i = 0; i <= N; i++) {
    const b = half * (2 * i / N - 1), f = b / half;
    const h = mid + (edge - mid) * f * f;
    const a = angle(b), cs = Math.cos(a), sn = Math.sin(a);
    for (let j = 0; j < 2; j++) {
      const v = j ? h : low, at = first + i * 2 + j;
      const push = side * sn * (v + .12 * cs * (1 - f * f));
      const px = x + uz * b + ux * push, pz = z - ux * b + uz * push;
      const ripple = sn * sn * (.042 + .011 * Math.sin(i * 2.57 + j));
      position.setXYZ(at, px, groundHeight(px, pz) + lift + v * cs + ripple, pz);
      if (!turn) uv.setXY(at, b + (low > .5 ? 12 : 0), h - v);
    }
  }
  // Each post turns from its own foot, clear of uneven ground.
  for (let i = 0; i < 2; i++) {
    const b = i ? half : -half, a = angle(b);
    const px = x + uz * b, pz = z - ux * b, y = groundHeight(px, pz);
    const length = edge + .04, d = length * Math.sin(a) * side;
    const rise = groundHeight(px + ux * d, pz + uz * d) - y;
    axis.set(uz * side, 0, -ux * side);
    matrix.makeRotationAxis(axis, a - Math.atan2(rise, length));
    up.set(1, length, 1);
    matrix.scale(up);
    matrix.setPosition(matPoint.set(px, y + lift + .038 * Math.sin(a), pz));
    if (place) place(pole, index + i, matrix);
    else pole.setMatrixAt(index + i, matrix);
  }
  if (turn) {
    position.addUpdateRange(first * 3, (N + 1) * 6);
    position.needsUpdate = true;
    geometry.computeVertexNormals();
  }
}

export function buildCourtNets(group, sites) {
  if (!sites.length) return [];
  const material = weave();
  const pipe = new THREE.CylinderGeometry(.04, .04, 1, 8).translate(0, .5, 0);
  const pole = equipmentBatch(group, 'NetPosts', pipe, new THREE.MeshStandardNodeMaterial({ color: 0x31483c }), sites.length * 2);
  const cells = new Map();
  for (const site of sites) {
    const k = Math.floor(site.x / 340) + ',' + Math.floor(site.z / 340);
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k).push(site);
  }
  const nets = [];
  for (const cell of cells.values()) {
    const geometry = new THREE.BufferGeometry(), indices = [];
    const length = cell.length * 2 * (N + 1);
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(length * 3), 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(length * 2), 2));
    let first = 0;
    for (const site of cell) {
      const { half, edge, ux, uz } = site;
      const net = { ...site, first, geometry, pole, index: nets.length * 2, kind: 'net', height: edge + .04, r: .05,
        obb: { cx: site.x, cz: site.z, hx: half + .04, hz: .04, cs: uz, sn: ux }, catchNet, pose };
      net.pose(null);
      for (let i = first; i < first + N * 2; i += 2) indices.push(i, i + 1, i + 2, i + 2, i + 1, i + 3);
      nets.push(net);
      first += 2 * (N + 1);
    }
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
    geometry.boundingSphere.radius += 3;
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = 'ParkCourtNets';
    mesh.userData.terrain = 'set';
    mesh.userData.keepArrays = true;
    mesh.userData.cullDistance = 360;
    group.add(mesh);
  }
  return nets;
}
