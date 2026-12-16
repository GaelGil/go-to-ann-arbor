import * as THREE from 'three/webgpu';

// One cut for the lettered valance, the folded cloth and the two boxes on
// small devices. X points to the street, Z runs along the shop wall.
export const canopy = { out: .75 + .75 * Math.cos(.32), top: 3.10 - .75 * Math.sin(.32), height: .4 };

export function shopAwning(light) {
  const front = canopy.out - .75, head = canopy.top - 3.05;
  const base = head - canopy.height, back = -.77;
  const pos = [], tint = [], idx = [];
  function patch(a, b, c, d, start, end = start) {
    const k = pos.length / 3;
    pos.push(...a, ...b, ...c, ...d);
    for (const v of [start, start, end, end]) tint.push(v, v, v);
    idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  const panels = light ? 8 : 12;
  const run = [[back, .317, .63], [-.1, .072, 1.07], [front - .061, head + .028, 1.24],
    [front + .012, head, 1.07], [front + .012, head - .032, .77]];
  for (let i = 0; i < panels; i++) {
    const u = i / panels - .5, v = (i + 1) / panels - .5;
    const tone = i % 2 ? .92 : 1;
    // Slight sag between the wall rail, centre stay and rolled nose.
    for (let k = 1; k < run.length; k++) {
      const [x, y, s] = run[k - 1], [p, q, t] = run[k];
      patch([x, y, u], [x, y, v], [p, q, v], [p, q, u], s * tone, t * tone);
    }
    patch([front + .012, head - .032, u], [front + .012, head - .032, v],
      [front, base + .016, v], [front, base + .016, u], .81 * tone, tone);
    // Sewn scallops below the shop name. Keep every peak below its ink.
    const steps = light ? 2 : 4;
    for (let j = 0; j < steps; j++) {
      const z0 = u + (v - u) * j / steps, z1 = u + (v - u) * (j + 1) / steps;
      const a = base - .066 * Math.sin(Math.PI * j / steps), b = base - .066 * Math.sin(Math.PI * (j + 1) / steps);
      patch([front, base + .016, z0], [front, base + .016, z1], [front, b, z1], [front, a, z0], tone, .88);
      patch([front, a, z0], [front, b, z1], [front - .004, b - .019, z1], [front - .004, a - .019, z0], 1.69);
    }
  }
  // Fold the ends under the stay, and close the back for the sidewalk view.
  for (const z of [-.5, .5]) {
    for (let i = 1; i < run.length - 1; i++) {
      const [x, y] = run[i - 1], [p, q] = run[i];
      let a = [x, y, z], b = [p, q, z];
      if (z > 0) [a, b] = [b, a];
      patch(a, b, [b[0], head - .08, z], [a[0], head - .08, z], .83, .53);
    }
  }
  patch([back, head - .08, -.5], [front, head - .08, -.5], [front, head - .08, .5], [back, head - .08, .5], .44);
  patch([front - .014, head - .07, .5], [front - .014, head - .07, -.5], [front - .014, base, -.5], [front - .014, base, .5], .39);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(tint, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}
