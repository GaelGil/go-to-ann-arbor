import { Fn, If, attribute, frontFacing, vec2, vec3, vec4, float, mix, smoothstep, fract, sin, dot, floor, abs, max, clamp, mod, positionWorld, cameraPosition, normalWorldGeometry, materialColor, vertexColor, texture, uniform } from 'three/tsl';
import { log } from '../lamp-game.js';
import { cityUniforms } from './tsl-materials.js';
import { TIER } from './device-tier.js';
import { settleSnow, powderTile } from './snow-surface.js';
import { laneWearAt } from './lane-wear.js';
import { TILE, WIDTH } from './lane-field.js';
import { surveyAt } from './road-map.js';
import { GEO } from './world-geodata.js';
import { ACTIVE_WORLD } from './world-pack.js';

// Lamp: snow lying on Ann Arbor after real snowfall. Open-Meteo's snow depth for the town at this hour (its forecast
// model for today and the last days, its ERA5 archive for a day further back, as Lamp's preview's fixed day is) sets
// how much of the ground is white: a dusting shows in patches, a few centimeters covers lawns, roofs and sidewalks;
// the plowed roads keep only slush and open water none. Snow settles on what faces up, never on walls. Weather data
// by Open-Meteo.com (CC BY 4.0).

const AT = { lat: GEO.frame.lat0, lon: GEO.frame.lon0 };
const SNOW = vec3(0.86, 0.89, 0.93);

// Use the same shader for different amounts of snow on otherwise identical surfaces.
// Cars and banks can also supply a varying amount, evaluated at each point.
const snowShares = new Map();
function snowShare(value) {
  if (typeof value !== 'number') return value;
  if (!snowShares.has(value)) snowShares.set(value, uniform(value));
  return snowShares.get(value);
}

const hash = (p) => fract(sin(dot(p, vec2(127.1, 311.7))).mul(43758.5453));
const vnoise = Fn(([p]) => {
  const i = floor(p), f = fract(p);
  const u = f.mul(f).mul(float(3).sub(f.mul(2)));
  return mix(mix(hash(i), hash(i.add(vec2(1, 0))), u.x), mix(hash(i.add(vec2(0, 1))), hash(i.add(vec2(1, 1))), u.x), u.y);
}, { p: 'vec2', return: 'float' });

// How white this point is: faces up, and inside the patches the cover reaches
const snowAt = Fn(([share]) => {
  const cover = cityUniforms.uSnow.mul(share);
  const up = smoothstep(0.55, 0.85, normalWorldGeometry.y);
  const wp = positionWorld.xz;
  const patch = vnoise(wp.mul(0.12)).mul(0.6).add(vnoise(wp.mul(0.9)).mul(0.4));
  const edge = float(1).sub(cover);
  return smoothstep(edge.sub(0.12), edge.add(0.04), patch).mul(up).mul(smoothstep(0.0, 0.05, cover));
});

// The two sides of four strips along the vehicle, rear to front. Each
// component holds two bytes. Distort the boundaries in body space so
// the broken edges stay on the same panels when the car slides or rolls.
const carSnowAt = Fn(([packed, paint]) => {
  const mask = float(0).toVar();
  // Skip the noise and unpacking on dry days and for moving traffic.
  If(cityUniforms.uSnow.greaterThan(0).and(dot(packed, vec4(1)).greaterThan(0)), () => {
    const p = attribute('position', 'vec3');
    const uv = p.xz.add(paint.rg.mul(17.6));
    const crust = vnoise(uv.mul(2.86)).sub(.5);
    const grain = vnoise(uv.mul(11.2)).sub(.5);
    const warp = crust.mul(.52).add(grain.mul(.21));
    // Interpolation can put a whole-byte value just below its boundary.
    const bytes = floor(packed.mul(65535).add(.5));
    const left = floor(bytes.div(256));
    const right = bytes.sub(left.mul(256));
    const q = mix(left, right, smoothstep(-.4, .4, p.x.add(warp)));
    const z = p.z.add(warp);
    const back = mix(q.x, q.y, smoothstep(-1.56, -.68, z));
    const front = mix(q.z, q.w, smoothstep(.68, 1.56, z));
    const layer = mix(back, front, smoothstep(-.46, .46, z)).div(255).mul(cityUniforms.uSnow);
    const patch = crust.mul(.94).add(grain.mul(.54)).clamp(-.43, .43);
    mask.assign(smoothstep(.4, .56, patch.add(layer)).mul(smoothstep(.55, .85, attribute('normal', 'vec3').y))
      .mul(smoothstep(0, .09, layer)));
  });
  return mask;
});

