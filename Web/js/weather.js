import * as THREE from 'three/webgpu';
import { Fn, cos, float, floor, hash, instanceIndex, max, mix, normalize, positionLocal, sin, smoothstep, step, uniform, uniformArray, uv, vec3 } from 'three/tsl';
import { cityUniforms } from './tsl-materials.js';
import { ACTIVE_WORLD } from './world-pack.js';

// Lamp: the active world's weather as it is now, from the National Weather Service's latest observation at its
// configured station (api.weather.gov, a US government work in the public domain), asked for when the city opens
// and every 15 minutes. It changes the "Now" sky (clouds, haze, a dimmer sun, wet roads) and lets rain or snow fall
// around the camera. Offline, or when the service doesn't answer, it's a fair day.

const STATION = ACTIVE_WORLD.weatherStation;
const FAIR = { kind: 'fair', amount: 0, thunder: null, text: 'Fair', tempF: null, wind: [0, 0], live: false };

// A debug switch, for trying the weather's looks and sounds: the page opened with ?weather=storm (or rain, snow, fog,
// thunder for a storm in the vicinity, or wind for a dry gale), or TRY set here, gives that weather in place of the
// real one. Empty: the real weather
const TRY = '';
const TRIED = {
  storm: { kind: 'storm', amount: 1, thunder: 'here', text: 'Thunderstorm, Heavy Rain', tempF: 74, wind: [6, 4] },
  rain: { kind: 'rain', amount: 0.65, thunder: null, text: 'Rain', tempF: 52, wind: [2, 1] },
  snow: { kind: 'snow', amount: 0.65, thunder: null, text: 'Snow', tempF: 28, wind: [3, 1] },
  fog: { kind: 'fog', amount: 0, thunder: null, text: 'Fog', tempF: 45, wind: [0.3, 0] },
  thunder: { kind: 'cloudy', amount: 0, thunder: 'near', text: 'Mostly Cloudy, Thunderstorm in Vicinity', tempF: 80, wind: [3, -2] },
  wind: { kind: 'partly', amount: 0, thunder: null, text: 'Partly Cloudy and Windy', tempF: 48, wind: [11, 5] }
};
const tried = () => {
  let name = TRY;
  try { name = new URLSearchParams(location.search).get('weather') || TRY; } catch { /* no page address */ }
  return TRIED[name] ? { ...TRIED[name], live: true, tried: true } : null;
};

// The observation's words and cloud layers, as one of: fair, partly, cloudy, overcast, haze, fog, rain, storm, snow
function classify(props) {
  const text = (props.textDescription || '').toLowerCase();
  // "Showers in Vicinity" and the like are falling somewhere near the airport, not on it: they keep the clouds, but
  // nothing falls on the player for them
  const parts = text.split(/,|;| and /);
  const nearby = parts.filter((s) => /in vicinity/.test(s)).join(' ');
  const here = parts.filter((s) => !/in vicinity/.test(s)).join(' ');
  const layers = (props.cloudLayers || []).map((l) => l.amount);
  const heavy = /heavy/.test(here) ? 1 : /light|drizzle|flurr/.test(here) ? 0.35 : 0.65;
  let kind = 'fair';
  if (layers.includes('OVC')) kind = 'overcast';
  else if (layers.includes('BKN')) kind = 'cloudy';
  else if (layers.includes('SCT') || layers.includes('FEW')) kind = 'partly';
  // "Partly Cloudy" holds the word "cloudy", so it's read first
  if (/overcast/.test(here)) kind = 'overcast';
  else if (/partly|mostly clear|mostly sunny/.test(here)) kind = 'partly';
  else if (/cloudy/.test(here)) kind = 'cloudy';
  if (/rain|shower|thunder|storm|snow/.test(nearby) && (kind === 'fair' || kind === 'partly')) kind = 'cloudy';
  // haze, smoke and a thin mist dim the distance a little; fog closes it in. The observation's own visibility
  // (meters) tells a mist of several miles from a real fog
  const seen = props.visibility && props.visibility.value;
  if (/haze|smoke|dust/.test(here)) kind = 'haze';
  if (/fog|mist/.test(here)) kind = Number.isFinite(seen) && seen >= 3000 ? 'haze' : 'fog';
  // freezing rain and drizzle fall as rain; freezing fog is fog
  if (/rain|drizzle|shower/.test(here)) kind = 'rain';
  if (/thunder|storm/.test(here)) kind = 'storm';
  if (/snow|flurr|sleet|ice pellets/.test(here)) kind = 'snow';
  const amount = kind === 'rain' || kind === 'snow' || kind === 'storm' ? heavy : 0;
  // thunder over the airport, or 'Thunderstorm in Vicinity': a storm somewhere near, heard and seen far off, its rain not
  // falling here (outdoors.js)
  const thunder = /thunder|storm/.test(here) ? 'here' : /thunder|storm/.test(nearby) ? 'near' : null;
  return { kind, amount, thunder };
}

