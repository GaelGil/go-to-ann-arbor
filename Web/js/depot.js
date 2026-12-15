// The low brick station on Depot Street. Waiting room at platform
// level, clerestory all around, wide eaves over the entrance. The old
// dark strip on the track side becomes a through route to the coaches.
import * as THREE from 'three/webgpu';
import { metalwork } from './metalwork.js';
import {
  Y, C, S, stationGeometry, stationPlan, stationPoint, signs,
  left, right, rear, front, entrance, back, west, east, edge, ends
} from './depot-site.js';
import { stationArt } from './depot-art.js';
import {
  depotMaterial, depotShadows, brick, ceiling, enamel, paperSign, fabric, lamp, paving, roofing, tactile, tile, wood, zinc
} from './depot-surface.js';

const iron = 0x313537, ivory = 0xe5dfce, sandstone = 0xbcb5a4, bronze = 0x574b3f;
const navy = 0x153453, black = 0x19222b, steel = 0xacada8, amber = 0xffc541;
const earth = 0x915038, fir = 0xaf7550, warm = 0xffdfa5;
const mid = (rear + front) / 2;
const ring = (x0, z0, x1, z1) => [[x0, z0], [x0, z1], [x1, z1], [x1, z0]].map(([x, z]) => stationPlan(x, z));
const jamb = .76;

function placard(b, art, x, y, z, w, h, dir, finish = enamel) {
  b.box(w + .074, h + .074, .075, x, y, z, black, zinc);
  const l = x - dir * w / 2, r = x + dir * w / 2, d = z + dir * .039;
  b.face([l, y - h / 2, d], [r, y - h / 2, d], [r, y + h / 2, d], [l, y + h / 2, d], navy, finish, art);
}

function gallery(b, art, x, y, z, dir, w = 1.05, h = 1.45, finish = paperSign) {
  b.box(.07, h + .11, w + .11, x, y, z, bronze, zinc);
  const l = z + dir * w / 2, r = z - dir * w / 2, a = x + dir * .038;
  b.face([a, y - h / 2, l], [a, y - h / 2, r], [a, y + h / 2, r], [a, y + h / 2, l], ivory, finish, art);
}

// The bronze kick plate, glass, panic bar and outside pull all swing
// on the same hinge as the other walk-ins, at a clear 1.45 metres.
function entranceLeaf(B, T, e) {
  const lo = entrance - jamb + .027, hi = entrance + jamb - .027;
  const trim = [.19, .18, .16], stainless = [.68, .67, .63];
  const part = (a, b, y0, y1, d0, d1, c = trim, m = B.stone) => T.ebox(e, a, b, Y + y0, Y + y1, d0, d1, c, m);
  for (const u of [lo, hi - .081]) part(u, u + .081, .018, 2.36, -.147, -.063);
  part(lo, hi, .012, .255, -.147, -.063, stainless);
  for (const y of [.255, .952, 2.259]) part(lo, hi, y, y + .1, -.148, -.06);
  const p = (u, h) => [e.ax + e.tx * u - e.nx * .106, Y + h, e.az + e.tz * u - e.nz * .106];
  B.quad(B.see, p(lo, .25), p(hi, .25), p(hi, 2.32), p(lo, 2.32), [.65, .76, .8]);
  part(lo + .09, hi - .09, .953, 1.049, -.241, -.12, stainless);
  for (const y of [.769, 1.25]) part(hi - .215, hi - .175, y, y + .035, -.09, .055, stainless);
  part(hi - .215, hi - .175, .766, 1.287, .024, .062, stainless);
}

