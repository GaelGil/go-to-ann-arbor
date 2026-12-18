// Driver's eye and instrument case in the locomotive frame, in metres.
// The same transforms also work with the rear push-pull unit reversed.
import * as THREE from 'three/webgpu';
import { DARK, INK, GASKET, IRON, STEEL, GLOW, PANEL } from './rail-parts.js';

const seats = {
  charger: { x: -.581, y: 3.445, z: 8.526 },
  diesel: { x: -.642, y: 3.548, z: 5.937 }
};
export { seats as CAB_EYES };

// Backlit instrument faces share the train's lettering atlas. The
// graduations and numerals stay stable at shallow angles in motion.
function bezel(b, a, x, y, z, s) {
  const ring = (d0, d1, r, hex, f) => b.rod([x, y, z - d0], [x, y, z - d1], r, hex, f, 24);
  ring(0, .036, .103, 0x494e51, STEEL);
  ring(.036, .04, .094, INK, GASKET);
  if (!a.dial) a.dial = a.tile(144, 144, (c, w, h) => {
    c.translate(w / 2, h / 2);
    c.strokeStyle = '#e2efde';
    c.fillStyle = '#d4e4d8';
    c.font = 'bold 12px Arial';
    c.textAlign = 'center';
    c.fillText('PSI', 0, 34);
    for (let i = -12; i <= 12; i++) {
      const dx = Math.sin(i * .196), dy = -Math.cos(i * .196), r = i % 4 ? 58 : 52;
      c.lineWidth = i % 4 ? 2 : 3;
      c.beginPath(); c.moveTo(dx * r, dy * r); c.lineTo(dx * 65, dy * 65); c.stroke();
      if (!(i % 4)) c.fillText('' + (i + 12) * 5, dx * 38, dy * 38 + 5);
    }
  });
  plaque(b, x, y, z - .041, .179, .179, a.dial);
  const h = s > 0 ? .452 : -.517;
  b.rod([x, y, z - .045], [x + .071 * h, y + .064, z - .045], .005, 0xf1a541, GLOW, 6, .002);
  ring(.042, .048, .012, 0x95938c, STEEL);
}

function plaque(b, x, y, z, w, h, art) {
  const u = x + w / 2, v = x - w / 2, lo = y - h / 2, hi = y + h / 2;
  b.face([u, lo, z], [v, lo, z], [v, hi, z], [u, hi, z], 0x161a1c, GLOW, art);
}

