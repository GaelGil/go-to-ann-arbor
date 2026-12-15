// Extra sections for the nearby skinned body. Stay on the same bones,
// including at the waistband where the spine turns against the pelvis.
import * as THREE from 'three/webgpu';

const roll = (a, u) => .56 * Math.sin(a * 4 + u) + .44 * Math.sin(a * 7 - u * 1.7);

export function trouserFold(y, side, a) {
  const knee = Math.exp(-(((y - .49) / .1) ** 2));
  const ankle = Math.exp(-(((y - .17) / .076) ** 2));
  const slack = .0028 + knee * .005 + ankle * .006;
  return .002 + (knee + ankle) * .003 + slack * roll(side * a, y * 58);
}

export function sleeveFold(d, side, a) {
  const bend = Math.exp(-(((d - .304) / .078) ** 2));
  const gather = Math.exp(-(((d - .445) / .078) ** 2));
  const r = .006 + (.0035 + (bend + gather) * .006) * roll(side * a, d * 71 + 1);
  return d < .502 ? r : .001;
}

export function jacketFold(y, a) {
  if (y < .94 || y > 1.475) return 0;
  const gather = Math.exp(-(((y - 1.04) / .14) ** 2));
  const ripple = .0024 * Math.cos(a * 11 + y * 11) + .0035 * roll(a, y * 18);
  return .009 + .003 * Math.sin(y * 66) + ripple * (.62 + gather);
}

// From the neck lining up and over the rolled collar, then out onto
// the shoulders. The second shape folds down into a hood at the back.
export function addCollar(builder, part, ring, skinAt, close) {
  const sections = [
    // height, width, front, back, rise at nape, hood width, hood back, hood drop
    [1.488, .054, .042, .054, .009, .001, .004, .00],
    [1.505, .066, .066, .072, .020, .004, .026, .00],
    [1.510, .078, .076, .082, .023, .019, .036, .004],
    [1.507, .085, .078, .086, .022, .038, .052, .013],
    [1.487, .09, .075, .090, .016, .049, .087, .074],
    [1.472, .108, .073, .087, .009, .025, .083, .139],
    [1.455, .120, .057, .069, 0, -.006, .044, .158],
    [1.448, .108, .053, .056, 0, -.068, .013, .132]
  ];
  const rows = sections.filter((s, i) => close || ![1, 3, 6].includes(i)).map(([y, rx, front, back, rise, dx, dz, drop]) => {
    const outline = (f, hood) => {
      const n = close ? 24 : 12;
      const points = ring(y, rx, front, back, -.016, n, 2.35);
      return points.map((p, i) => {
        const a = i * Math.PI * 2 / n;
        const rear = .5 - .5 * Math.sin(a);
        const fold = hood * Math.max(0, rear - .18) * 1.22;
        p.x *= f ? .88 : 1;
        p.z *= f ? .9 : 1;
        p.x += Math.cos(a) * dx * Math.min(1, fold * 2);
        p.z -= fold * dz * (.93 + .095 * Math.cos(8 * a + y * 59));
        p.y += rise * (rear * 1.7 - .7) - drop * fold ** 1.6;
        return p;
      });
    };
    return { pts: outline(false, 0), ptsF: outline(true, 0), ptsH: outline(false, 1),
      skin: skinAt(Math.min(1.51, y)), axis: new THREE.Vector3(0, y, -.016) };
  });
  builder.loft(rows, part);
}

// Two padded straps continue from the back over the shoulder and
// around the ribs to the base of the bag. Orient the long side across
// the webbing, gradually turning the narrow end in along the flank.
export function addStraps(builder, part, skinAt, close) {
  const path = [
    [.095, 1.37, -.17, .019, .008, 0],
    [.101, 1.427, -.138, .022, .011, 0],
    [.107, 1.481, -.094, .025, .012, 0],
    [.108, 1.499, -.046, .026, .012, 0],
    [.106, 1.502, -.006, .026, .012, 0],
    [.099, 1.47, .059, .026, .012, 0],
    [.092, 1.408, .103, .026, .013, 0],
    [.095, 1.332, .123, .025, .012, 0],
    [.105, 1.263, .123, .024, .012, .04],
    [.122, 1.21, .11, .019, .010, .11],
    [.14, 1.189, .094, .019, .008, .25],
    [.16, 1.17, .052, .014, .005, .75],
    [.17, 1.149, -.015, .013, .004, 1.14],
    [.154, 1.128, -.085, .012, .004, 1.41],
    [.103, 1.119, -.157, .012, .005, 1.52]
  ].filter((s, i) => close || ![1, 3, 8, 10, 11, 13].includes(i));
  for (const side of [1, -1]) {
    const points = (female) => path.map(([x, y, z]) => new THREE.Vector3(
      side * x * (female ? .899 : 1), y - (female ? .006 : 0),
      z * (female ? .928 : 1) + (female && z > 0 ? .010 * Math.exp(-(((y - 1.33) / .055) ** 2)) : 0)
    ));
    const m = points(false), f = points(true);
    const rows = path.map(([, y, , width, depth, twist], i) => {
      const section = points => {
        const t = points[Math.min(i + 1, path.length - 1)].clone().sub(points[Math.max(i - 1, 0)]).normalize();
        const u = new THREE.Vector3(Math.cos(twist), -side * Math.sin(twist), points[i].z > .04 ? -.35 * side : 0);
        const v = new THREE.Vector3().crossVectors(t, u).normalize();
        u.crossVectors(v, t);
        const n = close ? 8 : 4;
        return Array.from({ length: n }, (_, j) => {
          const a = (j + .5) * Math.PI * 2 / n;
          const corner = t => Math.sign(t) * Math.sqrt(Math.abs(t));
          return points[i].clone().addScaledVector(u, width * corner(Math.cos(a))).addScaledVector(v, depth * corner(Math.sin(a)));
        });
      };
      return { pts: section(m), ptsF: section(f), skin: skinAt(y), axis: new THREE.Vector3(0, y, -.01) };
    });
    builder.loft(rows, part);
  }
}

