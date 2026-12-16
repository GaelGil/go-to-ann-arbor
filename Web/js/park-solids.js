// Local support points of the park-fixtures models, measured at the
// outside edges of the slats, cast feet, rack and rim. The full mesh
// buffers can be released once uploaded. All instances share these sets.
import * as THREE from 'three/webgpu';

function frame(centre, fling, launch, profile, faces) {
  const points = [];
  for (const [x, y, z] of profile) {
    points.push(-x, y, z, x, y, z);
    if (x >= .91) points.push(0, y, z); // a long slat can bridge a crest
  }
  return {
    centre, fling, launch, points: new THREE.Float32BufferAttribute(points, 3),
    // Outward normals of stable resting faces. A long seat cannot
    // balance on a narrow end board. A tipped one can rest on the
    // back and feet, or the top of the return and the back rail.
    faces: faces.map(([y, z]) => new THREE.Vector3(0, y, z).normalize()),
    wide: true
  };
}

const bench = frame(.444, .52, 1.98, [
  [.829, 0, -.231], [.829, 0, .231], [.829, .029, .231],
  [.91, .427, .209], [.91, .47, .209], [.91, .427, -.209],
  [.91, .544, -.22], [.91, .883, -.269], [.91, .888, -.24],
  [.809, .397, -.248], [.809, .866, -.332], [.8, .674, .147],
  [.8, .642, .18], [.8, .595, .191]
], [[-1, 0], [-.116, -1], [1, .548], [.046, 1]]);

const picnic = frame(.386, .44, 1.65, [-1, 1].flatMap(s => [
  [.751, 0, s * .591], [.733, .352, s * .73],
  [.943, .418, s * .751], [.943, .46, s * .751],
  [.943, .72, s * .386], [.943, .771, s * .386]
]), [[-1, 0], [1, 0], [-.382, 1], [-.382, -1]]);

function can() {
  const points = [], faces = [new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, 1, 0)];
  for (let j = 0; j < 16; j++) {
    const a = j * Math.PI / 8, x = Math.sin(a), z = Math.cos(a);
    points.push(.24 * x, -.041, .24 * z, .281 * x, .098, .281 * z,
      .31 * x, .898, .31 * z, .279 * x, .939, .279 * z);
    faces.push(new THREE.Vector3(x, -.036, z).normalize());
  }
  return { centre: .45, fling: .8, launch: 3.7, points: new THREE.Float32BufferAttribute(points, 3), faces };
}

const trash = can();

export function parkSolid(item) {
  if (item.kind === 'trash') return trash;
  // The tables in custom landmarks use their own geometry and origin.
  if (!item.feet) return null;
  if (item.kind === 'picnic') return picnic;
  if (item.kind === 'bench') return bench;
  return null;
}