function shell({ b, art, glass }) {
  // Brick ends, cap and bottom course, and a continuous high light.
  for (const dir of [-1, 1]) {
    const x = dir < 0 ? left + .16 : right - .16;
    b.box(.32, 3.05, front - rear, x, 1.515, mid, earth, brick);
    b.box(.36, .19, front - rear, x, .08, mid, sandstone, paving);
    for (const y of [1.46, 2.75, 3.004]) b.box(.355, .058, front - rear, x, y, mid, 0x683f2c, wood);
    b.box(.41, .122, front - rear + .07, x, 3.085, mid, sandstone, paving);
    glass([x, 3.14, rear], [x, 3.14, front], [x, 3.978, front], [x, 3.978, rear]);
    for (let k = 0; k <= 12; k++) b.box(.176, .88, .085, x, 3.57, rear + k * (front - rear) / 12, iron, zinc);
    // Downpipes, shoes and clamps.
    for (const z of [rear + .56, front - .56]) {
      const u = x + dir * .269;
      b.rod([u, -.83, z], [u, 4.061, z], .062, bronze, zinc, 8);
      for (const y of [.26, 1.78, 2.97, 3.86]) b.box(.206, .05, .154, u - dir * .033, y, z, iron, zinc);
    }
    const z0 = dir < 0 ? rear : front, z = z0 - dir * .15;
    const span = 6.6;
    for (const side of [-1, 1]) {
      const wing = entrance + side * 9.4;
      b.box(5.6, 3.05, .304, wing, 1.515, z, earth, brick);
      b.box(5.81, .19, .364, wing, .08, z, sandstone, paving);
      for (const y of [1.46, 2.75, 3.004]) b.box(5.81, .058, .348, wing, y, z, 0x72412c, wood);
      // Four tall glazed bays on each side of the hinged entrance.
      const a = entrance + side * jamb, c = entrance + side * span;
      glass([a, .09, z], [c, .09, z], [c, 3, z], [a, 3, z]);
      const centre = (a + c) / 2;
      b.box(span - jamb, .227, .31, centre, .106, z, sandstone, paving);
      for (const h of [.259, 1.04, 2.42]) b.box(span - jamb, .073, .162, centre, h, z, bronze, zinc);
      for (let i = 0; i <= 4; i++) {
        const u = a + side * i * (span - jamb) / 4;
        b.box(.086, 3.07, .21, u, 1.52, z, iron, zinc);
        b.box(.032, 3, .236, u, 1.546, z, bronze, zinc);
      }
    }
    b.box(1.47, .029, .404, entrance, .012, z, steel, zinc);
    b.box(1.56, .64, .226, entrance, 2.68, z, bronze, zinc);
    b.box(13.24, .2, .238, entrance, 2.965, z, iron, zinc);
    b.box(24.79, .132, .411, entrance, 3.085, z, sandstone, paving);
    glass([left + .16, 3.14, z], [right - .16, 3.14, z], [right - .16, 3.978, z], [left + .16, 3.978, z]);
    for (let i = 0; i <= 16; i++) b.box(.082, .88, .145, entrance + 1.54 * (i - 8), 3.57, z, iron, zinc);
    placard(b, dir > 0 ? art.exit : art.trains, entrance, 2.682, z - dir * .151, 1.29, .405, -dir);
    placard(b, dir > 0 ? art.tickets : art.exit, entrance, 2.682, z + dir * .154, 1.28, .408, dir);
    if (dir < 0) placard(b, art.name, -10.66, 2.045, z0 - .072, 4.81, 1.072, -1);
    else {
      placard(b, art.route, -10.69, 2.02, z0 + .072, 4.64, 1.08, dir, paperSign);
      // Recessed poster case on the street side, beside the marquee.
      b.box(4.31, 1.885, .11, 7.932, 1.699, z0 + .073, iron, zinc);
      b.box(4.19, 1.765, .047, 7.932, 1.699, z0 + .151, bronze, zinc);
      for (let i = 0; i < 3; i++) placard(b, art.prints[i], 6.584 + i * 1.348, 1.699, z0 + .203, 1.167, 1.607, 1, paperSign);
      b.box(4.51, .092, .42, 7.932, 2.76, z0 + .21, iron, zinc);
      b.box(4.078, .021, .092, 7.932, 2.709, z0 + .322, warm, lamp);
    }
  }
  // A shallow hipped roof over the clerestory, the rim folded twice
  // around timber soffits. One membrane, no internal faces at the hips.
  const corners = (w, d, y) => [
    [entrance - w, y, mid + d], [entrance + w, y, mid + d],
    [entrance + w, y, mid - d], [entrance - w, y, mid - d]
  ];
  const top = corners(9.68, 5.92, 5.36);
  b.skin([corners(14.41, 10.77, 4.28), top], iron, roofing);
  b.cap(top, 0x3f474d, roofing);
  b.box(28.74, .261, 21.39, entrance, 4.119, mid, bronze, wood);
  for (const y of [4.001, 4.224, 4.32])
    b.box(28.89, .072, 21.58, entrance, y, mid, iron, zinc);
  b.box(24.53, .072, 17.31, entrance, 3.946, mid, ivory, ceiling);
  b.box(24.992, 1.6, front - rear, entrance, -.808, mid, 0x948c80, paving);
  b.box(24.65, .064, front - rear - .45, entrance, -.032, mid, 0xb8af9f, tile);
  // Linear lamps nest between the oak ceiling baffles.
  for (let i = -4; i <= 4; i++) {
    const x = entrance + 2.325 * i;
    if (i & 1) b.box(.104, .153, 17.26, x, 3.868, mid, fir, wood);
    else for (let k = -2; k <= 2; k++) {
      const z = mid + k * 4.18;
      b.box(1.838, .108, .415, x, 3.874, z, bronze, zinc);
      b.box(1.742, .041, .344, x, 3.804, z, warm, lamp);
    }
  }
  for (let i = -2; i <= 2; i++) {
    const x = entrance + i * 5.1;
    b.rod([x, 3.959, front + .876], [x, 4.01, front + .876], .157, warm, lamp, 10);
  }
  // A lit marquee visible from across Depot Street.
  for (const x of [entrance - 2.35, entrance + 2.35]) b.box(.078, .68, .066, x, 3.721, front + 1.44, iron, zinc);
  placard(b, art.name, entrance, 3.202, front + 1.44, 6.06, 1.28, 1);
}

