// A crossing mast and a movable gate. +X points out over the lane,
// toward the pivot, -Z toward approaching traffic.
import * as THREE from 'three/webgpu';
import { attribute, float, mix, smoothstep, texture, uv, vec3 } from 'three/tsl';
import { lettering, metalwork, print } from './metalwork.js';

const STEEL = 0xabb0af, EDGE = 0xbebfbb, BLACK = 0x191b1d, WHITE = 0xe7e5db;
const PAINT = { rough: .49, metal: .15 }, FILM = { rough: .39, shine: .88 };
const LENS_X = .389, LENS_Y = 2.46, LENS_Z = -.224;

function plates() {
  const { map, tile } = lettering('Crossing signs', 512, 256);
  const band = (ink) => tile(512, 80, (ctx, w, h) => {
    ctx.strokeStyle = '#232629'; ctx.lineWidth = 3;
    ctx.strokeRect(2, 2, w - 4, h - 4);
    if (ink) print(ctx, 'CROSSING', w / 2, h / 2, w * .9, h * .76, '#12171a');
    else {
      print(ctx, 'RAIL', w * .208, h / 2, w * .343, h * .72, '#12171a');
      print(ctx, 'ROAD', w * .792, h / 2, w * .36, h * .72, '#12171a');
    }
  });
  const rail = band(false), crossing = band(true);
  const notice = tile(192, 96, (ctx, w, h) => {
    ctx.strokeStyle = '#f2f3ec'; ctx.lineWidth = 4;
    ctx.strokeRect(3, 3, w - 6, h - 6);
    print(ctx, 'KEEP CLEAR', w / 2, h * .34, w * .81, h * .29, '#fff');
    print(ctx, 'OF TRACKS', w / 2, h * .7, w * .75, h * .26, '#fff');
  });
  return { map, rail, crossing, notice };
}

function mast(signs) {
  const b = metalwork();
  b.box(.57, .34, .56, 0, .12, 0, 0x8e8a81, { rough: .9 });
  b.box(.38, .07, .38, 0, .314, 0, 0x61615f);
  b.rod([0, .33, 0], [0, 4.23, 0], .078, STEEL, undefined, 12, .065);
  for (const y of [.42, 1.42, 2.34, 2.55, 3.49, 3.77, 4.14]) {
    b.rod([0, y - .042, 0], [0, y + .042, 0], y < .5 ? .12 : .092, 0x717576, undefined, 10);
  }
  // Clamshell drive, cast mounting foot, access lid and pivot hub.
  b.box(.53, .49, .34, .132, 1.07, -.01, 0x858783);
  b.box(.57, .045, .398, .129, 1.325, -.01, EDGE);
  b.box(.42, .366, .027, .13, 1.067, -.183, 0x565858);
  b.box(.401, .347, .034, .13, 1.067, -.19, STEEL);
  b.rod([.35, 1.05, -.229], [.35, 1.05, .354], .106, 0x5c6164, undefined, 14);
  b.rod([.35, 1.05, -.247], [.35, 1.05, -.225], .065, EDGE, undefined, 8);
  b.box(.317, .174, .032, 0, 1.735, -.084, 0x164267, PAINT);
  b.face([.158, 1.65, -.102], [-.158, 1.65, -.102], [-.158, 1.82, -.102], [.158, 1.82, -.102],
    0x164267, PAINT, signs.notice);
  for (const x of [-.14, .14]) for (const z of [-.14, .14]) {
    b.rod([x, .34, z], [x, .402, z], .024, EDGE);
  }
  // Twin signal heads with separate lamp glass, visors and back plates.
  b.rod([-.58, LENS_Y, 0], [.58, LENS_Y, 0], .045, STEEL);
  for (const x of [-LENS_X, LENS_X]) {
    const drum = (a, c, r, hex, tip = r) =>
      b.rod([x, LENS_Y, a], [x, LENS_Y, c], r, hex, PAINT, 18, tip);
    drum(.065, -.137, .092, 0x34383a, .169);
    drum(-.139, -.17, .237, BLACK);
    drum(-.171, -.2, .177, 0x454649, .154);
    drum(-.2, LENS_Z + .002, .148, BLACK);
    const arc = (r, z) => Array.from({ length: 13 }, (_, k) => {
      const a = (k / 12 - .5) * 3.4;
      return [x + Math.sin(a) * r, LENS_Y + Math.cos(a) * r, z - (z < -.3 ? .061 * Math.cos(a) : 0)];
    });
    b.skin([arc(.166, -.175), arc(.166, -.39)], BLACK, PAINT, false);
    b.skin([arc(.166, -.39), arc(.159, -.388)], 0x515353, PAINT, false);
  }
  // Bell and finial.
  b.rod([0, 4.12, 0], [0, 4.29, 0], .163, 0x363839, PAINT, 16, .129);
  b.rod([0, 4.289, 0], [0, 4.354, 0], .13, BLACK, PAINT, 16, .049);
  for (const s of [1, -1]) {
    const z = s > 0 ? -.096 : -.13, a = s * .568;
    b.box(1.67, .237, .029, 0, 3.506, z, WHITE, FILM, a);
    const p = (x, y) => [x * Math.cos(a) - y * Math.sin(a), 3.506 + x * Math.sin(a) + y * Math.cos(a), z - .016];
    b.face(p(.83, -.115), p(-.83, -.115), p(-.83, .115), p(.83, .115), WHITE, FILM,
      s > 0 ? signs.rail : signs.crossing);
  }
  return b.geometry();
}

