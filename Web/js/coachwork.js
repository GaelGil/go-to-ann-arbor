// Hardware fitted to the lofts. Nothing here gets its own material,
// instance buffer or draw. The coarse cars don't need these parts.
import * as THREE from 'three/webgpu';
import { metalwork } from './metalwork.js';

const cache = new WeakMap();
const seal = 0x131415, steel = 0x5d5d5d, nickel = 0xb9b9b9, graphite = 0x2f2f2f;
const dark = { rough: .78 }, satin = { rough: .43 }, bright = { rough: .21 };
const sides = [-1, 1];
const mix = (a, b, t) => a + (b - a) * t;
export const electricBody = s => s.name.startsWith('ev') || s.name === 'wedgetruck';

// The analytic nose rake can miss the chord between two sections by
// centimetres. Project onto the actual triangles at each attachment
// point. Done once per body style, never for individual instances.
function surface(geometry, axis, dir, limit) {
  const p = geometry.attributes.position.array, ix = geometry.index.array;
  const u = axis === 2 ? 0 : 2;
  const tris = [];
  for (let i = 0; i < ix.length; i += 3) {
    const a = 3 * ix[i], b = 3 * ix[i + 1], c = 3 * ix[i + 2];
    const d = p[a + axis] * dir, m = p[b + axis] * dir, n = p[c + axis] * dir;
    if (Math.max(d, m, n) < limit) continue;
    const x = p[a + u], y = p[a + 1];
    const bx = p[b + u] - x, by = p[b + 1] - y, cx = p[c + u] - x, cy = p[c + 1] - y;
    const det = bx * cy - by * cx;
    if (Math.abs(det) < 1e-9) continue;
    tris.push({ x, y, bx: cy / det, by: -cx / det, cx: -by / det, cy: bx / det,
      d, m: m - d, n: n - d });
  }
  return (x, y) => {
    let best = -Infinity;
    for (const t of tris) {
      const u = x - t.x, v = y - t.y;
      const b = u * t.bx + v * t.by;
      if (b < -.0001 || b > 1.0001) continue;
      const c = u * t.cx + v * t.cy;
      if (c >= -.0001 && c + b <= 1.0001) best = Math.max(best, t.d + b * t.m + c * t.n);
    }
    return best;
  };
}

// A rollover exposes the steel pan. Fold the rails and shields down from
// the pan within the car's ground clearance. These strips use the same
// finish data as the grille and only go on the detailed body.
function underbody(a, s, w, z, floor) {
  const depth = Math.min(.07, floor - .079);
  const ridge = (x, half, t, d) => [
    [x - half, floor + .002, t], [x - half * .74, floor - depth * d, t],
    [x + half * .74, floor - depth * d, t], [x + half, floor + .002, t]
  ];
  for (const sign of sides) {
    // Longitudinal rails and the wider pressed cradle at each axle.
    const x = sign * w * .79;
    a.skin([ridge(x, .068, -z, .7), ridge(x, .068, z, .7)], 0x454545, dark, false);
    const wide = ridge(0, w * 1.06, sign * z, .48), neck = ridge(0, w * .57, sign * (z - .36), .27);
    a.skin(sign > 0 ? [neck, wide] : [wide, neck], graphite, dark, false);
    // Crossmember between the tyres, recessed behind the long rails.
    const t = sign * (z - .08), y = floor - depth * .63;
    a.face([-w, y, t - .045], [w, y, t - .045], [w, y, t + .045], [-w, y, t + .045], seal, dark);
  }
  if (electricBody(s)) {
    // The battery tray spans the bay between the crossmembers.
    const reach = z - .23;
    a.skin([ridge(0, w * .64, -reach, .49), ridge(0, w * .64, reach, .49)], 0x373737, dark, false);
    for (const sign of sides) {
      const t = sign * reach * .47;
      a.skin([ridge(0, w * .7, t - .038, .6), ridge(0, w * .7, t + .038, .6)], seal, dark, false);
    }
  } else if (s.name === 'supercar') {
    // The mid-engine car has a smooth belly and channels at the rear.
    a.skin([ridge(0, w * .6, -z + .86, .32), ridge(0, w * .66, z - .2, .64)], graphite, dark, false);
    for (const side of sides) {
      a.skin([ridge(side * .32, .04, -z + .08, .95), ridge(side * .19, .023, -z + .9, .49)], steel, dark, false);
    }
  } else {
    // Fold the exhaust up into the front shield and the rear silencer.
    a.skin([ridge(.045, .22, z - .88, .93), ridge(0, .41, z - .35, .96)], 0x373737, dark, false);
    a.skin([ridge(-.25, .158, -z + .15, .91), ridge(-.25, .137, -z + .58, 1)], 0x515151, dark, false);
    const pipe = (x, t, r) => [[x - r, floor, t], [x, floor - depth * .78, t], [x + r, floor, t]];
    a.skin([pipe(-.25, -z + .47, .036), pipe(-.22, -z + .63, .042), pipe(.055, -z + .96, .041),
      pipe(.079, z - 1.08, .042), pipe(.06, z - .78, .075)], steel, dark, false);
    // The tank fits on the other side of the tunnel.
    a.skin([ridge(.21, .197, -z + .29, .41), ridge(.21, .197, -z + .77, .41)], graphite, dark, false);
  }
}

