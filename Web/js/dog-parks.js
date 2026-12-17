// Run outlines live next to the arrivals so the map doesn't pull in Three.
// Build the rails and collision from the *same* spans, in absolute metres.
// The chain link shares the ball diamonds' procedural weave. No new atlas.
import * as THREE from 'three/webgpu';
import { groundHeight } from './terrain.js';
import { LIFT } from './ground-lifts.js';
import { chainLinkMaterial } from './ball-diamonds.js';
import { metalwork } from './metalwork.js';
import { DOG_PARKS, GATE_HALF as HALF, GATE_DEPTH as BAY } from './dog-park-sites.js';

const H = 1.44;
const steel = 0x808d8d, sleeve = 0x687575, pine = 0x225448;
const yAt = (x, z) => groundHeight(x, z) + LIFT.lawn;

function solid(colliders, x, z, yaw, hx, hz, y, h) {
  const cs = Math.cos(yaw), sn = Math.sin(yaw);
  const ex = Math.abs(cs) * hx + Math.abs(sn) * hz, ez = Math.abs(cs) * hz + Math.abs(sn) * hx;
  const c = { minX: x - ex, maxX: x + ex, minZ: z - ez, maxZ: z + ez, minY: y - .25, maxY: y + h,
    obb: { cx: x, cz: z, hx, hz, cs, sn }, thin: true };
  colliders.push(c);
  return c;
}

function part(group, geometry, material, name, shade = true) {
  const m = new THREE.Mesh(geometry, material);
  m.name = name;
  m.castShadow = shade;
  m.receiveShadow = true;
  group.add(m);
  return m;
}

// Face the rules out toward arriving walkers, the bag station into the
// run. Everything is baked into the same vertex-coloured hardware mesh.
function entrance(b, colliders, site, x, z, rules) {
  const y = yAt(x,z), dir = rules ? -1 : 1;
  const sn = site.fx*dir, cs = site.fz*dir;
  const point = (u,v,w) => [x+cs*u+sn*w, y+v, z-sn*u+cs*w];
  const panel = (u,v,w,width,height,depth,color) => {
    const ring = d => [point(u-width/2,v-height/2,d), point(u+width/2,v-height/2,d),
      point(u+width/2,v+height/2,d), point(u-width/2,v+height/2,d)];
    const front = ring(w+depth/2);
    if (depth) {
      const back = ring(w-depth/2);
      b.skin([back,front],color);
      b.cap(back,color,undefined,true);
    }
    b.cap(front,color);
  };
  const bone = 0xf3f0dc, enamel = 0x216044, dark = 0x102f2a;
  const height = rules ? 1.76 : 1.48;
  b.rod(point(0,-.16,0),point(0,height-.05,0),.041,sleeve,undefined,8);
  if (rules) {
    panel(0,1.40,.06,.50,.72,.035,steel);
    panel(0,1.40,.08,.476,.696,0,bone);
    panel(0,1.64,.084,.45,.16,0,pine);
    // Five small block letters cut out of the green header.
    const letters = [0b111_101_111_110_101,0b101_101_101_101_111,0b100_100_100_100_111,
      0b111_100_110_100_111,0b111_100_111_001_111]; // RULES, 3 by 5
    for (let k = 0; k < letters.length; k++) for (let j = 0; j < 15; j++) {
      if (letters[k] & (1 << (14-j))) panel((k-2)*.079+(j%3-1)*.019,
        1.64+(2-Math.floor(j/3))*.021,.088,.019,.021,0,bone);
    }
    for (let j = 0; j < 3; j++) {
      const h = 1.471-j*.145;
      panel(-.164,h,.084,.047,.047,0,enamel);
      panel(.038,h+.012,.084,.29,.015,0,pine);
      panel(.009-j*.017,h-.026,.084,.232-j*.034,.012,0,sleeve);
    }
    panel(0,1.09,.084,.438,.023,0,enamel);
  } else {
    // Donation box with a rolled rain lip, a bundle showing in the slot
    // and a separate hinged, tapered bin below it.
    panel(0,1.24,.131,.368,.434,.156,enamel);
    panel(0,1.456,.14,.404,.044,.206,pine);
    panel(0,1.349,.214,.29,.073,0,bone);
    panel(0,1.178,.214,.244,.083,0,0x101f1e);
    panel(.014,1.139,.222,.106,.112,.009,0xc5d7c6);
    panel(.028,1.102,.23,.077,.086,.008,0xe0eadc);
    const center = point(0,0,.289);
    const post = (low,high,r,color,top=r) =>
      b.rod([center[0],y+low,center[2]],[center[0],y+high,center[2]],r,color,undefined,16,top);
    post(.09,.708,.207,enamel,.252);
    post(.655,.716,.26,dark);
    post(.716,.775,.276,pine,.251);
    post(.775,.82,.251,enamel,.134);
    panel(0,.836,.29,.144,.043,.05,dark);
    panel(0,.69,.542,.126,.064,.048,steel);
  }
  const c = solid(colliders,x+sn*(rules ? .03 : .25),z+cs*(rules ? .03 : .25),
    Math.atan2(sn,cs),rules ? .25 : .28,rules ? .07 : .32,y,height);
  c.dogFixture = true;
}

