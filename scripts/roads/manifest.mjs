// Build-time allow list. Static hosting can return index HTML for an
// absent tile. Do not request tiles with no optional records.
import { readdirSync, writeFileSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";
const files = Object.fromEntries(
  ["v2", "w1", "s1", "b2", "t1", "a1", "h1", "l1", "p1"].map((key) => [
    key,
    readdirSync("public/roads/" + key)
      .filter((f) => /^\d{4,5}-\d{4}\.bin$/.test(f))
      .sort()
      .map((f) => f.slice(0, -4)),
  ]),
);
// One coarse AABB per bridge in scene units. Per-span bounds keep
// spatially distant bridges in the same 8.8 km tile from enlarging
// each other's network window. Never infer a grade from the bounds.
const formations = [];
const limits = (key) =>
  Object.fromEntries(
    files[key].map((id) => {
      const payload = JSON.parse(
        gunzipSync(readFileSync("public/roads/" + key + "/" + id + ".bin")),
      );
      if (key === "b2" && payload[3].some((s) => s.banks?.length))
        formations.push(id);
      return [
        id,
        payload[3]
          .flatMap((s) => [s, ...(s.banks ?? [])])
          .map(({ line }) => {
            const x = line.map(([a]) => a / 128),
              z = line.map(([, b]) => b / 128);
            return [
              Math.floor(Math.min(...x)),
              Math.floor(Math.min(...z)),
              Math.ceil(Math.max(...x)),
              Math.ceil(Math.max(...z)),
            ];
          }),
      ];
    }),
  );
files.lightBounds = Object.fromEntries(
  files.p1.map((id) => {
    const rows = JSON.parse(
      gunzipSync(readFileSync("public/roads/p1/" + id + ".bin")),
    )[2];
    const x = rows.map(([, a]) => a / 690),
      z = rows.map(([, , b]) => b / 690);
    return [
      id,
      [
        Math.floor(Math.min(...x)),
        Math.floor(Math.min(...z)),
        Math.ceil(Math.max(...x)),
        Math.ceil(Math.max(...z)),
      ],
    ];
  }),
);
files.reservoir = createHash("sha256")
  .update(gunzipSync(readFileSync("public/roads/l1/3504-1733.bin")))
  .digest("hex");
files.spanLimits = limits("b2");
files.formations = formations;
files.boreLimits = limits("t1");
// Derive the same projected island bounds as terrain.ts. Node and the
// host's Vite build do not use the same JSON import attributes.
files.heightBounds = JSON.parse(readFileSync("tiles.json", "utf8")).map(
  ([column, row, width, height]) => {
    const x = (column - 1752) * 256;
    const z = (row - 868) * 256;
    return [x, z, x + width, z + height];
  },
);
const content = JSON.stringify(files) + "\n",
  dest = "drive/roads/tiles.json";
if (process.argv.includes("--check")) {
  if (readFileSync(dest, "utf8") !== content)
    throw Error("Road tile list is stale");
} else writeFileSync(dest, content);
console.log(
  files.v2.length +
    " attribute pages, " +
    files.w1.length +
    " walk pages, " +
    files.s1.length +
    " sidewalk pages, " +
    files.b2.length +
    " bridge pages, " +
    files.t1.length +
    " tunnel pages, " +
    files.a1.length +
    " walking preference pages, " +
    files.h1.length +
    " ground pages, " +
    files.l1.length +
    " reservoir pages, " +
    files.p1.length +
    " lamp pages",
);
