import test from "node:test";
import assert from "node:assert/strict";
import { entryGround } from "../../scripts/roads/driveway-seam.mjs";

for (const shared of [false, true])
  for (const m of [850, 974]) {
    test(`海中道路${m} m、${shared ? "共有" : "既定"}地形で土が乗入れ部になじみ、車道と歩道の下に収まる`, async () => {
      const rows = await entryGround(m, 0.11, shared);
      assert.deepEqual(
        rows.map((q) => q.n),
        [0, 2],
      );
      for (const q of rows) {
        const note = JSON.stringify(q);
        assert.ok(q.count > 850, note);
        assert.equal(q.step, 0, note);
        assert.ok(q.peak.delta < 0.065, note);
        assert.equal(q.buried, 0, note);
        assert.equal(q.over, 0, note);
        const box = q.around;
        assert.ok(box.paved > 11000 && box.paths > 1000, note);
        assert.equal(box.lift, 0, note);
        assert.equal(box.cover, 0, note);
        assert.ok(box.clear > 0.045, note);
        assert.ok(box.room > 0.08, note);
      }
    });
  }