// Bring the approaches to exactly the grade queried by platformTop.
// Only the walking surface is sloped. The concrete cheeks reach below
// ground even on the falling grade on the west side.
function slope(b, x0, z0, y0, x1, z1, y1, axis) {
  const a = [x0, y0, z0], c = [x1, y1, z1];
  const rim = [a, [x0, axis === 'x' ? y0 : y1, z1], c, [x1, axis === 'x' ? y1 : y0, z0]];
  b.face(...rim, 0xaaa8a0, paving);
  b.skin([rim.map(([x, , z]) => [x, -1.65, z]), rim], 0x928a7f, paving);
}

function platform({ b, art, glass, solid }, shelter) {
  const yellow = 0xf4b735, raw = 0xaaa49a;
  b.box(east - west, 1.71, back - edge, 0, -.855, (back + edge) / 2, raw, paving);
  b.box(east - west, .142, .59, 0, -.064, edge + .32, yellow, tactile);
  b.box(east - west, .061, .094, 0, -.023, edge + .736, ivory, paving);
  b.box(east - west, .178, .036, 0, -.115, edge, 0xc4bcb1, paving);
  b.box(east - west, .045, .029, 0, -.269, edge, bronze, zinc);
  for (const [foot, head, drop] of ends) slope(b, foot, edge, -drop, head, back, 0, 'x');
  b.box(right - left, 1.64, rear - back, entrance, -.82, (rear + back) / 2, raw, paving);
  b.box(5.6, .865, 26 - front, entrance, -.4325, (26 + front) / 2, raw, paving);
  slope(b, entrance - 2.8, 26, 0, entrance + 2.8, 28, -.11, 'z');
  // Coping, black rail and intermediate galvanized uprights above
  // the drop to the baggage side, with a clear run behind the line.
  for (const [a, d] of [[west, left + .09], [right - .09, east]]) {
    const gap = d - a, n = Math.ceil(gap / 2.5);
    solid((a + d) / 2, back - .084, gap, .14, 1.11);
    for (let j = 0; j <= n; j++) {
      const x = a + gap * j / n;
      b.box(.095, 1.08, .081, x, .54, back - .09, iron, zinc);
      b.box(.19, .083, .183, x, .041, back - .09, bronze, zinc);
    }
    for (const y of [.28, .655, 1.072])
      b.rod([a, y, back - .09], [d, y, back - .09], y > 1 ? .046 : .024, iron, zinc);
  }
  // Low canopy. Offset the legs to keep wheelchairs and luggage
  // behind the tactile edge, clear of the ends of the trains.
  const start = shelter ? -57 : -33, end = 33;
  const span = end - start, centre = (end + start) / 2;
  b.box(span, .15, 4.05, centre, 3.226, 4.202, bronze, wood);
  b.box(span + .06, .089, 4.12, centre, 3.346, 4.202, 0x515454, roofing);
  for (const z of [2.198, 6.206]) {
    b.box(span + .17, .211, .068, centre, 3.265, z, iron, zinc);
    b.box(span + .18, .039, .091, centre, 3.181, z, amber, zinc);
  }
  for (let x = start + .31; x < end + .45; x += 6) {
    const a = Math.min(x, end - .28);
    b.box(.161, 3.12, .203, a, 1.56, 5.513, iron, zinc);
    b.box(.271, .26, .317, a, .13, 5.513, bronze, zinc);
    b.box(.17, .076, .222, a, 1.038, 5.513, amber, enamel);
    b.box(.157, .179, 3.88, a, 3.072, 4.191, iron, zinc);
    b.rod([a, 2.219, 5.513], [a, 3.048, 3.032], .054, iron, zinc, 6);
    solid(a, 5.513, .217, .243, 3.14);
    if (x >= end) continue;
    const k = a + 2.69;
    b.box(2.22, .106, .295, k, 3.115, 4, iron, zinc);
    b.box(2.079, .062, .215, k, 3.045, 4, 0xffe8bb, lamp);
    if (Math.round(k) % 12 === 0) {
      for (const dir of [-1, 1]) gallery(b, art.track, a + dir * .137, 2.62, 3.122, dir, 1.104, .722, enamel);
      for (const z of [2.747, 3.445]) b.box(.202, .3, .036, a, 2.983, z, iron, zinc);
    }
  }
  // The former storage block becomes a wind screen with a sheltered
  // bench. Glass between the steel frames leaves the view open.
  if (shelter) {
    for (let i = 0; i < 8; i++) {
      const a = -55.54 + i * 2.22, c = a + 2.22;
      b.box(.091, 3.16, .108, a, 1.58, 5.958, iron, zinc);
      if (i === 7) b.box(.091, 3.16, .108, c, 1.58, 5.958, iron, zinc);
      glass([a, .21, 5.958], [c, .21, 5.958], [c, 3.176, 5.958], [a, 3.176, 5.958]);
      b.box(c - a, .216, .13, (a + c) / 2, .108, 5.958, bronze, zinc);
      for (const y of [1.1, 1.15]) b.box(c - a, .021, .038, (a + c) / 2, y, 5.958, ivory, fabric);
    }
    placard(b, art.name, -47.69, 2.172, 5.849, 4.46, 1, -1);
    placard(b, art.warning, -40.94, 1.65, 5.86, 1.342, .354, -1);
  }
  for (const x of [-30, 24, 45]) {
    for (const s of [-1, 1]) {
      b.box(.096, 2.6, .096, x + 1.66 * s, 1.3, 5.897, bronze, zinc);
      solid(x + 1.66 * s, 5.897, .096, .096, 2.6);
    }
    placard(b, art.name, x, 2.057, 5.788, 3.91, .867, -1);
    placard(b, art.warning, x, 1.42, 5.822, 1.32, .324, -1);
  }
  for (const x of [36, 48, 55.5]) {
    b.rod([x, 0, 5.819], [x, 4.277, 5.819], .103, iron, zinc, 9, .066);
    b.rod([x, 4.23, 5.831], [x, 4.253, 4.233], .057, iron, zinc);
    b.box(.46, .115, .871, x, 4.205, 4.241, bronze, zinc);
    b.box(.346, .054, .744, x, 4.127, 4.241, warm, lamp);
    solid(x, 5.819, .2, .2, 4.24);
  }
}

