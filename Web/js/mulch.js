// Scatter shards of bark over pebbly soil. The blade texture's red
// channel is grass. Reuse green and blue for chip tone and fresh edges
// at no extra sampling cost. The tile spans about 1.55 m on a lawn.
export function paintMulch(ctx, size, random) {
  const image = ctx.getImageData(0, 0, size, size);
  const dst = image.data, mask = size - 1;
  for (let k = 0; k < dst.length; k += 4) {
    dst[k + 1] = 28 + random() ** 3 * 103;
    dst[k + 2] = random() ** 5 * 99;
  }
  for (let n = 0; n < 3600; n++) {
    const x = Math.floor(random() * size), y = Math.floor(random() * size);
    const a = random() * Math.PI * 2, cs = Math.cos(a), sn = Math.sin(a);
    const span = 3.5 + 10.5 * random(), width = 1.1 + 3.1 * random();
    const dx = Math.ceil(Math.abs(cs) * span + Math.abs(sn) * width + 1);
    const dy = Math.ceil(Math.abs(sn) * span + Math.abs(cs) * width + 1);
    const value = 42 + random() * 143, exposed = random() * 148;
    const taper = random() - 0.5;
    for (let j = -dy; j <= dy; j++) for (let i = -dx; i <= dx; i++) {
      const t = (i * cs + j * sn) / span;
      const side = (j * cs - i * sn) / width;
      const edge = Math.max(Math.abs(t + 0.17 * side), Math.abs(side) + 0.28 * Math.abs(t) + taper * t);
      if (edge > 1.13) continue;
      const k = ((((y + j) & mask) * size) + ((x + i) & mask)) * 4;
      const split = Math.abs(t) > 0.8 || side > 0.63;
      dst[k + 1] = edge > 0.95 ? 21 : value * (1 + 0.24 * side) + (random() - 0.5) * 44;
      dst[k + 2] = edge > 0.95 ? 0 : split ? exposed + 72 : exposed * 0.25;
    }
  }
  ctx.putImageData(image, 0, 0);
}
