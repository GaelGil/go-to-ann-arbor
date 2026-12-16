// The shop's own coordinates are metres east and south from the back
// partition at Madison. The service aisle is behind the west counter.
export const ORIGIN_X = -162, ORIGIN_Z = 632, CEILING = 3.08;
export const FRONT = 4.3, TILL = 9.54;

const west = -Math.PI / 2;
export const queue = [
  [FRONT + .48, TILL, west, 'counter', { h: 1.05 }],
  [FRONT + .52, 4.1, west, 'lean'],
  [FRONT + 1.43, 8.6, west - .35, 'stand', { hold: 'donut' }],
  [FRONT + .94, 12.9, -2.3, 'drink', { hold: 'cone' }]
];

export const tables = [
  { x: 9.43, z: 4.26, w: 1.12, d: .78 },
  { x: 9.53, z: 7.52, w: 1.12, d: .78 },
  { x: 9.27, z: 15.46, w: .83, d: 1.24, booth: true }
];
export const chairs = tables.flatMap(({ x, z, booth }) => [-1, 1].map(side => booth
  ? { x: x + .695 * side, z, fx: -side, fz: 0, booth }
  : { x: x - .18, z: z + .655 * side, fx: 0, fz: -side }));

// Solids also cast the soft contact shadows baked into the mosaic.
export const fixtures = [
  [3.37, FRONT, .47, 16.32, 1.44],           // counter, including the end gates
  [5.42, 7.48, 15.43, 16.36, 2.23],         // milk and ice cream
  [9.29, 10.47, 9.57, 11.25, 1.95],         // grocery rack
  [9.87, 10.44, 11.32, 11.85, .92],         // bin, clear of the side door
  ...tables.map(({ x, z, w, d }) => [x - w / 2, x + w / 2, z - d / 2, z + d / 2, .76]),
  ...chairs.map(({ x, z, booth }) => booth
    ? [x - .295, x + .295, z - .67, z + .67, 1.1]
    : [x - .21, x + .21, z - .21, z + .21, .87])
];

// Listed south to north, left to right as seen from the aisle. The
// two rows in the case, the rail labels and the slats share one list.
export const flavors = [
  // Name, texture swatch, tint
  ['Black Cherry', 7, 0xca8ab6], ['Peppermint', 3, 0xfff8fd], ['Lemon Custard', 11], ['Cookies & Cream', 4], ['Chocolate', 1],
  ['Mint Chocolate Chip', 2], ['Strawberry', 7], ['Rainbow', 9], ['Rum Raisin', 5, 0xdfcaaf], ['Butter Pecan', 5],
  ['French Vanilla', 0, 0xffefbb], ['Cookie Dough', 4, 0xffd9a4], ['Peach', 0, 0xffbc89], ['Moose Tracks', 10], ['Pistachio', 0, 0xb8eb98],
  ['Mackinac Fudge', 10, 0xc17f5c], ['Blue Moon', 6], ['Butter Brickle', 5, 0xf2caa5], ['Coffee', 0, 0xca9267], ['Vanilla', 0],
  ['Chocolate Chip', 4], ['Orange Sherbet', 8], ['Blueberry', 0, 0xc5b0ff], ['Rocky Road', 1, 0xebc0a5], ['Lime Sherbet', 11, 0x96ffbe],
  ['Coconut', 0], ['Cherry Vanilla', 3], ['Caramel', 10, 0xf9bb7a], ['Banana', 11], ['Maple Walnut', 5, 0xdba976]
];
