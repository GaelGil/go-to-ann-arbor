import * as THREE from 'three/webgpu';
import {
  attribute, cameraPosition, color, dot, float, mix, normalWorld, normalWorldGeometry,
  normalize, positionGeometry, positionWorld, reflect, smoothstep, texture, uv, vec2, vec3
} from 'three/tsl';
import { cityUniforms as u } from './tsl-materials.js';
import { TIER } from './device-tier.js';
import { localReflections, streetRadiance } from './street-reflections.js';
import { gravel, dropletTile } from './surface-tile.js';
import { shelterModel, K } from './shelter-model.js';
import { SEAT_X, SEAT_Z } from './transit-shelter.js';
import { banner, shelterDisplay, times } from './shelter-display.js';
import { poster, travelPrints } from './transit-prints.js';

function enamel(display, prints, fine) {
  const m = new THREE.MeshStandardNodeMaterial();
  const p = positionGeometry, f = attribute('finish', 'vec4');
  const k = f.b.mul(255).round(), is = id => float(k.equal(id));
  const offsets = attribute('shelterTile', 'vec4');
  const signs = texture(display, uv().add(offsets.xy)).rgb;
  const art = texture(prints, uv().add(offsets.zw)).rgb;
  const roof = is(K.ROOF), pad = is(K.PAD), wood = is(K.WOOD), poster = is(K.POSTER);
  const board = is(K.DISPLAY), title = is(K.SASH);
  const up = normalWorldGeometry.y.max(0), night = smoothstep(.37, 1.29, u.uInteriorGlow);
  const wet = u.uRoadWetness.mul(roof.mul(.91).add(pad.mul(.22)));
  const snow = u.uSnow.mul(smoothstep(.42, .83, up)).mul(roof);
  let tint = mix(attribute('color', 'vec3'), signs, board.add(title));
  tint = mix(tint, art, poster);
  let grit = float(0);
  if (fine) {
    const stone = texture(gravel(), p.xz.add(p.y.mul(vec2(.61, .8))).mul(1.3));
    grit = stone.r.sub(.5);
    const grain = texture(gravel(), vec2(p.x.mul(.305), p.z.add(p.y).mul(5.9)));
    tint = tint.mul(grain.b.sub(.5).mul(wood.mul(.56)).add(1)).mul(grit.mul(pad.mul(.52).add(.049)).add(1));
  }
  // Ambient shade under the bench and along the sheet edges.
  const under = smoothstep(.91, 1.19, p.x.sub(SEAT_X).abs()).oneMinus()
    .mul(smoothstep(.22, .56, p.z.sub(SEAT_Z).abs()).oneMinus());
  const edge = smoothstep(1.42, 1.8, p.x.abs()).max(smoothstep(-.37, -.68, p.z));
  const ambient = under.mul(.49).max(edge.mul(.23)).mul(pad)
    .max(smoothstep(.18, .001, p.y).mul(pad.oneMinus()).mul(.32));
  const exterior = tint.mul(ambient.oneMinus()).mul(wet.mul(-.21).add(1));
  m.colorNode = mix(exterior, color(0xd3dfe7).mul(grit.mul(.16).add(1)), snow);
  m.roughnessNode = mix(f.r.sub(wet.mul(.22)), float(.91), snow);
  m.metalnessNode = f.g.mul(snow.oneMinus());
  const pool = smoothstep(1.91, 1.25, p.x.abs()).mul(smoothstep(.96, .4, p.z.abs()));
  const light = is(K.LIGHT).mul(3.5).add(poster.mul(.73)).add(title.mul(.41))
    .add(pool.mul(pad.mul(.16).add(wood.mul(.29))));
  m.emissiveNode = tint.mul(night.mul(light).add(poster.mul(.081)).add(title.mul(.073)).add(board.mul(.96)));
  m.addEventListener('dispose', () => { display.dispose(); prints.dispose(); });
  return m;
}

