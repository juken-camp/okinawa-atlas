// Summarise SPACE=1 captures. Counts are distinct half-metre stations,
// not triangles, collisions or pixels. A station may have multiple labels.
import { readFileSync } from "node:fs";
import { selected } from "./courses.mjs";
export function classify(space) {
  const counts = {
    body: space.body,
    bore: space.bore,
    triangles: space.triangles,
  };
  for (const mode of ["body", "bore"]) {
    const sets = {
      vegetation: new Set(),
      people: new Set(),
      other: new Set(),
      any: new Set(),
      exceptPeople: new Set(),
    };
    for (const group of space.groups) {
      const type = /\/street\/(grove|foliage)\.webp$/.test(group.texture)
        ? "vegetation"
        : /\/kokusai\/walker\d+\.webp$/.test(group.texture)
          ? "people"
          : "other";
      for (const s of group[mode]) {
        sets[type].add(s);
        sets.any.add(s);
        if (type !== "people") sets.exceptPeople.add(s);
      }
    }
    for (const [key, values] of Object.entries(sets))
      counts[mode + "_" + key] = values.size;
    if (
      counts[mode + "_any"] !==
      (mode === "body" ? space.contacts : space.overlap)
    )
      throw Error("Coverage mismatch");
  }
  return counts;
}

if (import.meta.main)
  for (const root of process.argv.slice(2)) {
    const totals = {};
    for (const c of selected()) {
      const result = classify(
        JSON.parse(
          readFileSync(
            root +
              "/" +
              c.id +
              "/space" +
              (process.env.END ? "-end" : "") +
              ".json",
          ),
        ),
      );
      if (process.env.DETAIL) console.log(c.id, JSON.stringify(result));
      for (const [key, value] of Object.entries(result))
        totals[key] = (totals[key] ?? 0) + value;
    }
    console.log(root, JSON.stringify(totals));
  }
