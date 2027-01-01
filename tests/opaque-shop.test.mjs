import test from "node:test";
import assert from "node:assert/strict";
import { lowWindows } from "../drive/window-wash.ts";
import { counterPlan, displayLamps } from "../drive/storefront-plan.ts";

test("店舗の無窓壁に架空の窓明かりを足さず、ショーウインドーの光は残す", () => {
  const style = { family: 1, edge: 0, entrance: 0, industrial: false };
  const ring = [
    { x: -19, y: -12 },
    { x: 19, y: -12 },
    { x: 19, y: 12 },
    { x: -19, y: 12 },
  ];
  const shell = { ring, style, sign: 1, height: 7, floor: 0, rise: 0, seed: 2387 };
  const lights = (b) => lowWindows({ x: 0, z: 0, buildings: [b] });
  assert.ok(lights(shell).length > 0);
  assert.deepEqual(lights({ ...shell, style: { ...style, parapet: true } }), []);
  const store = { kind: "market", parapet: true };
  const plan = counterPlan(store, shell.seed, 15.4, 2, 7, 0);
  const lamps = displayLamps(plan, 0, 0, -12, Math.PI);
  assert.equal(lamps.length, 3);
  assert(lamps.every((p) => p.power > 0 && p.z < -12));
});
