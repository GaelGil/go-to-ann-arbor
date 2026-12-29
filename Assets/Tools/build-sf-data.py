#!/usr/bin/env python3
"""Replace the generic SF baseline's synthesized data with authoritative city data."""
import argparse, gzip, hashlib, json, math, os, re, struct, subprocess, sys, urllib.parse, urllib.request
from pathlib import Path

import numpy as np
import shapely
from PIL import Image
from shapely.geometry import LineString, MultiPolygon, Point, Polygon, shape
from shapely.geometry.polygon import orient
from shapely.ops import transform, unary_union
from shapely.prepared import prep

A, E2 = 6378137.0, 0.00669437999014

def stable_gzip(path, payload):
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open('wb') as raw:
        with gzip.GzipFile(filename='', mode='wb', fileobj=raw, compresslevel=9, mtime=0) as out: out.write(payload)

def fetch(url, path, refresh=False):
    if path.exists() and not refresh: return path
    path.parent.mkdir(parents=True, exist_ok=True); part = path.with_suffix(path.suffix + '.part')
    try:
        request = urllib.request.Request(url, headers={'User-Agent':'GoToSFWorldBuilder/1.0'})
        with urllib.request.urlopen(request, timeout=300) as response, part.open('wb') as out:
            while chunk := response.read(1024 * 1024): out.write(chunk)
    except Exception:
        subprocess.run(['curl','-fsSL','--retry','4','--retry-all-errors','-A','GoToSFWorldBuilder/1.0','-o',str(part),url],check=True)
    part.replace(path); return path

def page_url(base, select, order, limit, offset, where=None):
    query = {'$order':order, '$limit':limit, '$offset':offset}
    if select: query['$select'] = select
    if where: query['$where'] = where
    return base + '?' + urllib.parse.urlencode(query)

def pages(base, cache, stem, select, order=':id', where=None, refresh=False, limit=50000):
    offset = 0
    while True:
        path = cache / f'{stem}-{offset:06d}.json'
        fetch(page_url(base, select, order, limit, offset, where), path, refresh)
        data = json.loads(path.read_text())
        rows = data.get('features', []) if isinstance(data, dict) else data
        yield path, rows
        if len(rows) < limit: break
        offset += limit

def projector(lat0, lon0):
    phi = math.radians(lat0)
    kx = math.pi / 180 * A / math.sqrt(1 - E2 * math.sin(phi) ** 2) * math.cos(phi)
    ky = math.pi / 180 * A * (1 - E2) / (1 - E2 * math.sin(phi) ** 2) ** 1.5
    def project_xy(x, y, z=None):
        if hasattr(x, '__iter__'): return ([(v - lon0) * kx for v in x], [-(v - lat0) * ky for v in y])
        return (x - lon0) * kx, -(y - lat0) * ky
    return lambda geom: transform(project_xy, geom), kx, ky

def mainland(manifest, cache, refresh):
    path = fetch(manifest['sources']['boundary'], cache / 'boundary.geojson', refresh)
    data = json.loads(path.read_text()); candidates = []
    for feature in data['features']:
        if feature['properties'].get('OFFSHORE') is not None: continue
        geom = shape(feature['geometry'])
        candidates.extend(geom.geoms if isinstance(geom, MultiPolygon) else [geom])
    if not candidates: raise RuntimeError('The official San Francisco mainland boundary was empty')
    return max(candidates, key=lambda polygon: polygon.area), path

def uint(stream, value):
    while value > 127: stream.append((value & 127) | 128); value >>= 7
    stream.append(value)

def sint(stream, value): uint(stream, value * 2 if value >= 0 else -value * 2 - 1)

def read_var(data, cursor):
    value = shift = 0
    while True:
        byte = data[cursor]; cursor += 1; value |= (byte & 127) << shift
        if not byte & 128: return value, cursor
        shift += 7

