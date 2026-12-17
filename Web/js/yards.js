// js/yards.js
// The city's heaviest map layers, kept out of city-geodata.js in compact files (Assets/Tools/split-geodata.py) so the
// page never parses the whole city as one script: the driveways, walks and lawns in 500 m squares (data/yards/), read
// only as the player comes near when the city streams (device-tier.js), and the trees of the woods and the curb cuts,
// small enough to read whole (data/woods.bin.gz, data/curb-cuts.bin.gz). loadYardData() reads the small ones and the
// squares' index once, before the city is built; the whole city's yards are read at once only where it's built whole.
import { asset } from './city-asset.js';
import { ACCESS_CUTS, ACCESS_VERSION } from './airport-district-data.js';
import { unpackPoints, magicOf } from './packed-data.js';

const SQUARE = 500;
// Houses, ground layers and grass ask for the same tiles, often before
// the first request has finished. Share the read and decompression, but
// let each caller build its own rings. Keep at most one starting area.
const squareData = new Map();
const RECENT_SQUARES = 64;
const files = { index: null, woods: null, cuts: null };

async function unzipped(url) {
  const packed = await asset(url);
  if (!packed) throw new Error(`${url} not found`);
  // a server that sends .gz as Content-Encoding: gzip hands over bytes the browser has already inflated
  const head = new Uint8Array(packed, 0, 2);
  return head[0] === 0x1f && head[1] === 0x8b
    ? await new Response(new Response(packed).body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
    : packed;
}

// The squares' index, the woods' trees and the curb cuts
export async function loadYardData() {
  const [index, woods, cuts] = await Promise.all([
    asset('data/yards/index.json').then((b) => JSON.parse(new TextDecoder().decode(b))),
    unzipped('data/woods.bin.gz'), unzipped('data/curb-cuts.bin.gz')
  ]);
  squareData.clear();
  files.index = index;
  // WDS1: n, then x, z of each tree, then each one's kind (0 woods, 1 parks and cemeteries, 2 yards); WDS2 the same with
  // the places packed (js/packed-data.js, the same size)
  const n = new Uint32Array(woods, 4, 1)[0], kinds = new Uint8Array(woods, 8 + n * 8, n);
  const xz = magicOf(woods) === 'WDS2' ? unpackPoints(woods, 8, n * 2) : new Float32Array(woods, 8, n * 2);
  const trees = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { trees[i * 3] = xz[i * 2]; trees[i * 3 + 1] = xz[i * 2 + 1]; trees[i * 3 + 2] = kinds[i]; }
  files.woods = trees;
  // CUT1: n, then x, z, the way to the street (x, z) and the width of each
  const count = new Uint32Array(cuts, 4, 1)[0] * 5;
  files.cuts = new Float32Array(count + ACCESS_CUTS.length);
  files.cuts.set(new Float32Array(cuts, 8, count));
  files.cuts.set(ACCESS_CUTS, count);
  return files;
}

// [x, z, kind, ...] of every tree of the woods, parks and yards
export const woodsTrees = () => files.woods || new Float32Array(0);
// [x, z, ux, uz, width, ...] of every curb cut
export const curbCuts = () => files.cuts || new Float32Array(0);
// The squares' keys (x * 100000 + z in squares, as terrain.js's streamed tiles) and the fingerprint of their contents
export const yardSquares = () => Object.keys(files.index?.tiles || {}).map((k) => {
  const [x, z] = k.split(',').map(Number);
  return x * 100000 + z;
});
// (the red garage's drive at Oakland and Arbor, its walk and its apron are set right in the data: build-annarbor.py)
export const yardsVersion = () => files.index ? files.index.version + '.' + ACCESS_VERSION : '';
export const squareBounds = (key) => {
  const x = Math.round(key / 100000), z = key - x * 100000;
  return { x0: x * SQUARE, z0: z * SQUARE, x1: (x + 1) * SQUARE, z1: (z + 1) * SQUARE };
};

// One square's yards (YRD1): [{ id, kind, rings }], every ring a flat [x, z, ...] Float32Array, in the city's order
async function readSquare(key) {
  const x = Math.round(key / 100000), z = key - x * 100000;
  // Grass at the edge of town can ask for a tile outside the survey.
  if (files.index && !Object.hasOwn(files.index.tiles, `${x},${z}`)) return [];
  let read = squareData.get(key);
  if (read) squareData.delete(key);
  else {
    read = unzipped(`data/yards/${x}_${z}.bin.gz`).catch(error => {
      if (squareData.get(key) === read) squareData.delete(key);
      throw error;
    });
    if (squareData.size >= RECENT_SQUARES) squareData.delete(squareData.keys().next().value);
  }
  squareData.set(key, read);
  const buf = await read;
  const [n, rings] = new Uint32Array(buf, 4, 3);
  const ids = new Uint32Array(buf, 16, n), kinds = new Uint32Array(buf, 16 + n * 4, n), ringsOf = new Uint32Array(buf, 16 + n * 8, n);
  const lens = new Uint32Array(buf, 16 + n * 12, rings), at = 16 + n * 12 + rings * 4;
  // (YRD2: the points packed, js/packed-data.js)
  let points = 0;
  if (magicOf(buf) === 'YRD2') for (const l of lens) points += l * 2;
  const coords = points ? unpackPoints(buf, at, points) : new Float32Array(buf, at);
  const out = [];
  for (let i = 0, r = 0, at = 0; i < n; i++) {
    const list = [];
    for (let k = 0; k < ringsOf[i]; k++, r++) { list.push(coords.subarray(at, at + lens[r] * 2)); at += lens[r] * 2; }
    out.push({ id: ids[i], kind: kinds[i], rings: list });
  }
  return out;
}

// A paved piece's rings; one cut from a bigger paving where the street ran through it (kinds 2 to 5) carries the look
// the whole piece had as `look` (2 blacktop, 3 concrete, 4 pavers, 5 the Diag's stone), for city-grid.js to keep
const paving = (p) => {
  if (p.kind > 1) p.rings.look = p.kind;
  return p.rings;
};

// The lawns and the driveways of one square, as city-geodata.js had them (lists of rings), with the curb cuts near it
export async function squareYards(key) {
  const polys = await readSquare(key);
  const b = squareBounds(key), C = curbCuts(), cuts = [];
  // (a cut's ramp is a few metres across: those just outside the square may have a triangle whose middle is in it)
  for (let i = 0; i < C.length; i += 5) {
    if (C[i] > b.x0 - 10 && C[i] < b.x1 + 10 && C[i + 1] > b.z0 - 10 && C[i + 1] < b.z1 + 10) for (let k = 0; k < 5; k++) cuts.push(C[i + k]);
  }
  return { lawns: polys.filter((p) => p.kind === 1).map((p) => p.rings), driveways: polys.filter((p) => p.kind !== 1).map(paving), cuts };
}

// Every square's yards at once, each polygon once, for a city built whole
export async function allYards() {
  const seen = new Map();
  const squares = await Promise.all(yardSquares().map(readSquare));
  for (const list of squares) for (const p of list) if (!seen.has(p.id)) seen.set(p.id, p);
  const polys = [...seen.values()].sort((a, b) => a.id - b.id);
  return { lawns: polys.filter((p) => p.kind === 1).map((p) => p.rings), driveways: polys.filter((p) => p.kind !== 1).map(paving), cuts: curbCuts() };
}

// Whether (x, z) is within `r` of a curb cut (a driveway's or an alley's mouth)
export function curbCutTest() {
  const cutGrid = new Map();
  const C = curbCuts();
  for (let i = 0; i < C.length; i += 5) {
    const k = `${Math.floor(C[i] / 20)},${Math.floor(C[i + 1] / 20)}`;
    if (!cutGrid.has(k)) cutGrid.set(k, []);
    cutGrid.get(k).push(C[i], C[i + 1]);
  }
  return (x, z, r = 4.5) => {
    const gx = Math.floor(x / 20), gz = Math.floor(z / 20);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const c = cutGrid.get(`${gx + i},${gz + j}`);
      if (c) for (let k = 0; k < c.length; k += 2) if (Math.hypot(c[k] - x, c[k + 1] - z) < r) return true;
    }
    return false;
  };
}
