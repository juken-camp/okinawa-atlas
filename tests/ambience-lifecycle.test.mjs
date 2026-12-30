import assert from "node:assert/strict";
import test from "node:test";
import { ambience } from "../drive/ambience.ts";

// Only model the transport and Web Audio automation calls. No speaker,
// microphone, network, browser or native audio device.
function transport(t, start = "running") {
  const old = new Map();
  const win = new EventTarget(), doc = new EventTarget(), timers = new Map();
  let serial = 0, calls = 0, frames = 0;
  const param = () => ({
    setTargetAtTime(value, at, fade) { calls++; this.last = { value, at, fade }; },
    cancelScheduledValues() { calls++; },
    setValueAtTime(value, at) { calls++; this.last = { value, at }; },
  });
  const node = (extra = {}) => ({ connect(to) { return to; }, disconnect() {}, ...extra });
  const contexts = [];
  class Context {
    currentTime = 0.52;
    state = start;
    destination = node();
    gains = [];
    constructor() { contexts.push(this); }
    change(state) { this.state = state; this.onstatechange?.(); }
    async resume() {}
    async suspend() { this.change("suspended"); }
    async close() { this.change("closed"); }
    createGain() { const gain = param(); this.gains.push(gain); return node({ gain }); }
    createDynamicsCompressor() {
      return node({ threshold: {}, knee: {}, ratio: {}, attack: {}, release: {} });
    }
    createBuffer(_, n, rate) {
      return { duration: n / rate, getChannelData: () => new Float32Array(n) };
    }
    createBufferSource() { return node({ playbackRate: param(), start() {}, stop() {} }); }
    createBiquadFilter() { return node({ frequency: param(), Q: {} }); }
    createStereoPanner() { return node({ pan: param() }); }
  }
  win.AudioContext = Context;
  win.setTimeout = (fn, delay) => { timers.set(++serial, { fn, delay }); return serial; };
  const clearTimeout = id => timers.delete(id);
  for (const [key, value] of Object.entries({ window: win, document: doc, AudioContext: Context, clearTimeout })) {
    old.set(key, globalThis[key]);
    globalThis[key] = value;
  }
  t.after(() => {
    for (const [key, value] of old) {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
  });
  const label = { textContent: "音なし" };
  const button = { querySelector: () => label, setAttribute(k, v) { this[k] = v; } };
  const sound = ambience(button, () => frames++);
  function play() {
    Object.assign(sound.scene, { moving: true, metres: 23, speed: 42 });
    sound.update();
  }
  function finish() {
    for (const [key, timer] of timers) if (timers.delete(key)) timer.fn();
  }
  return { win, doc, sound, button, label, contexts, timers, finish, play,
    tap: () => button.onclick(), calls: () => calls, frames: () => frames };
}

test("音は初期オフ。音量が下がる間に再び有効にしても古いタイマーで切れない", t => {
  const h = transport(t);
  h.sound.update();
  assert.equal(h.contexts.length, 0);
  h.tap(); h.play();
  const [c] = h.contexts;
  assert.ok(c.gains[0].last.value > 0);
  h.tap();
  assert.equal(h.sound.scene, undefined);
  assert.equal(h.button["aria-pressed"], "false");
  assert.equal(h.label.textContent, "音なし");
  assert.equal(c.state, "running");
  assert.equal(c.gains[0].last.value, 0);
  const { delay } = h.timers.values().next().value;
  assert.ok(delay >= c.gains[0].last.fade * 4000 && delay <= 180);
  h.tap(); h.play(); h.finish();
  assert.equal(h.contexts.length, 1);
  assert.equal(c.state, "running");
  assert.equal(h.button["aria-pressed"], "true");
  h.sound.close();
  assert.equal(h.sound.scene, undefined);
  assert.equal(c.state, "running");
  h.finish();
  assert.equal(c.state, "closed");
});

test("割り込み中のフレームで音を予約せず、再開時は車内音を徒歩に持ち越さない", t => {
  const h = transport(t);
  h.tap(); h.play();
  const [c] = h.contexts;
  c.change("interrupted");
  const writes = h.calls(), frames = h.frames();
  for (let i = 0; i < 120; i++) {
    Object.assign(h.sound.scene, { walk: true, speed: 5, stepPhase: i * 0.2 });
    h.sound.update();
  }
  assert.equal(h.calls(), writes);
  assert.deepEqual(c.gains[0].last, { value: 0, at: c.currentTime });
  assert.ok(c.gains[1].last.at >= c.currentTime + 0.006);
  c.change("running");
  assert.ok(h.frames() > frames);
  h.sound.update();
  assert.ok(c.gains[0].last.value > 0);
  c.change("closed");
  assert.equal(h.sound.scene, undefined);
  assert.equal(h.button["aria-pressed"], "false");
  h.tap();
  assert.equal(h.contexts.length, 2);
  h.play();
  h.doc.dispatchEvent(new Event("webglcontextlost"));
  assert.equal(h.contexts[1].state, "closed");
});

test("初回の再生許可待ち、非表示、停止、離脱では音の予約と解放が重複しない", t => {
  const h = transport(t, "suspended");
  h.tap(); h.play();
  const [c] = h.contexts;
  assert.equal(h.calls(), 0);
  c.change("running");
  h.play();
  h.doc.hidden = true;
  h.doc.dispatchEvent(new Event("visibilitychange"));
  h.sound.mute();
  assert.equal(h.timers.size, 1);
  c.change("interrupted");
  assert.deepEqual(c.gains[0].last, { value: 0, at: c.currentTime });
  h.finish();
  assert.equal(c.state, "suspended");
  h.tap();
  assert.equal(c.state, "closed");
  h.tap();
  const second = h.contexts[1];
  second.change("running");
  h.doc.hidden = false;
  h.play(); h.tap();
  h.win.dispatchEvent(new Event("pagehide"));
  assert.equal(second.state, "closed");
  assert.equal(h.timers.size, 0);
});
