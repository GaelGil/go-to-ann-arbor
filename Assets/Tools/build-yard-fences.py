# The fences and hedges between Ann Arbor's houses, found where they really stand: along the lot lines the city's parcels
# share, in the USGS 3DEP aerial LiDAR (Washtenaw County 2016, public domain) already cached for build-lidar-roofs.py.
# Written to Web/data/yard-fences.bin.gz for yard-fences.js, which draws them square by square as the city streams.
#
# Inputs, all already on disk (nothing is fetched)
#   <reference>/aa/parcels/aa_parcels.geojson  the parcels: residential ones are LANDUSE Single Family or Two Family,
#                                              or propclass 401
#   <reference>/lidar/nodes/*.npz              the point cloud in the game's frame (x, z, y, f: bit 0 ground, bit 1 a
#                                              single return), kept by build-lidar-roofs.py within 6 m of every
#                                              building's box, so a lot line far from any building has no points
#   <reference>/aa/osm.json                    OpenStreetMap's barrier=fence and barrier=hedge ways
#   Web/js/building-geodata.bin.gz             the footprints (fences kept 1 m off them)
#   Web/data/yards/*.bin.gz                    the driveways and walks (kind != 1; fences kept 0.5 m off them, and the
#                                              LiDAR's raised points within 0.25 m dropped: parked cars)
#   Web/data/drafted-houses.json               the drafted houses, whose parcels drafted-yards.js already fences
#   Web/data/ball-diamonds.json, pools.json    fenced venues
#   Assets/Tools/yard-fence-avoid.mjs          (run with node) the streets and sidewalks, the paths, the B2B and the
#                                              hiking trails, the parks, the dog parks, the airport and the band shell
#
# Method
#   1. The lot lines: every edge of a residential parcel, sampled every 0.5 m, with what lies 1 m out past it. Where
#      that's another residential parcel the line is shared (kept once, from the parcel with the lower number); where it's
#      no parcel at all it's a street frontage (never fenced here: it tells the house's front).
#   2. The front yards: each parcel's house is its biggest building; its front is the frontage on the street its address
#      is on (so a corner lot's side street is a side yard), else the frontage nearest the house. Whatever lies past the
#      house's front wall toward that street is front yard, on either parcel of a shared line, and is left out (and kept
#      as the control: how often the detector would have found a fence there).
#   3. The masks: buildings (+1.0 m), driveways (+0.5 m), the streets out to the back of their sidewalks, the paths and
#      trails, the drafted houses' parcels and the venues' fences. What's left is cut into straight pieces.
#   4. The ridge search, piece by piece: the ground fitted under it from the ground points, then for each lateral offset
#      t0 from -1.5 to +1.5 m (0.2 m steps) the raised points (0.35-2.7 m up) in 2 m bins along it, counted in a core
#      |t - t0| <= 0.40 m and in flanks 0.75-2.0 m out. A solid fence is a run of at least 4.5 m over at least 3 bins
#      and 40% of the piece's covered bins, with high core-over-flank contrast and a steady top 0.85-2.25 m up (std at
#      most 0.32 m): shifted to t0, at its median top, held to 1.05-2.1 m. A hedge runs at least 5 m over 45% of the
#      covered bins, wider or rougher than a fence, 1.0-2.4 m high. A piece where half the bins have something over
#      2.8 m above it is under canopy, where the cloud can't see a fence.
#   5. Bridging: a canopy-hidden rear or side piece is fenced only where its parcel already has a fence found, in the
#      same height and style. Open lawn with nothing found stays open.
#   6. OpenStreetMap's residential fences and hedges, outside the parks, the airport and the schools, with the same masks.
#   7. The style by height: from 1.55 m a wood privacy fence (cedar, pine or weathered silver); lower, picket or chain
#      link, about four in ten picket.
#
# Output 'YFN1', uint32 squares, then per 500 m square: int16 sx, int16 sz, uint32 count, and per fence or hedge 12
#   bytes: uint16 x0, z0, x1, z1 (cm from the square's corner, +5000), uint8 height (dm), uint8 kind (bits 0-3: 0 cedar,
#   1 pine, 2 silver privacy, 3 picket, 4 chain link, 5 hedge; bit 6 from OpenStreetMap, bit 7 bridged under canopy),
#   uint8 width (dm, hedges), uint8 seed.
#
# Needs numpy and opencv (the app's .lamp/venv has both).
# Run: .lamp/venv/bin/python -I Assets/Tools/build-yard-fences.py <app folder> [<reference folder>] [--cache DIR]
#   (<reference> defaults to <app>/.lamp/reference; from a worktree, give the main checkout's; --cache is where the
#   point cloud cut into 500 m squares is kept between runs, by default a folder in the system's temp directory)
import gzip, json, math, os, struct, subprocess, sys, tempfile, time
from collections import defaultdict
import numpy as np
import cv2

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from packed_data import plain

args = [a for i, a in enumerate(sys.argv[1:]) if not a.startswith('--') and sys.argv[i] not in ('--cache', '--dump', '--squares')]
ROOT = os.path.abspath(args[0] if args else '.')
REF = os.path.abspath(args[1] if len(args) > 1 else os.path.join(ROOT, '.lamp/reference'))
CACHE = sys.argv[sys.argv.index('--cache') + 1] if '--cache' in sys.argv else os.path.join(tempfile.gettempdir(), 'yard-fences-lidar')
OUT = os.path.join(ROOT, 'Web/data/yard-fences.bin.gz')

LAT0, LON0 = 42.27965, -83.74838
A_, E2 = 6378137.0, 6.69437999014e-3
_phi = math.radians(LAT0)
KX = math.pi / 180 * A_ / math.sqrt(1 - E2 * math.sin(_phi) ** 2) * math.cos(_phi)
KY = math.pi / 180 * A_ * (1 - E2) / (1 - E2 * math.sin(_phi) ** 2) ** 1.5
SQ = 500.0          # the game's streamed squares
MARGIN = 45.0       # metres round a square rasterized with it
RES = 0.25          # mask resolution (m)
STEP = 0.5          # lot line sample spacing (m)

# the ridge search
T0S = np.round(np.arange(-1.5, 1.5001, 0.2), 2)
BIN = 2.0
CORE, FLANK0, FLANK1 = 0.40, 0.75, 2.0
LOW, HIGH, CANOPY = 0.35, 2.7, 2.8
MIN_SOLID, MIN_HEDGE = 4.5, 5.0


