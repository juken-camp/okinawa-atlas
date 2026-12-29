// At very sharp turns, several route normals at once can meet the same
// ground point. Report one-way nearest outline distances separately from
// the two-sided transects in accuracy.mjs. They are not comparable.
import { readFileSync } from "node:fs";
import { selected } from "./courses.mjs";
const [refs, ...runs] = process.argv.slice(2);
if (!refs || !runs.length)
  throw Error("Reference and capture directories required");
const read = (path) => JSON.parse(readFileSync(path));
const first = Number(process.env.FIRST ?? 0),
  last = Number(process.env.LAST ?? Infinity);
const side = process.env.SIDE === "right" ? -1 : 1;
for (const c of selected()) {
  const survey = read(refs + "/" + c.id + ".json");
  const edges = survey.lines
    .filter((r) => r.level === 16 && r.ftCode === 2201 && +r.orgGILvl === 2500)
    .flatMap(({ xy }) => xy.slice(1).map((b, i) => [xy[i], b]));
  if (!edges.length) throw Error("No 2500 road outline");
  function distance(x, z) {
    let d = Infinity;
    for (const [[u, v], [U, V]] of edges) {
      const a = U - u,
        b = V - v;
      const t = Math.max(
        0,
        Math.min(1, ((x - u) * a + (z - v) * b) / (a * a + b * b || 1)),
      );
      d = Math.min(d, Math.hypot(x - u - t * a, z - v - t * b));
    }
    return d * survey.p.metresPerUnit;
  }
  for (const dir of runs) {
    const { samples } = read(dir + "/" + c.id + "/profile.json"),
      ds = [];
    for (const row of samples) {
      const [m, x, , z, X, , Z, width] = row;
      if (m < first || m > last) continue;
      const r = width * 0.5 + row[side > 0 ? 17 : 16];
      const t = 0.5 + side * Math.min(0.5, r / (Math.hypot(X - x, Z - z) * 69));
      const d = distance(x + t * (X - x), z + t * (Z - z));
      ds.push(d);
      if (process.env.DETAIL) console.error(c.id, m.toFixed(2), d.toFixed(3));
    }
    ds.sort((a, b) => a - b);
    const at = (q) => ds[Math.ceil(ds.length * q) - 1];
    console.log(
      JSON.stringify({
        id: c.id,
        run: dir.split("/").at(-1),
        n: ds.length,
        median: at(0.5),
        p95: at(0.95),
      }),
    );
  }
}
