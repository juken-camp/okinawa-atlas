// Offline GSI coast attributes only. Do not request GSI from the player.
import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  existsSync,
  renameSync,
} from "node:fs";
import { VectorTile } from "@mapbox/vector-tile";
import { PbfReader } from "pbf";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createHash } from "node:crypto";
import { gzipSync, gunzipSync } from "node:zlib";
import { setTimeout as delay } from "node:timers/promises";

const get = promisify(execFile);
const cache = process.env.WORK;
if (!cache) throw Error("set WORK to a temporary directory");
const output = cache + "/raw";
mkdirSync(output, { recursive: true });
const select = JSON.parse(readFileSync(cache + "/plan.json"));
const sources = {
  coastline: [5101, 5102, 5103], // ordinary, rocks, embankment
  landformp: [7601], // sand/gravel point without a distinct boundary
  landforma: [7403],
  wstructurea: [5411], // pier deck
  structurel: [5411],
};

let last = 0,
  downloads = 0,
  count = 0,
  miss = 0;
for (const k of Object.keys(select).sort()) {
  if (!/^1[34]\d{3}-[67]\d{3}$/.test(k)) throw Error(k);
  const path = output + "/" + k + ".gz";
  if (existsSync(path)) {
    const prior = JSON.parse(gunzipSync(readFileSync(path)));
    if (prior[0] !== k) throw Error(k);
    continue;
  }
  const saved = cache + "/" + k + ".pbf";
  let buf;
  if (existsSync(saved)) buf = readFileSync(saved);
  else {
    if (!process.argv.includes("--download")) {
      miss++;
      continue;
    }
    // One request at a time and a global interval, no parallel downloads.
    const url =
      "https://cyberjapandata.gsi.go.jp/xyz/experimental_bvmap/14/" +
      k.replace("-", "/") +
      ".pbf";
    await delay(Math.max(0, last + 1180 - Date.now()));
    last = Date.now();
    try {
      const r = await get(
        "curl",
        [
          "--compressed",
          "--silent",
          "--show-error",
          "--fail",
          "--max-time",
          "25",
          "--user-agent",
          "okinawa-map.jp/shore-study (+https://okinawa-map.jp/)",
          url,
        ],
        { encoding: "buffer", maxBuffer: 8388608 },
      );
      buf = r.stdout;
      downloads++;
    } catch (err) {
      if (/(429|403)/.test(String(err.stderr))) throw err;
      console.warn(k, "unavailable", String(err.stderr).slice(-96));
      miss++;
      continue;
    }
  }
  const layers = new VectorTile(new PbfReader(buf)).layers;
  const rows = [];
  for (const [name, codes] of Object.entries(sources)) {
    const layer = layers[name];
    if (!layer) continue;
    for (let i = 0; i < layer.length; i++) {
      const f = layer.feature(i);
      const code = f.properties.ftCode;
      if (!codes.includes(code)) continue;
      const coords = f.loadGeometry().map((r) => r.flatMap((p) => [p.x, p.y]));
      rows.push([code, f.type, f.extent, coords]);
    }
  }
  const digest = createHash("sha256").update(buf).digest("hex");
  const record = [k, digest, rows];
  writeFileSync(path + ".part", gzipSync(JSON.stringify(record)));
  renameSync(path + ".part", path);
  if (++count % 25 === 0 || count === 1)
    console.log(k, count, downloads, rows.length);
}
console.log(count, downloads, miss);
if (miss) process.exitCode = 1;
