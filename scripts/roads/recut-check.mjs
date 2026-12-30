// Integration check with the host terrain renderer. Run from the
// uncommitted rehearsal, or pass its drive/terrain-view.ts as argv[2].
// Deliberate step in the grade, not a measurement of incident frequency.
import { pathToFileURL } from "node:url";
import { inspectCourse } from "./geometry.mjs";
import { selected } from "./courses.mjs";
import { recut, streetGrid } from "../../drive/verge.ts";
import { focusTerrain } from "../../drive/roads/visibility.ts";
import { streetPatch, terrainNormals } from "../../drive/roads/grid.ts";
import { PerspectiveCamera, Frustum, Matrix4 } from "three";
import assert from "node:assert/strict";

const { terrainView } = await import(
  process.argv[2]
    ? pathToFileURL(process.argv[2])
    : new URL("../../drive/terrain-view.ts", import.meta.url)
);
const stops = {
  "shore-motobu-walk": [2025, 1150],
  "shore-kume-e-car": [355],
  "shore-north-car": [1280],
  "shore-tokashiki-walk": [1178],
  "shore-uruma-walk": [900],
  naha: [960],
  shuri: [240],
  tunnel: [450],
  "approach-takuji": [1375],
  "channel-geruma-walk": [210],
  "channel-north-car": [200],
};
process.env.COURSES = Object.keys(stops).join(",");
const list = selected();
// © OpenStreetMap contributors. Mountain approach in the h1 development set.
list.push({
  id: "ridge-01",
  area: 0,
  mode: "car",
  from: { lat: 26.6224856, lon: 128.1453466, name: "山側A" },
  to: { lat: 26.6158098, lon: 128.1484365, name: "山側B" },
});
stops["ridge-01"] = [415];
const views = [
  [0, 390 / 844, 83],
  [145, 390 / 844, 83],
  [-67, 1366 / 768, 62],
];
function frame(cam, p, angle) {
  cam.lookAt(
    p.x + Math.cos(angle),
    cam.position.y - 0.1,
    p.z + Math.sin(angle),
  );
  cam.updateMatrixWorld(true);
  return new Frustum().setFromProjectionMatrix(
    new Matrix4().multiplyMatrices(
      cam.projectionMatrix,
      cam.matrixWorldInverse,
    ),
  );
}
function measure(ctx, m) {
  const { g, at, length, height } = ctx,
    deck = g.userData.deck,
    pos = g.attributes.position;
  const t = m / length,
    p = at(t),
    left = Math.floor(p.x / 128) * 128,
    top = Math.floor(p.z / 128) * 128;
  const grid = streetGrid(
    left,
    top,
    2 * Math.round(p.x / 2),
    2 * Math.round(p.z / 2),
    height,
    { at, length, deck, t },
  );
  const w = grid.parameters.widthSegments + 1,
    h = grid.parameters.heightSegments + 1;
  const original = grid.index,
    { position: v, normal: n } = grid.attributes;
  const all = streetPatch(
    w,
    h,
    v.count - w * h,
    original.count - 6 * (w - 1) * (h - 1),
  );
  const read = terrainView(grid, left, top);
  assert.ok(read);
  const { graded } = g.userData,
    backup = pos.array.slice();
  const tangent = at((m + 2) / length).sub(at((m - 2) / length));
  const dir = Math.atan2(tangent.z, tangent.x);
  const reports = [];
  for (const [yaw, aspect, fov] of views) {
    const cam = new PerspectiveCamera(fov, aspect, 0.002, 12),
      angle = dir + (yaw * Math.PI) / 180;
    cam.position.set(p.x, deck(t) + 1.57 / 69, p.z);
    focusTerrain(deck, cam.position);
    read(frame(cam, p, angle));
    const version = v.version;
    for (let i = 0; i < pos.count; i++)
      pos.setY(i, backup[i * 3 + 1] - 0.32 / 69);
    g.userData.graded = true;
    recut(deck);
    const changed = v.version !== version;
    if (!changed) terrainNormals(grid);
    // Reference sees the entire surface, including faces behind the eye.
    all.index.array.set(original.array);
    all.attributes.position.array.set(v.array);
    terrainNormals(all);
    const target = all.attributes.normal.array;
    assert.ok(target.every(Number.isFinite));
    const mismatch = n.array.some((x, i) => x !== target[i]);
    read(frame(cam, p, angle + Math.PI));
    let invalid = 0,
      near = 0,
      wrong = 0;
    for (const i of new Set(
      grid.index.array.subarray(0, grid.drawRange.count),
    )) {
      const d = Math.hypot(
        n.getX(i) - target[3 * i],
        n.getY(i) - target[3 * i + 1],
        n.getZ(i) - target[3 * i + 2],
      );
      if (!Number.isFinite(d)) {
        invalid++;
        if (
          (v.getX(i) + left - p.x) ** 2 + (v.getZ(i) + top - p.z) ** 2 <=
          (120 / 69) ** 2
        )
          near++;
      } else if (d > 0.001) wrong++;
    }
    reports.push({ yaw, changed, mismatch, invalid, near, wrong });
    pos.array.set(backup);
    g.userData.graded = graded;
    recut(deck);
  }
  all.dispose();
  grid.dispose();
  return reports;
}
for (const sharedHeight of [false, true]) {
  const results = [];
  for (const c of list) {
    const pins = stops[c.id];
    await inspectCourse(
      { ...c, metres: pins[0] },
      async (ctx) => {
        for (const m of pins) {
          assert.ok(m < ctx.length);
          await ctx.update(m / ctx.length);
          const rows = measure(ctx, m);
          if (rows.some((r) => r.mismatch))
            console.log(JSON.stringify({ id: c.id, m, rows }));
          results.push(...rows);
        }
      },
      { trackArms: true, sharedHeight, portalPairs: true, hillside: true },
    );
  }
  const moving = results.filter((r) => r.changed);
  const sum = (k) => moving.reduce((a, b) => a + Number(b[k]), 0);
  const failed = results.filter((r) => r.mismatch).length;
  console.log(
    JSON.stringify({
      sharedHeight,
      views: results.length,
      changed: moving.length,
      failed,
      failedMoving: sum("mismatch"),
      invalid: sum("invalid"),
      near: sum("near"),
      wrong: sum("wrong"),
    }),
  );
  if (failed) process.exitCode = 1;
}