// One field over the plowed road and its paint. The local map adds
// the actual wheel paths and curbs, including intersections. Further
// away simpler strips follow a brick or concrete road's cross-section.
const SLUSH = vec3(0.56, 0.575, 0.6);
function plowedSlush(frame, street) {
  const cover = cityUniforms.uSnow;
  const wp = positionWorld.xz;
  const far = smoothstep(48, 200, positionWorld.sub(cameraPosition).length());
  const broad = vnoise(wp.mul(0.07)).mul(0.55).add(vnoise(wp.mul(0.31).add(17.3)).mul(0.3)).add(vnoise(wp.mul(1.7).add(5.1)).mul(0.15));
  let lie = float(0.55);
  // where this street's own lanes are worn and its gutters banked, for past the wheel-path map
  let paths = float(.35), gutters = float(0);
  if (frame) {
    const l = abs(frame.x), half = frame.y;
    const gutter = smoothstep(half.sub(1.6), half.sub(0.2), l);
    const middle = float(1).sub(smoothstep(0.2, 0.7, l));
    // wheel paths 0.85 m and 2.55 m into each 3.4 m lane, counted out from the middle, worn clear about 0.7 m wide
    const lane = mod(l, 3.4);
    const track = max(float(1).sub(smoothstep(0.25, 0.55, abs(lane.sub(0.85)))), float(1).sub(smoothstep(0.25, 0.55, abs(lane.sub(2.55)))));
    const shaped = clamp(gutter.mul(0.95).add(middle.mul(0.3)).add(float(1).sub(track).mul(0.24)).sub(track.mul(0.35)), 0, 1);
    lie = mix(lie, shaped, frame.z);
    paths = mix(paths, track, frame.z);
    gutters = gutter.mul(frame.z);
  }
  // The same continuous treatment field feeds the tyres in road-feel.
  // Leave snow at the curb on a salted road and worn tracks on a local.
  const route = (street || surveyAt(wp)).r;
  const packing = max(0, route.negate()).mul(.16);
  const clearing = max(0, route).mul(.15);
  const near = laneWearAt(wp);
  if (near) {
    // The wheel-path map covers 32 to 72 m round the eye and fades out past that, which left the street beyond in
    // unbroken snow, with the tracks flowing in ahead of the car as it went. Carry on there with the wheel paths and
    // gutters each lane's cross-section gives, fading across as the map does (laneWearAt), so the tracks are there
    // all the way down the street.
    const beyond = smoothstep(32, WIDTH / 2 - TILE, wp.sub(cameraPosition.xz).length());
    const lane = vec2(near.x.add(beyond.mul(paths)), near.y.add(beyond.mul(gutters)));
    // Distort both reads in world space. A straight repeat of the larger
    // tile made a 14.5 m checkerboard across every lot seen from the air.
    const bend = texture(powderTile(), vec2(wp.x.add(wp.y.mul(.47)), wp.y.sub(wp.x.mul(.47))).mul(.0054)).rg.sub(.5);
    const powder = texture(powderTile(), wp.mul(.31).add(bend.mul(.73)));
    const iceUV = vec2(wp.x.mul(.32).sub(wp.y), wp.y.mul(.32).add(wp.x)).mul(.063);
    const ice = texture(powderTile(), iceUV.add(bend.mul(.39)));
    const patches = ice.r.mul(0.42).add(ice.g.mul(0.24)).add(powder.r.mul(0.24)).add(powder.g.mul(0.1));
    const flecks = powder.b.sub(0.5);
    const bank = clamp(lie.mul(0.86).add(lane.g.mul(0.68)).sub(lane.r.mul(0.59)), 0, 1);
    const drifts = bend.x.mul(.22).add(bend.y.mul(.17)).add(patches.mul(.32)).add(.34);
    const settled = packing.mul(lane.r.mul(.46).oneMinus()).sub(clearing.mul(lane.g.mul(.73).oneMinus()));
    const layer = mix(patches, drifts, far).mul(.61).add(bank.mul(.39)).add(flecks.mul(.23)).add(cover.mul(settled.add(.48)));
    // At a distance a pixel covers wet asphalt and ice together. Widen
    // the transition continuously, leaving the close wheel tracks alone.
    // (widened evenly about its middle, so it blurs the edges without moving them: a snowy bike lane or curb
    // otherwise ended a set distance ahead of the car and raced along in front of it)
    const spread = far.mul(.13).add(.0725);
    const mask = smoothstep(spread.negate().add(1.0025), spread.add(1.0025), layer)
      .mul(smoothstep(0.55, 0.85, normalWorldGeometry.y))
      .mul(smoothstep(0, 0.06, cover));
    const dirty = mix(vec3(0.31, 0.327, 0.35), vec3(0.79, 0.84, 0.91), smoothstep(0.39, 0.94, bank));
    return { mask, color: dirty.mul(flecks.mul(0.39).add(0.94)) };
  }
  const t = float(1).sub(cover.mul(packing.sub(clearing).add(.42)));
  const mask = smoothstep(t.sub(0.12).sub(far.mul(.08)), t.add(0.08).add(far.mul(.08)), broad.mul(0.62).add(lie.mul(0.38)))
    .mul(smoothstep(0.55, 0.85, normalWorldGeometry.y)).mul(smoothstep(0.0, 0.05, cover)).mul(0.88);
  return { mask, color: mix(SLUSH, SNOW, smoothstep(0.7, 1.0, lie).mul(0.65)) };
}