// A shaped steel pan between the wheel wells and a crossmember at
// each axle. Tall trucks need the axle visible behind the bumper.
function frame(a, s, l, detail) {
  const r = s.wheelRadius, w = s.wheelX - r * .357, z = s.wheelZ;
  const bottom = Math.max(.094, Math.min(l.body(0).ySill - .042, r * .65));
  const rows = [s.zRear + .19, -z, -z + l.archR + .025, z - l.archR - .025, z, s.zFront - .19].map(t => {
    const axle = Math.abs(t) === z, end = Math.abs(t) > z;
    const form = l.body(t);
    const top = axle && s.fenderRise ? form.ySill + .176 : form.yB + (axle ? .025 : .003);
    const y = end ? top - .067 : bottom;
    const x = w * (end ? .84 : 1);
    return [[-x, y, t], [x, y, t], [x, top, t], [-x, top, t]];
  });
  a.skin(rows, seal, dark);
  a.cap(rows[0], seal, dark, true);
  a.cap(rows[rows.length - 1], seal, dark);
  if (detail) underbody(a, s, w, z, bottom);
  if (r < .37 && detail < 2) return;
  for (const sign of sides) {
    const end = sign * z;
    a.rod([-s.wheelX, r, end], [s.wheelX, r, end], r * .173, graphite, dark, detail > 1 ? 8 : 4, r * .173, false);
    if (detail > 1) {
      a.box(.269, .172, .236, 0, r - .023, end, graphite, satin);
      for (const side of sides) {
        a.rod([side * w * .53, r * .74, end - sign * .183],
          [side * s.wheelX, r, end], .038, steel, dark, 5, .025, false);
      }
    }
  }
}

// A folded louvre follows the plan curvature of the grille. The
// sloping upper face catches light, the recessed underside stays dark.
function louvre(a, front, half, y, h, relief, tone, count) {
  const row = (v, d) => Array.from({ length: count + 1 }, (_, i) => {
    const x = half * (i * 2 / count - 1);
    return [x, v, front(x, v) + d];
  });
  const tip = row(y, relief);
  a.skin([row(y - h * .74, .001), tip], graphite, satin, false);
  a.skin([tip, row(y + h, .002)], tone, satin, false);
}

