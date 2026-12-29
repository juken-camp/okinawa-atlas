import { test } from "node:test";
import assert from "node:assert/strict";
import { BRIDGE } from "../../drive/street-profile.ts";
import {
  waterIntervals,
  openWaterForks,
} from "../../drive/roads/water-crossing.ts";

test("海に落ちる高架でも島と盛土、登録済みの橋や別の層に拘束を広げない", () => {
  const link = {
    a: { x: 0, z: 0 },
    dx: 1,
    dz: 0,
    detail: { layer: 1 },
    bits: BRIDGE,
    metres: 72,
  };
  const shore = (x) => (x * 69 > 68 ? -2 : 4);
  const island = (x) => (Math.abs(x * 69 - 36) < 7 ? 4 / 69 : 0);
  const spans = waterIntervals(link, shore, island);
  assert.equal(spans.length, 2);
  assert.ok(spans[0].m + spans[0].span < 30);
  assert.ok(spans[1].m - spans[1].span > 42);
  assert.ok(spans[1].m + spans[1].span < 68);
  for (const patch of [
    { bits: 0 },
    { structure: {} },
    { fill: true },
    { detail: { layer: 0 } },
    { detail: { layer: -1 } },
  ]) {
    assert.deepEqual(waterIntervals({ ...link, ...patch }, shore, island), []);
  }
  assert.deepEqual(
    waterIntervals(
      link,
      (x) => (Math.abs(x * 69 - 14.4) < 1 ? 1 : -1),
      () => 0,
    ),
    [],
  );
});

test("海上ランプの実接続と同層を確認し、進行方向を逆転すると開口側も入れ替える", () => {
  const start = { links: [] },
    other = () => ({ links: [] });
  const main = {
    a: start,
    b: other(),
    dx: 1,
    dz: 0,
    width: 9,
    metres: 90,
    detail: { layer: 1 },
  };
  const branch = { ...main, b: other(), dx: 0.96, dz: 0.28, width: 6.5 };
  const reverse = { ...main, a: main.b, b: start, dx: -1 };
  function run(e, q, include = true) {
    start.links = [e, q, {}];
    const rows = new Uint8Array(16);
    openWaterForks(new Set(include ? [e, q] : [e]), new Map([[e, rows]]));
    return rows;
  }
  const first = run(main, branch);
  assert.equal(first[0], 2);
  assert.equal(first.at(-1), 0);
  assert.deepEqual(
    run(reverse, branch),
    first
      .slice()
      .reverse()
      .map((n) => (n ? 1 : 0)),
  );
  for (const patch of [
    { dx: -0.96 },
    { detail: { layer: 2 } },
    { dx: 0, dz: 1 },
  ]) {
    assert.ok(!run(main, { ...branch, ...patch }).some(Boolean));
  }
  assert.ok(!run(main, branch, false).some(Boolean));
});