// Every lit material under root gets the snow over its own color (a plowed street's, and its paint's, the slush) (not where each copy brings its own color, which
// three.js multiplies in after it). A vertex-colored material (house and survey roofs, the river banks)
// takes its vertex color into the mix itself and stops three.js multiplying it in again after, so its roofs whiten
// too; a mesh without the colors reads them as white
function dressForSnow(root, streamed) {
  let n = 0;
  root.traverse((o) => {
    if (o.instanceColor) return;
    const material = o.isMesh ? o.material : streamed?.get(o);
    if (!material) return;
    for (const mat of Array.isArray(material) ? material : [material]) {
      if (!mat?.isMeshStandardNodeMaterial || (mat.transparent && !mat.userData.plowed) || mat.alphaTest > 0 || mat.alphaTestNode || mat.userData.snowDressed) continue;
      const share = mat.userData.snow ?? 1;
      if (typeof share === 'number' && share <= 0) continue;
      mat.userData.snowDressed = true;
      let base = mat.colorNode ? vec3(mat.colorNode) : materialColor.rgb;
      if (mat.vertexColors) {
        base = base.mul(vertexColor().rgb);
        mat.vertexColors = false;
      }
      if (mat.userData.plowed) {
        const slush = plowedSlush(mat.userData.roadFrame || null, mat.userData.streetSurvey);
        mat.colorNode = mix(base, slush.color, slush.mask);
      } else if (mat.userData.carSnow) {
        // Use the same body-space pattern before and after getting in.
        // Only the driver's shell has an interior face and a uniform paint.
        const paint = mat.userData.paint;
        const mask = carSnowAt(mat.userData.carSnow, paint ?? attribute('paintColor', 'vec3'));
        mat.colorNode = mix(base, SNOW, paint ? frontFacing.select(mask, float(0)) : mask);
      } else if (mat.userData.snowSurface && (TIER.name === 'full' || TIER.name === 'light')) {
        settleSnow(mat, base, cityUniforms.uSnow.mul(share));
      } else mat.colorNode = mix(base, SNOW, snowAt(snowShare(share)));
      mat.needsUpdate = true;
      n++;
    }
  });
  return n;
}

const day = (t) => new Date(t).toLocaleDateString('en-CA', { timeZone: ACTIVE_WORLD.timeZone });

// Meters of snow on the ground in Ann Arbor now, by the game's clock; null when neither service answers
async function fetchSnowDepth() {
  const now = Date.now();
  const q = `latitude=${AT.lat}&longitude=${AT.lon}&hourly=snow_depth&start_date=${day(now - 864e5)}&end_date=${day(now)}&timezone=${encodeURIComponent(ACTIVE_WORLD.timeZone)}`;
  for (const base of ['https://api.open-meteo.com/v1/forecast', 'https://archive-api.open-meteo.com/v1/archive']) {
    try {
      const res = await fetch(`${base}?${q}`, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) continue;
      const d = await res.json();
      const times = d?.hourly?.time, depth = d?.hourly?.snow_depth;
      if (!Array.isArray(times) || !Array.isArray(depth)) continue;
      // the hour nearest now, or the last one known before it
      const hour = new Date(now).toLocaleString('sv-SE', { timeZone: ACTIVE_WORLD.timeZone }).slice(0, 13).replace(' ', 'T');
      let best = null;
      for (let i = 0; i < times.length; i++) if (times[i].slice(0, 13) <= hour && depth[i] != null) best = depth[i];
      if (best != null) return best;
    } catch { /* try the next */ }
  }
  return null;
}

async function loadSnowCover() {
  const depth = await fetchSnowDepth();
  if (depth == null) { log('[snow] no snow depth from Open-Meteo: the ground stays bare'); return 0; }
  const cover = Math.min(1, Math.max(0, (depth - 0.004) / 0.05));
  cityUniforms.uSnow.value = cover;
  log(`[snow] ${Math.round(depth * 100)} cm on the ground in ${ACTIVE_WORLD.label}: ${Math.round(cover * 100)}% white`);
  return cover;
}

export { dressForSnow, loadSnowCover };
