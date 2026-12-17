// js/gearbox.js
// One automatic gearbox for a car's engine sound (audio-synthesis.js) and for the gear and revs on the dial (main.js),
// so what you hear, what you see and how fast you go agree. Ratios are engine rpm per metre a second of road speed.

export const CAR_RATIOS = [480, 300, 205, 150, 112, 86]; // six speeds: 6th is about 3,000 rpm at 36 m/s (80 mph)
export const BUS_RATIOS = [320, 205, 145, 108, 82];
// the fastest cars' (the V8s', the supercar's and the sports car's: audio-sources.js FAST) seven speeds, the top one
// tall enough that the revs still climb past 160 mph, to about 6,200 at 100 m/s (225 mph)
export const FAST_RATIOS = [460, 290, 200, 148, 112, 86, 62];
// A close-ratio six-speed box shared by the two inline-four bikes. Keep
// the last gear pulling all the way through the superbike's nitrous run.
export const BIKE_RATIOS = [632, 410, 301, 224, 168, 124];
export const BIKE_IDLE = 1450;
export const inlineFourBike = kind => kind === 'sportbike' || kind === 'superbike';
const FAST_KINDS = new Set(['muscle', 'gt', 'supercar', 'sports']);
export const carRatios = (kind) => inlineFourBike(kind) ? BIKE_RATIOS : FAST_KINDS.has(kind) ? FAST_RATIOS : CAR_RATIOS;

export function newGearState() {
  return { gear: 0, gearLock: 0, shiftUntil: 0 };
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// Where the next shift is: higher with more throttle. Returns true on the frame it shifts up.
export function shiftGear(state, speed, throttle, now, first, ratios, bus = false) {
  const bike = ratios === BIKE_RATIOS;
  const shiftRPM = bike ? 5200 + throttle * 6650 : (bus ? 1700 : 2700) + throttle * (bus ? 950 : 2900);
  let upshift = false;
  // (a gearbox of fewer speeds than the last one's: in its top gear)
  if (state.gear > ratios.length - 1) state.gear = ratios.length - 1;
  if (speed < 0.6) {
    // A fresh launch starts in first immediately, even after a hard stop from top gear.
    state.gear = 0;
    state.gearLock = state.shiftUntil = 0;
  } else if (first) {
    while (state.gear < ratios.length - 1 && speed * ratios[state.gear] > shiftRPM) state.gear++;
  } else if (now >= state.gearLock) {
    const old = state.gear;
    const wheelRPM = speed * ratios[state.gear];
    if (state.gear < ratios.length - 1 && wheelRPM > shiftRPM) state.gear++;
    else if (state.gear > 0 && speed * ratios[state.gear - 1] < shiftRPM * 0.82
      && (wheelRPM < (bike ? 3100 : bus ? 1000 : 1600) || (throttle > 0.65 && wheelRPM < shiftRPM * 0.55))) state.gear--;
    if (state.gear !== old) {
      state.gearLock = now + (bike ? .28 : .65);
      upshift = state.gear > old;
      if (upshift) state.shiftUntil = now + (bike ? .078 : .16);
    }
  }
  return upshift;
}

// Engine revs for a gear: the wheels' share, with torque-converter slip at low speed
export function engineRPM(state, speed, throttle, ratios, idle, bus = false) {
  const bike = ratios === BIKE_RATIOS;
  const slip = throttle * (bike ? 2500 : bus ? 600 : 1500) * Math.max(0.12, 1 - speed / 16);
  return clamp(Math.max(idle, speed * ratios[Math.min(state.gear, ratios.length - 1)]) + slip, idle, bike ? 13200 : bus ? 2900 : 6200);
}

// Instruments use the same ratios and shift points as the engine.
// One state per driver, including when two players share the screen.
export function instrumentCluster() {
  const box = newGearState();
  const reading = { gear: 'N', rpm: 800, index: 0 };
  let last = 0, previous = 0, load = 0, first = true;
  return (car, kind, clock) => {
    if (!first && clock - last < .1) return reading;
    const speed = Math.max(Math.abs(car.speed), car.spinSpeed || 0);
    const accel = (speed - previous) / Math.max(.05, clock - last);
    last = clock;
    previous = speed;
    const want = clamp(accel / 5 + Math.min(1, speed / 2) * (.12 + .28 * Math.min(1, speed / 30) ** 2), 0, 1);
    load += (want - load) * .6;
    const ratios = carRatios(kind);
    shiftGear(box, speed, load, clock, first, ratios);
    first = false;
    const rpm = engineRPM(box, speed, load, ratios, ratios === BIKE_RATIOS ? BIKE_IDLE : 780);
    const forward = car.speed >= 0 || car.spinSpeed > .5;
    reading.index = speed < .5 ? 0 : !forward ? 1 : 3 + box.gear;
    reading.gear = speed < .5 ? 'N' : !forward ? 'R' : 'D' + (box.gear + 1);
    reading.rpm = Math.round(rpm / 50) * 50;
    return reading;
  };
}
