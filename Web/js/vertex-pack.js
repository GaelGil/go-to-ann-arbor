// Cold vertex buffers, in memory only. Use LZ4-style tokens (the high nibble
// counts literals, the low nibble the match length minus four). The final
// token has only literals. No frame, dictionary or external input. One work
// area for the entire city avoids allocating a compressor per attribute.
const word = (v, i) => v[i] | v[i + 1] << 8 | v[i + 2] << 16 | v[i + 3] << 24;
export function createVertexPacker() {
  const hash = new Int32Array(65536);
  let scratch = new Uint8Array(0), delta = new Uint8Array(0);
  return (view, index) => {
    const n = view.byteLength;
    let src = new Uint8Array(view.buffer, view.byteOffset, n);
    // Successive triangle indices usually differ by only a few places.
    if (index) {
      if (delta.length < n) delta = new Uint8Array(n * 2);
      const steps = new view.constructor(delta.buffer, 0, view.length);
      let prev = 0;
      for (let i = 0; i < view.length; i++) {
        steps[i] = view[i] - prev;
        prev = view[i];
      }
      src = delta.subarray(0, n);
    }
    // Beyond 85% we'll keep the original. Leave room for a final run.
    if (scratch.length < n + Math.ceil(n / 255) + 16) scratch = new Uint8Array(2 * n + 16);
    const dst = scratch;
    let start = 0, p = 0;
    hash.fill(-1);
    function extra(len) {
      for (; len >= 255; len -= 255) dst[p++] = 255;
      dst[p++] = len;
    }
    function emit(end, length) {
      const bytes = end - start;
      dst[p++] = Math.min(bytes, 15) << 4 | Math.min(length, 15);
      if (bytes >= 15) extra(bytes - 15);
      for (let i = start; i < end; i++) dst[p++] = src[i];
    }
    for (let i = 0; i + 4 <= n;) {
      const w = word(src, i), k = Math.imul(w, 0x9e3779b1) >>> 16;
      const prev = hash[k];
      hash[k] = i;
      if (prev < 0 || i - prev > 65535 || word(src, prev) !== w) { i++; continue; }
      let end = i + 4;
      while (end < n && src[end] === src[prev + end - i]) end++;
      const length = end - i - 4;
      emit(i, length);
      dst[p++] = i - prev;
      dst[p++] = (i - prev) >> 8;
      if (length >= 15) extra(length - 15);
      if (p > n * .85) return null;
      i = start = end;
    }
    emit(n, 0);
    return p <= n * .85 ? dst.slice(0, p) : null;
  };
}

export function unpackVertices(src, view, index) {
  const dst = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  let p = 0, i = 0;
  function length(n) {
    if (n === 15) {
      let v;
      do { v = src[p++]; n += v; } while (v === 255);
    }
    return n;
  }
  while (p < src.length) {
    const token = src[p++];
    const end = i + length(token >> 4);
    while (i < end) dst[i++] = src[p++];
    if (p === src.length) break;
    const back = src[p++] | src[p++] << 8;
    const stop = i + 4 + length(token & 15);
    // A match can continue over bytes it has just written.
    while (i < stop) { dst[i] = dst[i - back]; i++; }
  }
  if (index) for (let j = 1; j < view.length; j++) view[j] += view[j - 1];
}

// A streamed ground tile the browser couldn't store. Keep the packed
// source for repeat visits. A cut already in progress can still be using
// the original arrays, so never change an attribute in place.
export function packGroundTile({ count, attrs }, pack) {
  return { count, packed: true, attrs: attrs.map(a => {
    const src = a.array;
    const bytes = src.byteLength >= 1024 && pack(src, false);
    return bytes ? { ...a, array: bytes, Type: src.constructor } : a;
  }) };
}

export function readGroundTile({ count, attrs }) {
  return { count, attrs: attrs.map(a => {
    if (!a.Type) return a;
    // Only plain attribute data may go to the cutting worker.
    const { Type, array, ...attr } = a;
    attr.array = new Type(count * a.itemSize);
    unpackVertices(array, attr.array, false);
    return attr;
  }) };
}
