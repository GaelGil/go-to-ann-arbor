// Body shells are shared between matching cars. Each bogie pivots at
// its centre plate. Its wheelsets follow the grade and the bend in the
// surveyed track independently of the much longer body between them.
import * as THREE from 'three/webgpu';
import { cabInterior } from './rail-cab.js';
import { metalwork } from './metalwork.js';
import { AXLE, bogie, trainFinish, trainLettering } from './rail-parts.js';
import { charger, coach } from './rail-passenger.js';
import { diesel, boxcar, hopper, tank, freightPaint } from './rail-freight.js';
import { RAIL_TOP } from './rail-profile.js';

const bodies = { charger, coach, diesel, boxcar, hopper, tank };
const CAB_BACK = { charger: 2.2, diesel: 4.3 };

export function rollingStock(group, weather, full, sample) {
  const letter = trainLettering();
  const skins = [-1, 0, 1].map(role => trainFinish(weather, letter.map, role));
  const gear = bogie(full);
  const iron = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: .58, metalness: .34 });
  iron.userData.snow = .14;
  const shapes = new Map();

  function make(spec, line, number) {
    const [kind, code] = spec.split(':'), reverse = code === 'rev';
    const unit = kind === 'charger' ? reverse ? '4614' : '4612' :
      kind === 'diesel' ? line.startsWith('Great Lakes') ? '391' : number ? '3926' : '3923' : null;
    const freight = !unit && kind !== 'coach';
    const id = number + (line.startsWith('Great Lakes') ? 30 : 0);
    // Freight stencils identify the individual car. Coaches, trucks
    // and materials stay common across the consist.
    const key = unit || (freight ? spec + '/' + id : spec);
    if (!shapes.has(key)) {
      const b = metalwork();
      const L = bodies[kind](b, letter, full, unit || (code ? Number(code) : undefined), id);
      if (unit) cabInterior(b, letter, kind, full);
      const geo = b.geometry();
      if (full && freight) freightPaint(geo, letter, kind, id);
      if (reverse) geo.rotateY(Math.PI);
      // Static multi-draw would freeze singleton cars at world origin.
      geo.userData.shared = true;
      shapes.set(key, { geo, L });
    }
    const { geo, L } = shapes.get(key);
    const mesh = new THREE.Mesh(geo, skins[1]);
    mesh.name = unit ? `${kind} ${unit}` : kind;
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
    const trucks = [-1, 1].map(() => {
      const m = new THREE.Mesh(gear, iron);
      m.name = 'Bogie';
      m.castShadow = m.receiveShadow = true;
      mesh.add(m);
      return m;
    });
    return { mesh, L, kind, trucks, reverse, cab: CAB_BACK[kind] };
  }

  const a = {}, b = {}, inv = new THREE.Quaternion();
  function truck(path, s, turned, m) {
    sample(path, s - AXLE, a);
    sample(path, s + AXLE, b);
    // Extrapolate the last few metres off either end as a car comes
    // into town. Never pile both trucks up on the end of the line.
    if (s - AXLE < 0 || s + AXLE > path.length) {
      const edge = s < AXLE ? 0 : path.length - 2 * AXLE;
      sample(path, edge, a);
      sample(path, edge + 2 * AXLE, b);
      const t = (s - AXLE - edge) / (2 * AXLE);
      const dx = t * (b.x - a.x), dy = t * (b.y - a.y), dz = t * (b.z - a.z);
      a.x += dx; a.y += dy; a.z += dz;
      b.x += dx; b.y += dy; b.z += dz;
    }
    const dx = b.x - a.x, dz = b.z - a.z;
    m.position.set((a.x + b.x) / 2, (a.y + b.y) / 2 + RAIL_TOP, (a.z + b.z) / 2);
    m.rotation.set((turned ? 1 : -1) * Math.atan2(b.y - a.y, Math.hypot(dx, dz)),
      Math.atan2(dx, dz) + (turned ? Math.PI : 0), 0, 'YXZ');
  }

  function pose(train, car, mid) {
    const { mesh, L, trucks } = car;
    const turned = train.turned, path = train.path.rail || train.path;
    const offset = (L * .5 - 2.6) * (turned ? -1 : 1);
    truck(path, mid - offset, turned, trucks[0]);
    truck(path, mid + offset, turned, trucks[1]);
    const p = trucks[0].position, q = trucks[1].position;
    mesh.position.addVectors(p, q).multiplyScalar(.5);
    const dx = q.x - p.x, dz = q.z - p.z;
    mesh.rotation.set(-Math.atan2(q.y - p.y, Math.hypot(dx, dz)), Math.atan2(dx, dz), 0, 'YXZ');
    inv.copy(mesh.quaternion).invert();
    for (const m of trucks) {
      m.position.sub(mesh.position).applyQuaternion(inv);
      m.quaternion.premultiply(inv);
    }
    // On a push-pull service the end showing white lights changes at
    // reversal. A trailing freight unit's lamps stay dark.
    mesh.material = car === train.cars[0] ? skins[2] : car.cab && car === train.cars.at(-1) ? skins[0] : skins[1];
  }
  return { make, pose };
}
