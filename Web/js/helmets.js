// In head-bone space. The base of the neck is below the origin, eyes
// just above 10 cm. Each shell and its small parts batch into the same
// mesh as before, including the instanced helmets on traffic.
import * as THREE from 'three/webgpu';

const PI = Math.PI;
const PAINT = { paint: 1, rough: .21, metal: .08 };
const RUBBER = { rough: .75 };
const TRIM = { rough: .32, metal: .42 };
const DARK = 0x15171a;

// A grid over the curved surface. Sharing the seam keeps the normals
// continuous right round the helmet. Open grids form the individual
// air channels, visor, peak and the webs of the chin strap.
function panel(b, nx, ny, point, hex, finish, closed = false) {
  const pos = [], idx = [], n = closed ? nx : nx + 1;
  for (let j = 0; j <= ny; j++) {
    for (let i = 0; i < n; i++) {
      pos.push(...point(i / nx, j / ny));
      if (j === ny || i === nx) continue;
      const l = j * n + i, r = j * n + (i + 1) % n;
      idx.push(l, r, l + n, r, r + n, l + n);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  b.add(g, hex, finish);
}

function straps(b, low) {
  for (const s of [-1, 1]) {
    const buckle = [s * .071, .028, .034];
    const web = pts => panel(b, 1, pts.length - 1, (u, v) => {
      const [x, y, z] = pts[Math.round(v * (pts.length - 1))];
      return [x, y, z + (s * u - s * .5) * .013];
    }, 0x242528, RUBBER);
    web([[0, -.018, .054], [s * .043, -.012, .053], buckle, [s * .079, .053, .049],
      [s * .084, .09, .054], [s * .094, low, .052]]);
    web([buckle, [s * .086, .052, -.023], [s * .101, low - .022, -.07]]);
    b.box(.011, .013, .022, ...buckle, DARK, TRIM);
  }
  b.box(.02, .01, .018, -.044, -.012, .053, 0xa01e15, RUBBER);
}

function bicycle(b) {
  // Sweep a half hoop from brow to nape. A continuous charcoal liner
  // shows in the gaps between the raised ribs. The rim pitches up at
  // the front to leave the eyes clear when the rider leans forward.
  const hoop = (a, t, h = 0) => {
    const f = Math.cos(t), r = Math.sin(t);
    return [(.119 + h) * r * Math.sin(a), .121 + .024 * f + (.144 + h) * r * Math.cos(a),
      -.016 + (.155 + h) * f];
  };
  panel(b, 20, 20, (u, v) => hoop((u - .5) * PI, .002 + v * (PI - .004)), 0x22242a, RUBBER);
  // Lower roll of the EPS liner, taken back inside the skull.
  panel(b, 28, 3, (u, v) => {
    const [dr, dy] = [[-.034, -.005], [-.012, -.014], [-.002, -.009], [0, .002]][Math.round(v * 3)];
    const a = PI * 2 * u;
    return [(.119 + dr) * Math.sin(a), .121 + .024 * Math.cos(a) + dy, -.016 + (.155 + dr) * Math.cos(a)];
  }, DARK, RUBBER, true);
  // Each intake narrows into the rim, its two walls rolling back
  // down to the foam. A long reflective flash on either flank.
  function rib(mid, half, ink, t0, t1, h) {
    panel(b, 4, 16, (u, v) => {
      const t = t0 + (t1 - t0) * v, edge = Math.abs(2 * u - 1);
      const width = half * (1 - .25 * Math.sin(t) ** 2);
      const height = h * (1 - .24 * edge * edge - .95 * edge ** 6) * Math.min(1, v * 14, (1 - v) * 14);
      return hoop(mid + width * (2 * u - 1), t, height);
    }, ink, ink === 0 ? PAINT : TRIM);
  }
  rib(0, .207, 0, .28, PI - .22, .010);
  for (const s of [-1, 1]) {
    rib(.413 * s, .206, 0, .34, PI - .28, .013);
    rib(.849 * s, .23, 0, .52, PI - .41, .012);
    rib(1.33 * s, .25, 0, .63, PI - .49, .008);
    rib(1.34 * s, .054, 0x466888, 1.46, 2.76, .011);
    b.disc(.009, .009, .115 * s, .14, -.033, DARK, TRIM, 10);
  }
  // Painted brow joins the intakes at the leading edge. Its arch
  // thickens the rim above the temples, with a short central badge.
  panel(b, 20, 5, (u, v) => {
    const a = (u - .5) * PI;
    return hoop(a, .02 + (.36 + .32 * Math.sin(a) ** 2) * v, .0045 * (1 - v * v));
  }, 0, PAINT);
  b.blob(.021, .007, .006, 0, .158, .142, 0x325673, TRIM);
  // Small curved peak and rear adjuster.
  panel(b, 12, 2, (u, v) => {
    const a = u * 2 - 1;
    return [.096 * a, .139 - .016 * a * a + .002 * v, .176 - .105 * a * a - .057 * v];
  }, DARK, RUBBER);
  b.box(.053, .02, .022, 0, .104, -.169, DARK, RUBBER);
  b.box(.044, .011, .005, 0, .106, -.181, 0xc62218, TRIM);
  straps(b, .126);
}

function motor(b, full) {
  // Section widths tucking under the chin, a broad brow and a round
  // crown. The open shell ends at the brow with cheek pads on the sides.
  const shell = [[-.027, .113, .146, .011], [-.016, .125, .158, .01],
    [.028, .134, .16, .006], [.071, .137, .155, -.002], [.127, .136, .157, -.006],
    [.16, .131, .151, -.008], [.198, .121, .139, -.008], [.225, .106, .122, -.008],
    [.249, .082, .093, -.009], [.265, .053, .06, -.012], [.273, .022, .024, -.013], [.274, .001, .001, -.013]];
  const surface = (a, k, off = 0) => {
    const j = Math.min(shell.length - 2, Math.floor(k)), f = k - j;
    const at = i => shell[j][i] * (1 - f) + shell[j + 1][i] * f;
    return [(at(1) + off) * Math.sin(a), at(0), at(3) + (at(2) + off) * Math.cos(a)];
  };
  const start = full ? 0 : 5;
  panel(b, 28, 11 - start, (u, v) => surface(u * 2 * PI, start + v * (11 - start)), 0, PAINT, true);
  // Piping and rubber roll along the bottom of the shell.
  const roll = (start, end, k) => panel(b, 28, 3, (u, v) => {
    const a = start + u * (end - start);
    const [dr, dy] = [[-.07, .015], [-.025, -.012], [.001, -.005], [.003, .006]][Math.round(v * 3)];
    const p = surface(a, k, dr);
    p[1] += dy;
    return p;
  }, DARK, RUBBER);
  if (full) {
    roll(0, 2 * PI, 0);
    // Rubber seal and visor share the curvature and the same pivots.
    // Bring the visor over the nose and let it narrow at the temples.
    function visor(span, lift, edge, ink, finish) {
      panel(b, 20, 5, (u, v) => {
        const s = u * 2 - 1, a = s * span;
        const k = 2.76 + .81 * s * s + v * (2.48 - 1.3 * s * s) + edge * (v * 2 - 1);
        return surface(a, k, lift + .009 * (1 - s * s));
      }, ink, finish);
    }
    visor(1.38, .005, .09, DARK, RUBBER);
    visor(1.31, .008, -.025, 0x344654, { rough: .075, metal: .47 });
    for (const s of [-1, 1]) {
      b.disc(.022, .011, s * .138, .113, .033, DARK, TRIM, 14);
      b.disc(.012, .012, s * .14, .113, .033, 0x626871, TRIM, 12);
      b.disc(.006, .013, s * .141, .113, .033, DARK, RUBBER, 6);
    }
    for (let i = 0; i < 3; i++) {
      panel(b, 8, 1, (u, v) => surface((u - .5) * (.5 - .05 * i),
        1.44 + i * .23 + v * .13 - .12 * Math.abs(u * 2 - 1), .002), DARK, RUBBER);
    }
    // Twin upper intakes, swept reflective stripes and rear extractor.
    for (const s of [-1, 1]) {
      panel(b, 4, 3, (u, v) => surface(s * .42 + (u - .5) * (.28 - v * .12), 5.63 + v * 1.24, .003), DARK, TRIM);
      panel(b, 12, 1, (u, v) => surface(PI + s * (u * 1.73), 3.16 + .81 * (1 - u) + v * .19, .003), 0xa3a6aa, TRIM);
    }
    panel(b, 8, 1, (u, v) => surface(PI + (u - .5) * .94, 6.5 + v * .41, .003), DARK, TRIM);
  } else {
    // Cheek pads continue down behind the jaw, clear of the eyes.
    const edge = k => .293 * PI + (5 - k) * .065;
    panel(b, 20, 4, (u, v) => {
      const k = 1 + v * 4, a = edge(k);
      return surface(a + u * (2 * PI - a * 2), k);
    }, 0, PAINT);
    roll(edge(1), 2 * PI - edge(1), 1);
    roll(-edge(5), edge(5), 5);
    for (const s of [-1, 1]) {
      panel(b, 3, 4, (u, v) => {
        const k = 1 + 4 * v;
        return surface(s * (edge(k) - .047 + u * .103), k, .004 - .037 * (1 - u) ** 3);
      }, DARK, RUBBER);
      b.disc(.017, .009, s * .128, .156, .036, DARK, TRIM, 12);
      b.disc(.008, .009, s * .13, .156, .036, 0xb5b8bc, TRIM, 10);
    }
    panel(b, 16, 3, (u, v) => {
      const a = (u - .5) * 2.49;
      return [.137 * Math.sin(a), .166 + .013 * v - .015 * Math.abs(Math.sin(a)),
        (.204 - .079 * v) * Math.cos(a) - .008];
    }, 0x25262b, TRIM);
    straps(b, .132);
  }
}

export function buildShell(b, type) {
  if (type === 'bike') bicycle(b);
  else motor(b, type === 'full');
}
