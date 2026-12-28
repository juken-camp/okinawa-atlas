import test from "node:test";
import assert from "node:assert/strict";
import { simplifyRails } from "../../drive/roads/chords.ts";
const samples = Array.from({ length: 61 }, (_, index) => ({
  index,
  x: 1000 + (index * 1.5) / 69,
  z: -600,
  nx: 0,
  nz: -1,
}));
test("直線・一定勾配でも端部の処理を保ち、再構築しても中間の節点が動かない", () => {
  const profile = (s) => [5.1, 7.9, s.index * 0.11];
  const list = simplifyRails(samples, 0, 60, profile);
  assert.deepEqual(list, [0, 1, 12, 24, 36, 48, 59, 60]);
  assert.deepEqual(simplifyRails(samples, 11, 60, profile), [
    11,
    ...list.slice(2),
  ]);
});
test("左右で曲がり方や高さが変わる縁石を許容差内で復元", () => {
  const profile = ({ index: i }) => [
    5 + 0.09 * Math.sin(i / 2),
    7 + 0.16 * Math.sin(i / 7),
    0.6 * Math.cos(i / 9),
  ];
  const list = simplifyRails(samples, 0, 60, profile);
  assert.ok(list.length < 50);
  for (let j = 1; j < list.length; j++) {
    const a = list[j - 1],
      b = list[j];
    for (let i = a; i <= b; i++) {
      const f = (i - a) / (b - a);
      for (let k = 0; k < 3; k++) {
        const approx =
          profile(samples[a])[k] * (1 - f) + profile(samples[b])[k] * f;
        assert.ok(
          Math.abs(approx - profile(samples[i])[k]) <= [0.023, 0.023, 0.012][k],
        );
      }
    }
  }
});