// The last reading the service gave, kept through a failed request: a single error or a moment offline shouldn't
// stop the rain or clear the sky. It's dropped once it's an hour old
let lastLive = null, lastLiveAt = 0;
const KEEP_MS = 60 * 60 * 1000;
const RETRY_MS = 60 * 1000;

async function askOnce() {
  try {
    // A browser sends its own User-Agent, which the service accepts from a page; nothing of the player's goes with it
    const res = await fetch(`https://api.weather.gov/stations/${STATION}/observations/latest`, {
      headers: { Accept: 'application/geo+json' },
      // never an earlier answer kept by the web view: "latest" changes every few minutes, and a kept one showed this
      // morning's 28°F at noon
      cache: 'no-store',
      signal: AbortSignal.timeout(8000)
    });
    if (!res.ok) return null;
    const props = (await res.json()).properties || {};
    const { kind, amount, thunder } = classify(props);
    const c = props.temperature && props.temperature.value;
    const speed = ((props.windSpeed && props.windSpeed.value) || 0) / 3.6; // km/h to m/s
    const from = ((props.windDirection && props.windDirection.value) || 0) * Math.PI / 180;
    // blowing toward: x east, z south
    const wind = [-Math.sin(from) * speed, Math.cos(from) * speed];
    return {
      kind, amount, thunder, wind, live: true,
      text: props.textDescription || 'Fair',
      tempF: Number.isFinite(c) ? Math.round(c * 9 / 5 + 32) : null
    };
  } catch {
    return null;
  }
}

// A failed request is tried again a minute later, twice, before the answer falls back to the last reading (or a fair
// day); the caller's weather stays as it was meanwhile
async function fetchWeather() {
  const trying = tried();
  if (trying) return trying;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
    const w = await askOnce();
    if (w) {
      lastLive = w;
      lastLiveAt = Date.now();
      return w;
    }
  }
  return lastLive && Date.now() - lastLiveAt < KEEP_MS ? lastLive : FAIR;
}

