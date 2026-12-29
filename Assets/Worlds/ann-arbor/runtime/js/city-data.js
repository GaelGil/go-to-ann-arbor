import { ROUNDABOUTS } from '../../../js/roundabout-data.js';
import { historicDistrictAt, neighborhoodAt } from '../../../js/districts.js';
import { fitBakerLot } from '../../../js/baker-commons.js';
import { ACCESS_LANES } from '../../../js/airport-district-data.js';
import { CHAMPION_TREES } from '../../../js/champion-trees.js';
import { GOLF_HOLES } from '../../../js/golf-holes.js';
import { DOG_PARKS } from '../../../js/dog-park-sites.js';
import { SLED_HILLS } from '../../../js/sled-run.js';
import { GOLF_COURSES } from '../../../js/golf-courses.js';
import { B2B_WAYS, B2B_PLACES } from '../../../js/b2b-data.js';

const onTrail = (x, z, margin = 1.2) => B2B_WAYS.some(([flags, width, ...flat]) => {
  if (!(flags & 1)) return false;
  const half = Math.max(width || 0, 3.05) / 2 + margin;
  for (let i = 0; i + 3 < flat.length; i += 2) {
    const ax = flat[i], az = flat[i + 1], dx = flat[i + 2] - ax, dz = flat[i + 3] - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    if (Math.hypot(x - ax - dx * t, z - az - dz * t) <= half) return true;
  }
  return false;
});

