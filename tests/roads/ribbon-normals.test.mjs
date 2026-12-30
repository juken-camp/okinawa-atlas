import assert from "node:assert/strict";
import { test } from "node:test";
import * as T from "three";
import { roadGeometry } from "../../drive/roads/ribbon.ts";
import { changedDeck } from "../../drive/roads/grades.ts";

function check(g, start, end, shift) {
  const { position, normal } = g.attributes;
  const prior = normal.array.slice();
  for (let i = start; i <= end; i++) {
    const y = shift + 0.004 * Math.sin(i / 7);
    position.setY(i * 2, y);
    position.setY(i * 2 + 1, y);
  }
  const frozen = position.array.slice();
  changedDeck(g, start, end);
  const reference = new T.BufferGeometry();
  reference.setIndex(g.index);
  reference.setAttribute("position", position);
  reference.computeVertexNormals();
  assert.deepEqual(normal.array, reference.attributes.normal.array);
  assert.deepEqual(position.array, frozen);
  const low = Math.max(0, start - 1) * 6;
  const high = Math.min(prior.length, (end + 2) * 6);
  assert.deepEqual(normal.array.slice(0, low), prior.slice(0, low));
  assert.deepEqual(normal.array.slice(high), prior.slice(high));
}

test("grade changes retain both ribbon normals on straights and bends", () => {
  for (const walk of [false, true]) {
    for (const path of [
      (t) => new T.Vector3((120 * t) / 69, 0, 0),
      (t) => new T.Vector3(Math.sin(2 * t), 0, Math.cos(2 * t)),
    ]) {
      const g = roadGeometry(path, 120, walk, () => 0);
      const last = g.attributes.position.count / 2 - 1;
      check(g, 0, last, 0);
      check(g, 0, 0, 0.001);
      check(g, 13, 13, -0.002);
      check(g, 41, 56, 0.003);
      check(g, last, last, -0.001);
    }
  }
});

test("a collapsed face keeps a finite downward shadow normal", () => {
  const g = roadGeometry((t) => new T.Vector3(t, 0, 0), 69, false, () => 0);
  const { position, normal } = g.attributes;
  for (let i = 12; i < 18; i++) position.setXYZ(i, 0, 0, 0);
  changedDeck(g, 6, 8);
  for (const i of [14, 15]) {
    assert.deepEqual(
      [normal.getX(i), normal.getY(i), normal.getZ(i)],
      [0, -1, 0],
    );
  }
});