function crest(a, x, y, z, dir, detail, scale = 1) {
  // Match the two shallow chevrons on the steering wheel.
  const t = .038 * scale;
  if (detail > 0) {
    const front = [x, y, z + dir * .006];
    a.rod([x, y, z - dir * .029], front, t, nickel, bright, detail > 1 ? 20 : 8);
    a.rod(front, [x, y, z + dir * .008], t * .854, seal, satin, detail > 1 ? 20 : 8);
    for (const side of sides) for (const offset of [0, .32]) {
      const dz = z + dir * .01;
      const u = t * side * (.58 - .25 * offset), v = y - t * (.47 - offset);
      const top = y + t * (.18 + offset * .58);
      const pts = [[x, v, dz], [x + u, top, dz], [x + u, top + t * .123, dz], [x, v + t * .165, dz]];
      if (dir * side < 0) pts.reverse();
      a.face(...pts, nickel, bright);
    }
  }
}

function nose(a, s, l, front, detail) {
  const [y, w, h] = s.grille;
  const [inY, inW, inH] = s.intake;
  const truck = s.name === 'pickup';
  if (w > .07) {
    const rows = truck ? 7 : h > .075 ? 4 : 1;
    const n = detail > 1 ? 6 : 2;
    for (let i = 0; i < rows; i++) {
      const mid = rows === 1 ? y + h * .12 : y - h + (2 * i + 1) * h / rows;
      const tone = truck || i === (rows >> 1) ? nickel : steel;
      louvre(a, front, w - .009, mid, Math.min(.018, h / rows * .62), .022, tone, n);
    }
  }
  const low = Math.max(inY, l.body(s.zFront).yB + .019);
  if (low < inY + inH - .005) {
    louvre(a, front, inW - .034, low, .012, .015, steel, detail > 1 ? 6 : 2);
    if (detail > 1) {
      for (const sign of sides) {
        const x = sign * (inW - .115);
        a.box(.019, inH * 1.65, .042, x, low, front(x, low) - .004, graphite, dark);
      }
    }
  }
  const cy = Math.min(y + h * .12, l.body(s.zFront).yT - .061);
  crest(a, 0, cy, front(0, cy) + (w > .07 ? .026 : .007), 1, detail, truck ? 1.52 : 1);
}

// A rolled exhaust lip over a dark bore. Match the shape used on
// lower levels of detail without adding any pipes to an electric car.
function outlet(a, x, y, z) {
  const ring = (pad, dz) => Array.from({ length: 20 }, (_, j) => {
    const u = j * Math.PI / 10;
    return [x + Math.cos(u) * (.059 - pad), y + Math.sin(u) * (.031 - pad), z + dz];
  });
  const mouth = ring(.004, 0), inner = ring(.008, .006);
  a.skin([ring(0, .076), ring(0, .005), mouth, inner], nickel, bright, true, true);
  a.skin([inner, ring(.008, .05)], seal, dark, true, true);
  a.cap(ring(.008, .024), seal, dark, true);
}

