// A few tenants occupy converted houses. Identify their property in
// the survey, then let the actual entrance (including its steps and
// roof clearance) place the paint when that square streams in.
// Centre of property, tenant, maximum width, dark ink on light trim,
// then, for canvas, cloth and piping colours and optional stripe.
const properties = [
  [707.5, 64, 'Jamaican Jerk Pit', 5.8, false, 0x175344, 0xe6b44e],
  [4444.25, -2835.75, 'Sweetwaters Coffee & Tea', 7.5, false, 0x782b36, 0xd8bb88],
  [1027, 1202.25, "Sergeant Pepper's General Store", 8.3, false, 0x253b35, 0xd6ac62],
  [1059, 631.5, "Ray's Red Hots", 5.45, false, 0x9b2923, 0xf1dbad, 0xf7e8ca],
  // Hazel faces the street along the south wing, away from the
  // residential entry across the courtyard. Measure from its west end.
  [1812, 2582.5, 'Hazel Coffee Co.', 6.15, false, 0x4f372e, 0xd3b381, 0, { rect: 1, side: 1, inset: 4.4 }],
  [380.75, 92.75, 'Ivory Photo', 4.9, false],
  [406.25, 79.5, 'Chang Jung Mi Hair Collection', 7.8, true],
  [-1413.25, 311.5, 'Rudolf Steiner Health Center', 3.99, true],
  [789.25, -359.5, 'Regine M. Dailey Dentistry', 7.8, true],
  [786.75, -459, 'McNamara Orthodontics', 8.3, true],
  [-784.5, -255.5, 'Robert Stevenson, DDS', 6.3, false],
  [-224.75, -395.75, 'Cyrus Interiors', 5.6, true]
];

export function registerHouseSigns(records, signs, bands) {
  if (!signs?.list) return;
  const { list, names } = signs;
  const byX = new Map(properties.map(p => [p[0], p]));
  for (const record of records) {
    const spec = byX.get(record.cx);
    if (!spec || spec[1] !== record.cz) continue;
    const [, , tenant, width, light, canvas, piping, stripe, wing] = spec;
    for (let j = 0; j < list.length; j += 7) {
      const x = list[j], z = list[j + 1];
      if (names[list[j + 5]] !== tenant || x < record.minX - 1 || x > record.maxX + 1 ||
        z < record.minZ - 1 || z > record.maxZ + 1) continue;
      // Request one cell in the same atlas as the high street. The
      // surveyed point identifies the branch, never the final wall.
      record.outlet = { i: j / 7, home: true, tenant, x, z, width, height: .48, light,
        cloth: !!canvas, canvas, piping, stripe, wing };
      bands.push(record.outlet);
      break;
    }
  }
}

// Lower the front and returns of the existing porch fascia together.
// Keep the opening above the walk and just clear of the post capitals.
export function fasciaHeight({ ph }, deckY) {
  return Math.min(.48, ph + .05 - deckY - 2.01);
}

export function houseSign(outlet, centre, N, span, deckY, eave, porch, quad) {
  const { canvas, stripe, piping } = outlet;
  const width = Math.min(outlet.width, span - .42);
  const point = (d, y, height, w = width) => ({
    i: outlet.i, x: centre.x + d * N.x, z: centre.z + d * N.z, nx: N.x, nz: N.z,
    width: w, height, y
  });
  if (porch) {
    const h = fasciaHeight(porch, deckY);
    return point(porch.pd + .3, porch.ph + .05 - h / 2, h - .045, Math.min(width, porch.pw + .29));
  }
  if (!canvas) return point(0, Math.min(deckY + 2.98, eave - .29), .49);

  // Continuous sloping cloth, boxed ends and a hem with narrow piping.
  // The valance drops further on a tall shop than under a cottage eave.
  const back = Math.min(deckY + 3.38, eave - .025);
  const room = back - deckY - 2.04;
  const h = Math.min(.55, room * .68);
  const top = back - Math.min(.59, room - h), bottom = top - h;
  const out = Math.min(1.27, .68 + (back - top) * 1.15);
  const half = width / 2;
  const p = (u, y, d) => [centre.x + N.z * u + N.x * d, y, centre.z - N.x * u + N.z * d];
  // Panels meet along the fold. Hems and stripes share edges, so
  // even a distant roof never shimmers against an overlapping decal.
  const panels = stripe ? 17 : 1;
  for (let k = 0; k < panels; k++) {
    const l = -half + k * width / panels, r = -half + (k + 1) * width / panels;
    quad(p(l, back, 0), p(r, back, 0), p(r, top, out), p(l, top, out), k % 2 ? stripe : canvas);
  }
  for (const u of [-half, half]) {
    quad(p(u, back, 0), p(u, top, out), p(u, bottom, out), p(u, bottom, 0), canvas);
  }
  const edge = (a, b, color) => quad(p(-half, a, out), p(half, a, out), p(half, b, out), p(-half, b, out), color);
  edge(top, bottom + .043, canvas);
  edge(bottom + .043, bottom + .021, piping);
  edge(bottom + .021, bottom, canvas);
  return point(out + .013, (top + bottom + .043) / 2, h - .043, width - .24);
}