function waterDish(b, x, y, z) {
  // Rolled stainless rim on a dark non-slip foot. Inner lip, then water.
  const profile = [[.19,-.024],[.19,.012],[.185,.022],[.161,.09],[.17,.1],
    [.166,.112],[.149,.113],[.142,.103],[.14,.084],[0,.084]];
  const ring = (r, h) => Array.from({ length: 28 }, (_, j) => {
    const a = 2 * Math.PI * j / 28;
    return [x + r * Math.sin(a), y + h, z + r * Math.cos(a)];
  });
  for (let i = 1; i < profile.length - 1; i++) {
    b.skin([ring(...profile[i - 1]), ring(...profile[i])], i < 3 ? 0x223838 :
      i === 4 || i === 7 ? 0x6f797f : 0xc7d1ce);
  }
  b.cap(ring(.14, .085), 0x7facb4);
}

// A sawn log resting on two half-rounds, with cut ends and bark ridges.
// All dimensions, including the supports, follow the local cross slope.
function timber(b, colliders, x, z, yaw, high) {
  const cs = Math.cos(yaw), sn = Math.sin(yaw), half = high ? 1.44 : 1.18;
  const h = high ? .40 : .26, r = high ? .155 : .13;
  const p = (u, v, w) => {
    const a = x + u * cs + w * sn, c = z - u * sn + w * cs;
    return [a, yAt(a, c) + v, c];
  };
  for (const a of [-1, 1]) {
    const u = a * half * .72;
    b.rod(p(u, -.1, 0), p(u, h, 0), .12, 0x5e422f, undefined, 11);
    for (let i = 0; i < 4; i++) {
      const d = half + .0015 * i;
      b.rod(p(a * d, h, 0), p(a * (d + .002), h, 0), r * (.96 - .22 * i),
        i & 1 ? 0xb18150 : 0xd0a670, undefined, 21);
    }
  }
  const n = 24, ys = yAt(x, z), ends = [];
  for (const a of [-half, half]) {
    ends.push(Array.from({ length: n }, (_, i) => {
      const t = i / n * 2 * Math.PI, rad = r * (1 + .04 * Math.sin(13 * t));
      return p(a, h + rad * Math.cos(t), rad * Math.sin(t));
    }));
  }
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    b.face(ends[0][i], ends[0][j], ends[1][j], ends[1][i], [0x69503c, 0x553d2c, 0x674933, 0x755843, 0x563a28][i % 5]);
  }
  solid(colliders, x, z, yaw, half, r, ys, h + r).dogLog = true;
}

