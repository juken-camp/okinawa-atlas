import test from "node:test";
import assert from "node:assert/strict";
import { elevation } from "../drive/elevations.ts";
import { lowWindows, roomEmission } from "../drive/window-wash.ts";

test("ガラス壁の階段室だけを消灯し、隣室と玄関の上階の窓を維持する", () => {
  const width = 48, height = 9;
  const ring = [
    { x: 0, y: 0 }, { x: width, y: 0 },
    { x: width, y: 12 }, { x: 0, y: 12 },
  ];
  let withheld = 0, above = 0;
  for (const kind of [3, 7, 8, 9]) for (const entrance of [0, 4]) {
    const style = { family: 1, edge: 0, entrance, industrial: false };
    for (let i = 0; i < 127; i++) {
      const seed = (kind << 16) | (i << 6);
      const { id, span, layout } = elevation(style, seed, 0, width, height);
      const shell = { ring, height, sign: 1, seed, style, floor: 0, rise: 0 };
      const result = lowWindows({ x: 0, z: 0, buildings: [shell] })
        .filter((l) => !l.z);
      const count = layout === 4 ? 3 : 2;
      const key = Math.fround(((id >> 2) & 127) * Math.fround(0.618034)) % 1;
      const expected = [];
      for (let k = 0; k < 2; k++) for (let j = 0; j < span * count; j++) {
        const door = entrance && Math.floor(j / count) === ((id >> 12) & 63);
        if (!k && door) continue;
        const lamp = roomEmission(id, j, k);
        if (!lamp || lamp.power * (layout === 6 ? 0.105 : 0.227) < 0.018) continue;
        const core = key >= 0.32 && (j * 0.381 + key * 0.57) % 1 >= 0.83;
        if (core && !door) { withheld++; continue; }
        if (core && door) above++;
        expected.push(j + k * span * count);
      }
      const live = result.map((l) =>
        Math.floor(l.x * span * count / width) + Math.floor(l.y / 3) * span * count);
      assert.deepEqual(live, expected);
    }
  }
  assert.ok(withheld > 0 && above > 0);
});
