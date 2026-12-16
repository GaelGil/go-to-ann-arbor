// Sheet roofing on the surveyed office blocks, warehouses and flats.
// A tile is 24 m square. Each three-metre roll has its own laps and
// repair strips. R holds value, G relief and B the shallow depressions
// where rain collects. A keeps the seamless weather field for the walls.
import * as THREE from 'three/webgpu';
import { Fn, If, float, vec2, vec3, mix, smoothstep, texture, dFdx, dFdy,
  fract, attribute, color } from 'three/tsl';
import { hot } from '../lamp-game.js';

const N = 512;
let sheet;

function roofing() {
  if (sheet) return sheet;
  let seed = 128351;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const pixels = new Uint8ClampedArray(N * N * 4);
  const weather = new Float32Array(N * N);
  for (let size = 4; size <= 128; size *= 2) {
    const field = Float32Array.from({ length: size * size }, () => random() - 0.5);
    const m = size - 1, weight = 1.5 / Math.sqrt(size);
    for (let y = 0; y < N; y++) {
      const t = y * size / N, i = (t | 0) * size, j = (((t | 0) + 1) & m) * size;
      const fy = t % 1, v = fy * fy * (3 - 2 * fy);
      for (let x = 0; x < N; x++) {
        const s = x * size / N, k = s | 0, l = (k + 1) & m;
        const fx = s % 1, u = fx * fx * (3 - 2 * fx);
        const a = field[i + k] * (1 - u) + field[i + l] * u;
        const b = field[j + k] * (1 - u) + field[j + l] * u;
        weather[x + N * y] += weight * (a + (b - a) * v);
      }
    }
  }

  for (let roll = 0; roll < 8; roll++) {
    const tint = (random() - 0.5) * 17, joint = Math.floor(random() * N);
    const patch = Math.floor(random() * N), width = 12 + random() * 20;
    for (let y = 0; y < 64; y++) {
      for (let x = 0; x < N; x++) {
        const index = x + N * (y + roll * 64), p = index * 4;
        const cross = (x + joint) & 255;
        const d = Math.min(y, cross);
        const grain = random() - 0.5, low = weather[index];
        const stain = Math.max(0, low - 0.11);
        const patchX = (x + patch) & (N - 1);
        const repair = patchX < width && y > 7 && y < 25 && roll % 3 === 1;
        const lip = d === 0 ? -55 : d === 1 ? 26 : d === 2 ? 7 : 0;
        pixels[p] = 185 + tint + grain * 45 + lip - low * 40 - stain * 43 - (repair ? 39 : 0);
        pixels[p + 1] = 108 + grain * 40 + lip * 1.68 - low * 31 + (repair ? 46 : 0);
        pixels[p + 2] = 103 + grain * 13 + low * 210 - (repair || d < 3 ? 30 : 0);
        pixels[p + 3] = 128 + low * 196 + grain * 88;
      }
    }
  }
  sheet = new THREE.DataTexture(new Uint8Array(pixels.buffer), N, N);
  sheet.wrapS = sheet.wrapT = THREE.RepeatWrapping;
  sheet.magFilter = THREE.LinearFilter;
  sheet.minFilter = THREE.LinearMipmapLinearFilter;
  sheet.generateMipmaps = true;
  sheet.anisotropy = 4;
  sheet.needsUpdate = true;
  return sheet;
}

hot(import.meta).dispose(() => { sheet?.dispose(); });

// Sample the unused channel of the roof sheet at three scales. The
// facade already binds this texture. Wall coordinates avoid losing
// fine detail on long streets or on a building with a large seed.
export function wallWeather(facade) {
  const offset = fract(vec2(.741, .353).mul(facade.boxSeed));
  const p = vec2(facade.wallS, facade.vCoord);
  return {
    stain: texture(roofing(), p.mul(vec2(.079, .107)).add(offset)).a,
    run: texture(roofing(), p.mul(vec2(.743, .134)).add(offset.yx)).a,
    grit: texture(roofing(), p.mul(vec2(.621, .971))).a
  };
}

export function flatRoof(facade, u, modern) {
  const seed = facade.boxSeed;
  // The otherwise unused wall coordinates on the top triangles are in
  // metres along and across this building's longest edge.
  const st = attribute('facadeWall', 'vec4').xy.div(24).add(fract(vec2(0.47, 0.28).mul(seed)));
  const sample = Fn(() => {
    const dx = dFdx(st).toVar(), dy = dFdy(st).toVar();
    const data = vec3(0).toVar();
    If(facade.isRoof.greaterThan(0.5), () => {
      data.assign(texture(roofing(), st).grad(dx, dy).rgb);
    });
    return data;
  })();
  const wet = u.uRoadWetness.mul(u.uSnow.oneMinus()).mul(facade.isRoof);
  const pooling = smoothstep(0.87, 1.15, sample.b.add(wet.mul(0.55))).mul(wet);
  const age = fract(seed.mul(0.31831));
  const bitumen = mix(color(0x53545a), color(0x88837c), age);
  const pale = mix(color(0xa7a7a3), color(0xc3c1bc), age);
  const coat = mix(bitumen, pale, smoothstep(modern ? 0.67 : 0.31, modern ? 0.72 : 0.38, age));
  return {
    color: coat.mul(sample.r.mul(1.34)).mul(float(1).sub(wet.mul(0.21)).sub(pooling.mul(0.34))),
    roughness: mix(float(0.85).sub(wet.mul(0.24)), float(0.17), pooling),
    relief: sample.g.sub(0.42).mul(0.009).mul(facade.isRoof).mul(pooling.oneMinus())
  };
}