def baseline_kinds(path):
    data = gzip.decompress(path.read_bytes()); meta_len, x_len = struct.unpack_from('<II', data, 4)
    meta, xs, zs = data[12:12+meta_len], data[12+meta_len:12+meta_len+x_len], data[12+meta_len+x_len:]
    cursor = xc = zc = 0; count, cursor = read_var(meta, cursor); x = z = 0; grid = {}
    def delta(buf, at):
        value, at = read_var(buf, at); return ((value >> 1) ^ -(value & 1)), at
    for _ in range(count):
        height, cursor = read_var(meta, cursor); kind, cursor = read_var(meta, cursor); polys, cursor = read_var(meta, cursor)
        minx = minz = float('inf'); maxx = maxz = -float('inf')
        for _ in range(polys):
            rings, cursor = read_var(meta, cursor)
            for _ in range(rings):
                points, cursor = read_var(meta, cursor)
                for _ in range(points):
                    dx, xc = delta(xs, xc); dz, zc = delta(zs, zc); x += dx; z += dz
                    minx=min(minx,x*.5); maxx=max(maxx,x*.5); minz=min(minz,z*.5); maxz=max(maxz,z*.5)
        if minx < float('inf'):
            cx, cz = (minx+maxx)/2, (minz+maxz)/2; grid.setdefault((round(cx/25),round(cz/25)),[]).append((cx,cz,kind))
    return grid

def nearest_kind(grid, x, z, height, area):
    best, distance = None, 28
    ix, iz = round(x/25), round(z/25)
    for dx in (-1,0,1):
        for dz in (-1,0,1):
            for cx,cz,kind in grid.get((ix+dx,iz+dz),()):
                d=math.hypot(cx-x,cz-z)
                if d < distance: best,distance=kind,d
    return best or (3 if height >= 28 else 2 if height >= 14 or area >= 900 else 1)

def morton(x, z):
    ix=max(0,min(16383,int(x/16)+8192)); iz=max(0,min(16383,int(z/16)+8192)); key=0
    for i in range(14): key |= ((ix>>i)&1)<<(2*i) | ((iz>>i)&1)<<(2*i+1)
    return key

def polygon_parts(geom):
    if isinstance(geom, Polygon): return [geom]
    return list(geom.geoms) if isinstance(geom, MultiPolygon) else []

def canonical(ring):
    points=[]
    for x,z in list(ring.coords)[:-1]:
        point=(round(x*2),round(z*2))
        if not points or points[-1] != point: points.append(point)
    if len(points)>1 and points[-1]==points[0]: points.pop()
    if len(points)<3: return []
    start=min(range(len(points)),key=points.__getitem__); return points[start:]+points[:start]

def pack_buildings(records, path):
    packed=[]
    for building in records:
        polygons=[]
        for polygon in polygon_parts(building['geom'].simplify(.25, preserve_topology=True)):
            polygon=orient(polygon,sign=1.0); outer=canonical(polygon.exterior)
            if outer: polygons.append([outer]+sorted(filter(None,(canonical(hole) for hole in polygon.interiors))))
        if polygons: packed.append((morton(building['cx'],building['cz']),building['height'],building['kind'],polygons))
    packed.sort(key=lambda item:item[0]); meta=bytearray(); xs=bytearray(); zs=bytearray(); uint(meta,len(packed)); px=pz=0
    for _,height,kind,polygons in packed:
        uint(meta,height); uint(meta,kind); uint(meta,len(polygons))
        for polygon in polygons:
            uint(meta,len(polygon))
            for ring in polygon:
                uint(meta,len(ring))
                for x,z in ring: sint(xs,x-px); sint(zs,z-pz); px,pz=x,z
    stable_gzip(path, struct.pack('<4sII',b'NYB1',len(meta),len(xs))+meta+xs+zs)
    return len(packed)

def build_buildings(manifest, cache, output, project, land, refresh, source_files):
    kinds=baseline_kinds(output/'building-geodata.bin.gz'); records=[]; boundary=prep(land)
    for path, features in pages(manifest['sources']['buildings'],cache,'buildings',None,'sf16_bldgid',refresh=refresh):
        source_files.append(path)
        for feature in features:
            try: geom=project(shape(feature['geometry'])).intersection(land)
            except Exception: continue
            for polygon in polygon_parts(geom):
                if polygon.is_empty or polygon.area < 8: continue
                center=polygon.centroid
                if not boundary.covers(center): continue
                try: height=float(feature['properties'].get('hgt_median_m') or 0)
                except ValueError: height=0
                height=max(3,min(255,round(height or 7))); records.append({'geom':polygon,'cx':center.x,'cz':center.y,'height':height,'kind':nearest_kind(kinds,center.x,center.y,height,polygon.area)})
    count=pack_buildings(records,output/'building-geodata.bin.gz'); print(f'DataSF buildings: {count}')
    return count

