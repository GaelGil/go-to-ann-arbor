#!/usr/bin/env node
// Packs the map's big number files the way Web/js/packed-data.js reads them, in place, so they download in about half
// the bytes: every number is kept to the last bit (each file is read back and checked before it's written).
//
//   node Assets/Tools/pack-map-data.mjs
//
// Run it after build-ground.py, build-annarbor.py or split-geodata.py writes one of these again: they write the plain
// formats (ELV2, GRD1, RIV1, WDS1, YRD1), which the game still reads, only more slowly over a slow connection.
//   data/elevation.bin.gz  ELV2 -> ELV3  the 10 m heights as a packed grid
//   data/ground.bin.gz     GRD1 -> GRD2  the city's 6 m ground as a packed grid (of the heights, not their steps)
//   data/river.bin.gz      RIV1 -> RIV2  the water's level as a packed grid (the dig as it was)
//   data/woods.bin.gz      WDS1 -> WDS2  the trees' places as packed points
//   data/yards/*.bin.gz    YRD1 -> YRD2  the rings' points as packed points
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { packGrid, unpackGrid, packPoints, unpackPoints, magicOf } from '../../Web/js/packed-data.js';

const DATA = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'Web', 'data');
const ab = (buf) => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length);
const join8 = (...parts) => {
  const out = new Uint8Array(parts.reduce((s, p) => s + p.byteLength, 0));
  let at = 0;
  for (const p of parts) { out.set(new Uint8Array(p.buffer ?? p, p.byteOffset ?? 0, p.byteLength), at); at += p.byteLength; }
  return out;
};
// (=== rather than Object.is: three of the woods' trees stood at x -0, which comes back 0, the same place)
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const check = (ok, what) => { if (!ok) throw new Error(`${what}: read back differently`); };

function elevation(bytes) {
  const [, , , c, r] = new Float32Array(bytes, 4, 6), cols = Math.round(c), rows = Math.round(r);
  const cm = new Uint16Array(bytes.slice(28, 28 + cols * rows * 2));
  const planes = packGrid(Int32Array.from(cm), cols, rows);
  const out = join8(new TextEncoder().encode('ELV3'), new Uint8Array(bytes, 4, 24), planes);
  check(same(Uint16Array.from(unpackGrid(out.buffer, 28, cols, rows)), cm), 'elevation');
  return out;
}

function ground(bytes) {
  const [, , , n] = new Float32Array(bytes, 4, 4), size = Math.round(n);
  const delta = new Int16Array(bytes.slice(20, 20 + size * size * 2)), run = new Int32Array(size * size);
  for (let i = 0, s = 0; i < run.length; i++) { s += delta[i]; run[i] = s; }
  const out = join8(new TextEncoder().encode('GRD2'), new Uint8Array(bytes, 4, 16), packGrid(run, size, size));
  check(same(unpackGrid(out.buffer, 20, size, size), run), 'ground');
  return out;
}

function river(bytes) {
  const [, , , dc, dr, , , , lc, lr] = new Float32Array(bytes, 4, 10);
  const n = Math.round(dc) * Math.round(dr), lcols = Math.round(lc), lrows = Math.round(lr), at = 44 + n + (n % 2);
  const level = new Int16Array(bytes.slice(at, at + lcols * lrows * 2));
  const out = join8(new TextEncoder().encode('RIV2'), new Uint8Array(bytes, 4, at - 4), packGrid(Int32Array.from(level), lcols, lrows));
  check(same(Int16Array.from(unpackGrid(out.buffer, at, lcols, lrows)), level), 'river');
  return out;
}

function woods(bytes) {
  const n = new Uint32Array(bytes, 4, 1)[0], xz = new Float32Array(bytes.slice(8, 8 + n * 8)), kinds = new Uint8Array(bytes, 8 + n * 8, n);
  const out = join8(new TextEncoder().encode('WDS2'), new Uint8Array(bytes, 4, 4), packPoints(xz), kinds);
  check(same(unpackPoints(out.buffer, 8, n * 2), xz), 'woods');
  return out;
}

function yards(bytes, name) {
  const [n, rings] = new Uint32Array(bytes, 4, 2), head = 16 + n * 12 + rings * 4;
  const coords = new Float32Array(bytes.slice(head));
  let points = 0;
  for (const l of new Uint32Array(bytes.slice(16 + n * 12, head))) points += l * 2;
  if (points !== coords.length) throw new Error(`${name}: ${coords.length} numbers for ${points} points`);
  const out = join8(new TextEncoder().encode('YRD2'), new Uint8Array(bytes, 4, head - 4), packPoints(coords));
  check(same(unpackPoints(out.buffer, head, points), coords), name);
  return out;
}

const KINDS = { ELV2: elevation, GRD1: ground, RIV1: river, WDS1: woods, YRD1: yards };
let before = 0, after = 0, packed = 0;
const files = ['elevation.bin.gz', 'ground.bin.gz', 'river.bin.gz', 'woods.bin.gz',
  ...readdirSync(join(DATA, 'yards')).filter((f) => f.endsWith('.bin.gz')).map((f) => `yards/${f}`)];
for (const name of files) {
  const path = join(DATA, name), raw = readFileSync(path), bytes = ab(gunzipSync(raw)), pack = KINDS[magicOf(bytes)];
  if (!pack) continue;
  const out = gzipSync(pack(bytes, name), { level: 9 });
  before += raw.length; after += out.length; packed++;
  writeFileSync(path, out);
  if (!name.startsWith('yards/')) console.log(`${name}: ${(raw.length / 1e6).toFixed(2)} MB -> ${(out.length / 1e6).toFixed(2)} MB`);
}
console.log(packed ? `${packed} files packed: ${(before / 1e6).toFixed(2)} MB -> ${(after / 1e6).toFixed(2)} MB` : 'every file was packed already');
