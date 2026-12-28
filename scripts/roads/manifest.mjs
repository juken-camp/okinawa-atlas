// Build-time allow list. Static hosting can return index HTML for an
// absent tile. Do not request tiles with no optional records.
import { readdirSync, writeFileSync, readFileSync } from "node:fs";
const files = Object.fromEntries(
  ["v2", "w1", "s1", "b1"].map((key) => [
    key,
    readdirSync("public/roads/" + key)
      .filter((f) => /^\d{4,5}-\d{4}\.bin$/.test(f))
      .sort()
      .map((f) => f.slice(0, -4)),
  ]),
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
    files.b1.length +
    " bridge pages",
);
