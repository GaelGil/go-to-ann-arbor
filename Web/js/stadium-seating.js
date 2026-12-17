import * as THREE from 'three/webgpu';
import { attribute, cameraPosition, cameraViewMatrix, length, mix, normalViewGeometry, normalize, positionWorld, smoothstep, texture, vec3 } from 'three/tsl';
import { STADIUM, N, STADIUM_ROWS as ROWS, AISLE_EVERY, AISLE_IN, CONCOURSE, SEAT_TOP, WALL_TOP } from './stadium-shape.js';
import { TIER, phoneCanvas, uploadOnce } from './device-tier.js';

// A whole section of Michigan Stadium on a single strip. Keep the badges in order across the
// joins between rays, including where the colour changes halfway along a row. Most sections are
// 15–45 seats across; the widest one at the back of a corner takes 84.
const W = 4096, H = 512, PITCH = 48, BAND = 96;
function seatMap() {
  const sheet = document.createElement('canvas');
  sheet.width = W;
  sheet.height = H;
  const c = sheet.getContext('2d');
  const rect = (x, y, w, h, color) => {
    c.fillStyle = color;
    c.fillRect(x, y, w, h);
  };
  const wash = (x, y, w, h, stops) => {
    const gradient = c.createLinearGradient(0, y, 0, y + h);
    for (const [t, color] of stops) gradient.addColorStop(t, color);
    rect(x, y, w, h, gradient);
  };
  const disc = (x, y, r, color) => {
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fillStyle = color;
    c.fill();
  };
  let seed = 1927;
  const random = () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  // The three strips are the same numbered planks, with different groups of rented pads.
  for (let i = 0; i < 3; i++) {
    const y = i * BAND, gold = i === 2;
    // Footwell, with the occlusion under the next row and the dark slot behind the plank.
    wash(0, y, W, 49, [[0, '#494745'], [.33, '#a7a29a'], [.72, '#bdb9b0'], [.92, '#827f79'], [1, '#28282a']]);
    rect(0, y + 48, W, 47, '#171f29');
    wash(0, y + 50, W, 42, gold
      ? [[0, '#a58024'], [.16, '#e8b52a'], [.93, '#ffd437'], [1, '#ffe780']]
      : [[0, '#364863'], [.16, '#566e8d'], [.93, '#607797'], [1, '#95a5b8']]);
    for (const dy of [51, 54, 86, 89]) {
      rect(0, y + dy, W, 1, '#00000045');
      rect(0, y + dy + 1, W, 1, '#ffffff35');
    }
    for (let s = 0; s < Math.floor(W / PITCH); s++) {
      const a = s * PITCH, x = a + PITCH / 2;
      if (s % 4 === 0) {
        rect(a, y, 1, 48, '#1d1d2144');
        rect(a, y + 49, 1, 45, '#171c24bb');
        for (const k of [5, PITCH - 4]) disc(a + k, y + 69, 1.4, '#abb0ad');
      }
      disc(x, y + 64, 8, '#141c2890');
      disc(x, y + 63, 7.1, '#e6e5d7');
      c.font = 'bold 10px Arial, sans-serif';
      c.fillStyle = '#112238';
      c.fillText(String(s + 1), x, y + 63.5);
      if (s % 2 === 0 && random() < (gold ? .12 : i ? .31 : .10)) {
        // Paired pads, piping and a small maize stitch on each seat.
        rect(a, y + 47, 96, 46, '#09112298');
        for (const k of [a, a + PITCH]) {
          rect(k + 1, y + 45, 46, 45, '#14253b');
          rect(k + 2, y + 46, 44, 43, '#546780');
          wash(k + 3, y + 47, 42, 41, [[0, '#1b3049'], [.7, '#2e4663'], [1, '#1f3650']]);
          c.fillStyle = '#ffd34a';
          c.font = '900 18px Georgia, serif';
          c.fillText('M', k + 24, y + 68);
        }
      }
    }
  }

  // Rolled front edge, brackets and the shaded recess below the seat.
  wash(0, 288, W, 24, [[0, '#364459'], [.13, '#8392a6'], [.22, '#586a82'], [.78, '#31445c'], [1, '#19283b']]);
  rect(0, 310, W, 2, '#777c7d');
  wash(0, 312, W, 36, [[0, '#0f1621'], [.6, '#393a3a'], [1, '#535252']]);
  for (let x = 0; x < W; x += PITCH * 3) {
    rect(x, 289, 1, 23, '#243044');
    rect(x, 312, 12, 34, '#161b20');
    rect(x + 2, 314, 5, 31, '#6a6b67');
    rect(x + 3, 314, 1, 31, '#9b9e98');
  }
  // Aisle tread and the 72 concrete risers, each with the row stencilled in the middle.
  wash(0, 348, W, 60, [[0, '#79766f'], [.35, '#cecac0'], [.87, '#d8d5cb'], [1, '#aaa59a']]);
  rect(0, 397, W, 2, '#837e74');
  rect(0, 400, W, 1, '#888276');
  for (let row = 0; row < ROWS; row++) {
    const x = row % 16 * 256, y = 408 + Math.floor(row / 16) * 20;
    wash(x, y, 256, 20, [[0, '#cfcac0'], [.25, '#a6a29b'], [1, '#7d7a76']]);
    c.font = 'bold 12px Arial, sans-serif';
    c.fillStyle = '#242f3b';
    c.fillText(String(row + 1), x + 128, y + 10);
  }
  // A little exposed aggregate in the footwells and on the steps.
  for (let i = 0; i < 24500; i++) {
    const y = i < 18500 ? (i % 3) * BAND + random() * 46 : 348 + random() * 58;
    rect(random() * W, y, 1 + random(), 1, random() < .5 ? '#15120c24' : '#ffffff30');
  }
  const map = new THREE.CanvasTexture(phoneCanvas(sheet));
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return uploadOnce(map);
}