// Small stamped model marks. Stroke faces sit on the actual curvature
// of the tail, below the lamps and away from the plate and handle.
const strokes = {
  E: [[[.86,1],[0,1],[0,0],[.86,0]], [[0,.5],[.72,.5]]],
  V: [[[0,1],[.48,0],[.96,1]]],
  G: [[[.83,.84],[.69,1],[.17,1],[0,.8],[0,.2],[.17,0],[.79,0],[.79,.45],[.39,.45]]],
  T: [[[0,1],[.87,1]], [[.43,1],[.43,0]]],
  S: [[[.85,1],[.19,1],[0,.84],[0,.65],[.17,.5],[.67,.5],[.85,.35],[.85,.17],[.69,0],[0,0]]],
  X: [[[0,1],[.88,0]], [[0,0],[.88,1]]],
  L: [[[0,1],[0,0],[.73,0]]],
  8: [[[.15,.5],[0,.63],[0,.86],[.15,1],[.68,1],[.82,.86],[.82,.63],[.68,.5],
    [.82,.37],[.82,.14],[.68,0],[.15,0],[0,.14],[0,.37],[.15,.5],[.68,.5]]]
};
function lettering(a, s, rear) {
  const name = electricBody(s) ? 'EV' : s.name === 'muscle' ? 'V8' : s.name === 'gt' || s.name === 'supercar'
    ? 'GT' : s.name === 'sports' || s.name === 'roadster' ? 'S' : s.bedCover ? 'XL' : s.cargo ? 'L' : 'LX';
  const size = s.bedCover || s.cargo ? .051 : .039;
  const mid = s.cargo ? 1.066 : Math.min(s.plates[1], s.taillight[1] - s.taillight[3] * 1.23 - .063);
  const first = s.cargo ? -.651 : -.547;
  for (let i = 0; i < name.length; i++) {
    const start = first + (name.length - i - 1) * size * 1.19;
    for (const path of strokes[name[i]]) {
      for (let j = 1; j < path.length; j++) {
        const [x, y] = path[j - 1], [u, v] = path[j];
        const w = .073 / Math.hypot(u - x, v - y);
        const du = (y - v) * w, dv = (u - x) * w;
        const corner = (p, q, d) => {
          const px = start - (p + .13 * q) * size, py = mid + (q - .5) * size;
          return [px, py, rear(px, py) - d];
        };
        // +X is left as viewed from behind.
        const quad = [corner(x + du, y + dv, .003), corner(x - du, y - dv, .006),
          corner(u - du, v - dv, .006), corner(u + du, v + dv, .003)];
        if (quad.every(p => Number.isFinite(p[2]))) a.face(...quad, nickel, bright);
      }
    }
  }
}
function boot(a, s, l, rear, detail) {
  if (detail > 1) lettering(a, s, rear);
  const truck = s.bedCover || s.name === 'wedgetruck';
  const [, y, w, h] = s.taillight;
  const bar = s.plates[1] + .101;
  const sill = s.tail.sill[1];
  if (s.cargo) {
    const [edge, top] = s.barnDoors;
    for (const sign of sides) {
      const x = sign * edge;
      for (const v of [1.44, 2.12]) {
        a.box(.089, .064, .033, x, v, s.zRear - .008, graphite, satin);
        if (detail > 1) a.rod([x, v - .041, s.zRear - .021], [x, v + .041, s.zRear - .021], .014, steel, satin, 6);
      }
      const [, high, depth] = s.cargo.bumper;
      const level = high + .006;
      a.box(.71, .016, depth, sign * .45, level, s.zRear - depth * .46, graphite, dark);
      if (detail > 1) for (let i = 0; i < 12; i++) {
        a.box(.012, .006, depth * .83, sign * (.14 + i * .057), level + .009, s.zRear - depth * .46, steel, dark);
      }
    }
    a.box(.012, top - 1.166, .014, 0, (top + 1.166) / 2, s.zRear, seal, dark);
    a.box(.045, .164, .056, -.074, 1.04, rear(-.074, 1.04) - .013, graphite, dark);
  } else {
    // A latch over the plate, with the badge clear of a continuous
    // light bar. Small two-seaters have a lower, shallower lid.
    const barLamp = s.taillight[0] - w < .1;
    const high = Math.min(y - (barLamp ? h + .064 : h * .13), l.body(s.zRear).yT - .055);
    const centre = Math.max(high, s.plates[1] + .112);
    if (!(truck && barLamp) && (s.name !== 'sports' || detail < 2)) {
      crest(a, 0, centre, rear(0, centre) - .01, -1, detail, truck ? 1.19 : .91);
    }
    if (truck) {
      const gripY = Math.min(l.body(s.zRear).yT - .08, barLamp ? centre : y + .059);
      const gripZ = rear(0, gripY);
      a.box(.278, .07, .035, 0, gripY, gripZ - .003, seal, dark);
      a.box(.198, .015, .024, 0, gripY + .02, gripZ - .017, steel, satin);
      const z = rear(0, sill + .029);
      a.box(1.54, .092, .175, 0, sill + .026, z + .032, graphite, dark);
      a.box(1.53, .019, .115, 0, sill + .074, z - .008, steel, satin);
      a.box(.064, .065, .197, 0, sill - .064, z + .014, seal, dark);
    } else if (detail > 1) {
      const by = Math.min(bar, centre - .05);
      a.box(.354, .018, .038, 0, by, rear(0, by) + .002, graphite, satin);
    }
    if (detail > 1 && !electricBody(s) && s.name !== 'sports') {
      for (const sign of sides) {
        const y = sill + (truck ? -.051 : .017);
        outlet(a, sign * .5, y, rear(sign * .5, sill + .025) - .034);
      }
    }
  }
}

