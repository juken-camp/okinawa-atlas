import { test } from "node:test";
import assert from "node:assert/strict";
import { gunzipSync } from "node:zlib";
import { readFileSync, readdirSync } from "node:fs";
import { runModel, segment, testPath } from "../../scripts/roads/model.mjs";
import { readDetails, readPaths } from "../../drive/roads/supplement.ts";
import { ONE_WAY, SIDEWALK } from "../../drive/street-profile.ts";
import tiles from "../../drive/roads/tiles.json" with { type: "json" };
const open = (name) => gunzipSync(readFileSync("public/" + name + ".bin"));

test("全区画で元の車道データ順を検証し、誤った版・範囲外の参照を拒否する", async () => {
  for (const kind of ["v2", "w1"])
    assert.deepEqual(
      readdirSync("public/roads/" + kind)
        .filter((f) => f.endsWith(".bin"))
        .sort(),
      tiles[kind].map((f) => f + ".bin"),
    );
  for (const id of tiles.v2) {
    const data = Uint8Array.from(open("lanes/" + id)).buffer;
    const rows = JSON.parse(new TextDecoder().decode(data)),
      packet = JSON.parse(open("roads/v2/" + id));
    const result = await readDetails(data, rows, packet);
    assert.ok(result, id);
    assert.deepEqual(result.rails, packet[6]);
    const indices = new Set(
      packet.slice(3, 6).flatMap((p) => p.map((r) => r[0])),
    );
    assert.equal(result.details.size, indices.size);
    for (const code of [0, 1, 99])
      assert.equal(
        await readDetails(data, rows, [code, ...packet.slice(1)]),
        undefined,
      );
    if (id === tiles.v2[0]) {
      assert.equal(await readDetails(data.slice(1), rows, packet), undefined);
      for (const x of [-1, rows.length, 0.5])
        assert.equal(
          await readDetails(data, rows, [
            ...packet.slice(0, 3),
            [[x, 2]],
            [],
            [],
            [],
          ]),
          undefined,
        );
    }
  }
  for (const id of tiles.w1) {
    const packet = JSON.parse(open("roads/w1/" + id));
    assert.equal(readPaths(id, packet).length, packet[2].length);
    assert.deepEqual(readPaths("other", packet), []);
    assert.deepEqual(readPaths(id, [1, id, [[0, 0, 0, 0, 1]]]), []);
  }
});

test("片側歩道は道路の向きに従い、徒歩で逆向きにたどっても同じ側に寄る", async () => {
  const rows = [segment(6, -45, 0, 45, 0, SIDEWALK | ONE_WAY | 64)];
  for (const sign of [-1, 1]) {
    await runModel({
      rows,
      walking: true,
      at: (t) => testPath(sign < 0 ? 1 - t : t),
      details: [[[0, 2, 1, 69]], [], [], []],
      inspect: ({ g }) => {
        const { vergeM, roadWidth, offsetM } = g.attributes;
        assert.ok(Math.abs(roadWidth.getX(60) - 6.9) < 1e-4);
        assert.ok(sign * offsetM.getX(60) > 3.7);
        assert.ok((vergeM.getY(60) - vergeM.getX(60)) * sign > 0.7);
        assert.equal(g.userData.tags[30], SIDEWALK | ONE_WAY | 64);
      },
    });
  }
});

test("量子化で同じ位置になった別の端点でも誤接続しない", async () => {
  const rows = [
    segment(5, -45, 0, 0, 0),
    segment(5, 0, 0, 45, 0),
    segment(5, 0, 0, 0, -35),
  ];
  await runModel({
    rows,
    details: [
      [],
      [],
      [
        [0, 0, 17],
        [1, 17, 0],
        [2, 18, 0],
      ],
      [],
    ],
    inspect: ({ g }) =>
      assert.ok(g.attributes.junction.array.every((x) => x === 0)),
  });
});

test("独立歩道とそのすぐ横の車道は別々に照合し、車では歩道の区画を取得しない", async () => {
  const rows = [segment(7, -45, 0.6, 45, 0.6, 64)];
  const paths = [[16200, 16384, 500, 0, 1]];
  for (const walking of [false, true])
    await runModel({
      rows,
      paths,
      walking,
      inspect: ({ g, requests }) => {
        assert.equal(
          requests.some((u) => u.includes("roads/w1/")),
          walking,
        );
        assert.equal(g.attributes.roadWidth.getX(60), walking ? 2 : 7);
        if (walking) assert.equal(g.attributes.offsetM.getX(60), 0);
      },
    });
});

test("明示された無標示横断にゼブラを加えず、単なる信号と信号付き横断も区別する", async () => {
  for (const [kind, paint, draw] of [
    [-2, 1, false],
    [-2, 2, true],
    [-1, 0, false],
    [-1, 3, true],
  ]) {
    await runModel({
      rows: [
        segment(6, -45, 0, 0, 0),
        segment(6, 0, 0, 45, 0),
        segment(kind, 0, 0),
      ],
      details: [[], paint ? [[2, paint]] : [], [], []],
      inspect: ({ g, roads }) => {
        assert.equal(Math.abs(g.attributes.crossingM.getX(60)) < 0.5, draw);
        if (kind === -1) assert.equal([...roads.controls.values()][0], -1);
        if (paint === 1) assert.equal(roads.controls.size, 0);
      },
    });
  }
});

test("補足属性と歩行者タイルの取得失敗時も元の道路幅で再生する", async () => {
  await runModel({
    rows: [segment(7, -45, 0, 45, 0, 64)],
    walking: true,
    offline: ["roads/"],
    inspect: ({ g, requests }) => {
      assert.equal(g.attributes.roadWidth.getX(60), 7);
      assert.equal(requests.filter((x) => x.startsWith("lanes/")).length, 1);
      assert.ok(g.attributes.offsetM.array.every(Number.isFinite));
    },
  });
});