// A linked row of waiting chairs, with steam-bent timber backs, dark
// cushions and an arm between each pair. Actual seats use these same
// centres, so an occupied seat isn't also offered to the player.
function seats({ b, solid, sit, stamp }, x, z, count, dir, outdoor, guests = []) {
  const pitch = .671, w = pitch * count;
  const shell = outdoor ? 0x905e3a : 0xad693e;
  const u = n => x - w / 2 + pitch * n;
  const d = r => z + dir * r;
  solid(x, z, w, .585, .934);
  b.box(w - .054, .094, .159, x, .304, z, iron, zinc);
  for (const a of [u(.55), u(count - .55)]) {
    stamp(a, z, .13, .48, .644, .26);
    b.box(.098, .394, .103, a, .209, z, bronze, zinc);
    b.box(.139, .053, .527, a, .03, z, iron, zinc);
  }
  for (let i = 0; i < count; i++) {
    const a = u(i + .5), tint = i % 2 ? shell : 0x99613e;
    b.box(.612, .073, .506, a, .386, z, tint, wood);
    b.box(.609, .493, .051, a, .648, d(-.249), tint, wood);
    if (outdoor) {
      for (const y of [.5, .603, .706, .809]) b.box(.613, .091, .045, a, y, d(-.212), tint, wood);
    } else {
      b.box(.568, .052, .442, a, .444, d(.016), navy, fabric);
      b.box(.568, .358, .085, a, .66, d(-.184), navy, fabric);
    }
    sit(a, z, outdoor ? .427 : .476, dir, guests.includes(i));
  }
  for (let i = 0; i <= count; i++) {
    const a = u(i);
    b.box(.038, .276, .056, a, .473, z, iron, zinc);
    b.box(.059, .053, .37, a, .613, d(.014), bronze, zinc);
  }
}

