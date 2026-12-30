import { footfalls, powertrain } from "./travel-sound.ts";
import { outdoorLayer, type OutdoorScene } from "./outdoor-sound.ts";
import {
  acousticScreen,
  echoMetres,
  speedOfSound,
  streetReturns,
} from "./street-acoustics.ts";

// Local diegetic sound effects. Nothing is fetched or recorded. Construct
// the graph only in response to a click and never time-stretch the output
// at high playback multipliers. Positions in the sound field are metres.
type Location = { x: number; y?: number; z: number };
type Car = Location & { speed: number; id: number };
type Scene = OutdoorScene & {
  seconds: number;
  metres: number;
  stepPhase?: number;
  playback?: number;
  slope?: number;
  moving: boolean;
  speed: number;
  walk: boolean;
  shelter?: number;
  lift: number;
  shore?: Location;
  traffic?: Car[];
};

const limit = (v: number, min = -1, max = 1) => Math.max(min, Math.min(max, v));

const position = () => ({ m: 0, pan: 0, facing: 1 });
const vehicle = () => ({
  ...position(), x: 0, y: undefined as number | undefined, z: 0, id: 0, speed: 0,
});

// Three's default forward is -Z. Return a gradual equal-power pan and a
// small residual attenuation from behind, independent of route bearing.
export function spatial(
  source: Location,
  listener: Location,
  yaw: number,
  out = position(),
  height = source.y,
) {
  const dx = source.x - listener.x,
    dz = source.z - listener.z;
  const dy = height === undefined || listener.y === undefined ? 0 : height - listener.y;
  const m = Math.hypot(dx, dy, dz),
    distance = Math.max(1.5, m);
  const right = dx * Math.cos(yaw) - dz * Math.sin(yaw);
  const front = -dx * Math.sin(yaw) - dz * Math.cos(yaw);
  out.m = m;
  out.pan = (0.86 * right) / distance;
  out.facing = 0.84 + (0.16 * front) / distance;
  return out;
}

export function nearestPassing(
  traffic: Car[] | undefined,
  camera: Location,
  yaw: number,
  out = vehicle(),
) {
  if (!traffic?.length) return;
  let nearest, sourceY, best = 42 * 42;
  for (const c of traffic) {
    // The rendered pose is at the road deck. Use the acoustic centre
    // of the passing car for range, direction and wall intersections.
    const y = c.y === undefined ? undefined : c.y + 0.52;
    const dy = y === undefined || camera.y === undefined ? 0 : y - camera.y;
    const range = (c.x - camera.x) ** 2 + dy ** 2 + (c.z - camera.z) ** 2;
    if (range > best || (nearest && range === best)) continue;
    nearest = c;
    sourceY = y;
    best = range;
  }
  if (!nearest) return;
  spatial(nearest, camera, yaw, out, sourceY);
  out.id = nearest.id;
  out.speed = nearest.speed;
  out.x = nearest.x;
  out.y = sourceY;
  out.z = nearest.z;
  return out;
}

// Four small firing pulses per two revolutions, with intake/exhaust
// transients and a decaying body resonance. Buffer is seamless at 1800 RPM.
function motor(c: BaseAudioContext) {
  const rate = 24000,
    loop = c.createBuffer(1, rate / 15, rate);
  const values = loop.getChannelData(0);
  for (let i = 0; i < 4; i++) {
    const gain = [0.85, 0.67, 0.79, 0.72][i];
    for (let k = 0; k < rate * 0.043; k++) {
      const t = k / rate,
        sample = (i * rate) / 60 + k;
      values[sample % values.length] +=
        gain *
        Math.exp(-t * 103) *
        (Math.sin(t * 542 + 0.07 * i) +
          0.21 * Math.sin(t * 1328) +
          0.09 * Math.sin(t * 2841));
    }
  }
  const dc = values.reduce((a, b) => a + b) / values.length;
  for (let i = 0; i < values.length; i++) values[i] -= dc;
  return loop;
}

