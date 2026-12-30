// Reproject the same XZ locations into three consecutive WebGL screenshots.
// Example: node scripts/roads/temporal.mjs <baseline dir> <trial dir>.
// This is a screen-space stability proxy. Moving props, shadows, JPEG coding
// and automatic resolution changes can all affect it. It is not an FPS test.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import {
  BufferGeometry,
  Float32BufferAttribute,
  PerspectiveCamera,
  Vector3,
} from "three";
import { selected, plan, pathAt } from "./courses.mjs";
import { surfaceAt } from "./contact.mjs";

import { profileRays } from "./profile-rays.mjs";
const checkSight = process.env.SIGHT === "1";
const dirs = process.argv.slice(2);
const rays =
  process.env.WALKERS === "1"
    ? (await import("./walker-rays.mjs")).walkerRays
    : null;
if (!dirs.length) throw Error("Expected one or more capture directories");
const read = (path) => JSON.parse(readFileSync(path));
const summary = () => ({ deltas: [], pulses: 0, trials: 0, skips: 0 });
function summarize({ deltas, pulses, trials, skips }) {
  const sorted = deltas.sort((a, b) => a - b);
  return {
    samples: sorted.length,
    delta: [0.5, 0.95].map((q) =>
      sorted.length
        ? +sorted[Math.ceil(q * sorted.length) - 1].toFixed(2)
        : null,
    ),
    pulses,
    trials,
    skips,
    percent: trials ? +((pulses * 100) / trials).toFixed(3) : null,
  };
}
function reader(dir, pivot) {
  const { rows, viewport, errors, pinned } = read(dir + "/stats.json");
  if (!rows.length || errors.length) throw Error(dir);
  const samples = read(dir + "/profile.json").samples;
  const g = new BufferGeometry(),
    points = [],
    idx = [];
  for (const [i, r] of samples.entries()) {
    points.push(...r.slice(1, 7));
    const a = i * 2;
    if (i + 1 < samples.length) idx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
  }
  g.setAttribute("position", new Float32BufferAttribute(points, 3));
  g.setIndex(idx);
  const height = surfaceAt(g, pivot.x, pivot.z);
  g.dispose();
  const files = rows.map(
    (_, i) => dir + "/frame-" + String(i).padStart(3, "0") + ".jpg",
  );
  const bytes = execFileSync("magick", [...files, "-depth", "8", "rgb:-"], {
    maxBuffer: 128 * 1024 * 1024,
  });
  let cursor = 0;
  const sight = checkSight && profileRays(samples);
  const frames = rows.map((r) => {
    const [w, h] = r.buffer;
    const rgb = bytes.subarray(cursor, (cursor += w * h * 3));
    const camera = new PerspectiveCamera(
      r.fov,
      viewport.width / viewport.height,
      0.0001,
      100,
    );
    camera.position.fromArray(r.camera);
    camera.rotation.set(...r.euler, "YXZ");
    camera.updateMatrixWorld();
    // Bilinear sampling at pixel centres; do not resize the camera buffer.
    function luma(x, z, y, uv) {
      const pt = new Vector3(x, y / 69, z).project(camera);
      if (
        pt.z > 1 ||
        pt.z < -1 ||
        Math.abs(pt.x) > 0.96 ||
        pt.y > 0.12 ||
        pt.y < -0.94
      )
        return;
      const u = ((pt.x + 1) * w) / 2 - 0.5,
        v = ((1 - pt.y) * h) / 2 - 0.5;
      if (uv) uv.push([+u.toFixed(3), +v.toFixed(3)]);
      const a = Math.floor(u),
        b = Math.floor(v);
      let sum = 0;
      for (let j = 0; j <= 1; j++)
        for (let i = 0; i <= 1; i++) {
          const k = ((b + j) * w + a + i) * 3;
          const R = rgb[k],
            G = rgb[k + 1],
            B = rgb[k + 2];
          if (B - R > 60 && B - G > 34) return; // avoid guide line
          const t = (1 - Math.abs(a + i - u)) * (1 - Math.abs(b + j - v));
          sum += t * (0.2126 * R + 0.7152 * G + 0.0722 * B);
        }
      return sum;
    }
    return {
      m: r.metres,
      luma,
      occluded: rays?.(r, camera),
      sight: sight && sight(camera, r.buffer),
    };
  });
  assert.equal(cursor, bytes.length, "JPEG size differs from WebGL buffer");
  function pointAt(x, z, m, side) {
    const u = (m - samples[0][0]) / (samples[1][0] - samples[0][0]);
    if (u < 0 || u >= samples.length - 1) return;
    const n = Math.floor(u),
      a = samples[n],
      b = samples[n + 1];
    const lerp = (k) => a[k] + (b[k] - a[k]) * (u - n);
    if (
      Math.abs(side) > lerp(7) * 0.5 - 0.17 ||
      Math.abs(side - lerp(8)) < 0.49
    )
      return;
    return height((x - pivot.x) * 69, (z - pivot.z) * 69);
  }
  return { frames, pinned: !!pinned, pointAt, metrics: summary() };
}
const pulses = [];
const sightBands = ["behind", "uncertain", "wide", "local"];
const sightCounts = dirs.map(() =>
  Object.fromEntries(sightBands.map((k) => [k, summary()])),
);
const matchedLocal = dirs.map(summary);
const coverage = dirs.map(() => ({ body: summary(), open: summary() }));
const totals = dirs.map(summary),
  detail = [];
