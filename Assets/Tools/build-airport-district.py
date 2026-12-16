"""Complete the gap between Ann Arbor's survey and the airport fence.

Run: python Assets/Tools/build-airport-district.py APP [REF] [TILES]
REF defaults to APP/.lamp/reference. Uses the city's existing OSM extract and
level 8 of the same Washtenaw USGS point cloud as build-lidar-roofs.py.
Requires shapely 2, numpy and laspy[lazrs]. Only missing public tiles download.
"""
from pathlib import Path
import gzip
import hashlib
import json
import math
import struct
import sys
import urllib.request

import numpy as np
import shapely as sh
from shapely.geometry import LineString, Point, Polygon, box
from shapely.ops import unary_union

ROOT = Path(sys.argv[1])
REF = Path(sys.argv[2]) if len(sys.argv) > 2 else ROOT / '.lamp/reference'
TILES = Path(sys.argv[3]) if len(sys.argv) > 3 else REF / 'airport/lidar'
USGS = 'https://s3-us-west-2.amazonaws.com/usgs-lidar-public/USGS_LPC_MI_31Co_Washtenaw_2016_LAS_2019'
LAT0, LON0 = 42.27965, -83.74838
A, E2 = 6378137., 6.69437999014e-3
phi = math.radians(LAT0)
KX = math.pi / 180 * A / math.sqrt(1 - E2 * math.sin(phi) ** 2) * math.cos(phi)
KY = math.pi / 180 * A * (1 - E2) / (1 - E2 * math.sin(phi) ** 2) ** 1.5
west, east, north, south = -185, 744, 4750, 5880
district = box(west, north, east, south)


def xz(lon, lat):
    return (lon - LON0) * KX, -(lat - LAT0) * KY


def game_data(file):
    src = (ROOT / 'Web/js' / file).read_text()
    return json.loads(src[src.index('{'):src.rindex('}') + 1])


def pairs(r):
    return list(zip(r[::2], r[1::2]))


def ring(r):
    return [round(v, 1) for pt in list(r.coords)[:-1] for v in pt]


def parts(g, kind):
    if isinstance(g, kind):
        if not g.is_empty:
            yield g
    else:
        for child in getattr(g, 'geoms', ()):
            yield from parts(child, kind)


def tiles():
    # EPT cells covering the commercial blocks, including the ground
    # ring outside the walls. This level has ~1 return per square metre.
    TILES.mkdir(parents=True, exist_ok=True)
    for i, (a, b) in enumerate([(112, 116), (112, 115), (110, 116), (110, 115), (111, 115), (111, 114)], 162):
        for j in range(a, b + 1):
            path = TILES / f'8-{i}-{j}-125.laz'
            if not path.exists():
                with urllib.request.urlopen(USGS + '/ept-data/' + path.name, timeout=60) as r:
                    path.write_bytes(r.read())
            yield path


def samples(files):
    import laspy
    keep = []
    for f in files:
        las = laspy.read(f, laz_backend=laspy.LazBackend.Lazrs)
        lon = np.degrees(np.asarray(las.x) / A)
        lat = np.degrees(2 * np.arctan(np.exp(np.asarray(las.y) / A)) - math.pi / 2)
        x, z = xz(lon, lat)
        cls = np.asarray(las.classification)
        ground = cls == 2
        roof = (cls == 1) & (np.asarray(las.number_of_returns) == 1)
        ok = (ground | roof) & (x >= west-70) & (x <= east+70) & (z >= north-70) & (z <= south+70)
        keep.append(np.stack([x[ok], z[ok], np.asarray(las.z)[ok], ground[ok]]))
    return np.concatenate(keep, axis=1)


def roof_height(poly, cloud):
    x, z = cloud[:2]
    x0, z0, x1, z1 = poly.bounds
    here = (x > x0-12) & (x < x1+12) & (z > z0-12) & (z < z1+12)
    x, z, h, ground = cloud[:, here]
    earth = (ground > 0) & sh.contains_xy(poly.buffer(12).difference(poly), x, z)
    inside = (ground == 0) & sh.contains_xy(poly.buffer(-1), x, z)
    if earth.sum() < 8 or inside.sum() < 12:
        return None
    roof = np.median(h[inside])
    height = roof - np.median(h[earth])
    if not 2.5 < height < 55 or np.median(np.abs(h[inside]-roof)) > 2:
        return None
    return round(float(height), 1)