export function streetMixer(c: BaseAudioContext) {
  const out = c.createGain();
  out.gain.value = 0;
  const guard = c.createDynamicsCompressor();
  guard.threshold.value = -14;
  guard.knee.value = 12;
  guard.ratio.value = 4;
  guard.attack.value = 0.009;
  guard.release.value = 0.24;
  out.connect(guard);
  const recovery = c.createGain();
  guard.connect(recovery).connect(c.destination);
  const noise = c.createBuffer(1, 96000, 24000),
    samples = noise.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  const loop = motor(c);
  function ease(param: AudioParam, v: number, tc = 0.065) {
    param.setTargetAtTime(v, c.currentTime, tc);
  }
  // Early returns from the walls of an enclosed passage. The road and
  // footsteps can reflect, but wind, surf and falling rain stay outside.
  // Two short paths with no feedback. No delay/filter work until the user
  // turns sound on and actually enters a covered section.
  const foreground = c.createGain();
  foreground.connect(out);
  let reflection: GainNode | undefined;
  function walls(mix: number) {
    if (!reflection && mix > 0) {
      reflection = c.createGain();
      reflection.gain.value = 0;
      const dull = c.createBiquadFilter();
      dull.type = "lowpass";
      dull.frequency.value = 2350;
      dull.Q.value = 0.2;
      foreground.connect(dull);
      dull.connect(reflection);
      for (const side of [-1, 1]) {
        const tap = c.createDelay(0.06);
        tap.delayTime.value = side < 0 ? 0.017 : 0.038;
        const pan = c.createStereoPanner();
        pan.pan.value = side * 0.72;
        reflection.connect(tap);
        tap.connect(pan);
        pan.connect(out);
      }
    }
    if (reflection) ease(reflection.gain, mix * 0.18, 0.075);
  }
  const beds: AudioParam[] = [];
  function bed(
    data: AudioBuffer,
    type: BiquadFilterType,
    frequency: number,
    q: number,
    bus = out,
  ) {
    const s = c.createBufferSource(),
      f = c.createBiquadFilter(),
      gain = c.createGain();
    const stereo = c.createStereoPanner();
    s.buffer = data;
    s.loop = true;
    f.type = type;
    f.frequency.value = frequency;
    f.Q.value = q;
    gain.gain.value = 0;
    s.connect(f);
    f.connect(stereo);
    stereo.connect(gain);
    gain.connect(bus);
    beds.push(gain.gain);
    s.start(0, Math.random() * data.duration);
    return (vol: number, pan = 0, hz = frequency, rate = 1, initial = 0) => {
      if (initial) s.playbackRate.setValueAtTime(initial, c.currentTime);
      ease(stereo.pan, limit(pan));
      ease(f.frequency, hz);
      ease(s.playbackRate, rate, 0.14);
      ease(gain.gain, vol, 0.09);
    };
  }
  const chassis = bed(loop, "lowpass", 460, 0.47, foreground);
  const engine = powertrain();
  // The local send contains only the contact sounds below the listener.
  // Keep the engine, passing vehicles, rain and surf off this send.
  const local = c.createGain();
  local.connect(foreground);
  const field = streetReturns();
  const car = vehicle(), coast = position();
  function firstReflections() {
    const bounce = c.createBiquadFilter();
    bounce.type = "lowpass";
    bounce.channelCount = 1;
    bounce.channelCountMode = "explicit";
    bounce.frequency.value = field.cutoff;
    bounce.Q.value = 0.24;
    local.connect(bounce);
    const taps = echoMetres.map((distance) => {
      const delay = c.createDelay(0.08);
      delay.delayTime.value = distance * 2 / speedOfSound;
      const pan = c.createStereoPanner();
      const gain = c.createGain();
      gain.gain.value = 0;
      bounce.connect(delay).connect(pan).connect(gain).connect(out);
      return { pan: pan.pan, gain: gain.gain, level: 0, side: 0 };
    });
    return { taps, frequency: bounce.frequency, cutoff: field.cutoff };
  }
  let returns: ReturnType<typeof firstReflections> | undefined;
  function reflect(mix: number) {
    if (!returns && mix) returns = firstReflections();
    if (!returns) return;
    if (mix && Math.abs(returns.cutoff - field.cutoff) > 5) {
      returns.cutoff = field.cutoff;
      ease(returns.frequency, field.cutoff);
    }
    for (let i = 0; i < returns.taps.length; i++) {
      const tap = returns.taps[i], { level, pan } = field.taps[i];
      const amount = level * mix;
      if (amount && Math.abs(tap.side - pan) > 0.001) {
        tap.side = pan;
        ease(tap.pan, pan, 0.045);
      }
      if (tap.level !== amount) {
        tap.level = amount;
        ease(tap.gain, amount, 0.032);
      }
    }
  }
  const wheels = bed(noise, "lowpass", 740, 0.66, local);
  const gust = bed(noise, "bandpass", 350, 0.36);
  const waves = bed(noise, "bandpass", 710, 0.33);
  const rainL = bed(noise, "highpass", 1280, 0.51),
    rainR = bed(noise, "highpass", 1110, 0.62);
  const passing = bed(noise, "bandpass", 1000, 0.41, foreground);
  const passingEngine = bed(loop, "lowpass", 690, 0.61, foreground);
  // Keep the heel attack on its own side, even while the tail of the
  // previous shoe is still decaying. No automation across the strike.
  const steps = footfalls();
  const shoes = [-0.18, 0.18].map((side) => {
    const pan = c.createStereoPanner(), contact = c.createGain();
    pan.pan.value = side;
    contact.connect(pan).connect(local);
    return { contact, active: undefined as AudioBufferSourceNode | undefined };
  });
  const soles = [0, 1, 2].map((n) => {
    const b = c.createBuffer(1, 5664, 24000),
      d = b.getChannelData(0);
    let smooth = 0;
    for (let i = 0; i < d.length; i++) {
      const t = i / 24000,
        p = t - 0.09;
      const w = Math.random() * 2 - 1;
      smooth = 0.852 * smooth + 0.148 * w;
      const heel = Math.exp(-t * 46) * Math.min(1, t * 300);
      const toe = p > 0 ? Math.exp(-p * 34) * Math.min(1, p * 126) : 0;
      d[i] =
        heel *
          (0.187 * Math.sin(t * (638 + n * 52)) + 0.38 * smooth + 0.029 * w) +
        toe * (0.24 * smooth + 0.038 * w);
    }
    return b;
  });
  const outdoors = outdoorLayer(c, out, noise, spatial);
  let id: number | undefined,
    lastRange = 0,
    lastT = 0;
  return (state?: Scene, frozen = false) => {
    if (!state?.moving) {
      // The context survives a pause and a mode change. Silence its
      // sends too, so the previous vehicle or shoe cannot resume later.
      // A suspended audio clock cannot finish a fade. Zero those sends
      // before the first quantum on the new output device.
      const quiet = (p: AudioParam, time = 0.019) => {
        if (frozen) p.setValueAtTime(0, c.currentTime);
        else ease(p, 0, time);
      };
      if (frozen) {
        // The compressor retains 6 ms of look-ahead. Flush that tail
        // silently after the audio clock restarts.
        const now = c.currentTime;
        recovery.gain.cancelScheduledValues(now);
        recovery.gain.setValueAtTime(0, now);
        recovery.gain.setTargetAtTime(1, now + 0.008, 0.01);
      }
      quiet(out.gain);
      for (const gain of beds) quiet(gain);
      for (const shoe of shoes) {
        quiet(shoe.contact.gain, 0.006);
        shoe.active?.stop(c.currentTime + 0.035);
        shoe.active = undefined;
      }
      steps.reset();
      engine.reset();
      outdoors();
      reflect(0);
      walls(0);
      id = undefined;
      return;
    }
    const { camera, yaw, speed, seconds, walk, wet, metres, lift } = state;
    // Camera height grows with lift squared. The close engine and tyre
    // sounds halve where street reflections end, about 4.5 m above eye
    // level. The cabin also stops muffling outdoor sound on the way up.
    const ground = 1 / (1 + 25 * lift * lift);
    const cabin = walk ? 1 : 1 - 0.52 * ground;
    const cover = limit(state.shelter ?? 0, 0, 1);
    const roof = cover * (1 - lift);
    const outside = cabin * (1 - roof * 0.94);
    walls(roof);
    const exterior = (1 - cover) * (1 - lift);
    outdoors(state, exterior * cabin);
    // On the way up to the aerial view the listener leaves the shoes
    // and tyres behind, even if there are higher floors nearby.
    const localMix = (1 - cover) * Math.max(0, 1 - 5 * lift);
    const audible = localMix > 0 && field.update(state.walls, camera, yaw, walk);
    reflect(audible ? localMix : 0);
    ease(out.gain, 0.38 * (1 - 0.81 * lift), 0.055);
    const swing =
      Math.sin(c.currentTime * 0.84) + 0.35 * Math.sin(c.currentTime * 2.18);
    gust(
      outside * (0.046 + 0.009 * swing),
      Math.sin(c.currentTime * 0.23) * 0.22,
      305 + 50 * swing,
    );
    // Model a short stretch of breakers just above mean sea level.
    const surfHeight = 0.35;
    const ocean = state.shore && spatial(state.shore, camera, yaw, coast, surfHeight);
    const nearness = ocean ? limit(1 - ocean.m / 94, 0, 1) : 0;
    const coastShade = state.shore && nearness && exterior
      ? acousticScreen(state.walls, camera, state.shore, surfHeight, 9) * exterior
      : 0;
    waves(
      outside * nearness * (0.12 + 0.06 * swing) * (1 - 0.69 * coastShade),
      (ocean?.pan ?? 0) * (1 - 0.52 * coastShade),
      (583 + 116 * swing) * (1 - 0.44 * coastShade),
    );
    const rain = wet ? outside * (0.042 + 0.003 * swing) : 0;
    rainL(rain, -0.64);
    rainR(rain, 0.64);
    if (walk) engine.reset();
    else engine.update(speed, metres, c.currentTime, state.slope);
    chassis(engine.level * ground, -0.04, engine.frequency, engine.rate, engine.initial);
    wheels(
      walk ? 0 : ground * (wet ? 0.152 - 0.043 * roof : 0.096) * Math.sqrt(speed / 42),
      0.04,
      320 + speed * (wet ? 32 : 14),
    );
    const near = nearestPassing(state.traffic, camera, yaw, car);
    const approach =
      near && !lift && near.id === id && seconds > lastT
        ? limit((lastRange - near.m) / (seconds - lastT), -38, 38)
        : 0;
    const amount = near
      ? Math.pow(1 - near.m / 42, 2) * near.facing * cabin
      : 0;
    const doppler = 1 + approach / speedOfSound;
    const shade = near && exterior
      ? acousticScreen(state.walls, camera, near, near.y ?? camera.y - 0.88, 1.72) * exterior
      : 0;
    // Tyre hiss loses more energy than the lower engine frequencies.
    const pan = (near?.pan ?? 0) * (1 - 0.37 * shade);
    passing(
      amount * (wet ? 0.26 : 0.209) * (1 - 0.83 * shade),
      pan,
      1360 * doppler * (1 - 0.65 * shade),
    );
    passingEngine(
      amount * 0.306 * (1 - 0.55 * shade),
      pan,
      574 * doppler * (1 - 0.41 * shade),
      (doppler * (near?.speed ?? 7)) / 7.5,
    );
    lastRange = near?.m ?? 0;
    lastT = seconds;
    id = near?.id;
    if (!walk || lift >= 0.4) steps.reset();
    else if (steps.update(
      state.stepPhase ?? metres * 8.5, speed, state.playback ?? 1, c.currentTime,
    )) {
      const shoe = shoes[steps.left ? 0 : 1];
      const s = c.createBufferSource();
      s.buffer = soles[steps.index % soles.length];
      s.playbackRate.value = 0.93 + 0.013 * speed + 0.055 * Math.sin(steps.index * 4.8);
      const pressure = 0.48 + 0.52 * Math.sqrt(limit(speed / 9, 0, 1));
      shoe.contact.gain.setValueAtTime(pressure * ground, c.currentTime);
      s.connect(shoe.contact);
      s.start();
      shoe.active = s;
      s.onended = () => {
        s.disconnect();
        if (shoe.active === s) shoe.active = undefined;
      };
    }
  };
}

