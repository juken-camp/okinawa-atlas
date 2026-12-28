// Rebuild all nodes at the marked locations, including incident ways in a
// neighbouring tile. Count the accepted frames rather than the download.
// No identification or choice of particular travel routes here.
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { readDetails } from "../../drive/roads/supplement.ts";
import { network } from "../../drive/roads/network.ts";

const raw = (path) => gunzipSync(readFileSync("public/" + path));
const set = new Set(),
  points = [],
  links = [];
const names = readdirSync("public/lanes")
  .filter((f) => f.endsWith(".bin"))
  .sort();
const key = (x, z) => x * 2097152 + z;
for (const pass of [0, 1]) {
  for (const file of names) {
    const [u, v] = file.slice(0, -4).split("-").map(Number);
    const ox = (u - 3504) * 16384,
      oz = (v - 1736) * 16384;
    const bytes = raw("lanes/" + file),
      rows = JSON.parse(bytes);
    const path = "roads/v2/" + file;
    const extra = existsSync("public/" + path)
      ? await readDetails(bytes, rows, JSON.parse(raw(path)))
      : null;
    if (extra === undefined) throw Error("Mismatched page " + file);
    for (const [i, [k, a, b, c = a, d = b, bits = 0]] of rows.entries()) {
      const x = ox + a,
        z = oz + b,
        X = ox + c,
        Z = oz + d;
      if (pass === 0) {
        if (k >= 0) continue;
      } else if (k < 0 || !(set.has(key(x, z)) || set.has(key(X, Z)))) continue;
      const row = [
        k,
        x / 128,
        z / 128,
        X / 128,
        Z / 128,
        bits,
        extra?.details.get(i),
      ];
      if (!pass) {
        points.push(row);
        set.add(key(x, z));
      } else links.push(row);
    }
  }
}
const { paint } = network([...links, ...points]);
const single = points.filter((r) => r[6]?.axis !== undefined);
const paired = points.filter((r) => r[6]?.pair);
const used = single.filter((r) => paint.byPoint.has(r));
const aligned = used.filter((r) => {
  const p = paint.byPoint.get(r);
  const a = (r[6].axis * Math.PI) / 180;
  return Math.abs(Math.cos(a) * p.u + Math.sin(a) * p.v) < 1e-5;
});
const lengths = paint.spans
  .map(({ a, b }) => 69 * Math.hypot(b.x - a.x, b.z - a.z))
  .sort((a, b) => a - b);
const total = points.filter((r) => r[6]?.marking >= 2).length;
console.log(
  JSON.stringify(
    {
      tiles: names.length,
      points: points.length,
      marked: total,
      withRoadFrame: paint.byPoint.size,
      single: single.length,
      onRoad: used.length,
      aligned: aligned.length,
      paired: paired.length,
      joined: paint.spans.length,
      separationM: [0, 0.5, 0.95, 1].map(
        (q) => +lengths[Math.floor(q * (lengths.length - 1))]?.toFixed(3),
      ),
    },
    null,
    2,
  ),
);