def tree_kind(species):
    name=(species or '').lower()
    if any(word in name for word in ('pine','spruce','fir','cedar','cypress','sequoia','araucaria','podocarpus')): return 6
    if any(word in name for word in ('cherry','plum','pear','apple','crabapple','magnolia','hawthorn','redbud')): return 5
    if any(word in name for word in ('oak','quercus','walnut','hickory')): return 4
    if any(word in name for word in ('maple','acer','linden','tilia','hornbeam')): return 3
    if any(word in name for word in ('elm','ulmus')): return 2
    if any(word in name for word in ('locust','gleditsia','robinia')): return 1
    if any(word in name for word in ('plane','platanus','sycamore')): return 0
    return 3

def build_trees(manifest, cache, output, project, land, refresh, source_files):
    boundary=prep(land); trees={}
    select='treeid,species,mapdbh,latitude,longitude'
    where='latitude is not null and longitude is not null'
    for path, rows in pages(manifest['sources']['streetTrees'],cache,'street-trees',select,'treeid',where,refresh):
        source_files.append(path)
        for row in rows:
            try: point=project(Point(float(row['longitude']),float(row['latitude'])))
            except (KeyError,ValueError): continue
            if not boundary.covers(point): continue
            q=(round(point.x*2),round(point.y*2)); dbh=float(row.get('mapdbh') or 0)
            height=max(3,min(40,2.5+2.55*math.sqrt(max(0,dbh)))) if dbh else 7
            trees[q]=(tree_kind(row.get('species')),min(255,round(height*4)))
    ordered=sorted(trees,key=lambda p:morton(p[0]/2,p[1]/2)); xs=bytearray(); zs=bytearray(); px=pz=0
    for x,z in ordered: sint(xs,x-px); sint(zs,z-pz); px,pz=x,z
    payload=struct.pack('<III',0x3254594e,len(ordered),len(xs))+xs+zs+bytes(trees[p][0] for p in ordered)+bytes(trees[p][1] for p in ordered)
    stable_gzip(output/'tree-geodata.bin.gz',payload); print(f'DataSF street trees: {len(ordered)}')
    return len(ordered), [(x/2,z/2) for x,z in ordered]

def flat_polygon(rings):
    clean=[]
    for ring in rings:
        points=[(ring[i],ring[i+1]) for i in range(0,len(ring)-1,2)]
        if len(points)>=3: clean.append(points)
    if not clean: return []
    try: geom=Polygon(clean[0],clean[1:])
    except Exception: return []
    if not geom.is_valid: geom=shapely.make_valid(geom)
    return [part for part in polygon_parts(geom) if not part.is_empty and part.area>=4]

def park_polygons(geo):
    out=[]
    for park in geo.get('parks',[]):
        for rings in park.get('rings',[]):
            out.extend((polygon,park.get('cat')) for polygon in flat_polygon(rings if rings and isinstance(rings[0],list) else [rings]))
    return out

def hash_fraction(ix,iz,salt):
    value=(ix.astype(np.int64)*73856093 ^ iz.astype(np.int64)*19349663 ^ salt) & 0xffffffff
    value=((value ^ (value>>16))*0x45d9f3b) & 0xffffffff
    value=((value ^ (value>>16))*0x45d9f3b) & 0xffffffff
    return (value ^ (value>>16))/4294967296

def within(polygons, points):
    if not polygons or not len(points): return np.empty(0,dtype=np.int64)
    hits=shapely.STRtree(polygons).query(points,predicate='within')
    return np.unique(hits[0]) if hits.size else np.empty(0,dtype=np.int64)

