// One press drives the hand, the sound and the other drivers. Reaching the
// pad is the trigger, even for a tap shorter than a frame or with audio off.
export function createDriverHorn(audio, traffic) {
  let owner, cockpit, voice, reaching = false, travel = 0, down = null;

  function release() {
    voice?.stop();
    voice = null;
    down = null;
  }

  function cancel() {
    release();
    if (cockpit) cockpit.horn = 0;
    owner = cockpit = null;
    reaching = false;
    travel = 0;
  }

  function press(car) {
    audio.unlock();
    if (car?.type !== 'car' || car.train || car.quiet) {
      audio.honk(car); // bicycle bell or train air horn
      return;
    }
    if (owner !== car || cockpit !== car.cockpit) cancel();
    owner = car;
    cockpit = car.cockpit;
    // On a double tap the palm lifts just off the pad between notes.
    if (down !== null) {
      release();
      travel = .64;
    }
    reaching = true;
  }

  function update(dt, car, held) {
    if (!owner) return;
    if (car !== owner || cockpit !== car.cockpit || car.train || car.quiet) return cancel();
    if (reaching) {
      travel = Math.min(1, travel + dt / .11);
      if (travel === 1) {
        reaching = false;
        down = .18;
        if (cockpit) cockpit.horn = 1;
        voice = audio.honk(car);
        traffic.honk(car);
      }
    } else if (down !== null) {
      // On the very first touch the browser may only unlock audio at
      // pointer-up. Finish one note if the context wakes during the press.
      down = Math.max(0, down - dt);
      if (!voice && audio.enabled && audio.context?.state === 'running') {
        voice = audio.honk(car);
        if (voice) down = .18;
      }
      if (!held && !down) release();
    } else {
      travel = Math.max(0, travel - dt / .21);
      if (!travel) return cancel();
    }
    if (cockpit) cockpit.horn = travel;
  }

  return { press, update, cancel };
}

// Address the nearest vehicle in front. A queue (or a bus) shields
// drivers farther up the road. Ignore oncoming lanes and overpasses.
export function hearHorn(cars, car, clock, apart) {
  const { x, y, z } = car.position;
  const fx = Math.sin(car.heading), fz = Math.cos(car.heading);
  let target, nearest = 34;
  for (const v of cars) {
    if (!v.edge || v.held || v.onTrail || v.parked || v.curb) continue;
    const dx = v.x - x, dz = v.z - z;
    const ahead = fx * dx + fz * dz;
    if (ahead <= 0 || ahead >= nearest || Math.abs(dx * fz - dz * fx) > 1.55 + .028 * ahead) continue;
    if (Math.cos(v.yaw - car.heading) < .77 || apart(y, v)) continue;
    nearest = ahead;
    target = v;
  }
  if (!target || target.bus || target.moto || target.tr || target.cruiser || target.ambulance ||
      target.parking || target.impactTime > 0 || target.shaken > clock || target.pullUntil > clock ||
      target.hornAt + 3 > clock) return;
  target.hornAt = clock + .32 * target.reaction;
  target.hornReply = { edge: target.edge, lane: target.lane, check: 0, offset: 0, clear: true, yielded: false };
}

// A driver with space to the right makes a little more room within
// the lane. Recheck the swept path as traffic changes. Any manoeuvre
// already under way takes precedence and speed control is unchanged.
export function answerHorn(v, clock, hornRoom) {
  const reply = v.hornReply, t = clock - v.hornAt;
  if (t < 0) return;
  if (t >= 3.2 || (t >= 2.4 && Math.abs(v.dl) < .25) || reply.edge !== v.edge || reply.lane !== v.lane || v.conn || v.panic ||
      v.impactTime > 0 || v.shaken > clock || v.pullUntil > clock || v.parking ||
      v.centre || v.passing || (v.move.turn !== 'S' && v.edge.len - v.s < 35)) {
    v.hornReply = null;
    return;
  }
  const room = t < 2.4 && v.speed > 2 && v.edge.len - v.s > 6 + v.speed && v.lane === v.edge.lanes.length - 1;
  // A stopped or blocked driver acknowledges once and stays put.
  // Don't begin a late move if space opens during the flash.
  if (!room) reply.clear = false;
  if (reply.clear && reply.check <= clock) {
    reply.clear = hornRoom(v, .58, .85);
    reply.check = clock + .18;
    if (reply.clear) reply.yielded = true;
  }
  reply.offset = reply.clear ? .58 * Math.min(1, t * 3, 2.4 - t) : 0;
}

// A close pair of electric disc horns. Both reeds take a moment to come
// up to pitch. Keep the driver's own horn at the same level in every view.
export function playCarHorn(context, output, layout) {
  const now = context.currentTime;
  const scale = layout?.pickup ? .87 : layout?.low ? 1.05 : 1;
  const spectrum = context.createPeriodicWave(new Float32Array(8),
    new Float32Array([0, .64, 1, .64, .36, .23, .12, .07]));
  const gate = context.createGain();
  gate.gain.value = .65;
  gate.connect(output);
  const tones = [400, 503].map((hz, i) => {
    const tone = context.createOscillator(), gain = context.createGain();
    const at = now + i * .009, pitch = hz * scale;
    tone.setPeriodicWave(spectrum);
    tone.frequency.setValueAtTime(pitch * .93, at);
    tone.frequency.exponentialRampToValueAtTime(pitch * 1.008, at + .022);
    tone.frequency.exponentialRampToValueAtTime(pitch, at + .085);
    tone.frequency.setTargetAtTime(pitch * .994, at + .085, .63);
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(i ? .29 : .33, at + .009);
    gain.gain.setTargetAtTime(i ? .23 : .27, at + .03, .045);
    tone.connect(gain).connect(gate);
    tone.onended = () => {
      tone.disconnect();
      gain.disconnect();
      if (i) gate.disconnect();
    };
    tone.start(at);
    return tone;
  });
  let stopped = false;
  return {
    stop() {
      if (stopped) return;
      stopped = true;
      const at = context.currentTime;
      gate.gain.setTargetAtTime(0, at, .015);
      for (const tone of tones) tone.stop(at + .09);
    }
  };
}