for (const c of selected()) {
  const courseID = c.id;
  const capture = read(dirs[0] + "/" + courseID + "/stats.json");
  const { route } = plan(capture.course),
    { at } = pathAt(route),
    pivot = at(capture.point.seek / 10000);
  for (const dir of dirs) {
    const other = read(dir + "/" + courseID + "/stats.json");
    assert.deepEqual(other.course, capture.course);
    assert.equal(other.point.seek, capture.point.seek);
  }
  const runs = dirs.map((dir) => reader(dir + "/" + c.id, pivot));
  const stamps = runs[0].frames.map((r) => r.m);
  assert.ok(stamps.length >= 3);
  for (const r of runs) {
    assert.equal(r.frames.length, stamps.length);
    assert.ok(
      r.frames.every((f, i) => Math.abs(f.m - stamps[i]) < 0.001),
      c.id,
    );
  }
  for (let i = 1; i < stamps.length - 1; i++) {
    const start = stamps[i - 1],
      end = stamps[i + 1];
    for (
      let m = Math.ceil((end + 2.5) * 2) / 2;
      m < Math.min(start + 29, route.length - 1);
      m += 0.5
    ) {
      const p = at(m / route.length);
      const d = at((m + 1) / route.length)
        .sub(at((m - 1) / route.length))
        .normalize();
      if (
        d.dot(
          p
            .clone()
            .sub(at(start / route.length))
            .normalize(),
        ) < 0.935
      )
        continue;
      for (let j = -8; j <= 8; j++) {
        const offset = 0.34 * j;
        const x = p.x + (offset * d.z) / 69,
          z = p.z - (offset * d.x) / 69;
        const values = runs.map((r) => {
          const y = r.pointAt(x, z, m, offset);
          if (y == null) return;
          const v = [i - 1, i, i + 1].map((k) => r.frames[k].luma(x, z, y));
          if (v.every(Number.isFinite)) return v;
        });
        if (values.some((v) => !v)) {
          runs.forEach((r) => r.metrics.skips++);
          continue;
        }
        const sight =
          checkSight &&
          runs.map((r) => {
            const y = r.pointAt(x, z, m, offset);
            const bands = [i - 1, i, i + 1].map((f) =>
              r.frames[f].sight(x, z, y),
            );
            return sightBands.find((b) => bands.includes(b));
          });
        const local = sight && sight.every((b) => b === "local");
        runs.forEach((r, k) => {
          const [a, b, c] = values[k],
            s = r.metrics;
          let band;
          if (rays) {
            const y = r.pointAt(x, z, m, offset);
            const blocked = [i - 1, i, i + 1].some((j) =>
              r.frames[j].occluded(x, z, y),
            );
            band = blocked ? coverage[k].body : coverage[k].open;
            band.trials++;
            band.deltas.push(Math.abs(b - a));
          }
          const tested = sight ? [sightCounts[k][sight[k]]] : [];
          if (local) tested.push(matchedLocal[k]);
          for (const p of tested) {
            p.trials++;
            p.deltas.push(Math.abs(b - a));
          }
          s.deltas.push(Math.abs(b - a));
          if (
            (b - a) * (b - c) > 0 &&
            Math.min(Math.abs(b - a), Math.abs(b - c)) > 24
          ) {
            s.pulses++;
            if (band) band.pulses++;
            for (const p of tested) p.pulses++;
            if (process.env.DETAIL === "1") {
              const uv = [],
                y = r.pointAt(x, z, m, offset);
              for (let frame = i - 1; frame <= i + 1; frame++)
                r.frames[frame].luma(x, z, y, uv);
              pulses.push({
                uv,
                id: courseID,
                ...(sight ? { sight: sight[k], matchedLocal: local } : {}),
                run: k,
                ...(band
                  ? {
                      body: band === coverage[k].body,
                      footprint: uv.map((p, j) =>
                        r.frames[i - 1 + j].occluded.edge(x, z, y, p),
                      ),
                    }
                  : {}),
                frame: i,
                m,
                lateral: +offset.toFixed(2),
                luma: [a, b, c].map((x) => +x.toFixed(2)),
              });
            }
          }
          s.trials++;
        });
      }
    }
  }
  for (const [i, r] of runs.entries()) {
    for (const v of r.metrics.deltas) totals[i].deltas.push(v);
    for (const k of ["pulses", "trials", "skips"]) totals[i][k] += r.metrics[k];
  }
  detail.push([c.id, ...runs.map((r) => summarize(r.metrics))]);
}
console.log(
  JSON.stringify(
    {
      detail,
      totals: totals.map(summarize),
      ...(rays
        ? {
            coverage: coverage.map((q) => ({
              body: summarize(q.body),
              open: summarize(q.open),
            })),
          }
        : {}),
      ...(checkSight
        ? {
            sight: sightCounts.map((groups) =>
              Object.fromEntries(
                sightBands.map((b) => [b, summarize(groups[b])]),
              ),
            ),
            matchedLocal: matchedLocal.map(summarize),
          }
        : {}),
      ...(pulses.length ? { pulses } : {}),
    },
    null,
    2,
  ),
);