def game(lon, lat):
    return (lon - LON0) * KX, -(lat - LAT0) * KY


# --- the footprints (NYB1, as build-lidar-roofs.py reads them) ---------------------------------------------------------
def load_buildings():
    data = gzip.open(os.path.join(ROOT, 'Web/js/building-geodata.bin.gz')).read()
    magic, mlen, xlen = struct.unpack_from('<III', data, 0)
    assert magic == 0x3142594e, 'not NYB1'
    xs0, zs0 = 12 + mlen, 12 + mlen + xlen
    cur = {'m': 12, 'x': xs0, 'z': zs0}

    def uint(s):
        v = sh = 0
        while True:
            b = data[cur[s]]; cur[s] += 1
            v |= (b & 127) << sh; sh += 7
            if not b & 128:
                return v

    def delta(s):
        v = uint(s)
        return (v >> 1) ^ -(v & 1)

    out = []
    x = z = 0
    for _ in range(uint('m')):
        uint('m'); uint('m')  # height, kind
        rings = []
        for _ in range(uint('m')):
            for k in range(uint('m')):
                ring = []
                for _ in range(uint('m')):
                    x += delta('x'); z += delta('z')
                    ring.append((x * 0.5, z * 0.5))
                if k == 0:
                    rings.append(np.array(ring))
        out.append(rings)
    return out


def ring_area(r):
    x, z = r[:, 0], r[:, 1]
    return 0.5 * (np.dot(x, np.roll(z, -1)) - np.dot(z, np.roll(x, -1)))


# --- the point cloud, cut once into 500 m squares ------------------------------------------------------------------------
def tile_cloud():
    done = os.path.join(CACHE, 'done')
    if os.path.exists(done):
        return
    os.makedirs(CACHE, exist_ok=True)
    nodes = sorted(f for f in os.listdir(os.path.join(REF, 'lidar/nodes')) if f.endswith('.npz'))
    print(f'cutting {len(nodes)} LiDAR nodes into {SQ:.0f} m squares in {CACHE}', flush=True)
    parts, held, chunk = defaultdict(list), 0, 0

    def flush():
        nonlocal held, chunk
        for key, lists in parts.items():
            arr = np.concatenate(lists)
            np.save(os.path.join(CACHE, f'{key[0]}_{key[1]}.{chunk}.npy'), arr)
        parts.clear(); held = 0; chunk += 1

    rec = np.dtype([('x', '<f4'), ('z', '<f4'), ('y', '<f4'), ('f', 'u1')])
    for n, name in enumerate(nodes):
        d = np.load(os.path.join(REF, 'lidar/nodes', name))
        x, z = d['x'], d['z']
        if not len(x):
            continue
        a = np.empty(len(x), rec)
        a['x'], a['z'], a['y'], a['f'] = x, z, d['y'], d['f']
        tx = np.floor(x / SQ).astype(np.int32); tz = np.floor(z / SQ).astype(np.int32)
        key = tx.astype(np.int64) * 100000 + tz
        order = np.argsort(key, kind='stable')
        key, a = key[order], a[order]
        cuts = np.flatnonzero(np.diff(key)) + 1
        for seg in np.split(np.arange(len(key)), cuts):
            k = int(key[seg[0]])
            kx, kz = int(round(k / 100000)), 0
            kz = k - kx * 100000
            parts[(kx, kz)].append(a[seg[0]:seg[-1] + 1])
        held += len(x)
        if held > 4e7:
            flush()
        if n % 1000 == 999:
            print(f'  {n + 1} nodes', flush=True)
    flush()
    open(done, 'w').write('ok')


def tile_points(tx, tz):
    out = []
    pre = f'{tx}_{tz}.'
    for f in TILE_FILES.get((tx, tz), []):
        out.append(np.load(os.path.join(CACHE, f)))
    return np.concatenate(out) if out else None




TILE_FILES = defaultdict(list)


# --- the parcels -----------------------------------------------------------------------------------------------------
SUFFIX = {'STREET': 'ST', 'AVENUE': 'AVE', 'AV': 'AVE', 'ROAD': 'RD', 'DRIVE': 'DR', 'COURT': 'CT', 'PLACE': 'PL',
          'BOULEVARD': 'BLVD', 'PARKWAY': 'PKWY', 'LANE': 'LN', 'CIRCLE': 'CIR', 'TERRACE': 'TER', 'TRAIL': 'TRL',
          'HIGHWAY': 'HWY'}
DIRS = {'N', 'S', 'E', 'W', 'NORTH', 'SOUTH', 'EAST', 'WEST'}


def street_name(s):
    if not s:
        return ''
    return ' '.join(SUFFIX.get(w, w) for w in s.upper().replace('.', '').split() if w not in DIRS)


def load_parcels():
    gj = json.load(open(os.path.join(REF, 'aa/parcels/aa_parcels.geojson')))
    out = [None]  # (label 0: no parcel, a street's right of way)
    for f in gj['features']:
        g, p = f.get('geometry'), f.get('properties') or {}
        if not g or g['type'] not in ('Polygon', 'MultiPolygon'):
            continue
        polys = g['coordinates'] if g['type'] == 'MultiPolygon' else [g['coordinates']]
        rings = []
        for poly in polys:
            r = np.array(poly[0], float)
            if len(r) < 4:
                continue
            x, z = game(r[:, 0], r[:, 1])
            rings.append(np.stack([x, z], 1))
        if not rings:
            continue
        allp = np.concatenate(rings)
        res = p.get('LANDUSE') in ('Single Family', 'Two Family') or str(p.get('propclass')) == '401'
        out.append({'id': len(out), 'res': res, 'rings': rings, 'street': street_name(p.get('PRPASTRT')),
                    'use': p.get('LANDUSE') or '', 'min': allp.min(0), 'max': allp.max(0)})
    return out


def load_driveways():
    out = {}
    d = os.path.join(ROOT, 'Web/data/yards')
    for name in os.listdir(d):
        if not name.endswith('.bin.gz'):
            continue
        kx, kz = (int(v) for v in name[:-7].split('_'))
        b = plain(os.path.join(d, name))
        n, nr = struct.unpack_from('<2I', b, 4)
        kinds = np.frombuffer(b, '<u4', n, 16 + n * 4)
        ringsOf = np.frombuffer(b, '<u4', n, 16 + n * 8)
        lens = np.frombuffer(b, '<u4', nr, 16 + n * 12)
        coords = np.frombuffer(b, '<f4', offset=16 + n * 12 + nr * 4).reshape(-1, 2)
        rings, at, r = [], 0, 0
        for i in range(n):
            for k in range(ringsOf[i]):
                pts = coords[at:at + lens[r]]
                at += lens[r]
                if kinds[i] != 1 and k == 0 and len(pts) >= 3:
                    rings.append(pts.astype(float))
                r += 1
        out[(kx, kz)] = rings
    return out


