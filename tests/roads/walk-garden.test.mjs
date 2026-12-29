import { test } from "node:test";
import assert from "node:assert/strict";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { shoreRoutes } from "../../scripts/roads/shore-routes.mjs";
import { throughRoutes } from "../../scripts/roads/tunnel-routes.mjs";

for (const [id, start, marks] of [
  ["shore-uruma-walk", 1906, [1906, 1924, 1946]],
  ["coast-walk-rev", 2891, [2880, 2914, 2924]],
])
  test(id + " 右側歩道を通るときに植え込み、壁、街灯の位置を予約", async () => {
    const c =
      shoreRoutes().find((r) => r.id === id) ??
      throughRoutes().find((r) => r.id === id);
    assert.ok(c, id);
    await inspectCourse(
      { ...c, metres: start },
      async ({ g, roads, update, length }) => {
        for (const station of [start, start - 125, start]) {
          await update(station / length);
          for (const m of marks) {
            const i = Math.round(
              (m / length) * (g.attributes.offsetM.count / 2 - 1),
            );
            assert.ok(g.attributes.offsetM.getX(i * 2) < -4);
            assert.ok(roads.mouths.has((m / 2) * 3 - 1), "No room at " + m);
          }
        }
      },
    );
  });

test("歩行範囲が反対側・離れた場所なら既存の除外位置だけを保つ", async () => {
  const { BufferGeometry, Float32BufferAttribute, Vector3 } = await import(
    "three"
  );
  const { reserveFootpath } = await import("../../drive/roads/walk-garden.ts");
  const g = new BufferGeometry();
  const n = 100;
  const at = (t) => new Vector3(0, 0, (Math.max(0, Math.min(1, t)) * n) / 69);
  const row = (v) =>
    new Float32BufferAttribute(new Float32Array((n + 1) * 2).fill(v), 1);
  g.userData = { deck: () => 0, look: (0.095 * 69) / n, tags: [], under: [] };
  function reserved(width, d) {
    g.setAttribute("roadWidth", row(width));
    g.setAttribute("offsetM", row(d));
    const slots = new Set([4]);
    reserveFootpath(g, at, n, 48, slots);
    return slots;
  }
  assert.deepEqual([...reserved(7, 4.93)], [4]);
  assert.deepEqual([...reserved(7, -2.5)], [4]);
  assert.deepEqual([...reserved(2, 0)], [4]);
  const narrow = reserved(2, 2.55);
  assert.ok(narrow.has(24 * 3 + 1));
  assert.ok(!narrow.has(24 * 3 - 1));
  const bed = reserved(7, -6.45);
  assert.ok(bed.has(24 * 3 - 1));
  assert.ok(!bed.has(24 * 3 + 1));
  g.dispose();
});

test("折り返す歩道では同じ高さの内側だけを保護し、下道の植栽を残す", async () => {
  const { BufferGeometry, Float32BufferAttribute, Vector3 } = await import(
    "three"
  );
  const { reserveFootpath } = await import("../../drive/roads/walk-garden.ts");
  const g = new BufferGeometry(),
    length = 86;
  function at(t) {
    const d = Math.max(0, Math.min(length, t * length));
    return d <= 40
      ? new Vector3(0, 0, d / 69)
      : d <= 46
        ? new Vector3((40 - d) / 69, 0, 40 / 69)
        : new Vector3(-6 / 69, 0, (86 - d) / 69);
  }
  const attr = (v) =>
    new Float32BufferAttribute(new Float32Array((length + 1) * 2).fill(v), 1);
  g.setAttribute("roadWidth", attr(7));
  g.setAttribute("offsetM", attr(0));
  g.userData = {
    deck: () => 0,
    look: (0.095 * 69) / length,
    tags: [],
    under: [],
  };
  function overlaps() {
    const blocked = new Set();
    reserveFootpath(g, at, length, 40, blocked);
    return blocked.has(30 - 1);
  }
  assert.equal(overlaps(), true);
  g.userData.deck = (t) => (t < 0.5 ? 0 : 9 / 69);
  assert.equal(overlaps(), false);
  g.dispose();
});
