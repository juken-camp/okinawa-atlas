import { test } from "node:test";
import assert from "node:assert/strict";
import {
  centre,
  runModel,
  segment,
  testPath,
} from "../../scripts/roads/model.mjs";
import {
  BRIDGE,
  NO_WALK,
  ONE_WAY,
  UNPAVED,
} from "../../drive/street-profile.ts";

function line(m, start = -44, end = 44, code = 82) {
  const q = (n) => Math.round((n * 256) / 69);
  return [code, 8192 + q(start), q(m), q(end) - q(start), 0];
}

const pair =
  (...paths) =>
  (id) =>
    id === "14017-6946" ? paths : [];
const route = (kind = 6, bits = 64) => [segment(kind, -45, 0, 45, 0, bits)];
function widths(g, i = 30) {
  const { roadWidth: w, vergeM: r, offsetM: v, paving: p } = g.attributes,
    k = 2 * i;
  return {
    right: r.getX(k),
    left: r.getY(k),
    w: w.getX(k),
    offset: v.getX(k),
    origin: g.userData.sideBasis[i],
    sides: [p.getX(k), p.getY(k)],
  };
}

test("片側に歩道が続く2車線道路で、反対の路肩を同じ幅の歩道扱いしない", async () => {
  for (const reverse of [false, true])
    for (const walking of [false, true]) {
      await runModel({
        rows: route(),
        walking,
        at: (t) => testPath(reverse ? 1 - t : t),
        sides: pair(line(3.95)),
        inspect: ({ g }) => {
          const q = widths(g);
          assert.equal(q.origin, reverse ? 2 : 1);
          const near = reverse ? q.left : q.right,
            far = reverse ? q.right : q.left;
          assert.ok(near >= 1.82 && near < 2.46, JSON.stringify(q));
          assert.ok(far >= 0.5 && far < 0.95, JSON.stringify(q));
          assert.equal(q.w, 6);
          if (walking) assert.ok((reverse ? 1 : -1) * q.offset > 3.6);
        },
      });
    }
});
test("短い欠測は同じ側の有効幅をつなぐ。記録のない歩道と車線を作らない", async () => {
  const sides = pair(line(6.25, -42, -9), line(6.45, 9, 42), line(-6.45));
  await runModel({
    rows: route(),
    sides,
    inspect: ({ g }) => {
      const a = widths(g, 15),
        b = widths(g),
        c = widths(g, 45);
      assert.equal(a.origin, 3);
      assert.equal(c.origin, 3);
      assert.equal(b.origin, 2);
      assert.ok(b.right > 3.6 && b.right < 4.95, JSON.stringify(b));
      assert.ok(b.left > 3.6);
      assert.ok(b.sides[0] < 2);
      assert.equal(b.w, 6);
      assert.equal(g.attributes.streetInfo.getX(60), 2);
      assert.ok(g.userData.inferredMargins > 0);
    },
  });
});
test("隣の車道や別の道路種別・階層がある区間へ歩道幅を持ち込まない", async () => {
  const sides = pair(line(6.45, -43, -8), line(6.45, 8, 43));
  const cases = [
    [...route(), segment(4, -6, 5, 6, 5)],
    [
      segment(6, -45, 0, -7, 0, 64),
      segment(5, -7, 0, 7, 0, 64),
      segment(6, 7, 0, 45, 0, 64),
    ],
    [
      segment(6, -45, 0, -7, 0, 64),
      segment(6, -7, 0, 7, 0, 64 | BRIDGE),
      segment(6, 7, 0, 45, 0, 64),
    ],
  ];
  for (const rows of cases)
    await runModel({
      rows,
      sides,
      inspect: ({ g }) => {
        const q = widths(g);
        assert.ok(q.right < 1.95, JSON.stringify(q));
        assert.equal(q.origin, 0);
      },
    });
});
test("数値幅、路側帯の指定、一方通行、未舗装や狭い生活道路から広い路肩を推定しない", async () => {
  for (const opts of [
    { rows: route(6, NO_WALK) },
    { rows: route(6, ONE_WAY) },
    { rows: route(6, UNPAVED) },
    { rows: route(5, 0) },
    { rows: route(6, 0), details: [[[0, 0, 0, 60]], [], [], []] },
    { rows: route(6, 0), details: [[[0, 4, 4]], [], [], []] },
  ])
    await runModel({
      ...opts,
      inspect: ({ g }) => {
        const q = widths(g);
        assert.ok(q.right <= 0.95 && q.left <= 0.95, JSON.stringify(q));
      },
    });
});
test("車道種別しかない幹線は沿道の空きに応じて路肩を確保する。壁が遅れても視点は動かない", async () => {
  const z = centre + 4.36 / 69;
  for (const walking of [false, true]) {
    let open;
    await runModel({
      rows: route(6, 0),
      walking,
      inspect: ({ g }) => {
        open = widths(g);
        assert.ok(open.left >= 1 && open.left <= 1.3, JSON.stringify(open));
        assert.equal(open.w, 6);
        assert.deepEqual(open.sides, [0, 0]);
      },
    });
    await runModel({
      rows: route(6, 0),
      walking,
      houseWalls: [centre - 1 / 69, z, centre + 1 / 69, z],
      inspect: ({ g }) => {
        const tight = widths(g),
          nearby = widths(g, 24);
        assert.equal(tight.offset, open.offset);
        assert.ok(nearby.right < 0.8, JSON.stringify(nearby));
        assert.ok(tight.right < 0.72);
        assert.equal(tight.origin, 0);
      },
    });
  }
});

