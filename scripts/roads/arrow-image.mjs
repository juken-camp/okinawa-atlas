// Same visible guidance arrows, three consecutive captured frames.
// node scripts/roads/arrow-image.mjs route58 A B
// Capture with the navigation line on. Supply A to PIN_VIEW when recording B.
// Compare identical projections. The first run selects unobstructed points,
// subsequent runs cannot improve a score by hiding an arrow or the line.
// This is a JPEG screen-space proxy for upright, forward-facing runs only.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { PerspectiveCamera, Vector3 } from "three";
const [id, ...dirs] = process.argv.slice(2);
assert(id && dirs.length);
const read = (p) => JSON.parse(readFileSync(p));
const readRows = (d) => {
  const prefix = d + "/" + id + "/";
  const { course, viewport, point, length, errors, rows, clearMotion } = read(
    prefix + "stats.json",
  );
  assert.deepEqual(errors, []);
  assert.ok(!clearMotion && rows.length >= 3);
  const samples = read(prefix + "profile.json").samples.map((r) =>
    r.slice(0, 9),
  );
  const files = rows.map(
    (_, i) => prefix + "frame-" + String(i).padStart(3, "0") + ".jpg",
  );
  const bytes = execFileSync("magick", [...files, "-depth", "8", "rgb:-"], {
    maxBuffer: 128 << 20,
  });
  let head = 0;
  const images = rows.map(({ buffer: [w, h] }) =>
    bytes.subarray(head, (head += w * h * 3)),
  );
  assert.equal(head, bytes.length);
  return {
    images,
    pose: {
      course,
      viewport,
      point,
      length,
      samples,
      rows: rows.map(({ metres, buffer, camera, euler, fov }) => ({
        metres,
        buffer,
        camera,
        euler,
        fov,
      })),
    },
  };
};
const runs = dirs.map(readRows);
for (const r of runs) assert.deepEqual(r.pose, runs[0].pose);
const { viewport, length, samples, rows } = runs[0].pose;
const knots = samples.map((r) => {
  const a = new Vector3().fromArray(r, 1),
    b = new Vector3().fromArray(r, 4);
  return {
    c: a.clone().lerp(b, 0.5),
    n: b.sub(a).normalize().divideScalar(69),
    t: r[8],
  };
});
const origin = samples[0][0],
  step = samples[1][0] - origin;
function xyz(m, x = 0) {
  const f = (m - origin) / step,
    i = Math.floor(f),
    k = f - i,
    a = knots[i],
    b = knots[i + 1];
  assert.ok(a && b, "profile does not include arrow station");
  return a.c
    .clone()
    .lerp(b.c, k)
    .addScaledVector(a.n.clone().lerp(b.n, k), a.t + (b.t - a.t) * k + x);
}
const detail = [];
const round = (x) => +x.toFixed(2);
const high = (v) =>
  v.slice().sort((a, b) => a - b)[Math.ceil(v.length * 0.95) - 1];
const stats = (v) =>
  v.length
    ? {
        n: v.length,
        mean: round(v.reduce((s, x) => s + x, 0) / v.length),
        p95: round(high(v)),
        max: round(Math.max(...v)),
      }
    : { n: 0 };
