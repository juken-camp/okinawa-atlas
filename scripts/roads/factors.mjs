// Compare one factor at a time in two captures of the same build.
// This only tests the contribution to the attributes bound in the renderer.
// Inspect the matching screenshots as well, including an oblique view.
import { readFileSync } from "node:fs";
import { selected } from "./courses.mjs";
const fields = [
  "metres",
  "leftX",
  "leftY",
  "leftZ",
  "rightX",
  "rightY",
  "rightZ",
  "width",
  "offset",
  "openR",
  "openL",
  "tags",
  "under",
  "slot",
  "crossing",
  "source",
  "lipR",
  "lipL",
  "surfaceR",
  "surfaceL",
  "marked",
  "pavement",
  "marking",
  "flow",
  "sideBasis",
];
const [off, on] = process.argv.slice(2);
if (!on) throw Error("Expected OFF and ON capture directories");
for (const { id } of selected()) {
  const byCase = [off, on].map((dir) => {
    const load = (file) =>
      JSON.parse(readFileSync(dir + "/" + id + "/" + file + ".json"));
    const stats = load("stats");
    if (stats.errors.length) throw Error("Browser errors in " + dir + "/" + id);
    const assets = load("resources").filter(([url]) =>
      url.startsWith(process.env.PREFIX || "/roads/"),
    );
    const { samples, cpu } = load("profile");
    if (cpu || !samples.length || !stats.views.eye)
      throw Error("Browser capture required");
    return { samples, assets };
  });
  const [{ samples: a, assets: was }, { samples: b, assets }] = byCase;
  if (was.some((row) => row[2] > 0)) throw Error("Control received data " + id);
  if (a.length !== b.length || a.some(([s], i) => Math.abs(s - b[i][0]) > 0.01))
    throw Error("Different stations " + id);
  const delta = {};
  for (let j = 1; j < Math.min(fields.length, a[0].length, b[0].length); j++) {
    const rows = a.filter((row, i) => Math.abs(row[j] - b[i][j]) > 1e-5);
    if (rows.length) delta[fields[j]] = rows.length;
  }
  console.log(
    JSON.stringify({
      id,
      requests: assets.length,
      transferred: assets.reduce((n, r) => n + r[1], 0),
      body: assets.reduce((n, r) => n + r[2], 0),
      n: a.length,
      delta,
    }),
  );
}
