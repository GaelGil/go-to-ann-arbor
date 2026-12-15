// Argo Dam. Distances along the crest start on the west bank, with
// positive offsets downstream. Use this same plan to place the gates,
// the flow on the river, the rail colliders and both walking surfaces.
import * as THREE from 'three/webgpu';
import { attribute, color, mix, mx_noise_float, positionLocal, sin, smoothstep, texture, time, vec2, vec3 } from 'three/tsl';
import { bridgeSteel, pouredConcrete } from './bridge-finishes.js';
import { bumpNormal, gravel } from './surface-tile.js';

const DECK = 8.24, RAIL = 1.09, RAILS = [.09, 1.91];
const release = [0, 1, .23, 0, .86, .45];

function reach([x, z], [bx, bz]) {
  const length = Math.hypot(bx - x, bz - z), tx = (bx - x) / length, tz = (bz - z) / length;
  const at = (s, y, r) => [x + s * tx - r * tz, y, z + s * tz + r * tx];
  return { x, z, tx, tz, length, at };
}

export function spillwayPlan([a, b, c]) {
  const face = reach(a, b), wing = reach(b, c);
  const turn = (face.tx * wing.tz - face.tz * wing.tx) / (1 + face.tx * wing.tx + face.tz * wing.tz);
  // Mitre both sides at the elbow. The walk extends onto dry ground
  // at each end, past the change of level hidden inside the wall.
  face.start = () => .63;
  face.end = r => face.length - turn * r;
  wing.start = r => turn * r;
  wing.end = () => wing.length + 3.36;
  const start = 5.15, pitch = (face.length - 1.31 - start) / release.length;
  const spans = [face, wing];
  function top(x, z) {
    if (x < a[0] - 1 || x > c[0] + 6 || z < a[1] - 1 || z > c[1] + 5) return -Infinity;
    for (const row of spans) {
      const u = x - row.x, v = z - row.z;
      const r = v * row.tx - u * row.tz, s = u * row.tx + v * row.tz;
      if (r >= 0 && r <= 2 && s >= row.start(r) - .02 && s <= row.end(r) + .02) return DECK;
    }
    return -Infinity;
  }
  function barriers() {
    const list = [];
    for (const row of spans) {
      const { tx, tz } = row;
      function wall(r, hz, minY, maxY) {
        const a = row.start(r) + (row === face && r === 1 ? .65 : 0);
        const b = row.end(r) - (row === wing && r === 1 ? 1.25 : 0), hx = (b - a) / 2;
        const [cx, , cz] = row.at(a + hx, 0, r);
        const ex = Math.abs(tx) * hx + Math.abs(tz) * hz, ez = Math.abs(tz) * hx + Math.abs(tx) * hz;
        list.push({ minX: cx - ex, maxX: cx + ex, minZ: cz - ez, maxZ: cz + ez, minY, maxY,
          obb: { cx, cz, hx, hz, cs: tx, sn: -tz }, thin: true });
      }
      for (const r of RAILS) wall(r, .072, DECK - .13, DECK + RAIL);
      // A swimmer below the deck can't surface inside a closed gate.
      wall(1, .97, 2, DECK - .32);
    }
    return list;
  }
  return { face, wing, spans, start, pitch, release, top, barriers };
}

// Build in the local frame of each wall. Each surface is one indexed
// batch with hard edges between faces. Keep a separate tide line on the
// two faces of the wall, including on the returns of the piers.
function batch(kind) {
  const pos = [], index = [], data = [];
  function quad(a, b, c, d, tint) {
    const i = pos.length / 3;
    pos.push(...a, ...b, ...c, ...d);
    index.push(i, i + 1, i + 2, i, i + 2, i + 3);
    if (kind === 'paint') {
      for (let k = 0; k < 4; k++) data.push(tint.r, tint.g, tint.b);
    } else if (kind === 'sign') {
      const [u, v, w, h] = tint;
      data.push(u, v, u + w, v, u + w, v + h, u, v + h);
    } else if (kind === 'cast') {
      for (const p of [a, b, c, d]) data.push(DECK - p[1], p[1] - tint(p));
    }
  }
  function solid(bottom, top, tint) {
    quad(bottom[0], bottom[1], bottom[2], bottom[3], tint);
    quad(top[3], top[2], top[1], top[0], tint);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      quad(bottom[j], bottom[i], top[i], top[j], tint);
    }
  }
  function geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(index);
    g.computeVertexNormals();
    if (kind === 'paint') g.setAttribute('paint', new THREE.Float32BufferAttribute(data, 3));
    if (kind === 'cast') g.setAttribute('datum', new THREE.Float32BufferAttribute(data, 2));
    if (kind === 'sign') g.setAttribute('uv', new THREE.Float32BufferAttribute(data, 2));
    return g;
  }
  return { quad, solid, geometry };
}