# Use exactly the ground polygons laid by the game. The airport's own
# hangars and apron, parking rows and water need no second surface.
geo = game_data('city-geodata.js')
fence = Polygon(pairs(game_data('airport-data.js')['bounds'])).buffer(0)
town = Polygon(pairs(geo['edge'])).buffer(0)
near = district.buffer(100)


def shapes(items):
    return unary_union([p for r in items if any(near.contains(Point(q)) for q in pairs(r[0]))
                        for p in [Polygon(pairs(r[0]), [pairs(h) for h in r[1:]]).buffer(0)]])


lots = shapes(geo['parking'])
ponds = shapes(geo['water'])
blocks = unary_union([p for r in geo['blocks'] for p in [Polygon(pairs(r[0])).buffer(0)] if near.intersects(p)])
corridor = box(west, north, east + 12, south).difference(fence)
cloud = samples(tiles())
buildings, walls, lanes, centerlines = [], [], [], []
for e in json.load((REF / 'aa/osm.json').open())['elements']:
    tags = e.get('tags', {})
    if e['type'] != 'way' or not e.get('geometry'):
        continue
    if 'building' not in tags and tags.get('highway') != 'service':
        continue
    coords = [xz(p['lon'], p['lat']) for p in e['geometry'] if p]
    if len(coords) < 2 or not near.contains(Point(coords[0])):
        continue
    kind = tags.get('building')
    if kind:
        if kind in ('roof', 'shed', 'service', 'garage') or len(coords) < 4 or coords[0] != coords[-1]:
            continue
        g = Polygon(coords).buffer(0)
        if not isinstance(g, Polygon) or g.area < 70 or not district.contains(g.centroid) or not town.contains(g):
            continue
        if g.intersects(fence) or g.intersects(lots) or g.intersects(ponds):
            continue
        height = roof_height(g, cloud)
        if height is None:
            continue
        walls.append(g)
        # Keep the city's indexed house and LiDAR records in their original order.
        use = 3 if kind in ('office', 'hotel') else 6 if kind in ('fire_station', 'civic') else 2
        buildings.append([e['id'], height, use, ring(g.simplify(.22).exterior)])
    elif not tags.get('bridge') and not tags.get('tunnel'):
        line = LineString(coords).intersection(corridor)
        if line.is_empty:
            continue
        one = tags.get('oneway') == 'yes' or tags.get('service') == 'drive-through'
        width = tags.get('width', '').split(' ')[0]
        w = float(width) if width.replace('.', '', 1).isdigit() else (3.6 if one else 6.3)
        radius = min(5., max(1.5, w / 2))
        lanes.append(line.buffer(radius, quad_segs=3))
        centerlines.append((line, radius))

# Constrain the paving to the block boundary. A few centimetres under
# the next surface keep rounded coordinates from opening cracks.
walls = unary_union(walls)
domain = blocks.intersection(corridor).difference(ponds.buffer(.5)).difference(walls)
access = unary_union(lanes).buffer(.7, quad_segs=2).buffer(-.7, quad_segs=2)
access = access.intersection(domain).difference(lots.buffer(-.12))
access = sh.set_precision(access.simplify(.18), .1)
paving = []
for g in parts(access, Polygon):
    if g.area < 4:
        continue
    paving.append([ring(g.exterior)] + [ring(r) for r in g.interiors if Polygon(r).area > .5])

# Match the curb cuts to real street connections. Project each mouth onto
# the nearest block edge so an oblique driveway doesn't tilt the curb.
existing = gzip.open(ROOT / 'Web/data/curb-cuts.bin.gz', 'rb').read()
mouths = [Point(x, z) for x, z, *_ in struct.iter_unpack('<5f', existing[8:]) if west-10 < x < east+25 and north-20 < z < south+20]
edges = [LineString([p, q]) for g in parts(blocks, Polygon) for r in [g.exterior, *g.interiors]
         for p, q in zip(r.coords, list(r.coords)[1:]) if p != q]