// Indexed ribbon per span. The u coordinate is in metres and continues
// through changes of grade so there's no seam beside a line post.
function fabric() {
  const pos = [], uv = [], indices = [];
  return {
    span(a, b, u, v, height) {
      const i = pos.length / 3;
      pos.push(a[0], a[1], a[2], b[0], b[1], b[2],
        b[0], b[1] + height, b[2], a[0], a[1] + height, a[2]);
      uv.push(u, 0, v, 0, v, height, u, height);
      indices.push(i, i + 1, i + 2, i + 2, i + 3, i);
    },
    geometry() {
      const g = new THREE.BufferGeometry();
      g.setIndex(indices);
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.computeVertexNormals();
      return g;
    }
  };
}

function gateLeaf() {
  const b = metalwork(), w = HALF - .058, h = H - .14;
  for (const x of [0, w]) b.rod([x,0,0], [x,h,0], .026, steel, undefined, 10);
  for (const y of [0,h]) b.rod([0,y,0], [w,y,0], .025, steel, undefined, 10);
  b.rod([.02,.04,0], [w-.02,h-.04,0], .014, sleeve);
  for (const y of [.18,h-.18]) {
    b.rod([-.045,y,0], [.04,y,0], .031, sleeve);
    b.rod([0,y-.07,0], [0,y+.07,0], .037, sleeve);
  }
  b.box(.09,.16,.075,w-.02,h*.7,0,pine);
  b.rod([w-.125,h*.7,.046], [w+.053,h*.7,.046], .018, 0xd4d6cb);
  const mesh = fabric();
  mesh.span([0,0,0],[w,0,0],0,w,h);
  return { frame: b.geometry(), weave: mesh.geometry() };
}

function buildRun(scene, site, colliders, pipe, metal, trim, link, leaf) {
  const group = new THREE.Group();
  group.name = site.name;
  const { ring, fx, fz, gateX: gx, gateZ: gz } = site;
  const yaw = Math.atan2(fx, fz);
  const frames = [], fabricRoll = fabric(), detail = metalwork(), gates = [];
  const yAxis = new THREE.Vector3(0, 1, 0), axis = new THREE.Vector3();
  const mid = new THREE.Vector3(), scale = new THREE.Vector3(), q = new THREE.Quaternion();
  function tube(x, y, z, bx, by, bz, r) {
    axis.set(bx - x, by - y, bz - z);
    scale.set(r, axis.length(), r);
    q.setFromUnitVectors(yAxis, axis.normalize());
    frames.push(new THREE.Matrix4().compose(mid.set((x+bx)*.5, (y+by)*.5, (z+bz)*.5), q, scale));
  }
  function span(x, z, bx, bz) {
    const dx = bx - x, dz = bz - z, len = Math.hypot(dx, dz);
    const count = Math.max(1, Math.ceil(len / 3.15)), w = len / count;
    const turn = Math.atan2(-dz, dx);
    let a = [x, yAt(x, z), z];
    for (let j = 0; j < count; j++) {
      const u = x + dx * (j + 1) / count, v = z + dz * (j + 1) / count;
      const b = [u, yAt(u, v), v];
      fabricRoll.span(a, b, j * w, (j + 1) * w, H);
      tube(a[0], a[1] - .16, a[2], a[0], a[1] + H + .055, a[2], j ? .032 : .043);
      tube(a[0], a[1] + H, a[2], u, b[1] + H, v, .022);
      solid(colliders, (a[0]+u)*.5, (a[2]+v)*.5, turn, w*.5, .052, (a[1]+b[1])*.5, H+.02).dogFence = true;
      a = b;
    }
  }
  const xAt = (u, v) => gx + fz*u + fx*v, zAt = (u, v) => gz - fx*u + fz*v;
  span(ring[0], ring[1], xAt(-HALF, 0), zAt(-HALF, 0));
  span(xAt(HALF, 0), zAt(HALF, 0), ring[2], ring[3]);
  for (let i = 2; i < ring.length; i += 2) {
    const j = (i + 2) % ring.length;
    span(ring[i], ring[i + 1], ring[j], ring[j + 1]);
  }
  for (const side of [-HALF, HALF]) span(xAt(side, 0), zAt(side, 0), xAt(side, BAY), zAt(side, BAY));
  for (const v of [0, BAY]) {
    const cx = xAt(0, v), cz = zAt(0, v);
    const leaves = [];
    for (const s of [-1, 1]) {
      const x = xAt(s * HALF, v), z = zAt(s * HALF, v), y = yAt(x, z);
      detail.rod([x,y-.1,z], [x,y+H+.1,z], .056, pine, undefined, 12);
      detail.rod([x,y+H+.1,z], [x,y+H+.135,z], .063, sleeve, undefined, 12, .034);
      const hinge = new THREE.Group();
      hinge.rotation.y = s < 0 ? yaw : yaw + Math.PI;
      hinge.position.set(xAt(s*(HALF-.042), v), yAt(cx, cz) + .083, zAt(s*(HALF-.042), v));
      part(hinge, leaf.frame, trim, 'Latch');
      part(hinge, leaf.weave, link, 'Gate mesh', false);
      group.add(hinge);
      leaves.push(hinge);
    }
    // A pedestrian opening. Keep cars outside even when both gates swing.
    const gate = solid(colliders, cx, cz, yaw, HALF, .045, yAt(cx,cz), H);
    gate.stepOn = vehicleBarrier;
    gate.dogGate = true;
    gates.push({ cx, cz, direction: v ? -1 : 1, leaves, open: 0 });
  }
  const rails = new THREE.InstancedMesh(pipe, metal, frames.length);
  for (let i = 0; i < frames.length; i++) rails.setMatrixAt(i, frames[i]);
  rails.name = 'Dog park rails';
  rails.castShadow = rails.receiveShadow = true;
  group.add(rails);
  part(group, fabricRoll.geometry(), link, 'Dog park links', false);
  const x = xAt(-1.83, BAY + .78), z = zAt(-1.83, BAY + .78);
  waterDish(detail, x, yAt(x,z), z);
  entrance(detail, colliders, site, xAt(2.45,-.176), zAt(2.45,-.176), true);
  entrance(detail, colliders, site, xAt(-2.89,.175), zAt(-2.89,.175), false);
  for (let i = 0; i < site.logs.length; i++) timber(detail, colliders, ...site.logs[i], i === 1);
  part(group, detail.geometry(), trim, 'Dog run hardware');
  scene.add(group);
  return { group, gates, yaw, site };
}
function vehicleBarrier(x, z, y, mode) {
  return mode === 'person' || mode === 'dog';
}

