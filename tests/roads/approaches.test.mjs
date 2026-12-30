import { test } from "node:test";
import assert from "node:assert/strict";
import { runModel, segment } from "../../scripts/roads/model.mjs";
import { BRIDGE, ONE_WAY } from "../../drive/street-profile.ts";
import { approaches } from "../../drive/roads/approaches.ts";

async function intersection({
  bits = 64,
  reverse = false,
  walking = false,
  arms = 2,
  controls = [3, 11],
  stop = 0,
  inspect,
}) {
  const ends = [-45, -14, 0, 14, 45];
  const rows = ends.slice(1).map((x, i) => segment(6, ends[i], 0, x, 0, bits));
  if (arms) rows.push(segment(6, 0, 0, 0, -30));
  if (arms > 1) rows.push(segment(6, 0, 0, 0, 30));
  const points = controls.map((code, i) => {
    const n = rows.length;
    rows.push(segment(-2, i ? 14 : -14, 0));
    return [n, code];
  });
  const links =
    reverse || stop
      ? ends
          .slice(1)
          .map((_, i) => [
            i,
            0,
            0,
            0,
            0,
            0,
            0,
            0,
            Number(reverse),
            0,
            0,
            i === 2 ? stop : 0,
          ])
      : [];
  await runModel({
    rows,
    details: [links, points, [], []],
    walking,
    inspect: ({ g }) => {
      const { markM: m, uv, crossingM: dist } = g.attributes;
      const marks = [];
      for (let i = 0; i < uv.count; i += 2) {
        const v = m.getZ(i);
        if (!v || Math.abs(dist.getX(i)) > 0.75) continue;
        const raw = m.getW(i);
        marks.push({
          tag: v,
          flow: raw - 32 * Math.floor((raw + 16) / 32),
          stop: m.getY(i),
        });
      }
      inspect(marks);
    },
  });
}

test("車道と徒歩の交差点で両端の信号付き横断歩道と点字指定を維持する", async () => {
  for (const walking of [false, true])
    await intersection({
      walking,
      inspect: (marks) => {
        assert.deepEqual(
          marks.map((m) => m.tag),
          [19, 43],
        );
        assert.deepEqual(
          marks.map((m) => m.flow),
          [0, 0],
        );
      },
    });
});
test("一方通行を逆向きに登録しても進入向きと明示停止位置を維持する", async () => {
  for (const reverse of [false, true])
    await intersection({
      bits: 96 | ONE_WAY,
      reverse,
      stop: 2,
      inspect: (marks) => {
        const sign = reverse ? -1 : 1;
        assert.deepEqual(
          marks.map((m) => m.tag),
          [19, 43],
        );
        assert.deepEqual(
          marks.map((m) => m.flow),
          [8 * sign, 8 * sign],
        );
        assert.ok(Math.abs(marks[1].stop - 59) < 0.3);
      },
    });
});
test("脇道がない連続信号や片側だけの開口、無信号の白帯を組にしない", async () => {
  for (const [arms, controls] of [
    [0, [3, 3]],
    [1, [3, 3]],
    [2, [2, 3]],
    [2, [3, 2]],
    [2, [3]],
  ])
    await intersection({
      arms,
      controls,
      inspect: (marks) => {
        assert.deepEqual(
          marks.map((m) => m.tag),
          controls,
        );
      },
    });
});
test("立体交差とカーブ、複数開口、3本連続の不明瞭な候補は保留する", () => {
  const base = (m) => ({
    m,
    dx: 1,
    dz: 0,
    bits: 0,
    link: { kind: 6 },
    left: Number(Math.abs(m - 14) <= 3),
    right: Number(Math.abs(m - 14) <= 3),
  });
  const point = (m) => ({ m, paint: { code: 3, u: 3, v: 0 } });
  for (const setup of [
    (s) => (s[14].bits = BRIDGE),
    (s) => (s[14].link.detail = { layer: 1 }),
    (s) => (s[14].dx = 0),
    (s) => (s[8].left = 1),
    (s, p) => {
      p.push(point(56));
      for (let i = 39; i <= 45; i++) s[i].left = s[i].right = 1;
    },
  ]) {
    const samples = Array.from({ length: 57 }, (_, i) => base(i));
    const points = [point(28), point(0)];
    setup(samples, points);
    approaches(points, samples, 1);
    assert.ok(points.every((p) => !p.approach));
  }
});
