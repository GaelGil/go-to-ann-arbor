// One instance per fitting, with its origin at the actual foot of the
// post. Keep the ironwork separate from the painted, draped pitch.
import * as THREE from 'three/webgpu';
import { metalwork } from './metalwork.js';
import { groundHeight } from './terrain.js';
import { TIER } from './device-tier.js';

// The bowl normally ignores survey building footprints. These bases
// really are inside it. The overhead frame leaves the field open.
export function equipmentBox(o) {
  const net = o.kind === 'net';
  const g = net ? groundHeight(o.x, o.z) + o.lift : o.g;
  const knock = { ...o, g, down: false };
  const { x, z, r } = o;
  if (!net) return { minX: x - r, maxX: x + r, minZ: z - r, maxZ: z + r,
    minY: g - 1, maxY: g + o.frame.h, thin: true, keepsSurvey: true, knock };
  const { cs, sn, hx, hz } = o.obb;
  const ex = Math.abs(cs) * hx + Math.abs(sn) * hz, ez = Math.abs(sn) * hx + Math.abs(cs) * hz;
  return { minX: x - ex, maxX: x + ex, minZ: z - ez, maxZ: z + ez, obb: o.obb,
    minY: g - 1, maxY: g + o.height, thin: true, knock };
}

export function equipmentBatch(group, name, geometry, material, count) {
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  mesh.name = name;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData.terrain = 'set';
  mesh.userData.cullDistance = 500;
  group.add(mesh);
  return mesh;
}

// Sizes in metres. The local +Z axis points into the court. The base,
// bent neck and assembly at its tip are pinned to one another.
const frames = {
  stadium: { h: 2.35, z: 1.5, y: 3.05, w: 2.82, up: 6.1, r: .132, bar: .065, paint: 0xffcb05 },
  school: { h: 2.35, z: 1.6, y: 3.05, w: 3.555, up: 6.1, r: .195, bar: .077, paint: 0xf2cf1d },
  basketball: { h: 2.48, z: 1.95, y: 3.435, w: .915, up: .535, r: .079, bar: .043, paint: 0x535b61 }
};

function frameGeometry(f, hoop) {
  const { h, z, y, w, up, r, bar, paint } = f;
  const shaft = metalwork(), neck = metalwork(), head = metalwork();
  const sides = TIER.name === 'phone' ? 8 : 14;
  const radius = hoop ? .067 : .111;
  shaft.rod([0, 0, 0], [0, h + .034, 0], radius * 1.08, paint, undefined, sides, radius);
  if (hoop) {
    shaft.box(.3, .097, .3, 0, .043, 0, 0x7c8084);
    shaft.rod([0, .094, 0], [0, .15, 0], .103, 0x30363b, undefined, sides);
  } else {
    shaft.rod([0, .004, 0], [0, 1.8, 0], r, paint, undefined, sides);
    for (const v of [.09, 1.715]) shaft.rod([0, v, 0], [0, v + .04, 0], r + .004, 0xc7950b, undefined, sides);
  }
  neck.rod([0, 0, 0], [0, y - h, z], radius, paint, undefined, sides, bar);
  if (hoop) {
    for (const s of [-1, 1]) neck.rod([0, .07, .14], [s * .34, y - h - .29, z - .072], .023, paint, undefined, 8);
    board(head, sides);
  } else {
    head.rod([-w - bar, 0, 0], [w + bar, 0, 0], bar, paint, undefined, sides);
    for (const s of [-1, 1]) {
      head.rod([s * w, 0, 0], [s * w, up, 0], bar * .92, paint, undefined, sides, bar * .79);
      head.rod([s * w, 0, 0], [s * w, .14, 0], bar * 1.1, paint, undefined, sides);
    }
  }
  return [shaft, neck, head].map(a => a.geometry());
}

