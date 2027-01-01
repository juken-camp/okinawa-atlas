// Offline input to branch-labels.py. Use the very same merging, role and
// locality rules as a full search instead of recreating them in Python.
import { readFileSync } from "node:fs";
import { venues, venueGroups } from "../place-venues.ts";

globalThis.window = { setTimeout, clearTimeout };
globalThis.fetch = async (path) => {
  if (!/^\.\/[a-z0-9-]+\.bin$/.test(path))
    throw Error("Unexpected input " + path);
  return new Response(readFileSync("public/" + path));
};

const { loadDistricts } = await import("../locality.ts");
const { categoryPlaces, placeDistrict, prepareSearch } =
  await import("../explore.ts");
await loadDistricts();
if (await prepareSearch(() => {})) throw Error("Missing a place index");
const anchors = [];
for (const kind of venues) {
  const rows = categoryPlaces(kind, (p) => p.kind === kind);
  const groups = venueGroups(rows, rows.map(placeDistrict));
  for (const ids of groups)
    for (const i of ids) {
      const p = rows[i];
      anchors.push([p.name, p.kind, p.lon, p.lat]);
    }
}
console.log(JSON.stringify(anchors));
