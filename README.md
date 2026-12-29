<p align="center"><img src="icon.png" width="128" height="128" alt=""></p>

<h1 align="center">Go To San Francisco</h1>

<p align="center">Explore present-day San Francisco in 3D on foot, by car, by bike or by helicopter.</p>

This fork uses San Francisco by default and keeps the original Ann Arbor world available through the same runtime.

## Open it in Lamp

[Lamp](https://lamp.dev) is a Mac app that builds apps from a description and changes them as you ask. In Lamp, choose File → Open from GitHub… and paste this fork's GitHub URL.

## Running it

The generated world packs need no application build step. From the repository root, run:

```sh
node native/measure/serve.mjs 8765
```

Then open:

- `http://127.0.0.1:8765/?world=san-francisco` for San Francisco (the default)
- `http://127.0.0.1:8765/?world=ann-arbor` for Ann Arbor

The city picker changes the same query parameter and reloads the matching world pack. Player state is isolated by city.

## City packages and rebuilding

Each city has one source manifest at `Assets/Worlds/<city>/world.json`, hand-authored runtime files in `Assets/Worlds/<city>/runtime/`, and one generated runtime package at `Web/worlds/<city>/`. Shared engine code lives in `Web/js`; city-only data, runtime modules, and build scripts stay with their city package. `Assets/Tools/build-world-catalog.py` installs the runtime overlay and generates the browser catalogue from those manifests.

List or build the available cities from the repository root:

```sh
python3 Assets/Tools/build-world.py --list
python3 Assets/Tools/build-world.py san-francisco
python3 Assets/Tools/build-world.py ann-arbor
```

### Rebuilding San Francisco

Run the reproducible hybrid data build from the repository root:

```sh
python3 Assets/Tools/build-world.py san-francisco
```

The command pins the generic San Francisco baseline to the commit in `Assets/Worlds/san-francisco/world.json`, overlays mainland-only DataSF buildings and trees, USGS terrain, and SFMTA Muni GTFS, then installs the package in `Web/worlds/san-francisco`. Downloads are cached; pass `--refresh` when the source datasets should be fetched again.

## Credits

### San Francisco world

- Generic road, water, park and rail baseline adapted from [Go To Anywhere](https://github.com/kcm/go-to-anywhere) at the pinned commit in `Assets/Worlds/san-francisco/world.json`
- Procedural landmark models adapted from [Slop San Francisco](https://github.com/unable12/slop-sanfrancisco) at the pinned commit in `Assets/Worlds/san-francisco/world.json` (MIT; OSM-derived landmark geometry remains ODbL-1.0)
- [California city boundaries service](https://services3.arcgis.com/uknczv4rpevve42E/arcgis/rest/services/California_Cities_and_Identifiers_Blue_Version_view/FeatureServer/2) for the mainland San Francisco clip
- [Building Footprints](https://data.sfgov.org/Housing-and-Buildings/Building-Footprints/ynuv-fyni) by DataSF, including LiDAR-derived heights
- [Street Tree List](https://data.sfgov.org/City-Infrastructure/Street-Tree-List/tkzw-k3nq) by DataSF
- [Urban Tree Canopy](https://data.sfgov.org/City-Infrastructure/Urban-Tree-Canopy/ni2e-vpbg) by DataSF
- [SFMTA GTFS transit data](https://www.sfmta.com/reports/gtfs-transit-data) for Muni routes, stops and trips
- [USGS 3D Elevation Program](https://www.usgs.gov/3d-elevation-program) bare-earth terrain
- [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, ODbL-1.0

### Original Ann Arbor world and shared runtime

- Based on [Slop New York](https://github.com/mrdoob/slop-newyork) by Mr.doob, MIT, at commit `13dd142b480b` (license: `LICENSE-slop-newyork`)
- Uses [Map data](https://www.openstreetmap.org/copyright) by OpenStreetMap contributors, ODbL-1.0
- Uses [NYC Open Data](https://opendata.cityofnewyork.us/overview/#termsofuse) by City of New York, LicenseRef-NYC-Open-Data
- Uses [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) by Mapzen, USGS, LicenseRef-USGS-Public-Domain
- Uses [MTA Subway Entrances and Exits](https://data.ny.gov/Transportation/MTA-Subway-Entrances-and-Exits-2024/i9wp-a4ja) by Metropolitan Transportation Authority, LicenseRef-NY-Open-Data
- Uses [ambientCG materials](https://ambientcg.com) by ambientCG (Lennart Demes), CC0-1.0
- Uses [3D Elevation Program (3DEP) 1 m bare-earth elevation model](https://www.usgs.gov/3d-elevation-program) by U.S. Geological Survey, LicenseRef-US-Government-Public-Domain
- Uses [National Agriculture Imagery Program (NAIP) aerial photos (tree cover past the city line)](https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer) by USDA Farm Production and Conservation, via the U.S. Geological Survey's The National Map, LicenseRef-US-Government-Public-Domain
- Uses [AAGIS Building Footprints](https://ckan.a2gov.org/dataset/building-footprints) by City of Ann Arbor, None
- Uses [Street Trees](https://a2gov.org/services/data-catalog) by City of Ann Arbor, None
- Uses [2023 Impervious Surfaces](https://a2maps.a2gov.org/a2arcgis/rest/services/ImperviousSurfaces/MapServer/7) by City of Ann Arbor, None
- Uses [Urban Tree Canopy](https://a2maps.a2gov.org/a2arcgis/rest/services/NaturalFeatures/MapServer/10) by City of Ann Arbor, None
- Uses [Current weather at Ann Arbor Municipal Airport (KARB)](https://www.weather.gov/documentation/services-web-api) by National Weather Service (NOAA), LicenseRef-US-Government-Public-Domain
- Uses [TheRide GTFS timetable](https://www.theride.org/business/software-developers) by Ann Arbor Area Transportation Authority (TheRide), None
- Uses [Road Centerlines (speed limits)](https://a2maps.a2gov.org/a2arcgis/rest/services/RoadsSpeedlimitCrash/MapServer/1) by City of Ann Arbor, None
- Uses [City of Ann Arbor, Non-Motorized Routes](https://ckan.a2gov.org/dataset/de971a58-43e3-40f9-b8e0-ee3e77afd711) by City of Ann Arbor, None
- Uses [Fire Hydrants](https://ckan.a2gov.org/dataset/fire-hydrants) by City of Ann Arbor, None
- Uses [Park Amenities](https://ckan.a2gov.org/dataset/park-amenities) by City of Ann Arbor, None
- Uses [Address Points](https://ckan.a2gov.org/dataset/address-points) by City of Ann Arbor, None
- Uses [City Boundary](https://ckan.a2gov.org/dataset/c5d51794-60bb-478e-8cef-da420869d98d) by City of Ann Arbor, None
- Uses [Land Use](https://ckan.a2gov.org/dataset/land-use) by City of Ann Arbor, None
- Uses [Historic Districts](https://ckan.a2gov.org/dataset/historic-districts) by City of Ann Arbor, None
- Uses [Neighborhoods](https://ckan.a2gov.org/dataset/neighborhoods) by City of Ann Arbor, None
- Uses [Huron River at Ann Arbor gauge (04174500), live flow](https://waterdata.usgs.gov/monitoring-location/04174500/) by U.S. Geological Survey, LicenseRef-US-Government-Public-Domain
- Uses [Amtrak GTFS timetable (Wolverine stops at Ann Arbor)](https://content.amtrak.com/content/gtfs/GTFS.zip) by Amtrak (National Railroad Passenger Corporation), None
- Uses Huron River PFAS surface water sampling by Michigan EGLE (MPART), None
- Uses [TheRide GTFS-realtime vehicle positions](https://rt.theride.org/gtfsrt/vehicles) by Ann Arbor Area Transportation Authority (TheRide)
- Uses [University of Michigan Blue Buses GTFS timetable](https://webapps.fo.umich.edu/transit_uploads/google_transit.zip) by University of Michigan Logistics, Transportation & Parking
- Uses Downtown Street Closures by City of Ann Arbor, None
- Uses [MiDrive construction and closures](https://mdotjboss.state.mi.us/MiDrive/map) by Michigan Department of Transportation
- Uses [OpenSky Network live aircraft states](https://opensky-network.org) by The OpenSky Network
- Uses [Ann Arbor scooter locations (GBFS)](https://gbfs.spin.pm/api/gbfs/v2_3/ann_arbor/gbfs) by Bird Rides (Spin), LicenseRef-Bird-GBFS-Data-License

Map data is ODbL-1.0: it stays under that license, credited, in this remix.

NYC Open Data is used under its own terms (LicenseRef-NYC-Open-Data).

Terrain Tiles is used under its own terms (LicenseRef-USGS-Public-Domain).

MTA Subway Entrances and Exits is used under its own terms (LicenseRef-NY-Open-Data).

3D Elevation Program (3DEP) 1 m bare-earth elevation model is used under its own terms (LicenseRef-US-Government-Public-Domain).

National Agriculture Imagery Program (NAIP) aerial photos (tree cover past the city line) is used under its own terms (LicenseRef-US-Government-Public-Domain).

AAGIS Building Footprints is used under its own terms (None).

Street Trees is used under its own terms (None).

2023 Impervious Surfaces is used under its own terms (None).

Urban Tree Canopy is used under its own terms (None).

Current weather at Ann Arbor Municipal Airport (KARB) is used under its own terms (LicenseRef-US-Government-Public-Domain).

TheRide GTFS timetable is used under its own terms (None).

Road Centerlines (speed limits) is used under its own terms (None).

City of Ann Arbor, Non-Motorized Routes is used under its own terms (None).

Fire Hydrants is used under its own terms (None).

Park Amenities is used under its own terms (None).

Address Points is used under its own terms (None).

City Boundary is used under its own terms (None).

Land Use is used under its own terms (None).

Historic Districts is used under its own terms (None).

Neighborhoods is used under its own terms (None).

Huron River at Ann Arbor gauge (04174500), live flow is used under its own terms (LicenseRef-US-Government-Public-Domain).

Amtrak GTFS timetable (Wolverine stops at Ann Arbor) is used under its own terms (None).

Huron River PFAS surface water sampling is used under its own terms (None).

Downtown Street Closures is used under its own terms (None).

Ann Arbor scooter locations (GBFS) is used under its own terms (LicenseRef-Bird-GBFS-Data-License).

Remixed from [New York](https://github.com/lampdotdev/newyork) (a Lamp starter).

