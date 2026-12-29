import assert from "node:assert/strict";
import test from "node:test";
import { causewayRoutes } from "../../scripts/roads/bridge-routes.mjs";
import {
  landingRoutes,
  shoreRoutes,
} from "../../scripts/roads/shore-routes.mjs";
import { entryReport } from "../../scripts/roads/entry-contact.mjs";

for (const [id, sites] of [
  ["shore-uruma-walk", [650, 850]],
  ["shore-uruma-car-rev", [4095]],
  ["causeway-car", [1885, 1950]],
  ["causeway-walk-rev", [2275, 2340]],
])
  test(
    id + " 盛土の進入路で歩道線が途切れても横断部分の両側に地盤がある",
    async () => {
      const c = [
        ...causewayRoutes(),
        ...shoreRoutes(),
        ...landingRoutes(),
      ].find((q) => q.id === id);
      const r = await entryReport(c, sites);
      const label = JSON.stringify(r);
      assert.ok(r.near >= 100 * sites.length, label);
      assert.ok(r.check >= 16 * sites.length, label);
      assert.equal(r.high, 0, label);
      assert.equal(r.low, 0, label);
      assert.equal(r.tail, 0, label);
    },
  );