function plates() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const g = canvas.getContext('2d');
  g.fillStyle = '#1f3e45';
  g.fillRect(0, 0, 512, 256);
  g.textAlign = 'center';
  function enamel(x, y, w, h, bg, fg, text, size) {
    g.fillStyle = bg;
    g.fillRect(x, y, w, h);
    g.strokeStyle = fg;
    g.lineWidth = 2;
    g.strokeRect(x + 4, y + 4, w - 8, h - 8);
    g.font = 'bold ' + size + 'px sans-serif';
    g.fillStyle = fg;
    g.fillText(text, x + w / 2, y + h / 2 + size * .35, w - 20);
  }
  for (let i = 0; i < 6; i++) enamel(2 + i * 84, 2, 80, 92, '#e3dec7', '#14242a', String(i + 1), 70);
  enamel(2, 98, 508, 76, '#193d46', '#fcfaf1', 'A R G O   D A M', 46);
  enamel(2, 178, 508, 76, '#e1ae36', '#291f16', 'DANGER    •    KEEP BACK', 37);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return new THREE.MeshStandardNodeMaterial({ map, roughness: .42 });
}

const steel = new THREE.Color(0x31504f), rim = new THREE.Color(0x537877);
const rail = new THREE.Color(0x575452), dark = new THREE.Color(0x252523);
const yellow = new THREE.Color(0xd2a137);
const cabinet = new THREE.Color(0x8b9891), faceplate = new THREE.Color(0xb2b8ae);

