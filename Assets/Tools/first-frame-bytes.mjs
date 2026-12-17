#!/usr/bin/env node
// How much the page fetches before its first frame, counted from its own resource timings.
//
//   lamp look Web --reopen --wait 240
//   lamp eval Web "$(node Assets/Tools/first-frame-bytes.mjs --script)" --out measure/timings.json
//   node Assets/Tools/first-frame-bytes.mjs Web/measure/timings.json
//
// The page marks 'first-frame' (main.js) when it draws the city for the first time. Every resource that started before
// that mark counts. Each is sized as the file host would send it: a text file (code, JSON, CSS) by its gzip size, a file
// that's already compressed (.gz, .jpg, .png, .webp, .wasm, .bin) by its size on disk. With --all, what came after the
// first frame is listed too.
import { readFileSync, statSync, existsSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const WEB = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'Web');
const args = process.argv.slice(2);
if (args.includes('--script')) {
  console.log("const m = performance.getEntriesByName('first-frame')[0]; return JSON.stringify({ first: m ? m.startTime : null, entries: performance.getEntriesByType('resource').map((e) => [e.name, Math.round(e.startTime), Math.round(e.responseEnd)]) });");
  process.exit(0);
}
const file = args.find((a) => !a.startsWith('--'));
if (!file) { console.error('usage: first-frame-bytes.mjs <timings.json> [--all]'); process.exit(2); }
let data = JSON.parse(readFileSync(file, 'utf8'));
if (typeof data === 'string') data = JSON.parse(data);
const { first, entries } = data;
if (first == null) console.warn('no first-frame mark: counting everything');

const TEXT = new Set(['.js', '.mjs', '.json', '.css', '.html', '.svg', '.txt', '.glsl', '.wgsl']);
const sizes = new Map();
function sizeOf(path) {
  if (sizes.has(path)) return sizes.get(path);
  let s = null;
  if (existsSync(path) && statSync(path).isFile()) {
    const ext = extname(path).toLowerCase();
    s = TEXT.has(ext) ? gzipSync(readFileSync(path), { level: 9 }).length : statSync(path).size;
  }
  sizes.set(path, s);
  return s;
}
function kindOf(rel) {
  if (rel.startsWith('three')) return 'three.js';
  if (/\.(jpe?g|png|webp|ktx2|avif)$/i.test(rel)) return 'images';
  if (rel.startsWith('data/') || /\.(bin\.gz|json)$/.test(rel) || /geodata/.test(rel)) return 'map data';
  if (/\.(m?js)$/.test(rel)) return 'code';
  return 'other';
}

const before = new Map(), after = new Map(), seen = new Set();
let missing = 0;
for (const [url, start] of entries) {
  let rel;
  try { rel = decodeURIComponent(new URL(url).pathname).replace(/^\/+/, ''); } catch { continue; }
  // a page served from a folder of its own: find the file by trimming leading folders until one exists
  let parts = rel.split('/'), path = null;
  while (parts.length) {
    const p = join(WEB, ...parts);
    if (existsSync(p) && statSync(p).isFile()) { path = p; rel = parts.join('/'); break; }
    parts = parts.slice(1);
  }
  if (!path || seen.has(rel)) { if (!path && !/^(data:|blob:)/.test(url)) missing++; continue; }
  seen.add(rel);
  const bytes = sizeOf(path) || 0;
  (first == null || start < first ? before : after).set(rel, bytes);
}

const mb = (n) => (n / 1e6).toFixed(2) + ' MB';
function report(title, set) {
  const byKind = new Map();
  let total = 0;
  for (const [rel, bytes] of set) { total += bytes; const k = kindOf(rel); byKind.set(k, (byKind.get(k) || 0) + bytes); }
  console.log(`${title}: ${set.size} files, ${mb(total)}`);
  for (const [k, v] of [...byKind].sort((a, b) => b[1] - a[1])) console.log(`  ${k.padEnd(9)} ${mb(v)}`);
  console.log('  largest:');
  for (const [rel, bytes] of [...set].sort((a, b) => b[1] - a[1]).slice(0, 15)) console.log(`    ${mb(bytes).padStart(8)}  ${rel}`);
}
report('before the first frame', before);
if (args.includes('--all')) report('after it', after);
if (missing) console.log(`(${missing} fetched URLs had no file in Web/)`);
