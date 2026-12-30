// Replay paired A/B/marker PNGs from one render, with the submitted road
// vertices and camera in that frame. No browser, source revision, tile or
// intermediate image is needed. Requires Three.js and ImageMagick 7.
// node tactile-temporal.mjs <run1/stats.json> <run2/stats.json> ...
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import * as T from "three";

function frame(row) {
  const { paintRows, paintTop, states, orig, trial, mark } = row.tactile;
  const state = states[0];
  for (const s of states.slice(1)) assert.deepEqual(s, state);
  const [w, h] = row.buffer;
  assert.deepEqual(state.viewport, [0, 0, w, h]);
  const view = new T.Matrix4().fromArray(state.view);
  const camera = new T.Vector3().setFromMatrixPosition(view.clone().invert());
  assert.ok(camera.distanceTo(new T.Vector3(...row.camera)) < 1e-8);
  const clip = new T.Matrix4().fromArray(state.projection).multiply(view);
  const inverse = clip.clone().invert();
  const meshes = [];
  function add(vertices, index, world) {
    const geo = new T.BufferGeometry();
    geo.setAttribute("position", new T.Float32BufferAttribute(vertices, 3));
    const mesh = new T.Mesh(
      geo,
      new T.MeshBasicMaterial({ side: T.DoubleSide }),
    );
    if (world) mesh.matrixWorld.fromArray(world);
    geo.setIndex(index);
    meshes.push(mesh);
  }
  const indices = [];
  for (let i = 1; i < paintRows.length; i++) {
    assert.equal(paintRows[i].i, paintRows[i - 1].i + 1);
    const n = 2 * (i - 1);
    indices.push(n, n + 1, n + 2, n + 2, n + 1, n + 3);
  }
  add(
    paintRows.flatMap((r) => r.values.position),
    indices,
  );
  if (paintTop) add(paintTop.vertices, paintTop.index, paintTop.matrix);
  function hit(x, y) {
    const direction = new T.Vector3(
      (2 * x + 1) / w - 1,
      1 - (2 * y + 1) / h,
      0.25,
    )
      .applyMatrix4(inverse)
      .sub(camera)
      .normalize();
    const ray = new T.Raycaster(camera, direction, 0, 0.55);
    const point = ray.intersectObjects(meshes, false)[0];
    if (point) return { p: point.point, layer: meshes.indexOf(point.object) };
  }
  const [a, b, m] = [orig, trial, mark].map((png) =>
    execFileSync("magick", ["png:-", "-depth", "8", "rgba:-"], {
      input: Buffer.from(png, "base64"),
      maxBuffer: 5 * w * h,
    }),
  );
  const mask = new Uint8Array(w * h),
    candidates = [];
  for (let k = 0; k < 4 * w * h; k += 4) {
    const marked = m.readUInt32BE(k) !== a.readUInt32BE(k);
    assert.equal(a[k + 3], b[k + 3]);
    if (!marked) assert.equal(a.readUInt32BE(k), b.readUInt32BE(k));
    if (marked && m[k + 2] === 255 && m[k] >= 147 && m[k + 1] >= 147) {
      mask[k / 4] = 1;
      candidates.push(k / 4);
    }
  }
  function read({ p, layer }) {
    const n = p.clone().applyMatrix4(clip);
    const x = ((n.x + 1) * w) / 2 - 0.5,
      y = ((1 - n.y) * h) / 2 - 0.5;
    if (Math.abs(n.z) > 1 || x < 0 || y < 0 || x >= w - 1 || y >= h - 1) return;
    const snap = (v) =>
      Math.abs(v - Math.round(v)) < 1e-5 ? Math.round(v) : v;
    const i = Math.floor(snap(x)),
      j = Math.floor(snap(y));
    const u = snap(x) - i,
      v = snap(y) - j,
      t = i + j * w;
    const taps = [t, t + 1, t + w, t + w + 1];
    if (!taps.every((k) => mask[k])) return;
    const point = hit(x, y);
    if (point?.layer !== layer || point.p.distanceTo(p) * 69 > 0.002) return;
    const weights = [(1 - u) * (1 - v), u * (1 - v), (1 - u) * v, u * v];
    return [a, b].map((c) =>
      taps.reduce(
        (sum, q, k) =>
          sum +
          weights[k] *
            (0.2126 * c[4 * q] + 0.7152 * c[4 * q + 1] + 0.0722 * c[4 * q + 2]),
        0,
      ),
    );
  }
  return { hit, w, read, candidates };
}

function inspect(file) {
  const { course, rows, errors } = JSON.parse(readFileSync(file));
  assert.ok(!course.holdout && !errors.length && rows.length >= 3);
  const frames = rows.map(frame);
  const result = {
    used: 0,
    before8: 0,
    after8: 0,
    before24: 0,
    after24: 0,
    worse8: 0,
  };
  for (let i = 1; i < frames.length - 1; i++) {
    const { hit, w, candidates } = frames[i];
    for (const q of candidates) {
      const p = hit(q % w, Math.floor(q / w));
      if (!p) continue;
      const values = [-1, 0, 1].map((d) => frames[i + d].read(p));
      if (values.some((v) => !v)) continue;
      result.used++;
      const [old, trial] = [0, 1].map((k) => {
        const [a, b, c] = values.map((v) => v[k]);
        return (b - a) * (b - c) > 0
          ? Math.min(Math.abs(b - a), Math.abs(b - c))
          : 0;
      });
      result.before8 += Number(old > 8);
      result.after8 += Number(trial > 8);
      result.before24 += Number(old > 24);
      result.after24 += Number(trial > 24);
      result.worse8 += Number(trial - old > 8);
    }
  }
  return result;
}

const sum = {};
assert.ok(process.argv.length > 2, "Provide paired stats.json paths.");
for (const file of process.argv.slice(2)) {
  const data = inspect(file);
  console.log(file, JSON.stringify(data));
  for (const k in data) sum[k] = (sum[k] ?? 0) + data[k];
}
console.log("total", JSON.stringify(sum));
