// Art-directed positions in city metres. These are game locations,
// not an inventory of installed shelters. Kept clear of mapped
// paths and drives, with a continuous sidewalk across the front.
// x, z, angle facing the bus, distance to the curb across a grass
// verge (zero where the pavement already runs up to the curb).
export const locations = [
  [1444.426, -618.89, 3.118972, 5.35], // Cancer Center Inbound
  [1230.581, -334.832, -1.534876, 5.25], // Zina Pitcher
  [1676.913, -187.257, -3.130926, 5.25], // Markley Hall
  [1499.465, -644.639, 0.021161, 5.25], // Cancer Center Outbound
  [916.068, -112.697, 1.603087, 0], // Rackham Bldg
  [2490.146, -1202.878, 0.009091, 5.35], // Pierpont Commons Bonisteel Inbound
  [2091.045, -848.632, 0.034197, 0], // Fuller Rd at Lot NC-78 Mitchell Field
  [2959.966, -875.977, -0.365921, 0], // VA Hospital Fuller Rd
  [678.997, 509.7, 0.012947, 0], // South U & State
  [624.806, 728.825, 1.587261, 0], // State & Monroe
  [883.787, 506.796, 0.01521, 0], // Shapiro Library
  [640.947, 378.606, -1.551104, 0], // Michigan Union S. State
  [799.437, 131.447, -3.126046, 0], // School of Kinesiology Building
  [1215.496, -262.589, 1.594291, 0], // Biomedical Science Research Bldg
  [1421.08, 126.16, 1.594963, 5.35], // Observatory & N University Ct
  [2152.574, -850.903, 0.034338, 0], // Fuller Rd at Lot NC-78 Mitchell Field
  [2233.372, -1672.914, 0.056734, 5.25], // Bursley Hall Outbound
  [2279.51, -1655.364, -3.054383, 5.35], // Bursley Hall Inbound
  [1101.034, 167.206, -0.84376, 0], // Central Campus Transit Center: Ruthven Museum
  [931.919, -130.131, -1.538506, 0], // Power Center
  [2110.967, -849.404, 0.034338, 0], // Fuller Rd at Lot NC-78 Mitchell Field
  [1028.117, -975.354, -2.055689, 0], // Wall St Structure
  [2748.492, -1883.246, -1.387893, 5.35], // Cram Circle Outbound
  [2945.754, -2007.328, 3.133385, 5.25], // Northwood II Outbound
  [3189.993, -2419.832, 2.199165, 5.25], // Plymouth Rd Crosswalk
  [3195.602, -2113.975, 1.070516, 5.25], // Northwood IV
  [3733.46, -1726.553, -0.140507, 5.35], // NCAC Hubbard Inbound
  [555.891, -162.553, 3.103738, 0], // Huron & State
  [831.591, -168.057, -3.117183, 0], // Huron east of Ingalls
  [1416.937, -58.277, 1.586512, 5.25], // Observatory & Washington Hts
  [1438.011, -107.31, -1.557627, 5.35], // Observatory & Washington Hts
  [4847.732, 2687.711, 2.899709, 5.35], // Washtenaw & Pittsfield
  [-4165.445, -580.64, -3.066888, 5.25], // Jackson & Wagner Rd
  [2814.725, -2302.651, -2.329286, 5.25], // Plymouth & Beal
  [3376.186, -2680.509, 1.595312, 5.25], // Nixon & Plymouth
  [378.852, 193.972, 0.016948, 0], // William east of Division
  [623.252, 471.657, 1.590488, 0], // State & Michigan Union
  [1020.817, 3934.045, 0.0037, 5.35], // Eisenhower & Boardwalk
  [3806.456, 5466.146, 0.072226, 5.25], // Ellsworth & Southeast Park
  [3398.517, 5485.574, 0.043848, 5.25], // Ellsworth & Braeburn
  [3422.129, 5510.389, -3.097745, 5.25], // Ellsworth & Braeburn
  [669.913, 2004.542, -1.563306, 5.25], // State & Henry
  [654.322, 1160.928, -1.553407, 5.25], // State north of Arch
  [-1008.676, 1271.607, -3.103263, 5.25], // Pauline & Van Dusen
  [1118.643, 186.312, -0.84376, 0], // Geddes & Central Campus Transit Center
  [-449.184, -205.883, 3.077803, 0], // Huron & Third
  [-135.45, 1121.884, -1.621827, 5.25], // Main & Hoover
  [-1994.568, 1283.748, 0.029369, 5.25], // Pauline & Stadium
  [-2315.764, 1397.07, 1.060769, 5.25], // Pauline & Pauline Court
  [-2306.942, 1429.53, -2.06551, 5.25], // Pauline & Pauline Ct
  [-2131.936, 1311.041, -3.120977, 5.25], // Pauline & Stadium
  [3209.765, 2266.65, -0.165547, 5.25], // Washtenaw & Sheridan
  [381.781, -205.417, -1.675219, 0], // Division & Huron
  [-660.535, 3828.656, -2.311744, 5.25], // Northbrook & Eisenhower
  [-308.868, 3729.07, -3.071748, 5.45], // Oakbrook west of S Main
  [3153.864, -2551.696, 0.04948, 5.25], // Plymouth & EPA Lab
  [2519.093, -1203.287, 0.021642, 5.25], // Bonisteel & Murfin
  [2038.683, 1202.57, 2.327408, 5.25], // Washtenaw & Wayne
  [4098.38, 144.146, -1.483261, 5.35], // Huron Pkwy & Geddes
  [3888.329, -502.271, -1.10237, 5.25], // Huron Pkwy & Huron High School
  [2817.426, -1203.062, 0.00646, 5.25], // Cooley Lab / Bonisteel & Beal
  [3694.824, 2355.317, -0.207496, 5.25], // Washtenaw & Arlington
  [2049.873, 1177.555, -0.811394, 5.25], // Washtenaw & Wayne
  [1812.226, 925.445, -0.806598, 5.25], // Washtenaw & Oxford
  [1368.449, 454.837, -0.792391, 5.25], // Washtenaw & S University
];