export function cabInterior(b, a, kind, full) {
  const { x, y, z } = seats[kind];
  const steel = 0x494e51, vinyl = 0x363b3d;
  const freight = kind === 'diesel';
  const mid = y - .508, front = z + .837;
  b.box(2.758, .146, 2.837, 0, y - 1.28, z - .216, 0x44403c, GASKET);
  // Keep the console entirely behind the glazing, including the
  // sloping shoulders of the nose and the short hood on freight.
  b.box(2.645, .772, .347, 0, mid - .294, z + 1.037, vinyl, IRON);
  b.box(2.673, .044, .425, 0, mid + .093, z + 1.024, 0x27292b, GASKET);
  b.box(2.731, .171, .068, 0, mid + .014, z + .859, vinyl, IRON);
  b.box(2.659, .063, .319, 0, mid - .192, z + .732, DARK, GASKET);
  if (!freight) b.box(2.202, .049, .502, 0, mid + .093, z + 1.46, 0x292d31, GASKET);
  b.box(.808, .339, .101, x, mid, front + .045, 0x363d43, IRON);
  b.box(.775, .292, .047, x, mid, front, INK, GASKET);
  b.box(.842, .027, .122, x, mid + .162, z + .835, DARK, GASKET);
  b.box(.545, .349, .126, x + .701, mid, front + .046, 0x282628, IRON);
  b.box(.569, .706, .376, x - .466, y - .986, z + .394, DARK, IRON);
  b.box(.146, .01, .319, x - .421, y - .628, z + .432, INK, GASKET);
  // Air gauges, throttle quadrant, annunciators and vent.
  for (const s of [-1, 1]) {
    const u = x + .701 + s * .123;
    bezel(b, a, u, mid + .051, front - .016, s);
    plaque(b, u, mid - .074, front - .02, .152, .022, a.label(s > 0 ? 'BRAKE PIPE' : 'MAIN RES', '#d1cec2', 96, 24));
    if (full) {
      for (const sy of [-1, 1]) {
        const px = x + s * .373, py = mid + sy * .122;
        b.rod([px, py, front - .023], [px, py, front - .03], .0097, 0x777f82, STEEL);
        b.box(.012, .003, .007, px, py, front - .028, INK, IRON, s * .46);
      }
      for (let i = -1; i <= 1; i++) b.box(.032, .042, .04, x + s * .354, mid + i * .064,
        front - .023, i === -1 ? 0x76452d : steel, PANEL);
    }
    b.rod([x - .421, y - .664, z + .43 + s * .077],
      [x - .421, y - .383, z + .431 + s * .114], .023, 0xa29d8c, STEEL);
    b.rod([x - .498, y - .38, z + .43 + s * .114],
      [x - .36, y - .38, z + .431 + s * .114], .037, s > 0 ? 0x853522 : INK, PANEL, 12);
    b.rod([x - .468, y - .38, z + .43 + s * .114],
      [x - .45, y - .38, z + .43 + s * .114], .038, 0x7a7875, STEEL, 12);
    // High-backed seats, bolsters and a clear aisle.
    const sx = s * Math.abs(x);
    b.box(.575, .849, .165, sx, y - .359, z - .537, 0x31383e, PANEL);
    b.box(.432, .288, .201, sx, y + .101, z - .532, 0x26292f, PANEL);
    b.box(.569, .139, .688, sx, y - .757, z - .184, 0x3f4344, GASKET);
    b.rod([sx, y - 1.24, z - .241], [sx, y - .8, z - .241], .121, DARK, IRON);
    const ceiling = freight ? 3.951 : 4.036;
    b.box(.984, .112, .557, sx, ceiling - .059, z + .536, vinyl, IRON);
    b.box(1.097, .039, .167, sx, ceiling - .106, z + .879, 0x303435, GASKET);
    b.rod([sx - .435, ceiling - .119, z + .893], [sx + .435, ceiling - .119, z + .893], .011, steel);
  }
  b.box(.663, .181, .052, .855, y - .459, z + .806, INK, IRON);
  for (let i = 0; i < 4; i++) b.box(.618, .012, .054, .855, y - .386 - .042 * i, z + .788, steel);
  for (let i = 0; i < 7; i++) {
    b.box(.046, .023, .034, x + .511 + i * .064, mid - .13, front - .015, i < 3 ? 0x98cbba : i === 4 ? 0xdf9c37 : 0x333d40, GLOW);
  }
}

// A small display, only redrawn when the reading changes. Reuse it
// between the two driving ends instead of making a screen per car.
export function cabDisplay(train) {
  const canvas = document.createElement('canvas');
  canvas.width = 384; canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const map = new THREE.CanvasTexture(canvas);
  map.name = 'Cab speedometer';
  map.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshBasicNodeMaterial({ map, toneMapped: false });
  const g = new THREE.PlaneGeometry(.629, .215);
  g.userData.shared = true;
  const dial = new THREE.Mesh(g, mat);
  dial.name = 'Cab instrument';
  const max = Math.round(train.drive.top * 2.237);
  let last = NaN;
  function read(value) {
    const speed = Math.round(Math.abs(value * 2.237));
    const code = speed * 2 + (value < -.2 ? 1 : 0);
    if (last === code) return;
    last = code;
    ctx.fillStyle = '#0f1b24'; ctx.fillRect(0, 0, 384, 128);
    const text = (s, size, x, y, ink) => {
      ctx.fillStyle = ink; ctx.font = 'bold ' + size + 'px Arial';
      ctx.fillText(s, x, y);
    };
    ctx.textAlign = 'right';
    text(String(speed), 83, 126, 94, '#def8ff');
    ctx.textAlign = 'left';
    text('MPH', 22, 136, 93, '#7fcbcc');
    text(value < -.2 ? 'REV' : 'SPEED', 17, 136, 42, '#9aa9af');
    text(train.pushPull ? 'MICHIGAN' : 'FREIGHT', 18, 240, 38, '#a8bcc4');
    text('MAX', 17, 239, 92, '#7c9ba6');
    text(String(max), 42, 292, 92, '#e9bf72');
    ctx.fillStyle = '#305365'; ctx.fillRect(19, 109, 346, 6);
    ctx.fillStyle = '#9dd5bc'; ctx.fillRect(19, 109, 346 * Math.min(1, speed / max), 6);
    map.needsUpdate = true;
  }
  function attach(car) {
    if (dial.parent === car.mesh) return;
    const sign = car.reverse ? -1 : 1, p = seats[car.kind];
    dial.rotation.y = sign > 0 ? Math.PI : 0;
    dial.position.set(sign * p.x, p.y - .508, sign * (p.z + .812));
    car.mesh.add(dial);
  }
  attach(train.cars[0]);
  dial.visible = false;
  return () => {
    dial.visible = !!train.driven;
    if (!dial.visible) return;
    attach(train.cars[0]);
    read(train.v);
  };
}

