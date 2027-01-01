import assert from "node:assert/strict";
import { test } from "node:test";
import { inspectCourse } from "../../scripts/roads/geometry.mjs";
import { bearing } from "../../drive/roads/grades.ts";

// Public walking links. An aligned trip can end just inside the
// last footpath joint, while a crossing ends at the very same point.
const cases = [
  [
    "瀬底大橋",
    7.4875,
    [127.88057422979466, 26.650370839540543],
    [127.88059332861678, 26.65037480405266],
    [127.88094142641205, 26.650189759871218],
    [127.880552, 26.65044],
  ],
  [
    "古宇利大橋",
    6.8795,
    [128.01280393695407, 26.678691151491254],
    [128.0127947035631, 26.67867562938805],
    [128.01257393799722, 26.678293414465852],
    [128.012627, 26.678689],
  ],
];
for (const [name, level, near, far, straight, cross] of cases) {
  for (const rev of [false, true])
    test(
      name +
        " 分岐で横断路を巻き込まず桁側の直進だけを合わせる " +
        (rev ? "復" : "往"),
      async () => {
        const pin = ([lon, lat]) => ({ name, lon, lat });
        for (const [a, b, active] of [
          [near, cross, false],
          [far, straight, false],
          [near, straight, true],
        ]) {
          const c = {
            id: "branch-tip",
            area: 0,
            mode: "walk",
            metres: 3,
            from: pin(rev ? b : a),
            to: pin(rev ? a : b),
          };
          await inspectCourse(c, async ({ g, length, update }) => {
            await update(rev ? 1 - 2 / length : 2 / length);
            const joint = bearing(
              g,
              rev ? g.attributes.position.count / 2 - 1 : 0,
            );
            assert.equal(!!joint?.path, active);
            if (active) {
              assert.equal(g.userData.bridgeCount, 0);
              assert.ok(
                Math.abs(g.userData.deck(rev ? 1 : 0) * 69 - level) < 0.1,
              );
            }
          });
        }
      },
    );
}
