// Local diegetic sound effects. Nothing is fetched or recorded. Construct
// the graph only in response to a click and never time-stretch the output
// at high playback multipliers. Positions in the sound field are metres.
type XZ = { x: number; z: number };
type Car = XZ & { speed: number; id: number };
type Scene = {
  camera: XZ;
  yaw: number;
  seconds: number;
  metres: number;
  moving: boolean;
  speed: number;
  walk: boolean;
  wet: boolean;
  shelter?: number;
  lift: number;
  shore?: XZ;
  traffic?: Car[];
};

const limit = (v: number, min = -1, max = 1) => Math.max(min, Math.min(max, v));

// Three's default forward is -Z. Return a gradual equal-power pan and a
// small residual attenuation from behind, independent of route bearing.
export function spatial(source: XZ, listener: XZ, yaw: number) {
  const dx = source.x - listener.x,
    dz = source.z - listener.z;
  const m = Math.hypot(dx, dz),
    distance = Math.max(1.5, m);
  const right = dx * Math.cos(yaw) - dz * Math.sin(yaw);
  const front = -dx * Math.sin(yaw) - dz * Math.cos(yaw);
  return {
    m,
    pan: (0.86 * right) / distance,
    facing: 0.84 + (0.16 * front) / distance,
  };
}

export function nearestPassing(
  traffic: Car[] | undefined,
  camera: XZ,
  yaw: number,
) {
  let nearest;
  for (const c of traffic ?? []) {
    const p = spatial(c, camera, yaw);
    if (p.m > 42 || (nearest && p.m >= nearest.m)) continue;
    nearest = { ...p, id: c.id, speed: c.speed };
  }
  return nearest;
}

