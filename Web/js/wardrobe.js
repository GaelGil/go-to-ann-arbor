// One shared filtered tile for the skinned characters. All the material
// coordinates move with the bind pose, including on a bike or in a kayak.
import { abs, color, float, fract, length, max, min, mix, sin, smoothstep, step, texture, vec2, vec3 } from 'three/tsl';
import { surfaceGrain, surfaceTile } from './surface-tile.js';

let tile;
function fibers() {
  if (tile) return tile;
  const n = 256, data = new Uint8ClampedArray(n * n * 4);
  const { rand, noise } = surfaceGrain(34833);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const x = i / n, y = j / n;
      const p = (i + j * n) * 4;
      const wave = x + noise(x, y, 4, 2) * .14 + noise(x, y, 16, 4) * .009;
      const tuft = noise(wave, y, 16, 2), lock = noise(wave, y, 32, 4);
      const strand = noise(wave, y, 128, 4), gloss = noise(wave, y, 64, 2);
      data[p] = 35 + tuft * 55 + lock * 49 + strand * 107 + (rand() - .5) * 27;
      data[p + 1] = tuft * 119 + lock * 81 + gloss * 40 + strand * 15;
      // A coarse bias weave and the less directional flecks of wool.
      const twill = (i + j) & 3;
      data[p + 2] = 87 + twill * 15 + (rand() - .5) * 51 + noise(x, y, 32) * 37;
      data[p + 3] = noise(x, y, 8) * 73 + noise(x, y, 32) * 57 + noise(x, y, 128) * 79 + rand() * 46;
    }
  }
  tile = surfaceTile('Strands and woven cloth', new Uint8Array(data.buffer), n);
  return tile;
}

// q.xy runs around the scalp and down each meridian, continuing down
// the longer locks. Taper the lift and value at the crown and roots.
export function hairSurface(q, tint, skin, style, long, dx, dy, height, gray = null) {
  const curl = sin(q.y.mul(6).add(style.y.mul(6))).mul(style.x).mul(.046);
  const flow = q.y.mul(.45).add(curl).mul(long.oneMinus());
  const scale = vec2(3, mix(.9, 1.75, long));
  let st = q.xy.mul(scale).add(vec2(style.y.add(flow), style.x));
  const own = gray ? step(0, gray) : null;
  if (own) {
    const down = q.y.mul(scale.y).add(long.mul(.9));
    const wave = q.x.mul(25.133);
    const kink = sin(down.mul(7).add(wave)).mul(style.x).mul(.039);
    // Comb outwards from the part. Tighter curls turn back on themselves.
    const lock = q.x.mul(4).add(style.y).add(kink).add(smoothstep(0, .97, down).mul(.16));
    const turn = smoothstep(1.28, 1.92, style.x);
    const ring = sin(wave.mul(4).add(down.mul(14))).add(down.mul(32));
    st = mix(st, vec2(lock.add(sin(ring).mul(.06).mul(turn)), down), own);
  }
  const yarn = texture(fibers(), st).grad(dx.xy.mul(scale), dy.xy.mul(scale)).toVar();
  let fibersRG = yarn.rg;
  if (own) {
    // The wool channel is less directional, including at the clipper line.
    const cropped = smoothstep(.05, .1, style.z).oneMinus();
    const tight = max(cropped, smoothstep(1.04, 1.82, style.x));
    fibersRG = mix(yarn.rg, vec2(yarn.a.sub(.5).mul(1.48).add(.5), yarn.a), own.mul(tight)).toVar();
  }
  const ends = smoothstep(.83, 1, q.y);
  const lift = smoothstep(.05, .34, q.y).mul(ends.oneMinus().mul(.6).add(.4));
  height.assign(fibersRG.y.sub(.5).mul(.0026).mul(lift));
  const high = own ? mix(fibersRG.x.mul(1.78).add(.19), fibersRG.x.mul(1.43).add(.316), own) : fibersRG.x.mul(1.78).add(.19);
  let dark = mix(.65, 1.2, lift);
  if (own) dark = mix(dark, smoothstep(.0, .35, q.y.add(long)).mul(.37).add(.62), own);
  // Individual lighter strands, first around the temples.
  if (gray) {
    const amount = max(0, gray);
    const at = amount.add(q.y.mul(.085).mul(long.oneMinus())).sub(fibersRG.x);
    const white = smoothstep(-.05, .39, at).mul(smoothstep(.0, .54, amount));
    tint = mix(tint, vec3(.64, .61, .57), mix(amount.pow(1.6), white, .24));
  }
  const base = tint.add(vec3(.006, .005, .004)).mul(high.mul(high).mul(dark));
  const fade = smoothstep(.87, 1.04, q.y.add(fibersRG.x.sub(.5).mul(.13)));
  let blend = fade.mul(long.oneMinus()).mul(style.z.oneMinus());
  if (own) {
    const clip = smoothstep(.05, .08, style.z).oneMinus();
    const stubble = smoothstep(.023, .036, style.z).oneMinus();
    const temples = smoothstep(1.643, 1.708, q.z.add(yarn.a.sub(.5).mul(.032))).oneMinus();
    const trim = mix(temples.mul(.975), yarn.a.mul(.66), stubble);
    blend = max(blend.mul(own.mul(smoothstep(.51, .6, style.z)).oneMinus()), trim.mul(clip).mul(own));
  }
  return mix(base, skin.mul(own ? own.mul(.24).add(.67) : .67), blend);
}

