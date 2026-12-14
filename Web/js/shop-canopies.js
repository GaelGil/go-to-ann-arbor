import * as THREE from 'three/webgpu';
import { attribute, color, smoothstep } from 'three/tsl';
import { cityUniforms } from './tsl-materials.js';
import { CANOPY } from './shop-types.js';

// Lamp: the canopies of the shopping centres and strip malls: a flat roof out over the walk along each run of
// shopfronts that faces the parking lot (shop-types.js `shopCanopies`, one run per stretch of shop bays on a lot front),
// cantilevered off the wall, its fascia a painted band the shops' signs hang on (shop-signs.js) and its soffit lit
// by a row of downlights, pale by day and bright from dusk. One mesh in each 1 km square of the town (the lights in it
// too, by a `glow` attribute), so far squares are culled like the buildings' own.

// fascia paints: the centres' cream, tan, stone and pale gray, light so the signs' dark boards read on them
const FASCIAS = [0xe4dccb, 0xc9b48f, 0xd8d2c4, 0xb9b3a6, 0xcfc6b0, 0xa9a397];
const SOFFIT = new THREE.Color(0xe9e6de), LAMP = new THREE.Color(0xf4f2ec);

function buildShopCanopies(runs) {
  const group = new THREE.Group();
  group.name = 'ShopCanopies';
  if (!runs.length) return group;
  const cells = new Map();
  const cellOf = (x, z) => {
    const k = Math.floor(x / 1000) + ',' + Math.floor(z / 1000);
    if (!cells.has(k)) cells.set(k, { pos: [], nrm: [], col: [], glow: [] });
    return cells.get(k);
  };
  const tmp = new THREE.Color();
  let lights = 0;
  for (const r of runs) {
    const c = cellOf(r.x, r.z);
    const g = r.ground;
    const fascia = tmp.setHex(FASCIAS[Math.abs(Math.floor(r.x * 0.37 + r.z * 0.71)) % FASCIAS.length]).clone();
    // a corner of the box: along the wall s, out from it o, height y over the ground
    const P = (s, o, y) => [r.x + r.ux * s + r.nx * o, g + y, r.z + r.uz * s + r.nz * o];
    const quad = (out, n, col, a, b, cc, d, glow = 0) => {
      for (const p of [a, b, cc, a, cc, d]) { out.pos.push(...p); out.nrm.push(...n); out.col.push(col.r, col.g, col.b); out.glow.push(glow); }
    };
    const L = r.length, O = CANOPY.out, y0 = CANOPY.soffit, y1 = CANOPY.top;
    // (its ends tucked 0.15 m in from the run's, so two runs on one wall don't meet edge to edge)
    const s0 = 0.15, s1 = L - 0.15;
    const n = [r.nx, 0, r.nz], u = [r.ux, 0, r.uz];
    // fascia, facing out
    quad(c, n, fascia, P(s1, O, y0), P(s0, O, y0), P(s0, O, y1), P(s1, O, y1));
    // a darker reveal under the fascia's lip, and the soffit
    quad(c, [0, -1, 0], SOFFIT, P(s0, 0, y0), P(s0, O, y0), P(s1, O, y0), P(s1, 0, y0));
    // the top, sloping back a little to the wall (where a low building's roof is lower, the box's back shows above it)
    quad(c, [0, 1, 0], tmp.setRGB(0.42, 0.42, 0.41).clone(), P(s0, O, y1), P(s0, 0, y1 - 0.08), P(s1, 0, y1 - 0.08), P(s1, O, y1));
    quad(c, [-r.nx, 0, -r.nz], fascia, P(s0, 0, y0), P(s1, 0, y0), P(s1, 0, y1 - 0.08), P(s0, 0, y1 - 0.08));
    // its two ends
    quad(c, [-u[0], 0, -u[2]], fascia, P(s0, O, y0), P(s0, 0, y0), P(s0, 0, y1 - 0.08), P(s0, O, y1));
    quad(c, u, fascia, P(s1, 0, y0), P(s1, O, y0), P(s1, O, y1), P(s1, 0, y1 - 0.08));
    // downlights under it, one every 3.75 m (two to a bay), 1.4 m out
    const count = Math.max(1, Math.round((s1 - s0) / 3.75));
    for (let k = 0; k < count; k++) {
      const s = s0 + ((k + 0.5) / count) * (s1 - s0), h = 0.2, yl = y0 - 0.01;
      quad(c, [0, -1, 0], LAMP, P(s - h, 1.4 - h, yl), P(s - h, 1.4 + h, yl), P(s + h, 1.4 + h, yl), P(s + h, 1.4 - h, yl), 1);
      lights++;
    }
  }
  const body = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.7, side: THREE.DoubleSide });
  // (the downlights: pale by day, a warm white from dusk)
  body.emissiveNode = color(0xfff1d8).mul(attribute('glow', 'float')).mul(smoothstep(0.35, 1.3, cityUniforms.uInteriorGlow).mul(2.6).add(0.06));
  let first = null;
  for (const c of cells.values()) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(c.pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(c.nrm, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(c.col, 3));
    geo.setAttribute('glow', new THREE.Float32BufferAttribute(c.glow, 1));
    geo.computeBoundingSphere();
    const m = new THREE.Mesh(geo, body);
    m.name = 'ShopCanopy';
    m.castShadow = m.receiveShadow = true;
    m.userData.cullDistance = 1200;
    if (first) m.userData.sharesPipelineWith = first; else first = m;
    group.add(m);
  }
  console.info(`[shop canopies] ${runs.length} canopies over the shopping centres' and strip malls' shopfronts, ${lights} downlights, ${cells.size} squares`);
  return group;
}

export { buildShopCanopies };
