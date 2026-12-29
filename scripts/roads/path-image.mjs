// Compare light either side of a trip endpoint which is in the middle
// of a continuous pavement. Same probes in every view. path-finish.mjs
// first checks the continuation, grade, true section and overlap.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { PerspectiveCamera, Vector3 } from "three";
const [id, ...dirs] = process.argv.slice(2);
const read = (p) => JSON.parse(readFileSync(p));
const q = (x) => Math.round(100 * x) / 100;
const stats = (xs) => {
  const a = xs.toSorted((a, b) => a - b);
  return [0.5, 0.95].map((f) => q(a[Math.ceil(f * a.length) - 1]));
};
const groups = dirs.map((d) => {
  const root = d + "/" + id;
  const shot = read(root + "/stats.json");
  assert.ok(!shot.errors.length && shot.clearMotion);
  return { root, shot };
});
const { root, shot } = groups[0];
const rows = read(root + "/profile.json").samples;
const point = (row) =>
  new Vector3().fromArray(row, 1).lerp(new Vector3().fromArray(row, 4), 0.5);
const end = point(rows.at(-1)),
  direction = end
    .clone()
    .sub(point(rows.at(-2)))
    .normalize();
const across = new Vector3(direction.z, 0, -direction.x).normalize();
assert.ok(Math.abs(rows.at(-1)[0] - shot.length) < 0.01);
const positions = [];
for (let k = 0; k < 11; k++)
  for (let j = -4; j <= 4; j++) {
    const at = end.clone().addScaledVector(across, (0.125 * j) / 69);
    positions.push(
      [-1, 1].map((s) =>
        at.clone().addScaledVector(direction, (s * (0.75 + 0.25 * k)) / 69),
      ),
    );
  }
const { width, height } = shot.viewport;
const views = {};
for (const frame of [
  "clear",
  ...shot.rows.map((_, i) => "frame-" + String(i).padStart(3, "0")),
]) {
  const pose = (a) =>
    frame === "clear" ? a.views.clear : a.rows[Number(frame.slice(6))];
  const ref = pose(shot);
  const [w, h] = frame === "clear" ? [width, height] : ref.buffer;
  const cam = new PerspectiveCamera(ref.fov, width / height, 0.0001, 100);
  cam.position.fromArray(ref.camera);
  cam.rotation.set(...ref.euler, "YXZ");
  cam.updateMatrixWorld();
  const probes = positions.map((pair) =>
    pair.map((p) => {
      const v = p.clone().project(cam);
      assert.ok(
        v.z < 1 && v.z > -1 && Math.abs(v.x) < 0.93 && Math.abs(v.y) < 0.93,
      );
      return [Math.floor((1 + v.x) * 0.5 * w), Math.floor((1 - v.y) * 0.5 * h)];
    }),
  );
  views[frame] = groups.map(({ root, shot }) => {
    assert.deepEqual(shot.viewport, { width, height });
    for (const field of ["camera", "euler", "fov", "buffer"])
      assert.deepEqual(pose(shot)[field], ref[field]);
    const pix = execFileSync(
      "magick",
      [root + "/" + frame + ".jpg", "-depth", "8", "rgb:-"],
      { maxBuffer: 16 << 20 },
    );
    assert.equal(pix.length, w * h * 3);
    const light = ([x, y]) => {
      const k = (y * w + x) * 3;
      return 0.2126 * pix[k] + 0.7152 * pix[k + 1] + 0.0722 * pix[k + 2];
    };
    const entries = probes.map(([left, right]) => [light(left), light(right)]);
    return {
      before: stats(entries.map((e) => e[0])),
      after: stats(entries.map((e) => e[1])),
      gap: stats(entries.map(([a, b]) => Math.abs(a - b))),
    };
  });
}
console.log(JSON.stringify({ id, dirs, n: positions.length, views }));
