# Winter streets

The game uses a snapshot of [Ann Arbor's salt routes](https://a2mapscw.a2gov.org/a2arcgis/rest/services/Cityworks/CWSStreets/MapServer/1/query?where=1%3D1&outFields=SALT,FacilityID,Location&outSR=4326&returnGeometry=true&geometryPrecision=8&f=geojson) and [plow routes](https://a2mapscw.a2gov.org/a2arcgis/rest/services/Cityworks/CWSStreets/MapServer/2/query?where=1%3D1&outFields=PLOW,FacilityID,Location&outSR=4326&returnGeometry=true&geometryPrecision=8&f=geojson) from Cityworks CWSStreets layers 1 and 2, checked December 17, 2026. The [city's winter policy](https://www.a2gov.org/public-works/street-maintenance/street-snow-removal/) distinguishes major roads cleared to bare pavement from local roads where packed snow can remain. The simulation approximates that difference. It doesn't know when a truck last passed or predict real road conditions.

Run the two linked queries and save the GeoJSON as salt.geojson and plow.geojson. From the repo root, run

```sh
node Assets/Tools/build-winter-roads.mjs salt.geojson plow.geojson > Web/js/winter-routes.js
node Assets/Tools/check-winter-roads.mjs
```

The builder samples each game link at most six metres apart. A route has to run alongside the road within about one half-width, with a small allowance for divided roads, for at least 57% of the length. Salt takes precedence on overlaps. Downtown alley and protected bike routes don't classify motor lanes. Freeways, ramps and unmatched roads keep their previous response. If the road graph changes, regenerate the match. A mismatched key leaves the whole field neutral until then.

The match covers 2,639 salted links (242 km) and 2,157 plow-only links (274 km). These are distances along game links. Divided carriageways can count twice. The shape data stays in the existing game graph. © OpenStreetMap contributors under [ODbL](https://www.openstreetmap.org/copyright).

The visual and tyre response share a stationary field, with continuous transitions across the mouth of a street. Fine wheel paths still come from the lane map. The real-time weather setting controls grip as before. Other lighting presets keep dry handling. On Hutchins between Davis and Pauline, look for packed snow. Drive across Pauline and compare Seventh and Miller. Check both a clear winter day and active snowfall, then repeat with no snow cover.
