// A stopped player's front door. The paint, badges and weather shader
// use local vertex coordinates, so turn the finished panel at its hinge.
// No new materials, vertex work or separate draws while the car is closed.
import * as THREE from 'three/webgpu';
import { CAR_PARTS } from './cars.js';
import { metalwork } from './metalwork.js';

export function doorLayout(cockpit, side) {
  const { spec, shape } = cockpit.panels;
  const front = Math.min(spec.doors[0], spec.cabin.cowl - .033);
  const back = Math.max(spec.doors[1] + .012, spec.cabin.deck + .03);
  const x = side * (shape.body(front).W - .031);
  const base = Math.max(cockpit.layout.floor + .015, shape.body((front + back) * .5).ySill + .058);
  return { side, x, front, back, base, width: front - back, mirror: spec.cabin.cowl - .17 < front + .012 };
}

// Cut the original triangles at the jambs, sill and roof. Keep the
// interpolated normals, paint coordinates, glass and upholstery exactly
// coincident. Only the cut edges need any new vertices.
function split(mesh, kind, shape, door) {
  const g = mesh.geometry, { position: p, partId } = g.attributes;
  const { side, back, front, base, mirror } = door;
  const liner = g.userData.doors?.[side];
  const fixed = [], leaf = [], cuts = [];
  const d = [], mask = new Uint8Array(p.count);
  const heights = new Map();
  function classify(i) {
    if (d[i]) return;
    const y = p.getY(i), z = p.getZ(i);
    let top = heights.get(z);
    if (top == null) { top = shape.cabin(z).railY - .016; heights.set(z, top); }
    const plane = d[i] = [side * p.getX(i) - .36, z - back, front - z, y - base, top - y];
    for (let k = 0; k < 5; ++k) if (plane[k] < 0) mask[i] |= 1 << k;
  }
  function fan(indices, poly) {
    for (let k = 2; k < poly.length; k++) indices.push(poly[0], poly[k - 1], poly[k]);
  }
  function cut(poly, k) {
    const inside = [], outside = [];
    let a = poly[poly.length - 1];
    for (const b of poly) {
      const u = d[a][k], v = d[b][k];
      if (u * v < 0) {
        const t = u / (u - v), i = p.count + cuts.length;
        cuts.push({ a, b, t });
        d[i] = d[a].map((n, j) => n + t * (d[b][j] - n));
        inside.push(i); outside.push(i);
      }
      if (v >= 0) inside.push(b);
      if (v <= 0) outside.push(b);
      a = b;
    }
    fan(fixed, outside);
    return inside;
  }

  const ix = g.index.array;
  for (let j = 0; j < ix.length; j += 3) {
    const a = ix[j], b = ix[j+1], c = ix[j+2];
    if (liner) {
      if (a < liner.start || a >= liner.end) { fixed.push(a, b, c); continue; }
      if (a >= liner.handle) { leaf.push(a, b, c); continue; }
    } else if (kind === 'mirrors') {
      (mirror && side * p.getX(a) > .45 ? leaf : fixed).push(a, b, c);
      continue;
    } else {
      const id = partId.getX(a);
      if (id === CAR_PARTS.MIRROR || (id === CAR_PARTS.TRIM && p.getY(a) > base + .32 && Math.abs(p.getZ(a) - (shape.spec.cabin.cowl - .17)) < .05)) {
        (mirror && side * p.getX(a) > .52 ? leaf : fixed).push(a, b, c);
        continue;
      }
      if (id !== CAR_PARTS.BODY && id !== CAR_PARTS.WINDOW && id !== CAR_PARTS.HARDWARE) {
        fixed.push(a, b, c); continue;
      }
    }
    if (Math.max(side * p.getX(a), side * p.getX(b), side * p.getX(c)) < .36 ||
        Math.min(p.getZ(a), p.getZ(b), p.getZ(c)) > front || Math.max(p.getZ(a), p.getZ(b), p.getZ(c)) < back) {
      fixed.push(a, b, c); continue;
    }
    classify(a); classify(b); classify(c);
    if (mask[a] & mask[b] & mask[c]) { fixed.push(a, b, c); continue; }
    const edges = mask[a] | mask[b] | mask[c];
    if (!edges) { leaf.push(a, b, c); continue; }
    let poly = [a, b, c];
    for (let k = 0; k < 5 && poly.length > 2; k++) if (edges & (1 << k)) poly = cut(poly, k);
    fan(leaf, poly);
  }
  if (!leaf.length) return null;
  const rest = new THREE.BufferGeometry(), panel = new THREE.BufferGeometry();
  for (const [name, attr] of Object.entries(g.attributes)) {
    const n = attr.itemSize, data = new attr.array.constructor((p.count + cuts.length) * n);
    data.set(attr.array);
    let i = attr.array.length;
    for (const { a, b, t } of cuts) for (let k = 0; k < n; k++) {
      const u = data[a*n+k];
      data[i++] = u + t * (data[b*n+k] - u);
    }
    const vertices = new THREE.BufferAttribute(data, n, attr.normalized);
    rest.setAttribute(name, vertices);
    panel.setAttribute(name, vertices);
  }
  rest.setIndex(fixed); panel.setIndex(leaf);
  return { rest, panel };
}