// Keep thin stitching under a pixel, including its normal relief.
// All footprints are computed ahead of the material's part branches.
function seam(d, radius, pixel) {
  const r = max(pixel.mul(.5), float(radius));
  return smoothstep(r.sub(pixel.mul(.5)), r.add(pixel.mul(.5)), abs(d)).oneMinus()
    .mul(float(radius).div(r));
}

function weave(uv, du, dv, scale = 6) {
  return texture(fibers(), uv.mul(scale)).grad(du.mul(scale), dv.mul(scale)).ba.sub(.5).toVar();
}

const plane = p => vec2(p.x.add(p.z.mul(.49)), p.y.add(p.z.mul(.18)));
const across = p => vec2(p.y.add(p.z.mul(.60)), p.x.mul(.58));
const repeat = (p, period) => fract(p.div(period).add(.5)).sub(.5).mul(period);

// Filled channels of a stitched winter coat. Round the raised centres,
// pinch the seams, leave the cloth between them to catch the light.
function quilting(line, pixel, strength, height) {
  const stitch = abs(repeat(line, .088));
  const ridge = smoothstep(0, .032, stitch);
  height.addAssign(ridge.sub(.6).mul(.0055).mul(strength));
  const lineShade = seam(stitch, .0027, pixel).mul(.24);
  return ridge.mul(.16).sub(lineShade).sub(.13).mul(strength).add(1);
}

