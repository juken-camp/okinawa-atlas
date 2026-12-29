import test from "node:test";
import assert from "node:assert/strict";
import { outfit } from "../drive/wardrobe.ts";
import { castSize } from "../drive/walk-flow.ts";

test("全4,096パターンで140人の体格と上着の組合せが重複しない", () => {
  for (let style = 0; style < 4096; style++) {
    const set = new Set(),
      counts = [0, 0, 0, 0];
    for (let i = 0; i < castSize; i++) {
      const { model, shirt } = outfit(style, i);
      assert.ok(Number.isInteger(model) && model >= 0 && model < 4);
      assert.ok(Number.isInteger(shirt) && shirt >= 0 && shirt <= 0xffffff);
      counts[model]++;
      set.add(model * 0x1000000 + shirt);
    }
    assert.equal(set.size, castSize);
    assert.ok(counts.every((n) => n >= 34 && n <= 36));
  }
});

test("同じ歩道の逆向きの流れは別の人物・上着。時刻や並び順に依存しない", () => {
  for (const style of [0, 1, 2, 4, 177, 883, 4095]) {
    const deck = Array.from({ length: castSize }, (_, i) => outfit(style, i));
    for (let i = castSize - 1; i >= 0; i--) {
      const a = outfit(style, i);
      assert.deepEqual(a, deck[i]);
      for (let j = (i & 3) ^ 2; j < castSize; j += 4) {
        assert.notEqual(deck[j].model, a.model);
        assert.notEqual(deck[j].shirt, a.shirt);
      }
    }
  }
});