export function ambience(button: HTMLButtonElement, schedule: () => void) {
  let scene: Scene | undefined;
  let context: AudioContext | undefined,
    mix: ReturnType<typeof streetMixer> | undefined;
  let wake = 0,
    paused = true;
  const status = (text: string) => {
    button.querySelector("span")!.textContent = text;
  };
  function off() {
    scene = undefined;
    paused = true;
    button.setAttribute("aria-pressed", "false");
    status("音なし");
  }
  function close() {
    clearTimeout(wake);
    const old = context;
    mix = context = undefined;
    off();
    if (old && old.state !== "closed") void old.close().catch(() => {});
  }
  function mute() {
    if (!context || paused) return;
    paused = true;
    mix?.();
    wake = window.setTimeout(() => {
      if (context && paused) void context.suspend().catch(() => {});
    }, 165);
  }
  function fail() {
    close();
    status("利用不可");
    button.disabled = true;
    button.title = "この環境では音を再生できません";
  }
  function resume(c: AudioContext) {
    void c.resume().catch(() => {
      if (context === c && scene && c.state !== "running") fail();
    });
  }
  function fadeOut() {
    if (!scene || context?.state !== "running") return close();
    // Change the control immediately. Let the existing gain envelopes
    // settle before releasing the output. A second tap reuses this graph.
    mute();
    clearTimeout(wake);
    off();
    wake = window.setTimeout(close, 96);
  }
  if (!window.AudioContext) button.hidden = true;
  button.onclick = () => {
    if (scene) return fadeOut();
    try {
      clearTimeout(wake);
      const c = (context ??= new AudioContext({ latencyHint: "interactive" }));
      c.onstatechange = () => {
        if (context !== c) return;
        if (c.state === "closed") return close();
        if (c.state === "running") {
          if (scene) schedule();
          return;
        }
        // Visibility can mute the scene just before the device freezes
        // the audio clock, without leaving time for that fade to run.
        mix?.(undefined, true);
        paused = true;
      };
      resume(c);
      mix ??= streetMixer(c);
      scene = {
        camera: { x: 0, y: 0, z: 0 },
        yaw: 0, seconds: 0, metres: 0, moving: false,
        speed: 0, walk: false, wet: false, lift: 0,
      };
      paused = false;
      status("音あり");
      button.setAttribute("aria-pressed", "true");
      schedule();
    } catch {
      fail();
    }
  };
  window.addEventListener("pagehide", close);
  document.addEventListener("webglcontextlost", close, true);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) mute();
  });
  return {
    get scene() {
      return scene;
    },
    update() {
      if (!context || !mix || !scene) return;
      if (!scene.moving || document.hidden) {
        mute();
        return;
      }
      if (context.state === "interrupted") return;
      if (paused) {
        clearTimeout(wake);
        paused = false;
        resume(context);
      }
      if (context.state === "running") mix(scene);
    },
    mute,
    close: fadeOut,
  };
}