// Collar, yoke, pockets, placket and closure. cut is a set of four
// per-actor flags (hood, quilted shell, team colours, backpack).
const campusTrim = cloth => mix(color(0xffc324), color(0x0d2647), step(.25, cloth.r));
const edgeShade = d => smoothstep(0, .019, abs(d)).oneMinus();
export function jacket(q, cloth, shirt, under, tailored, cut, dx, dy, px, height, personal = false) {
  const fabric = weave(plane(q), plane(dx), plane(dy));
  const x = abs(q.x), y = q.y, front = smoothstep(.015, .062, q.z);
  const back = smoothstep(.02, .053, q.z.negate());
  const neck = personal ? smoothstep(1.490, 1.499, y.sub(x.mul(.16)).add(front.mul(.004))) : smoothstep(1.485, 1.497, y);
  const torso = smoothstep(.936, .944, y).mul(neck.oneMinus());
  const exposed = smoothstep(1.46, 1.5, y);
  const shoulder = y.sub(1.38).add(x.mul(.21)).add(back.mul(.032));
  const panel = smoothstep(.002, .008, shoulder);
  const hem = smoothstep(.955, .982, y).oneMinus();
  const seamSide = seam(x.sub(.119).add(y.sub(1.12).mul(.072)), .0021, px).mul(front.add(back));
  const edge = seam(shoulder, .002, px);
  const storm = cut.y.mul(panel.oneMinus()).mul(hem.oneMinus());
  const puff = quilting(y.add(x.mul(.042)).add(fabric.y.mul(.003)), px, storm, height);

  const zip = seam(x, .0064, px).mul(front).mul(tailored.oneMinus());
  // Resolve individual teeth in a portrait, fading back to a single fine seam at distance.
  const detail = personal ? smoothstep(.0006, .002, px).oneMinus() : null;
  const rail = seam(x, .0017, px).mul(zip);
  const teeth = personal ? rail.mul(sin(y.mul(1660).add(q.x.mul(1100))).mul(detail).mul(.29).add(.71)) : rail;
  const piping = seam(x.sub(.011), .0014, px).mul(front);
  const opening = max(0, y.sub(1.24).mul(.46));
  const notch = x.sub(opening);
  const lapel = seam(notch.sub(.014), .023, px)
    .mul(smoothstep(1.20, 1.32, y)).mul(front).mul(tailored);
  const bib = smoothstep(1.25, 1.27, y).mul(smoothstep(-.005, .001, notch).oneMinus())
    .mul(front).mul(tailored);
  const buttons = seam(length(vec2(q.x.sub(.009), repeat(y.sub(.997), .104))), .008, px)
    .mul(step(y, 1.225)).mul(step(.97, y)).mul(front).mul(tailored);
  const yoke = mix(.81, 1, panel.oneMinus());
  const sidePocket = x.sub(.104).sub(y.sub(1.082).mul(.46));
  const openingMask = seam(y.sub(1.085), .069, px).mul(front);
  const welt = seam(sidePocket, .012, px).mul(openingMask);
  const slit = seam(sidePocket.add(.007), .003, px).mul(openingMask);
  const pocket = smoothstep(.078, .083, x).mul(smoothstep(1.04, 1.17, y).oneMinus());
  const creases = sin(q.x.mul(96).add(y.mul(28)).add(fabric.y.mul(.42))).mul(.003)
    .mul(smoothstep(1.045, 1.235, y).oneMinus());
  const strap = edgeShade(x.sub(.084).sub(smoothstep(1.19, 1.37, y).oneMinus().mul(.043)))
    .mul(cut.w).mul(front).mul(smoothstep(1.15, 1.22, y));

  height.addAssign(creases.add(fabric.y.mul(.00083)).add(fabric.x.mul(.00029))
    .add(lapel.mul(.006)).sub(bib.mul(.005)).sub(seamSide.mul(.00085)).sub(edge.mul(.00073))
    .add(welt.mul(.0023)).sub(slit.mul(.00185)).sub(zip.mul(.0024)).add(teeth.mul(.0018))
    .sub(hem.mul(.0016)).add(buttons.mul(.0036)));
  height.mulAssign(torso);
  const shade = float(1).add(fabric.x.mul(.35)).add(fabric.y.mul(.54))
    .sub(zip.mul(.65)).sub(edge.mul(.27)).sub(seamSide.mul(.18))
    .sub(piping.mul(.19)).sub(hem.mul(.26)).sub(strap.mul(.35))
    .sub(slit.mul(.48)).sub(creases.mul(25)).sub(lapel.mul(.21)).add(welt.mul(.08))
    .sub(pocket.mul(.093)).max(.14);
  const shell = cloth.mul(shade.mul(yoke).mul(puff)).toVar();
  const metal = mix(color(0x413d35), color(0xc2b9a8), teeth);
  let slider = seam(x, .006, px).mul(seam(y.sub(1.429), .016, px)).mul(zip);
  if (personal) {
    const pull = seam(x, .003, px).mul(seam(y.sub(1.424), .007, px));
    slider = slider.mul(pull.mul(.85).oneMinus()).mul(.82);
  }
  const trim = seam(shoulder, .0075, px).max(seam(y.sub(.963), .0045, px))
    .mul(cut.z).mul(zip.oneMinus());
  shell.assign(mix(shell, metal, slider.max(buttons).max(teeth.mul(.47))));
  shell.assign(mix(shell, campusTrim(cloth), trim));
  shell.assign(mix(shell, shirt.mul(fabric.y.mul(.36).add(.81)), bib));
  const shadeNeck = personal
    ? smoothstep(1.49, 1.535, y).mul(.29).add(.39)
      .mul(smoothstep(.005, .049, x).mul(.36).add(.64))
    : smoothstep(1.465, 1.56, y).mul(.4).add(.44);
  const below = mix(.73, 1, smoothstep(.85, .94, y).oneMinus()).add(fabric.x.mul(.36));
  const body = under.mul(mix(below, shadeNeck, exposed));
  return mix(body, shell, torso);
}

