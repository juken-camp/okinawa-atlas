import { test } from "node:test";
import assert from "node:assert/strict";
import "../../scripts/roads/model.mjs";
const { Details } = await import("../../drive/roads/details.ts");
import { network } from "../../drive/roads/network.ts";
import { soffits } from "../../drive/roads/viaduct.ts";
import { BRIDGE } from "../../drive/street-profile.ts";

function build({ corner, deck = () => 8, ground = () => 0, open = [] } = {}) {
  const main = [7, 0, 0, 0, 80 / 69, BRIDGE];
  const graph = network(
    corner ? [main, [corner, 0, 80 / 69, 15 / 69, 110 / 69, BRIDGE]] : [main],
  );
  const e = graph.links.get(main);
  const intervals = Math.ceil(e.metres / 7.2);
  const masks = new Uint8Array(intervals + 1);
  for (const i of open) masks[i] = 1;
  class Trial extends Details {
    rings = [];
    pillars = [];
    row(s, y, profile, along) {
      if (profile.length >= 20)
        this.rings.push([s.z, y, profile[0][1], profile.at(-1)[1]]);
      return super.row(s, y, profile, along);
    }
    post(...args) {
      this.pillars.push(args);
      super.post(...args);
    }
  }
  const batch = new Trial(0, 0);
  soffits(
    batch,
    graph,
    e,
    [],
    (x, z) => ground(z * 69) / 69,
    (x, z) => deck(z * 69),
    masks,
  );
  return { rings: batch.rings, pillars: batch.pillars, intervals };
}

test("同一平面の中間断面だけを省き、柱・支承は元の位置に保つ", () => {
  const flat = build(),
    slope = build({ deck: (m) => 8 + 0.026 * m });
  for (const b of [flat, slope]) {
    assert.equal(b.rings.length, 2);
    assert.deepEqual(
      b.rings.map(([z]) => Math.round(z * 6900)),
      [-38, 8038],
    );
    const bases = b.pillars.filter((p) => p[1] === -1.8);
    assert.deepEqual(
      bases.map((p) => Math.round(p[0].z * 69)),
      [4, 28, 52, 76],
    );
    assert.equal(b.pillars.length, 20);
  }
  assert.equal(build({ corner: 7 }).rings.length, 2);
});

test("断面のねじれ、幅の変化、縦曲線を直線化しない", () => {
  for (const b of [
    build({ corner: 7, deck: (m) => 8 + 0.026 * m }),
    build({ corner: 3 }),
    build({ deck: (m) => 8 + 0.0002 * (m - 40) ** 2 }),
  ])
    assert.equal(b.rings.length, b.intervals + 1);
});

test("高欄の開閉部と途中で地面に戻る桁をつながない", () => {
  const opening = build({ open: [5, 6, 7] });
  assert.deepEqual(
    opening.rings.map((q) => q[3]),
    [0.01, 0.01, -0.13, -0.13, 0.01, 0.01],
  );
  assert.ok(opening.rings.every((q) => q[2] === 0.01));
  const gap = build({ ground: (m) => (m > 30 && m < 50 ? 8 : 0) });
  assert.equal(gap.rings.length, 4);
  assert.ok(gap.rings[1][0] * 69 < 30 && gap.rings[2][0] * 69 > 50);
});
