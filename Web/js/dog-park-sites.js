// Positions in the same x/z metres as GEO.parks. Follow the large runs,
// not park centroids (Olson's centroid is in the water). Simplified from
// Washtenaw 2026 orthophotos, inset to clear the game's paths + river.
// https://www.a2gov.org/parks-and-recreation/activities/dog-parks/
// The first edge holds the entrance. Wind clockwise on the map so the
// left-hand normal in x/z points INTO the run. Keep both gates on-site.
export const GATE_HALF = 1.24, GATE_DEPTH = 3.25;
export const AGILITY = { x:3912.6, bar:5694, tunnel:5684, ramp:5673, half:.93, length:2.7, rise:1.27 };
export const DOG_PARKS = [
  {
    id: 'olson-dogs', name: 'Olson Park Dog Park', short: 'Olson Dog Park',
    ring: [1429,-4168.5, 1467,-4180.5, 1475,-4158, 1474,-4112, 1441,-4112, 1428,-4142],
    gateX: 1461, gateZ: -4178.6053, aim: -.22,
    centerX: 1452, centerZ: -4147,
    aisle: [1415,-4179, 1449,-4189.5],
    breeds: [5, 3, 0, 8, 14, 2],
    benches: [[1440,-4161,.6], [1468,-4133,-1.6]],
    logs: [[1456,-4159,.25], [1449,-4133,-.56]]
  },
  {
    id: 'swift-dogs', name: 'Swift Run Dog Park', short: 'Swift Run Dog Park',
    agility: AGILITY,
    ring: [3913,5716, 3892,5716, 3867,5713, 3831,5700, 3807,5681, 3792,5656,
      3787,5630, 3789,5620, 3885,5610, 3882,5517, 3888,5510, 3956,5510,
      3978,5534, 3979,5660, 3972,5676, 3950,5688, 3920,5703],
    gateX: 3909, gateZ: 5716, aim: -2.92,
    centerX: 3897, centerZ: 5665,
    aisle: [3948,5763.55, 3912,5766.42],
    breeds: [5, 7, 1, 4, 10, 15],
    benches: [[3916,5698,-2.65], [3883,5706,2.6]],
    logs: [[3904,5695,-.27], [3887,5679,.38]]
  },
  {
    id: 'broadway-dogs', name: 'Broadway Park Dog Park', short: 'Broadway Dog Park',
    ring: [658,-918, 665,-918, 688,-868, 708,-851, 739,-828, 726,-807, 631,-849,
      634,-863, 646,-874, 652,-883, 656,-895],
    gateX: 661.3, gateZ: -918, aim: .14,
    centerX: 665, centerZ: -866,
    breeds: [5, 11, 9, 13, 16, 6], visiting: 12,
    benches: [[667,-898,-.36], [644,-854,2.3]],
    logs: [[666,-886,-.35], [658,-854,.4]]
  }
];
for (const site of DOG_PARKS) {
  const a = site.ring, dx = a[2] - a[0], dz = a[3] - a[1], len = Math.hypot(dx, dz);
  site.fx = -dz / len;
  site.fz = dx / len;
  site.x = site.gateX + site.fx * 5.9;
  site.z = site.gateZ + site.fz * 5.9;
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let j = 0; j < a.length; j += 2) {
    x0 = Math.min(x0, a[j]); x1 = Math.max(x1, a[j]);
    z0 = Math.min(z0, a[j + 1]); z1 = Math.max(z1, a[j + 1]);
  }
  site.minX = x0; site.maxX = x1; site.minZ = z0; site.maxZ = z1;
}

export function nearDogPark(x, z, pad = 0) {
  for (let i = 0; i < DOG_PARKS.length; i++) {
    const p = DOG_PARKS[i];
    if (x >= p.minX - pad && x <= p.maxX + pad && z >= p.minZ - pad && z <= p.maxZ + pad) return p;
  }
  return null;
}

export function dogParkAt(x, z) {
  const p = nearDogPark(x, z);
  if (!p) return null;
  const a = p.ring;
  let inside = false;
  for (let i = 0, j = a.length - 2; i < a.length; j = i, i += 2) {
    if ((a[i + 1] > z) !== (a[j + 1] > z) &&
        x < a[i] + (a[j] - a[i]) * (z - a[i + 1]) / (a[j + 1] - a[i + 1])) inside = !inside;
  }
  return inside ? p : null;
}

// Keep the gate, greeting spot, landing ends and both sets of legs clear.
// Preserve the older shade trees elsewhere in the runs, notably Broadway.
export function dogParkFixture(x, z) {
  const p = nearDogPark(x, z, 4);
  if (!p) return false;
  const a = p.agility;
  if (a && Math.abs(x-a.x) < 3.1 && z > a.ramp-7 && z < a.bar+6) return true;
  const ax = x - p.gateX, az = z - p.gateZ, inward = ax*p.fx + az*p.fz;
  // Leave room for both posts and the waste bin flanking the outer gate.
  if (inward > -3 && inward < 10 && Math.abs(ax*p.fz - az*p.fx) < (inward < 2 ? 4.3 : 2.6)) return true;
  for (let j = 0; j < 2; j++) {
    const a = j ? p.logs : p.benches;
    for (let i = 0; i < a.length; i++) if ((x-a[i][0])**2 + (z-a[i][1])**2 < 4) return true;
  }
  return false;
}

export function closestDogPark(x, z) {
  let best = Infinity, site = null;
  for (let i = 0; i < DOG_PARKS.length; i++) {
    const p = DOG_PARKS[i], d = (x - p.x) ** 2 + (z - p.z) ** 2;
    if (d < best) { best = d; site = p; }
  }
  return site;
}
