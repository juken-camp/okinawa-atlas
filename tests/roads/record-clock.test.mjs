import test from "node:test";
import assert from "node:assert/strict";
import { installProbe } from "../../scripts/roads/probe.mjs";

test("走行時の仮想時計は同じ描画を待つ間に進まず、停止中は実時刻を使う", () => {
  const saved = Math.random;
  const globals = { window: {}, parent: {}, requestAnimationFrame: (cb) => cb };
  const prior = Object.keys(globals).map((k) =>
    Object.getOwnPropertyDescriptor(globalThis, k),
  );
  try {
    Object.assign(globalThis, globals);
    installProbe(7);
    const state = window.roadProbe;
    const frame = (stamp) => window.requestAnimationFrame((t) => t)(stamp);
    assert.equal(frame(12), 12);
    assert.equal(frame(30), 30);
    state.steps = 3;
    state.delta = 200;
    assert.equal(frame(45), 230);
    assert.equal(frame(63), 230); // no completed render
    state.rows.push({});
    state.steps--;
    assert.equal(frame(63), 230); // second callback in the same frame
    assert.equal(frame(81), 430);
    assert.equal(frame(94), 430);
    assert.equal(frame(121), 430);
    state.rows.push({});
    state.steps--;
    assert.equal(frame(132), 630);
    state.steps = 0;
    assert.equal(frame(678), 678);
    assert.equal(frame(710), 710);
  } finally {
    Math.random = saved;
    Object.keys(globals).forEach((k, i) => {
      if (prior[i]) Object.defineProperty(globalThis, k, prior[i]);
      else delete globalThis[k];
    });
  }
});
