// Measure the projection search on actual side-street geometry. Keep
// the probe out of the browser bundle and the default unit tests.
// Node 24. Use --jitless as a separate interpreter workload only.
import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { stationSearch } from "../../drive/roads/station-search.ts";

// Reference from branches.ts at 25ecf3b. Distinguish an empty grid
// cell (undefined) from a populated cell without a hit (false).
function oldGrid(samples) {
  const grid = new Map();
  for (let i = 0; i < samples.length - 1; i++) {
    const a = samples[i],
      b = samples[i + 1];
    const x0 = Math.floor(Math.min(a.x, b.x) * 2 - 0.68),
      x1 = Math.floor(Math.max(a.x, b.x) * 2 + 0.68);
    const z0 = Math.floor(Math.min(a.z, b.z) * 2 - 0.68),
      z1 = Math.floor(Math.max(a.z, b.z) * 2 + 0.68);
    for (let x = x0; x <= x1; x++)
      for (let z = z0; z <= z1; z++) {
        const id = x * 65536 + z;
        if (!grid.has(id)) grid.set(id, []);
        grid.get(id).push(i);
      }
  }
  return (x, z, out) => {
    const group = grid.get(Math.floor(x * 2) * 65536 + Math.floor(z * 2));
    if (!group) return;
    let index = -1,
      mix = 0,
      dist = 0.34 ** 2;
    for (const i of group) {
      const a = samples[i],
        b = samples[i + 1];
      const dx = b.x - a.x,
        dz = b.z - a.z,
        u = x - a.x,
        v = z - a.z;
      const f = Math.max(
        0,
        Math.min(1, (u * dx + v * dz) / (dx * dx + dz * dz || 1)),
      );
      const d = (u - f * dx) ** 2 + (v - f * dz) ** 2;
      if (d < dist) {
        dist = d;
        index = i;
        mix = f;
      }
    }
    if (index < 0) return false;
    out.index = index;
    out.mix = mix;
    out.dist = dist;
    return true;
  };
}

const snapshots = [];
globalThis.measureRouteSearch = (path) => {
  const sample = {
    path: process.env.FLAT ? path.map(({ x, z }) => ({ x, z })) : path,
    points: [],
  };
  snapshots.push(sample);
  const closest = stationSearch(path);
  return (x, z, out) => {
    sample.points.push([x, z]);
    return closest(x, z, out);
  };
};
const hook = registerHooks({
  load(url, ctx, next) {
    if (!url.endsWith("/drive/roads/branches.ts")) return next(url, ctx);
    const source = readFileSync(new URL(url), "utf8");
    const call = "const closest = stationSearch(samples);";
    assert.ok(source.includes(call));
    return {
      source: source.replace(
        call,
        "const closest = globalThis.measureRouteSearch(samples);",
      ),
      format: "module-typescript",
      shortCircuit: true,
    };
  },
});
const { inspectCourse } = await import("./geometry.mjs");
const { courses } = await import("./courses.mjs");
hook.deregister();
const sections = [];
for (const [id, lo, hi] of [
  ["chatan", 36.96958, 93.63625],
  ["ishigaki", 130.02059, 163.35393],
  ["itoman", 19.04848, 42.38181],
  ["nago", 45.98207, 111.98207],
  ["route58", 704.97633, 741.643],
  ["shuri", 3399.86711, 3465.86711],
]) {
  const course = courses.find((c) => c.id === id);
  assert.ok(course);
  await inspectCourse({ ...course, metres: lo }, async ({ length, update }) => {
    snapshots.length = 0;
    await update(hi / length);
    assert.ok(snapshots.length, id);
    const { path, points } = snapshots.at(-1);
    const pre = oldGrid(path),
      post = stationSearch(path);
    const chosen = points.filter(([x, z]) => {
      const a = {},
        b = {};
      const hit = pre(x, z, a);
      assert.equal(post(x, z, b), !!hit);
      assert.deepEqual(a, b);
      return hit !== undefined;
    });
    sections.push({ path, points: chosen });
    console.log(
      JSON.stringify({
        id,
        stations: path.length,
        all: points.length,
        candidates: chosen.length,
      }),
    );
  });
}
delete globalThis.measureRouteSearch;
const loops = Number(process.env.ROUNDS || 7);
assert.ok(Number.isSafeInteger(loops) && loops > 0);
const cpu = () => {
  const t = process.threadCpuUsage();
  return t.user + t.system;
};
function exercise(fn) {
  let checksum = 0;
  const hit = {};
  for (const { path, points } of sections) {
    const run = fn(path);
    for (const [x, z] of points)
      if (run(x, z, hit)) checksum += hit.index + hit.mix + hit.dist;
  }
  return checksum;
}
const expected = exercise(oldGrid);
assert.equal(exercise(stationSearch), expected);
const bills = [[], []];
for (let i = 0; i < loops + 2; i++) {
  for (const k of i % 2 ? [0, 1, 1, 0] : [1, 0, 0, 1]) {
    const fn = k ? stationSearch : oldGrid;
    const t = cpu();
    let sum = 0;
    for (let j = 0; j < 3; j++) sum += exercise(fn);
    const ms = (cpu() - t) / 3000;
    assert.equal(sum, expected * 3);
    if (i >= 2) bills[k].push(ms);
  }
}
console.log(
  JSON.stringify({
    flat: !!process.env.FLAT,
    jitless: process.execArgv.includes("--jitless"),
    points: sections.reduce((a, r) => a + r.points.length, 0),
    rounds: loops * 6,
    ms: bills.map((a) => +(a.reduce((x, y) => x + y, 0) / a.length).toFixed(4)),
  }),
);
