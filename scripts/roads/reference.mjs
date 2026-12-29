// Independent validation only. Source: 国土地理院ベクトルタイル提供実験
// https://maps.gsi.go.jp/development/vt_expt.html and 全国最新写真（シームレス）.
// No additional network requests in the application. Pass a private cache directory.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { VectorTile } from "@mapbox/vector-tile";
import { PbfReader } from "pbf";
import { plan, selected, station, pathAt } from "./courses.mjs";

const cache = process.argv[2];
if (!cache)
  throw Error(
    "Usage: node scripts/roads/reference.mjs <local cache directory>",
  );
mkdirSync(cache, { recursive: true });
const host = "https://cyberjapandata.gsi.go.jp/xyz/";
function tile(id) {
  const key = id.replaceAll("/", "_");
  const file = cache + "/" + key;
  if (!existsSync(file)) {
    if (!process.env.FETCH_GSI)
      throw Error("Missing tile " + id + ". Opt in with FETCH_GSI=1.");
    const local = "public/ortho/" + id.slice("seamlessphoto/".length);
    if (id.startsWith("seamlessphoto/") && existsSync(local)) {
      writeFileSync(file, readFileSync(local));
    } else {
      const bytes = execFileSync(
        "curl",
        [
          "--compressed",
          "-sS",
          "-L",
          "--max-time",
          "45",
          "-w",
          "%{http_code}",
          host + id,
        ],
        { maxBuffer: 8000000 },
      );
      const status = +bytes.subarray(-3).toString();
      if (![200, 404].includes(status)) throw Error(id + " HTTP " + status);
      writeFileSync(file, status === 200 ? bytes.subarray(0, -3) : "");
    }
  }
  return readFileSync(file);
}
// Optional offline survey of the wall and road envelopes recorded by
// arm-location. Stay near the current trip and fetch vectors only.
const arms =
  process.env.ARM_SET &&
  JSON.parse(
    "[" +
      readFileSync(process.env.ARM_SET, "utf8").trim().split("\n").join(",") +
      "]",
  );
for (const c of selected()) {
  const { route } = plan(c);
  const { at } = pathAt(route);
  const p = station(
    process.env.STATION ? { ...c, metres: Number(process.env.STATION) } : c,
    route,
  );
  const focus = at(p.seek / 10000);
  // A neighbouring landmark may enter the frame well outside a road
  // section. Keep its centre distinct from the route's station.
  if (process.env.FOCUS_EAST || process.env.FOCUS_SOUTH) {
    focus.x += Number(process.env.FOCUS_EAST || 0) / 69;
    focus.z += Number(process.env.FOCUS_SOUTH || 0) / 69;
    const limit = 500 / 69;
    if (!(focus.distanceTo(at(p.seek / 10000)) <= limit))
      throw Error("diagnostic offset outside the road neighbourhood");
  }
  const sources = {};
  const lines = [];
  const bounds = arms && arms.find((row) => row.id === c.id);
  if (arms && !bounds?.arms.length) continue;
  const targets = bounds
    ? bounds.arms.map(({ key }) => {
        const [x, z, u, v] = key.split(",").map(Number);
        if (
          ![x, z, u, v].every(Number.isFinite) ||
          Math.hypot(x - u, z - v) > 2.5 ||
          Math.max(Math.abs(x - focus.x), Math.abs(z - focus.z)) > 10
        )
          throw Error("Edge outside local coverage");
        return { x: (x + u) / 2, z: (z + v) / 2 };
      })
    : [focus];
  const visited = new Set();
  for (const focus of targets)
    for (const level of bounds ? [15, 16] : [15, 16, 18]) {
      const size = 524288 / 2 ** level;
      const x = (448512 + focus.x) / size,
        z = (222208 + focus.z) / size;
      const r = (level === 18 ? 57 : 106) / p.metresPerUnit / size;
      for (let i = Math.floor(x - r); i <= Math.floor(x + r); i++)
        for (let j = Math.floor(z - r); j <= Math.floor(z + r); j++) {
          const photo = level === 18;
          const id =
            (photo ? "seamlessphoto/" : "experimental_bvmap/") +
            level +
            "/" +
            i +
            "/" +
            j +
            (photo ? ".jpg" : ".pbf");
          if (visited.has(id)) continue;
          visited.add(id);
          const data = tile(id);
          sources[id] = data.length
            ? createHash("sha256").update(data).digest("hex")
            : null;
          if (photo || !data.length) continue;
          const road = new VectorTile(new PbfReader(data)).layers.road;
          if (!road) continue;
          for (let n = 0; n < road.length; n++) {
            const f = road.feature(n),
              { ftCode, orgGILvl, rnkWidth, lvOrder, medSect, Width } =
                f.properties;
            if (level === 16 && ftCode >= 2700) continue;
            for (const ring of f.loadGeometry()) {
              const xy = ring.map((pt) => [
                (pt.x / road.extent + i) * size - 448512,
                (pt.y / road.extent + j) * size - 222208,
              ]);
              if (
                targets.every(
                  (focus) =>
                    xy.every(([a]) => a > focus.x + 2) ||
                    xy.every(([a]) => a < focus.x - 2) ||
                    xy.every(([, b]) => b > focus.z + 2) ||
                    xy.every(([, b]) => b < focus.z - 2),
                )
              )
                continue;
              lines.push({
                level,
                ftCode,
                orgGILvl,
                rnkWidth,
                lvOrder,
                medSect,
                Width,
                xy,
              });
            }
          }
        }
    }
  writeFileSync(
    cache + "/" + c.id + ".json",
    JSON.stringify({ c, focus, p, sources, lines }),
  );
  console.log(
    c.id,
    lines.length,
    "lines,",
    Object.values(sources).filter((s) => s === null).length,
    "tiles missing",
  );
}
