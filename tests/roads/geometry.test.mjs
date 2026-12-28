import { test } from "node:test";
import assert from "node:assert/strict";
import { Vector3 } from "three";
import {
  BRIDGE,
  NO_WALK,
  ONE_WAY,
  SIDEWALK,
} from "../../drive/street-profile.ts";
import { runModel, segment, testPath } from "../../scripts/roads/model.mjs";

const through = (bits = 0, k = 5) => [
  segment(k, -45, 0, 0, 0, bits),
  segment(k, 0, 0, 45, 0, bits),
];
function sites(g, side) {
  const a = g.getAttribute("junction"),
    points = [];
  for (let n = 0; n < a.count / 2; n++) {
    if ((side === 1 ? a.getY(2 * n) : a.getX(2 * n)) > 0.5)
      points.push(1.5 * n - 45);
    assert.equal(a.getX(2 * n), a.getX(2 * n + 1));
    assert.equal(a.getY(2 * n), a.getY(2 * n + 1));
  }
  return points;
}
const both = (g) => [sites(g, -1), sites(g, 1)];

test("歩道あり・なし・欠測を頂点属性で混同しない", async () => {
  for (const [bits, value] of [
    [SIDEWALK, 2],
    [NO_WALK, 1],
    [0, 0],
  ])
    await runModel({
      rows: through(bits),
      inspect: ({ g }) => {
        assert.equal(g.attributes.streetInfo.getZ(60), value);
        assert.equal(g.userData.tags[30], bits);
      },
    });
});
test("節点を共有しない交差、側道の枝、上を通る橋を開口しない", async () => {
  for (const row of [
    segment(7, 0, -25, 0, 25),
    segment(5, 0, -5, 0, -35),
    segment(8, 0, -30, 0, 30, BRIDGE),
  ])
    await runModel({
      rows: [...through(), row],
      inspect: ({ g, roads }) => {
        assert.deepEqual(both(g), [[], []]);
        assert.equal(roads.mouths.size, 0);
      },
    });
});
test("橋・トンネルの途中で下道の信号や横断歩道を拾わない", async () => {
  for (const [bits, k] of [
    [BRIDGE, 7],
    [0, 17],
  ])
    await runModel({
      rows: [
        segment(k, -45, 0, 45, 0, bits),
        segment(5, 0, -20, 0, 20),
        segment(-1, 0, 0),
        segment(-2, 12, 0),
      ],
      inspect: ({ g, roads }) => {
        assert.equal(roads.controls.size, 0);
        assert.deepEqual(both(g), [[], []]);
        assert.equal(g.userData.under[30], +(k > 10));
      },
    });
});
test("12度の分岐は左だけに開き、延長線側の縁石は切らない", async () => {
  await runModel({
    rows: [...through(), segment(5, 0, 0, 40, -8.5)],
    inspect: ({ g }) => {
      assert.deepEqual(sites(g, -1), []);
      assert.ok(sites(g, 1).some((m) => m >= 8 && m <= 24));
    },
  });
});
test("同じ節点の十字路、逆向きのT字路、分岐のない折れ線", async () => {
  const left = segment(5, 0, 0, 0, -30);
  await runModel({
    rows: [...through(), left, segment(5, 0, 0, 0, 30)],
    inspect: ({ g }) => {
      for (const a of both(g)) assert.ok(a.includes(0));
    },
  });
  for (const reversed of [false, true]) {
    await runModel({
      at: (t) => testPath(reversed ? 1 - t : t),
      rows: [...through(), left],
      inspect: ({ g }) => {
        assert.ok(sites(g, reversed ? -1 : 1).includes(0));
        assert.deepEqual(sites(g, reversed ? 1 : -1), []);
      },
    });
  }
  const at = (t) =>
    new Vector3(
      64 + (Math.min(0, t - 0.5) * 90) / 69,
      0,
      64 - (Math.max(0, t - 0.5) * 90) / 69,
    );
  await runModel({
    at,
    rows: [through()[0], left],
    inspect: ({ g }) => {
      assert.deepEqual(both(g), [[], []]);
    },
  });
});
test("急な道幅の切り替わりを平滑化し、車の左側位置を路外に出さない", async () => {
  await runModel({
    rows: [segment(3, -45, 0, 0, 0), segment(9, 0, 0, 45, 0, 128 | ONE_WAY)],
    inspect: ({ g }) => {
      const { roadWidth: w, offsetM: o } = g.attributes;
      for (let i = 2; i < w.count; i += 2) {
        assert.ok(Math.abs(w.getX(i) - w.getX(i - 2)) <= 1.51);
        assert.ok(o.getX(i) >= 0 && o.getX(i) <= w.getX(i) / 2 - 0.8);
      }
    },
  });
});
test("データ欠測・短い経路・シーク・破棄後にも経路の契約を保つ", async () => {
  for (const walking of [true, false])
    await runModel({
      rows: [],
      walking,
      inspect: async ({ g, update }) => {
        for (const t of [0.95, 0.05, 0.5]) {
          await update(t);
          assert.ok(
            g.attributes.roadWidth.array.every(
              (v) => Math.abs(v - g.userData.fallback) < 1e-5,
            ),
          );
          assert.deepEqual(both(g), [[], []]);
        }
      },
    });
});