function readFrame(row, i) {
  const {
    metres,
    camera,
    euler,
    fov,
    buffer: [w, h],
  } = row;
  const cam = new PerspectiveCamera(
    fov,
    viewport.width / viewport.height,
    0.0001,
    100,
  );
  cam.position.fromArray(camera);
  cam.rotation.set(...euler, "YXZ");
  cam.updateMatrixWorld();
  const project = (m, x = 0) => {
    const p = xyz(m, x).project(cam);
    return [((p.x + 1) * w) / 2 - 0.5, ((1 - p.y) * h) / 2 - 0.5, p.z];
  };
  const frame = new Map();
  for (
    let s = Math.ceil(metres / 7) * 7;
    s + 7.5 < Math.min(length, metres + 43, samples.at(-1)[0]);
    s += 7
  ) {
    // 0.047 of 7 m. At the centre of the chevron the slant term is 0.
    const m = s + 0.1645,
      d = m - metres;
    if (d < 5 || m - 1 < origin) continue;
    const [u, v, depth] = project(m),
      x = Math.round(u),
      y = Math.round(v);
    if (depth < -1 || depth > 1 || Math.min(x, y, w - x, h - y) < 6) continue;
    const thickness = project(m - 0.1645)[1] - project(m + 0.1645)[1];
    const width = Math.abs(project(m, 0.39)[0] - project(m, -0.39)[0]);
    // Reject turns, skyline, close overlap of successive arrows and small
    // projections where the available sky or white paint can dominate.
    if (thickness < 0.09 || width < 7 || v - project(m + 7)[1] < 2.9) continue;
    const near = thickness >= 2.5;
    if (!near && thickness > 1.9) continue;
    if (near && thickness > 8) continue;
    const border = Math.max(2, Math.ceil(thickness / 2) + 1);
    const values = runs.map(({ images }) => {
      const rgb = images[i];
      function measure(dy) {
        const k = 3 * ((y + dy) * w + x),
          r = rgb[k],
          g = rgb[k + 1],
          b = rgb[k + 2];
        return {
          Y: 0.2126 * r + 0.7152 * g + 0.0722 * b,
          blue: b - r > 90 && b - g > 44,
        };
      }
      const a = measure(-border),
        b = measure(border);
      const peak = Math.max(...[-1, 0, 1].map((dy) => measure(dy).Y));
      return { contrast: peak - (a.Y + b.Y) * 0.5, blue: a.blue && b.blue };
    });
    if (!values[0].blue) continue;
    const item = {
      i,
      s,
      d: round(d),
      uv: [round(u), round(v)],
      thickness: round(thickness),
      near,
      values: values.map((q) => round(q.contrast)),
      guide: values.map((q) => q.blue),
    };
    detail.push(item);
    if (!near) frame.set(s, item);
  }
  return frame;
}
const frames = rows.map(readFrame);
const results = runs.map((_, k) => {
  const deltas = [],
    steady = [],
    pulses = [],
    peaks = [];
  let triples = 0,
    stableTriples = 0;
  for (let i = 1; i < frames.length; i++) {
    for (const [s, here] of frames[i]) {
      const prev = frames[i - 1].get(s);
      if (!prev) continue;
      const fixed = rows[i - 1].buffer.join() === rows[i].buffer.join();
      const delta = here.values[k] - prev.values[k];
      deltas.push(Math.abs(delta));
      if (fixed) steady.push(Math.abs(delta));
      const next = frames[i + 1]?.get(s);
      if (!next) continue;
      const constant =
        fixed && rows[i].buffer.join() === rows[i + 1].buffer.join();
      triples++;
      if (constant) stableTriples++;
      const after = here.values[k] - next.values[k];
      if (
        delta * after > 0 &&
        Math.min(Math.abs(delta), Math.abs(after)) > 24
      ) {
        pulses.push([s, i, constant]);
        peaks.push([prev, here, next].map((v) => v.values[k]));
      }
    }
  }
  const all = detail.filter((q) => !q.near);
  const thin = all.filter((q) => q.thickness <= 0.8);
  const near = detail.filter((q) => q.near).map((q) => q.values[k]);
  return {
    points: all.length,
    guideLost: detail.filter((q) => !q.guide[k]).length,
    delta: stats(deltas),
    fixedDelta: stats(steady),
    triples,
    pulses: pulses.length,
    stableTriples,
    stablePulses: pulses.filter((q) => q[2]).length,
    subpixel: {
      contrast: stats(thin.map((q) => q.values[k])),
      under8: thin.filter((q) => q.values[k] < 8).length,
      over90: thin.filter((q) => q.values[k] > 90).length,
    },
    near: {
      contrast: stats(near),
      min: near.length ? Math.min(...near) : null,
    },
    ...(process.env.DETAIL === "1"
      ? {
          events: pulses.map(([s, i, fixed], j) => ({
            s,
            i,
            fixed,
            values: peaks[j],
          })),
        }
      : {}),
  };
});
console.log(
  JSON.stringify(
    { id, results, ...(process.env.DETAIL === "1" ? { detail } : {}) },
    null,
    2,
  ),
);
