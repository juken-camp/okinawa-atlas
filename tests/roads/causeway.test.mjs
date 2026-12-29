import { test } from "node:test";
import assert from "node:assert/strict";
import { causeway } from "../../scripts/roads/causeway.mjs";
import { causewayRoutes } from "../../scripts/roads/bridge-routes.mjs";
for (const c of causewayRoutes())
  test(c.id + " 両方向の車道、外側歩道と共用の主塔・橋脚", async () => {
    const list = await causeway(c);
    assert.equal(list.length, 2);
    for (const r of list) {
      const label = JSON.stringify(r);
      assert.ok(r.alignment < 0.58, label);
      assert.ok(r.centres >= 100, label);
      assert.equal(r.below, 0, label);
      assert.ok(r.low > 7.8, label);
      assert.ok(Math.abs(r.peak - r.target) < 0.09, label);
      assert.ok(r.widthError < 0.01, label);
      assert.ok(r.walkError < 0.15, label);
      assert.equal(r.miss, 0, label);
      assert.ok(r.minOther > 7.7, label);
      assert.ok(r.difference < 0.17, label);
      assert.ok(r.peakGrade < 10, label);
      assert.equal(r.piers, r.supports, label);
      assert.equal(r.wires, r.name === "henza" ? 32 : 0, label);
      if (r.name === "henza")
        assert.ok(Math.abs(r.top - r.target - 45.3) < 0.05, label);
    }
  });
