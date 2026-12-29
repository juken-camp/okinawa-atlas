import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import {
  fixtureIndex,
  dimensions,
  nearbyFixtures,
  fittedFixtures,
} from "../drive/furniture-sites.ts";
import { protectedLand } from "../drive/cover.ts";
import { plantingClearance } from "../drive/tree-lines.ts";
const rows = JSON.parse(gunzipSync(readFileSync("public/amenities.bin")));
const point = {
  x: 0,
  z: 0,
  yaw: 0,
  directed: false,
  kind: "自販機",
  seed: 3,
  features: 0,
};
function scene(p = {}) {
  return {
    compact: true,
    ground: () => 2,
    surface: () => undefined,
    blocked: () => false,
    reserved: () => false,
    underground: () => false,
    clear: () => true,
    occupy: () => {},
    ...p,
  };
}
function fit(all, overrides = {}, ox = 0, oz = 0) {
  const site = scene(overrides);
  return fittedFixtures(nearbyFixtures(all, ox, oz, site.compact), site);
}
test("設備の検索用座標を保持し、登録方位と推定を混ぜずに世界座標へ変換", () => {
  const wanted = [
    ["自販機", 612, 5, 554, 559],
    ["ポスト", 162, 13, 141, 150],
    ["ベンチ", 484, 7, 450, 457],
  ];
  for (const [kind, n, bearing, estimated, usable] of wanted) {
    const src = rows.filter((r) => r[0] === kind);
    assert.equal(src.length, n);
    assert.equal(src.filter((r) => r[5] >= 0).length, bearing);
    assert.equal(src.filter((r) => r[6] >= 0).length, estimated);
    assert.equal(fixtureIndex(src).length, usable);
    for (const a of src) {
      const [, lon, lat, , , direct, hint, tag] = a;
      assert.ok(Number.isInteger(hint) && hint >= -1 && hint < 360);
      assert.ok(direct < 0 || hint === -1);
      const [q] = fixtureIndex([a]);
      if ((direct < 0 && hint < 0) || (kind === "ポスト" && tag === 1)) {
        assert.equal(q, undefined);
        continue;
      }
      assert.ok(
        Math.abs(lon - (((3504 + q.x / 8832) / 4096) * 360 - 180)) < 1e-8,
      );
      assert.ok(
        Math.abs(
          lat -
            (Math.atan(Math.sinh((1 - (1736 + q.z / 8832) / 2048) * Math.PI)) *
              180) /
              Math.PI,
        ) < 1e-8,
      );
      assert.equal(q.directed, direct >= 0);
      assert.ok(
        Math.abs(
          180 - (q.yaw * 180) / Math.PI - (direct >= 0 ? direct : hint),
        ) < 1e-7,
      );
      assert.equal(q.features, tag);
    }
  }
  const benches = rows.filter((q) => q[0] === "ベンチ");
  assert.equal(benches.filter((q) => (q[7] & 3) === 2).length, 128);
  assert.equal(benches.filter((q) => q[7] & 28).length, 85);
  assert.equal(benches.filter((q) => q[7] >> 5).length, 55);
  assert.equal(
    fixtureIndex([
      ["水飲み場", 127, 26, 0, "", 0],
      ["自販機", 128, 26, 0, "", -1],
      ["自販機", 127, 26, 0, "", 360],
    ]).length,
    0,
  );
  const [p] = fixtureIndex([["自販機", 127, 26, 0, "", 90, 245]]);
  assert.ok(Math.abs(Math.sin(p.yaw) - 1) < 1e-9 && p.directed);
  assert.ok(
    Math.abs(
      dimensions({ ...point, kind: "ベンチ", features: 2 << 5 }).width - 1.18,
    ) < 1e-10,
  );
  assert.equal(
    dimensions({ ...point, kind: "ベンチ", features: 8 << 5 }).width,
    3.3,
  );
});
test("水域・区画・壁ぎわ・歩行者・車道・傾斜・地下を確認し、通過できる位置を残す", () => {
  const o = [point];
  const corridor = plantingClearance([
    { x: -6, z: 4, w: 4, eyeX: -6, eyeZ: 1 },
    { x: 6, z: 4, w: 4, eyeX: 6, eyeZ: 1 },
  ]);
  for (const invalid of [
    { clear: corridor },
    { blocked: () => true },
    { blocked: (_x, z, r) => z > 0.68 && r > 0.3 },
    { reserved: (x, z) => x < -0.49 && z > 0 },
    { reserved: (x, z) => Math.abs(x) < 0.2 && z > 0.36 },
    { surface: (x) => (x > 0 ? 2.1 : undefined) },
    { ground: () => NaN },
    { underground: () => true },
  ])
    assert.deepEqual(
      fit(o, { ...invalid, occupy: () => assert.fail("rejected site") }),
      [],
    );
  const [valid] = fit(o, { surface: (x) => 1 + x * 0.05 });
  assert.equal(valid.surfaceY, 1);
  assert.ok(valid.y > 1 && valid.y < 1.04);
  const land = protectedLand();
  land.add([[-10, -10, 10, -10, 10, 10, -10, 10]], 0.55, "rightOfWay");
  land.add([[0, -3, 4, -3, 4, 3, 0, 3]], 1.45);
  assert.equal(land.contains(-1, 0, true), true);
  assert.equal(land.contains(-1, 0, true, true), false);
  assert.equal(land.contains(-0.59, 0, true, true), true);
  assert.equal(land.contains(2, 0, true, true), true);
  assert.equal(land.contains(-2, 0, false, true), true);
});
test("隣り合う台を分け、斜めの重なりを除いても移動で優先順位が入れ替わらない", () => {
  const a = { ...point, directed: true, x: -0.7, seed: 45 };
  const b = { ...point, x: 0.47 };
  const c = { ...point, seed: 62, x: 0.09, yaw: 1.1 };
  for (const offset of [-5, 0, 5]) {
    const got = fit([b, c, a], {}, offset);
    assert.deepEqual(got.map((t) => t.seed).sort(), [45]);
    assert.equal(fit([a, b], {}, offset).length, 1);
    const outside = { ...b, x: 0.52 };
    assert.equal(fit([a, outside], {}, offset).length, 2);
  }
  const busy = [];
  const seats = Array.from({ length: 32 }, (_, i) => ({
    ...point,
    kind: "ベンチ",
    x: 2 * i,
    seed: 155 - i,
  }));
  assert.equal(fit(seats, { occupy: (x, z) => busy.push([x, z]) }).length, 14);
  assert.ok(busy.length > 14 && busy.every(([x]) => x <= 27));
  assert.equal(fit(seats, { compact: false }).length, 24);
  assert.equal(fit([{ ...point, x: 94 }]).length, 0);
  assert.equal(fit([{ ...point, x: 94 }], { compact: false })[0].near, false);
  assert.equal(fit([{ ...point, x: 130 }], { compact: false }).length, 0);
});