function luggage({ b, solid }, x, z, tint) {
  solid(x, z, .436, .308, .65);
  b.box(.436, .61, .282, x, .377, z, tint, fabric);
  b.box(.45, .064, .293, x, .118, z, black, zinc);
  for (const s of [-1, 1]) {
    b.box(.027, .592, .29, x + s * .165, .374, z, iron, fabric);
    b.box(.026, .325, .025, x + s * .089, .825, z - .124, steel, zinc);
    for (const d of [-1, 1])
      b.rod([x + s * .144, .052, z + d * .092], [x + s * .193, .052, z + d * .092], .053, black, fabric, 8);
  }
  for (let i = -2; i <= 2; i++) b.box(.019, .423, .309, x + i * .056, .39, z, tint, fabric);
  b.box(.235, .04, .049, x, .991, z - .124, black, fabric);
  b.box(.046, .136, .008, x + .089, .908, z - .102, amber, enamel, .14);
}

function coffee({ b, art, solid }, x, z) {
  solid(x, z, .928, .79, 1.893);
  b.box(.938, 1.887, .786, x, .958, z, iron, zinc);
  b.box(.931, .643, .073, x, .46, z + .399, 0x85412e, enamel);
  b.box(.869, .688, .073, x, 1.143, z + .401, black, zinc);
  placard(b, art.cafe, x, 1.681, z + .414, .826, .312, 1);
  b.box(.41, .044, .197, x - .135, .866, z + .451, steel, zinc);
  b.box(.406, .127, .174, x - .135, 1.369, z + .449, bronze, zinc);
  b.box(.35, .021, .119, x - .135, 1.301, z + .449, ivory, lamp);
  b.box(.191, .138, .029, x + .244, 1.364, z + .451, 0x72c7dd, enamel);
  for (let i = 0; i < 4; i++) for (let k = 0; k < 3; k++)
    b.box(.036, .036, .03, x + .19 + k * .056, 1.2 - i * .061, z + .451, k === 2 ? amber : steel, zinc);
}