export function sleeve(q, coat, cuff, cut, dx, dy, px, height) {
  const fabric = weave(across(q), across(dx), across(dy));
  const arm = q.x.mul(.58);
  const rib = smoothstep(.525, .538, arm);
  const ribbing = sin(q.y.add(q.z).mul(870)).mul(smoothstep(.001, .005, px).oneMinus()).mul(rib);
  const shoulder = smoothstep(.087, .124, arm).oneMinus();
  const seamLine = seam(arm.sub(.107), .003, px);
  const outer = smoothstep(.024, .04, q.y);
  const band = seam(arm.sub(.204), .018, px).mul(outer);
  const patch = seam(q.z, .027, px).mul(band);
  const stripes = seam(abs(arm.sub(.18)).sub(.015), .0061, px).mul(cut.z);
  const nylon = cut.y.mul(rib.oneMinus()).mul(shoulder.oneMinus());
  const puff = quilting(arm.add(q.z.mul(.13)).add(fabric.y.mul(.002)), px, nylon, height);
  const fold = sin(arm.mul(154).add(q.z.mul(73)).add(q.y.mul(46)))
    .mul(.00185).mul(smoothstep(.065, .135, abs(arm.sub(.314))).oneMinus());
  height.addAssign(fabric.y.mul(.00081).sub(seamLine.mul(.0008)).add(ribbing.mul(.00033))
    .add(fold).add(patch.mul(.001)).sub(rib.mul(.002)));
  const dye = mix(coat, cuff, rib);
  const shade = fabric.x.mul(.36).add(fabric.y.mul(.48)).add(1).sub(seamLine.mul(.24))
    .add(ribbing.mul(.085)).sub(shoulder.mul(.16)).add(fold.mul(31)).mul(puff);
  const panel = mix(dye, color(0x242b30), patch.mul(cut.z.oneMinus()).mul(.49));
  return mix(panel, campusTrim(coat), stripes).mul(shade);
}

export function trousers(q, cloth, tailored, dx, dy, px, height) {
  const fabric = weave(plane(q), plane(dx), plane(dy), 5);
  const axis = abs(q.x).sub(.09), y = q.y;
  const front = smoothstep(.008, .04, q.z);
  const outseam = seam(q.z.sub(.002), .0026, px).mul(step(.01, axis));
  const stitch = seam(q.z.sub(.009), .001, px).mul(step(.01, axis));
  const hem = seam(y.sub(.121), .003, px);
  const cuff = smoothstep(.119, .125, y).oneMinus();
  const knee = smoothstep(.012, .112, abs(y.sub(.5))).oneMinus();
  const fade = smoothstep(0, .091, abs(axis)).oneMinus().mul(front)
    .mul(smoothstep(.08, .42, abs(y.sub(.59))).oneMinus());
  const crease = seam(axis, .003, px).mul(front).mul(tailored);
  const folds = sin(y.mul(126).add(axis.mul(52)).add(sin(q.x.mul(31)).mul(2.8)).add(q.z.mul(46)).add(fabric.y.mul(.4)))
    .mul(.00134).mul(knee.add(smoothstep(.16, .24, y).oneMinus()));
  const pocketEdge = seam(axis.sub(.04).add(y.sub(.825).mul(.5)), .003, px)
    .mul(front).mul(smoothstep(.739, .775, y));
  height.assign(fabric.x.mul(.00047).add(folds).add(crease.mul(.0007)).sub(outseam.mul(.002))
    .sub(pocketEdge.mul(.00093)).sub(hem.mul(.0019)));
  const value = fabric.x.mul(.49).add(fabric.y.mul(.42)).add(1).add(folds.mul(32)).add(crease.mul(.18))
    .add(stitch.mul(.22)).sub(outseam.mul(.32)).sub(pocketEdge.mul(.21))
    .sub(hem.mul(.31)).sub(cuff.mul(.14)).sub(smoothstep(.866, .949, y).mul(.25));
  return cloth.mul(value).add(fade.mul(tailored.oneMinus()).mul(vec3(.011, .013, .016)));
}

export function bag(q, cloth, strap, dx, dy, px, height) {
  const fabric = weave(plane(q), plane(dx), plane(dy));
  const pocket = smoothstep(.243, .25, abs(q.z)).mul(step(q.y, 1.314));
  const base = smoothstep(1.147, 1.179, q.y).oneMinus();
  const tape = seam(q.y.sub(1.26), .017, px).mul(strap).mul(step(0, q.z));
  const piping = seam(abs(q.z).sub(.192).sub(q.y.sub(1.24).mul(.1)), .005, px);
  const binding = seam(q.y.sub(1.292), .0047, px).mul(pocket).max(piping);
  const patch = seam(q.y.sub(1.366), .014, px).mul(seam(q.x, .032, px)).mul(step(q.z, -.2));
  const tag = seam(q.y.sub(1.211), .012, px).mul(seam(q.x.add(.058), .019, px)).mul(pocket);
  const webbing = sin(q.y.mul(1400)).mul(smoothstep(.001, .005, px).oneMinus()).mul(strap);
  height.assign(fabric.y.mul(.0009).add(fabric.x.mul(.00032)).add(tape.mul(.0045))
    .sub(binding.mul(.0012)).add(patch.mul(.0018)).add(tag.mul(.001)));
  const shell = cloth.mul(fabric.x.mul(.72).add(fabric.y.mul(.55)).add(1)
    .add(pocket.mul(.22)).add(webbing.mul(.12)).sub(base.mul(.42))
    .sub(binding.mul(.46)).sub(strap.mul(.24)));
  const label = mix(shell, color(0xb9824d), tag.mul(.75));
  const trim = mix(color(0x242526), color(0x90999e), step(1.269, q.y));
  return mix(mix(label, trim, tape), color(0x5d6568), patch);
}

