// Offline join with the same 2020 e-Stat / CODH boundaries as the 3D guide.
// Run from the project root, using only the committed public data.
import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync, gzipSync } from "node:zlib";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { towns } from "../drive/street-guide.ts";
import { facilityKey } from "../place-areas.ts";

const bin = (name) =>
  JSON.parse(gunzipSync(readFileSync("public/" + name + ".bin")));
const json = (name) => JSON.parse(readFileSync(name + ".json"));
export function buildAreas() {
  const where = towns(bin("guide-towns"));
  const locations = new Map(),
    rows = new Map();
  const register = (lon, lat) => {
    const key = facilityKey(lon, lat);
    // If two representatives round onto the same cell, only use a label
    // when both lie in the same polygon. Don't extrapolate over coastlines.
    const match = where({ lon, lat });
    const label = match ? match.city + "\t" + match.name : "";
    if (locations.has(key) && locations.get(key) !== label)
      locations.set(key, "");
    else locations.set(key, label);
  };
  for (const records of [
    bin("places"),
    bin("destinations"),
    bin("amenities"),
    bin("municipal-restrooms"),
    json("landmarks"),
    json("education"),
  ]) {
    for (const [, lon, lat] of records) register(lon, lat);
  }
  for (const [, , lon, lat] of bin("p11-22")) register(lon, lat);
  for (const s of json("schools")) register(s.lon, s.lat);
  for (const [key, label] of locations) {
    if (!label) continue;
    if (!rows.has(label)) rows.set(label, []);
    rows.get(label).push(key);
  }
  const areas = Array.from(rows.keys())
    .sort()
    .map((label) => {
      const codes = [];
      let x = 0,
        y = 0;
      for (const key of rows.get(label).sort((a, b) => a - b)) {
        const nx = Math.floor(key / 1e8) + 120000000,
          ny = key % 1e8;
        codes.push(nx - x, ny - y);
        x = nx;
        y = ny;
      }
      return [...label.split("\t"), codes];
    });
  return { areas, locations };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  const { areas, locations } = buildAreas();
  const data = gzipSync(JSON.stringify(areas), { level: 9 });
  writeFileSync(process.argv[2] || "public/place-areas.bin", data);
  console.log({
    points: locations.size,
    matched: areas.reduce((n, r) => n + r[2].length / 2, 0),
    areas: areas.length,
    bytes: data.length,
  });
}
