import { test } from "node:test";
import assert from "node:assert/strict";
import { elevation } from "../drive/elevations.ts";
import {
  courtMesh,
  entranceCourt,
  lobbyScreen,
} from "../drive/entrance-court.ts";

const plain = {
  edge: 0,
  family: 2,
  industrial: false,
  schoolArea: false,
  entrance: 2,
  parapet: false,
  surveyed: false,
  plateau: false,
  regional: 0,
};
const v = (x, z) => ({ x: x / 69, y: z / 69 });
function lobby({
  w = 12,
  seed = 1,
  eave = 3.2,
  sign = 1,
  levels = 3,
  back = 5,
  angle = 0,
  style = {},
  level = () => 0,
  notch = [],
} = {}) {
  const facade = { ...plain, ...style };
  const points = [[0, 0], [w, 0], [w, back], ...notch, [0, back]].map(
    ([x, z]) =>
      v(
        29 + x * Math.cos(angle) - sign * z * Math.sin(angle),
        44 + x * Math.sin(angle) + sign * z * Math.cos(angle),
      ),
  );
  const wall = elevation(facade, seed, 0, w, eave * levels);
  return entranceCourt(facade, wall, seed, 0, w, eave, points, sign, level);
}

test("玄関は道路側の住宅に限定。回転・巻き方向・高さの基準は変えない", () => {
  const a = lobby();
  assert.ok(a && a.eave === 3.2 && a.from > 0 && a.to < 12);
  for (const sign of [-1, 1])
    for (const angle of [0, -1.93, Math.PI / 2, 1.72])
      assert.deepEqual(lobby({ sign, angle }), a);
  for (const style of [
    { edge: -1 },
    { edge: 1 },
    { industrial: true },
    { schoolArea: true },
    { entrance: 0 },
    { entrance: 1 },
    { entrance: 3 },
    { entrance: 4 },
    { family: 0 },
    { family: 1 },
    { parapet: true },
  ])
    assert.equal(lobby({ style }), undefined);
  assert.equal(lobby({ levels: 1 }), undefined);
  assert.equal(lobby({ levels: 11 }), undefined);
  assert.equal(lobby({ w: 5 }), undefined);
  assert.equal(lobby({ eave: 2.5 }), undefined);
});
test("建物の外や別の面へ抜ける候補、斜面、段差を除外する", () => {
  for (const sign of [-1, 1]) {
    for (const angle of [0, 0.58, -Math.PI * 0.49]) {
      assert.equal(lobby({ sign, angle, back: 0.78 }), undefined);
      assert.equal(
        lobby({
          sign,
          angle,
          notch: [
            [8, 5],
            [7, 0.7],
            [6.4, 5],
          ],
        }),
        undefined,
      );
      assert.equal(
        lobby({
          sign,
          angle,
          notch: [
            [9, 5],
            [9, 1],
            [3, 1],
            [3, 5],
          ],
        }),
        undefined,
      );
      assert.ok(
        lobby({
          sign,
          angle,
          notch: [
            [9, 5],
            [9, 2.9],
            [3, 2.9],
            [3, 5],
          ],
        }),
      );
    }
  }
  assert.equal(lobby({ level: (x, z) => 69 * z - 44 }), undefined);
  assert.equal(lobby({ level: () => -0.5 }), undefined);
  assert.equal(lobby({ level: () => NaN }), undefined);
  assert.ok(lobby({ level: (x) => 0.007 * (x * 69 - 29) }));
});
test("元のガラスと玄関位置を保ち、奥行き・柱・床を敷地内で閉じる", () => {
  let samples = 0;
  const triangle = [];
  for (let i = 0; i < 768; i++) {
    const seed = Math.imul(i, 0x9e3779b1) >>> 0;
    const c = lobby({
      seed,
      w: 6.25 + (i % 67) * 0.38,
      eave: 2.86 + (i % 8) * 0.13,
      levels: 2 + (i % 7),
      level: () => 0.045 * Math.sin(i),
    });
    if (!c) continue;
    samples++;
    const central = Math.floor(c.span / 2);
    const surface = new Set();
    let points = 0;
    courtMesh(c, 361, (x, z, y, u, v, id, tone) => {
      assert.ok([x, y, z, u, v, id, tone].every(Number.isFinite));
      assert.ok(tone > 0 && tone <= 1);
      assert.ok(
        x >= c.from &&
          x <= c.to &&
          z >= 0 &&
          z <= c.depth &&
          y <= c.eave &&
          y > -0.65,
      );
      surface.add(id);
      points++;
      if (id >= 0) {
        assert.equal(id, 361);
        assert.equal(Math.floor(u), central);
        assert.equal(z, c.depth);
        assert.ok(v >= 0 && v < 0.5);
        assert.ok(Math.abs(x - (u * c.width) / c.span) < 0.00001);
      }
      triangle.push([x, y, z, id]);
      if (triangle.length === 3) {
        const [a, b, d] = triangle.splice(0);
        assert.equal(a[3], d[3]);
        assert.equal(a[3], b[3]);
        const [l, m, n] = b.map((v, k) => v - a[k]);
        const [r, s, t] = d.map((v, k) => v - a[k]);
        assert.ok(
          Math.hypot(m * t - n * s, n * r - l * t, l * s - m * r) > 0.0001,
        );
      }
    });
    assert.ok(points <= 120 && !triangle.length);
    for (const id of [361, -50, -51, -52, -53, -56]) assert.ok(surface.has(id));
    assert.ok(c.to - c.from > 4.1);
    assert.ok(c.depth >= 0.85 && c.depth <= 1.8);
  }
  assert.ok(samples > 300);
});