function arm() {
  const b = metalwork();
  b.box(.17, .198, .088, .028, 0, 0, 0x848483);
  b.box(.052, .35, .147, -.063, 0, 0, 0x4a4e50);
  b.box(.96, .128, .07, .52, 0, 0, WHITE, FILM);
  for (let i = 0; i < 6; i++) {
    const x = .062 + .155 * i;
    for (const z of [-.036, .036]) {
      b.face([x, -.064, z], [x + .075, -.064, z], [x + .096, .064, z], [x + .021, .064, z], 0xba1619, FILM);
    }
  }
  for (const x of [.317, .642, .985]) {
    b.box(.025, .034, .078, x, .077, 0, BLACK);
    b.box(.02, .069, .067, x, .125, 0, 0xaf1006, FILM);
  }
  return b.geometry();
}

function surface(weather, map) {
  const m = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide });
  const f = attribute('finish', 'vec4');
  const ink = texture(map);
  const base = mix(attribute('color', 'vec3'), ink.rgb, ink.a);
  m.colorNode = base;
  m.roughnessNode = f.x.sub(weather.uRoadWetness.mul(.18));
  m.metalnessNode = f.y;
  m.emissiveNode = base.mul(f.w).mul(weather.uInteriorGlow).mul(.142);
  m.userData.snow = .23;
  return m;
}

export function crossingHardware(group, posts, weather, upAngle) {
  const signs = plates(), mat = surface(weather, signs.map);
  const put = (name, geo, m, n) => {
    const mesh = new THREE.InstancedMesh(geo, m, n);
    mesh.name = name;
    mesh.castShadow = mesh.receiveShadow = m === mat;
    group.add(mesh);
    return mesh;
  };
  const post = put('CrossingGates', mast(signs), mat, posts.length);
  post.userData.cullDistance = 375;
  const armMesh = put('CrossingArms', arm(), mat, posts.length);
  const lens = new THREE.MeshBasicNodeMaterial();
  const p = uv().sub(.5);
  const led = smoothstep(.14, .49, p.mul(19).fract().sub(.5).length()).oneMinus();
  const glow = smoothstep(.395, .5, p.length()).oneMinus();
  lens.colorNode = vec3(glow.mul(float(.71).add(led.mul(.81))));
  const lampMesh = put('CrossingLamps', new THREE.CircleGeometry(.132, 20), lens, posts.length * 2);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), v = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0), zAxis = new THREE.Vector3(0, 0, 1), one = new THREE.Vector3(1, 1, 1), sc = new THREE.Vector3();
  const OFF = new THREE.Color(0x460f0b), ON = new THREE.Color(0xff3020).multiplyScalar(9);
  function placeArm(i, angle) {
    const p = posts[i];
    q.setFromAxisAngle(up, p.yaw).multiply(q2.setFromAxisAngle(zAxis, angle));
    v.set(.35, 0, .29).applyAxisAngle(up, p.yaw);
    armMesh.setMatrixAt(i, m.compose(v.set(p.x + v.x, p.y + 1.05, p.z + v.z), q, sc.set(p.len, 1, 1)));
  }
  posts.forEach((p, i) => {
    q.setFromAxisAngle(up, p.yaw);
    post.setMatrixAt(i, m.compose(v.set(p.x, p.y, p.z), q, one));
    q2.copy(q).multiply(new THREE.Quaternion().setFromAxisAngle(up, Math.PI));
    for (const side of [0, 1]) {
      v.set(side ? LENS_X : -LENS_X, LENS_Y, LENS_Z).applyQuaternion(q);
      v.set(p.x + v.x, p.y + v.y, p.z + v.z);
      lampMesh.setMatrixAt(i * 2 + side, m.compose(v, q2, one));
      lampMesh.setColorAt(i * 2 + side, OFF);
    }
    placeArm(i, upAngle);
  });
  // A single changing instance set spans the whole city. Account for
  // the extended barriers as well as their upright position.
  armMesh.computeBoundingSphere();
  armMesh.boundingSphere.radius += 10;
  return { placeArm, armMesh, lampMesh, ON, OFF };
}
