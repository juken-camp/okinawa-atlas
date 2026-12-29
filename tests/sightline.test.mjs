import test from "node:test";
import assert from "node:assert/strict";
import { Vector3, BufferGeometry } from "three";
import { sightline } from "../drive/sightline.ts";
import { corridor } from "../drive/clearance.ts";
import { roadGeometry } from "../drive/roads/ribbon.ts";
import { bearings, cameraPath } from "../drive/journey-camera.ts";

const rect = (x, z, w, d) =>
  [7, x, z, x + w, z, x + w, z + d, x, z + d].map((v, i) =>
    i ? (v * 128) / 69 : v,
  );
const path = (t) => new Vector3((t * 65 - 30) / 69, 0, 0);
function install(g, roadWidth, side) {
  for (const [key, value] of [
    ["roadWidth", roadWidth],
    ["offsetM", side],
  ]) {
    const a = g.getAttribute(key);
    for (let n = 0; n < a.count; n++)
      a.setX(
        n,
        typeof value === "function"
          ? value((n >> 1) / (a.count / 2 - 1))
          : value,
      );
    a.needsUpdate = true;
  }
}

test("徒歩では歩行側の壁も守り、反対側と細道の建物を左右一律に消さない", () => {
  const old = corridor(path, 65, 5.85 / 69);
  const g = roadGeometry(path, 65, true, () => 0);
  const view = sightline(path, 65, true, g);
  const shop = rect(2, 3.52, 13, 8),
    house = rect(2, -11.52, 13, 8);
  const reverse = sightline((t) => path(1 - t), 65, true, g);
  const samples = [shop, house].map((v) => v.slice());
  assert.ok(old(shop, 0, 0) && old(house, 0, 0));
  assert.ok(!view(shop, 0, 0) && !view(house, 0, 0));
  const prior = view.update();
  install(g, 5.8, 3.73);
  assert.equal(view.update(), prior + 1);
  assert.equal(view.update(), prior + 1);
  assert.ok(!view(shop, 0, 0) && view(house, 0, 0));
  assert.ok(reverse(shop, 0, 0) && !reverse(house, 0, 0));
  assert.deepEqual([shop, house], samples);
  assert.ok(view(rect(31, 2.56, 3, 5), 0, 0));
  assert.ok(!view(rect(31, 2.87, 3, 5), 0, 0));
  assert.ok(view(rect(31, -4, 3, 1.13), 0, 0));
  assert.ok(view(rect(-35, -7, 12, 17), 0, 0));
  assert.ok(!view(rect(-39, 0, 5, 19), 0, 0));
  install(g, 8.3, 4.91);
  assert.ok(view(shop, 0, 0) && view(house, 0, 0));
  // A redundant GPU upload after a real change must not trigger another
  // rebuild. The same ring translated to another tile must be retested.
  const revision = view.update();
  install(g, 8.3, 4.91);
  assert.equal(view.update(), revision);
  assert.equal(view(house, 128, 0), false);
  assert.equal(view(house, 0, 0), true);
  install(g, 1.8, 0);
  assert.ok(!view(shop, 0, 0) && !view(house, 0, 0));
  const fallback = sightline(path, 65, true, new BufferGeometry());
  assert.ok(fallback(shop, 0, 0) && fallback(house, 0, 0));
});

test("車の通る部分と急カーブの途中は避け、空地の側の実在建物を保持", () => {
  const g = roadGeometry(path, 65, false, () => 0);
  install(g, 7.4, 1.78);
  const view = sightline(path, 65, false, g);
  assert.ok(view(rect(-1, 2.98, 1, 1), 0, 0));
  assert.ok(!view(rect(-1, 3.91, 1, 1), 0, 0));
  install(g, 3.2, 0.67);
  assert.ok(!view(rect(-1, 2.21, 1, 1), 0, 0));
  assert.ok(view(rect(0.021, -0.003, 0.001, 0.006), 0, 0));
  assert.ok(view(rect(-120, -86, 230, 100), 0, 0));
  const curve = (t) =>
    new Vector3(128 + Math.min(t - 0.5, 0), 0, -128 + Math.max(0, t - 0.5));
  const walk = roadGeometry(curve, 69, true, () => 0);
  install(
    walk,
    (t) => (t < 0.36 ? 2 : 6),
    (t) => (t < 0.36 ? 0 : 3.83),
  );
  const clear = sightline(curve, 69, true, walk);
  for (let j = 0; j <= 1100; j++) {
    const t = j / 1100;
    const q = bearings({ at: curve, length: 69 }, t, false, 4.8, 0).lane;
    const e = curve(t),
      attr = walk.getAttribute("offsetM");
    const k = t * (attr.count / 2 - 1),
      m = k % 1;
    const side =
      attr.getX(Math.floor(k) * 2) * (1 - m) +
      attr.getX(Math.ceil(k) * 2) * m +
      0.034 * Math.sin(t * 153);
    const x = (e.x - 128) * 69 + side * q.z,
      z = (e.z + 128) * 69 - side * q.x;
    assert.ok(
      clear(rect(x - 0.02, z - 0.02, 0.04, 0.04), 128, -128),
      String(j),
    );
  }
});

test("頭上の庇まで含め、折れ点、短い連続曲がり角、折り返しの外側を取りこぼさない", () => {
  const pts = [
    [0, 0],
    [16, 0],
    [16, 2.3],
    [15.4, 2.3],
    [15.4, 6.2],
    [24, 6.2],
    [24, 6.2],
    [18, 6.2],
    [17.82, 6.9],
    [12, 18],
  ].map(([x, z]) => new Vector3(x / 69, 0, z / 69));
  const { at, size, lengths } = cameraPath(pts);
  const length = 69 * size,
    path = { at, length };
  const g = roadGeometry(at, length, true, () => 0);
  install(g, 5, (t) => 2.65 + 0.98 * Math.sin(t * 13));
  const check = sightline(at, length, true, g, lengths);
  const a = g.getAttribute("offsetM");
  const steps = Math.ceil(length / 0.041);
  for (let j = 0; j <= steps; j++) {
    const t = j / steps,
      lane = bearings(path, t, false, 4.8, 0).lane;
    const p = at(t).multiplyScalar(69);
    const k = t * (a.count / 2 - 1);
    const offset =
      a.getX(Math.floor(k) * 2) * (1 - (k % 1)) +
      a.getX(Math.ceil(k) * 2) * (k % 1);
    for (const edge of [-0.98, 0.98]) {
      const w = offset + edge + 0.03312 * Math.sin(t * length * 4.25);
      assert.ok(
        check(
          rect(p.x + lane.z * w - 0.01, p.z - lane.x * w - 0.01, 0.02, 0.02),
          0,
          0,
        ),
        "step " + j + "/" + edge,
      );
    }
  }
});