function board(a, sides) {
  const orange = 0xe0601e, cord = 0xeeeeea;
  a.box(.8, .69, .103, 0, 0, -.071, 0x43484d);
  a.box(1.83, 1.07, .04, 0, 0, 0, 0xeceae4);
  for (const [w, h, y] of [[1.83, 1.07, 0], [.61, .455, -.1575]]) {
    for (const s of [-1, 1]) {
      a.box(w, .05, .004, 0, y + s * (h - .05) / 2, .022, orange);
      a.box(.05, h - .1, .004, s * (w - .05) / 2, y, .022, orange);
    }
  }
  a.box(.2, .05, .16, 0, -.405, .10, orange);
  // Ring centred 15 inches in front of the board. Diamond cord net.
  function ring(t, drop, radius) {
    return [Math.cos(t) * radius, -.385 - drop, .3986 + Math.sin(t) * radius];
  }
  const n = sides * 2;
  const rows = Array.from({ length: n + 1 }, (_, i) =>
    Array.from({ length: 6 }, (_, j) => {
      const t = j * Math.PI / 3;
      return ring(i * Math.PI * 2 / n, .011 * Math.sin(t), .2286 + .011 * Math.cos(t));
    }));
  a.skin(rows, orange);
  const knot = (i, j) => ring((i + (j % 2) * .5) * Math.PI / 6, j * .14, .225 - .03 * j);
  for (let j = 0; j < 3; j++) for (let i = 0; i < 12; i++) {
    for (const k of [i, i + (j % 2 ? 1 : -1)]) {
      a.rod(knot(i, j), knot(k, j + 1), .006, cord, undefined, sides === 8 ? 4 : 6, .006, false);
    }
  }
}

// Fit the landed frame to the surface under its actual footprint. Let
// the nearer end of the crossbar lead, like a utility pole's crossarm.
// A rim facing down holds the board up. A rim facing up sits on its
// mounting plate. Sample the grass under both tips on sloping fields.
function fall() {
  const { x, z, dx, dz, yaw, frame: f, g, surface, trunk } = this;
  const hoop = this.kind === 'hoop';
  const reach = f.h + Math.hypot(f.z, f.y - f.h);
  const far = reach + f.up;
  const floor = (s, w = 0) => surface(x + dx * s + dz * w, z + dz * s - dx * w);
  const a = floor(far, -f.w), b = floor(far, f.w);
  const delta = Math.atan2(dx, dz) - yaw;
  const rimDown = hoop && Math.cos(delta) > 0;
  const base = g + trunk - .012;
  const grade = (b - a) / (2 * f.w);
  const fork = (a + b) * .5 + (hoop ? .123 : f.bar);
  let slope = (fork - base) / far;
  // Work in metres from the base along the folded assembly. The
  // centre of the bar can be higher than either edge on a crown.
  for (const s of [f.h, reach, far]) {
    const w = s === f.h ? 0 : f.w;
    const thick = s === f.h ? (hoop ? .07 : .111) : hoop ? .075 : f.bar;
    for (const u of [-w, 0, w]) slope = Math.max(slope, (floor(s, u) + thick - base - u * grade) / s);
  }
  if (rimDown) slope = Math.max(slope, (floor(reach - .385) + .632 - base) / (reach - .385));
  const rest = Math.PI / 2 - Math.atan(slope);
  const twist = Math.atan(Math.tan(delta + Math.atan(grade)));
  const span = (...rows) => ({
    points: rows.map(([x, y, r]) => Object.assign(new THREE.Vector3(x, y, 0), { r })),
    slide: 0, clear: false
  });
  const stem = [0, 1.8, f.h].map(y => Object.assign(new THREE.Vector3(x, g + y, z), { r: y === f.h ? f.bar : trunk }));
  const v = f.w, r = f.bar;
  const bars = [span([0, 0, r], [0, 0, r]), span([-v, 0, r], [v, 0, r])];
  for (const s of [-1, 1]) {
    if (hoop) bars.push(span([-v, s * .51, r], [v, s * .51, r]));
    else bars.push(span([s * v, 0, r], [s * v, f.up, r * .8]));
  }
  return { stem, points: stem.map(p => Object.assign(p.clone(), { r: p.r })), bars, clear: false, slide: 0,
    rise: (base - g) / Math.sin(rest) ** 2, rest, twist, reach: far, width: v + r };
}

