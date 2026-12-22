#!/usr/bin/env python3
"""Pack a GTFS feed into the city's small runtime timetable format."""
import argparse, csv, gzip, json, math, os, zipfile

A, E2 = 6378137.0, 0.00669437999014

def rows(src, name):
    try:
        if zipfile.is_zipfile(src):
            with zipfile.ZipFile(src) as z, z.open(name) as raw:
                return list(csv.DictReader((line.decode('utf-8-sig') for line in raw)))
        with open(os.path.join(src, name), newline='', encoding='utf-8-sig') as f:
            return list(csv.DictReader(f))
    except (FileNotFoundError, KeyError):
        return []

def secs(value):
    h, m, s = map(int, value.split(':'))
    return h * 3600 + m * 60 + s

def rdp(points, epsilon):
    if len(points) < 3: return points
    keep, stack = [False] * len(points), [(0, len(points) - 1)]
    keep[0] = keep[-1] = True
    while stack:
        a, b = stack.pop(); ax, az = points[a]; bx, bz = points[b]
        length, best, at = math.hypot(bx - ax, bz - az) or 1e-9, 0, -1
        for i in range(a + 1, b):
            px, pz = points[i]
            distance = abs((bx - ax) * (az - pz) - (ax - px) * (bz - az)) / length
            if distance > best: best, at = distance, i
        if best > epsilon: keep[at] = True; stack += [(a, at), (at, b)]
    return [point for point, use in zip(points, keep) if use]

def stable_gzip(path, value):
    payload = json.dumps(value, separators=(',', ':'), ensure_ascii=False).encode()
    with open(path, 'wb') as raw:
        with gzip.GzipFile(filename='', mode='wb', fileobj=raw, compresslevel=9, mtime=0) as out: out.write(payload)

def load_boundary(path):
    if not path: return None
    with open(path, encoding='utf-8') as source: data = json.load(source)
    polygons = []
    features = data.get('features', [data])
    if any('OFFSHORE' in feature.get('properties', {}) for feature in features):
        features = [feature for feature in features if feature.get('properties', {}).get('OFFSHORE') is None]
    for feature in features:
        geometry = feature.get('geometry', feature); coordinates = geometry.get('coordinates', [])
        polygons += coordinates if geometry.get('type') == 'MultiPolygon' else [coordinates]
    polygons = [polygon for polygon in polygons if polygon and len(polygon[0]) >= 3]
    if not polygons: raise ValueError(f'No polygon in boundary: {path}')
    area = lambda ring: abs(sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(ring, ring[1:] + ring[:1])))
    return max(polygons, key=lambda polygon: area(polygon[0]))

def in_ring(lon, lat, ring):
    inside = False
    for a, b in zip(ring, ring[1:] + ring[:1]):
        if (a[1] > lat) != (b[1] > lat) and lon < (b[0] - a[0]) * (lat - a[1]) / (b[1] - a[1]) + a[0]: inside = not inside
    return inside

