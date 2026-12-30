import { test } from "node:test";
import assert from "node:assert/strict";
import { PerspectiveCamera } from "three";
import { profileRays } from "../../scripts/roads/profile-rays.mjs";

function view(rows, pixels = 852) {
  const camera = new PerspectiveCamera(54, 1, 0.0001, 100);
  camera.position.set(0, 1.45 / 69, 0);
  camera.updateMatrixWorld();
  const profile = rows.map(([m, y, w = 7]) => [
    m,
    -8.4 / 69,
    y / 69,
    -m / 69,
    8.4 / 69,
    y / 69,
    -m / 69,
    w,
  ]);
  return profileRays(profile)(camera, [pixels, pixels]);
}
test("坂の向こうに投影した測定点と手前の路面を区別する", () => {
  const rows = [
    [0, 0],
    [3, 1],
    [6, 1.55],
    [9, 1],
    [12, 0],
    [19, 0],
  ];
  const sight = view(rows);
  assert.equal(sight(0, -3 / 69, 1), "local");
  assert.equal(sight(0, -12 / 69, 0), "behind");
  assert.equal(sight(0, -12 / 69, 0), view(rows.reverse())(0, -12 / 69, 0));
});
test("各画素が遠くまでまたがる場合、中心に路面があっても同じ舗装の比較としない", () => {
  const plane = [
    [0, 0],
    [30, 0],
    [90, 0],
  ];
  assert.equal(view(plane)(0, -9 / 69, 0), "local");
  assert.equal(view(plane, 24)(0, -9 / 69, 0), "wide");
  assert.equal(view(plane)(0, -60 / 69, 0), "wide");
});
test("描画範囲の余白や途切れた標本を手前の舗装と判定しない", () => {
  assert.equal(
    view([
      [0, 0],
      [9, 1, 3],
      [18, 0, 3],
    ])(6 / 69, -12 / 69, 0),
    "uncertain",
  );
  assert.equal(
    view([
      [0, 0],
      [4, 0],
    ])(0, -10 / 69, 0),
    "uncertain",
  );
  assert.equal(
    view([
      [0, 0],
      [0, 0],
    ])(0, -10 / 69, 0),
    "uncertain",
  );
});
