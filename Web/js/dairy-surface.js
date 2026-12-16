// The Dairy is lit by its own fluorescent panels. Keep glass separate
// from the opaque batch and share both materials across repeat visits.
import * as THREE from 'three/webgpu';
import {
  attribute, cameraPosition, float, mix, normalWorld, positionLocal, positionWorld,
  smoothstep, step, texture, vec2, vec3, vertexColor
} from 'three/tsl';
import { metalwork } from './metalwork.js';
import { dairyArt } from './dairy-art.js';
import { CEILING } from './dairy-layout.js';

export const enamel = { metal: 0 };
export const chrome = { metal: .88 };
export const bright = { metal: 0, shine: .085 };
export const light = { metal: 0, shine: 1 };
export const silvered = { metal: 1 };
export const pane = { metal: 0 };

let shared;
function materials(open) {
  const art = dairyArt();
  const mode = attribute('finish', 'vec4');
  const eye = cameraPosition.sub(positionWorld).normalize();
  const p = positionLocal, n = normalWorld;
  const ray = eye.negate().reflect(n);
  const solid = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  const texel = texture(art.map);
  const albedo = texel.rgb.mul(vertexColor().rgb).mul(mix(float(1), texel.a, open));
  const power = mix(vec3(.33, .38, .51), vec3(1), open);
  // Diffuse room bounce, darker down at the kick plates. A soft broad
  // highlight on turned steel shifts with the player's eye.
  const bounce = smoothstep(-.2, 1.43, p.y).mul(.32).add(.58);
  // The overhead lights are spaced at three ceiling bays. Let each
  // pool fade naturally before the next, most noticeably on cabinets.
  const falloff = p.z.sub(1.88).mul(1.717).cos().mul(.09).add(.94);
  const fill = n.dot(vec3(.16, .48, -.09)).add(.82).max(.35).mul(falloff);
  const satin = ray.y.mul(13).sin().mul(.09).add(ray.y.mul(4).cos().mul(.14)).add(.23)
    .add(smoothstep(.25, .7, ray.y).mul(.32)).add(eye.dot(n).abs().oneMinus().pow(3).mul(.36));
  const lit = mix(fill.mul(bounce), satin, mode.y).add(mode.w.mul(2.4));
  solid.colorNode = albedo.mul(lit).mul(power);

  // Intersect the reflected ray with the opposite wall or ceiling.
  // The menu's type stays put on the silver, the light panels travel
  // behind it. No extra camera, render target or per-frame updates.
  const glass = new THREE.MeshBasicNodeMaterial({ transparent: true, side: THREE.DoubleSide, depthWrite: false });
  glass.forceSinglePass = true;
  const sample = (r, uv) => texture(art.map, vec2(r[0], r[1]).add(uv.clamp(.003, .997).mul(vec2(r[2], r[3]))));
  const wallT = float(10.48).sub(p.x).max(0).div(ray.x.max(.001));
  const topT = float(CEILING).sub(p.y).max(0).div(ray.y.max(.001));
  const hit = p.add(ray.mul(wallT.min(topT)));
  const wall = sample(art.east, vec2(hit.z.div(17), hit.y.div(CEILING).oneMinus()));
  const top = sample(art.ceiling, vec2(hit.x.div(11), hit.z.div(17)));
  const room = mix(wall.rgb, top.rgb, step(topT, wallT));
  const paint = texture(art.map);
  const mirror = mode.y;
  const edge = eye.dot(n).abs().oneMinus().pow(3);
  const silver = mix(room.mul(.72).add(.035), paint.rgb, paint.a);
  glass.colorNode = mix(room.mul(.92).add(vec3(.09, .118, .14)), silver, mirror).mul(power);
  const glint = smoothstep(.815, .99, room.g).mul(.22);
  glass.opacityNode = mix(edge.mul(.42).add(.105).add(glint), float(1), mirror);
  return { art, solid, glass };
}

export function dairyBatch(group, x, y, z, open) {
  const { art, solid, glass } = shared ??= materials(open);
  const body = metalwork(), windows = metalwork();
  function put(batch, material, name) {
    const geo = batch.geometry();
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, material);
    mesh.name = 'WalkInNearDairy' + name;
    mesh.position.set(x, y, z);
    mesh.renderOrder = material === glass ? 1 : 0;
    group.add(mesh);
    // The city stops automatic world updates after startup. The first
    // frame inside must not depend on a later shader prewarm traversal.
    mesh.updateMatrixWorld(true);
    return mesh;
  }
  const finish = () => {
    const fittings = put(body, solid, 'Fittings');
    put(windows, glass, 'Glass');
    return fittings;
  };

  // Rectangles read left to right when facing the indicated surface.
  function west(x, z, y, w, h, tile, tint = 0xffffff, f = enamel, batch = body) {
    const a = z + w / 2, b = z - w / 2;
    batch.face([x, y, a], [x, y, b], [x, y + h, b], [x, y + h, a], tint, f, tile);
  }
  function south(x, z, y, w, h, tile, tint = 0xffffff, f = enamel, batch = body) {
    const a = x + w / 2, b = x - w / 2;
    batch.face([a, y, z], [b, y, z], [b, y + h, z], [a, y + h, z], tint, f, tile);
  }
  function slab(x0, x1, y0, y1, z0, z1, col, f = enamel) {
    body.box(x1 - x0, y1 - y0, z1 - z0, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, col, f);
  }
  function cylinder(x, y, z, bottom, top, height, col, f = enamel, n = 12) {
    body.rod([x, y, z], [x, y + height, z], bottom, col, f, n, top);
  }
  return { art, body, windows, west, south, slab, cylinder, finish };
}