def build_canopy(manifest, cache, output, project, land, geo, street_trees, refresh, source_files):
    canopy=[]; minimum=float(manifest.get('canopyMinAcres',.005))
    where=f'acres >= {minimum}'
    for path, features in pages(manifest['sources']['canopy'],cache,'canopy',None,':id',where,refresh):
        source_files.append(path)
        for feature in features:
            try: geom=project(shape(feature['geometry'])).intersection(land)
            except Exception: continue
            for polygon in polygon_parts(geom):
                if polygon.area>=20: canopy.append(polygon)

    # Fill each mapped crown patch on one city-wide lattice. Coordinate-derived jitter keeps the result natural and
    # reproducible even when DataSF changes page or feature order.
    spacing=7.5; candidates={}
    for polygon in canopy:
        x0,z0,x1,z1=polygon.bounds
        ix=np.arange(math.floor(x0/spacing),math.floor(x1/spacing)+1,dtype=np.int64)
        iz=np.arange(math.floor(z0/spacing),math.floor(z1/spacing)+1,dtype=np.int64)
        gx,gz=np.meshgrid(ix,iz); gx=gx.ravel(); gz=gz.ravel()
        x=gx*spacing+(hash_fraction(gx,gz,0x51f15e)-.5)*spacing*.85
        z=gz*spacing+(hash_fraction(gx,gz,0x9e3779)-.5)*spacing*.85
        inside=shapely.contains_xy(polygon,x,z); added=0
        for px,pz in zip(x[inside],z[inside]):
            key=(round(px*2),round(pz*2)); candidates.setdefault(key,(round(px,2),round(pz,2))); added+=1
        if not added:
            point=polygon.representative_point(); key=(round(point.x*2),round(point.y*2))
            candidates.setdefault(key,(round(point.x,2),round(point.y,2)))

    parks=park_polygons(geo)
    ground=[polygon for rings in geo.get('lawns',[]) for polygon in flat_polygon(rings)]+[polygon for polygon,_ in parks]
    ordered=[value for _,value in sorted(candidates.items())]
    points=shapely.points([p[0] for p in ordered],[p[1] for p in ordered])
    on_ground=np.zeros(len(ordered),dtype=bool); on_ground[within(ground,points)]=True

    # The inventory tree already represents this crown. Use metre coordinates on both sides of the lookup; the old
    # code mixed half-metre and metre cells and therefore failed to remove many duplicates.
    street_cells={}
    for x,z in street_trees: street_cells.setdefault((math.floor(x/4),math.floor(z/4)),[]).append((x,z))
    def clear_of_street(x,z):
        cx,cz=math.floor(x/4),math.floor(z/4)
        return all((sx-x)**2+(sz-z)**2>=16 for dx in (-1,0,1) for dz in (-1,0,1) for sx,sz in street_cells.get((cx+dx,cz+dz),()))
    keep=np.array([ok and clear_of_street(*point) for ok,point in zip(on_ground,ordered)])
    ordered=[point for point,ok in zip(ordered,keep) if ok]
    points=shapely.points([p[0] for p in ordered],[p[1] for p in ordered])

    kinds=np.full(len(ordered),2,dtype=np.uint8)
    kinds[within([polygon for polygon,_ in parks],points)]=1
    kinds[within([polygon for polygon,cat in parks if cat=='wood'],points)]=0
    payload=b'WDS1'+struct.pack('<I',len(ordered))
    payload += b''.join(struct.pack('<ff',x,z) for x,z in ordered)+kinds.tobytes()
    stable_gzip(output/'data/woods.bin.gz',payload); print(f'DataSF broad-canopy sites: {len(ordered)} from {len(canopy)} patches')
    return len(ordered)

def flat_inside(flat, boundary, start=0):
    return any(boundary.covers(Point(flat[i],flat[i+1])) for i in range(start,len(flat)-1,2))

def filter_stride(values, stride, boundary):
    return [v for i in range(0,len(values),stride) if boundary.covers(Point(values[i],values[i+1])) for v in values[i:i+stride]]

def landmark_data(path, manifest):
    source=json.loads(path.read_text()); frame=source['source']['frame']
    _,skx,sky=projector(frame['lat0'],frame['lon0']); _,tkx,tky=projector(manifest['frame']['lat0'],manifest['frame']['lon0'])
    def point(x,z):
        lon=frame['lon0']+x/skx; lat=frame['lat0']-z/sky
        return round((lon-manifest['frame']['lon0'])*tkx,2),round(-(lat-manifest['frame']['lat0'])*tky,2)
    def flat(values):
        return [v for i in range(0,len(values),2) for v in point(values[i],values[i+1])]
    rows=[]
    for name,original in source['landmarks'].items():
        row=json.loads(json.dumps(original)); row['name']='Ferry Building' if name=='San Francisco Ferry Building' else name; row['x'],row['z']=point(row['x'],row['z']); row['ring']=flat(row['ring'])
        if row.get('field'): row['field']=flat(row['field'])
        for part in row.get('parts',[]): part['rings']=[flat(ring) for ring in part['rings']]
        for building in row.get('buildings',[]): building['ring']=flat(building['ring'])
        row.pop('base',None); row.pop('groundTop',None); row.pop('inCore',None)
        rows.append(row)
    return rows

