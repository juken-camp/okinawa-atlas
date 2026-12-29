// COSTS=1 captures, in matching before/after pairs. The renderer resets
// its frame counters after shadow maps. Check both counts independently.
import { readdirSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { join } from "node:path";
const dirs = process.argv.slice(2);
assert.ok(dirs.length && dirs.length % 2 === 0);
const groups = { still: [], motion: [] },
  changes = [],
  inputs = [];
function count(row) {
  const draws = row.budget.draws.filter((d) => !d.shadows);
  const sum = (test, field = "triangles") =>
    draws.filter(test).reduce((s, d) => s + d[field], 0);
  assert.equal(
    sum(() => true),
    row.triangles,
  );
  assert.equal(
    sum(() => true, "calls"),
    row.calls,
  );
  return {
    terrain: sum((q) => q.kind === "plane" && q.order === -3),
    roads: sum((q) => q.kind === "ribbon" || q.kind === "arms"),
    textures: Math.max(
      0,
      ...draws
        .filter((d) => d.kind === "ribbon" || d.kind === "arms")
        .map((d) => d.textures),
    ),
  };
}
function compare(id, paths, frame, left, right, group) {
  for (const k of ["camera", "euler", "fov", "buffer"])
    assert.deepEqual(left[k], right[k], id + " / " + frame + " " + k);
  assert.ok(Math.abs(left.metres - right.metres) < 0.001);
  const jpg = paths.map((x) => join(x, frame + ".jpg"));
  const [a, b] = jpg.map((x) => readFileSync(x));
  let delta = 0,
    over18 = 0;
  if (!a.equals(b)) {
    const [s, t] = jpg.map((x) =>
      execFileSync("magick", [x, "-depth", "8", "rgb:-"], {
        maxBuffer: 32 << 20,
      }),
    );
    assert.equal(s.length, t.length);
    for (let i = 0; i < s.length; i += 3) {
      const r = Math.abs(s[i] - t[i]),
        g = Math.abs(s[i + 1] - t[i + 1]),
        b = Math.abs(s[i + 2] - t[i + 2]);
      delta += r + g + b;
      if (Math.max(r, g, b) > 18) over18++;
    }
    if (delta)
      changes.push({ id, frame, mad: +(delta / s.length).toFixed(5), over18 });
  }
  const fields = (r) => ({
    triangles: r.triangles,
    calls: r.calls,
    ...(group === "motion" ? count(r) : {}),
  });
  groups[group].push({
    same: !delta,
    before: fields(left),
    after: fields(right),
  });
}
for (let k = 0; k < dirs.length; k += 2) {
  const pair = dirs.slice(k, k + 2);
  const list = pair.map((x) =>
    readdirSync(x, { withFileTypes: true })
      .filter((f) => f.isDirectory())
      .map((f) => f.name)
      .sort(),
  );
  assert.deepEqual(...list);
  for (const id of list[0]) {
    const paths = pair.map((d) => join(d, id));
    const [a, b] = paths.map((d) =>
      JSON.parse(readFileSync(join(d, "stats.json"))),
    );
    assert.ok(!a.errors.length && !b.errors.length && b.pinned);
    for (const k of [
      "length",
      "point",
      "seed",
      "engine",
      "version",
      "viewport",
    ])
      assert.deepEqual(a[k], b[k], id + " " + k);
    assert.deepEqual(Object.keys(a.views), Object.keys(b.views));
    for (const v of Object.keys(a.views))
      compare(id, paths, v, a.views[v], b.views[v], "still");
    assert.equal(a.rows.length, b.rows.length);
    for (const [i, r] of a.rows.entries())
      compare(
        id,
        paths,
        "frame-" + String(i).padStart(3, "0"),
        r,
        b.rows[i],
        "motion",
      );
    inputs.push([id, a.viewport, a.rows.length]);
  }
}
function stats(v) {
  const sorted = v.toSorted((a, b) => a - b);
  return {
    sum: v.reduce((a, b) => a + b, 0),
    p50: sorted[Math.ceil(v.length * 0.5) - 1],
    p95: sorted[Math.ceil(v.length * 0.95) - 1],
    max: sorted.at(-1),
  };
}
function status(rows) {
  const result = { n: rows.length, same: rows.filter((r) => r.same).length };
  for (const key of Object.keys(rows[0]?.before ?? {}))
    result[key] = ["before", "after"].map((v) =>
      stats(rows.map((r) => r[v][key])),
    );
  return result;
}
console.log(
  JSON.stringify(
    {
      inputs,
      still: status(groups.still),
      motion: status(groups.motion),
      changes,
    },
    null,
    2,
  ),
);
