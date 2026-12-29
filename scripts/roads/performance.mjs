// Compare real, unpinned, non-aborted localhost runs only. The caller must
// ensure there is only one benchmark using the graphics device at a time.
// POOL=ABBA combines repeated captures of versions A and B in that order.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { selected } from "./courses.mjs";
const dirs = process.argv.slice(2);
if (!dirs.length) throw Error("Expected capture directories");
const read = (path) => JSON.parse(readFileSync(path));
function metric(values) {
  if (!values.length || !values.every(Number.isFinite))
    throw Error("Incomplete measurements");
  const a = values.slice().sort((x, y) => x - y);
  return [
    a.length,
    ...[0.5, 0.95].map((p) => +a[Math.ceil(a.length * p) - 1].toFixed(2)),
  ];
}
function report(runs) {
  const all = runs.flatMap((r) => r.rows);
  const fields = (rows) =>
    Object.fromEntries(
      ["ms", "update", "submit", "wait", "calls", "triangles"].map((key) => [
        key,
        metric(rows.map((r) => r[key])),
      ]),
    );
  return {
    count: runs.length,
    painted: metric(runs.map((r) => r.signals.painted)),
    transfer: metric(runs.map((r) => r.transferBytes)),
    encoded: metric(runs.map((r) => r.encodedBytes)),
    extra: metric(runs.map((r) => r.extra)),
    extraRequests: metric(runs.map((r) => r.extraRequests)),
    still: fields(runs.map((r) => r.views.eye)),
    moving: fields(all),
    buffers: Object.fromEntries(
      [...new Set(all.map((r) => r.buffer.join("x")))].map((size) => [
        size,
        metric(all.filter((r) => r.buffer.join("x") === size).map((r) => r.ms)),
      ]),
    ),
    detail: runs.map((r) => ({
      id: r.course.id,
      painted: Math.round(r.signals.painted),
      transfer: r.transferBytes,
      extra: r.extra,
      ms: metric(r.rows.map((x) => x.ms)),
      update: metric(r.rows.map((x) => x.update)),
      calls: metric(r.rows.map((x) => x.calls)),
      triangles: metric(r.rows.map((x) => x.triangles)),
    })),
  };
}
const courses = selected(),
  comparisons = [];
const sets = dirs.map((dir) =>
  courses.map((c) => {
    const path = dir + "/" + c.id + "/";
    const stats = read(path + "stats.json");
    assert.equal(stats.course.id, c.id);
    assert.ok(
      !stats.pinned &&
        !stats.errors.length &&
        !stats.blocked.length &&
        stats.rows.length,
    );
    const resources = read(path + "resources.json").filter((r) =>
      r[0].startsWith("/roads/"),
    );
    return {
      ...stats,
      extra: resources.reduce((v, r) => v + r[1], 0),
      extraRequests: resources.length,
    };
  }),
);
for (const [i, c] of courses.entries()) {
  const a = sets[0][i];
  for (const runs of sets.slice(1)) {
    const b = runs[i];
    for (const key of [
      "length",
      "point",
      "engine",
      "version",
      "viewport",
      "seed",
      "adapter",
    ])
      assert.deepEqual(a[key], b[key], c.id + " " + key);
    assert.equal(a.rows.length, b.rows.length, c.id);
    let buffers = 0;
    for (const [j, r] of a.rows.entries()) {
      const s = b.rows[j];
      assert.ok(
        Math.abs(r.metres - s.metres) < 0.001 && r.fov === s.fov,
        c.id + " " + j,
      );
      if (r.buffer.join() != s.buffer.join()) buffers++;
    }
    if (buffers) comparisons.push([c.id, buffers]);
  }
}
const { engine, version, adapter, seed, viewport } = sets[0][0];
const pool = process.env.POOL;
const groups = new Map();
if (pool) {
  assert.equal(pool.length, sets.length);
  for (const [i, values] of sets.entries()) {
    const key = pool[i];
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(...values);
  }
}
console.log(
  JSON.stringify(
    {
      engine,
      version,
      adapter,
      seed,
      viewport,
      differentBuffers: comparisons,
      units: "[n, P50, P95], nearest rank, ms or raw counts and bytes",
      runs: sets.map(report),
      ...(pool && {
        pool,
        groups: Object.fromEntries(
          [...groups.entries()].map(([key, runs]) => [key, report(runs)]),
        ),
      }),
    },
    null,
    2,
  ),
);