def classify_muni_tracks(geo, rail_osm, manifest):
    """Annotate only Muni's source-matched tracks; the generic baseline omits tags."""
    raw=json.loads(rail_osm.read_text()); frame=manifest['frame']; _,kx,ky=projector(frame['lat0'],frame['lon0'])
    nodes={row['id']:((row['lon']-frame['lon0'])*kx,-(row['lat']-frame['lat0'])*ky)
           for row in raw.get('elements',[]) if row.get('type')=='node' and 'lat' in row and 'lon' in row}
    operators={'San Francisco Municipal Railway','San Francisco Municipal Transportation Agency'}
    lines=[]
    for row in raw.get('elements',[]):
        tags=row.get('tags') or {}
        if row.get('type')!='way' or tags.get('railway') not in ('rail','light_rail','tram'):
            continue
        if tags.get('network')!='Muni' and tags.get('operator') not in operators:
            continue
        points=[nodes[node] for node in row.get('nodes',[]) if node in nodes]
        if len(points)>1: lines.append(LineString(points))
    if not lines: raise RuntimeError(f'No Muni rail ways in {rail_osm}')
    muni=unary_union(lines).buffer(1.5); matched=0
    for track in geo['rail']['tracks']:
        if len(track)>3: del track[3:]
        points=track[0]
        if len(points)<4: continue
        line=LineString(zip(points[::2],points[1::2]))
        if line.length and line.intersection(muni).length / line.length >= .8:
            track.append('street'); matched+=1
    if not matched: raise RuntimeError('No generated SF tracks matched the Muni OSM network')
    geo['rail']['atGrade']=True
    print(f'DataSF rail: {matched} Muni street-running tracks, {len(geo["rail"]["tracks"])-matched} normal tracks')

def update_geodata(path, land, manifest, landmarks_path, rail_osm):
    text=path.read_text(); match=re.search(r'export const GEO = (.*);\s*$',text,re.S)
    if not match: raise RuntimeError('Invalid city-geodata.js')
    geo=json.loads(match.group(1)); boundary=prep(land); ring=list(land.simplify(3,preserve_topology=True).exterior.coords)[:-1]
    geo['city']='san-francisco'; geo['edge']=[round(v,1) for p in ring for v in p]; geo['limits']=[geo['edge']]; geo['core']=[-4500,-3000,2500,-3000,2500,5000,-4500,5000]; geo['woods']=[]
    geo['roads']=[row for row in geo['roads'] if flat_inside(row[-1],boundary)]
    nodes=geo['roadGraph']['nodes']; links=[]; used=set()
    for link in geo['roadGraph']['links']:
        points=[nodes[2*link[0]],nodes[2*link[0]+1],*link[6],nodes[2*link[1]],nodes[2*link[1]+1]]
        if flat_inside(points,boundary): links.append(link); used.update(link[:2])
    remap={old:new for new,old in enumerate(sorted(used))}; geo['roadGraph']['nodes']=[v for old in sorted(used) for v in nodes[2*old:2*old+2]]
    for link in links: link[0],link[1]=remap[link[0]],remap[link[1]]
    geo['roadGraph']['links']=links
    geo['blocks']=[row for row in geo['blocks'] if flat_inside(row[0],boundary)]
    geo['parks']=[park for park in geo['parks'] if any(flat_inside(r,boundary) for r in park.get('rings',[]))]
    geo['parking']=[poly for poly in geo['parking'] if any(flat_inside(r,boundary) for r in poly)]
    geo['lawns']=[poly for poly in geo['lawns'] if any(flat_inside(r,boundary) for r in poly)]
    geo['trails']=[row for row in geo['trails'] if flat_inside(row,boundary,2)]
    geo['streetlights']=filter_stride(geo['streetlights'],2,boundary)
    for key,stride in (('signals',2),('stops',3),('crossings',3)): geo['controls'][key]=filter_stride(geo['controls'][key],stride,boundary)
    geo['signs']['list']=filter_stride(geo['signs']['list'],7,boundary); geo['places']['list']=filter_stride(geo['places']['list'],4,boundary)
    geo['playgrounds']=[row for row in geo['playgrounds'] if flat_inside(row[0],boundary)]
    geo['rail']['tracks']=[row for row in geo['rail']['tracks'] if flat_inside(row[0],boundary)]
    geo['rail']['routes']=[row for row in geo['rail']['routes'] if flat_inside(row[1],boundary)]
    classify_muni_tracks(geo,rail_osm,manifest)
    imported=landmark_data(landmarks_path,manifest); names={row['name'] for row in imported}
    kept=[row for row in geo['landmarks'] if row['name'] not in names]
    geo['landmarks']=[row for row in [*kept,*imported] if boundary.covers(Point(row['x'],row['z']))]
    path.write_text('// GENERATED by the city world build; see Assets/Worlds/san-francisco/world.json.\nexport const GEO = '+json.dumps(geo,separators=(',',':'))+';\n')
    return geo