tree = sh.STRtree(edges)
cuts = []
for line, radius in centerlines:
    for run in parts(line.intersection(blocks), LineString):
        if run.length < 2:
            continue
        for end in [0, -1]:
            p = Point(run.coords[end])
            if any(c.distance(p) < 5 for c in mouths) or p.distance(access) > .5:
                continue
            side = edges[tree.nearest(p)]
            if p.distance(side) > .1:
                continue
            (x, z), (u, v) = side.coords
            nx, nz = (v-z) / side.length, (x-u) / side.length
            if blocks.contains(Point(p.x + nx * .25, p.y + nz * .25)):
                nx, nz = -nx, -nz
            q = Point(run.coords[1 if end == 0 else -2])
            cosine = (nx * (p.x-q.x) + nz * (p.y-q.y)) / max(.01, p.distance(q))
            if cosine < .4:
                continue
            cuts.extend([round(p.x, 2), round(p.y, 2), round(nx, 4), round(nz, 4), round(min(10, 2 * radius / cosine), 1)])
            mouths.append(p)

# Where Ann Arbor's tree inventory stops, use clusters of high returns
# off buildings. Require a spread of heights to reject flat canopies
# and at least three points to avoid mistaking a pole for a tree.
def canopy():
    x, z, y, earth = cloud
    def cells(w):
        return np.floor((x-west) / w).astype(int) * 1000 + np.floor((z-north) / w).astype(int)
    coarse = cells(22)
    ix = np.flatnonzero(earth)
    order = ix[np.argsort(coarse[ix])]
    groups = np.split(order, np.flatnonzero(np.diff(coarse[order])) + 1)
    base = {coarse[g[0]]: np.median(y[g]) for g in groups if len(g) >= 8}
    ix = np.flatnonzero((earth == 0) & (x > west) & (x < east) & (z > north) & (z < south))
    heights = y[ix] - np.array([base.get(v, np.inf) for v in coarse[ix]])
    ix = ix[(heights > 3.5) & (heights < 30)]
    fine = cells(5)
    order = ix[np.argsort(fine[ix])]
    terrain = domain.difference(unary_union([access, lots])).buffer(-3).difference(walls.buffer(5.5))
    sh.prepare(terrain)
    peaks = []
    for g in np.split(order, np.flatnonzero(np.diff(fine[order])) + 1):
        if len(g) < 3 or np.ptp(y[g]) < 1.5:
            continue
        i = g[np.argmax(y[g])]
        h = round(y[i] - base[coarse[i]])
        if h >= 6 and sh.contains_xy(terrain, x[i], z[i]):
            peaks.append((h, round(float(x[i]), 1), round(float(z[i]), 1)))
    kept = []
    for h, x, z in sorted(peaks, reverse=True):
        if all((x-u)**2 + (z-v)**2 > 7.5**2 for u, v, _ in kept):
            kept.append([x, z, h])
    return kept


trees = canopy()
compact = lambda value: json.dumps(value, separators=(',', ':'))
data = '// Generated by Assets/Tools/build-airport-district.py. Coordinates in metres east and south of Main & Liberty.\n'
data += '// © OpenStreetMap contributors (ODbL). Heights from USGS 3DEP, Washtenaw County, 2016.\n'
data += '// [OSM way, height, building kind, outer ring].\n'
data += 'export const AIRPORT_BLOCKS = [\n' + ',\n'.join(map(compact, buildings)) + '\n];\n'
data += 'export const AIRPORT_TREES = ' + compact(trees) + ';\n'
data += 'export const ACCESS_LANES = [\n' + ',\n'.join(map(compact, paving)) + '\n];\n'
data += 'export const ACCESS_CUTS = ' + compact(cuts) + ';\n'
data += "export const ACCESS_VERSION = '" + hashlib.sha256(data.encode()).hexdigest()[:10] + "';\n"
(ROOT / 'Web/js/airport-district-data.js').write_text(data)
print(len(buildings), 'buildings,', len(paving), 'paved polygons,', len(cuts)//5, 'curb cuts')
