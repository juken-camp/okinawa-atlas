// PLATEAU FY2020 Naha tran:Road LOD1. Retain rings, including holes, in
// decimetres relative to the local street origin. Clipping buffers can overlap.
import { VectorTile } from "@mapbox/vector-tile";
import { PbfReader } from "pbf";
import { gzipSync } from "node:zlib";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
const base =
  "https://assets.cms.plateau.reearth.io/assets/f7/3c17da-d6a2-40ae-855a-ba75791610f4/47201_naha-shi_city_2020_citygml_7_op_tran_mvt_lod1";
const cache = process.argv[2];
if (!cache) throw Error("Specify a cache directory");
mkdirSync(cache, { recursive: true });
mkdirSync("public/tran", { recursive: true });
const keys = [],
  ids = new Set();
for (let u = 14000; u <= 14006; u++)
  for (let v = 6952; v <= 6957; v++) {
    const key = u + "-" + v,
      file = cache + "/" + key + ".mvt";
    if (!existsSync(file)) {
      const raw = execFileSync(
        "curl",
        [
          "-sSL",
          "--retry",
          "2",
          "--max-time",
          "30",
          "-w",
          "%{http_code}",
          base + "/14/" + u + "/" + v + ".mvt",
        ],
        { maxBuffer: 6000000 },
      );
      const code = raw.subarray(-3).toString();
      console.log(key, code);
      await new Promise((r) => setTimeout(r, 500));
      if (code === "404" || code === "204") continue;
      if (code !== "200") throw Error(key + " " + code);
      writeFileSync(file, raw.subarray(0, -3));
    }
    const layer = new VectorTile(new PbfReader(readFileSync(file))).layers.Road;
    if (!layer) continue;
    const roads = [];
    for (let i = 0; i < layer.length; i++) {
      const f = layer.feature(i);
      if (f.type !== 3 || f.properties.feature_type !== "tran:Road")
        throw Error(key);
      ids.add(f.properties.gml_id);
      const rings = f
        .loadGeometry()
        .map((r) =>
          r.flatMap((p) => [
            Math.round((u - 14016 + p.x / f.extent) * 22080),
            Math.round((v - 6944 + p.y / f.extent) * 22080),
          ]),
        );
      const xs = rings.flatMap((r) => r.filter((_, j) => j % 2 === 0)),
        zs = rings.flatMap((r) => r.filter((_, j) => j % 2 === 1));
      roads.push([
        Math.min(...xs),
        Math.min(...zs),
        Math.max(...xs),
        Math.max(...zs),
        rings,
      ]);
    }
    if (roads.length) {
      keys.push(key);
      writeFileSync(
        "public/tran/" + key + ".bin",
        gzipSync(JSON.stringify(roads)),
      );
    }
  }
console.log(keys.length, ids.size);
writeFileSync("tran.json", JSON.stringify(keys) + "\n");