test("花ブロックを欠き込まず、正逆どちらの外周でも柱・入口・軒に収める", () => {
  let seen = 0,
    raised = 0;
  for (const sign of [-1, 1])
    for (const angle of [-1.71, 0, 1.29, Math.PI]) {
      const c = Math.cos(angle),
        s = Math.sin(angle);
      for (let i = 0; i < 256; i++) {
        const w = 7 + 0.25 * (i % 61);
        const seed = Math.imul(i, 0x9e3779b1) >>> 0;
        const court = lobby({
          seed,
          w,
          angle,
          sign,
          level: () => 0.04,
          eave: 2.86 + (i % 8) * 0.13,
        });
        if (!court) continue;
        const screen = lobbyScreen(
          court,
          v(29, 44),
          v(29 + w * c, 44 + w * s),
          sign,
          17.3,
        );
        const pts = [];
        courtMesh(court, 361, (x, z, y, u, v, id) => pts.push([x, z, y, id]));
        if (pts.some((p) => p[3] === -42)) {
          raised++;
          const roof = pts.filter((p) => p[3] === -42);
          assert.equal(roof.length, 6);
          assert.ok(roof[1][2] < roof[2][2]);
          assert.ok(roof[1][1] < roof[2][1]);
        }
        if (!screen) continue;
        ++seen;
        const x = screen.x - 29,
          z = screen.z - 44;
        const along = c * x + s * z,
          depth = (-s * x + c * z) * sign;
        const half = 0.2 * screen.columns + 0.068;
        // Front and back, opening in the middle, and slab above the screen.
        assert.ok(
          along - half >= court.from - 1e-6 && along + half <= court.to + 1e-6,
        );
        assert.ok(
          Math.abs(along - (court.from + court.to) / 2) - half >= 1.245,
        );
        assert.ok(depth > 0.08 && depth + 0.081 < court.depth);
        assert.ok(Math.abs(screen.y - court.deck - 17.3) < 1e-6);
        assert.ok(Math.abs(Math.sin(angle + screen.angle)) < 1e-6);
        assert.ok(screen.height + 0.04 < court.eave);
        assert.ok(screen.height >= 0.4 * screen.rows + 0.37 - 1e-5);
        assert.ok(
          screen.rows >= 4 &&
            screen.columns >= 1 &&
            screen.rows * screen.columns <= 12,
        );
        assert.ok(
          pts.some(
            (p) =>
              p[3] === -52 &&
              p[1] === 0 &&
              Math.abs(p[2] - screen.height - court.deck) < 1e-6,
          ),
        );
      }
    }
  assert.ok(seen > 430 && raised > 70);
});