export function buildDam(root, plan, pond, waterLevel, weather) {
  const { face, wing, pitch, start } = plan;
  const cast = batch('cast'), iron = batch('paint'), lights = batch(), signs = batch('sign');
  for (const row of plan.spans) {
    const { at, tx, tz } = row;
    function tide([x, , z]) {
      if ((z - row.z) * tx - (x - row.x) * tz < 1) return pond;
      const s = (x - row.x) * tx + (z - row.z) * tz;
      return waterLevel(row.x + tx * s - tz * 2.8, row.z + tz * s + tx * 2.8) ?? 4.5;
    }
    // Points on a section in ascending along / offset order.
    function ring(s, y, r, w, d) {
      return [at(s - w / 2, y, r - d / 2), at(s + w / 2, y, r - d / 2),
        at(s + w / 2, y, r + d / 2), at(s - w / 2, y, r + d / 2)];
    }
    const block = (s, low, high, r, w, d, flare = 0) =>
      cast.solid(ring(s, low, r, w, d), ring(s, high, r, w + flare, d), tide);
    function bar(s, y, r, w, h, d, paint, slope = 0, group = iron) {
      const a = ring(s, y - h / 2, r, w, d), b = ring(s, y + h / 2, r, w, d);
      if (slope) for (const q of [a, b]) {
        q[0][1] -= slope / 2; q[3][1] -= slope / 2;
        q[1][1] += slope / 2; q[2][1] += slope / 2;
      }
      group.solid(a, b, paint);
    }
    function sign(s, y, side, w, h, uv) {
      const r = 1 + side * (y > DECK ? .95 : 1.023);
      bar(s, y, r, w + .042, h + .044, .025, dark);
      const point = (u, v) => at(s + u * side * w / 2, y + v * h / 2, r + side * .015);
      signs.quad(point(-1, -1), point(1, -1), point(1, 1), point(-1, 1), uv);
    }
    function strip(low, high, a, b, group = cast, paint = tide) {
      const course = y => [at(row.start(a), y, a), at(row.end(a), y, a),
        at(row.end(b), y, b), at(row.start(b), y, b)];
      group.solid(course(low), course(high), paint);
    }

    // Crest, drip edge, two pipe rails and bolted footplates.
    strip(DECK - .34, DECK, 0, 2);
    for (const r of RAILS) {
      const l = row.start(r), b = row.end(r);
      const n = Math.ceil((b - l) / 1.98);
      for (const [y, h, d] of [[.068, .127, .026], [.56, .044, .044], [RAIL, .058, .058]]) {
        strip(DECK + y - h / 2, DECK + y + h / 2, r - d / 2, r + d / 2, iron, rail);
      }
      for (let i = 0; i <= n; i++) {
        if (row === wing && i === 0) continue;
        const s = l + .065 + (b - l - .13) * i / n;
        bar(s, DECK + RAIL / 2, r, .057, RAIL, .058, rail);
        bar(s, DECK + .02, r, .169, .04, .172, dark);
        bar(s, DECK + .121, r, .079, .185, .08, rail);
      }
      strip(DECK - .38, DECK - .34, r - .08, r + .08, iron, dark);
    }
    const n = row === face ? 12 : 11;
    for (let i = 1; i < n; i++) {
      const s = i * row.length / n;
      bar(s, DECK, 1, .021, .003, 1.89, rail);
    }

    if (row === wing) {
      strip(2.5, DECK - .34, .07, 1.79);
      // Downstream buttresses and deeply recessed panel joints.
      for (let i = 0; i <= 10; i++) {
        const s = .86 + (row.length - 1) * i / 10;
        block(s, 2.45, DECK - .65, 1.86, 1.25, .27, -.61);
        block(s, DECK - .65, DECK - .34, 1.86, .64, .27, .46);
        bar(s + .94, 5.92, 1.795, .043, 3.86, .026, dark);
        bar(s + .94, 7.47, .062, .022, .83, .018, dark);
        bar(s + 1.58, 6.67, 1.804, .21, .17, .05, rail);
        bar(s + 1.58, 6.67, 1.834, .16, .11, .03, dark);
      }
      continue;
    }

    // Cast abutments and the seven broad piers. The ogee ends below
    // low water even in the bays with a visible jet.
    block((start + .62) / 2, 2.51, DECK - .34, 1, start - .62, 1.68);
    block(face.length - 1.04, 2.54, DECK - .34, .92, 1.96, 1.8);
    for (let i = 0; i <= release.length; i++) {
      const s = start + i * pitch;
      block(s, 2.54, 5.19, 1, 1.84, 1.99, -.34);
      block(s, 5.19, 7.46, 1, 1.50, 1.99, -.3);
      block(s, 7.46, DECK - .34, 1, 1.20, 1.99, .75);
      for (const side of [-1, 1]) {
        bar(s + side * .77, 6.45, 1.49, .16, 2.84, .35, dark);
        bar(s + side * .78, 6.45, 1.69, .18, 2.84, .08, rail);
        bar(s + side * .8, 7.49, .27, .17, .82, .37, dark);
      }
      // Gear enclosure, conduit, hinged service door and marker lens.
      const r = .093;
      for (const ds of [-.27, .27]) bar(s + ds, DECK + .31, r, .097, .6, .16, rail);
      bar(s, DECK + .967, r, .812, 1.083, .334, cabinet);
      bar(s, DECK + 1.53, r, .88, .073, .399, steel);
      bar(s, DECK + .967, r + .177, .745, .977, .027, faceplate);
      bar(s + .26, DECK + 1.05, r + .204, .038, .162, .044, rail);
      bar(s, DECK + 1.258, r + .193, .143, .116, .01, yellow);
      for (let j = 0; j < 5; j++) bar(s, DECK + .58 + j * .042, r + .194, .397, .017, .019, rail);
      bar(s, DECK + 1.61, r, .18, .09, .177, rail);
      bar(s, DECK + 1.729, r, .124, .157, .121, null, 0, lights);
      bar(s, DECK + 1.819, r, .16, .034, .162, dark);
      if (i === release.length) break;
      const mid = s + pitch / 2, width = pitch - 1.24;
      // A dark sill encloses the entire transition in the river mesh.
      // The curving downstream face has a shallow crown, with flanged
      // wales, tie straps, and diagonal braces visible between piers.
      bar(mid, 5.426, .844, width, 4.84, 1.141, steel);
      for (const y of [7.31, 7.82]) bar(mid, y, .197, width, .083, .164, rim);
      const crown = y => 1.484 + .092 * (y - 6.39) ** 2;
      const low = 4.7, high = 7.86;
      for (let j = 0; j < 9; j++) {
        const a = low + (high - low) * j / 9, b = a + (high - low) / 9;
        const line = y => [at(mid - width / 2, y, crown(y)), at(mid + width / 2, y, crown(y))];
        const [p, q] = line(a), [t, u] = line(b);
        iron.quad(p, q, u, t, steel);
      }
      for (const y of [5.19, 6.21, 7.39, 7.77]) {
        bar(mid, y, 1.68, width, .188, .367, steel);
        bar(mid, y - .076, 1.759, width, .054, .34, dark);
        bar(mid, y + .092, 1.759, width, .05, .34, rim);
      }
      for (let j = 0; j <= 8; j++) {
        const s = mid + (j / 8 - .5) * (width - .46);
        bar(s, 6.51, 1.629, .067, 2.69, .283, rim);
        bar(s, 7.46, .229, .069, .82, .183, rim);
        if (j === 8) continue;
        const w = (width - .46) / 8;
        bar(s + w / 2, 6.8, 1.692, w, .083, .084, rim, j % 2 ? 1.045 : -1.045);
      }
      for (const signSide of [-1, 1]) {
        sign(mid, DECK - .079, signSide, .44, .5, [(i * 84 + 3) / 512, 163 / 256, 78 / 512, 90 / 256]);
        if (i === 0 || i === 3 || i === 5) {
          sign(mid, DECK + .69, signSide, 2.5, .38, [3 / 512, (i === 3 ? 83 : 3) / 256, 506 / 512, 74 / 256]);
        }
      }
    }
  }

  function mesh(name, g, mat, shadow = true) {
    const m = new THREE.Mesh(g, mat);
    m.name = name;
    m.castShadow = shadow;
    m.receiveShadow = true;
    root.add(m);
  }
  mesh('ArgoDamPiers', cast.geometry(), pouredConcrete(weather));
  mesh('ArgoFloodgates', iron.geometry(), bridgeSteel(attribute('paint', 'vec3'), weather));
  mesh('ArgoBayNumbers', signs.geometry(), plates(), false);
  const beacons = new THREE.MeshStandardNodeMaterial({ color: 0xe39c33, roughness: .24 });
  beacons.emissiveNode = color(0xff8f38).mul(smoothstep(.3, 1.3, weather.uInteriorGlow).mul(5).add(.12));
  beacons.userData.snow = 0;
  mesh('ArgoMarkerLights', lights.geometry(), beacons, false);
  sluices(plan, waterLevel, mesh);
}