def build(src, dest, lat0, lon0, bbox, route_types, boundary_path=None):
    phi = math.radians(lat0)
    kx = math.pi / 180 * A / math.sqrt(1 - E2 * math.sin(phi) ** 2) * math.cos(phi)
    ky = math.pi / 180 * A * (1 - E2) / (1 - E2 * math.sin(phi) ** 2) ** 1.5
    xz = lambda lon, lat: ((lon - lon0) * kx, -(lat - lat0) * ky)
    south, west, north, east = bbox
    boundary = load_boundary(boundary_path)
    inside = lambda lon, lat: in_ring(lon, lat, boundary[0]) and not any(in_ring(lon, lat, hole) for hole in boundary[1:]) if boundary else west <= lon <= east and south <= lat <= north

    route_rows = [r for r in rows(src, 'routes.txt') if int(r.get('route_type') or 3) in route_types]
    routes = [[r.get('route_short_name', '').strip(), r.get('route_long_name', '').strip(), '#' + (r.get('route_color') or 'c41230').strip().lstrip('#'), int(r.get('route_type') or 3)] for r in route_rows]
    route_ix = {r['route_id']: i for i, r in enumerate(route_rows)}
    stop_rows = {s['stop_id']: s for s in rows(src, 'stops.txt')}
    stops, stop_ix = [], {}
    def stop_of(stop_id):
        if stop_id in stop_ix: return stop_ix[stop_id]
        stop = stop_rows.get(stop_id)
        if not stop: return None
        lon, lat = float(stop['stop_lon']), float(stop['stop_lat'])
        if not inside(lon, lat): stop_ix[stop_id] = None; return None
        x, z = xz(lon, lat)
        stop_ix[stop_id] = len(stops); stops.append([stop.get('stop_name', ''), round(x, 1), round(z, 1)])
        return stop_ix[stop_id]

    stop_times = {}
    for st in rows(src, 'stop_times.txt'):
        stop_times.setdefault(st['trip_id'], []).append((int(st['stop_sequence']), st['stop_id'], st['arrival_time'], st['departure_time']))
    shape_points = {}
    for point in rows(src, 'shapes.txt'):
        shape_points.setdefault(point['shape_id'], []).append((int(point['shape_pt_sequence']), float(point['shape_pt_lon']), float(point['shape_pt_lat'])))
    shapes, shape_ix = [], {}
    def shape_of(shape_id):
        if shape_id in shape_ix: return shape_ix[shape_id]
        source = [(xz(lon, lat), lon, lat) for _, lon, lat in sorted(shape_points.get(shape_id, []))]
        used = [i for i, (_, lon, lat) in enumerate(source) if inside(lon, lat)]
        if len(used) < 2: shape_ix[shape_id] = None; return None
        points = [item[0] for item in source]
        points = rdp(points[used[0]:used[-1] + 1], 1.0)
        shape_ix[shape_id] = len(shapes); shapes.append([round(v, 1) for point in points for v in point])
        return shape_ix[shape_id]

    headsigns, head_ix, services, service_ix, trips, trip_ids = [], {}, [], {}, [], []
    for trip in rows(src, 'trips.txt'):
        if trip.get('route_id') not in route_ix: continue
        seq = []
        for _, stop_id, arrival, departure in sorted(stop_times.get(trip['trip_id'], [])):
            index = stop_of(stop_id)
            if index is not None: seq += [index, secs(arrival), secs(departure)]
        shape = shape_of(trip.get('shape_id', ''))
        if len(seq) < 6 or shape is None: continue
        head = trip.get('trip_headsign') or routes[route_ix[trip['route_id']]][1]
        if head not in head_ix: head_ix[head] = len(headsigns); headsigns.append(head)
        service = trip['service_id']
        if service not in service_ix: service_ix[service] = len(services); services.append(service)
        trips.append([route_ix[trip['route_id']], shape, head_ix[head], service_ix[service], trip.get('block_id', ''), *seq])
        trip_ids.append(trip['trip_id'])
    order = sorted(range(len(trips)), key=lambda i: trips[i][6])
    trips, trip_ids = [trips[i] for i in order], [trip_ids[i] for i in order]
    calendar = []
    for item in rows(src, 'calendar.txt'):
        if item['service_id'] in service_ix:
            days = ''.join(item[d] for d in ('monday','tuesday','wednesday','thursday','friday','saturday','sunday'))
            calendar.append([service_ix[item['service_id']], days, item['start_date'], item['end_date']])
    exceptions = [[service_ix[item['service_id']], item['date'], int(item['exception_type'])] for item in rows(src, 'calendar_dates.txt') if item['service_id'] in service_ix]
    if not calendar and exceptions:
        dates = [item[1] for item in exceptions]
        calendar = [[i, '0000000', min(dates), max(dates)] for i in range(len(services))]
    info = (rows(src, 'feed_info.txt') or [{}])[0]
    out = {'feed':[info.get('feed_version',''), info.get('feed_start_date',''), info.get('feed_end_date','')], 'routes':routes, 'stops':stops, 'shapes':shapes, 'headsigns':headsigns, 'calendar':calendar, 'exceptions':exceptions, 'trips':trips, 'tripIds':trip_ids}
    os.makedirs(os.path.dirname(dest), exist_ok=True); stable_gzip(dest, out)
    print(f"GTFS: {len(routes)} road routes, {len(stops)} stops, {len(trips)} trips")

def main():
    p = argparse.ArgumentParser(); p.add_argument('--src', required=True); p.add_argument('--output', required=True)
    p.add_argument('--lat0', type=float, required=True); p.add_argument('--lon0', type=float, required=True)
    p.add_argument('--bbox', required=True, help='south,west,north,east'); p.add_argument('--route-types', default='3,11')
    p.add_argument('--boundary', help='optional GeoJSON polygon; its largest polygon is used')
    a = p.parse_args(); build(a.src, a.output, a.lat0, a.lon0, tuple(map(float, a.bbox.split(','))), set(map(int, a.route_types.split(','))), a.boundary)
if __name__ == '__main__': main()