// East sideline. Mirror the pattern about the midfield aisle; u counts complete banks of seats,
// skipping aisles. The frame spans four banks and the block M fits on the inner pair.
function maize(row, k, t) {
  const sector = k > N / 2 ? N - k - 1 : k - 1;
  const u = Math.floor(sector / AISLE_EVERY) +
    (sector % AISLE_EVERY + (k > N / 2 ? 1 - t : t)) / (AISLE_EVERY - 1);
  if (u >= 2 || row < 3 || row >= 54) return false;
  if (row < 9 || row >= 48 || u > 1.55) return true;
  if (u >= 1 || row < 14 || row >= 43) return false;
  if (row < 19) return u > .37;
  if (row >= 38 && u > .47) return true;
  return (u > .56 && u < .86) || (row >= 18 + 25 * u && row < 30 + 26 * u);
}

// One texel per seat for the view across the field. Darker blocks of paired pads break up the
// aluminium rows. Separate strips for blue, maize and aisle concrete keep the steps legible.
function sectionMap() {
  const sheet = document.createElement('canvas');
  sheet.width = 128;
  sheet.height = 256;
  const c = sheet.getContext('2d');
  c.fillStyle = '#ada99f';
  c.fillRect(0, 0, 128, 256);
  let seed = 1927;
  const random = () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296;
  for (let line = 0; line < 224; line++) {
    const gold = line >= 112;
    const exposed = gold ? ['#ffcb25', '#ffd03d', '#e8ad10'] : ['#425c7b', '#576f8b', '#536d92'];
    const base = exposed[Math.floor(3 * random())];
    for (let x = 0; x < 128;) {
      const w = random() < .66 ? 2 : 4;
      c.fillStyle = random() < (gold ? .1 : .29) ? (gold ? '#697d92' : '#233c58') : base;
      c.fillRect(x, line, w, 1);
      x += w;
    }
  }
  const map = new THREE.CanvasTexture(sheet);
  map.colorSpace = THREE.SRGBColorSpace;
  map.flipY = false;
  return uploadOnce(map);
}

// At midfield and above, a whole tread and riser can share one pixel. Blend towards the
// average paint and light of the row as they recede, otherwise the slots and polished lips
// alias into moving bands. Keep the real silhouettes, stair shadows and snow coverage.
function seatMaterial() {
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: .78, side: THREE.DoubleSide });
  const far = smoothstep(11, 40, length(positionWorld.sub(cameraPosition)));
  const bank = attribute('bank', 'vec3');
  const average = texture(sectionMap(), bank.xy).rgb.mul(bank.z);
  const inward = normalize(vec3(STADIUM.cx, 0, STADIUM.cz).sub(positionWorld).xz).mul(.3);
  const normal = vec3(inward.x, 1, inward.y);
  mat.colorNode = mix(texture(seatMap()).rgb, average, far);
  mat.normalNode = normalize(mix(normalViewGeometry, cameraViewMatrix.transformDirection(normal), far));
  return mat;
}

