import assert from "node:assert/strict";
import test from "node:test";
import { paintDeadline, watchPaint } from "../drive/start-clock.ts";

test("出発前に画面を離れた時間を除き、見えていた時間を引き継ぐ", () => {
  const wait = paintDeadline(100);
  assert.equal(wait.update(1700, true), 100);
  assert.equal(wait.update(1760, false), undefined);
  assert.equal(wait.update(2600, true), 40);
  assert.equal(wait.update(2620, false), undefined);
  assert.equal(wait.update(6700, true), 20);
  assert.equal(wait.update(6720, true), 0);
});

test("地図・街並み・初回描画に別々の待ち時間を与え、古い通知でタイマーを延ばさない", () => {
  const wait = paintDeadline(100);
  assert.equal(wait.update(30, true), 100);
  assert.equal(wait.update(70, true, 1), 100);
  assert.equal(wait.update(160, true, 2), 100);
  assert.equal(wait.update(220, true, 2), 40);
  assert.equal(wait.update(230, true, 1), 30);
  assert.equal(wait.update(235, true, 3), 100);
  assert.equal(wait.update(330, true, 3), 5);
  assert.equal(wait.update(550, true, 99), 0);
  const other = paintDeadline(100);
  assert.equal(other.update(600, false, 1), undefined);
  assert.equal(other.update(680, false, 2), undefined);
  assert.equal(other.update(2310, true), 100);
  assert.equal(other.update(2330, true, 1), 80);
});

test("表示済み・中止・非表示で待ち時間を解放し、復帰直後は描画完了を優先する", () => {
  const original = Object.fromEntries(
    ["performance", "document", "window", "clearTimeout"].map((key) => [
      key,
      Object.getOwnPropertyDescriptor(globalThis, key),
    ]),
  );
  let now = 0,
    key = 0,
    failures = 0,
    listener;
  const timers = new Map();
  const tick = () => {
    assert.equal(timers.size, 1);
    const [[id, { time, cb }]] = timers;
    timers.delete(id);
    now = time;
    cb();
  };
  try {
    const doc = {
      hidden: false,
      addEventListener(event, cb) {
        assert.equal(event, "visibilitychange");
        assert.equal(listener, undefined);
        listener = cb;
      },
      removeEventListener(_event, cb) {
        if (cb === listener) listener = undefined;
      },
    };
    for (const [name, value] of Object.entries({
      performance: { now: () => now },
      document: doc,
      window: {
        setTimeout(cb, ms) {
          timers.set(++key, { time: now + ms, cb });
          return key;
        },
      },
      clearTimeout: (id) => timers.delete(id),
    }))
      Object.defineProperty(globalThis, name, { value, configurable: true });
    const listen = (ctrl) => watchPaint(ctrl.signal, () => failures++);
    const a = new AbortController();
    const completion = listen(a);
    now = 60000;
    doc.hidden = true;
    listener();
    assert.equal(timers.size, 0);
    now += 5 * 60 * 1000;
    doc.hidden = false;
    listener();
    tick();
    assert.equal(now, 400000);
    assert.equal(failures, 0);
    completion(3);
    tick();
    assert.equal(now, 500000);
    completion(4);
    assert.equal(listener, undefined);
    assert.equal(timers.size, 0);
    a.abort();
    const b = new AbortController();
    const cancelled = listen(b);
    tick();
    b.abort();
    cancelled(1);
    listen(b);
    assert.equal(listener, undefined);
    assert.equal(timers.size, 0);
    assert.equal(failures, 0);
    const c = new AbortController();
    listen(c);
    tick();
    tick();
    assert.equal(failures, 1);
    assert.equal(listener, undefined);
    assert.equal(timers.size, 0);
    c.abort();
  } finally {
    for (const [name, descriptor] of Object.entries(original)) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  }
});
