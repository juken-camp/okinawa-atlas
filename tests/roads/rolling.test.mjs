import { test } from "node:test";
import assert from "node:assert/strict";
import { courses } from "../../scripts/roads/courses.mjs";
import { throughRoutes } from "../../scripts/roads/tunnel-routes.mjs";
import { rolling } from "../../scripts/roads/rolling.mjs";
const list = [...courses, ...throughRoutes()];
for (const [id, a, b] of [
  ["nago", 594, 793],
  ["shuri", 1716, 1848],
  ["coast-walk-rev", 9966, 10164],
]) {
  test(id + " 視界が更新されても今立っている歩道を変えない", async () => {
    const c = list.find((c) => c.id === id);
    const s = await rolling(c, a, b);
    assert.ok(s.n > 30);
    assert.equal(s.flip, 0, JSON.stringify(s.first));
    assert.ok(s.max < 0.01, "同地点の変位 " + s.max);
    assert.ok(s.y < 0.01);
  });
}

import { walkingSide } from "../../scripts/roads/walking-side.mjs";
test("名護の歩道から地下道へ移る両端でも横寄せの速度を保つ", async () => {
  const r = await walkingSide(list.find((c) => c.id === "nago"));
  assert.equal(r.big, 0, "最大の移動量 " + r.max);
  assert.ok(r.max < 0.34);
});
test("国頭の一方だけに確認できる歩道で、無関係な角の記録を拾わない", async () => {
  const r = await walkingSide(list.find((c) => c.id === "coast-walk-rev"));
  assert.ok(r.plan && r.one > 4500);
  assert.ok(r.same > r.one * 0.95, r.same + "/" + r.one);
  assert.ok(r.over > r.one * 0.93, r.over + "/" + r.one);
  assert.deepEqual(r.unsupported, []);
  assert.ok(r.changes.every(([, kind]) => kind === "paint"));
  assert.ok(r.changes.length <= 6);
  assert.ok(r.bytes < 12000);
});

test("広域の歩道情報が欠けても窓の移動で反対側に跳ばない", async () => {
  const r = await rolling(
    list.find((c) => c.id === "coast-walk-rev"),
    9966,
    10164,
    66,
    { offline: ["roads/a1/"] },
  );
  assert.equal(r.status, "fallback");
  assert.equal(r.flip, 0);
  assert.equal(r.moved, 0);
});
