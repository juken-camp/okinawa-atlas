// Compare actual screen pixels above a two-lane centre line, from the
// same camera, after two independent searches in opposite directions.
// Only for straight, unobstructed, dashed sections (inspect the images).
// node scripts/roads/paint-image.mjs kouri OLD NEW
// For different finishes of the same route (no reversal):
// FINISH=1 node scripts/roads/paint-image.mjs pave-ishimine-car OLD NEW
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { PerspectiveCamera, Vector3 } from "three";
const [id, ...runs] = process.argv.slice(2);
const read = (p) => JSON.parse(readFileSync(p));
const view = process.env.VIEW || "clear";
const n = (v) => +v.toFixed(3);
const dot = (a, b) => a.reduce((s, v, k) => s + v * b[k], 0);
let pose;
function readPose(dir) {
  const root = dir + "/" + id;
  const { views, viewport, errors, point, length } = read(root + "/stats.json");
  assert.deepEqual(errors, []);
  const { camera, euler, fov, metres } = views[view];
  const pin = { camera, euler, fov, viewport };
  pose ??= pin;
  assert.deepEqual(pin, pose);
  const { width: w, height: h } = viewport;
  const cam = new PerspectiveCamera(fov, w / h, 0.0001, 100);
  cam.position.fromArray(camera);
  cam.rotation.set(...euler, "YXZ");
  cam.updateMatrixWorld();
  const pix = execFileSync(
    "magick",
    [root + "/" + view + ".jpg", "-depth", "8", "rgb:-"],
    { maxBuffer: 16 << 20 },
  );
  assert.equal(pix.length, w * h * 3);
  function Y(pt) {
    const p = pt.clone().project(cam);
    if (p.z > 1 || p.z < -1 || Math.abs(p.x) > 0.98 || p.y < -0.93 || p.y > 0.1)
      return;
    const x = ((p.x + 1) * w) / 2 - 0.5,
      y = ((1 - p.y) * h) / 2 - 0.5;
    const u = Math.floor(x),
      v = Math.floor(y);
    let sum = 0;
    for (let i = 0; i <= 1; i++)
      for (let j = 0; j <= 1; j++) {
        const k = 3 * ((v + j) * w + u + i);
        sum +=
          (1 - Math.abs(u + i - x)) *
          (1 - Math.abs(v + j - y)) *
          dot([pix[k], pix[k + 1], pix[k + 2]], [0.2126, 0.7152, 0.0722]);
      }
    return sum;
  }
  const rows = read(root + "/profile.json").samples;
  const pointAt = (m, x) => {
    const t = (m - rows[0][0]) / (rows[1][0] - rows[0][0]),
      a = Math.floor(t);
    const r = rows[a],
      s = rows[a + 1];
    assert.ok(r && s);
    const pick = (v) =>
      new Vector3()
        .fromArray(v, 1)
        .lerp(new Vector3().fromArray(v, 4), 0.5 + x / 16.8);
    return pick(r).lerp(pick(s), t - a);
  };
  return { metres, point, length, Y, pointAt };
}
const finishes = !!process.env.FINISH;
if (finishes) assert.equal(runs.length, 2);
for (const dir of finishes ? runs.slice(0, 1) : runs) {
  const a = readPose(dir),
    b = readPose(finishes ? runs[1] : dir + "-back");
  if (finishes) {
    assert.equal(a.point.seek, b.point.seek);
    assert.equal(a.length, b.length);
  } else assert.equal(a.point.seek + b.point.seek, 1e4);
  const samples = [];
  for (let j = 30; j <= 230; j++) {
    const m = a.metres + j / 10;
    const p = a.pointAt(m, 0),
      left = a.pointAt(m, 0.24),
      right = a.pointAt(m, -0.24);
    const back = b.pointAt(finishes ? m : (1 - m / a.length) * b.length, 0);
    const dy = (p.y - back.y) * 69;
    const distance = Math.hypot(p.x - back.x, p.z - back.z) * 69;
    const contrast = (q) => {
      const c = q.Y(p),
        l = q.Y(left),
        r = q.Y(right);
      return c - (l + r) * 0.5;
    };
    const x = contrast(a),
      y = contrast(b);
    if (Number.isFinite(x + y))
      samples.push({
        m: n(m),
        x: n(x),
        y: n(y),
        dy: n(dy),
        distance: n(distance),
      });
  }
  assert.ok(samples.length > 50);
  const count = (f) => samples.filter(f).length;
  const mismatch = (t) => count((q) => q.x > t !== q.y > t);
  const summary = {
    dir,
    id,
    ...(finishes && { after: runs[1] }),
    measured: samples.length,
    span: [samples[0].m, samples.at(-1).m],
    maxHeight: Math.max(...samples.map((q) => Math.abs(q.dy))),
    maxOffset: Math.max(...samples.map((q) => q.distance)),
    light: [count((q) => q.x > 32), count((q) => q.y > 32)],
    mismatch: [24, 32, 48].map(mismatch),
    mad: n(
      samples.reduce((s, q) => s + Math.abs(q.x - q.y), 0) / samples.length,
    ),
  };
  console.log(
    JSON.stringify({ ...summary, ...(process.env.DETAIL && { samples }) }),
  );
}
