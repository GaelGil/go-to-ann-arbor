# The map's packed number files (Web/js/packed-data.js, Assets/Tools/pack-map-data.mjs) read back in the plain formats
# the builders write and read: plain(path) gives a file's bytes, unzipped, as ELV2, GRD1, RIV1, WDS1 or YRD1, whichever
# the file is. pack() packs them again for the game once a builder has written them.
import gzip, os, struct, subprocess


def _grid(b, at, cols, rows):
    import numpy as np
    # each value less the plane through the three behind it, zigzagged, as low then high byte planes: summed back up
    # down the columns and along the rows
    n = cols * rows
    u = np.frombuffer(b, np.uint8, n, at).astype(np.int64) | (np.frombuffer(b, np.uint8, n, at + n).astype(np.int64) << 8)
    r = (u >> 1) ^ -(u & 1)
    return np.cumsum(np.cumsum(r.reshape(rows, cols), axis=0), axis=1)


def _points(b, at, count):
    import numpy as np
    u = sum(np.frombuffer(b, np.uint8, count, at + k * count).astype(np.int64) << (8 * k) for k in range(4))
    r = (u >> 1) ^ -(u & 1)
    out = np.empty(count, np.int64)
    out[0::2] = np.cumsum(r[0::2])
    out[1::2] = np.cumsum(r[1::2])
    return (out / 100).astype('<f4')


def plain(path):
    b = gzip.open(path).read()
    magic = b[:4]
    if magic == b'ELV3':
        cols, rows = (int(v) for v in struct.unpack('<2f', b[16:24]))
        return b'ELV2' + b[4:28] + _grid(b, 28, cols, rows).astype('<u2').tobytes()
    if magic == b'GRD2':
        size = int(struct.unpack('<f', b[16:20])[0])
        run = _grid(b, 20, size, size).ravel()
        return b'GRD1' + b[4:20] + np.diff(run, prepend=0).astype('<i2').tobytes()
    if magic == b'RIV2':
        dcols, drows = (int(v) for v in struct.unpack('<2f', b[16:24]))
        lcols, lrows = (int(v) for v in struct.unpack('<2f', b[36:44]))
        n = dcols * drows
        at = 44 + n + n % 2
        return b'RIV1' + b[4:at] + _grid(b, at, lcols, lrows).astype('<i2').tobytes()
    if magic == b'WDS2':
        n = struct.unpack('<I', b[4:8])[0]
        return b'WDS1' + b[4:8] + _points(b, 8, n * 2).tobytes() + b[8 + n * 8:8 + n * 9]
    if magic == b'YRD2':
        n, rings = struct.unpack('<2I', b[4:12])
        at = 16 + n * 12 + rings * 4
        points = 2 * sum(struct.unpack(f'<{rings}I', b[16 + n * 12:at]))
        return b'YRD1' + b[4:at] + _points(b, at, points).tobytes()
    return b


def pack():
    subprocess.run(['node', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'pack-map-data.mjs')], check=True)
