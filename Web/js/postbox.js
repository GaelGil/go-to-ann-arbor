// The pivot of a broken-away curbside post stays at lawn level. Local
// +Z looks toward the street. Dimensions in metres, including the door.
import { metalwork } from './metalwork.js';

const wood = { kind: 1, rough: .81, metal: 0 };
const enamel = { kind: 2, rough: .39, metal: .26 };
const lettering = { kind: 3, rough: .38, metal: .19 };
const nickel = { rough: .31, metal: .69 };
const red = { rough: .36, metal: .13 };
const body = 0x35404b, edge = 0x62686a, bright = 0xc7c2af;

function post(a, rich) {
  // Let the foot into the lawn so there is no daylight under the
  // downhill corner. The crossarm sits on the end of the upright.
  a.box(.096, 1.031, .096, 0, .4535, -.117, 0x94704d, wood);
  a.box(.115, .071, .471, 0, .9855, -.003, 0xac8662, wood);
  if (!rich) return;
  // A diagonal, square-cut at the upright and sawn level at the arm.
  const end = x => [[x, .634, -.072], [x, .727, -.072], [x, .951, .123], [x, .951, .206]];
  const L = end(-.037), R = end(.037);
  a.cap(L, 0x876649, wood, true);
  a.cap(R, 0x876649, wood);
  a.face(R[1], L[1], L[2], R[2], 0x957557, wood);
  a.face(L[0], R[0], R[3], L[3], 0x725840, wood);
  for (const s of [-1, 1]) {
    a.rod([.056 * s, .987, -.121], [.063 * s, .987, -.121], .012, edge, nickel, 6);
  }
  a.box(.157, .024, .446, 0, 1.018, .019, 0x74543b, wood);
}

const paper = [0, 0, 1, 1];
function casing(a, rich) {
  // A steel sheet folded over the curved top, with a return at
  // each edge. The gaskets leave a reveal around the pressed lid.
  const n = rich ? 12 : 7;
  const arc = (z, d) => {
    const r = .087 + d;
    const p = [[-r, 1.021 - d, z], [r, 1.021 - d, z]];
    for (let j = 0; j <= n; ++j) {
      const t = Math.PI * j / n;
      p.push([r * Math.cos(t), 1.14 + r * Math.sin(t), z]);
    }
    return p;
  };
  const back = arc(-.217, 0), mouth = arc(.25, 0);
  const wrap = p => [...p.slice(1), p[0]];
  a.skin([wrap(back), wrap(mouth)], body, enamel, false);
  a.face(back[0], back[1], mouth[1], mouth[0], body, enamel);
  a.cap(back, body, enamel, true);
  if (rich) {
    for (const z of [-.216, .238]) {
      a.skin([arc(z - .003, 0), arc(z, .003), arc(z + .006, .003), arc(z + .009, 0)], edge, nickel);
    }
    a.skin([mouth, arc(.257, -.002)], 0x171d22);
    a.skin([arc(.254, -.002), arc(.257, .004), arc(.265, .004), arc(.269, -.002)], body, enamel);
    a.cap(arc(.269, -.002), body, enamel);
    a.rod([-.074, 1.03, .269], [.074, 1.03, .269], .006, edge, nickel);
    a.box(.031, .01, .095, 0, 1.231, .239, bright, nickel);
    a.box(.027, .052, .007, 0, 1.211, .285, edge, nickel);
    a.box(.061, .009, .031, 0, 1.185, .296, bright, nickel);
    // Brass-edged plates on the carrier's side and below the latch.
    // Both follow the post, even when it gets knocked over.
    a.face([-.065, 1.086, .270], [.065, 1.086, .270], [.065, 1.149, .270], [-.065, 1.149, .270],
      body, lettering, paper);
    a.face([-.088, 1.043, -.102], [-.088, 1.043, .122], [-.088, 1.123, .122], [-.088, 1.123, -.102],
      body, lettering, paper);
  } else {
    a.skin([mouth, arc(.266, .005)], edge);
    a.cap(arc(.266, .005), body, enamel);
    a.box(.049, .017, .05, 0, 1.22, .269, bright, nickel);
  }
}

function signal(a, raised, rich) {
  const r = 0xe03425;
  // One lever rotates about the same stud. The folded tip clears
  // the housing whether it points up or back along the side.
  const blade = (h, w, u, v) => {
    if (raised) a.box(.011, h, w, .101, 1.101 + u, .139 + v, r, red);
    else a.box(.011, w, h, .101, 1.101 + v, .139 - u, r, red);
  };
  blade(.16, .024, .063, 0);
  blade(.062, .073, .174, .023);
  if (rich) {
    a.rod([.086, 1.101, .139], [.096, 1.101, .139], .028, edge, nickel, 9);
    a.rod([.096, 1.101, .139], [.111, 1.101, .139], .011, bright, nickel);
  } else a.box(.018, .041, .041, .092, 1.101, .139, bright, nickel);
}

export function postbox(raised, rich) {
  const a = metalwork();
  post(a, rich);
  casing(a, rich);
  signal(a, raised, rich);
  const geo = a.geometry();
  if (!rich) {
    geo.deleteAttribute('uv');
    geo.deleteAttribute('finish');
    // Every square uses this same pair on the lower tiers.
    geo.userData.keepArrays = geo.userData.shared = true;
  }
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}
