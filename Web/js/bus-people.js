// Timetable buses reuse the same skinned crowd as riders on the
// street. Keep the first row by the curb free for the player.
import * as THREE from 'three/webgpu';
import { PersonRig } from './pedestrians.js';
import { DRIVER, RIDER, busDriver } from './bus-layout.js';

const row = (x, y, z) => ({ x, y, z });
const seats = [
  row(.977, .421, RIDER.z), row(-.977, .421, .268), row(.537, .745, -2.689),
  row(-.977, .834, -4.614), row(.977, .834, -5.412), row(-.537, .421, .268),
  row(.977, .745, -2.689), row(-.537, .834, -5.412)
];
const seated = {
  hip: [0, .457, -.036], shoulder: [0, .997, -.104], hand: [.147, .583, .29],
  foot: [.138, .073, .483], head: [0, 0]
};

export const MAX_CREW = seats.length + 1;

function makeCrew(id, lean) {
  const count = lean ? 2 : 3 + (id * 7 + 1) % 6, crew = [];
  for (let i = 0; i <= count; i++) {
    const seed = (id + 7) * 71 + 41 * i;
    const rig = new PersonRig({
      seed, scale: .927 + (seed % 13) * .008, hair: ((seed * 7) % 11) / 13,
      female: (seed % 7) < 3, girth: .89 + (seed % 5) * .035
    });
    if (i === 0) rig.setStyle(4);
    const seat = i ? seats[(3 * id + i) % seats.length] : DRIVER;
    crew.push({ rig, seat });
  }
  return crew;
}

export function busOccupants(crowd, lean) {
  const root = new THREE.Object3D(), driver = busDriver();
  return (bus, matrix, distance, clock, turn) => {
    if (distance > (lean ? 49 : 79)) return;
    const crew = bus.crew ??= makeCrew(bus.variant, lean);
    root.quaternion.setFromRotationMatrix(matrix);
    for (let i = 0; i < crew.length; i++) {
      const { seat: { x, y, z }, rig } = crew[i];
      root.position.set(x, y, z).applyMatrix4(matrix);
      if (i) {
        const phase = clock * .694 + rig.seed;
        seated.head[0] = .24 * Math.sin(phase) + .08 * Math.sin(phase * 3.7);
        seated.head[1] = .065 + .088 * Math.cos(phase * .76);
      }
      rig.perch(root, i ? seated : driver(turn));
      // Outside, the laminated glass loses the fine detail first.
      const far = distance > (i ? 23 : 35);
      crowd.add(rig, far ? 50 : lean || (i && distance > 7) ? 18 : distance);
    }
  };
}