export function collar(q, coat, shirt, tailored, cut, dx, dy, px, height) {
  const fabric = weave(plane(q), plane(dx), plane(dy));
  const open = smoothstep(.026, .058, q.z);
  const edge = seam(q.y.add(q.z.mul(.27)).sub(1.513), .003, px);
  const zip = seam(q.x, .006, px).mul(open);
  const roll = smoothstep(1.458, 1.52, q.y);
  const wool = coat.mul(fabric.x.mul(.51).add(fabric.y.mul(.43)).add(.68)
    .add(roll.mul(.24)).sub(edge.mul(.3)).sub(zip.mul(.47)));
  height.assign(fabric.y.mul(.00065).sub(edge.mul(.0018)).sub(zip.mul(.0025)));
  return mix(mix(wool, shirt, open.mul(tailored)), campusTrim(coat), cut.z.mul(edge));
}

// Use coordinates along the foot even while the toe bends: the laces
// stay on the tongue, the foxing follows the sole as it rolls off the road.
export function shoe(q, upper, rubber, sport, dx, dy, px, height) {
  const x = abs(q.x).sub(.09), side = abs(x), y = q.y, z = q.z;
  const plane = p => vec2(p.x.add(p.y.mul(.66)), p.z.add(p.y.mul(.6)));
  const grain = weave(plane(q), plane(dx), plane(dy), 8);
  const soleY = smoothstep(.149, .21, z).mul(.005).add(.019);
  const sole = smoothstep(.001, .004, y.sub(soleY)).oneMinus();
  const ankle = smoothstep(.073, .105, y);
  const eyelet = seam(side.sub(.021), .004, px);
  const facing = seam(z.sub(.038), .056, px).mul(smoothstep(.044, .055, y));
  const tongue = seam(x, .019, px).mul(facing);
  const lace = min(abs(repeat(z.add(x.mul(.45)), .019)), abs(repeat(z.sub(x.mul(.45)), .019)));
  const laces = seam(lace, .0021, px).mul(tongue);
  const holes = eyelet.mul(seam(repeat(z.add(.008), .019), .003, px)).mul(facing);
  const cap = z.add(side.mul(.31)).sub(.153);
  const toe = smoothstep(-.002, .002, cap);
  const patch = seam(z.add(y.mul(.51)).sub(.076), .021, px).mul(smoothstep(.028, .039, side));
  const heel = smoothstep(-.045, -.039, z.sub(y.mul(.19))).oneMinus();
  const piping = seam(cap, .0016, px).max(seam(y.sub(soleY), .0015, px));
  const tread = seam(repeat(z.add(x.mul(.56)), .016), .002, px).mul(step(y, .008));
  const inlay = seam(y.add(z.mul(.12)).sub(.039), .0031, px).mul(patch).mul(sport);
  const rim = seam(y.sub(.011), .0015, px);
  const dye = upper.mul(grain.x.mul(.55).add(grain.y.mul(.45)).add(1)
    .sub(tongue.mul(.32)).sub(heel.mul(.34)).sub(piping.mul(.46)).sub(holes.mul(.7)).add(toe.mul(.18))
    .sub(ankle.mul(.38)));
  const stripe = mix(dye, rubber, patch.mul(.25).add(inlay.mul(.55)).mul(sport));
  const soleCol = rubber.mul(grain.y.mul(.41).add(.78).sub(tread.mul(.53)).sub(rim.mul(.23)));
  const cord = mix(color(0x291c14), color(0xd4d1c4), sport);
  height.assign(toe.mul(.0015).sub(holes.mul(.001)).sub(piping.mul(.001)).add(laces.mul(.0027))
    .add(sole.mul(.0016)).sub(tread.mul(.0015)).add(patch.mul(.0014)).add(grain.x.mul(.00029)));
  return mix(mix(stripe, cord, laces), soleCol, sole);
}