function screens(fine) {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
  m.forceSinglePass = true;
  const p = positionGeometry, n = normalize(normalWorld);
  const v = normalize(cameraPosition.sub(positionWorld)), r = reflect(v.negate(), n);
  const fresnel = dot(v, n).abs().clamp().oneMinus().pow(3.45);
  const night = smoothstep(.46, 1.28, u.uInteriorGlow);
  const base = mix(color(0x2e5261), color(0x112938), night);
  const reflected = localReflections ? streetRadiance(u, positionWorld, r, p.y)
    : mix(base, u.uSkyHorizonColor, smoothstep(-.1, .63, r.y));
  const along = p.x.add(p.z), h = p.y.sub(1.158).abs();
  // Etched safety bands across the transparent panels. Soften their
  // subpixel detail as the shelter leaves walking distance.
  const pixel = p.y.fwidth().max(.001);
  const stripe = d => smoothstep(.003, pixel.add(.007), d).oneMinus().mul(float(.013).div(pixel).min(1));
  const lines = stripe(h.sub(.061).abs());
  const dots = smoothstep(.012, .024, h).oneMinus()
    .mul(smoothstep(.17, .25, along.mul(9).fract().sub(.5).abs()).oneMinus())
    .mul(smoothstep(.08, .02, pixel));
  const band = lines.max(dots);
  const rain = fine ? texture(dropletTile(), vec2(along, p.y).mul(2.36)).r.mul(u.uWindscreen.x) : float(0);
  m.colorNode = mix(mix(base, reflected, fresnel.mul(.19).add(.7)), color(0xd6edea).mul(night.mul(-.62).add(.79)),
    band.max(rain.mul(.54)));
  m.opacityNode = fresnel.mul(.5).add(.24).add(band.mul(.47)).add(rain.mul(.4)).clamp();
  return m;
}

// Two draws shared across all the nearby stops. The traffic system
// already maintains a split-screen-aware list of views twice a second.
export function shelterDraw(group, sites) {
  if (!sites.length) return null;
  const fine = TIER.name === 'full', display = shelterDisplay();
  const model = shelterModel({ times, poster, banner }, fine);
  const tiles = new THREE.InstancedBufferAttribute(new Float32Array(sites.length * 4), 4);
  model.fixtures.setAttribute('shelterTile', tiles);
  const body = new THREE.InstancedMesh(model.fixtures, enamel(display.map, travelPrints(), fine), sites.length);
  const glass = new THREE.InstancedMesh(model.glass, screens(fine), sites.length);
  body.name = 'TransitShelters';
  glass.name = 'TransitGlass';
  body.castShadow = body.receiveShadow = true;
  body.visible = glass.visible = false;
  body.count = glass.count = 0;
  group.add(body, glass);
  for (const q of sites) q.matrix = new THREE.Matrix4().makeRotationY(q.yaw).setPosition(q.x, q.y, q.z);
  const active = [];
  return (points, reach) => {
    active.length = 0;
    for (const q of sites) {
      let d2 = Infinity;
      for (const pt of points) d2 = Math.min(d2, (pt.x - q.x) ** 2 + (pt.z - q.z) ** 2);
      if (d2 < reach * reach) { q.d2 = d2; active.push(q); }
    }
    body.visible = glass.visible = active.length > 0;
    body.count = glass.count = active.length;
    if (!body.visible) return;
    active.sort((a, b) => a.d2 - b.d2);
    display.update(active, Date.now());
    for (let i = 0; i < active.length; i++) {
      body.setMatrixAt(i, active[i].matrix);
      glass.setMatrixAt(active.length - 1 - i, active[i].matrix);
      display.offset(active[i], tiles, i);
    }
    body.computeBoundingSphere();
    glass.computeBoundingSphere();
    tiles.needsUpdate = body.instanceMatrix.needsUpdate = glass.instanceMatrix.needsUpdate = true;
  };
}