def build_ground(manifest, cache, output, geo, land, project, kx, ky, refresh, source_files):
    minimum_x,minimum_z,maximum_x,maximum_z=land.bounds; target_step=6.; x0=math.floor(minimum_x/target_step)*target_step; z0=math.floor(minimum_z/target_step)*target_step
    span=math.ceil(max(maximum_x-x0,maximum_z-z0)/target_step)*target_step
    # ground-core.js's terrain hierarchy requires 2^k intervals; use the nearest one to the target resolution.
    intervals=1 << round(math.log2(span/target_step)); size=intervals+1; step=span/intervals
    west=manifest['frame']['lon0']+x0/kx; east=manifest['frame']['lon0']+(x0+(size-1)*step)/kx
    north=manifest['frame']['lat0']-z0/ky; south=manifest['frame']['lat0']-(z0+(size-1)*step)/ky
    query={'bbox':f'{west},{south},{east},{north}','bboxSR':4326,'imageSR':4326,'size':f'{size},{size}','adjustAspectRatio':'false','format':'tiff','pixelType':'F32','noDataInterpretation':'esriNoDataMatchAny','interpolation':'RSP_BilinearInterpolation','compression':'LZW','f':'image'}
    tif=fetch(manifest['sources']['terrain']+'?'+urllib.parse.urlencode(query),cache/f'3dep-mainland-fixed-bounds-{size}.tif',refresh); source_files.append(tif)
    dem=np.asarray(Image.open(tif),dtype=np.float64)
    if dem.ndim==3: dem=dem[:,:,0]
    if dem.shape!=(size,size): dem=np.asarray(Image.fromarray(dem.astype(np.float32)).resize((size,size),Image.Resampling.BILINEAR),dtype=np.float64)
    raw=gzip.decompress((output/'data/elevation.bin.gz').read_bytes()); ex0,ez0,estep,ecols,erows,lo=struct.unpack_from('<6f',raw,4); ecols,erows=int(ecols),int(erows)
    coarse=np.frombuffer(raw,dtype='<u2',count=ecols*erows,offset=28).reshape(erows,ecols)/100+lo
    gx=x0+np.arange(size)*step; gz=z0+np.arange(size)*step; ci=np.clip(np.rint((gx-ex0)/estep).astype(int),0,ecols-1); ri=np.clip(np.rint((gz-ez0)/estep).astype(int),0,erows-1)
    fallback=coarse[np.ix_(ri,ci)]; valid=np.isfinite(dem)&(dem>-100)&(dem<1000); offset=np.median(dem[valid]-fallback[valid]) if valid.any() else 0
    heights=np.where(valid,dem-offset,fallback); cm=np.rint(heights*100).astype(np.int64); delta=np.diff(cm.ravel(),prepend=0)
    if np.max(np.abs(delta))>32767: print('3DEP ground had a large row delta; using the coarse fallback for those cells'); delta=np.clip(delta,-32768,32767)
    payload=b'GRD1'+struct.pack('<4f',x0,z0,step,size)+delta.astype('<i2').tobytes(); stable_gzip(output/'data/ground.bin.gz',payload)
    print(f'USGS 3DEP ground: {size} x {size} at {step:.2f} m')