// Four small firing pulses per two revolutions, with intake/exhaust
// transients and a decaying body resonance. Buffer is seamless at 1800 RPM.
function motor(c: AudioContext) {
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

function build(c: AudioContext) {
  const out = c.createGain();
  out.gain.value = 0;
  const guard = c.createDynamicsCompressor();
  guard.threshold.value = -14;
  guard.knee.value = 12;
  guard.ratio.value = 4;
  guard.attack.value = 0.009;
  guard.release.value = 0.24;
  out.connect(guard);
  guard.connect(c.destination);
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
    s.start(0, Math.random() * data.duration);
    return (vol: number, pan = 0, hz = frequency, rate = 1) => {
      ease(stereo.pan, limit(pan));
      ease(f.frequency, hz);
      ease(s.playbackRate, rate, 0.14);
      ease(gain.gain, vol, 0.09);
    };
  }
  const chassis = bed(loop, "lowpass", 460, 0.47, foreground);
  const wheels = bed(noise, "lowpass", 740, 0.66, foreground);
  const gust = bed(noise, "bandpass", 350, 0.36);
  const waves = bed(noise, "bandpass", 710, 0.33);
  const rainL = bed(noise, "highpass", 1280, 0.51),
    rainR = bed(noise, "highpass", 1110, 0.62);
  const passing = bed(noise, "bandpass", 1000, 0.41, foreground);
  const passingEngine = bed(loop, "lowpass", 690, 0.61, foreground);
  // Reuse three alternating heel/toe buffers and one panner. Never queue
  // missed footsteps after a seek, a delayed frame or a ×60 preview.
  const shoe = c.createStereoPanner();
  shoe.connect(foreground);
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
  let lastFoot = -1,
    lastAt = -1,
    id: number | undefined,
    lastRange = 0,
    lastT = 0;
  return (state?: Scene) => {
    if (!state?.moving) {
      ease(out.gain, 0, 0.019);
      lastFoot = -1;
      id = undefined;
      return;
    }
    const { camera, yaw, speed, seconds, walk, wet, metres, lift } = state;
    const cabin = walk ? 1 : 0.48;
    const roof = limit(state.shelter ?? 0, 0, 1) * (1 - lift);
    const outside = cabin * (1 - roof * 0.94);
    walls(roof);
    ease(out.gain, 0.38 * (1 - 0.81 * lift), 0.055);
    const swing =
      Math.sin(c.currentTime * 0.84) + 0.35 * Math.sin(c.currentTime * 2.18);
    gust(
      outside * (0.046 + 0.009 * swing),
      Math.sin(c.currentTime * 0.23) * 0.22,
      305 + 50 * swing,
    );
    const ocean = state.shore && spatial(state.shore, camera, yaw);
    const nearness = ocean ? limit(1 - ocean.m / 94, 0, 1) : 0;
    waves(
      outside * nearness * (0.12 + 0.06 * swing),
      ocean?.pan ?? 0,
      583 + 116 * swing,
    );
    const rain = wet ? outside * (0.042 + 0.003 * swing) : 0;
    rainL(rain, -0.64);
    rainR(rain, 0.64);
    const rev = limit(
      (1000 + speed * (speed <= 18 ? 49 : speed <= 37 ? 26 : 17)) / 1800,
      0.5,
      1.84,
    );
    chassis(walk ? 0 : 0.216, -0.04, 310 + rev * 130, rev);
    wheels(
      walk ? 0 : (wet ? 0.152 - 0.043 * roof : 0.096) * Math.sqrt(speed / 42),
      0.04,
      320 + speed * (wet ? 32 : 14),
    );
    const near = nearestPassing(state.traffic, camera, yaw);
    const approach =
      near && near.id === id && seconds > lastT
        ? limit((lastRange - near.m) / (seconds - lastT), -38, 38)
        : 0;
    const amount = near
      ? Math.pow(1 - near.m / 42, 2) * near.facing * cabin
      : 0;
    const doppler = 1 + approach / 343;
    passing(amount * (wet ? 0.26 : 0.209), near?.pan, 1360 * doppler);
    passingEngine(
      amount * 0.306,
      near?.pan,
      574 * doppler,
      (doppler * (near?.speed ?? 7)) / 7.5,
    );
    lastRange = near?.m ?? 0;
    lastT = seconds;
    id = near?.id;
    const foot = Math.floor(metres / 0.739);
    if (
      walk &&
      lift < 0.4 &&
      foot !== lastFoot &&
      lastFoot !== -1 &&
      c.currentTime - lastAt > 0.27
    ) {
      const s = c.createBufferSource();
      s.buffer = soles[foot % soles.length];
      s.playbackRate.value = 1 + 0.075 * Math.sin(foot * 4.8);
      ease(shoe.pan, foot % 2 ? 0.21 : -0.21);
      s.connect(shoe);
      s.start();
      s.onended = () => s.disconnect();
      lastAt = c.currentTime;
    }
    lastFoot = walk ? foot : -1;
  };
}

export function ambience(button: HTMLButtonElement, schedule: () => void) {
  let context: AudioContext | undefined,
    mix: ReturnType<typeof build> | undefined;
  let wake = 0,
    paused = true;
  const status = (text: string) => {
    button.querySelector("span")!.textContent = text;
  };
  function close() {
    clearTimeout(wake);
    const old = context;
    mix = context = undefined;
    if (old && old.state !== "closed") void old.close().catch(() => {});
    paused = true;
    button.setAttribute("aria-pressed", "false");
    status("音なし");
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
      if (context === c) fail();
    });
  }
  if (!window.AudioContext) button.hidden = true;
  button.onclick = () => {
    if (context) {
      close();
      return;
    }
    try {
      const c = (context = new AudioContext({ latencyHint: "interactive" }));
      resume(c);
      mix = build(c);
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
    get enabled() {
      return !!context;
    },
    update(state: Scene) {
      if (!context || !mix) return;
      if (!state.moving || document.hidden) {
        mute();
        return;
      }
      if (paused) {
        clearTimeout(wake);
        paused = false;
        resume(context);
      }
      mix(state);
    },
    mute,
    close,
  };
}