// The tops stay on the very chords used by stadiumTread; the lip and recess fit *inside* the
// existing riser. Nothing protrudes above the run up to the rim. Cars use the continuous bowl.
export function stadiumSeating(ground) {
  const relief = TIER.name === 'full' || TIER.name === 'light';
  // Each section of a row has a top and a face, plus a recess and underside on Full/Light.
  // Only the letter and the outer edges of the frame need extra splits.
  const quads = (N + 16) * ROWS * (relief ? 4 : 2);
  const pos = new Float32Array(quads * 12), uv = new Float32Array(quads * 8);
  // Second texture coordinates in the 128 × 256 overview, plus the brightness of the face.
  const bank = new Uint16Array(quads * 12), idx = new Uint32Array(quads * 6);
  let n = 0;
  function quad(a, b, d, e, x, w, y, h, line, value) {
    const v = n * 4;
    pos.set(a, 3 * v);
    pos.set(b, 3 * v + 3);
    pos.set(d, 3 * v + 6);
    pos.set(e, 3 * v + 9);
    const u0 = x / W, u1 = (x + w) / W, v0 = 1 - (y + h) / H, v1 = 1 - y / H;
    uv.set([u0, v0, u1, v0, u1, v1, u0, v1], v * 2);
    for (let i = 0; i < 4; i++) {
      const k = (v + i) * 3;
      bank[k] = (4 + (x + (i === 1 || i === 2 ? w : 0)) / PITCH) * 512;
      bank[k + 1] = line * 256 + 128;
      bank[k + 2] = value * 257;
    }
    idx.set([v, v + 1, v + 2, v, v + 2, v + 3], n++ * 6);
  }
  const rays = STADIUM.rIn.map((r, k) => {
    const angle = k * 2 * Math.PI / N, x = Math.cos(angle), z = Math.sin(angle);
    const start = r + AISLE_IN, step = (STADIUM.rOut[k] - CONCOURSE - start) / ROWS;
    return (row, y, offset = 0) => {
      const radius = start + row * step + offset;
      return [STADIUM.cx + x * radius, ground + y, STADIUM.cz + z * radius];
    };
  });
  const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1], a[2] + (b[2] - a[2]) * t];
  for (let row = 0; row < ROWS; row++) {
    const ya = WALL_TOP + row * (SEAT_TOP - WALL_TOP) / ROWS;
    const yb = WALL_TOP + (row + 1) * (SEAT_TOP - WALL_TOP) / ROWS;
    let count = 0;
    for (let k = 0; k < N; k++) {
      const l = rays[k], r = rays[(k + 1) % N];
      const a = l(row, ya), b = r(row, ya), c = l(row, yb), d = r(row, yb);
      const e = l(row + 1, yb), f = r(row + 1, yb);
      const width = Math.hypot(d[0] - c[0], d[2] - c[2]);
      if (k % AISLE_EVERY === 0) {
        count = 0;
        const w = Math.min(248, width * 85);
        quad(a, b, d, c, row % 16 * 256 + 128 - w / 2, w, 410 + Math.floor(row / 16) * 20, 16, 240, 255);
        quad(c, d, f, e, (row * 149 + k * 31) % 3500, Math.min(width * 80, 540), 351, 53, 240, 255);
        continue;
      }
      const seats = Math.max(1, Math.round(width / .47)), x = PITCH * count;
      const section = Math.floor(k / AISLE_EVERY);
      const line = 12 + (section * 31 + row) % 88;
      // Cross aisles break the long flights into tiers.
      const passage = row === 46 || row === 62;
      if (passage) {
        quad(a, b, d, c, x, seats * PITCH, 308, 36, 240, 123);
        quad(c, d, f, e, x, seats * PITCH, 351, 53, 240, 219);
        count += seats;
        continue;
      }
      const shade = row === 45 || row === 61 ? 132 : 224 + (section * 67 + k * 83) % 32;
      // Only split a plank at actual changes of paint, never into a mesh per seat.
      const band = ((section * 3 + row * 7) % 11 < 5) ? 0 : 1;
      let start = 0;
      while (start < seats) {
        const isGold = maize(row, k, (start + .5) / seats);
        let end = start + 1;
        while (end < seats && maize(row, k, (end + .5) / seats) === isGold) end++;
        const left = start / seats, right = end / seats;
        const edge0 = lerp(c, d, left), edge1 = lerp(c, d, right);
        const foot0 = lerp(a, b, left), foot1 = lerp(a, b, right);
        const color = line + (isGold ? 112 : 0), u = x + start * PITCH, span = (end - start) * PITCH;
        if (relief) {
          const h = yb - .095;
          const il = l(row, h, .09), ir = r(row, h, .09), pl = l(row, h), pr = r(row, h);
          const l0 = lerp(il, ir, left), r0 = lerp(il, ir, right);
          const l1 = lerp(pl, pr, left), r1 = lerp(pl, pr, right);
          quad(foot0, foot1, r0, l0, u, span, 313, 32, color, shade * .79);
          quad(l0, r0, r1, l1, u, span, 313, 6, color, shade);
          quad(l1, r1, edge1, edge0, u, span, 290, 21, color, shade);
        } else {
          quad(foot0, foot1, edge1, edge0, u, span, 290, 55, color, shade * .87);
        }
        quad(edge0, edge1, lerp(e, f, right), lerp(e, f, left),
          u, span, (isGold ? 2 : band) * BAND + 3, 89, color, shade);
        start = end;
      }
      count += seats;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos.subarray(0, n * 12), 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv.subarray(0, n * 8), 2));
  geo.setAttribute('bank', new THREE.BufferAttribute(bank.subarray(0, n * 12), 3, true));
  geo.setIndex(new THREE.BufferAttribute(idx.subarray(0, n * 6), 1));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, seatMaterial());
  mesh.name = 'BigHouseSeating';
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}
