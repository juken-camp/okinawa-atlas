import { readFileSync } from "node:fs";
for (const file of process.argv.slice(2)) {
  const items = readFileSync(file, "utf8")
    .trim()
    .split("\n")
    .map((s) => JSON.parse(s));
  const points = items.flatMap((o) =>
    o.points.map((x) => ({ ...x, id: o.id })),
  );
  console.log(
    file.split("/").pop(),
    "windows",
    items.reduce((s, o) => s + o.windows, 0),
    "nodes",
    points.length,
  );
  for (const group of ["free", "pinned", "structure"]) {
    const rows = points.filter((x) => x.group === group);
    const valid = rows
      .filter((x) => x.gap !== null)
      .sort((a, b) => b.gap - a.gap);
    const count = valid.length;
    if (!count) continue;
    console.log(
      group,
      count,
      "miss",
      rows.length - count,
      ">.2,.5,1,3m",
      ...[0.2, 0.5, 1, 3].map((t) => valid.filter((p) => p.gap > t).length),
      "p95",
      +valid[Math.floor(0.05 * count)].gap.toFixed(4),
      "peak",
      +valid[0].gap.toFixed(4),
    );
    for (const p of valid.slice(0, Number(process.env.TOP ?? 2))) {
      console.log(
        p.id,
        p.m,
        Math.round(p.dx),
        Math.round(p.dz),
        +p.gap.toFixed(3),
        p.a.map((u) => [u.kind, u.pin, +u.h.toFixed(3)].join("/")).join(" "),
      );
    }
  }
}
