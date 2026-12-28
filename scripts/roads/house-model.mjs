// Rebuild only the *plan-view* wall pairs that streets.city exports. Apply
// tour.prepare's exclusions first, including the wider walking corridor.
// No facade generation, optional remote infill or changes to public/blocks.
import { readFileSync, existsSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { pathToFileURL } from "node:url";
import { corridor } from "../../drive/clearance.ts";
import { combine } from "../../drive/frontage.ts";
import { selected, plan, pathAt, station } from "./courses.mjs";
import { facadeTest } from "./facade-test.mjs";

const cache = new Map();
function district(a, b) {
  const key = a + 3504 + "-" + (b + 1736) + ".bin";
  if (!cache.has(key)) {
    const load = (name) => {
      const file = "public/" + name + "/" + key;
      return existsSync(file)
        ? JSON.parse(gunzipSync(readFileSync(file)))
        : undefined;
    };
    const rows = combine(load("blocks") ?? [], load("frontage"));
    cache.set(key, rows);
    if (cache.size > 8) cache.delete(cache.keys().next().value);
  }
  return cache.get(key);
}
export function houseModel(at, length, walk, t) {
  const blocked = corridor(at, length, walk ? 5.85 / 69 : undefined);
  const p = at(t),
    x = Math.floor(p.x / 4),
    z = Math.floor(p.z / 4);
  const walls = [];
  for (let i = Math.floor((x - 1) / 32); i <= Math.floor((x + 1) / 32); i++)
    for (let j = Math.floor((z - 1) / 32); j <= Math.floor((z + 1) / 32); j++) {
      const u = i * 128,
        v = j * 128;
      for (const b of district(i, j)) {
        if (
          Math.abs(Math.floor(b[1] / 512) + i * 32 - x) > 1 ||
          Math.abs(Math.floor(b[2] / 512) + j * 32 - z) > 1
        )
          continue;
        if (blocked(b, u, v)) continue;
        for (let k = 1, l = b.length - 2; k < b.length; l = k, k += 2)
          walls.push(
            u + b[l] / 128,
            v + b[l + 1] / 128,
            u + b[k] / 128,
            v + b[k + 1] / 128,
          );
      }
    }
  return walls;
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  if (process.argv.length < 3)
    throw Error("Provide one or more profile directories");
  for (const c of selected()) {
    const { route } = plan(c),
      { at } = pathAt(route),
      t = station(c, route).seek / 10000;
    const walls = houseModel(at, route.length, c.mode === "walk", t);
    const rows = process.argv.slice(2).map((dir) => {
      const { samples } = JSON.parse(
        readFileSync(dir + "/" + c.id + "/profile.json"),
      );
      const report = facadeTest(
        samples,
        walls,
        c.mode,
        t * route.length,
        Number(process.env.CROSSCUTS) || 1,
      );
      if (process.env.TRACE) console.error(c.id, dir, JSON.stringify(report));
      return Object.fromEntries(
        Object.entries(report).map(([k, a]) => [
          k,
          Array.isArray(a) ? a.length : a,
        ]),
      );
    });
    console.log(JSON.stringify({ id: c.id, rows }));
  }
}
