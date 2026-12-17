# World coordinates in metres, x east and z south from Main & Liberty.
#   Web/data/speed-humps.json   measured sites from speed-humps.csv, grouped by road.
#   Web/data/collection-days.json  the trash and recycling pickup day zones, as rings of x, z by weekday (1 Monday).
#   Web/js/champion-trees.js    the city's champion trees: kind, address, height, crown spread, trunk.
# Only the last two need the reference cache (CollectionRoutes/FeatureServer/27 and
# Champion Trees web map 433acf4ca81a4230a6653a6158e2a8bd).
# Run: python3 -I Assets/Tools/build-humps-carts-champions.py <app folder> [--humps-only]
import csv, json, math, os, re, sys

args = [a for a in sys.argv[1:] if a != '--humps-only']
ROOT = args[0] if args else '.'
SRC = os.path.join(ROOT, '.lamp/reference/aa/newdata')
LAT0, LON0, KX, KY = 42.27965, -83.74838, 82487.0165, 111078.7167
xy = lambda lon, lat: ((lon - LON0) * KX, (LAT0 - lat) * KY)

# The city's project lines give counts, not points. Keep named, individually
# located sites so a rebuild never redistributes them along a whole street.
streets = {}
facilities = set()
with open(os.path.join(os.path.dirname(__file__), 'speed-humps.csv'), encoding='utf-8', newline='') as f:
    for row in csv.DictReader(f):
        street, profile = row['street'], row['profile']
        x, z = float(row['x']), float(row['z'])
        material, facility = row['material'], row['facility']
        width = float(row['width_m']) if row['width_m'] else None
        if not (street and row['reference'] and math.isfinite(x) and math.isfinite(z)
                and profile in {'table', 'crossing', 'hump', 'yellow', 'white', 'hatched', 'arrows'}
                and material in {'asphalt', 'concrete'} and (width is None or 2 < width <= 15)):
            raise ValueError(row)
        if facility:
            if facility in facilities:
                raise ValueError(f'duplicate raised street device {facility}')
            facilities.add(facility)
        entry = [x, z, profile, material]
        if width is not None:
            entry.append(width)
        streets.setdefault(street, []).append(entry)
# A junction has one flat top, with an oriented ramp on each leg. Keep
# the clockwise order of the survey. A one-way exit is still drawn.
junctions = {}
with open(os.path.join(os.path.dirname(__file__), 'raised-junctions.csv'), encoding='utf-8', newline='') as f:
    for row in csv.DictReader(f):
        code, name, material = row['facility'], row['name'], row['material']
        x, z = float(row['x']), float(row['z'])
        bearing, width = float(row['outward_deg']), float(row['width_m'])
        zebra, flow = int(row['zebra']), int(row['one_way'])
        junction = junctions.setdefault(code, {'name': name, 'material': material, 'arms': []})
        if (not code or code in facilities or name != junction['name'] or material != junction['material']
                or material not in {'asphalt', 'concrete'} or not 0 <= bearing < 360 or not 2 < width <= 15
                or zebra not in {0, 1} or flow not in {-1, 0, 1}):
            raise ValueError(row)
        junction['arms'].append([x, z, bearing, width, zebra, flow])
for code, junction in junctions.items():
    if len(junction['arms']) < 3:
        raise ValueError(code)
with open(os.path.join(ROOT, 'Web/data/speed-humps.json'), 'w', encoding='utf-8') as f:
    json.dump({'streets': streets, 'junctions': junctions}, f, separators=(',', ':'), allow_nan=False)
    f.write('\n')
print(f'{sum(map(len, streets.values()))} bumps and crossings on {len(streets)} streets, {len(junctions)} raised junctions')
if '--humps-only' in sys.argv:
    sys.exit()

# ---- pickup days
DAYS = {'monday': 1, 'tuesday': 2, 'wednesday': 3, 'thursday': 4, 'friday': 5}
routes = json.load(open(os.path.join(SRC, 'routes.geojson')))
zones = {}
for f in routes['features']:
    day = DAYS.get(str(f['properties'].get('RefuseDay') or '').strip().lower())
    g = f.get('geometry')
    if not day or not g:
        continue
    polys = g['coordinates'] if g['type'] == 'MultiPolygon' else [g['coordinates']]
    for poly in polys:
        for ring in poly:
            out, last = [], None
            for c in ring:
                p = tuple(round(v) for v in xy(*c[:2]))
                if last is None or math.dist(p, last) >= 4:
                    out += list(p)
                    last = p
            if len(out) >= 6:
                zones.setdefault(str(day), []).append(out)
json.dump({'zones': zones}, open(os.path.join(ROOT, 'Web/data/collection-days.json'), 'w'), separators=(',', ':'))
print('pickup zones:', {d: sum(len(r) // 2 for r in rs) for d, rs in zones.items()}, 'points')

# ---- champion trees
# the game's tree shapes (trees.js): 0 plane, 1 locust, 2 elm, 3 maple, 4 oak, 5 small flowering, 6 evergreen
SHAPES = [
    (6, r'spruce|fir\b|pine|tamarack|redwood'),
    (5, r'crabapple|redbud|weeping cherry|paperbark'),
    (2, r'elm|zelkova'),
    (1, r'locust|coffeetree|corktree'),
    (0, r'sycamore|sweetgum|tulip|cottonwood|gingko|ginkgo'),
    (4, r'oak|hickory|walnut|butternut|osage|mulberry|persimmon'),
    (3, r'.'),
]
web = json.load(open(os.path.join(SRC, 'champ-webmap.json')))
feats = web['operationalLayers'][0]['featureCollection']['layers'][0]['featureSet']['features']
FT = 0.3048
trees = []
for f in feats:
    a = f['attributes']
    name = ' '.join(re.sub('<[^>]+>', ' ', a['name']).split())
    common, _, latin = name.partition(' - ')
    common = common.replace('Popular', 'Poplar').replace('Gingko', 'Ginkgo').strip()
    d = a['description']
    num = lambda k: float(m.group(1)) if (m := re.search(k + r':\s*([\d.]+)', d)) else 0
    addr = (m.group(1).strip() if (m := re.search(r'<b>(.*?)</b>', d)) else '')
    since = int(num('Champion Since')) or None
    x, z = xy(a['long'], a['lat'])
    shape = next(s for s, rx in SHAPES if re.search(rx, common.lower()))
    trees.append({
        'name': common, 'latin': latin.strip(), 'address': addr, 'x': round(x, 1), 'z': round(z, 1), 'shape': shape,
        'height': round(num('Height') * FT, 1), 'spread': round(num('Crown Spread') * FT, 1),
        # the trunk's width at chest height, from its girth
        'trunk': round(num('Circumference') * 0.0254 / math.pi, 2), 'since': since
    })
trees.sort(key=lambda t: t['name'])
with open(os.path.join(ROOT, 'Web/js/champion-trees.js'), 'w') as out:
    out.write('// The City of Ann Arbor\'s champion trees: the biggest of each kind in the city, measured by its forestry staff\n'
              '// (the Champion Trees map, a2gov.org). Written by Assets/Tools/build-humps-carts-champions.py: x, z in the world\n'
              '// frame, height, crown spread and trunk width in metres, and `shape`, the game\'s tree it grows as (trees.js).\n'
              'export const CHAMPION_TREES = [\n')
    for t in trees:
        out.write('  ' + json.dumps(t, separators=(', ', ': ')) + ',\n')
    out.write('];\n')
print(f'{len(trees)} champion trees')
