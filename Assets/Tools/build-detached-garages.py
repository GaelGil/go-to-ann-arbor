"""Identify larger detached garages without treating small houses as outbuildings.

python3 Assets/Tools/build-detached-garages.py APP [REF]
Uses the local extracts from build-annarbor.py and build-building-looks.py,
the bundled footprints and doors, Node 22.15+, Shapely 2 and NumPy.
"""
from collections import defaultdict
from pathlib import Path
import gzip
import json
import math
import struct
import subprocess
import sys

import numpy as np
import shapely as sh
from shapely.geometry import LineString, Point, Polygon, shape

ROOT = Path(sys.argv[1]).resolve()
REF = (Path(sys.argv[2]) if len(sys.argv) > 2 else ROOT / '.lamp/reference') / 'aa'
LAT0, LON0 = 42.27965, -83.74838
A, E2 = 6378137., 6.69437999014e-3
phi = math.radians(LAT0)
KX = math.pi / 180 * A / math.sqrt(1 - E2 * math.sin(phi) ** 2) * math.cos(phi)
KY = math.pi / 180 * A * (1 - E2) / (1 - E2 * math.sin(phi) ** 2) ** 1.5


def xz(lon, lat):
    return (lon - LON0) * KX, -(lat - LAT0) * KY


def features(path):
    for f in json.loads((REF / path).read_bytes())['features']:
        if not f.get('geometry'):
            continue
        g = sh.transform(shape(f['geometry']), lambda p: np.column_stack(xz(p[:, 0], p[:, 1])))
        if not g.is_empty:
            yield g if g.is_valid else sh.make_valid(g), f['properties']


def mapped_uses():
    # A separate address, dwelling, business or authored home wins over
    # an inference from size. Only an explicit tag counts as a known garage.
    exclude, known = [], []
    tags = {'addr:housenumber', 'office', 'tourism', 'amenity', 'shop', 'residential',
            'building:flats', 'flats', 'building:use', 'building:levels'}
    for way in json.loads((REF / 'osm.json').read_bytes())['elements']:
        t, ring = way.get('tags', {}), way.get('geometry') or []
        kind = t.get('building')
        if not kind or way['type'] != 'way' or len(ring) < 4:
            continue
        if kind == 'yes' and tags.isdisjoint(t):
            continue
        poly = Polygon([xz(p['lon'], p['lat']) for p in ring])
        garage = kind in ('garage', 'garages') and not t.get('addr:housenumber')
        (known if garage else exclude).append(poly if poly.is_valid else sh.make_valid(poly))
    for draft in json.loads((ROOT / 'Web/data/drafted-houses.json').read_bytes())['buildings']:
        if draft.get('address'):
            exclude.append(Polygon(draft['ring']))
    return sh.STRtree(exclude), sh.STRtree(known)


def footprint(g):
    # Match houses.js orientedBox: the longest edge sets the local axes.
    pts = list(g.exterior.coords)
    a, b = max(zip(pts, pts[1:]), key=lambda edge: math.dist(*edge))
    length = math.dist(a, b)
    c, s = (b[0] - a[0]) / length, (b[1] - a[1]) / length
    u = [x * c + z * s for x, z in pts]
    v = [z * c - x * s for x, z in pts]
    return Polygon([(x * c - z * s, x * s + z * c) for x, z in
                    [(min(u), min(v)), (max(u), min(v)), (max(u), max(v)), (min(u), max(v))]])


def opening(rect, drives):
    # Only accept a drive ending on this wall, running outwards in the
    # same direction as the mapped door. Ignore adjacent buildings' bays.
    points = list(rect.exterior.coords)
    hits = []
    for j in drives.query(rect, predicate='dwithin', distance=1):
        door = drives.geometries[j]
        if door.length < 2.35:
            continue
        (x0, z0), (x1, z1) = door.coords
        dx, dz = (x1 - x0) / door.length, (z1 - z0) / door.length
        for a, b in zip(points, points[1:]):
            side = LineString([a, b])
            if dx * (b[0] - a[0]) + dz * (b[1] - a[1]) < .96 * side.length:
                continue
            # Match doorOnWall's 35 cm corner returns and minimum clear span.
            lo, hi = (side.project(Point(p)) for p in door.coords)
            if min(side.length - .35, hi) - max(.35, lo) < 2.2:
                continue
            if max(side.distance(Point(p)) for p in door.coords) <= .72:
                hits.append((door.length, dz, -dx))
    return hits[0] if len(hits) == 1 else None


