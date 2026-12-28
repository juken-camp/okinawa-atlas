// Screen-space gaps along the rendered axes of the crossing hangers.
// This compares EQUAL camera poses, not surveyed hanger positions.
// Inspect the actual side images as well; sky texture, JPEG compression
// and occlusion can all affect local contrast.
import { inspectCourse } from "./geometry.mjs";
import { bridgeRoutes } from "./bridge-routes.mjs";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { PerspectiveCamera, Vector3 } from "three";
import assert from "node:assert/strict";

const paths = process.argv.slice(2);
if (!paths.length)
  throw Error(
    "Supply one or more bridge-sesoko-car/ capture paths (FLANK=120)",
  );
const sets = paths.map((p) => JSON.parse(readFileSync(p + "/stats.json")));
const {
  course,
  viewport: { width, height },
} = sets[0];
const totals = paths.map(() => ({ n: 0, max: 0, run: 0, delta: [] }));
const c = bridgeRoutes().find((c) => c.id === course.id);
let hangers = 0;
const changes = paths.map(() => []);
const history = new Map();
const count = process.env.WIRE_FRAMES ? sets[0].rows.length : 1;
await inspectCourse({ ...c, metres: course.metres }, ({ scene }) => {
  const mesh = scene.getObjectByName("bridge-pickets");
  mesh.updateMatrixWorld(true);
  const { position, uv } = mesh.geometry.attributes;
  for (let r = 0; r < count; r++) {
    const view = (s) => (process.env.WIRE_FRAMES ? s.rows[r] : s.views.flank);
    const key = process.env.WIRE_FRAMES
      ? "frame-" + String(r).padStart(3, "0")
      : "flank";
    const shot = view(sets[0]);
    const [w, h] = process.env.WIRE_FRAMES ? shot.buffer : [width, height];
    const camera = new PerspectiveCamera(shot.fov, width / height, 0.0001, 100);
    camera.position.fromArray(shot.camera);
    camera.rotation.set(...shot.euler, "YXZ");
    camera.updateMatrixWorld(true);
    const files = paths.map((path, i) => {
      const { viewport } = sets[i];
      assert.deepEqual([viewport.width, viewport.height], [width, height]);
      if (process.env.WIRE_FRAMES)
        assert.deepEqual(view(sets[i]).buffer, [w, h]);
      const pose = view(sets[i]);
      assert.deepEqual(pose.camera, shot.camera);
      assert.deepEqual(pose.euler, shot.euler);
      assert.equal(pose.fov, shot.fov);
      const gray = execFileSync("magick", [
        path + "/" + key + ".jpg",
        "-colorspace",
        "gray",
        "-depth",
        "8",
        "gray:-",
      ]);
      assert.equal(gray.length, w * h);
      const sample = (x, y) => gray[Math.floor(y) * w + Math.floor(x)];
      return Object.assign(totals[i], { sample });
    });
    const world = (i) =>
      new Vector3()
        .fromBufferAttribute(position, i)
        .applyMatrix4(mesh.matrixWorld);
    const pixel = (q) => {
      const p = q.clone().project(camera);
      if (p.z > 1 || p.z < -1) return [NaN, NaN];
      return [(p.x + 1) * w * 0.5, (1 - p.y) * h * 0.5];
    };
    for (let i = 0; i < position.count; i += 2) {
      if (uv.getY(i) >= 0) continue;
      if (!r) hangers++;
      const start = world(i),
        end = world(i + 2);
      const [u, v] = pixel(start),
        [a, b] = pixel(end);
      i += 2;
      const d = Math.hypot(a - u, b - v);
      if (!(d >= 18 && d < Math.max(w, h) * 8)) continue;
      const nx = (b - v) / d,
        ny = (u - a) / d;
      const contrast = (x, y) => {
        if (!(x >= 5 && x <= w - 5 && y >= 5 && y <= h - 5)) return;
        const values = files.map((f) => {
          const q = (t) => f.sample(x + t * nx, y + t * ny);
          const l = q(-2.5),
            right = q(2.5);
          if (Math.min(l, right) < 140 || Math.abs(l - right) > 20) return;
          return 0.5 * (l + right) - Math.min(q(-0.55), q(0), q(0.55));
        });
        if (values.every((v) => v !== undefined)) return values;
      };
      // Reproject the same world points in adjacent frames. Local
      // contrast cancels most of the large-scale gradient in the sky.
      if (count > 1)
        for (let k = 2; k <= 18; k++) {
          const [x, y] = pixel(start.clone().lerp(end, k / 20));
          const value = contrast(x, y);
          if (!value) continue;
          const id = i * 32 + k,
            previous = history.get(id);
          if (previous?.frame === r - 1)
            value.forEach((v, j) =>
              changes[j].push(Math.abs(v - previous.value[j])),
            );
          history.set(id, { frame: r, value });
        }
      for (const f of files) f.run = 0;
      for (let k = 5; k < d - 5; k++) {
        const x = u + ((a - u) * k) / d,
          y = v + ((b - v) * k) / d;
        const samples = contrast(x, y);
        if (!samples) {
          for (const f of files) f.run = 0;
          continue;
        }
        files.forEach((f, j) => {
          f.delta.push(samples[j]);
          if (samples[j] < 8) {
            f.n++;
            f.max = Math.max(f.max, ++f.run);
          } else f.run = 0;
        });
      }
    }
  }
});
assert.ok(hangers > 0);
for (const [i, f] of totals.entries()) {
  const v = f.delta.sort((a, b) => a - b);
  const drift = changes[i].sort((a, b) => a - b);
  assert.ok(v.length > 0);
  console.log(
    JSON.stringify({
      path: paths[i],
      hangers,
      frames: count,
      samples: v.length,
      gaps: f.n,
      pairs: drift.length,
      p50Change: drift[Math.floor(drift.length * 0.5)],
      p95Change: drift[Math.floor(drift.length * 0.95)],
      longest: f.max,
      p10: v[Math.floor(v.length * 0.1)],
      median: v[Math.floor(v.length * 0.5)],
      p90: v[Math.floor(v.length * 0.9)],
    }),
  );
}
