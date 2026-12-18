// js/campus-grounds.js — hand-fitted paving at the Diag, Ingalls Mall and Michigan Stadium.
// The city's 2023 impervious-surface survey supplies the walk edges and planting beds.
// Brick fields and joints are approximations from public NAIP aerials and campus photos.
// All are finishes on the existing terrain. They never enter the road or collision indexes.

// Ingalls is on a solid sidewalk block. Restore the islands in that concrete,
// leaving the X to Rackham, the cross walk at the tower and the two long walks.
export const MALL_LAWNS = [
  // Thayer's honey locusts, the planting strips along Hill Auditorium,
  // and the courtyards east of the mall. Keep the stone paths between beds.
  [733,-46.5, 735.5,-46.4, 739,-43.3, 740.4,-4.3, 736.7,0.2, 735.1,0.2],
  [736.7,39.6, 742.2,39.4, 742.2,53.5, 737.1,53.6],
  [739.9,83.7, 741,83.8, 750.5,91.2, 751.2,94.6, 753.3,97, 753.5,101.2, 740.4,101.4],
  [745,81.5, 750.4,81.4, 751.4,83.6, 753.7,83.7, 753.7,87, 752.2,87.4, 745.5,83],
  [795.9,39, 800.4,39, 800.2,46.1, 795.9,46],
  [810.3,9.4, 812.3,9.3, 812.6,13.7, 810.3,13.7],
  [890.5,81.7, 911.7,81, 911.8,84.7, 890.6,85.3],
  [908.1,91.1, 919.2,90.6, 919.6,98.3, 917.8,99.5, 912.6,99.6, 908.3,94.1],
  [854.7,92.5, 861,92.3, 861.9,93.3, 861.8,94.9, 857.8,100.3, 855,100.4],
  [901.1,22.6, 910,22.3, 910.1,33.9, 901.2,33.9],
  [883.4,-16.5, 886.7,-18.5, 913,-18.9, 913.8,-17.6, 915.7,-17.2, 915.9,-7.9, 913.7,-7.8, 913.1,-10, 890.2,-9.1, 889.5,-11.7, 883.5,-11.6],
  [883.3,-37.4, 897.3,-47.5, 912.5,-48.3, 913.1,-42.9, 915.2,-42.8, 916,-26.6, 913.9,-26.2, 913.4,-23.7, 886.4,-22.8, 883.9,-23.9],
  [912.2,-61.2, 914.8,-61.3, 915.2,-51.1, 912.6,-51],
  [875.1,-32.6, 880.5,-33.2, 880.7,-19.7, 876,-19],
  [795.5,-60, 799,-64, 811,-64.3, 814,-63, 816,-60, 817.6,-9, 816,-5, 813,-4, 801,-3.6, 797.5,-7],
  [820.8,-57.4, 821.2,-63.5, 822.8,-64.6, 842.4,-65.6, 844.6,-64.8, 845.3,-58.1, 835.2,-38.8, 834,-38, 832.4,-38.7],
  [822,-47.6, 824.2,-47.4, 832,-34.5, 832,-33, 825.3,-19.8, 823.5,-18.9, 822.1,-20.4, 821.2,-46.7],
  [844.3,-48.9, 845.8,-47.9, 846.7,-21.2, 845.3,-19.8, 843.9,-20.4, 836.4,-32.4, 836,-34.5, 843,-48.1],
  [826.2,-11, 825.1,-13.6, 825.6,-15.2, 832.8,-28.9, 833.9,-29.9, 835.2,-29.6, 844.2,-15.2, 843.8,-12.4, 842,-11, 827.8,-10.4],
  [860.5,-56.7, 861.6,-28.9, 859.8,-26.3, 853.7,-22.4, 851.5,-23.8, 850.5,-56.3, 852.2,-62, 855,-62.6],
  [853.9,-11.6, 852.6,-12.6, 851.8,-15, 853.2,-18.3, 875,-34, 876,-19, 872,-13, 865.2,-11.4],
  [852.8,35.4, 852.1,-7, 853,-8.2, 868,-9, 872.4,-9.1, 872.6,10, 869.2,11, 869.8,26.7, 867.1,27.4, 867,30.6, 864.9,31.2, 864.8,34.4, 862,34.9],
  [853.7,87.1, 852.6,40, 862,39.8, 864.6,40.6, 867.2,45.7, 867.1,49.3, 869.8,49.6, 870,62.1, 869,85.5, 867,86.4],
  [816.8,84.6, 805.2,85.2, 801.4,81.6, 800.7,53.3, 805.8,53, 805.6,49.4, 810.1,49.3, 810,37.6, 810.7,36.9, 818.7,37.1, 820.4,79.8, 819.6,82.2],
  [787.2,95.7, 790,92, 790,90, 795.3,88, 816.3,87.7, 819.8,90, 820.9,92.1, 821.2,101.2, 787.3,102],
  [827.5,1.6, 842,1.3, 843,6, 843.1,14, 842.4,18.6, 828,19, 826.9,14, 826.7,6],
  [831,98.4, 829,88, 828.6,72, 830,58.6, 842.6,58.4, 844.3,72, 844.6,88, 843,98.2]
];

// Paver surround at the fountain court and the returns at the west entrances.
// First ring is the outside, any others are openings in the brick.
export const MALL_BRICK = [
  [[825,24.6, 845.2,24, 846,51.1, 825.8,51.7], [828.8,29, 841.7,28.6, 842.3,46.5, 829.3,46.9]],
  [[789.8,-61, 793,-61, 794.6,-6, 798,-1.8, 811,-2.2, 811,1.4, 796,1.9, 791,-4]],
  [[750.5,81, 786,80, 786.4,99.8, 751,100.8]]
];

// The gate courts have rounded ends. The gatehouse footprints in the
// city's data are empty on this model, so run the paving right through.
function gate([x, z, endX, endZ, radius]) {
  const a = Math.atan2(endZ - z, endX - x), outline = [];
  for (const side of [0, 1]) {
    for (let i = 0; i <= 12; i++) {
      const t = a + Math.PI * (i / 12 + .5 + side);
      outline.push({ x: (side ? endX : x) + radius * Math.cos(t), z: (side ? endZ : z) + radius * Math.sin(t) });
    }
  }
  return { outline, angle: a };
}

export const STADIUM_GATES = [
  gate([-131,1354.8, -103,1383, 13.5]),
  gate([58,1344, 50,1366, 14.5]),
  gate([-123.6,1682, -105,1661, 12.1]),
  gate([67,1664, 80,1680.5, 13.3])
];

export const DIAG_BRICK = [
  824.8,287, 852.6,286.3, 853.6,327.6, 851.8,327.65, 852.1,338.3,
  828,338.9, 827.7,328.25, 825.9,328.3
];
export const EAST_WALK = [93,1481, 117,1480.5, 118,1555, 86,1556];

// Only the two broad webs which connect the corner gates, never the
// bowl, playing field, or a lot up the street. Check a point on each end.
export function stadiumApproach(rings, inside) {
  const spans = (x, z) => inside(rings[0], x, z) && !rings.some((h, i) => i && inside(h, x, z));
  return (spans(-137, 1353) && spans(59, 1347)) || (spans(-126, 1683) && spans(79, 1683));
}