function lounge(env, shelter) {
  const { b, art, solid, passenger } = env;
  // Baggage office, timetable and twin ticket windows.
  b.box(6.68, 3.9, 4.356, -10.214, 1.95, 9.953, 0x964f32, brick);
  solid(-10.214, 9.953, 6.688, 4.36, 3.91);
  b.box(6.68, .252, 2.9, -10.2, 3.021, 13.36, bronze, wood);
  placard(b, art.tickets, -9.834, 2.587, 14.301, 2.233, .602, 1);
  for (const x of [-13.027, -6.927]) b.box(.146, 2.934, .164, x, 1.472, 14.229, bronze, zinc);
  b.box(6.16, .946, .682, -9.96, .473, 14.235, fir, wood);
  solid(-9.96, 14.235, 6.17, .704, 1.027);
  b.box(6.29, .109, .826, -9.96, .997, 14.235, ivory, tile);
  b.box(6.16, .081, .709, -9.96, .064, 14.235, iron, zinc);
  for (let k = 0; k < 16; k++) b.box(.035, .818, .049, -12.874 + k * .385, .52, 14.567, bronze, wood);
  for (const x of [-11.115, -8.521]) {
    b.box(.188, .24, .187, x, 1.176, 14.039, steel, zinc);
    b.box(.532, .317, .058, x, 1.342, 14.039, iron, zinc);
    b.box(.3, .068, .169, x + .527, 1.089, 14.454, black, zinc);
    b.box(.178, .012, .115, x + .527, 1.126, 14.454, 0x518eac, enamel);
    b.box(.92, .073, .626, x, 2.886, 13.632, warm, lamp);
  }
  passenger(-10.342, 13.284, 0, 1, 'counter', { role: 'staff', roam: [1.4, C, S] });
  passenger(-8.214, 15.083, 0, -1, 'stand');
  luggage(env, -8.9, 15.26, 0x794f40);
  for (const x of [2.27, 6.58]) {
    seats(env, x, 11.482, 5, -1, false, x < 4 ? [0, 3] : []);
    seats(env, x, 15.27, 5, -1, false, x < 4 ? [] : [2]);
    seats(env, x, 16.073, 5, 1, false, x < 4 ? [3] : []);
  }
  seats(env, -7.718, 21.7, 6, -1, false, [0]);
  seats(env, 3.437, 21.7, 6, -1, false);
  luggage(env, .232, 11.412, 0x863326);
  luggage(env, 8.59, 15.123, 0x315f5d);
  luggage(env, -10.08, 21.7, 0x554832);
  passenger(5.82, 9.465, .15, -1, 'drink', { hold: 'cup' });
  passenger(-7.288, 17.976, -.85, .2, 'drink', { hold: 'cup' });
  // Four prints on the side wall, an illuminated map opposite.
  for (let i = 0; i < art.prints.length; i++) {
    const z = 10.18 + 4.06 * i;
    gallery(b, art.prints[i], right - .393, 1.772, z, -1, 1.391, 1.915);
    b.box(.281, .06, 1.098, right - .46, 2.93, z, bronze, zinc);
    b.box(.156, .027, .936, right - .52, 2.896, z, warm, lamp);
  }
  gallery(b, art.route, left + .386, 1.963, 17.892, 1, 4.608, 1.099);
  b.box(2.32, 3.899, 3.242, -12.367, 1.95, 23.374, 0xb69e7a, wood);
  solid(-12.367, 23.374, 2.32, 3.242, 3.899);
  b.box(.081, 2.323, 1.257, -11.187, 1.161, 23.417, 0x695744, wood);
  b.box(.11, .068, .177, -11.1, 1.066, 23.841, steel, zinc);
  gallery(b, art.wc, -11.101, 2.652, 23.417, 1, 1.39, .43);
  for (const x of [7.664, 8.718]) coffee(env, x, 8.382);
  // Benches on the main platform and in the shelter.
  for (const x of [-36, -24, -18, 18, 30, 39, 51]) seats(env, x, 5.176, 5, -1, true);
  if (shelter) for (const x of [-54, -48, -42]) seats(env, x, 5.176, 5, -1, true);
  seats(env, -10.62, 6.842, 6, -1, true, [3]);
  passenger(4.616, 4.313, -.28, -1, 'stand');
  luggage(env, 5.188, 4.313, 0x883f2d);
}