export function cabView(train, eye, target, yaw, pitch, back) {
  // Look out of the opposite cab on a push-pull set. A freight has
  // only one driving end, so look out over its rear coupling.
  const car = back ? train.cars.at(-1) : train.cars[0];
  if (!car?.mesh.visible) return false;
  const seat = seats[car.kind], sign = seat && !car.reverse ? 1 : -1;
  if (seat) eye.set(sign * seat.x, seat.y, sign * seat.z);
  else eye.set(0, 2.946, -car.L * .5 - .773);
  eye.applyQuaternion(car.mesh.quaternion).add(car.mesh.position);
  target.set(sign * Math.sin(yaw), -.056 - Math.sin(pitch) * .78, sign * Math.cos(yaw))
    .applyQuaternion(car.mesh.quaternion).multiplyScalar(42).add(eye);
  return true;
}

// Above the track the normal chase boom can end up on a street,
// or inside its beams. Mark those spans once, while the survey is
// resident. Blend by distance so a stop or reversal is continuous.
export function roofFollow(train, deckTop) {
  const rail = train.path.rail, spans = [];
  for (let i = 0; i < rail.d.length; i++) {
    if (deckTop(rail.x[i], rail.z[i]) - rail.y[i] < 3) continue;
    const prev = spans.at(-1);
    if (prev && rail.d[i] <= prev.end + 12) prev.end = rail.d[i];
    else spans.push({ start: rail.d[i], end: rail.d[i] });
  }
  const roof = new THREE.Vector3(), gaze = new THREE.Vector3();
  return (eye, target, yaw, back) => {
    const loco = train.cars[0], m = loco.mesh;
    if (!m.visible) return;
    const dir = loco.reverse ? -1 : 1;
    const dx = m.position.x - eye.x, dz = m.position.z - eye.z;
    const radius = Math.hypot(dx, dz);
    // A zoomed-in view directly behind the locomotive must still
    // clear the coach roof or the next diesel.
    const axis = m.rotation.y;
    if (Math.abs(dx * Math.cos(axis) - dz * Math.sin(axis)) < 1.95) {
      eye.y = Math.max(eye.y, m.position.y + 5.34);
    }
    const s = train.s - train.dir * loco.L * .5;
    const boom = (back ? 1 : -1) * train.dir * Math.cos(yaw) * radius;
    let gap = Infinity;
    for (const span of spans) {
      gap = Math.min(gap, Math.max(span.start - s - Math.max(0, boom), s - span.end + Math.min(0, boom)));
    }
    if (gap >= 57) return;
    const k = THREE.MathUtils.smoothstep(57 - gap, 0, 40);
    roof.set(0, 4.93, dir * 2.1).applyQuaternion(m.quaternion).add(m.position);
    const forward = (back ? -1 : 1) * dir;
    gaze.set(Math.sin(yaw) * forward * 23, -.94, Math.cos(yaw) * forward * 23)
      .applyQuaternion(m.quaternion).add(roof);
    eye.lerp(roof, k);
    target.lerp(gaze, k);
  };
}