// How each kind of weather changes a time-of-day preset: clouds, the sun's strength, haze and wet roads
const LOOKS = {
  fair: null,
  partly: { cover: 0.5, density: 0.42, sun: 0.92, fog: 1.1, wet: 0 },
  cloudy: { cover: 0.72, density: 0.6, sun: 0.6, fog: 1.4, wet: 0 },
  overcast: { cover: 0.95, density: 0.85, sun: 0.28, fog: 2.0, wet: 0.1 },
  haze: { cover: 0, density: 0, sun: 0.78, fog: 2.6, wet: 0 },
  fog: { cover: 0.9, density: 0.8, sun: 0.3, fog: 9.0, wet: 0.25 },
  rain: { cover: 0.97, density: 0.9, sun: 0.22, fog: 3.2, wet: 0.85 },
  storm: { cover: 1.0, density: 1.0, sun: 0.14, fog: 4.0, wet: 1.0 },
  snow: { cover: 0.97, density: 0.85, sun: 0.3, fog: 4.5, wet: 0.2 }
};
function weatherPreset(p, w) {
  const look = w && LOOKS[w.kind];
  if (!look) return p;
  const grey = (hex, t) => {
    const c = new THREE.Color(hex), g = (c.r + c.g + c.b) / 3;
    return c.lerp(new THREE.Color(g, g, g * 1.04), t).getHex();
  };
  const t = 1 - look.sun;
  return {
    ...p,
    cloudCoverage: Math.max(p.cloudCoverage, look.cover),
    cloudDensity: Math.max(p.cloudDensity, look.density),
    sunIntensity: p.sunIntensity * look.sun,
    envIntensity: p.envIntensity * (0.75 + 0.25 * look.sun),
    hemiIntensity: p.hemiIntensity * (0.85 + 0.15 * look.sun),
    fogDensity: p.fogDensity * look.fog,
    fogColor: grey(p.fogColor, t * 0.8),
    skyHorizon: grey(p.skyHorizon, t * 0.7),
    skyTop: grey(p.skyTop, t * 0.6),
    sunColor: grey(p.sunColor, t * 0.5),
    roadWetness: Math.max(p.roadWetness, look.wet)
  };
}