export function buildDogParks(scene, colliders) {
  const pipe = new THREE.CylinderGeometry(1, 1, 1, 8);
  const metal = new THREE.MeshStandardNodeMaterial({ color: steel, metalness: .48, roughness: .48 });
  const trim = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: .62 });
  const link = chainLinkMaterial(), leaf = gateLeaf();
  const runs = DOG_PARKS.map(site => buildRun(scene, site, colliders, pipe, metal, trim, link, leaf));
  function update(dt, here, onFoot, human) {
    for (let i = 0; i < runs.length; i++) {
      const run = runs[i], p = run.site;
      run.group.visible = here.x > p.minX-245 && here.x < p.maxX+245 && here.z > p.minZ-245 && here.z < p.maxZ+245;
      if (!run.group.visible) continue;
      for (let j = 0; j < 2; j++) {
        const g = run.gates[j];
        const d = onFoot ? Math.min(Math.hypot(here.x-g.cx, here.z-g.cz),
          human ? Math.hypot(human.x-g.cx, human.z-g.cz) : Infinity) : Infinity;
        const goal = d < 3.2 ? 1 : d > 3.8 ? 0 : g.open;
        if (g.open === goal) continue;
        g.open += Math.max(-dt*2.8, Math.min(dt*6, goal - g.open));
        const a = g.open * g.open * (3 - 2 * g.open) * 1.55 * g.direction;
        g.leaves[0].rotation.y = run.yaw - a;
        g.leaves[1].rotation.y = run.yaw + Math.PI + a;
        // Only the moving hinges need fresh transforms in the frozen city.
        g.leaves[0].updateMatrixWorld();
        g.leaves[1].updateMatrixWorld();
      }
    }
  }
  return { update, runs, hardwareMaterial: trim };
}