// The fittings use the same shader as the walls. Keep them in one
// extra batch that disappears past walking distance. Dynamic pieces
// (passengers and hinged doors) belong to the walk-in system.
export function buildDepot(group, B, station, shed, api) {
  const { seatAt, inShop, solidBox, wallColliders, polyCollider, cityUniforms } = api;
  const people = [], doors = [], art = stationArt();
  const { stamp, map } = depotShadows();
  for (const x of [left + .15, right - .15]) stamp(x, mid, .35, front - rear, .614, .91);
  for (const z of [rear + .15, front - .15]) stamp(entrance, z, 25, .33, .582, .825);
  const solid = (x, z, w, d, h) => {
    stamp(x, z, w, d, .477, Math.min(.86, h * .4 + .32));
    return solidBox(B, ...stationPlan(x, z), C, S, w / 2, d / 2, Y, Y + h);
  };
  const glass = (...p) => B.quad(B.see, ...p.map(q => stationPoint(...q)), [.66, .73, .76]);
  const passenger = (x, z, u, v, pose, opts) => {
    const yaw = Math.atan2(C * u - S * v, S * u + C * v);
    const person = inShop(...stationPlan(x, z), yaw, pose, opts);
    if (pose === 'sit') stamp(x, z + v * .476, .388, .257, .658, .285);
    else if (!opts?.roam) stamp(x, z, .421, .251, .624, .387);
    person.y = Y;
    people.push(person);
  };
  const sit = (x, z, h, dir, occupied) => {
    const seat = seatAt(B, ...stationPoint(x, h, z), -dir * S, dir * C, 'bench');
    if (occupied) passenger(x, z, 0, dir, 'sit', { h, seat });
  };
  const mat = depotMaterial(art.map, cityUniforms, map);
  function place(b, name, reach) {
    const mesh = new THREE.Mesh(stationGeometry(b.geometry()), mat);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.name = name;
    mesh.userData.cullDistance = reach;
    group.add(mesh);
  }
  const env = { art, b: metalwork(), solid, glass, passenger, sit, stamp };
  const b = env.b;
  shell(env);
  platform(env, shed);
  for (const [x, y, z, dir] of signs) {
    b.box(2.184, 1.277, .091, x, y, z - dir * .05, black, zinc);
    b.box(2.212, .045, .118, x, y + .642, z - dir * .056, steel, zinc);
  }
  place(b, 'AnnArborStation', 800);
  env.b = metalwork();
  lounge(env, shed);
  fittings(env);
  streetBeds(env);
  place(env.b, 'StationFittings', 135);
  const collider = (x0, z0, x1, z1, y0, y1, extra) => polyCollider(ring(x0, z0, x1, z1), Y + y0, Y + y1, extra);
  const colliders = [
    collider(left, rear, left + .32, front, -1.4, 4),
    collider(right - .32, rear, right, front, -1.4, 4),
    collider(left - 1.9, rear - 1.9, right + 1.9, front + 1.9, 3.93, 5.36, { deck: true }),
    collider(shed ? -57 : -33, 2.18, 33, 6.24, 3.15, 3.4, { deck: true })
  ];
  for (const dir of [1, -1]) {
    const [ax, az] = stationPlan(0, dir > 0 ? front : rear);
    const e = { ax, az, tx: C, tz: S, nx: -S * dir, nz: C * dir };
    const u0 = entrance - jamb, u1 = entrance + jamb;
    colliders.push(...wallColliders(e, left, right, Y - 1.4, Y + 4, .31, [[u0, u1, Y + 2.36]]));
    doors.push({ e, u0, u1, y0: Y, d: -.106, leaf: (B, T) => entranceLeaf(B, T, e) });
  }
  const [x, z] = stationPlan(entrance, front + 2.268);
  B.walkIns.push({
    key: 'Station', name: 'Ann Arbor Station', arrive: { x, z }, doors, people,
    rooms: [{ ring: ring(left + .32, rear + .3, right - .32, front - .3).flat(), floor: Y, ceil: Y + 3.91 }],
    awnings: [{ ring: ring(shed ? -57 : -33, 2.35, 33, 6.026).flat(), floor: Y, ceil: Y + 3.15 },
      { ring: ring(left - 1.72, rear - 1.72, right + 1.72, front + 1.72).flat(), floor: Y, ceil: Y + 4.12 }],
    decks: [], // The floor, ramps and platform are all part of trackTop.
    open: () => true, furnish() {}
  });
  const models = [{ s: station, maxY: Y + 5.36, colliders }];
  if (shed) models.push({ s: shed, maxY: Y + 3.33, colliders: [
    collider(-55.54, 5.901, -37.78, 6.025, 0, 3.15)
  ] });
  return models;
}