def neutral_files(output):
    data=output/'data'; (data/'yards').mkdir(parents=True,exist_ok=True)
    stable_gzip(data/'curb-cuts.bin.gz',b'CUT1'+struct.pack('<I',0))
    defaults={'neighborhoods.json':[], 'building-looks.json':{'v':1,'houses':[],'shops':[]}, 'shop-types.json':{'types':[],'list':[]}, 'speed-humps.json':{'streets':{}}, 'ped-beacons.json':{'beacons':[]}, 'potholes.json':{'potholes':[]}, 'collection-days.json':{'zones':{}}, 'wolverine.json':None}
    for name,value in defaults.items(): (data/name).write_text(json.dumps(value,separators=(',',':'))+'\n')

def checksum(path):
    digest=hashlib.sha256()
    with path.open('rb') as stream:
        while chunk:=stream.read(1024*1024): digest.update(chunk)
    return digest.hexdigest()

def main():
    parser=argparse.ArgumentParser(); parser.add_argument('--manifest',required=True); parser.add_argument('--output',required=True); parser.add_argument('--cache',required=True); parser.add_argument('--rail-osm',required=True); parser.add_argument('--refresh',action='store_true'); parser.add_argument('--skip-terrain',action='store_true')
    args=parser.parse_args(); manifest=json.loads(Path(args.manifest).read_text()); output=Path(args.output); cache=Path(args.cache); source_files=[]
    project,kx,ky=projector(manifest['frame']['lat0'],manifest['frame']['lon0']); raw_land,boundary_file=mainland(manifest,cache,args.refresh); source_files.append(boundary_file); land=project(raw_land)
    landmarks_path=Path(args.manifest).with_name(manifest['landmarks']['data']); source_files.append(landmarks_path)
    rail_osm=Path(args.rail_osm)
    if not rail_osm.is_file(): raise RuntimeError(f'Missing upstream SF rail source: {rail_osm}')
    source_files.append(rail_osm)
    geo=update_geodata(output/'city-geodata.js',land,manifest,landmarks_path,rail_osm)
    buildings=build_buildings(manifest,cache,output,project,land,args.refresh,source_files); trees,street_trees=build_trees(manifest,cache,output,project,land,args.refresh,source_files); canopy=build_canopy(manifest,cache,output,project,land,geo,street_trees,args.refresh,source_files)
    neutral_files(output)
    if not args.skip_terrain:
        try: build_ground(manifest,cache,output,geo,land,project,kx,ky,args.refresh,source_files)
        except Exception as error: print(f'Warning: USGS fine terrain unavailable ({error}); the 10 m baseline remains usable',file=sys.stderr)
    gtfs=fetch(manifest['sources']['gtfs'],cache/'muni-gtfs.zip',args.refresh); source_files.append(gtfs)
    subprocess.run([sys.executable,str(Path(__file__).with_name('build-gtfs.py')),'--src',str(gtfs),'--output',str(output/'data/muni.json.gz'),'--lat0',str(manifest['frame']['lat0']),'--lon0',str(manifest['frame']['lon0']),'--bbox',','.join(map(str,manifest['frame']['bbox'])),'--route-types',','.join(map(str,manifest['transit']['routeTypes'])),'--boundary',str(boundary_file)],check=True)
    subprocess.run([sys.executable,str(Path(__file__).with_name('split-geodata.py')),'--js',str(output/'city-geodata.js'),'--data',str(output/'data'),'--yards-only'],check=True)
    yard_index=json.loads((output/'data/yards/index.json').read_text())
    record={'world':manifest['id'],'counts':{'buildings':buildings,'streetTrees':trees,'canopySites':canopy,'lawnPolygons':len(geo.get('lawns',[])),'yardTiles':len(yard_index['tiles'])},'sources':{path.name:checksum(path) for path in source_files}}
    (output/'world-build.json').write_text(json.dumps(record,indent=2,sort_keys=True)+'\n')
if __name__=='__main__': main()