test("短い行程と欠測時にも幅と目線が有限で、破棄後に描画物を増やさない", async () => {
  for (const length of [0.3, 1.5, 2.45]) {
    await runModel({
      length,
      at: (t) => testPath(0.5 + ((t - 0.5) * length) / 90),
      offline: ["lanes/"],
      inspect: async ({ g, roads, update, scene }) => {
        for (const t of [1, 0, 0.25]) {
          await update(t);
          for (const attr of Object.values(g.attributes))
            assert.ok(attr.array.every(Number.isFinite));
          assert.ok(Number.isFinite(g.userData.deck(t)));
        }
        roads.dispose();
        assert.equal(scene.children.length, 0);
        const n = g.attributes.roadWidth.version;
        await update(1);
        assert.equal(g.attributes.roadWidth.version, n);
        assert.equal(scene.children.length, 0);
      },
    });
  }
});

test("同じ小区画へ戻る長い周回のシークでも描画範囲を作り直す", async () => {
  const length = 1400,
    r = length / (2 * Math.PI * 69);
  const at = (t) =>
    new Vector3(
      64.4 + r * Math.sin(t * 2 * Math.PI),
      0,
      64.4 + r * (1 - Math.cos(t * 2 * Math.PI)),
    );
  await runModel({
    length,
    at,
    t: 0,
    rows: [segment(7, -45, 27.6, 45, 27.6)],
    inspect: async ({ g, update }) => {
      const a = g.attributes.roadWidth;
      assert.equal(a.getX(0), 7);
      await update(1);
      assert.equal(a.getX(a.count - 1), 7);
    },
  });
});

test("角の内側で車線上に立つ街灯を避けても、反対側だけ道路を開口する", async () => {
  for (const side of [-1, 1]) {
    const at = (t) =>
      new Vector3(
        64 + (Math.min(0, t - 0.5) * 90) / 69,
        0,
        64 - (Math.max(0, t - 0.5) * side * 90) / 69,
      );
    await runModel({
      at,
      rows: [
        through()[0],
        segment(7, 0, 0, 0, -side * 45),
        segment(7, 0, 0, 0, side * 35),
      ],
      inspect: ({ g, roads }) => {
        assert.deepEqual(sites(g, side), []);
        assert.ok(sites(g, -side).includes(0));
        for (const m of [42, 44, 46, 48])
          assert.ok(
            roads.mouths.has((m / 2) * 3 + side),
            "unprotected inner corner at " + m,
          );
        assert.ok(!roads.mouths.has(15 * 3 + side));
      },
    });
  }
});
