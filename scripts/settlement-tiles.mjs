// Decode only building footprints from selected z15 cells. Reuse the same
// cache and codes as scripts/gsi-lots.mjs. One request at a time, round trip
// always at least 1s apart. Do not fetch for individual client queries.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { gzipSync } from "node:zlib";
import { VectorTile, classifyRings } from "@mapbox/vector-tile";
import { PbfReader } from "pbf";
import { setTimeout as pace } from "node:timers/promises";
const root = process.env.WORK;
if (!root) throw new Error("WORK must be the extraction directory");
const source = JSON.parse(readFileSync(root + "/plan.json"));
const cache = root + "/raw";
mkdirSync(cache, { recursive: true });
const targets = Object.keys(source).filter((k) => source[k] > 250);
const read = promisify(execFile);
const localFile = (k) =>
  [root, process.env.PBF_CACHE]
    .filter(Boolean)
    .map((d) => d + "/" + k + ".pbf")
    .find((f) => existsSync(f));
const old = (k) =>
  process.env.SCHOOL_CACHE &&
  existsSync(process.env.SCHOOL_CACHE + "/" + k + ".json.gz");
targets.sort(
  (a, b) =>
    Number(old(b) || !!localFile(b)) - Number(old(a) || !!localFile(a)) ||
    source[b] - source[a] ||
    a.localeCompare(b),
);
let ok = 0,
  miss = 0,
  last = 0,
  requests = 0,
  consecutive = 0;
console.log("Targets", targets.length);
for (const k of targets) {
  if (!/^[0-9]{5}-[0-9]{5}$/.test(k)) throw Error(k);
  const saved = cache + "/" + k + ".json.gz";
  if (old(k) || existsSync(saved)) {
    ok++;
    continue;
  }
  const f = localFile(k);
  if (!f && !process.argv.includes("--download")) {
    miss++;
    continue;
  }
  try {
    let buf;
    if (f) buf = readFileSync(f);
    else {
      await pace(Math.max(0, last + 1050 - Date.now()));
      last = Date.now();
      requests++;
      const url =
        "https://cyberjapandata.gsi.go.jp/xyz/experimental_bvmap/15/" +
        k.replace("-", "/") +
        ".pbf";
      const { stdout } = await read(
        "curl",
        [
          "--fail",
          "--silent",
          "--show-error",
          "--compressed",
          "--max-time",
          "20",
          "--user-agent",
          "okinawa-map.jp / educational map, offline data preparation",
          url,
        ],
        { encoding: "buffer", maxBuffer: 5000000 },
      );
      buf = stdout;
    }
    const l = new VectorTile(new PbfReader(buf)).layers.building;
    const rows = [];
    for (let n = 0; n < (l?.length || 0); n++) {
      const b = l.feature(n),
        code = b.properties.ftCode;
      if (b.type !== 3 || ![3101, 3102, 3103].includes(code)) continue;
      for (const ring of classifyRings(b.loadGeometry())) {
        rows.push([
          code,
          ring.map((pts) =>
            pts.flatMap((p) => [
              Math.round((4096 * p.x) / l.extent),
              Math.round((4096 * p.y) / l.extent),
            ]),
          ),
        ]);
      }
    }
    writeFileSync(saved, gzipSync(JSON.stringify(rows)));
    ++ok;
    consecutive = 0;
    if (ok % 25 === 0 || requests === 1)
      console.log(ok, miss, requests, k, rows.length);
  } catch (err) {
    console.error(k, String(err).slice(-150));
    miss++;
    if (++consecutive >= 4 || /429|403/.test(String(err))) break;
  }
}
console.log("Ready", ok, "missing", miss, "requests", requests);
if (ok !== targets.length) process.exitCode = 1;
