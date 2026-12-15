import * as THREE from 'three/webgpu';
import {
  attribute, cameraPosition, color, float, mix, normalWorldGeometry, positionWorld, smoothstep, step, texture, vec2
} from 'three/tsl';
import { bumpNormal, gravel } from './surface-tile.js';
import { X, Y, Z, C, S, entrance, rear, front } from './depot-site.js';

export const brick = { kind: 1, rough: .92, metal: 0 };
export const paving = { kind: 2, rough: .83, metal: 0 };
export const tile = { kind: 3, rough: .34, metal: .04 };
export const roofing = { kind: 4, rough: .44, metal: .26 };
export const tactile = { kind: 5, rough: .68, metal: .05 };
export const lamp = { kind: 6, rough: .24, metal: 0 };
export const enamel = { kind: 7, rough: .32, metal: .08 };
export const paperSign = { kind: 10, rough: .51, metal: .02 };
export const ceiling = { kind: 8, rough: .8, metal: 0 };
export const wood = { kind: 9, rough: .54, metal: 0 };
export const zinc = { rough: .33, metal: .56 };
export const fabric = { rough: .78, metal: 0 };

// Material dimensions in metres. Fade the face of each joint as it
// narrows below a pixel so sitting down and passing at speed both work.
function joint(q, width) {
  const pixel = q.fwidth().clamp(.0002, .25);
  return smoothstep(width, float(width).add(pixel), q.add(.5).fract().sub(.5).abs()).oneMinus()
    .mul(float(width).div(pixel).min(1));
}

// Bake the footprints of seat legs, walls and luggage into one 8-bit
// shadow texture. The room lights can then fall off right at their
// bases, including on tiers without screen-space ambient occlusion.
export function depotShadows() {
  const w = 1024, h = 256;
  const data = new Uint8Array(w * h);
  const map = new THREE.DataTexture(data, w, h, THREE.RedFormat);
  map.name = 'Station contact shadows';
  map.magFilter = map.minFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  function stamp(x, z, a, b, opacity = .5, radius = .36) {
    const cx = w / 2 + x * 8, cy = z * 8;
    const rx = (a * .5 + radius) * 8, ry = (b * .5 + radius) * 8;
    for (let y = Math.max(0, Math.floor(cy - ry)); y < Math.min(h, cy + ry); y++)
      for (let i = Math.max(0, Math.floor(cx - rx)); i < Math.min(w, cx + rx); i++) {
        const dx = Math.max(0, Math.abs(i + .5 - cx) * .125 - a * .5);
        const dz = Math.max(0, Math.abs(y + .5 - cy) * .125 - b * .5);
        const t = Math.min(1, (dx * dx + dz * dz) / (radius * radius));
        const k = y * w + i;
        data[k] = Math.min(220, data[k] + (255 - data[k]) * opacity * (1 - t) ** 3);
      }
  }
  return { map, stamp };
}