def flat_ring(f):
    return np.array(f, float).reshape(-1, 2)


def inside(ring, px, pz):
    res = np.zeros(len(px), bool)
    n = len(ring)
    for k in range(n):
        ax, az = ring[k]; bx, bz = ring[(k + 1) % n]
        c = (az > pz) != (bz > pz)
        with np.errstate(divide='ignore', invalid='ignore'):
            xi = ax + (pz - az) * (bx - ax) / (bz - az)
        res ^= c & (px < xi)
    return res


# --- the point cloud near a square -------------------------------------------------------------------------------------
class Grid:
    CELL = 4.0

    def __init__(self, pts, ox, oz, size):
        self.ox, self.oz = ox, oz
        self.n = int(size / self.CELL) + 2
        ci = np.clip(((pts['x'] - ox) / self.CELL).astype(np.int64), 0, self.n - 1)
        cj = np.clip(((pts['z'] - oz) / self.CELL).astype(np.int64), 0, self.n - 1)
        key = cj * self.n + ci
        order = np.argsort(key, kind='stable')
        self.key = key[order]
        self.x, self.z, self.y, self.f = (pts[c][order] for c in ('x', 'z', 'y', 'f'))

    def box(self, x0, z0, x1, z1):
        i0 = max(0, int((x0 - self.ox) // self.CELL)); i1 = min(self.n - 1, int((x1 - self.ox) // self.CELL))
        j0 = max(0, int((z0 - self.oz) // self.CELL)); j1 = min(self.n - 1, int((z1 - self.oz) // self.CELL))
        if i1 < i0 or j1 < j0:
            return np.zeros(0, np.int64)
        sl = []
        for j in range(j0, j1 + 1):
            a = np.searchsorted(self.key, j * self.n + i0); b = np.searchsorted(self.key, j * self.n + i1, 'right')
            if b > a:
                sl.append(np.arange(a, b))
        return np.concatenate(sl) if sl else np.zeros(0, np.int64)


class Cloud:
    """The cached squares, the last few dozen kept in memory as the squares are worked through in order"""

    def __init__(self):
        self.held = {}

    def square(self, k):
        if k in self.held:
            v = self.held.pop(k)
        else:
            files = TILE_FILES.get(k, [])
            v = np.concatenate([np.load(os.path.join(CACHE, f)) for f in files]) if files else None
            if len(self.held) > 60:
                self.held.pop(next(iter(self.held)))
        self.held[k] = v
        return v

    def around(self, tx, tz, x0, z0, x1, z1):
        parts = []
        for a in (-1, 0, 1):
            for b in (-1, 0, 1):
                p = self.square((tx + a, tz + b))
                if p is None:
                    continue
                m = (p['x'] >= x0) & (p['x'] < x1) & (p['z'] >= z0) & (p['z'] < z1)
                if m.any():
                    parts.append(p[m])
        return np.concatenate(parts) if parts else None


# --- the ridge search on one straight piece of lot line ----------------------------------------------------------------
def detect(G, x0, z0, ux, uz, L):
    nx, nz = -uz, ux
    cx = [x0 - nx * 3.6 - ux, x0 + nx * 3.6 - ux, x0 + ux * (L + 1) - nx * 3.6, x0 + ux * (L + 1) + nx * 3.6]
    cz = [z0 - nz * 3.6 - uz, z0 + nz * 3.6 - uz, z0 + uz * (L + 1) - nz * 3.6, z0 + uz * (L + 1) + nz * 3.6]
    idx = G.box(min(cx), min(cz), max(cx), max(cz))
    nb = max(1, int(round(L / BIN))); bl = L / nb
    res = {'covered': 0, 'bins': nb, 'canopy': False}
    if len(idx) < 4:
        return res
    px, pz, py, pf = G.x[idx], G.z[idx], G.y[idx], G.f[idx]
    s = (px - x0) * ux + (pz - z0) * uz
    t = (px - x0) * nx + (pz - z0) * nz
    m = (s >= -1) & (s <= L + 1) & (np.abs(t) <= 3.6)
    s, t, py, pf = s[m], t[m], py[m], pf[m]
    ground = (pf & 1) == 1
    if ground.sum() >= 6:
        M = np.stack([np.ones(ground.sum()), s[ground], t[ground]], 1)
        coef = np.linalg.lstsq(M, py[ground], rcond=None)[0]
        r = np.abs(M @ coef - py[ground])
        keep = r < max(0.25, np.percentile(r, 80))
        if keep.sum() >= 5:
            coef = np.linalg.lstsq(M[keep], py[ground][keep], rcond=None)[0]
        h = py - (coef[0] + coef[1] * s + coef[2] * t)
    elif ground.any():
        h = py - np.median(py[ground])
    elif len(py) >= 4:
        h = py - np.percentile(py, 5)
    else:
        return res
    on = (s >= 0) & (s < L)
    b = np.clip((s / bl).astype(np.int64), 0, nb - 1)
    near = on & (np.abs(t) <= 2.0)
    cover = np.bincount(b[near], minlength=nb) >= 3
    res['covered'] = int(cover.sum())
    canopy = np.bincount(b[on & ~ground & (h > CANOPY) & (np.abs(t) <= 1.2)], minlength=nb) > 0
    res['canopy'] = bool(canopy.sum() >= 0.5 * nb)
    if res['covered'] == 0:
        return res
    raised = on & ~ground & (h >= LOW) & (h <= HIGH)
    rs, rt, rh, rb = s[raised], t[raised], h[raised], b[raised]
    # (the cloud is sparse, about 1.4 ground points a square metre: a fence's face or top gives a point or two a bin,
    # so a bin counts with one, and what tells a fence from a shrub is how tightly the points keep to one line, how much
    # of the piece they run along and how tall and even their tops are)
    best = None
    for t0 in T0S:
        d = np.abs(rt - t0)
        cc = np.bincount(rb[d <= CORE], minlength=nb)
        fc = np.bincount(rb[(d >= FLANK0) & (d <= FLANK1)], minlength=nb)
        ratio = (cc / (2 * CORE)) / (fc / (2 * (FLANK1 - FLANK0)) + 0.35)
        fb = cover & (cc >= 1) & (ratio >= 2.0)
        score = (int(fb.sum()), int(cc[fb].sum()))
        if best is None or score > best[0]:
            best = (score, t0, cc, fc, ratio, fb)
    _, t0, cc, fc, ratio, fb = best
    d = np.abs(rt - t0)
    res['t0'] = float(t0)

    # the longest run of flagged bins, a missing bin allowed
    def run_of(flags):
        bestr, cur, start, gap = (0, 0, 0), None, 0, 0
        for i in range(nb):
            if flags[i]:
                if cur is None:
                    cur, start = i, i
                cur, gap = i, 0
                if cur - start + 1 > bestr[0]:
                    bestr = (cur - start + 1, start, cur)
            elif cur is not None:
                gap += 1
                if gap > 1:
                    cur = None
        return bestr
    covered = max(1, res['covered'])
    n, i0, i1 = run_of(fb)
    core = d <= CORE
    wide = d <= FLANK1
    conc = core.sum() / max(1, wide.sum())  # the share of the raised points near the line that are on it
    tops = np.array([rh[core & (rb == i)].max() for i in np.flatnonzero(fb)]) if fb.any() else np.zeros(0)
    top = float(np.percentile(rh[core], 90)) if core.any() else 0.0
    # (the even top is judged on the bins with a few points, where a bin's highest is likely its top)
    full = [rh[core & (rb == i)].max() for i in np.flatnonzero(fb) if (core & (rb == i)).sum() >= 2]
    std = float(np.std(full)) if len(full) >= 3 else 0.0
    res['diag'] = (int(fb.sum()), n * bl, conc, top, std, int(len(rs)), float(core.sum()), float((wide & ~core).sum()))
    if (n * bl >= MIN_SOLID and fb.sum() >= 3 and fb.sum() >= 0.40 * covered and conc >= 0.40
            and core.sum() >= 0.3 * L and 1.2 <= top <= 2.25 and std <= 0.32 and np.median(ratio[fb]) >= 3.0):
        med = float(np.median(tops[(tops >= 0.85) & (tops <= 2.25)])) if ((tops >= 0.85) & (tops <= 2.25)).any() else top
        res.update(kind='fence', s0=i0 * bl, s1=(i1 + 1) * bl, h=max(med, top - 0.15), std=std)
        return res
    # a hedge: a broad, dense band of leaves at hedge height along the line, under no canopy
    vb, vtops, widths = np.zeros(nb, bool), [], []
    for i in range(nb):
        if not cover[i]:
            continue
        sel = (rb == i) & (d <= 1.2)
        if sel.sum() < 4:
            continue
        tp = np.percentile(rh[sel], 85)
        if 1.0 <= tp <= 2.4:
            vb[i] = True
            vtops.append(tp)
            widths.append(np.percentile(d[sel], 80) * 2)
    n, i0, i1 = run_of(vb)
    if n * bl >= MIN_HEDGE and vb.sum() >= 0.45 * covered and not res['canopy']:
        vtops, width = np.array(vtops), float(np.median(widths))
        rough = vtops.std() > 0.32
        if width >= 0.9 or rough:
            res.update(kind='hedge', s0=i0 * bl, s1=(i1 + 1) * bl, h=float(np.median(vtops)), width=min(2.5, max(0.7, width)))
    return res


# --- the squares -------------------------------------------------------------------------------------------------------
class Raster:
    def __init__(self, tx, tz):
        self.ox, self.oz = tx * SQ - MARGIN, tz * SQ - MARGIN
        self.n = int(round((SQ + 2 * MARGIN) / RES))

    def pix(self, ring):
        return np.round((np.asarray(ring, float) - (self.ox, self.oz)) / RES * 4).astype(np.int32)

    def blank(self, dtype=np.uint8):
        return np.zeros((self.n, self.n), dtype)

    def fill(self, img, rings, value=1):
        pts = [self.pix(r) for r in rings if len(r) >= 3]
        if pts:
            cv2.fillPoly(img, pts, value, cv2.LINE_8, 2)

    def line(self, img, pts, width, value=1):
        cv2.polylines(img, [self.pix(pts)], False, value, max(1, int(round(width / RES))), cv2.LINE_8, 2)

    def grow(self, img, metres):
        r = int(round(metres / RES))
        return cv2.dilate(img, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1))) if r > 0 else img

    def at(self, img, x, z, outside=0):
        i = np.floor((np.asarray(x) - self.ox) / RES).astype(np.int64)
        j = np.floor((np.asarray(z) - self.oz) / RES).astype(np.int64)
        ok = (i >= 0) & (j >= 0) & (i < self.n) & (j < self.n)
        out = np.full(i.shape, outside, img.dtype)
        out[ok] = img[j[ok], i[ok]]
        return out


def clip_shifted(R, blocked, p):
    """A found fence or hedge moved onto its ridge (t0 across the line), cut again where that puts it on a mask"""
    d = p['det']
    s0, s1, t0 = d['s0'], d['s1'], d['t0']
    # (one running nearly the whole line runs all of it)
    if s0 < 2.5:
        s0 = 0.0
    if p['len'] - s1 < 2.5:
        s1 = p['len']
    nx, nz = -p['uz'], p['ux']
    x0, z0 = p['x'] + nx * t0, p['z'] + nz * t0
    s = np.arange(s0 + 0.125, s1, 0.25)
    xs, zs = x0 + p['ux'] * s, z0 + p['uz'] * s
    ok = R.at(blocked, xs, zs, 1) == 0
    out, a = [], 0
    while a < len(ok):
        b = a
        while b + 1 < len(ok) and ok[b + 1] == ok[a]:
            b += 1
        if ok[a] and (b - a) * 0.25 >= 2.0:
            q0, q1 = s[a], s[b]
            out.append((x0 + p['ux'] * q0, z0 + p['uz'] * q0, x0 + p['ux'] * q1, z0 + p['uz'] * q1))
        a = b + 1
    return out


def boxes_hit(mins, maxs, x0, z0, x1, z1):
    return np.flatnonzero((mins[:, 0] < x1) & (maxs[:, 0] > x0) & (mins[:, 1] < z1) & (maxs[:, 1] > z0))


def bbox_of(list_of_pts):
    mins = np.array([p.min(0) for p in list_of_pts]) if list_of_pts else np.zeros((0, 2))
    maxs = np.array([p.max(0) for p in list_of_pts]) if list_of_pts else np.zeros((0, 2))
    return mins, maxs


def hash01(*v):
    h = 2166136261
    for x in v:
        h = ((h ^ (int(round(x * 10)) & 0xffffffff)) * 16777619) & 0xffffffff
    return h / 0xffffffff


def main():
    t_start = time.time()
    tile_cloud()
    for f in os.listdir(CACHE):
        if f.endswith('.npy'):
            k = f.split('.')[0]
            kx, kz = (int(v) for v in k.split('_'))
            TILE_FILES[(kx, kz)].append(f)

    avoid = json.loads(subprocess.run(['node', os.path.join(ROOT, 'Assets/Tools/yard-fence-avoid.mjs')],
                                      check=True, capture_output=True).stdout)
    parcels = load_parcels()
    pmin = np.array([p['min'] if p else (0, 0) for p in parcels]); pmax = np.array([p['max'] if p else (0, 0) for p in parcels])
    is_res = np.array([bool(p and p['res']) for p in parcels])
    print(f'{len(parcels) - 1} parcels, {is_res.sum()} residential', flush=True)

    buildings = load_buildings()
    houses = []  # (outer ring, area, centroid)
    for rings in buildings:
        for r in rings:
            if len(r) >= 3:
                a = abs(ring_area(r))
                houses.append((r, a, r.mean(0)))
    hmin, hmax = bbox_of([h[0] for h in houses])
    drives = load_driveways()

    roads = [(street_name(n), w, flat_ring(c)) for n, w, c in avoid['roads'] if len(c) >= 4]
    rmin, rmax = bbox_of([r[2] for r in roads])
    paths = [(w, flat_ring(c)) for w, c in avoid['paths'] if len(c) >= 4]
    amin, amax = bbox_of([p[1] for p in paths])
    sidewalk = avoid['sidewalk']
    venues = [flat_ring(r) for r in avoid['dogParks']] + [flat_ring(avoid['airport'])]
    grown_venues = []  # (ring, metres grown)
    D = json.load(open(os.path.join(ROOT, 'Web/data/ball-diamonds.json')))['diamonds']
    for i in range(0, len(D), 6):
        hx, hz, head, depth = D[i:i + 4]
        fan = [(hx, hz)] + [(hx + math.sin(head + a) * (depth + 6), hz + math.cos(head + a) * (depth + 6))
                            for a in np.linspace(-0.9, 0.9, 13)]
        grown_venues.append((np.array(fan), 12.0))
    for rec in json.load(open(os.path.join(ROOT, 'Web/data/pools.json')))['pools']:
        if rec[0] == 1:
            grown_venues.append((flat_ring(rec[2:]), 9.0))
    bx, bz, br = avoid['bandShell']
    grown_venues.append((np.array([(bx + math.cos(a) * br, bz + math.sin(a) * br) for a in np.linspace(0, 2 * math.pi, 24)]), 2.0))
    venues = [(r, 2.0) for r in venues] + grown_venues
    vmin, vmax = bbox_of([v[0] for v in venues])
    parks = [(p['cat'], flat_ring(r)) for p in avoid['parks'] for r in p['rings'] if len(r) >= 6]

    drafted = json.load(open(os.path.join(ROOT, 'Web/data/drafted-houses.json')))['buildings']
    drafted_xz = np.array([(h['x'], h['z']) for h in drafted])
    drafted_ids = set()

    hoods = json.load(open(os.path.join(ROOT, 'Web/data/neighborhoods.json')))
    WATCH = {'Burns Park': 'Burns Park', 'Old West Side': 'Old West Side', 'Mack School–Sunset': 'Water Hill',
             'Bader–Ann Arbor Hills': 'Ann Arbor Hills'}
    hood_rings = [(WATCH.get(h['name'], h['name']), [flat_ring(r) for r in h['rings']]) for h in hoods]

    def hood_of(xs, zs):
        out = [None] * len(xs)
        for name, rings in hood_rings:
            m = np.zeros(len(xs), bool)
            for r in rings:
                m ^= inside(r, xs, zs)
            for i in np.flatnonzero(m):
                out[i] = out[i] or name
        return out

    # OpenStreetMap's fences and hedges
    osm = json.load(open(os.path.join(REF, 'aa/osm.json')))['elements']
    osm_ways = []
    for e in osm:
        tags = e.get('tags') or {}
        if tags.get('barrier') not in ('fence', 'hedge') or not e.get('geometry'):
            continue
        g = np.array([game(p['lon'], p['lat']) for p in e['geometry']])
        try:
            h = float(str(tags.get('height', '')).replace('m', '').strip())
        except ValueError:
            h = 1.8 if tags['barrier'] == 'fence' else 1.5
        osm_ways.append((tags['barrier'], g, h, tags.get('fence_type', '')))
    omin, omax = bbox_of([w[1] for w in osm_ways])

    squares = set()
    for i in np.flatnonzero(is_res):
        for kx in range(int(pmin[i, 0] // SQ), int(pmax[i, 0] // SQ) + 1):
            for kz in range(int(pmin[i, 1] // SQ), int(pmax[i, 1] // SQ) + 1):
                squares.add((kx, kz))
    squares = sorted(squares, key=lambda k: (k[1], k[0]))
    if '--squares' in sys.argv:
        only = {tuple(int(v) for v in q.split(',')) for q in sys.argv[sys.argv.index('--squares') + 1].split(';')}
        squares = [q for q in squares if q in only]
    print(f'{len(squares)} squares with houses; {len(osm_ways)} mapped fences and hedges', flush=True)

    cloud = Cloud()
    pieces = []      # every rear and side piece, and the front ones as the control
    processed = set()
    osm_out = []
    for sn, (tx, tz) in enumerate(squares):
        R = Raster(tx, tz)
        X0, Z0, X1, Z1 = R.ox, R.oz, R.ox + R.n * RES, R.oz + R.n * RES
        lab = R.blank(np.int32)
        for i in boxes_hit(pmin, pmax, X0, Z0, X1, Z1):
            if i:
                R.fill(lab, parcels[i]['rings'], int(i))
        res_here = [int(i) for i in boxes_hit(pmin, pmax, X0, Z0, X1, Z1) if i and is_res[i]]
        if not res_here:
            continue
        # the drafted houses' parcels
        for x, z in drafted_xz[(drafted_xz[:, 0] > X0) & (drafted_xz[:, 0] < X1) & (drafted_xz[:, 1] > Z0) & (drafted_xz[:, 1] < Z1)]:
            k = int(R.at(lab, x, z))
            if k:
                drafted_ids.add(k)
        bld = R.blank()
        hs = boxes_hit(hmin, hmax, X0, Z0, X1, Z1)
        R.fill(bld, [houses[i][0] for i in hs])
        drv = R.blank()
        for a in (-1, 0, 1):
            for b in (-1, 0, 1):
                R.fill(drv, [r for r in drives.get((tx + a, tz + b), []) if r[:, 0].max() > X0 and r[:, 0].min() < X1 and r[:, 1].max() > Z0 and r[:, 1].min() < Z1])
        road = R.blank()
        name_img = R.blank(np.int32)
        for i in boxes_hit(rmin - 30, rmax + 30, X0, Z0, X1, Z1):
            nm, w, c = roads[i]
            R.line(road, c, 2 * (w / 2 + sidewalk + 0.3))
            R.line(name_img, c, 2 * (w / 2 + 22), int(i) + 1)
        for i in boxes_hit(amin - 5, amax + 5, X0, Z0, X1, Z1):
            w, c = paths[i]
            R.line(road, c, w + 1.0)
        ven = R.blank()
        for i in boxes_hit(vmin - 15, vmax + 15, X0, Z0, X1, Z1):
            ring, grow = venues[i]
            img = R.blank()
            R.fill(img, [ring])
            ven |= R.grow(img, grow)
        blocked = R.grow(bld, 1.0) | R.grow(drv, 0.5) | road | ven
        park = R.blank()
        R.fill(park, [r for cat, r in parks if r[:, 0].max() > X0 and r[:, 0].min() < X1 and r[:, 1].max() > Z0 and r[:, 1].min() < Z1])

        # the cloud round the square, cars on the driveways and the buildings' own walls and eaves left out
        pts = cloud.around(tx, tz, X0, Z0, X1, Z1)
        if pts is not None:
            g = (pts['f'] & 1) == 1
            drop = ~g & ((R.at(R.grow(drv, 0.25), pts['x'], pts['z']) > 0) | (R.at(R.grow(bld, 0.3), pts['x'], pts['z']) > 0))
            pts = pts[~drop]
            G = Grid(pts, X0, Z0, R.n * RES)
        else:
            G = None

        # each residential parcel's house and front
        front = {}
        house_of = {}
        cen = np.array([houses[i][2] for i in hs]) if len(hs) else np.zeros((0, 2))
        cl = R.at(lab, cen[:, 0], cen[:, 1]) if len(hs) else np.zeros(0, np.int32)
        for i, k in zip(hs, cl):
            k = int(k)
            if k and houses[i][1] >= 30 and (k not in house_of or houses[house_of[k]][1] < houses[i][1]):
                house_of[k] = i
        edges = {}
        for k in res_here:
            P = parcels[k]
            segs = []
            for ring in P['rings']:
                r = cv2.approxPolyDP(ring.astype(np.float32).reshape(-1, 1, 2), 0.3, True).reshape(-1, 2).astype(float)
                if len(r) < 3:
                    continue
                sign = 1 if ring_area(r) > 0 else -1
                for a in range(len(r)):
                    p0, p1 = r[a], r[(a + 1) % len(r)]
                    d = p1 - p0
                    L = math.hypot(*d)
                    if L < 0.6:
                        continue
                    u = d / L
                    n = np.array([u[1], -u[0]]) * sign  # outward
                    s = np.arange(STEP / 2, L, STEP)
                    xs, zs = p0[0] + u[0] * s, p0[1] + u[1] * s
                    nin = R.at(lab, xs - n[0], zs - n[1])
                    nout = R.at(lab, xs + n[0] * 1.0, zs + n[1] * 1.0, -1)
                    segs.append((p0, u, n, L, s, xs, zs, nin, nout))
            edges[k] = segs
            # the frontage: samples with no parcel past them, by the street they face
            fx, fz, fn, fr = [], [], [], []
            for p0, u, n, L, s, xs, zs, nin, nout in segs:
                m = (nout == 0) & (nin == k)
                if m.any():
                    fx.append(xs[m]); fz.append(zs[m]); fn.append(np.repeat(n[None], m.sum(), 0))
                    fr.append(R.at(name_img, xs[m] + n[0] * 3, zs[m] + n[1] * 3))
            hi = house_of.get(k)
            if not fx or hi is None:
                continue
            fx, fz, fn, fr = np.concatenate(fx), np.concatenate(fz), np.concatenate(fn), np.concatenate(fr)
            hc = houses[hi][2]
            groups = defaultdict(list)
            for j, ri in enumerate(fr):
                groups[int(ri)].append(j)
            named = [g for ri, g in groups.items() if ri and roads[ri - 1][0] == P['street'] and len(g) >= 4]
            if named:
                pick = max(named, key=len)
            else:
                pick = min((g for g in groups.values() if len(g) >= 4),
                           key=lambda g: np.hypot(fx[g] - hc[0], fz[g] - hc[1]).mean(), default=None)
            if pick is None:
                continue
            nv = fn[pick].mean(0)
            nl = np.hypot(*nv)
            if nl < 0.3:
                continue
            nv = nv / nl
            front[k] = (nv, float((houses[hi][0] @ nv).max()) + 0.3)

        def in_front(k, xs, zs):
            f = front.get(k)
            return (xs * f[0][0] + zs * f[0][1] > f[1]) if f else np.zeros(len(xs), bool)

        # the shared lines, cut into straight pieces
        for k in res_here:
            for p0, u, n, L, s, xs, zs, nin, nout in edges[k]:
                ok = (nin == k) & (nout > k)
                if not ok.any():
                    continue
                nb_ = np.where(ok, nout, 0)
                ok &= is_res[np.clip(nb_, 0, len(is_res) - 1)]
                ok &= R.at(blocked, xs, zs, 1) == 0
                fr = np.zeros(len(xs), bool)
                for other in np.unique(nb_[ok]):
                    m = nb_ == other
                    fr[m] = in_front(k, xs[m], zs[m]) | in_front(int(other), xs[m], zs[m])
                cls = np.where(ok, nb_ * 2 + fr, -1)
                a = 0
                while a < len(cls):
                    b = a
                    while b + 1 < len(cls) and cls[b + 1] == cls[a]:
                        b += 1
                    if cls[a] >= 0:
                        # (from the first clear sample to the last: a sample's half step either side could reach a mask)
                        s0, s1 = s[a], s[b]
                        mx, mz = p0 + u * (s0 + s1) / 2
                        if tx * SQ <= mx < (tx + 1) * SQ and tz * SQ <= mz < (tz + 1) * SQ:
                            other = int(cls[a] // 2)
                            if k in drafted_ids or other in drafted_ids:
                                pass
                            else:
                                q0 = p0 + u * s0
                                piece = {'a': k, 'b': other, 'front': bool(cls[a] % 2), 'x': q0[0], 'z': q0[1],
                                         'ux': u[0], 'uz': u[1], 'len': s1 - s0, 'mx': mx, 'mz': mz}
                                if G is not None and piece['len'] >= 2.0:
                                    piece['det'] = detect(G, q0[0], q0[1], u[0], u[1], s1 - s0) if piece['len'] >= MIN_SOLID else \
                                        {k_: v for k_, v in detect(G, q0[0], q0[1], u[0], u[1], s1 - s0).items() if k_ in ('covered', 'bins', 'canopy')}
                                else:
                                    piece['det'] = {'covered': 0, 'bins': 1, 'canopy': False}
                                if not piece['front'] and piece['det'].get('kind'):
                                    piece['det']['segs'] = clip_shifted(R, blocked, piece)
                                pieces.append(piece)
                                processed.add(k); processed.add(other)
                    a = b + 1

        # OpenStreetMap's, on the houses' parcels only and outside the parks, the airport and the schools
        for wi in boxes_hit(omin, omax, X0, Z0, X1, Z1):
            kind, g, h, ftype = osm_ways[wi]
            for a in range(len(g) - 1):
                p0, p1 = g[a], g[a + 1]
                L = math.hypot(*(p1 - p0))
                if L < 1:
                    continue
                u = (p1 - p0) / L
                s = np.arange(STEP / 2, L, STEP)
                xs, zs = p0[0] + u[0] * s, p0[1] + u[1] * s
                k_ = R.at(lab, xs, zs)
                ok = is_res[k_] & (R.at(blocked, xs, zs, 1) == 0) & (R.at(park, xs, zs, 1) == 0) & (R.at(ven, xs, zs, 1) == 0)
                ok &= ~np.isin(k_, list(drafted_ids))
                a0 = 0
                while a0 < len(ok):
                    b0 = a0
                    while b0 + 1 < len(ok) and ok[b0 + 1] == ok[a0]:
                        b0 += 1
                    if ok[a0] and (b0 - a0 + 1) * STEP >= 2:
                        q0, q1 = p0 + u * (s[a0] - STEP / 2), p0 + u * (s[b0] + STEP / 2)
                        mx, mz = (q0 + q1) / 2
                        if tx * SQ <= mx < (tx + 1) * SQ and tz * SQ <= mz < (tz + 1) * SQ:
                            osm_out.append({'kind': kind, 'x0': q0[0], 'z0': q0[1], 'x1': q1[0], 'z1': q1[1], 'h': h,
                                            'ftype': ftype, 'parcel': int(k_[(a0 + b0) // 2])})
                    a0 = b0 + 1
        if sn % 20 == 19:
            print(f'  {sn + 1}/{len(squares)} squares, {len(pieces)} pieces ({time.time() - t_start:.0f} s)', flush=True)

    if '--dump' in sys.argv:
        import pickle
        pickle.dump((pieces, osm_out, processed), open(sys.argv[sys.argv.index('--dump') + 1], 'wb'))
    finish(pieces, osm_out, processed, parcels, hood_of, t_start)


PRIVACY = [(0, 0.45), (1, 0.30), (2, 0.25)]  # cedar, pine, weathered silver
LOW_KINDS = [(3, 0.40), (4, 0.60)]           # picket, chain link
NAMES = ['cedar', 'pine', 'silver', 'picket', 'chain link', 'hedge']


def pick(weights, r):
    for k, w in weights:
        if r < w:
            return k
        r -= w
    return weights[-1][0]


def style_for(h, parcel):
    r = hash01(parcel, 7.7)
    return pick(PRIVACY, r) if h >= 1.55 else pick(LOW_KINDS, r)


def finish(pieces, osm_out, processed, parcels, hood_of, t_start):
    out = []  # (x0, z0, x1, z1, h, kind, width, seed, flags)
    best = {}  # a parcel's longest fence found: (length, h, kind)
    rear = [p for p in pieces if not p['front']]
    fronts = [p for p in pieces if p['front']]
    for p in rear:
        d = p['det']
        if d.get('kind') != 'fence' or not d.get('segs'):
            continue
        h = min(2.1, max(1.05, d['h']))
        kind = style_for(h, min(p['a'], p['b']))
        d['style'] = (h, kind)
        L = d['s1'] - d['s0']
        for k in (p['a'], p['b']):
            if k not in best or best[k][0] < L:
                best[k] = (L, h, kind)
    bridged = 0
    bridged_len = 0.0
    for p in pieces:
        d = p['det']
        if p['front']:
            continue
        if d.get('kind') == 'fence':
            if 'style' not in d:
                continue  # (all of it on a mask once moved onto its ridge)
            (h, kind), width, flags = d['style'], 0, 0
        elif d.get('kind') == 'hedge':
            h, kind, width, flags = min(2.4, max(1.0, d['h'])), 5, d['width'], 0
        elif d.get('canopy') and (p['a'] in best or p['b'] in best):
            L, h, kind = best.get(p['a']) or best[p['b']]
            width, flags = 0, 0x80
            d['kind'] = 'bridged'
            d['segs'] = [(p['x'], p['z'], p['x'] + p['ux'] * p['len'], p['z'] + p['uz'] * p['len'])]
            bridged += 1
            bridged_len += p['len']
        else:
            continue
        for x0, z0, x1, z1 in d['segs']:
            out.append((x0, z0, x1, z1, h, kind, width, flags))
            p['enclosed'] = p.get('enclosed', 0) + math.hypot(x1 - x0, z1 - z0)
    for o in osm_out:
        L = math.hypot(o['x1'] - o['x0'], o['z1'] - o['z0'])
        mx, mz = (o['x0'] + o['x1']) / 2, (o['z0'] + o['z1']) / 2
        # (one the LiDAR already found isn't drawn twice)
        if any(abs((mx - f[0]) * (f[3] - f[1]) - (mz - f[1]) * (f[2] - f[0])) / max(0.1, math.hypot(f[2] - f[0], f[3] - f[1])) < 1.5
               and min(f[0], f[2]) - 2 < mx < max(f[0], f[2]) + 2 and min(f[1], f[3]) - 2 < mz < max(f[1], f[3]) + 2 for f in out):
            continue
        if o['kind'] == 'hedge':
            out.append((o['x0'], o['z0'], o['x1'], o['z1'], min(2.4, max(1.0, o['h'])), 5, 1.0, 0x40))
        else:
            h = min(2.1, max(1.05, o['h']))
            kind = 4 if 'chain' in o['ftype'] else 3 if 'picket' in o['ftype'] else style_for(h, o['parcel'])
            out.append((o['x0'], o['z0'], o['x1'], o['z1'], h, kind, 0, 0x40))

    # cut into pieces of at most 40 m, each in the square its middle is in
    squares = defaultdict(list)
    for x0, z0, x1, z1, h, kind, width, flags in out:
        L = math.hypot(x1 - x0, z1 - z0)
        n = max(1, math.ceil(L / 40))
        for i in range(n):
            a, b = i / n, (i + 1) / n
            ax, az = x0 + (x1 - x0) * a, z0 + (z1 - z0) * a
            bx, bz = x0 + (x1 - x0) * b, z0 + (z1 - z0) * b
            key = (math.floor((ax + bx) / 2 / SQ), math.floor((az + bz) / 2 / SQ))
            squares[key].append((ax, az, bx, bz, h, kind, width, flags))
    blob = bytearray(b'YFN1' + struct.pack('<I', len(squares)))
    count = 0
    for (kx, kz) in sorted(squares):
        recs = squares[(kx, kz)]
        blob += struct.pack('<hhI', kx, kz, len(recs))
        for ax, az, bx, bz, h, kind, width, flags in recs:
            q = [int(round((v - o) * 100)) + 5000 for v, o in ((ax, kx * SQ), (az, kz * SQ), (bx, kx * SQ), (bz, kz * SQ))]
            assert all(0 <= v <= 65535 for v in q), (ax, az, bx, bz)
            seed = int(hash01(ax, az, bx) * 255)
            blob += struct.pack('<4H4B', *q, int(round(h * 10)), kind | flags, int(round(width * 10)), seed)
            count += 1
    data = gzip.compress(bytes(blob), 9, mtime=0)
    open(OUT, 'wb').write(data)

    # --- the log ---
    res_total = sum(1 for p in parcels if p and p['res'])
    rl = sum(p['len'] for p in rear)
    cov = [p for p in rear if p['det']['covered'] >= 0.5 * p['det']['bins']]
    cl = sum(p['len'] for p in cov)
    fences = [o for o in out if o[5] != 5]
    hedges = [o for o in out if o[5] == 5]
    length = lambda o: math.hypot(o[2] - o[0], o[3] - o[1])
    print(f'residential parcels: {res_total}, {len(processed)} with a shared rear or side line processed')
    print(f'lot lines: {len(rear)} rear and side pieces, {rl / 1000:.1f} km; {len(fronts)} front-yard pieces, '
          f'{sum(p["len"] for p in fronts) / 1000:.1f} km left out')
    print(f'LiDAR coverage: {cl / max(1, rl) * 100:.0f}% of the rear and side lines ({cl / 1000:.1f} km) have points over half their bins; '
          f'{sum(p["len"] for p in rear if p["det"].get("canopy")) / max(1, rl) * 100:.0f}% under canopy')
    hs = sorted(o[4] for o in fences if not o[7] & 0x80)
    print(f'fences: {len(fences)}, {sum(map(length, fences)) / 1000:.1f} km, median height {hs[len(hs) // 2] if hs else 0:.2f} m'
          f' ({hs[len(hs) // 2] / 0.3048 if hs else 0:.1f} ft); privacy median '
          f'{np.median([o[4] for o in fences if o[5] < 3]) if any(o[5] < 3 for o in fences) else 0:.2f} m')
    for k in range(6):
        sel = [o for o in out if o[5] == k]
        print(f'  {NAMES[k]}: {len(sel)}, {sum(map(length, sel)) / 1000:.2f} km')
    print(f'hedges: {len(hedges)}, {sum(map(length, hedges)) / 1000:.1f} km, median height '
          f'{np.median([o[4] for o in hedges]) if hedges else 0:.2f} m, median width {np.median([o[6] for o in hedges]) if hedges else 0:.2f} m')
    print(f'bridged under canopy: {bridged}, {bridged_len / 1000:.2f} km; from OpenStreetMap: {sum(1 for o in out if o[7] & 0x40)}')
    long_rear = [p for p in rear if p['len'] >= MIN_SOLID and p['det']['covered'] >= 0.5 * p['det']['bins']]
    long_front = [p for p in fronts if p['len'] >= MIN_SOLID and p['det']['covered'] >= 0.5 * p['det']['bins']]
    rate = lambda ps: sum(1 for p in ps if p['det'].get('kind') in ('fence', 'hedge')) / max(1, len(ps)) * 100
    print(f'front-yard control: {rate(long_front):.1f}% of {len(long_front)} covered front-yard pieces would have been read as a '
          f'fence or hedge, against {rate(long_rear):.1f}% of {len(long_rear)} rear and side pieces')
    by = defaultdict(lambda: [0.0, 0.0, 0.0, 0.0])
    names = hood_of(np.array([p['mx'] for p in rear]), np.array([p['mz'] for p in rear]))
    for p, hname in zip(rear, names):
        if not hname:
            continue
        c = by[hname]
        c[0] += p['len']
        c[1] += p.get('enclosed', 0)
        if p['det']['covered'] >= 0.5 * p['det']['bins']:
            c[2] += p['len']; c[3] += p.get('enclosed', 0)
    print('enclosed share of rear and side lines (of all; of those the LiDAR covers):')
    for name in ['Burns Park', 'Old West Side', 'Water Hill', 'Ann Arbor Hills'] + sorted(n for n in by if n not in
                                                                                        ('Burns Park', 'Old West Side', 'Water Hill', 'Ann Arbor Hills')):
        c = by.get(name)
        if c and c[0] > 500:
            print(f'  {name}: {c[1] / c[0] * 100:.0f}%; {c[3] / max(1, c[2]) * 100:.0f}% ({c[0] / 1000:.1f} km of line)')
    print(f'wrote {OUT}: {count} pieces in {len(squares)} squares, {len(data) / 1024:.0f} KB ({time.time() - t_start:.0f} s)')


if __name__ == '__main__':
    main()
