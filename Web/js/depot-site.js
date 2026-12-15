// One local frame for the platform, its entrances and the displays.
// x along the Michigan Line toward Detroit, z toward Depot Street.
// The origin is the stopping point of the *middle* of the Wolverine.
export const X = 438.01, Y = 9.88, Z = -916.746;
export const angle = Math.atan2(.459443, .888207), C = Math.cos(angle), S = Math.sin(angle);
export const west = -56, east = 56, edge = 1.845, back = 6.14;
export const entrance = -1.35, front = 25.25, rear = 7.55;
export const left = -13.85, right = 11.15;
export const ends = [
  // x at foot, x at head, drop. Leave room under the Broadway arch.
  [-66, west, 1.11], [59.7, east, .91]
];
export const signs = [
  // Face the lounge and the platform respectively. Values are to the centre.
  [-9.65, 1.99, 12.23, 1], [6.68, 1.95, 7.355, -1]
];
export function stationPoint(x, y, z) {
  return [X + C * x - S * z, Y + y, Z + S * x + C * z];
}
export function stationPlan(x, z) {
  return [X + C * x - S * z, Z + S * x + C * z];
}
export function stationGeometry(g) {
  return g.rotateY(-angle).translate(X, Y, Z);
}
export function platformTop(px, pz) {
  const dx = px - X, dz = pz - Z;
  if (Math.abs(dx) > 68 || Math.abs(dz) > 52) return -Infinity;
  const x = C * dx + S * dz, z = C * dz - S * dx;
  if (z < edge) return -Infinity;
  if (z <= back) {
    if (x >= west && x <= east) return Y;
    const [foot, head, drop] = ends[x < west ? 0 : 1];
    const t = (x - head) / (foot - head);
    if (t <= 1) return Y - t * drop;
  } else if (x >= left && x <= right && z <= front) return Y;
  else if (Math.abs(x - entrance) <= 2.8 && z <= 28) return Y - Math.max(0, z - 26) * .055;
  return -Infinity;
}
