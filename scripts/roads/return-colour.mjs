// Sample the colour break across the end of the mapped asphalt at the
// Ishigaki T. Use exactly the same ground points, on the verge beyond the
// drain, with pinning in capture.mjs. This is a JPEG screen contrast test.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { Vector3, PerspectiveCamera } from "three";

function sample(dir) {
  const file = dir + "/ishigaki/";
  const json = (name) => JSON.parse(readFileSync(file + name + ".json"));
  const { views, viewport, errors } = json("stats");
  assert.deepEqual(errors, []);
  const {
    camera,
    euler,
    buffer: [w, h],
    fov,
  } = views.flank;
  const c = new PerspectiveCamera(
    fov,
    viewport.width / viewport.height,
    0.0001,
    100,
  );
  c.position.fromArray(camera);
  c.rotation.set(...euler, "YXZ");
  c.updateMatrixWorld();
  const rgb = execFileSync(
    "magick",
    [file + "flank.jpg", "-depth", "8", "rgb:-"],
    { maxBuffer: w * h * 4 },
  );
  assert.equal(rgb.length, 3 * w * h);
  const { samples } = json("profile");
  function station(n, r) {
    const row = samples.find((a) => Math.abs(a[0] - n * 1.499645) < 0.1);
    const a = new Vector3(...row.slice(1, 4)),
      b = new Vector3(...row.slice(4, 7));
    return a.lerp(b, 0.5 + r / (69 * a.distanceTo(b)));
  }
  function luma(pt) {
    const p = pt.project(c),
      x = (1 + p.x) * 0.5 * w - 0.5,
      y = (1 - p.y) * 0.5 * h - 0.5;
    assert.ok(Math.abs(p.z) < 1 && x >= 0 && y >= 0 && x < w - 1 && y < h - 1);
    let s = 0;
    for (let i = Math.floor(x); i <= Math.floor(x) + 1; i++)
      for (let j = Math.floor(y); j <= Math.floor(y) + 1; j++) {
        const k = (j * w + i) * 3;
        s +=
          (1 - Math.abs(i - x)) *
          (1 - Math.abs(j - y)) *
          (0.2126 * rgb[k] + 0.7152 * rgb[k + 1] + 0.0722 * rgb[k + 2]);
      }
    return s;
  }
  const delta = [];
  for (let k = 0; k < 25; k++) {
    const d = 4.08 + k * 0.02;
    const at = (n) => station(109, d).lerp(station(n, d), 0.11);
    delta.push(Math.abs(luma(at(108)) - luma(at(110))));
  }
  delta.sort((a, b) => a - b);
  return {
    camera,
    euler,
    w,
    h,
    fov,
    n: delta.length,
    median: delta[12],
    p95: delta[23],
  };
}
const [a, b] = process.argv.slice(2).map(sample);
for (const k of ["camera", "euler", "w", "h", "fov"])
  assert.deepEqual(a[k], b[k]);
console.log(JSON.stringify([a, b]));