function fittings({ b, solid, stamp }) {
  // Inlaid dark tile follows the aisle. Brass strips and the inset
  // scraper mats catch the light right at the two doors.
  for (const s of [-1, 1]) {
    const x = entrance + s * 1.84;
    b.box(.173, .006, 17.162, x, .0016, mid, 0x4f5b60, tile);
    b.box(.029, .007, 17.162, x - s * .117, .0021, mid, 0xc68c49, zinc);
    const z = mid + s * 7.696;
    b.box(2.995, .011, 1.509, entrance, .0063, z, bronze, zinc);
    b.box(2.904, .012, 1.419, entrance, .015, z, 0x3a3633, fabric);
    for (let j = -12; j <= 12; j++) b.box(2.872, .007, .016, entrance, .021, z + j * .055, 0x524b43, fabric);
  }
  // Queue posts and retractable fabric belts leave the through route
  // from street to train completely clear.
  for (const x of [-10.79, -6.096]) {
    for (const z of [15.627, 17.48, 19.32]) {
      b.rod([x, .005, z], [x, .054, z], .176, bronze, zinc, 12, .11);
      b.rod([x, .044, z], [x, .935, z], .034, steel, zinc, 8);
      b.rod([x, .874, z], [x, .999, z], .059, black, zinc, 8);
      stamp(x, z, .238, .238, .61, .26);
    }
    b.box(.018, .065, 3.693, x, .941, 17.4735, navy, fabric);
    solid(x, 17.4735, .123, 3.721, .993);
  }
  // Split recycling cans with an inset top and a spun rim.
  for (const [x, z] of [[-12.766, 20.243], [9.864, 9.329], [8.168, 6.664], [-33.85, 5.316], [21.923, 5.332]]) {
    solid(x, z, .53, .53, .902);
    b.rod([x, .016, z], [x, .806, z], .271, iron, zinc, 12, .306);
    b.rod([x, .809, z], [x, .903, z], .314, steel, zinc, 16, .282);
    b.rod([x, .905, z], [x, .912, z], .217, black, fabric, 16);
    for (const y of [.074, .717]) b.rod([x, y, z], [x, y + .059, z], .31, y > .5 ? 0x32597a : bronze, zinc, 12);
  }
  // Low planters in the corners, with individual bent leaves.
  for (const [x, z] of [[9.624, 23.45], [-5.36, 24.014], [-5.323, 8.819], [9.469, 18.247]]) {
    solid(x, z, .773, .773, .697);
    b.rod([x, .009, z], [x, .632, z], .303, 0xa6603a, wood, 14, .463);
    b.rod([x, .57, z], [x, .701, z], .476, 0xb87a55, wood, 14);
    b.rod([x, .702, z], [x, .712, z], .427, 0x39241f, fabric, 14);
    for (let i = 0; i < 34; i++) {
      const theta = i * 2.4 + x, u = Math.cos(theta), v = Math.sin(theta);
      const r = .718 - i * .015, h = .471 + i * .016 + Math.cos(i * 4.3) * .109;
      const point = (a, y, w) => [x + a * r * u - v * w, .705 + y, z + a * r * v + u * w];
      const blade = [[.08, 0, .015], [.33, .76, .069], [.657, 1, .063], [1, .651 + i * .013, .004]]
        .map(([a, y, w]) => [point(a, h * y, -w), point(a, h * y + w * .43, 0), point(a, h * y, w)]);
      b.skin(blade, [0x476933, 0x2d5537, 0x648142, 0x394d27][i % 4], fabric, false);
    }
  }
}

// Two shallow beds occupy the strip between the stone sill and the
// sidewalk. Tufts are individual bent blades, dormant with the lawn.
function streetBeds({ b, solid }) {
  const leaves = { kind: 11, rough: .78, metal: 0 };
  const bed = { kind: 12, rough: .96, metal: 0 };
  const z = front + .38;
  for (const side of [-1, 1]) {
    const x = entrance + 7.324 * side;
    b.box(8.877, 1.021, .762, x, -.468, z, 0x8b786c, paving);
    b.box(8.913, .103, .791, x, .032, z, sandstone, paving);
    b.box(8.684, .056, .571, x, .066, z, 0x4f3727, bed);
    solid(x, z, 8.866, .752, .09);
    for (let j = 0; j < 21; j++) {
      const u = x + (j - 10) * .406 + .106 * Math.sin(j * 9.69 + side);
      const v = z + Math.sin(5.08 * j) * .079;
      for (let i = 0; i < 19; i++) {
        const a = i * 2.398 + j * 4.84, dx = Math.cos(a), dz = Math.sin(a);
        const point = (d, h, w) => [u + d * dx - w * dz, h + .062, v + d * dz + w * dx];
        const h = .328 + .131 * Math.cos(2.28 * j - i * 5.3) + .122 * Math.sin(j);
        const tint = [0x88a147, 0x59743b, 0xacb858, 0x788442][i % 4];
        b.face(point(.02, 0, -.022), point(.02, 0, .022), point(.106, h * .68, .029), point(.106, h * .68, -.029), tint, leaves);
        b.face(point(.106, h * .68, -.029), point(.106, h * .68, .029), point(.178, h, .004), point(.178, h, -.004), tint, leaves);
      }
    }
  }
}
