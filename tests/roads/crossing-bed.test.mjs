import test from "node:test";
import assert from "node:assert/strict";
import { crossingBed } from "../../scripts/roads/crossing-bed.mjs";
import { accessRoutes, exitRoutes } from "../../scripts/roads/shore-routes.mjs";

for (const routes of [exitRoutes, accessRoutes]) {
  test(
    routes()[0].id + " の横断路と歩道を車道の縁で分け、往復とも幅と模様を保つ",
    async () => {
      const checks = [];
      for (const c of routes()) {
        const q = await crossingBed(c);
        const note = JSON.stringify(q);
        assert.equal(q.n, 1148, note);
        assert.equal(q.missing, 0, note);
        assert.equal(q.axis, q.n, note);
        assert.equal(q.masked, 0, note);
        assert.ok(q.road >= 420 && q.road <= 430, note);
        assert.ok(q.outside <= 5, note);
        assert.equal(q.sunk, 0, note);
        assert.equal(q.registered, q.slabs, note);
        assert.equal(q.unbounded, 0, note);
        assert.ok(q.graphApproach > 450, note);
        assert.ok(q.u[1] < 0.006 && q.u[3] < 0.16, note);
        assert.ok(q.v[2] < 0.04 && q.v[3] < 0.05, note);
        assert.ok(q.margin[3] < 0.01, note);
        assert.ok(q.gap[3] < 0.055, note);
        checks.push([q.n, q.axis, q.road, q.registered, q.radius]);
      }
      assert.deepEqual(checks[0], checks[1]);
    },
  );
}