# Use the actual game decoder and quantized footprints. No survey IDs,
# street addresses or parcel records need to be included in the game.
data = json.loads(subprocess.check_output(['node', '--input-type=module', '-e', """
import './Assets/Tools/offline-scene.mjs';
const { REAL_BUILDINGS } = await import('./Web/js/building-geodata.js');
const { GEO } = await import('./Web/js/city-geodata.js');
console.log(JSON.stringify({ doors: GEO.garageDoors, buildings: REAL_BUILDINGS.map(b =>
  [b.cx, b.cz, b.height, b.kind, b.polygons.length, b.polygons[0].outer.map(p => [p.x, p.z])]) }));
"""], cwd=ROOT))
buildings, doors = data['buildings'], data['doors']
drives = sh.STRtree([LineString([doors[i:i+2], doors[i+2:i+4]]) for i in range(0, len(doors), 4)])
roof = gzip.open(ROOT / 'Web/data/lidar-roofs.bin.gz').read()
assert struct.unpack_from('<4sI', roof) == (b'LRF1', len(buildings))
lots, ground = zip(*[(g, (p.get('groundArea') or 0) * .09290304)
                     for g, p in features('parcels/aa_parcels.geojson')
                     if p.get('LANDUSE') == 'Single Family' and p.get('unitCount') == 1])
parcels = sh.STRtree(lots)
addresses = sh.STRtree([g for g, _ in features('addr/aa_address.geojson')])
occupied, labelled = mapped_uses()
by_lot = defaultdict(list)
for i, (x, z, h, kind, count, ring) in enumerate(buildings):
    if kind != 1 or count != 1 or len(ring) < 3:
        continue
    g = Polygon(ring)
    if not g.is_valid or g.area < 25:
        continue
    hits = parcels.query(Point(x, z), predicate='within')
    if len(hits) == 1:
        by_lot[hits[0]].append((g.area, i, g))

keys, explicit = [], 0
for k, items in by_lot.items():
    if len(items) != 2 or len(addresses.query(lots[k], predicate='contains')) != 1:
        continue
    (area, i, garage), (big, parent, home) = sorted(items)
    x, z, height = buildings[i][:3]
    if not 45 <= area <= 155 or area > .81 * big or height > 7 or home.distance(garage) < 1.1:
        continue
    if lots[k].intersection(garage).area < .9 * area or lots[k].intersection(home).area < .73 * big:
        continue
    center = Point(x, z)
    if len(occupied.query(center, predicate='within')) or len(addresses.query(garage, predicate='intersects')):
        continue
    rect = footprint(garage)
    if area < .88 * rect.area:
        continue
    bay = opening(rect, drives)
    if not bay:
        continue
    if len(labelled.query(center, predicate='within')):
        explicit += 1
    else:
        # When unlabelled, require a plausible primary house and a bay
        # facing back towards it. Protect tall structures and possible ADUs.
        width, nx, nz = bay
        px, pz = buildings[parent][:2]
        eave = roof[8 + i * 4 + 2] / 10
        if (area > 120 or area > .76 * big or big < max(75, .6 * ground[k]) or
                (ground[k] and area > .88 * ground[k]) or (px - x) * nx + (pz - z) * nz < 2 or
                height > 6 or eave > 4.4 or (height == 6 and width < 4.4)):
            continue
    keys.append(int(x * 4 * 65536 + z * 4))

# Stable across reorderings of the binary survey. The half-metre
# vertices give quarter-metre bounding-box centres.
keys.sort()
unique = set(keys)
assert len(keys) == len(unique)
assert sum(x * 4 * 65536 + z * 4 in unique for x, z, *_ in buildings) == len(keys)
lines = ['// Generated by Assets/Tools/build-detached-garages.py. City of Ann Arbor and OpenStreetMap contributors.',
         '// Larger detached garages keyed by the survey footprint centre, in quarter metres.',
         'const sites = new Set([']
for i in range(0, len(keys), 10):
    lines.append('  ' + ', '.join(map(str, keys[i:i+10])) + ',')
lines.extend([']);', '', 'export function detachedGarage(b) {',
              '  return b.kind === 1 && sites.has(b.cx * 4 * 65536 + b.cz * 4);', '}', ''])
(ROOT / 'Web/js/detached-garages.js').write_text('\n'.join(lines))
print(f'{len(keys)} detached garages, {explicit} tagged and {len(keys) - explicit} inferred')
