import test from "node:test";
import assert from "node:assert/strict";
import { BufferGeometry, BufferAttribute, Float32BufferAttribute } from "three";
import {
  backdropAt,
  crownBase,
  enclosureAt,
  linedAt,
  portalLight,
} from "../drive/enclosure.ts";
import { localFloor } from "../drive/walk-height.ts";

const close = (x, y) => assert.ok(Math.abs(x - y) < 1e-6, `${x} ≠ ${y}`);
function street() {
  const g = new BufferGeometry();
  g.setAttribute(
    "roadWidth",
    new Float32BufferAttribute(new Array(10).fill(8), 1),
  );
  g.userData.under = new Uint8Array([0, 0, 1, 1, 0]);
  return g;
}

test("an old tunnel still shelters the eye with no lining attribute", () => {
  const g = street();
  assert.equal(linedAt(g, 2), false);
  assert.equal(enclosureAt(g, 2), 1);
  assert.equal(enclosureAt(g, 0), 0);
  assert.equal(enclosureAt(g, 1.5), 0.5);
  assert.equal(enclosureAt(g, 3.5), 0.5);
  assert.equal(enclosureAt(g, 4.1), 0);
  assert.equal(enclosureAt(g, 1.25), enclosureAt(g, 3.75));
  assert.equal(enclosureAt(g, -4), 0);
  assert.equal(enclosureAt(new BufferGeometry(), 0), 0);
  assert.equal(enclosureAt(g, NaN), 0);
  delete g.userData.under;
  assert.equal(enclosureAt(g, 2), 0);
});

test("paired, normalised shade controls the backdrop without reading skylight or a stale page", () => {
  const g = street();
  const bytes = new Uint8Array(
    [0, 64, 255, 251, 0].flatMap((x) => [x, 228, x, 228]),
  );
  g.setAttribute("cover", new BufferAttribute(bytes, 2, true));
  assert.equal(enclosureAt(g, 0), 0);
  close(enclosureAt(g, 1), 64 / 255);
  close(enclosureAt(g, 1.5), (64 / 255 + 1) / 2);
  assert.equal(linedAt(g, 1), false);
  assert.equal(linedAt(g, 2), true);
  assert.equal(linedAt(g, 3), true);
  const reverse = [4, 3, 2, 1, 0].map((i) => enclosureAt(g, i));
  assert.deepEqual(
    reverse.slice().reverse(),
    [0, 1, 2, 3, 4].map((i) => enclosureAt(g, i)),
  );
  bytes.fill(0);
  assert.equal(linedAt(g, 2), false);
  assert.equal(enclosureAt(g, 2), 0);
  g.deleteAttribute("cover");
  assert.equal(enclosureAt(g, 2), 1);
});

test("walking through a portal samples the current eye and releases cover outside the wall", () => {
  const g = street();
  const positions = [0, 4, 8, 12, 16].flatMap((z) => [
    -8 / 69,
    0,
    z / 69,
    8 / 69,
    0,
    z / 69,
  ]);
  g.setAttribute("position", new Float32BufferAttribute(positions, 3));
  const roof = (x, z) => {
    let r = 0;
    localFloor(g, 16, 0.5, x / 69, z / 69, 0, 0, (i, d) => {
      r = enclosureAt(g, i, d);
    });
    return r;
  };
  close(roof(0, 2), 0);
  close(roof(0, 6), 0.5);
  close(roof(3.95, 10), 1);
  close(roof(-4, 10), 1);
  close(roof(6, 10), 0);
  close(roof(0, 17), 0);
  close(roof(29, 8), 0);
});

test("rain recedes continuously, headlamps stay on at night and both fade in the air", () => {
  const street = portalLight(0, 0, 0);
  const middle = portalLight(1, 0, 0);
  assert.deepEqual(street, { drops: 1, beam: 0 });
  assert.equal(middle.drops, 0);
  assert.ok(middle.beam > 0);
  for (let i = 0; i < 100; i++) {
    const a = portalLight(i / 100, 0, 0),
      b = portalLight((i + 1) / 100, 0, 0);
    assert.ok(a.drops >= b.drops && a.beam <= b.beam);
    assert.equal(portalLight(i / 100, 0, 1).beam, 5.65);
    assert.deepEqual(portalLight(i / 100, 1, 1), { drops: 0, beam: 0 });
  }
});

test("trees on the ridge keep their roots above a tunnel, and low crowns stay outside", () => {
  const q = { w: 8, y: 42, d: 8, under: 1 };
  assert.equal(crownBase(q, 8, 42, 41.9), undefined);
  // Low shrubs and hedges at the edge of the fallback lining.
  const rim = { ...q, d: q.w / 2 + 2.12 };
  assert.equal(crownBase(rim, 1.3, 42, 41.9), undefined);
  assert.equal(crownBase(rim, 1.3, 48, 41.9), 48);
  assert.equal(crownBase(q, 8, 55, 41.9), 55);
  assert.equal(crownBase({ ...q, d: 14 }, 8, 42, 41.9), 41.9);
  assert.equal(crownBase({ ...q, under: 0 }, 8, 55, 41.9), 41.9);
});

test("there is shoulder clearance beside a walking eye and no duplicate lining on newer streets", () => {
  const g = street();
  g.userData.walk = true;
  for (const offset of [4.83, 5.3, -5.3]) {
    g.setAttribute(
      "offsetM",
      new Float32BufferAttribute(new Array(10).fill(offset), 1),
    );
    const clearance = backdropAt(g, 2, 8) - 0.16 - Math.abs(offset);
    assert.ok(clearance > 0.54);
    assert.equal(enclosureAt(g, 2, offset), 1);
  }
  g.setAttribute(
    "cover",
    new Float32BufferAttribute([0, 0, 0, 0, 1, 1, 1, 1, 0, 0], 1),
  );
  close(backdropAt(g, 2, 8), 5.3);
  close(backdropAt(g, 0, 8), 4.84);
});