// Rain streaks or snowflakes in a 70 m box that follows the camera, every drop placed and moved in the shader
const BOX = 70, SNOW_BOX = 34;
const MAX_DROPS = 9000, MAX_FLAKES = 40000;
// Rain-free rooms and covered platforms (more-landmarks.js). Only the rooms
// near the camera occupy the shader's four slots, each bounded by up to eight lines.
const SHELTERS = 4, SIDES = 8;
// (an unused line passes everything; an unused room is far overhead)
const uPlanes = uniformArray(Array.from({ length: SHELTERS * SIDES }, () => new THREE.Vector4(0, 0, 1, 0)), 'vec4');
const uSpans = uniformArray(Array.from({ length: SHELTERS }, () => new THREE.Vector4(1e6, 1e6, 0, 0)), 'vec4');
// 1 out of doors, 0 at a point (a node) in one of those rooms: whatever drifts down round the camera (the rain and
// snow here, falling leaves, falling-leaves.js) is drawn at no size there
function outdoors(centre) {
  let under = float(0);
  for (let r = 0; r < SHELTERS; r++) {
    const span = uSpans.element(r);
    let inside = step(span.x, centre.y).mul(step(centre.y, span.y));
    for (let k = 0; k < SIDES; k++) {
      const pl = uPlanes.element(r * SIDES + k);
      inside = inside.mul(step(pl.x.mul(centre.x).add(pl.y.mul(centre.z)), pl.z));
    }
    under = max(under, inside);
  }
  return float(1).sub(under);
}
// the rooms none of it falls in: [{ planes: [[nx, nz, d]], y0, y1 }] (walk-ins' shelters())
let roofs = [], shelterX = Infinity, shelterZ = Infinity, refresh = 32;
function setShelters(list = []) {
  roofs = list;
  shelterX = shelterZ = Infinity;
}
// Rain reaches 35 m either side of the camera. Allow another 32 m
// before updating the selection, even with no rain (falling leaves).
function nearbyShelters({ x, z }) {
  if (Math.abs(shelterX - x) < refresh && Math.abs(shelterZ - z) < refresh) return;
  shelterX = x;
  shelterZ = z;
  const list = roofs.filter(r => !(x < r.x0 - 70 || x > r.x1 + 70 || z < r.z0 - 70 || z > r.z1 + 70));
  refresh = 32;
  if (list.length > SHELTERS) {
    // A transit centre can have several canopies and a shop on
    // either side. Keep the nearest four and refresh while walking.
    const d2 = r => Math.max(0, r.x0 - x, x - r.x1) ** 2 + Math.max(0, r.z0 - z, z - r.z1) ** 2;
    list.sort((a, b) => d2(a) - d2(b));
    refresh = 4;
  }
  for (let r = 0; r < SHELTERS; r++) {
    const sh = list[r];
    uSpans.array[r].set(sh ? sh.y0 : 1e6, sh ? sh.y1 : 1e6, 0, 0);
    for (let k = 0; k < SIDES; k++) {
      const pl = sh?.planes[k];
      uPlanes.array[r * SIDES + k].set(pl ? pl[0] : 0, pl ? pl[1] : 0, pl ? pl[2] : 1, 0);
    }
  }
  if (list.some((sh) => sh.planes.length > SIDES)) console.warn('weather: too many sides on a shelter');
}
function createPrecipitation() {
  const uCam = uniform(new THREE.Vector3());
  const uTime = uniform(0);
  const uFall = uniform(9);
  const uWind = uniform(new THREE.Vector2());
  const uSway = uniform(0);
  const uBox = uniform(BOX);

  const geometry = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(1, 1));
  geometry.instanceCount = 0;
  const material = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
  // camera-facing streaks have no back and front to order: one draw, not a back-face pass then a front-face one
  material.forceSinglePass = true;
  const uColor = uniform(new THREE.Color(0xc8d2dc));
  const uOpacity = uniform(0.3);
  const uSize = uniform(new THREE.Vector2(0.014, 0.7));
  // lit as the air round them is (they are drawn unlit): full by day; at night about a tenth, with the sky's horizon in
  // it, so the snow is not a flurry of self-lit white dots over the dark street (night as moon.js reads it)
  const night = smoothstep(0.7, 1.45, cityUniforms.uInteriorGlow);
  material.colorNode = uColor.mul(mix(vec3(1), cityUniforms.uSkyHorizonColor.mul(0.6).add(0.1), night));
  // a snowflake is a small soft dot, each its own size (uFlake 1 for snow; rain keeps its plain streak)
  const uFlake = uniform(0);
  const flake = Fn(() => {
    const r = uv().sub(0.5).mul(2).length();
    return float(1).sub(smoothstep(0.35, 1, r));
  })();
  material.opacityNode = uOpacity.mul(mix(float(1), flake, uFlake));
  material.positionNode = Fn(() => {
    const i = float(instanceIndex);
    const base = vec3(hash(i), hash(i.add(17.31)), hash(i.add(41.77))).mul(uBox);
    // rain falls straight; snow drifts. Each flake falls at its own pace, spirals on its own small loop at its own
    // rate, wanders slowly further, and the whole fall is pushed and let go by the gusts
    const h1 = hash(i.add(2.9)), h2 = hash(i.add(7.3)), h3 = hash(i.add(11.1)), h4 = hash(i.add(13.7));
    const fall = uFall.mul(mix(float(1), h1.mul(0.9).add(0.6), uFlake));
    const turn = uTime.mul(h2.mul(1.8).add(0.7)).add(h3.mul(6.283));
    const loop = h4.mul(0.3).add(0.1);
    const wander = uTime.mul(h3.mul(0.25).add(0.1)).add(h1.mul(6.283));
    const gust = sin(uTime.mul(0.23)).mul(1.6).add(sin(uTime.mul(0.61).add(1.3)).mul(0.5));
    const flutter = vec3(cos(turn).mul(loop).add(sin(wander).mul(0.9)), sin(turn.mul(1.7)).mul(loop.mul(0.4)),
      sin(turn).mul(loop).add(cos(wander.mul(0.8)).mul(0.9))).mul(uSway);
    const drift = vec3(uWind.x.mul(uTime.add(gust.mul(uSway))), fall.mul(uTime).negate(), uWind.y.mul(uTime.add(gust.mul(uSway))))
      .add(flutter);
    const p = base.add(drift).sub(uCam);
    const rel = p.sub(floor(p.div(uBox)).mul(uBox)).sub(uBox.mul(0.5));
    const centre = uCam.add(rel);
    // a drop inside a room is drawn at no size: it isn't there
    const shown = outdoors(centre);
    const dist = rel.length();
    // rain turns to face the camera about the vertical, leaning with the wind; a flake faces it squarely
    const toCam = normalize(vec3(uCam.x.sub(centre.x), 0.0001, uCam.z.sub(centre.z)));
    const flatRight = vec3(toCam.z, 0, toCam.x.negate());
    const look = normalize(uCam.sub(centre));
    const sqRight = normalize(vec3(look.z, 0, look.x.negate()));
    const sqUp = vec3(look.y.mul(sqRight.z), look.z.mul(sqRight.x).sub(look.x.mul(sqRight.z)), look.y.mul(sqRight.x).negate());
    const right = mix(flatRight, sqRight, uFlake);
    const up = mix(vec3(0, 1, 0), sqUp, uFlake);
    const lean = vec3(uWind.x, 0, uWind.y).div(uFall.max(1)).mul(float(1).sub(uFlake));
    // drops right by the camera shrink away, so none streaks across the view like a pole; far flakes keep about
    // a pixel or two rather than shimmering out
    const near = dist.div(mix(float(9), float(3), uFlake)).clamp(0.25, 1).mul(shown)
      .mul(mix(float(1), h2.mul(0.8).add(0.6).max(dist.mul(0.07).mul(uFlake)), uFlake));
    const y = positionLocal.y.mul(uSize.y).mul(near);
    return centre.add(right.mul(positionLocal.x.mul(uSize.x).mul(near))).add(up.mul(y)).add(lean.mul(y));
  })();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'Precipitation';
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  mesh.visible = false;

  const set = (w) => {
    const kind = w && w.kind;
    const falling = (kind === 'rain' || kind === 'storm' || kind === 'snow') && w.amount > 0;
    cityUniforms.uWindscreen.value.x = falling ? w.amount * (kind === 'snow' ? .42 : 1) : 0;
    mesh.visible = falling;
    if (!falling) return;
    const snow = kind === 'snow';
    geometry.instanceCount = Math.round((snow ? MAX_FLAKES : MAX_DROPS) * Math.min(1, w.amount));
    uBox.value = snow ? SNOW_BOX : BOX;
    uFall.value = snow ? 1.0 : kind === 'storm' ? 11 : 9;
    uSway.value = snow ? 1 : 0;
    uSize.value.set(snow ? 0.045 : 0.014, snow ? 0.045 : 0.7);
    uFlake.value = snow ? 1 : 0;
    uColor.value.setHex(snow ? 0xf4f7fa : 0xc8d2dc);
    uOpacity.value = snow ? 0.9 : 0.22;
    const [wx, wz] = w.wind || [0, 0];
    uWind.value.set(wx * (snow ? 0.5 : 0.3), wz * (snow ? 0.5 : 0.3));
  };
  let previous = null;
  const update = (camera, time) => {
    // The same elapsed time may come twice: no time passes then.
    // Finish a sweep when the rain stops and park at the edge.
    const blade = cityUniforms.uWindscreen.value;
    const dt = previous == null ? 0 : Math.min(.1, Math.max(0, time - previous));
    previous = time;
    if (blade.x > 0 || blade.y > 0) {
      const phase = blade.y + dt * (.365 + blade.x * .503);
      blade.y = phase >= 1 ? (blade.x ? phase - 1 : 0) : phase;
      blade.z = -.47 * Math.cos(blade.y * 2 * Math.PI);
    }
    nearbyShelters(camera.position);
    if (!mesh.visible) return;
    uCam.value.copy(camera.position);
    uTime.value = time;
  };
  return { mesh, set, update, setShelters };
}

export { fetchWeather, weatherPreset, createPrecipitation, FAIR, outdoors, setShelters };
