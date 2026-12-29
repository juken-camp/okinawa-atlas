// Classify only the rendered approaches. The underlying branch and
// the white bars provide independent negative controls for a change.
// Usage: node scripts/roads/crossing-image.mjs bank-east-walk A B
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { PerspectiveCamera, Vector3 } from "three";
import { crossingBed } from "./crossing-bed.mjs";
import { accessRoutes, exitRoutes } from "./shore-routes.mjs";

const [id, ...dirs] = process.argv.slice(2);
assert.ok(dirs.length > 1);
const c = [...accessRoutes(), ...exitRoutes()].find((q) => q.id === id);
const { rows, origin, radius } = await crossingBed(c, true);
const runs = dirs.map((dir) => {
  const root = dir + "/" + id;
  const shot = JSON.parse(readFileSync(root + "/stats.json"));
  assert.ok(shot.clearMotion && shot.errors.length === 0);
  assert.equal(shot.course.id, c.id);
  return { shot, root };
});
const { viewport, views, rows: motion } = runs[0].shot;
const frames = [
  "clear",
  ...(views.flank ? ["flank"] : []),
  ...motion.map((_, i) => "frame-" + String(i).padStart(3, "0")),
];
const results = {};
const note = (xs) => {
  if (!xs.length) return null;
  const h = xs.map(([r, g, b]) => r - b).sort((a, b) => a - b);
  return {
    n: xs.length,
    red: h[Math.floor(h.length / 2)],
    warm: h.filter((v) => v >= 12).length,
    white: xs.filter((p) => p.every((x) => x >= 192)).length,
  };
};
for (const key of frames) {
  const move = key.startsWith("frame-");
  const view = (shot) =>
    move ? shot.rows[Number(key.slice(6))] : shot.views[key];
  const p = view(runs[0].shot);
  const cam = new PerspectiveCamera(
    p.fov,
    viewport.width / viewport.height,
    0.0001,
    100,
  );
  cam.position.fromArray(p.camera);
  cam.rotation.set(...p.euler, "YXZ");
  cam.updateMatrixWorld();
  const [w, h] = move ? p.buffer : [viewport.width, viewport.height];
  const samples = { slabs: [], road: [], bars: [] };
  for (const q of rows) {
    const d = Math.abs(q.d);
    if (Math.abs(d - radius) < 0.2) continue;
    const pt = new Vector3(
      origin[0] + q.x / 69,
      q.y / 69,
      origin[1] + q.z / 69,
    ).project(cam);
    if (pt.z > 1 || pt.z < -1 || Math.abs(pt.x) > 0.94 || Math.abs(pt.y) > 0.94)
      continue;
    const i = Math.floor((1 + pt.x) * w * 0.5),
      j = Math.floor((1 - pt.y) * h * 0.5);
    const pixel = 3 * (i + j * w);
    if (!q.asphalt) {
      if (q.slab && q.crossing) samples.slabs.push(pixel);
    } else {
      const gap = Math.abs(d - Math.round(d));
      if (gap < 0.14) samples.bars.push(pixel);
      if (gap > 0.36) samples.road.push(pixel);
    }
  }
  results[key] = runs.map(({ shot, root }) => {
    assert.deepEqual(shot.viewport, viewport);
    for (const field of ["camera", "euler", "fov", "buffer"])
      assert.deepEqual(view(shot)[field], p[field]);
    const rgb = execFileSync(
      "magick",
      [root + "/" + key + ".jpg", "-depth", "8", "rgb:-"],
      { maxBuffer: 32 << 20 },
    );
    assert.equal(rgb.length, 3 * w * h);
    return Object.fromEntries(
      Object.entries(samples).map(([k, list]) => [
        k,
        note(list.map((i) => [rgb[i], rgb[i + 1], rgb[i + 2]])),
      ]),
    );
  });
}
const summaries = {};
for (const [key, views] of Object.entries(results)) {
  const group = key.startsWith("frame-") ? "frames" : key;
  const totals = (summaries[group] ??= runs.map(() => ({})));
  for (const [i, view] of views.entries()) {
    for (const [name, q] of Object.entries(view)) {
      const tally = (totals[i][name] ??= [0, 0, 0]);
      if (q) {
        tally[0] += q.n;
        tally[1] += q.warm;
        tally[2] += q.white;
      }
    }
  }
}
console.log(
  JSON.stringify({
    id,
    dirs,
    counts: ["samples", "red-blue>=12", "white"],
    summaries,
    ...(process.env.DETAIL ? { results } : {}),
  }),
);
