// A short history of planted feet, independent of frame rate. Bake the
// impressions in world space so a step can span several paving triangles
// or cross a grass edge. R is pressure, G is the displaced rim, and B
// records the extra force of a landing. Mirror the inner arch for each shoe.
export const STRIDE_MAP = 768;
export const SPAN = 9.6; // 80 texels per metre, including across patch moves
const SCALE = STRIDE_MAP / SPAN;
const LIFE = 78;
const MAX = 192;
const clamp = x => Math.min(1, Math.max(0, x));

function impress(data, channel, cx, cz, step, age) {
  const { x, z, sn, cs, s, side } = step;
  const u = (x - cx) * SCALE + STRIDE_MAP / 2 - .5;
  const v = (z - cz) * SCALE + STRIDE_MAP / 2 - .5;
  const size = SCALE * s, r = (step.paw ? .112 : .245) * size;
  if (u < -r || v < -r || u >= STRIDE_MAP + r || v >= STRIDE_MAP + r) return;
  const x0 = Math.max(0, Math.ceil(u - r)), x1 = Math.min(STRIDE_MAP - 1, u + r);
  const z0 = Math.max(0, Math.ceil(v - r)), z1 = Math.min(STRIDE_MAP - 1, v + r);
  const force = Math.round(255 * clamp((LIFE - age) / 34));
  // A hard landing compresses more powder and pushes up a wider lip.
  const lip = 68 - 17 * step.impact;
  for (let j = z0; j <= z1; j++) for (let i = x0; i <= x1; i++) {
    const dx = (i - u) / size, dz = (j - v) / size;
    const b = sn * dx + cs * dz;
    if (b < -.116 || b > .239) continue;
    const a = (cs * dx - sn * dz) * side;
    if (Math.abs(a) > .087) continue;

    if (step.paw) {
      // Four toes set in an arc around the broader metacarpal pad.
      const ax = Math.abs(a);
      const d = Math.min(Math.hypot(ax * .78, b - .008) - .022,
        Math.hypot(ax - .013, (b - .064) * .78) - .013,
        Math.hypot(ax - .035, (b - .044) * .83) - .011);
      if (d < .017) {
        const k = (j * STRIDE_MAP + i) * 4 + channel;
        data[k] = Math.max(data[k], Math.round(clamp(.43 - d * 59) * force));
        data[k + 1] = Math.max(data[k + 1], Math.round(clamp(1 - Math.abs(d - .008) * 88) * .73 * force));
      }
      continue;
    }
    // Rounded heel and toe, narrow arch and the herringbone lugs of
    // the sole. Keep an imprint even where a groove cuts into a lug.
    const arch = clamp(1 - Math.abs(b - .033) * 21);
    const ax = Math.abs(a - arch * .012 + clamp((b - .108) * 9) * .007);
    const radius = .042 + clamp((b + .016) * 8) * .013 - .011 * arch;
    const end = Math.max(0, b - .156, -.044 - b);
    const d = Math.sqrt(ax * ax + end * end) - radius;
    if (d >= .024) continue;
    const k = (j * STRIDE_MAP + i) * 4 + channel;
    const tread = .84 + .16 * Math.cos(139 * (b + ax * .54));
    const load = clamp(.49 - d * 52) * (1 - .49 * arch) * tread;
    const rim = clamp(1 - Math.abs(d - .009) * lip);
    data[k] = Math.max(data[k], Math.round(load * force));
    if (step.impact) data[k + 2] = Math.max(data[k + 2], Math.round(load * force * step.impact));
    data[k + 1] = Math.max(data[k + 1], Math.round(rim * force));
  }
}

export function soleField() {
  const planted = new WeakMap(), steps = [];
  let next = 0, time = 0, tick = 0, paintedAt = -1;
  return {
    add(foot, scale, impact = 0) {
      if (foot.swing || (!impact && foot.contact < .3)) return false;
      const { px: x, pz: z, yaw, side } = foot;
      let prev = planted.get(foot);
      if (!prev) planted.set(foot, (prev = {}));
      // A jump in place can land directly in the takeoff tracks.
      if (!impact && (x - prev.x) ** 2 + (z - prev.z) ** 2 < .045 ** 2) return false;
      prev.x = x; prev.z = z;
      const mark = steps[next] ??= {};
      mark.x = x; mark.z = z; mark.sn = Math.sin(yaw); mark.cs = Math.cos(yaw);
      mark.s = scale; mark.side = side; mark.at = time; mark.paw = foot.paw;
      mark.impact = impact;
      next = (next + 1) % MAX;
      return true;
    },
    // The marks only need to be redrawn when a new one lands, the
    // patch moves or the oldest ones start filling back in.
    advance(now) {
      const fade = Math.floor(now * 2);
      const changed = fade !== tick && steps.some(s => now - s.at > LIFE - 34 && paintedAt - s.at < LIFE);
      time = now;
      tick = fade;
      return changed;
    },
    near(eye) {
      const r = SPAN * .5 + 1;
      for (const s of steps) {
        if (time - s.at < LIFE && Math.abs(s.x - eye.x) < r && Math.abs(s.z - eye.z) < r) return true;
      }
      return false;
    },
    paint(data, channel, x, z) {
      paintedAt = time;
      for (const foot of steps) {
        const age = time - foot.at;
        if (age >= 0 && age < LIFE) impress(data, channel, x, z, foot, age);
      }
    }
  };
}
