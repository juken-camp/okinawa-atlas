import { acousticScreen, type SoundPoint, type SoundWalls } from "./street-acoustics.ts";
import type { spatial } from "./ambience.ts";

// Same 69 m units and cover classes as relief.vegetationAt. Class 4 is
// grass with independent evidence of a park. A park outline alone is silent.
type Cover = (x: number, z: number) => number;
export type OutdoorScene = {
  camera: SoundPoint;
  yaw: number;
  wet: boolean;
  walls?: SoundWalls;
  vegetation?: Cover;
  evening?: number;
  month?: number;
};

const clamp = (v: number) => Math.max(0, Math.min(1, v));

// A soft seasonal envelope, not a species model or a live weather feed.
// 気象庁「那覇 平年値（1991～2020年）」の月平均気温を加工。
// https://www.data.jma.go.jp/stats/etrn/view/nml_sfc_ym.php?prec_no=91&block_no=47936&year=&month=&day=&view=
const mean = [17.3, 17.5, 19.1, 21.5, 24.2, 27.2, 29.1, 29, 27.9, 25.5, 22.5, 19];
export function activity(month?: number) {
  const t = month && mean[month - 1];
  return t ? 0.27 + 0.73 * clamp((t - 17) / 12) : 0.7;
}

const green = (k: number) => k === 1 || k === 2 || k === 3 || k === 4;
const patch = () => ({ x: 0, z: 0, strength: 0, score: 0 });
type Patch = ReturnType<typeof patch>;
function consider(p: Patch, x: number, z: number, weight: number, chance: number) {
  p.strength += weight;
  const score = weight * (0.04 + chance);
  if (score <= p.score) return;
  p.score = score;
  p.x = x;
  p.z = z;
}

// Keep emitters anchored to the world grid even when the listener turns.
// Select a real green sample, never an average point in the road between
// two groves. A lone green pixel cannot start a sound.
export function outdoorField(random = Math.random) {
  const leaves = patch(), insects = patch();
  const cell = 69 / 8;
  function survey(ear: SoundPoint, vegetation: Cover) {
    const u = Math.floor(ear.x / cell), v = Math.floor(ear.z / cell);
    leaves.score = leaves.strength = insects.score = insects.strength = 0;
    if (!Number.isFinite(u) || !Number.isFinite(v)) return;
    let count = 0;
    for (let i = -3; i <= 3; i++) {
      for (let j = -3; j <= 3; j++) {
        const x = (u + i + 0.5) * cell, z = (v + j + 0.5) * cell;
        const range = (x - ear.x) ** 2 + (z - ear.z) ** 2;
        if (range >= 29 ** 2) continue;
        const kind = vegetation(x / 69, z / 69);
        if (!green(kind)) continue;
        count++;
        const w = (1 - range / 29 ** 2) ** 2;
        const tree = kind === 2 ? 1 : kind === 4 ? 0.49 : 0.16;
        const grass = kind === 3 ? 0.46 : kind === 1 ? 0.63 : 1;
        consider(leaves, x, z, w * tree, random());
        consider(insects, x, z, w * grass, random());
      }
    }
    leaves.strength = count > 1 ? clamp((leaves.strength - 0.55) / 8) : 0;
    insects.strength = count > 1 ? clamp((insects.strength - 0.55) / 8) : 0;
  }
  return { leaves, insects, survey };
}

// Gain contours over short, different slices of the existing white noise.
// Irregular pulses in little groups suggest stridulation. No oscillator,
// tuned sequence, sampled wildlife, loop or independent timer.
export function contour(
  curve: Float32Array, seconds: number, insect: boolean, dark: number, random: () => number,
) {
  const rate = insect ? (68 - 41 * dark) * (0.8 + random() * 0.4) : 1.6 + random() * 1.8;
  const step = seconds / (curve.length - 1);
  let phase = random(), slow = random(), grit = random(), swell = 0;
  for (let i = 0; i < curve.length; i++) {
    const t = i * step;
    const edge = clamp(Math.min(t, seconds - t) / (insect ? 0.061 : 0.31));
    grit += 0.39 * (random() - grit);
    slow += (insect ? 0.03 : 0.081) * (random() - slow);
    phase += rate * step * (0.73 + 0.54 * grit);
    const crest = 1 - (2 * (phase % 1) - 1) ** 2;
    const grain = insect ? crest ** 3 : (0.41 + 0.59 * crest) * grit;
    // Some pulses are dropped altogether, especially after sunset.
    swell += step * (3 + 1.4 * slow);
    const p = swell % 1;
    const group = insect ? clamp(9 * p) * clamp(1.62 - (0.94 + 1.19 * dark) * p) : 1;
    curve[i] = edge * group * grain * (0.49 + 0.87 * slow);
  }
  curve[0] = curve[curve.length - 1] = 0;
}