// Knuckles start just inside the palm. Each finger curls towards it
// independently. Keep the palm centre on the rig's existing grip point.
export function addFingers(builder, part, bone, grip, ring, shM, shF, dir, side, twist) {
  const axis = new THREE.Vector3(0, 1, 0);
  const fingers = [
    // lateral offset along the knuckle line, length, radius, curl
    [.033, .080, .0102, .017],
    [.012, .089, .0103, .021],
    [-.009, .082, .0096, .024],
    [-.028, .067, .0086, .026]
  ];
  for (const [z, length, r, curl] of fingers) {
    const path = [[.011, .034], [-.008, .032], [-.024, .018], [-.028, -.002],
      [-.021, -.018], [-.014, -.024]].map(([y, depth]) => [y, depth, r, r]);
    const rows = [[0, 1.17], [.33, .98], [.58, .94], [.83, .81], [.96, .73], [1, .41]].map(([t, w], i) => {
      const d = .635 + t * length;
      const off = new THREE.Vector3(side * (.002 - t ** 1.7 * curl), 0, z * (1 + .09 * t))
        .applyAxisAngle(axis, twist);
      const section = (sh, f) => {
        const centre = sh.clone().addScaledVector(dir, d * (f ? .985 : 1)).addScaledVector(off, f ? .88 : 1);
        const radius = r * w * (f ? .88 : 1);
        return ring(centre, dir, radius, radius * .94, 6, 2, twist);
      };
      return { pts: section(shM, false), ptsF: section(shF, true),
        ptsG: gripSection(path, i, 6, -side * z), skin: [bone, grip, 1] };
    });
    builder.loft(rows, part, { capEnd: true });
  }
}

// Grip space: +X along the bar, +Y back to the wrist and +Z over
// the knuckles. Sweep rounded sections around a 32 mm shaft. The
// relaxed hand and the grip use corresponding vertices and caps.
function gripSection(profile, index, n, offset = 0) {
  const [y, z, rx, rz] = profile[index];
  const a = profile[Math.max(index - 1, 0)];
  const b = profile[Math.min(index + 1, profile.length - 1)];
  const dy = b[0] - a[0], dz = b[1] - a[1];
  const scale = rz / Math.hypot(dy, dz);
  return Array.from({length: n}, (_, j) => {
    const theta = j * Math.PI * 2 / n;
    return new THREE.Vector3(offset + rx * Math.cos(theta), y + dz * Math.sin(theta) * scale, z - dy * Math.sin(theta) * scale);
  });
}

const fist = [
  [.099, 0, .028, .022], [.073, .001, .031, .022],
  [.044, .011, .042, .026], [.008, .031, .041, .017]
];
// The ball of the thumb starts inside the wrist and turns up beside
// the index finger. Last coordinate is the offset along the grip.
const thumb = [
  [.074, .004, .010, .009, .012], [.059, -.006, .021, .019, .017],
  [.044, -.016, .019, .018, .024], [.035, -.024, .014, .014, .032],
  [.024, -.031, .012, .011, .037], [.013, -.032, .011, .010, .038],
  [.005, -.031, .009, .008, .038], [.002, -.030, .005, .004, .038]
];

export function grasp(rows, grip, side, isThumb = false) {
  const path = isThumb ? thumb : fist;
  rows.forEach((row, i) => {
    row.ptsG = gripSection(path, i, row.pts.length, isThumb ? -side * thumb[i][4] : 0);
    row.skin[1] = grip;
    // Meet the sleeve on the forearm, take the bar's orientation in the palm.
    row.skin[2] = isThumb ? 1 : [0, .52, 1, 1][i];
  });
}