test("歩道の記録が終わるところで、路肩の推定幅を徐々に戻す", async () => {
  await runModel({
    rows: route(7),
    sides: pair(line(6.5, 0, 44)),
    inspect: ({ g }) => {
      const before = widths(g, 20),
        edge = widths(g, 30),
        known = widths(g, 45),
        far = widths(g, 0);
      assert.equal(before.origin, 0);
      assert.ok(
        before.right > 2.1 && before.right < known.right,
        JSON.stringify(before),
      );
      assert.ok(before.left < 1.36);
      assert.ok(edge.right > 3.5);
      assert.ok(far.right < 1.65);
      for (let i = 6; i < 42; i++) {
        assert.ok(
          Math.abs(widths(g, i).right - widths(g, i + 1).right) < 0.24,
          "abrupt setback at " + i,
        );
      }
    },
  });
});
test("歩道が帯の外へ緩やかに離れても内側の記録を保ち、帯の外の位置や材質を確定しない", async () => {
  const p = line(7.45, -42, 42, 85);
  p[4] = Math.round((1.45 * 256) / 69);
  await runModel({
    rows: route(),
    sides: pair(p),
    inspect: ({ g }) => {
      const near = widths(g, 12),
        far = widths(g, 37);
      assert.equal(near.origin, 1);
      assert.equal(near.sides[0], 5);
      assert.equal(far.origin, 0);
      assert.ok(far.right > 3.6 && far.right <= 5.36, JSON.stringify(far));
      assert.ok(far.sides[0] < 2);
      assert.ok(far.left >= 1.35);
    },
  });
  await runModel({
    rows: route(),
    sides: pair(line(8.65, -42, 42, 85)),
    inspect: ({ g }) => {
      assert.equal(widths(g).origin, 0);
      assert.ok(widths(g).right < 1.55);
    },
  });
});
test("側道に寄るとき、広くなった路肩が急に消えない", async () => {
  const rows = [...route(6, 0), segment(3, 1, 5, 44, 5)];
  await runModel({
    rows,
    inspect: ({ g }) => {
      const q = widths(g, 46);
      assert.ok(q.right < 0.7 && q.left > 1);
      for (let i = 1; i < 58; i++)
        assert.ok(
          Math.abs(widths(g, i).right - widths(g, i + 1).right) < 0.17,
          "parallel " + i,
        );
    },
  });
});

test("並ぶ歩道の太さが変わり、長い欠測の両端が重なっても往復で同じ形をたどる", async () => {
  const sides = pair(line(4.1, -44, -16), line(6.35, 16, 44));
  const q = [];
  for (const reverse of [false, true]) {
    await runModel({
      rows: route(),
      sides,
      at: (t) => testPath(reverse ? 1 - t : t),
      inspect: ({ g }) => {
        for (let i = 0; i <= 60; i++) {
          const a = widths(g, reverse ? 60 - i : i);
          if (!reverse) q.push(a);
          else {
            assert.ok(
              Math.abs(a.left - q[i].right) < 0.03,
              "R " + i + " " + a.left + " " + q[i].right,
            );
            assert.ok(Math.abs(a.right - q[i].left) < 0.03, "L " + i);
          }
        }
      },
    });
  }
});
test("石垣型の短い入口で、帯端に連なる歩道が6 mだけ帯内に入ってくる", async () => {
  const p = line(7.86, -6, 42, 85);
  p[4] = Math.round((1.3 * 256) / 69);
  await runModel({
    rows: route(),
    sides: pair(p),
    inspect: ({ g }) => {
      const near = widths(g, 30),
        far = widths(g, 41);
      assert.equal(near.origin, 1);
      assert.equal(far.origin, 0);
      assert.ok(far.right > 3.8 && far.right <= 5.36, JSON.stringify(far));
      assert.ok(far.left >= 1.35);
    },
  });
});
