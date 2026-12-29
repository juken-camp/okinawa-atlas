// Compare the same terrain rays and wall bases after a change. The
// offshore strip stops at the first opposing shore. A high point may
// represent a quay, a neighbouring road or fill, not always an error.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const run = (file) =>
  readFileSync(file, "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
function stats(rows) {
  const x = rows.filter(Number.isFinite).sort((a, b) => a - b);
  const q = (p) => x[Math.ceil(x.length * p) - 1] ?? null;
  return {
    n: x.length,
    median: x.length
      ? (x[Math.floor((x.length - 1) / 2)] + x[Math.floor(x.length / 2)]) / 2
      : null,
    p95: q(0.95),
    max: q(1),
  };
}
function profiles(data) {
  const rows = data.flatMap((c) => c.rows);
  const offshore = rows.flatMap((r) => r.beyond ?? []);
  const falls = rows
    .filter((r) => r.foreshore)
    .map((r) =>
      Math.max(
        ...r.foreshore.slice(1).map((y, i) => Math.abs(y - r.foreshore[i])),
      ),
    );
  return {
    crossings: rows.length,
    edgeClearance: rows.every((r) => r.margin)
      ? {
          rawAbove65cm: rows.filter((r) => r.margin[2] > 0.65).length,
          laneAbove65cm: rows.filter((r) => r.margin[3] > 0.65).length,
          unsupportedAbove65cm: rows.filter((r) => r.margin[4] > 0.65).length,
          maximum: Math.max(0, ...rows.map((r) => r.margin[4])),
        }
      : undefined,
    foreshore: stats(rows.flatMap((r) => r.foreshore ?? [])),
    unevenSections: rows.filter(({ foreshore: strip }) =>
      strip?.some(
        (y, i) =>
          y < 0 ||
          y >= 0.25 ||
          (i > 0 && Math.round(Math.abs(y - strip[i - 1]) * 1000) >= 120),
      ),
    ).length,
    waterSlopes: stats(falls),
    waterSteps: falls.filter((d) => d > 0.5).length,
    aboveEye: rows.filter((r) => r.peak > 1.5).length,
    peak: stats(rows.map((r) => r.peak)),
    threeMetresBeyond: stats(rows.map((r) => r.water)),
    offshore: stats(offshore),
    offshoreAbove25cm: offshore.filter((v) => v > 0.25).length,
    offshoreOverOne: offshore.filter((v) => v > 1).length,
    riseOffshore: rows.filter((r) => r.horizon != null && r.horizon > 0).length,
  };
}
function contacts(ref, data) {
  const groups = {};
  for (const [k, threshold] of [
    ["walls", 0.05],
    ["road", 0.65],
    ["pole", 0.35],
  ]) {
    let observed = 0,
      outside = 0,
      added = 0,
      above = 0,
      unmatched = 0;
    for (const [j, r] of data.entries()) {
      const anchors = new Map();
      for (const [x, z, y] of ref[j][k]) {
        const key = x + ":" + z;
        if (!anchors.has(key)) anchors.set(key, []);
        anchors.get(key).push(y);
      }
      for (const [x, z, y] of r[k]) {
        observed++;
        if (y > threshold) outside++;
        if (y < -0.05) above++;
        const original = anchors.get(x + ":" + z)?.shift();
        if (original === undefined) unmatched++;
        else if (y > threshold && y - original > 0.035) added++;
      }
    }
    groups[k] = { observed, outside, above, added, unmatched };
  }
  if (data.every((r) => r.vertices && r.centres && r.strip)) {
    groups.sites = data.length;
    for (const name of ["vertices", "centres", "strip"]) {
      const values = data.map((r) => r[name]);
      groups[name] = {
        n: values.reduce((s, q) => s + q.n, 0),
        high: values.reduce((s, q) => s + q.high, 0),
        sites: values.filter((q) => q.high > 0).length,
        peak: Math.max(...values.map((q) => q.peak)),
      };
    }
  }
  const open = data.every((r) => r.open) ? data.flatMap((r) => r.open) : null;
  return {
    ...groups,
    open: open?.length,
    stillOpen: open?.every((q) => q.length > 5)
      ? open.filter((q) => q[5] > 0.65).length
      : undefined,
    overlapping: open?.filter((p) => p[4] != null && Math.abs(p[4]) < 0.05)
      .length,
    supported: data.reduce((n, q) => n + (q.supported?.length ?? 0), 0),
    unresolved: data.reduce(
      (n, q) =>
        n +
        (q.unsupported?.length ?? q.walls.filter((p) => p[2] > 0.05).length),
      0,
    ),
  };
}
const names = process.argv.slice(2);
if (!names.length)
  throw Error(
    "Supply matching JSONL files from shore-profile or shore-contact",
  );
const ref = run(names[0]);
const key = (c) => [c.id, c.m, c.rows?.map((s) => [s.m, s.d])];
for (const file of names) {
  const data = run(file);
  assert.deepEqual(data.map(key), ref.map(key), file);
  console.log(
    JSON.stringify({
      file,
      ...(data[0].rows ? profiles(data) : contacts(ref, data)),
    }),
  );
}