// A small curl of aerated water at the foot of each open gate. Its
// ends and tail sink into the native river, whose foam carries it on.
function sluices({ face, start, pitch, release }, level, mesh) {
  const pos = [], index = [], flow = [];
  const nx = 61, nz = 16;
  const drops = [], velocity = [];
  let seed = 527;
  const rand = () => ((seed = Math.imul(1664525, seed) + 1013904223 >>> 0) / 4294967296);
  for (let i = 0; i < release.length; i++) {
    const volume = release[i];
    if (!volume) continue;
    const mid = start + (i + .5) * pitch;
    // Fine spray, each drop on a short ballistic arc. No per-frame
    // uploads or particle list, and the tail ends below the pool.
    for (let j = 0; j < 245 * volume; j++) {
      const s = mid + (rand() - .5) * (pitch - 2.04);
      const [x, , z] = face.at(s, 0, 2.06 + rand() * .8);
      const radius = .006 + rand() ** 2 * .017, y = level(x, z);
      const height = Math.sqrt(volume) * (.31 + rand() ** 3 * .49), phase = rand();
      const speed = 1.86 + rand() * 1.51, u = rand() * 1.86 - .93;
      for (let k = 0; k < 2; k++) {
        const a = k ? face.tx : face.tz, b = k ? face.tz : -face.tx;
        drops.push(x - a * radius, y, z - b * radius, x + a * radius, y, z + b * radius, x, y + radius * 1.8, z);
        for (let v = 0; v < 3; v++) velocity.push(height, speed, u, phase);
      }
    }
    for (let j = 0; j <= nz; j++) {
      const v = j / nz, q = v - .33;
      const rise = .136 + volume * .285;
      for (let k = 0; k <= nx; k++) {
        const u = k / nx, edge = (2 * u - 1) ** 8;
        const s = mid + (u - .5) * (pitch - 1.52 + .85 * v);
        const r = 1.58 + v * (1.9 + volume * 1.03 + Math.cos(s * 2.38) * .12);
        const [x, , z] = face.at(s, 0, r);
        const bed = level(x, z);
        const swell = 1 + Math.sin(s * 3.13) * .075 + Math.sin(s * 6.76) * .088;
        const h = rise * (swell - q * q * 3.54) - edge * (rise + .24);
        const id = pos.length / 3;
        pos.push(x, bed + h, z);
        flow.push(s, r, (1 - edge) * rise);
        if (j && k) index.push(id - nx - 2, id - 1, id, id, id - nx - 1, id - nx - 2);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('jet', new THREE.Float32BufferAttribute(flow, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  const mat = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide });
  const jet = attribute('jet', 'vec3'), s = jet.x, r = jet.y;
  const t = r.sub(time.mul(2.86));
  const bore = sin(t.mul(5.57).add(s.mul(1.39))).mul(sin(s.mul(6.7).sub(t.mul(1.65))));
  const ripples = sin(t.mul(11.4).add(s.mul(8.1))).mul(.49).add(bore);
  mat.positionNode = positionLocal.add(vec3(0, ripples.mul(jet.z).mul(.221), 0));
  const run = vec3(s.mul(2.03), t.mul(1.24), time.mul(.59));
  const billow = mx_noise_float(run), streak = mx_noise_float(run.mul(vec3(4.23, 2.4, 1.3)));
  const spray = texture(gravel(), vec2(s.mul(.84), t.sub(positionLocal.y.mul(.71)).mul(.72)));
  const grit = spray.b.sub(.5), foam = spray.r.sub(.48);
  const white = smoothstep(-.32, .43, billow.add(streak.mul(.57)).add(grit.mul(.59)).add(bore.mul(.13)).sub(foam.mul(.24)));
  const aerated = mix(color(0x395c5e), color(0xccdedd), white);
  mat.colorNode = aerated.mul(grit.mul(.52).add(.98)).mul(smoothstep(1.74, 2.66, r).mul(.37).add(.63));
  mat.normalNode = bumpNormal(streak.mul(.026).add(foam.mul(-.006)).add(grit.mul(.004)).add(billow.mul(.052)));
  mat.roughnessNode = white.mul(.38).add(.39);
  mat.userData.snow = 0;
  mesh('ArgoDischarge', g, mat, false);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(drops, 3));
  geometry.setAttribute('launch', new THREE.Float32BufferAttribute(velocity, 4));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  geometry.boundingSphere.radius += 3;
  const mist = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, color: 0xc5d7d8, roughness: .81 });
  const v = attribute('launch', 'vec4');
  const duration = v.x.mul(8 / 9.81).sqrt();
  const age = time.div(duration).add(v.w).fract().mul(duration);
  const vy = duration.sub(age).mul(4.905);
  const dx = v.z.mul(face.tx).sub(v.y.mul(face.tz)), dz = v.z.mul(face.tz).add(v.y.mul(face.tx));
  mist.positionNode = positionLocal.add(vec3(dx, vy, dz).mul(age));
  mist.userData.snow = 0;
  mesh('ArgoSpray', geometry, mist, false);
}
