# Locating Ann Arbor’s speed humps and tables

The street inventory is [speed-humps.csv](speed-humps.csv). The December 2026 pass has
209 individual bumps, tables and crossings on 67 named streets. Count each separately driven carriageway once.
That gives 119 broad humps, 35 flat tables, 31 raised pedestrian crossings and 24 painted
short bumps. The seven on Miller are included in the 35. A split road can have two decks at one crossing.
There are also [19 raised intersections](raised-junctions.csv), for 228 raised surfaces in total.

The primary source is the City of Ann Arbor’s [Raised Street Devices](https://a2mapscw.a2gov.org/a2arcgis/rest/services/Cityworks/CWSStreets/MapServer/24),
layer 24 of [CWSStreets](https://a2mapscw.a2gov.org/a2arcgis/rest/services/Cityworks/CWSStreets/MapServer). In the 17 December 2026 extract,
175 road decks and all 19 junctions in the CSVs have a matching facility. For the others, check the listed aerials
or OpenStreetMap. The [public query](https://a2mapscw.a2gov.org/a2arcgis/rest/services/Cityworks/CWSStreets/MapServer/24/query?where=1%3D1&outFields=OBJECTID%2CFacilityID%2CType%2CMaterial%2CYearInstalled%2CProgram%2CLocation&outSR=4326&returnGeometry=true&geometryPrecision=8&f=geojson)
returns the source footprints and attributes in WGS84. The game uses only local data.

## Reading a row

- `street` must match the raw road name in the game. `x,z` are metres east and south of
  Main and Liberty, using `x = (lon + 83.74838) * 82487.0165` and
  `z = (42.27965 - lat) * 111078.7167`. These are approximate game positions.
- `profile` is `hump`, `table`, `crossing` or a shorter painted bump. The latter use
  `white`, `yellow`, `hatched` or `arrows` for the markings visible from above.
  The profile dimensions are representative. Only a few plans give an actual section.
- `facility` is the city's stable FacilityID. Project the footprint centre onto that
  named carriageway. `material` is its surface or a visual match where unspecified.
  `width_m` limits the span where a crossing stops at a refuge or a narrower lane.
- `project` is the OBJECTID of the corresponding constructed route on the
  [city map](https://experience.arcgis.com/experience/5730c9e150da44c4876c980b9be7aa1e), when present. It identifies the stretch of road.
  A project may span devices installed in different years.
- `reference` gives a plan, a project page, aerial years or an OpenStreetMap element.
  “City” refers to the [Ann Arbor orthophoto series](https://a2maps.a2gov.org/a2arcgis/rest/services/CachedAerials).
  Look up `node/…` or `way/…` by appending it to `https://www.openstreetmap.org/`.
  Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL, via Overpass.

## Locating a device

Review [completed city traffic calming work](https://www.a2gov.org/transportation-mobility-and-safety/neighborhood-traffic-calming/) and final drawings.
Look for ramp ends, seams and chevrons on the aerials, checking other years where foliage,
snow or repaving hide the markings. OpenStreetMap’s `traffic_calming` and raised crossing
tags also cover projects outside the neighborhood program. Consolidate repeated tags
for a single crossing. Avoid extrapolating from project totals or road length. Proposals,
ordinary stripes, curb extensions, circles and service drives without a matching road
are excluded. Coverage depends on available evidence and the roads the game models.

- [Miller](https://engage.a2gov.org/milleravenue-project) uses the [ITB 4753 plans](https://www.a2gov.org/media/qychfkhi/itb_4753_plans.pdf#page=112),
  sheets 112–116, for the design. The seven stations are 19+05, 22+43, 28+42, 34+15, 40+55, 45+50 and
  52+37, west to east. Placement follows the later RD-0215 through RD-0221 footprints.
  RD-0219 is about 31 m west of the planned location. Check the striping on 121–125. The detail on sheet 17 has
  two 6 ft parabolic ramps, a 10 ft flat top and a 3 in rise. The protected two-way
  bicycle path stays outside the mesh and the axle test.
- Use the 6.7 m deck length and [2025 plans](https://www.a2gov.org/media/c1qnyqiy/rfp_25-06_plans.pdf)
  for Pittsfield and Edgewood Drive. Some long tables are grouped with humps in the
  city layer. [Nixon at Traver](https://engage.a2gov.org/nixon-project) has six separate
  raised half-crossings around the roundabout. Use one for each side of each refuge.
- Easy Street records RD-0033 and RD-0035 have reversed labels. Current photos and
  geometry put the circle at Carmel and the hump farther south. RD-0205 outlines
  the centre island at Red Oak. Keep the islands clear of launch triggers.
- [Independence](https://engage.a2gov.org/independence2025) and [Gladstone](https://engage.a2gov.org/gladstone2025) have newer work
  beyond the original project descriptions. Check the post-construction aerials.
  See also [Granger](https://www.a2gov.org/media/fswdnatc/rfp_23-17_addendum2.pdf#page=173) and [Northside](https://www.a2gov.org/media/cmpn0ybr/rfp_22-26_addendum1.pdf#page=119).
- [North University at Ingalls Mall](https://engage.a2gov.org/northu-thy) consolidates two older crossing
  locations into one. The two road decks share that newer alignment.
- Scio Church uses the south service drive. On Larchmont the map’s split carriageways
  extend beyond the end of the actual median, so the first hump uses its measured
  full width. Check both from above after road data changes.

## Raised intersections

The city layer has 17 raised intersections. Two other footprints and the aerials show
a common deck across a whole T junction at Medford and Nottingham (RD-0163) and
Yost and Oakwood (RD-0198). Model each as one intersection. The three streets
meeting at a T have three ramps and share one raised surface.

Each line in `raised-junctions.csv` represents one ramp, clockwise around its
`facility`. Place the ramp crest at `x,z` in the game road network, matching the
footprint to the game's lane widths. `outward_deg` is the angle from east towards
south looking out from the junction. `width_m` spans the paved approach.
`zebra` adds crosswalk bars on the deck. `one_way` sets the painted arrows for
divided legs on King George Boulevard. Use -1 for inbound, 1 for outbound and
0 for a street carrying both directions. The uphill side triggers the axle
reaction. The departure is smooth even if the player turns on the deck.

## Updating the game

Edit the relevant CSV, then run these commands from the repository root.

```sh
python3 -I Assets/Tools/build-humps-carts-champions.py . --humps-only
node Assets/Tools/check-speed-humps.mjs
```

The first command regenerates only `Web/data/speed-humps.json` offline. The test checks
the entire file against the game road network, terrain on Full and Phone, axle hits in
both directions, duplicate zebra markings, parking clearance, the Miller bike lane,
and the controller’s low-speed jolt and high-speed flight in a car and on a motorbike.
Use the same street and approach in the game for a slow pass and a fast pass. On Miller
try Wines, then head west past Saunders. On Independence the eastern three humps have
a straight run-up from the Gladstone end.