// Return the painted outer skin to the liner with a dark folded edge,
// rubber seal, latch and a scuff plate on the threshold.
function reveals(shape, door) {
  const { side, front, back, base, width } = door;
  const moving = metalwork(), jamb = metalwork();
  const seal = 0x17181b, graphite = 0x35363a, nickel = 0x93959b;
  const rubber = { rough: .85, metal: 0 }, brushed = { rough: .37, metal: .63 };
  function row(z) {
    const c = shape.cabin(z), body = shape.body(z);
    const y = c.beltY - .012;
    return [[side * (c.beltX - .087), base, z], [side * (c.beltX - .111), y - .32, z],
      [side * (c.beltX - .074), y - .075, z], [side * (c.beltX - .047), y, z],
      [side * body.xE, y, z], [side * (body.W - .017), y - .156, z],
      [side * (body.W - .021), base + .134, z], [side * (body.xB + .046), base, z]];
  }
  for (const z of [front, back]) {
    const r = row(z);
    moving.cap(r, graphite, rubber);
    jamb.cap(r, seal, rubber, true);
    jamb.rod(r[0], r[2], .016, seal, rubber, 7);
    jamb.rod(r[2], r[3], .013, seal, rubber, 7);
  }
  const rows = Array.from({ length: 7 }, (_, i) => row(back + i * width / 6));
  jamb.skin(rows.map(r => [r[7], r[0]]), graphite, rubber, false);
  moving.skin(rows.map(r => [r[0], r[7]]), seal, rubber, false);
  const z = (front + back) * .5;
  jamb.box(.056, .008, width * .67, side * (shape.cabin(z).beltX - .031), base + .004, z, nickel, brushed);
  const y = shape.cabin(back).beltY - .16;
  moving.box(.082, .09, .012, side * (shape.cabin(back).beltX - .021), y, back, nickel, brushed);
  moving.box(.061, .031, .019, side * (shape.cabin(back).beltX - .021), y, back - .003, seal, rubber);
  return { edge: moving.geometry(), frame: jamb.geometry() };
}

export function openDoor(cockpit, door) {
  const { panels } = cockpit;
  const saved = panels[door.side];
  if (saved) return saved;
  const parts = new THREE.Group(), hinge = new THREE.Group(), moving = new THREE.Group();
  parts.name = 'Doorway';
  hinge.name = 'Front door';
  parts.visible = false;
  panels.shell.parent.add(parts);
  parts.add(hinge);
  hinge.position.set(door.x, 0, door.front);
  moving.position.copy(hinge.position).negate();
  hinge.add(moving);
  const sources = [];
  const add = (parent, g, original) => {
    const m = new THREE.Mesh(g, original.material);
    m.name = original.name || 'Shell';
    m.castShadow = original.castShadow;
    m.receiveShadow = original.receiveShadow;
    g.userData.carOwned = true;
    parent.add(m);
  };
  for (const kind of ['shell', 'windows', 'cabin', 'mirrors']) {
    const mesh = panels[kind], cut = split(mesh, kind, panels.shape, door);
    if (!cut) continue;
    add(parts, cut.rest, mesh);
    add(moving, cut.panel, mesh);
    sources.push(mesh);
  }
  const { frame, edge } = reveals(panels.shape, door);
  add(parts, frame, panels.cabin);
  add(moving, edge, panels.cabin);
  return panels[door.side] = angle => {
    parts.visible = angle > 0;
    for (const mesh of sources) mesh.visible = !parts.visible;
    hinge.rotation.y = -door.side * angle;
  };
}
