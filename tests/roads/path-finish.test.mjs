import assert from "node:assert/strict";
import { test } from "node:test";
import { pavement } from "../../scripts/roads/path-finish.mjs";
import {
  accessRoutes,
  shoreRoutes,
} from "../../scripts/roads/shore-routes.mjs";

for (const c of accessRoutes()) {
  for (const end of [true, false]) {
    test(
      c.id +
        " " +
        (end ? "到着" : "出発") +
        "で歩道の高さ・有効幅・石板の向きが連続する",
      async () => {
        const data = await pavement(c, end);
        const q = data.joint;
        const info = JSON.stringify(q);
        // Six metres of actual overlap, 48 sections and seven points
        // across each one. Use separate transects between the surfaces.
        assert.equal(q.samples, 336, info);
        assert.equal(q.covered, q.samples, info);
        assert.ok(q.drop[0] > 0.01 && q.drop[3] < 0.024, info);
        assert.ok(q.u[3] < 0.009 && q.v[3] < 0.032, info);
        assert.ok(q.edge[3] < 0.01, info);
        assert.equal(q.count, 1440, info);
        assert.equal(q.ledge, 0, info);
        const a = data.rows.find((r) => r.d === -0.1),
          b = data.rows.find((r) => r.d === 0.1);
        assert.ok(Math.abs(a.active - b.walk) < 0.024, info);
        assert.ok(
          b.continuation[0] >= -1.03 && b.continuation[0] <= -0.97,
          info,
        );
        assert.ok(b.continuation[1] <= 1.03 && b.continuation[1] >= 0.97, info);
        assert.equal(b.ribbon, null, info);
        assert.ok(
          data.rows
            .filter((r) => r.d > 0.1 && r.d < 8)
            .every((r) => r.walk !== null),
        );
      },
    );
  }
}

test("海中道路の車道を歩く位置に独立歩道の仕上げを移さない", async () => {
  const c = shoreRoutes().find((c) => c.id === "shore-uruma-walk");
  for (const end of [true, false]) {
    const data = await pavement(c, end);
    assert.equal(data.joint.covered, 0);
    const a = data.rows.find((r) => r.d === -0.1),
      b = data.rows.find((r) => r.d === 0.1);
    assert.ok(a.active !== null && b.side !== null);
    assert.equal(b.walk, null);
  }
});