export default {
  authored: true,
  roundabouts: ROUNDABOUTS,
  historicDistrictAt,
  neighborhoodAt,
  fitParkingLot: fitBakerLot,
  accessLanes: ACCESS_LANES,
  championTrees: CHAMPION_TREES,
  homeGolfCourseName: 'Huron Hills Golf Course',
  golfHoles: GOLF_HOLES,
  dogParks: DOG_PARKS,
  sledHills: SLED_HILLS,
  golfCourses: GOLF_COURSES,
  trailNetwork: { name: 'Border to Border Trail', contains: onTrail, places: B2B_PLACES },
  areas: [
    ['downtown', 'Downtown', -260, 420, -420, 420],
    ['kerrytown', 'Kerrytown', -60, 520, -820, -420],
    ['state_street', 'State Street', 420, 640, -150, 520],
    ['central_campus', 'Central Campus', 640, 1350, -260, 700],
    ['medical_campus', 'Medical Campus', 900, 1900, -1150, -260],
    ['north_campus', 'North Campus', 1700, 4600, -3200, -1300],
    ['athletic_campus', 'South Campus', -400, 900, 700, 2100],
    ['burns_park', 'Burns Park', 1200, 2400, 700, 2100],
    ['old_west_side', 'Old West Side', -1400, -260, -420, 1000],
    ['water_hill', 'Water Hill', -1400, -60, -1300, -420],
    ['lower_town', 'Lower Town', 300, 1700, -1700, -820],
    ['geddes', 'Geddes & the Arb', 1350, 3600, -260, 700]
  ],
  landmarkDefinitions: [
    ['stadium', 'Michigan Stadium (The Big House)', 'The Big House', 'Michigan Stadium'],
    ['burton', 'Burton Memorial Tower', 'Burton Tower', 'Burton Memorial Tower'],
    ['diag', 'The Diag & Hatcher Library', 'The Diag', 'The Diag'],
    ['hill', 'Hill Auditorium', 'Hill Auditorium', 'Hill Auditorium'],
    ['union', 'Michigan Union', 'Michigan Union', 'Michigan Union'],
    ['league', 'Michigan League', 'Michigan League', 'Michigan League'],
    ['umma', 'Museum of Art', 'UMMA', 'University of Michigan Museum of Art'],
    ['rackham', 'Rackham Building', 'Rackham', 'Rackham Building'],
    ['crisler', 'Crisler Center', 'Crisler Center', 'Crisler Center'],
    ['yost', 'Yost Ice Arena', 'Yost Arena', 'Yost Ice Arena'],
    ['kerrytown', 'Kerrytown Market & Shops', 'Kerrytown', 'Kerrytown Market & Shops'],
    ['market', 'Ann Arbor Farmers Market', 'Farmers Market', 'Ann Arbor Farmers Market'],
    ['library', 'Ann Arbor District Library', 'Library', 'Ann Arbor District Library'],
    ['towerplaza', 'Tower Plaza', 'Tower Plaza', 'Tower Plaza'],
    ['gallup', 'Gallup Park', 'Gallup Park', 'Gallup Park'],
    ['westpark', 'West Park', 'West Park', 'West Park'],
    ['fuller', 'Fuller Park', 'Fuller Park', 'Fuller Park'],
    ['burnspark', 'Burns Park', 'Burns Park', 'Burns Park']
  ],
  landmarkPoints: { gallup: { x: 3962, z: 316 } },
  extraLandmarks: [
    ['amtrak', 'Ann Arbor Amtrak Station', 'Amtrak', 432, -905],
    ['gandy', 'The Gandy Dancer', 'Gandy Dancer', 549, -845],
    ['graffiti', 'Graffiti Alley', 'Graffiti Alley', 487, 12],
    ['huron', 'Huron High School', 'Huron High', 3746, -205],
    ['nickels', 'Nickels Arcade', 'Nickels Arcade', 576, 140],
    ['atomic', 'Atomic Object', 'Atomic Object', -134, -280],
    ['bandshell', 'West Park Band Shell', 'Band Shell', -736, -490],
    ['skatepark', 'Ann Arbor Skatepark', 'Skatepark', -2561, -534],
    ['airport', 'Ann Arbor Municipal Airport', 'Airport', 223, 6026],
    ['cascades', 'Argo Cascades', 'Argo Cascades', 419, -1228]
  ],
  golfShortNames: { 'University of Michigan Golf Course': 'U-M Golf Course' },
  hikes: [
    { id: 'arb', name: 'Nichols Arboretum', short: 'The Arb', at: 19, path: [1943, 432.4, 1946.2, 430.1, 1948.2, 420.1, 1950, 386, 1946.9, 362.4, 1947.1, 353.1] },
    { id: 'birdhills', name: 'Bird Hills Nature Area', short: 'Bird Hills', at: 8, path: [-1412.9, -2224.5, -1397.4, -2229.2, -1370.7, -2234.2] },
    { id: 'barton', name: 'Barton Nature Area', short: 'Barton', at: 17, path: [-558.3, -3063.3, -562.1, -3062.5, -567.6, -3065.9, -571.3, -3064.9, -578.1, -3059.3, -609, -3037.6, -625.7, -3033.1] },
    { id: 'olson', name: 'Olson Park', short: 'Olson Park', at: 12, path: [1312.6, -4096.2, 1308, -4097.4, 1292.4, -4099.5, 1281.6, -4108.3, 1279.8, -4116.1, 1286.1, -4130.6, 1286.2, -4144.3, 1280.4, -4154.5] },
    { id: 'eberwhite', name: 'Eberwhite Woods', short: 'Eberwhite Woods', at: 18, path: [-1608.4, 420.9, -1626.4, 435.1, -1636.8, 442.8, -1653.3, 455.4, -1672.6, 471.7, -1687.2, 488.7] },
    { id: 'pioneerwoods', name: 'Pioneer Woods', short: 'Pioneer Woods', at: 14, path: [-816.2, 1758.1, -823.1, 1758.9, -827.9, 1769.6, -832.8, 1784.1, -831.1, 1799.1, -833.7, 1813.3, -841.7, 1827.3, -859.6, 1848.7] }
  ],
  teleports: [
    ['mainst', [-19.2, 112, -19.2, 0]],
    ['diag', [846, 284, 838, 380, 0]],
    ['stadium', [-175, 1450, -29, 1529, 3]],
    ['burton', [866, -2, 799, 22, 4]],
    ['theater', [541, 40, 523, 20, 2.5]],
    ['kerrytown', [208, -586, 175, -556, 1]],
    ['gallup', [3989, 321, 3955, 313, 0]],
    ['hill', [736, 8, 770, 36, 1]],
    ['union', [648, 470, 597, 494, 3]],
    ['umma', [640, 425, 690, 450, 1]],
    ['library', [178, 190, 205, 160, 1.5]],
    ['crisler', [165, 1708, 137, 1623, 0.5]],
    ['amtrak', [418, -870, 429, -903, 1]],
    ['cascades', [380, -1214.5, 470, -1224, 0]],
    ['b2b', [3900, 511.5, 3900 - 0.96, 511.5 - 0.29, 0, { bike: true }]],
    ['b2bargo', [360, -1854.8, 360 - 0.86, -1854.8 + 0.5, 0, { bike: true }]],
    ['gandy', [522, -808, 552, -840, 2]],
    ['graffiti', [486.8, 20, 487.2, 3, 1]],
    ['league', [836, 14, 874, 4, 1.5]],
    ['rackham', [846, -70, 834, -130, 1.5]],
    ['yost', [648, 1256, 607, 1320, 1.5]],
    ['market', [206, -500, 155, -478, 0.5]],
    ['towerplaza', [548, 203, 496, 182, 7]],
    ['skatepark', [-2566, -536, -2546, -570, 0, { foot: true }]],
    ['westparkdiamond', [-532.4, -492.8, -553.6, -458.9, 0, { foot: true }]],
    ['briarwood', [97, 4508, 140, 4365, 2]],
    ['pioneer', [-686, 2059, -583, 2132, 2]],
    ['arborhills', [4123, 2600, 4075, 2552, 1]],
    ['buhr', [3103, 3539, 3103, 3423, 0]],
    ['countyfarm', [3560, 2780, 3545, 2638, 0]],
    ['leslie', [1629, -3149, 1841, -3307, 0]],
    ['skyline', [-2521, -2642, -2380, -2837, 2]],
    ['vets', [-2380, -503, -2441, -421, 2]],
    ['huron', [3688, -98, 3768, -205, 1]],
    ['nickels', [621, 140.2, 590, 140.6, 1, { foot: true }]],
    ['atomic', [-101, -281, -134, -280, 1]],
    ['bandshell', [-737, -528, -737, -490, 1, { foot: true }]],
    ['airport', [130, 6052, 130, 6075, 0]]
  ],
  localNeighborhoods: {
    'North Central': ['kerrytown', 'water_hill', 'lower_town'],
    Miller: ['water_hill'],
    Sunset: ['water_hill'],
    Riverside: ['lower_town'],
    Downtown: ['state_street', 'kerrytown'],
    'Central Campus Medical': ['central_campus', 'medical_campus']
  },
  signalTiming: { cycle: 72, leftGreen: 7, leftAmber: 10, avenueAmber: 36, avenueRed: 40, streetGreen: 42, streetAmber: 66, streetRed: 70, walk: 7 }
};
