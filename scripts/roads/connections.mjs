// A side opening, not the legal ability to turn. A four-arm junction where
// the route turns can have two residual arms on the same outside of the bend.
// Score the gap on each side, not the number of lanes or snapped route turns.
import { readFileSync } from "node:fs";
import { selected } from "./courses.mjs";
import observations from "../../tests/roads/connections.json" with { type: "json" };

const [folder] = process.argv.slice(2);
if (!folder)
  throw Error("Expected capture directory or geometry.mjs JSON lines");
const table = folder.endsWith(".jsonl")
  ? new Map(
      readFileSync(folder, "utf8")
        .trim()
        .split("\n")
        .map((line) => {
          const { id, openings } = JSON.parse(line);
          return [id, openings];
        }),
    )
  : null;
const issues = [],
  totals = { points: 0, positive: 0, missing: 0, negative: 0, extra: 0 };
for (const { id } of selected()) {
  if (!observations[id]) continue;
  const ranges = table
    ? table.get(id)
    : [9, 10].map((i) =>
        JSON.parse(readFileSync(folder + "/" + id + "/profile.json"))
          .samples.filter((r) => r[i] > 0.5)
          .map((r) => [r[0], r[0]]),
      );
  if (!ranges) throw Error(id + " not recorded");
  for (const [m, sides, why] of observations[id]) {
    totals.points++;
    for (const [k, side] of ["R", "L"].entries()) {
      const visible = ranges[k].some(([a, b]) => a <= m + 4.5 && b >= m - 4.5);
      const positive = sides.includes(side);
      totals[positive ? "positive" : "negative"]++;
      if (positive === visible) continue;
      const result = positive ? "missing" : "extra";
      totals[result]++;
      issues.push({ id, m, side, result, why });
    }
  }
}
console.log(JSON.stringify({ totals, issues }, null, 2));