function sidesOfCar(a, s, l, width, detail) {
  const { cowl, deck } = l.belt;
  const finish = s.chrome ? nickel : steel;
  const truck = s.bedCover || s.name === 'wedgetruck', van = s.cargo;
  for (const sign of sides) {
    for (const z of s.handles) {
      if (s.slidingDoor && sign > 0 && z < s.slidingDoor[0]) continue;
      const f = Math.min(1, Math.max(0, (z - s.cabin.deck) / (s.cabin.cowl - s.cabin.deck)));
      const y = mix(deck.y, cowl.y, f) - .092;
      const d = width(z, y);
      if (!Number.isFinite(d)) continue;
      const deep = electricBody(s) ? .011 : .026;
      const tip = t => [sign * (d + deep), y, z + t];
      if (detail > 1) {
        a.box(.017, .041, .09, sign * (d - .003), y - .004, z, graphite, dark);
        a.rod(tip(-.064), tip(.064), .011, finish, bright, 7, .009, false);
        for (const end of sides) a.rod(tip(.064 * end), [sign * (d - .007), y, z + end * .079],
          .01, finish, satin, 6, .013, false);
      } else {
        a.box(deep + .005, .018, .137, sign * (d + deep / 2), y, z, finish, satin);
      }
    }
    if (truck || van || (detail > 1 && s.name !== 'sports')) {
      const mid = l.body(0), w = mid.xB;
      const y = mid.ySill - .017;
      const len = 2 * (s.wheelZ - l.archR - .067);
      if (truck || van) {
        const end = w + .045;
        a.box(.179, .069, len, sign * end, y - .026, 0, graphite, dark);
        a.box(.021, .025, len - .054, sign * (end + .086), y - .039, 0, steel, satin);
        if (detail > 1) {
          for (const t of sides) {
            a.box(.244, .092, .116, sign * (end - .123), y - .019, t * len * .32, seal, dark);
            a.box(.008, .008, len * .88, sign * (end + .034 * t), y + .012, 0, seal, dark);
          }
        }
      } else {
        a.box(.086, .045, len, sign * w, y + .01, 0, graphite, dark);
        a.box(.011, .01, len - .049, sign * (w + .041), y + .016, 0, finish, satin);
      }
    }
  }
}

function hardware(g, id) {
  // Match the existing car vertex layout. UV is free on these parts
  // so it can carry linear metal colour and roughness.
  const { position, finish, color } = g.attributes;
  const uv = new Float32Array(position.count * 2);
  for (let i = 0; i < position.count; i++) {
    uv[2 * i] = color.getX(i);
    uv[2 * i + 1] = finish.getX(i);
  }
  g.deleteAttribute('color');
  g.deleteAttribute('finish');
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('partId', new THREE.BufferAttribute(new Float32Array(position.count).fill(id), 1));
  return g;
}

export function carFittings(s, layout, body, id, detail) {
  let made = cache.get(s);
  if (!made) cache.set(s, made = []);
  if (made[detail]) return made[detail];
  const a = metalwork();
  frame(a, s, layout, detail);
  if (detail > 0) {
    const front = surface(body, 2, 1, s.zFront - .47);
    const rear = surface(body, 2, -1, -s.zRear - .47);
    nose(a, s, layout, front, detail);
    boot(a, s, layout, (x, y) => -rear(x, y), detail);
    sidesOfCar(a, s, layout, surface(body, 0, 1, .54), detail);
  }
  return made[detail] = hardware(a.geometry(), id);
}
