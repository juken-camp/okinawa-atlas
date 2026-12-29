import { test } from "node:test";
import assert from "node:assert/strict";
import { shoreRoutes } from "../../scripts/roads/shore-routes.mjs";
import { shellReport } from "../../scripts/roads/bridge-shell.mjs";
import { Vector3 } from "three";
import { roadGeometry } from "../../drive/roads/ribbon.ts";
import { registerShore } from "../../drive/roads/foreshore.ts";
import { network } from "../../drive/roads/network.ts";
import { BRIDGE } from "../../drive/street-profile.ts";

for (const [id, m] of [
  ["shore-kume-e-car", 355],
  ["shore-central-walk", 50],
]) {
  test(id + " 水路の上に見える周辺橋の舗装を床版で支える", async () => {
    const r = await shellReport(
      shoreRoutes().find((c) => c.id === id),
      m,
    );
    assert.ok(r.n >= 45, JSON.stringify(r));
    assert.ok(r.floor > 0.03, JSON.stringify(r));
    assert.equal(r.open, 0, JSON.stringify(r));
    assert.equal(r.poke, 0, JSON.stringify(r));
  });
}

test("橋属性・汀線・両岸を確認し、歩行線や別の桁と重ねない", async () => {
  const { buildBranches } = await import("../../drive/roads/branches.ts");
  const { channelSoffits } = await import("../../drive/roads/viaduct.ts");
  const { Details } = await import("../../drive/roads/details.ts");
  function check({
    bits = BRIDGE,
    layer = 1,
    tide = true,
    stop = 2.15,
    high = true,
    occupied = false,
    graded = false,
    fork = false,
  } = {}) {
    const height = (x, z) =>
      high ? 0.14 + (x - 1.5) * 0.08 + (z - 1.5) * 0.03 : 0;
    const g = roadGeometry(
      (t) => new Vector3(0.5 + 2 * t, 0, 1),
      138,
      false,
      height,
    );
    if (tide) {
      const coast = [];
      for (let i = -2; i < 5; i++) coast.push(i, 1.3, 1, 0, i + 1, 1.9, -1, 0);
      registerShore(g, 138, new Map([["inlet", { coast }]]));
    }
    const e = [7, 1.5, 1.15, 1.5, stop, bits, { layer }];
    const rows = [
      [7, 1.45, 0.72, 1.5, 1.15, 0],
      e,
      [7, 1.5, stop, 1.58, 2.5, 0],
    ];
    if (fork) rows.push([7, 1.5, 1.15, 1.9, 1.15, 0]);
    const samples = occupied
      ? [{ x: 1.54, z: 1.45, width: 1.8, vergeL: 0.16, vergeR: 0.16 }]
      : [];
    const levels = graded ? { grade: () => 0.16 } : undefined;
    const branch = buildBranches(
      [e],
      network(rows),
      samples,
      g,
      height,
      levels,
    );
    const steel = new Details(1, 1);
    const n = channelSoffits(steel, branch);
    assert.equal(!!n, steel.faces.length > 0);
    branch.dispose();
    g.dispose();
    return n;
  }
  assert.equal(check(), 1);
  for (const option of [
    { bits: 0 },
    { layer: 0 },
    { tide: false },
    { stop: 1.8 },
    { high: false },
    { occupied: true },
    { graded: true },
    { fork: true },
  ]) {
    assert.equal(check(option), 0, JSON.stringify(option));
  }
});