export function outdoorLayer(
  c: BaseAudioContext, out: AudioNode, noise: AudioBuffer, locate: typeof spatial,
  random = Math.random,
) {
  const field = outdoorField(random);
  function voice(insect: boolean, patch: Patch) {
    const spot = { x: 0, y: 0, z: 0 };
    const position = { m: 0, pan: 0, facing: 1 };
    const shape = new Float32Array(insect ? 512 : 256);
    let screenAt = 0, shade = 0, next = 0;
    function start(now: number, dark: number, warmth: number) {
      // Only one finite source per layer. Its own gain envelope can fade
      // away after a seek without leaking into the new listener position.
      const source = c.createBufferSource();
      const tone = c.createBiquadFilter(), shadeFilter = c.createBiquadFilter();
      const envelope = c.createGain(), volume = c.createGain();
      const pan = c.createStereoPanner();
      const length = insect ? 0.53 + random() * 0.59 : 1.76 + random() * 1.1;
      const when = now + (insect ? 0.14 + random() * 0.29 : 0.014);
      const offset = random() * (noise.duration - length);
      source.buffer = noise;
      tone.type = "bandpass";
      tone.frequency.value = insect ? 2870 + 950 * random() : 1340 + 970 * random();
      tone.Q.value = insect ? 9 + 19 * dark : 0.63;
      shadeFilter.type = "lowpass";
      shadeFilter.frequency.value = 7800;
      volume.gain.value = 0;
      contour(shape, length, insect, dark, random);
      envelope.gain.setValueCurveAtTime(shape, when, length);
      source.connect(tone).connect(envelope).connect(shadeFilter).connect(volume).connect(pan).connect(out);
      source.onended = () => {
        source.onended = null;
        source.disconnect();
        pan.disconnect();
      };
      source.start(when, offset, length);
      const rest = insect ? (0.58 + random() * 2.1) / warmth : 0.15 + random() * 0.68;
      next = when + length + rest * (1.45 - 0.65 * patch.strength);
      spot.x = patch.x;
      spot.z = patch.z;
      screenAt = 0;
      return {
        source, gain: volume.gain, pan: pan.pan, cutoff: shadeFilter.frequency,
        level: 0, side: 0, hz: 7800, end: when + length,
        height: insect ? 0.91 - 1.94 * dark : 1.82,
      };
    }
    let active: ReturnType<typeof start> | undefined;
    function stop(now: number, reset = false) {
      if (active && now < active.end) {
        active.gain.setTargetAtTime(0, now, 0.008);
        active.source.stop(now + 0.045);
      }
      active = undefined;
      // At ×60 a new grove can pass in a fraction of a second. A cut-off
      // source must not retrigger every time the camera crosses a cell.
      next = reset ? 0 : Math.min(next, now + (insect ? 1.2 : 0.85));
    }
    function update(
      now: number, scene: OutdoorScene, exterior: number, dark: number, sampled: boolean,
    ) {
      if (active && now >= active.end) active = undefined;
      // A newly decoded tile may rule out this one position while the
      // rest of the area remains green.
      const lost = sampled && active && !green(scene.vegetation!(spot.x / 69, spot.z / 69));
      if (!patch.strength || lost) {
        stop(now);
        return;
      }
      const warmth = insect ? activity(scene.month) : 1;
      if (!active && now >= next) active = start(now, dark, warmth);
      if (!active) return;
      const { camera, walls, yaw, wet } = scene;
      spot.y = camera.y + active.height;
      locate(spot, camera, yaw, position);
      if (position.m >= 36) {
        stop(now);
        return;
      }
      // Limit facade intersections even at high render frame rates. Never
      // retain the wall map: tiles can disappear during route changes.
      if (!walls || now >= screenAt) {
        shade = acousticScreen(walls, camera, spot, spot.y, insect ? 0.75 : 5.4);
        screenAt = walls ? now + 0.11 : 0;
      }
      const energy = insect
        ? 0.066 * warmth * (0.52 + dark * (1.31 - 0.97 * dark)) * (wet ? 0.09 : 1)
        : 0.029 * (1 - dark * 0.38) * (wet ? 0.62 : 1);
      const distance = clamp((36 - position.m) / 30);
      const gain = energy * patch.strength * distance * exterior * position.facing;
      const hz = 7800 - 6330 * shade;
      const side = position.pan * (1 - 0.4 * shade);
      const level = gain * (1 - 0.69 * shade);
      if (Math.abs(active.hz - hz) > 8) {
        active.cutoff.setTargetAtTime(hz, now, 0.048);
        active.hz = hz;
      }
      if (Math.abs(active.side - side) > 0.003) {
        active.pan.setTargetAtTime(side, now, 0.06);
        active.side = side;
      }
      if (Math.abs(active.level - level) > 0.00003) {
        active.gain.setTargetAtTime(level, now, 0.064);
        active.level = level;
      }
    }
    return { update, stop };
  }
  const leaves = voice(false, field.leaves), insects = voice(true, field.insects);
  let check = 0, refresh = 0, lastX = 0, lastZ = 0;
  return (scene?: OutdoorScene, exterior = 0) => {
    const now = c.currentTime;
    if (!scene?.vegetation || !(exterior > 0) || !Number.isFinite(scene.camera.y)) {
      leaves.stop(now, !scene);
      insects.stop(now, !scene);
      check = refresh = 0;
      return;
    }
    // Work in audio seconds. No catch-up on accelerated playback. Check
    // the local cover at most once per 0.24 s or after a large move.
    if (now < refresh) return;
    refresh = now + 0.044;
    const { x, z } = scene.camera;
    const sampled = now >= check || (x - lastX) ** 2 + (z - lastZ) ** 2 >= 13 ** 2;
    if (sampled) {
      field.survey(scene.camera, scene.vegetation);
      check = now + 0.24;
      lastX = x;
      lastZ = z;
    }
    const dark = clamp(scene.evening || 0);
    leaves.update(now, scene, exterior, dark, sampled);
    insects.update(now, scene, exterior, dark, sampled);
  };
}
