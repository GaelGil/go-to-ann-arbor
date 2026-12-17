# Asphalt condition

The 2025 [City of Ann Arbor pavement survey](https://www.arcgis.com/home/item.html?id=a1daf8aed5d44db1997556e53b0cb904) covers the local streets. The [Washtenaw Area Transportation Study](https://www.miwats.org/data/assetmgmt/annarborcity) [2025 county survey](https://www.arcgis.com/home/item.html?id=a7a38fff661b408986acfe7a0c355186) fills in gaps. The [city street-cut map](https://www.arcgis.com/home/item.html?id=4a304ba40b3140ccbc6beb216e7da6cc) identifies intervening street work. These are snapshots checked December 17, 2026. Street geometry © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) under ODbL.

The builder matches by street name, alignment, distance and length. A survey must cover at least 62% of a game link. The length-weighted median gives the surface rating from 1 (failed) to 10 (new). For instance, Pauline just east of Seventh has a 10 and Pauline just west has a 4. Brick, concrete, dirt and unrated stretches retain their existing materials. Freeways and ramps keep their previous finish. A field at 6 m spacing feathers the changes at junctions and can soften a transition near a parallel road.

The snapshot covers 4,435 game links, about 498 km counting both carriageways of divided roads. Of those, 3,847 use primarily city ratings and 383 primarily county ratings. In 2026 work areas where the street name also matches, a further 147 take a rehabilitation finish and 58 a preventive maintenance finish. These indicate newer work on the map. They don't assign a new rating or guarantee the date a project was finished.

The rating changes binder color, aggregate, frost cracks, sealant, repairs and roughness. It doesn't add obstacles. Individual reported potholes keep their existing positions and collision behavior. The winter route and wear share an RG8 texture. They use separate channels so snow does not change the age of the underlying pavement.

## Rebuild

Save the following GeoJSON files in a scratch directory. Keep the pages in ascending order. If the counts change, check for additional pages and refresh the totals and tests. Only the compact link codes ship.

* City (4084 records) — [cp25-0.geojson](https://utility.arcgis.com/usrsvcs/servers/a1daf8aed5d44db1997556e53b0cb904/rest/services/Transportation/PavementCondition2025/FeatureServer/0/query?where=1%3D1&outFields=OBJECTID,ROADSOFTID,SEGNAME,TODESC,FROMDESC,NFCCODE,PASER2025,WIDTH,SURFTYPE,LASTRESURF,CURRRATING&outSR=4326&geometryPrecision=7&orderByFields=OBJECTID&f=geojson&resultRecordCount=1600&resultOffset=0), [cp25-1600.geojson](https://utility.arcgis.com/usrsvcs/servers/a1daf8aed5d44db1997556e53b0cb904/rest/services/Transportation/PavementCondition2025/FeatureServer/0/query?where=1%3D1&outFields=OBJECTID,ROADSOFTID,SEGNAME,TODESC,FROMDESC,NFCCODE,PASER2025,WIDTH,SURFTYPE,LASTRESURF,CURRRATING&outSR=4326&geometryPrecision=7&orderByFields=OBJECTID&f=geojson&resultRecordCount=1600&resultOffset=1600), [cp25-3200.geojson](https://utility.arcgis.com/usrsvcs/servers/a1daf8aed5d44db1997556e53b0cb904/rest/services/Transportation/PavementCondition2025/FeatureServer/0/query?where=1%3D1&outFields=OBJECTID,ROADSOFTID,SEGNAME,TODESC,FROMDESC,NFCCODE,PASER2025,WIDTH,SURFTYPE,LASTRESURF,CURRRATING&outSR=4326&geometryPrecision=7&orderByFields=OBJECTID&f=geojson&resultRecordCount=1600&resultOffset=3200)
* County (2677 records) — [wats-0.geojson](https://services6.arcgis.com/iyKUTbwBAQ5UzJGl/arcgis/rest/services/Washtenaw_Paser_2025/FeatureServer/0/query?where=1%3D1&geometry=-83.815,42.231,-83.671,42.327&geometryType=esriGeometryEnvelope&inSR=4326&spatialRel=esriSpatialRelIntersects&outFields=FID,PRNAME,SEGNAME,FROMDESC,TODESC,NFCCODE,NUMLANES,RATINGYEAR,SURFTYPE,LASTRATING,PASER2025,PASER2024,PASER2023&outSR=4326&geometryPrecision=7&orderByFields=FID&f=geojson&resultRecordCount=1600&resultOffset=0), [wats-1600.geojson](https://services6.arcgis.com/iyKUTbwBAQ5UzJGl/arcgis/rest/services/Washtenaw_Paser_2025/FeatureServer/0/query?where=1%3D1&geometry=-83.815,42.231,-83.671,42.327&geometryType=esriGeometryEnvelope&inSR=4326&spatialRel=esriSpatialRelIntersects&outFields=FID,PRNAME,SEGNAME,FROMDESC,TODESC,NFCCODE,NUMLANES,RATINGYEAR,SURFTYPE,LASTRATING,PASER2025,PASER2024,PASER2023&outSR=4326&geometryPrecision=7&orderByFields=FID&f=geojson&resultRecordCount=1600&resultOffset=1600)
* Street work — [recent-paving.geojson](<https://utility.arcgis.com/usrsvcs/servers/c139ca73a2ee4c1183515b6ec1f55241/rest/services/Transportation/StreetCutMoratorium/FeatureServer/0/query?where=YearResurfaced%20IN%20(%272026%27%2C%272025%27)&outFields=OBJECTID,YearResurfaced,StreetName,ConstructionSchedule,PavementType,WearingCourse&outSR=4326&geometryPrecision=7&f=geojson>)

From the repo root, with `data` set to the scratch directory, run

```sh
node Assets/Tools/build-pavement.mjs "$data"/cp25-{0,1600,3200}.geojson "$data"/wats-{0,1600}.geojson "$data/recent-paving.geojson" > "$data/pavement-ratings.js" && cp "$data/pavement-ratings.js" Web/js/pavement-ratings.js
node Assets/Tools/check-pavement.mjs
node Assets/Tools/check-winter-roads.mjs
```

Review both sides of Pauline at Hutchins, and travel the rebuilt part of Miller. Repeat in snow. New street geometry invalidates the survey keys, so rebuild both surveys whenever the graph changes.
