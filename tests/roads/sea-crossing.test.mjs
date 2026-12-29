import assert from "node:assert/strict";
import { test } from "node:test";
import { beamFootings } from "../../scripts/roads/beam-feet.mjs";
import { channelDecks } from "../../scripts/roads/bridge-shell.mjs";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { shoreRoutes } from "../../scripts/roads/shore-routes.mjs";
import { shoreContact } from "../../scripts/roads/shore-contact.mjs";

for (const [id, metres, count] of [
  ["shore-itoman-car", 405, 700],
  ["shore-tomigusuku-walk", 1205, 1200],
]) {
  test(
    id + " 交差点から海上まで高架を連続させ、合流部に高欄を残さない",
    async () => {
      const c = shoreRoutes().find((r) => r.id === id);
      await inspectCourse(
        { ...c, metres },
        async (ctx) => {
          const t = metres / ctx.length;
          await ctx.update(t);
          // Include low decks which have already sunk almost to sea level.
          // Restrict neither by their height nor by the new structure range.
          const rows = channelDecks(ctx, metres, 150, true);
          assert.ok(rows.length >= count, rows.length);
          for (const r of rows) {
            assert.ok(r.y > 5.2, JSON.stringify(r));
            assert.ok(r.gap > 0.03 && r.gap < 0.17, JSON.stringify(r));
            assert.ok(r.rise != null && r.rise < 0.003, JSON.stringify(r));
          }
          const open = shoreContact(ctx, t, 80).open.filter((p) => p[5] > 0.65);
          assert.deepEqual(open, []);
          const feet = beamFootings(ctx, metres);
          assert.ok(feet.length >= 10);
          for (const pier of feet)
            assert.ok(pier.peak < 0, JSON.stringify(pier));
        },
        { trackArms: true },
      );
    },
  );
}
