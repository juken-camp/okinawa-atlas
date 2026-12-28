import { test } from "node:test";
import assert from "node:assert/strict";
import { gunzipSync } from "node:zlib";
import { readFileSync, readdirSync } from "node:fs";
import { runModel, segment, testPath } from "../../scripts/roads/model.mjs";
import { BRIDGE, NO_WALK } from "../../drive/street-profile.ts";
import tiles from "../../drive/roads/tiles.json" with { type: "json" };

// Scene (64,64) is at the north-east corner of this smaller test page.
// Traffic travels east so an offset in positive z is on the right.
const key = "14017-6946";
const line = (metres, code = 84, start = -40, end = 40, other = metres) => {
  const q = (m) => Math.round((m * 256) / 69);
  return [
    code,
    8192 + q(start),
    q(metres),
    q(end) - q(start),
    q(other) - q(metres),
  ];
};
const sides =
  (...rows) =>
  (id) =>
    id === key ? rows : [];
const road = (extra = 0) => [segment(6, -45, 0, 45, 0, 64 | extra)];
test("独立して記録された歩道の中心を右余白に含め、反対向きでも同じ側を歩く", async () => {
  for (const sign of [1, -1])
    await runModel({
      rows: road(),
      sides: sides(line(5.35)),
      walking: true,
      at: (t) => testPath(sign > 0 ? t : 1 - t),
      inspect: ({ g, requests }) => {
        const { offsetM, vergeM, paving, roadWidth } = g.attributes;
        assert.ok(requests.includes("roads/s1/" + key + ".bin"));
        assert.equal(roadWidth.getX(60), 6);
        const [near, far] = sign > 0 ? ["getX", "getY"] : ["getY", "getX"];
        assert.equal(paving[near](60), 4);
        assert.ok(vergeM[near](60) > 2.5 && vergeM[near](60) < 3.7);
        assert.ok(vergeM[far](60) < 1.6);
        assert.ok(sign * offsetM.getX(60) < -4.4);
        assert.equal(g.userData.sideBasis[30], sign > 0 ? 1 : 2);
      },
    });
});
test("歩道中心が在っても直交・短い・別層・相反・遠い・通行不可の記録で道を広げない", async () => {
  for (const [input, bits = 0] of [
    [sides(line(-15, 84, -1, 1, 15))],
    [sides(line(5, 84, -1, 1))],
    [sides(line(5, 84 + 16))],
    [sides(line(5, 84 + 8))],
    [sides(line(4.6), line(6.6))],
    [sides(line(8.7))],
    [sides(line(5)), NO_WALK],
    [sides(line(5)), BRIDGE],
  ])
    await runModel({
      rows: road(bits),
      sides: input,
      inspect: ({ g }) => {
        assert.equal(g.userData.sideBasis[30], 0);
        assert.ok(g.attributes.vergeM.getX(60) < 1.55);
      },
    });
});
test("歩道は同一レベルの橋上に限って片側に適用する", async () => {
  await runModel({
    rows: road(BRIDGE),
    sides: sides(line(4.8, 84 + 8)),
    inspect: ({ g }) => {
      assert.equal(g.userData.sideBasis[30], 1);
      assert.equal(g.attributes.paving.getX(60), 4);
      assert.ok(g.attributes.vergeM.getX(60) > 2.1);
      assert.ok(g.attributes.vergeM.getY(60) < 1);
    },
  });
});
test("s1 の全ページを照合し、別区画、異常な相対座標、欠損を棄却する", async () => {
  const { readSides } = await import("../../drive/roads/supplement.ts");
  assert.deepEqual(
    readdirSync("public/roads/s1")
      .filter((s) => s.endsWith(".bin"))
      .sort(),
    tiles.s1.map((s) => s + ".bin"),
  );
  let n = 0;
  for (const id of tiles.s1) {
    const packet = JSON.parse(
      gunzipSync(readFileSync("public/roads/s1/" + id + ".bin")),
    );
    const r = readSides(id, packet);
    assert.ok(r.length > 0, id);
    assert.equal(r.length, packet[2].length);
    assert.deepEqual(readSides("wrong", packet), []);
    n += r.reduce((s, a) => s + (a.length - 3) / 2, 0);
  }
  assert.equal(n, 101276);
  for (const row of [
    [84, 1, 2, 0, 0],
    [84, 1, 2, 9999, 1],
    [84, 1, 2, 2],
    [87, 1, 2, 2, 2],
    [84, 0, 0, 2, NaN],
    [84, 1, 2, 3, 4, 5, 6, 7],
  ])
    assert.deepEqual(readSides(key, [1, key, [row]]), []);
});

test("幅の広い歩道は平行な範囲だけ反映し、手前の側道をまたがない", async () => {
  for (const [input, arm, expected] of [
    [line(7), null, true],
    [line(7, 84, -3.5, 3.5), null, false],
    [line(7), segment(3, -40, 4, 40, 4), false],
    [line(7), segment(4, -40, 4, 40, 4, BRIDGE), true],
    [line(5.5), segment(3, -40, 4, 40, 4), false],
  ]) {
    await runModel({
      rows: [...road(), ...(arm ? [arm] : [])],
      sides: sides(input),
      inspect: ({ g }) => {
        assert.equal(g.userData.sideBasis[30], Number(expected));
        const extent = g.attributes.vergeM.getX(60) + 3;
        if (expected) assert.ok(extent >= 7.45 && extent <= 8.36);
        else assert.ok(extent < 4.55);
      },
    });
  }
});
