// A raised intersection shares one deck. Only the uphill crossing of an
// entrance counts, so driving straight through or turning produces one hit
// per axle. Bearings in raised-junctions.csv point OUT from the intersection.
import { LIFT } from './ground-lifts.js';

const SLOPE = 1.83;
const DIVISIONS = 6;

function raisedJunctions(data) {
  return Object.entries(data || {}).map(([id, { name, material, arms }]) => {
    const corners = [], entrances = [];
    let cx = 0, cz = 0;
    for (const [x, z, bearing, width, zebra, flow] of arms) {
      const angle = bearing * Math.PI / 180;
      const ux = -Math.cos(angle), uz = -Math.sin(angle);
      cx += x; cz += z;
      entrances.push({ x, z, ux, uz, width, zebra, flow, entry: true, table: true, half: SLOPE });
      for (const side of [-.5, .5]) corners.push({ x: x + uz * side * width, z: z - ux * side * width });
    }
    // Leave room for ramps outside the top. Texture coordinates are a plan
    // view, so all the zebra stripes stay parallel with their own streets.
    const xs = corners.map(p => p.x), zs = corners.map(p => p.z);
    const x0 = Math.min(...xs) - 2, z0 = Math.min(...zs) - 2;
    const w = Math.max(...xs) + 2 - x0, h = Math.max(...zs) + 2 - z0;
    return { id, street: name, kind: 'junction', asphalt: material === 'asphalt',
      x: cx / arms.length, z: cz / arms.length, corners, entrances, x0, z0, w, h };
  });
}

function paintJunction(c, j, width, height, white) {
  c.scale(width / j.w, height / j.h);
  c.translate(-j.x0, -j.z0);
  for (const a of j.entrances) {
    c.save();
    c.translate(a.x, a.z);
    c.rotate(Math.atan2(a.ux, -a.uz));
    c.fillStyle = j.asphalt ? '#3a3b42' : '#645f5b';
    c.fillRect(-a.width / 2, SLOPE - .09, a.width, .09);
    c.fillStyle = c.strokeStyle = white;
    if (a.zebra) {
      const n = Math.max(4, Math.floor(a.width / .92));
      for (let i = 0; i < n; i++) c.fillRect(((i + .5) / n - .5) * a.width - .2, -2.6, .4, 2.4);
    }
    c.lineJoin = 'round';
    c.lineWidth = .18;
    // One outline triangle for each travel direction, also on a divided leg.
    for (const dir of a.flow ? [a.flow] : [-1, 1]) {
      const x = a.flow ? 0 : -dir * a.width / 4, y = SLOPE / 2;
      c.beginPath(); c.moveTo(x, y + dir * .65);
      c.lineTo(x - .8, y - dir * .6); c.lineTo(x + .8, y - dir * .6);
      c.closePath(); c.stroke();
    }
    c.restore();
  }
}

// A fan from the centre to the clockwise survey. Alternating edges are
// ramp crests and curb returns. Subdivide the top to follow the ground
// inside it, matching the vertices across each ramp with its outer ring.
function addJunction(j, pos, idx, tex, height) {
  const vertex = (x, z, rise) => {
    pos.push(x, LIFT.paint + rise, z);
    tex((x - j.x0) / j.w, 1 - (z - j.z0) / j.h);
  };
  const n = DIVISIONS, count = j.corners.length * n;
  const start = pos.length / 3;
  vertex(j.x, j.z, height);
  for (let row = 1; row <= n; row++) {
    const base = pos.length / 3;
    for (let i = 0; i < count; i++) {
      const side = Math.floor(i / n), t = i % n / n;
      const a = j.corners[side], b = j.corners[(side + 1) % j.corners.length];
      vertex(j.x + (a.x - j.x + (b.x - a.x) * t) * row / n,
        j.z + (a.z - j.z + (b.z - a.z) * t) * row / n, height);
      const p = base + i, q = base + (i + 1) % count;
      if (row === 1) idx.push(start, q, p);
      else idx.push(p - count, q - count, p, p, q - count, q);
    }
  }
  const rim = pos.length / 3 - count;
  j.entrances.forEach((a, k) => {
    let prev = rim + 2 * k * n;
    for (let row = 1; row <= 4; row++) {
      const base = pos.length / 3, t = row / 4;
      for (let i = 0; i <= n; i++) {
        const side = (i / n - .5) * a.width;
        vertex(a.x + side * a.uz - a.ux * t * SLOPE, a.z - side * a.ux - a.uz * t * SLOPE,
          height * (1 - t * t));
        if (i < n) idx.push(prev + i, prev + i + 1, base + i, base + i, prev + i + 1, base + i + 1);
      }
      prev = base;
    }
  });
}

export { raisedJunctions, paintJunction, addJunction };