export function depotMaterial(atlas, city, shadows) {
  const m = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide });
  const f = attribute('finish', 'vec4'), kind = f.z.mul(255).round();
  const is = id => float(kind.equal(id));
  const dx = positionWorld.x.sub(X), dz = positionWorld.z.sub(Z);
  const x = dx.mul(C).add(dz.mul(S)), z = dz.mul(C).sub(dx.mul(S)), y = positionWorld.y.sub(Y);
  const up = normalWorldGeometry.y.abs();
  const plane = vec2(x.add(z.mul(up.oneMinus())), mix(y, z, up));
  const stone = texture(gravel(), plane.mul(.76)), grain = stone.b.sub(.5);
  const dust = texture(gravel(), plane.mul(.129)).g.sub(.5);
  const dye = texture(atlas);
  const paper = mix(attribute('color', 'vec3'), dye.rgb, dye.a);
  const course = y.div(.091), unit = x.add(z).div(.222).add(course.floor().mul(.5));
  const mortar = joint(course, .049).max(joint(unit, .022)).mul(is(1));
  const fired = texture(gravel(), vec2(unit.floor(), course.floor()).mul(1 / 256)).b.sub(.5)
    .mul(smoothstep(.3, 1.2, course.fwidth()).oneMinus()).mul(is(1));
  const seam = joint(x.div(2.8), .0027).max(joint(z.sub(1.84).div(2.15), .0031)).mul(is(2))
    .add(joint(x.div(.578), .0035).max(joint(z.div(.578), .0035)).mul(is(3)))
    .add(joint(x.div(.6), .01).max(joint(z.div(.6), .01)).mul(is(8)));
  const spot = plane.div(.051), studs = smoothstep(.14, .256, spot.fract().sub(.5).length()).oneMinus()
    .mul(smoothstep(.16, .68, spot.fwidth().length()).oneMinus()).mul(is(5));
  const ridge = joint(x.div(.46), .028).mul(is(4)).mul(smoothstep(.75, .96, up));
  const timber = texture(gravel(), vec2(x.add(z).mul(.18), y.mul(3.5).add(z.mul(up).mul(2.2)))).g.sub(.5).mul(is(9));
  const coarse = is(1).add(is(2)).add(is(3).mul(.5));
  const base = mix(paper, color(0xb6995a), is(11).mul(city.uLawnDormant).mul(.83));
  const body = mix(base, color(0x998675), mortar.mul(.82))
    .mul(float(1).add(grain.mul(coarse.mul(.38).add(.056))).add(dust.mul(coarse.mul(.47).add(.1)))
      .add(fired.mul(.68)).add(timber.mul(.57)).sub(seam.mul(.62)).add(studs.mul(.42)).sub(ridge.mul(.36)));
  const hall = step(x.sub(entrance).abs(), 12.465).mul(step(rear, z)).mul(step(z, front)).mul(step(y, 3.985));
  const cover = step(x.add(12).abs(), 46).mul(step(2.21, z)).mul(step(z, 7.6)).mul(step(y, 3.34));
  const outside = hall.max(cover).oneMinus();
  const wet = city.uRoadWetness.mul(outside).mul(up);
  const night = smoothstep(.41, 1.27, city.uInteriorGlow);
  // Pools under the pairs of ceiling lamps and the platform's pendants.
  // Kept in this pass so the fixtures need no extra shadow maps.
  const distance = (a, period) => a.div(period).add(.5).fract().sub(.5).mul(period);
  const reading = distance(x.sub(entrance), 4.65).pow2().add(distance(z.sub(16.4), 4.18).pow2());
  const overhead = distance(x, 6).pow2().add(z.sub(4).pow2());
  const room = smoothstep(.2, 9, reading).oneMinus().mul(.23).add(.321).mul(hall);
  const platform = smoothstep(.02, 11, overhead).oneMinus().mul(.44).add(.052).mul(cover);
  const bounced = room.add(platform).mul(night.mul(.6).add(.194));
  const contact = texture(shadows, vec2(x.mul(1 / 128).add(.5), z.mul(1 / 32))).r
    .mul(smoothstep(.035, .68, y.abs()).oneMinus()).mul(smoothstep(63, 64, x.abs()).oneMinus());
  const floor = is(3).mul(smoothstep(.015, .038, y.abs()).oneMinus()).mul(up);
  const under = body.mul(contact.mul(.889).oneMinus());
  // The ceiling lights reflected in the honed tile. Intersect the
  // reflected eye ray with the baffle plane, broaden to a soft lobe
  // and clip at the clerestory instead of repeating beyond the hall.
  const eye = positionWorld.sub(cameraPosition);
  const t = float(3.804).div(eye.y.negate().max(.25));
  const u = x.add(eye.x.mul(C).add(eye.z.mul(S)).mul(t)).sub(entrance);
  const v = z.add(eye.z.mul(C).sub(eye.x.mul(S)).mul(t)).sub(16.4);
  const rod = smoothstep(.57, 1.68, distance(u, 4.65).abs()).oneMinus()
    .mul(smoothstep(.07, .937, distance(v, 4.18).abs()).oneMinus());
  const gloss = rod.mul(smoothstep(10.1, 11.55, u.abs()).oneMinus()).mul(smoothstep(8.26, 9.3, v.abs()).oneMinus())
    .mul(night.mul(.11).add(.077)).mul(floor).mul(contact.oneMinus());
  m.colorNode = under.mul(wet.mul(.26).oneMinus());
  m.metalnessNode = f.y;
  m.roughnessNode = f.x.add(grain.mul(.09)).sub(wet.mul(.27)).clamp(.1, 1);
  m.normalNode = bumpNormal(grain.mul(.00085).mul(coarse).sub(mortar.mul(.0046))
    .sub(seam.mul(.0037)).add(studs.mul(.0051)).add(ridge.mul(.014)).add(timber.mul(.00085)));
  m.emissiveNode = under.mul(color(0xffe4ba)).mul(bounced)
    .add(color(0xffe6bd).mul(gloss))
    .add(paper.mul(is(6)).mul(night.mul(2.54).add(1.5)))
    .add(paper.mul(is(7)).mul(night.mul(.496).add(.162)))
    .add(paper.mul(is(10)).mul(night.mul(.131).add(.063)));
  m.userData.snow = outside.mul(is(2).mul(.38).add(is(4)).add(is(5).mul(.12)).add(is(12)).add(is(11).mul(.33)));
  return m;
}
