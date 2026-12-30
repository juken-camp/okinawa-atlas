import test from "node:test";
import assert from "node:assert/strict";
import { spatial } from "../drive/ambience.ts";
import { activity, contour, outdoorField, outdoorLayer } from "../drive/outdoor-sound.ts";

function seeded(seed = 128) {
  return () => ((seed = Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
}
const camera = { x: 0, y: 1.65, z: 0 };
const grove = { camera, yaw: 0, wet: false, month: 7, vegetation: () => 2 };

test("地面と同じ座標の近傍を読み、道路を挟む緑地の中から音の位置を選ぶ", () => {
  const field = outdoorField(seeded());
  let sampled = 0;
  const cover = (x, z) => {
    assert.ok(Number.isInteger(x * 8 - 0.5) && Number.isInteger(z * 8 - 0.5));
    assert.ok(Math.hypot(x * 69, z * 69) < 29);
    sampled++;
    return Math.abs(x) > 0.13 ? 2 : 0;
  };
  field.survey(camera, cover);
  assert.ok(sampled > 8 && sampled <= 49);
  for (const spot of [field.leaves, field.insects]) {
    assert.ok(spot.strength > 0 && spot.strength < 1);
    assert.ok(Math.abs(spot.x) > 0.13 * 69);
  }
  for (const n of [0, undefined, 255, 80, NaN]) {
    field.survey(camera, () => n);
    assert.equal(field.leaves.strength + field.insects.strength, 0);
  }
  field.survey({ ...camera, x: Infinity }, () => assert.fail("invalid tile lookup"));
  assert.equal(field.leaves.strength + field.insects.strength, 0);
  field.survey(camera, (x, z) => x === 0.0625 && z === 0.0625 ? 2 : 0);
  assert.equal(field.leaves.strength + field.insects.strength, 0);
  const leafy = [1, 4, 2].map((v) => {
    field.survey(camera, () => v);
    return field.leaves.strength;
  });
  assert.ok(0 < leafy[0] && leafy[0] < leafy[1] && leafy[1] < leafy[2]);
});

test("冬と夏、日中・薄暮・夜の違いをつけ、各断片の両端は無音", () => {
  assert.ok(activity(1) < activity() && activity() < activity(7));
  assert.equal(activity(13), activity());
  const counts = [];
  for (const dark of [0, 0.4, 1]) {
    const curve = new Float32Array(512);
    contour(curve, 1, true, dark, seeded());
    assert.equal(curve[0], 0);
    assert.equal(curve.at(-1), 0);
    assert.ok(curve.every(v => v >= 0 && v <= 1.36));
    counts.push(curve.filter((v, i) => v >= 0.24 && curve[i - 1] < 0.24).length);
  }
  assert.ok(counts[0] > counts[1] && counts[1] > counts[2] && counts[2] > 4);
});

// Capture scheduling separately from the actual OfflineAudioContext PCM
// comparisons. Deliberately expose no oscillators, downloads or timers.
function capture() {
  const events = [], pans = [], draws = [];
  const param = () => ({
    setTargetAtTime(v) { this.value = v; },
    setValueCurveAtTime(curve) { draws.push(curve.slice()); },
  });
  const node = { connect: n => n, disconnect() {} };
  const context = {
    currentTime: 0,
    createBufferSource() {
      return {
        ...node,
        start(when, offset, length) {
          events.push(this);
          Object.assign(this, { when, offset, length });
        },
        stop(at) { this.stopAt = at; },
      };
    },
    createGain: () => ({ ...node, gain: param() }),
    createBiquadFilter: () => ({ ...node, Q: param(), frequency: param() }),
    createStereoPanner() {
      const pan = param();
      pans.push(pan);
      return { ...node, pan };
    },
  };
  const update = outdoorLayer(context, node, { duration: 4 }, spatial, seeded());
  function at(t, scene, amount = 1) {
    context.currentTime = t;
    update(scene, amount);
  }
  return { events, pans, draws, at };
}

test("屋内・不明・上空で待機し、回転・停止・再開・樹林消失時の再生を切り替える", () => {
  const { at, events, pans } = capture();
  const scene = { ...grove, vegetation: x => x > 0 ? 2 : 0 };
  at(0);
  at(0.1, scene, 0);
  at(0.2, { ...scene, vegetation: undefined });
  at(0.3, { ...scene, vegetation: () => 0 });
  assert.equal(events.length + pans.length, 0);
  at(0.6, scene);
  assert.equal(events.length, 2);
  assert.ok(pans.every(p => p.value > 0));
  at(0.66, { ...scene, yaw: Math.PI });
  assert.ok(pans.every(p => p.value < 0));
  at(0.68);
  assert.ok(events.every(e => e.stopAt < 0.73));
  at(0.7, scene);
  assert.equal(events.length, 4);
  at(0.91, { ...scene, vegetation: undefined });
  assert.ok(events.slice(2).every(e => e.stopAt < 0.96));
});

test("読込中の植生や外壁が消えても古い区画を再生・参照しない", () => {
  const { at, events } = capture();
  let reads = 0;
  const walls = {
    origin: { x: 0, y: 0, z: 0 },
    get faces() { reads++; return new Float32Array(0); },
  };
  at(0, { ...grove, walls, vegetation: x => x > 0 ? 2 : 0 });
  assert.equal(reads, 2);
  at(0.26, { ...grove, vegetation: x => x < 0 ? 2 : 0 });
  assert.equal(reads, 2);
  assert.equal(events.length, 2);
  assert.ok(events.every(e => e.stopAt > 0.26 && e.stopAt < 0.31));
  at(0.45, grove);
  assert.equal(events.length, 2);
});

test("高速移動や遅いフレームで連打せず、同じ音源を同時に反復しない", () => {
  for (const metres of [0, 24]) {
    const { events, draws, at } = capture();
    const scene = { ...grove, camera: { ...camera } };
    for (let i = 0; i < 60 * 24; i++) {
      scene.camera.z += metres;
      at(i / 60, scene);
    }
    assert.ok(events.length >= 8 && events.length < 51);
    assert.equal(new Set(events.map(e => e.offset)).size, events.length);
    assert.notDeepEqual(draws[0], draws[2]);
    for (const e of events) {
      assert.ok(e.offset >= 0 && e.offset + e.length <= 4);
      assert.ok(!e.loop);
    }
    const count = events.length;
    at(2400, scene);
    assert.ok(events.length <= count + 2);
  }
});