// The projecting neck buckles at the weld under a heavy impact.
// Keep both joints pinned and the backboard or uprights rigid. The
// wheel contact segments use these same matrices, even after culling.
const basis = new THREE.Matrix4(), neck = new THREE.Matrix4(), tip = new THREE.Matrix4();
const joint = new THREE.Vector3(), end = new THREE.Vector3();
function pose(turn, logOwner, place) {
  const { frame: f, parts, log, x, z, g, yaw } = this;
  basis.makeRotationY(yaw).setPosition(x, g, z);
  if (turn) basis.premultiply(turn);
  place(parts[0], parts[1], basis);
  const t = log ? Math.min(1, this.angle / this.rest) : 0;
  const bend = Math.atan2(f.z, f.y - f.h) * t * t * (3 - 2 * t);
  joint.set(0, f.h, 0).applyMatrix4(basis);
  neck.makeRotationX(-bend).premultiply(basis).setPosition(joint);
  place(parts[2], parts[3], neck);
  end.set(0, f.y - f.h, f.z).applyMatrix4(neck);
  tip.copy(basis).setPosition(end);
  place(parts[4], parts[5], tip);
  if (!log) return;
  const [link, cross, a, b] = log.bars;
  link.points[0].copy(joint);
  link.points[1].copy(end);
  for (let i = 0; i < 2; i++) {
    const s = i ? 1 : -1;
    cross.points[i].set(s * f.w, 0, 0).applyMatrix4(tip);
    if (this.kind === 'hoop') {
      a.points[i].set(s * f.w, -.51, 0).applyMatrix4(tip);
      b.points[i].set(s * f.w, .51, 0).applyMatrix4(tip);
    } else {
      const bar = i ? b : a;
      bar.points[0].copy(cross.points[i]);
      bar.points[1].set(s * f.w, f.up, 0).applyMatrix4(tip);
    }
  }
  if (this.bounced || this.landed) {
    for (const bar of log.bars) { bar.clear = true; bar.slide = 1; }
  }
}

// The stadium wall can catch a crossbar. A backboard resting on its
// rim is also too high to roll over. Keep only the raised stretches
// solid, including the two separate uprights. The tyres can still
// travel between them or over the lower sections of the post.
export function raisedBars(item) {
  const { log, surface } = item;
  const boxes = [];
  for (const span of [log, ...log.bars]) {
    for (let i = 1; i < span.points.length; i++) {
      const a = span.points[i - 1], b = span.points[i];
      const dx = b.x - a.x, dz = b.z - a.z, dy = b.y - a.y;
      const d = Math.hypot(dx, dz);
      if (d < .001) continue;
      const cs = dz / d, sn = dx / d, n = Math.ceil(d / .12);
      let start = -1;
      for (let j = 0; j <= n; j++) {
        const t = (j + .5) / n;
        const r = a.r + (b.r - a.r) * t;
        // A thick pad sitting on grass can still compress under a tyre.
        const raised = j < n && a.y + dy * t - surface(a.x + dx * t, a.z + dz * t) >
          Math.max(.37 - r, r + .05);
        if (raised && start < 0) start = j;
        if (raised || start < 0) continue;
        const m = (start + j) / (2 * n);
        const cx = a.x + dx * m, cz = a.z + dz * m;
        const hx = a.r + (b.r - a.r) * m, hz = d * (j - start) / (2 * n) + hx;
        const ex = Math.abs(cs) * hx + Math.abs(sn) * hz, ez = Math.abs(sn) * hx + Math.abs(cs) * hz;
        const y0 = a.y + dy * start / n, y1 = a.y + dy * j / n;
        boxes.push({ minX: cx - ex, maxX: cx + ex, minZ: cz - ez, maxZ: cz + ez,
          minY: Math.min(y0, y1) - hx, maxY: Math.max(y0, y1) + hx,
          thin: true, obb: { cx, cz, cs, sn, hx, hz } });
        start = -1;
      }
    }
  }
  return boxes;
}

function set(mesh, i, matrix) { mesh.setMatrixAt(i, matrix); }

export function buildPosts(group, profile, sites, floor) {
  if (!sites.length) return [];
  const f = frames[profile], hoop = profile === 'basketball';
  const material = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: .48, metalness: .15 });
  const prefix = hoop ? 'Basketball' : 'Goalpost';
  const [base, arm, top] = frameGeometry(f, hoop).map((geo, i) =>
    equipmentBatch(group, prefix + ['Base', 'Neck', 'Frame'][i], geo, material, sites.length));
  return sites.map(({ x, z, yaw, lift }, i) => {
    const surface = floor || ((x, z) => groundHeight(x, z) + lift);
    const item = { x, z, yaw, surface, g: surface(x, z), kind: hoop ? 'hoop' : 'goalpost',
      height: f.y + f.up, r: f.r, trunk: f.r, frame: f, fall, pose, parts: [base, i, arm, i, top, i] };
    item.pose(null, null, set);
    return item;
  });
}
