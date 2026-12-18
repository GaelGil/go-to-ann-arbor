// DDA two-way bikeways. Locations in the game's Main & Liberty frame, rounded to metres.
// Adjacent sidewalk (one side only): 2026 YTD snapshot, Dec 17, https://a2dda.eco-counter.com/
// Bikes (both ways): compare the same October, 2024. First reads from Oct 2; a missing
// month isn't zero. Do not mix in scooters or extrapolate the partial 2023 installation.
// https://www.a2dda.org/wp-content/uploads/2025/09/Ann-Arbor-Downtown-Area-Circulation-Study-Low-Res-2025-0905.pdf#page=23
// https://data.a2gov.org/city-of-ann-arbor/ann-arbor-downtown-development-authority-bikeway-counters
const COUNTERS = [
  { name: 'William', x: 454, z: 198, foot: 784474, perDay: 19412 / 31 },
  { name: 'Division', x: 363, z: -28, foot: 329687, perDay: 10050 / 31 },
  { name: 'Miller/Catherine', x: 169, z: -388, foot: 131693, perDay: 6881 / 31 },
  { name: 'First', x: -213, z: -15, foot: 168451, perDay: 6189 / 30 }
];

// Only the protected sections within the downtown projects, including the east
// side of one-way Division. The painted road pieces have no street-name field.
function bikeway(e) {
  if (!(e.bk & 512)) return null;
  const x = (e.from.x + e.to.x) / 2, z = (e.from.z + e.to.z) / 2;
  if (Math.abs(e.dx) > Math.abs(e.dz)) {
    if (x > -226 && x < 628 && z > 175 && z < 211) return COUNTERS[0];
    if (x > -207 && x < 383 && z > -415 && z < -375) return COUNTERS[2];
  } else {
    if (x > 330 && x < 390 && z > -382 && z < 588) return COUNTERS[1];
    if (x > -230 && x < -198 && z > -524 && z < 180) return COUNTERS[3];
  }
  return null;
}

// Same Tuesday in term, 12 Sep 2017, State & Liberty + State & Packard, 6am–10pm.
// Pooled hourly pedestrians, then road + crosswalk bicycles. Use *shape*, not
// volumes, as a local weekday proxy: the surveys predate the downtown loop.
// https://maps.semcog.org/BikeandPedcounts/PDFXLS/444662.xlsx and 444666.xlsx
const FOOT = [186, 440, 973, 1025, 1120, 1710, 1851, 1780, 1569, 1402, 1812, 2153, 2260, 1813, 1674, 1285];
const BIKES = [28, 79, 169, 173, 102, 109, 129, 110, 162, 128, 176, 206, 179, 160, 108, 93];
const BIKE_TOTAL = BIKES.reduce((a, b) => a + b);
const FOOT_PEAK = Math.max(...FOOT);
function hourly(bins, hour) {
  const h = Math.min(15, Math.max(0, hour - 6.5)), i = Math.floor(h);
  return bins[i] + (bins[Math.min(15, i + 1)] - bins[i]) * (h - i);
}

// Daily rates relative to October on the same three counters in fall 2023.
// https://www.a2dda.org/wp-content/uploads/2025/07/State-of-Downtown-2023-Recap_FINAL.pdf#page=22
// September only covers Sep 5–30. Carry the winter/shoulder ratios into Jan–Mar;
// leave Apr–Aug at baseline. Blend months around the 15th to avoid a step.
const fall = 32696 / 31, winter = 10453 / 31 / fall, shoulder = 20802 / 30 / fall;
const SEASON = [winter, winter, shoulder, 1, 1, 1, 1, 1, 39173 / 26 / fall, 1, shoulder, winter];
function streetCounts(t, downtown) {
  const m = t.date ? Number(t.date.slice(5, 7)) - 1 : 9;
  const f = t.date ? (Number(t.date.slice(8)) - 15) / 31 : 0;
  const season = SEASON[m] + (SEASON[(m + (f < 0 ? 11 : 1)) % 12] - SEASON[m]) * Math.abs(f);
  const h = t.hour, day = Math.max(0, Math.min(1, h - 5.5, 22.5 - h));
  // Preserve the game's weekend and late-night rhythm, and soften the weekday
  // commute on breaks. Reserve about a tenth of the day's rides for other hours.
  const term = t.day === 0 || t.day === 6 ? 0 : t.term === 'break' ? 0.45 : 1;
  const weekday = day * term;
  const night = 0.02;
  const rides = day * (0.9 / 16) * Math.min(1, downtown * 1.24) + (1 - day) * night * downtown;
  return {
    bike: season * (rides * (1 - weekday) + weekday * 0.9 * hourly(BIKES, h) / BIKE_TOTAL),
    // Sidewalk acceptance is squared. Blend rather than replacing the local
    // class-change surge, bar crowds, hangouts and holiday schedule.
    walk: 1 + 0.6 * weekday * (Math.sqrt(hourly(FOOT, h) / FOOT_PEAK / Math.max(0.1, downtown)) - 1)
  };
}

export { COUNTERS, bikeway, streetCounts };
