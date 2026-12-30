// Estimate the island-wide coverage of high-resolution CHM candidates using
// the same data and exclusions as wildPlants. This is not a count of trees
// (or even of rendered crowns). Terrain, structures, roads, coast, precise
// OSM trees, crowding and drawing budgets narrow it again at scene build.
import { execFileSync } from "node:child_process";
import { gunzipSync, gzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { evidence } from "./park-evidence.mjs";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import release from "../drive/park-crowns.json" with { type: "json" };
import { areaOf } from "../map-state.ts";
import { decodePeaks, eligiblePeak, localPeaks } from "../drive/park-peaks.ts";
import {
  readSpaces,
  spaceCoverage,
  PARK,
  CAMPUS,
} from "../drive/green-spaces.ts";
import { crownHeight } from "../drive/canopy.ts";
import { coverCell } from "../drive/cover.ts";
import {
  decodePlots,
  plotsInRange,
  paintPlots,
  plotCell,
  plotSize,
} from "../drive/plots.ts";
const read = (k) => gunzipSync(readFileSync("public/" + k + ".bin"));
const sites = readSpaces(JSON.parse(read("street/green-spaces")));
const x17 = 3504 * 8192,
  z17 = 1736 * 8192;
const [task, raw, output, index, ...photos] = process.argv.slice(2);
const project = task === "--plan" || task === "--build";
const meta = project ? JSON.parse(readFileSync(raw + "/sources.json")) : null;
const counts = project
  ? Object.fromEntries(Object.entries(meta).map(([k, v]) => [k, v[0]]))
  : release;
const digest = (b) => createHash("sha256").update(b).digest("hex");

// PC01 is the offline height grid. The independent source sheets stay local.
// Never use PC01 for display. PC02 adds the photographic support byte and
// excludes candidates lacking it. The live site polygons are still required.
function rawPage(key, n) {
  const bytes = gunzipSync(readFileSync(raw + "/" + key + ".bin"));
  assert.equal(digest(bytes), meta[key][2]);
  assert.equal(bytes.readUInt32LE(8), n);
  assert.equal(bytes.toString("ascii", 0, 4), "PC01");
  assert.equal(bytes.length, 12 + 4 * n);
  const east = bytes.readUInt16LE(4),
    south = bytes.readUInt16LE(6);
  assert.equal(key, east + "-" + south);
  const words = new Uint32Array(n);
  for (let i = 0; i < n; i++) words[i] = bytes.readUInt32LE(12 + 4 * i);
  return {
    east: (east - 3504) * 8832,
    south: (south - 1736) * 8832,
    words,
    foliage: new Uint8Array(n),
  };
}

if (task === "--build") {
  const pages = Object.entries(counts).map(([key, n]) => [
    key,
    rawPage(key, n),
  ]);
  const locations = [];
  for (const [, page] of pages)
    for (const w of page.words)
      locations.push([
        x17 + (page.east * 64) / 69 + ((w >>> 6) & 8191),
        z17 + (page.south * 64) / 69 + (w >>> 19),
      ]);
  const pixels = execFileSync(
    process.env.PYTHON || "python3",
    ["scripts/park-photos.py", "--samples", ...photos],
    { input: JSON.stringify(locations), maxBuffer: 20 << 20 },
  );
  assert.equal(pixels.length, locations.length * 196);
  const manifest = {},
    sizes = {},
    classes = [0, 0, 0, 0, 0];
  mkdirSync(output, { recursive: true });
  let cursor = 0;
  for (const [key, page] of pages) {
    const heights = [],
      flags = [];
    for (const value of page.words) {
      const witness = evidence(pixels.subarray(cursor, cursor + 196));
      cursor += 196;
      classes[witness >> 4]++;
      if (!witness) continue;
      heights.push(value);
      flags.push(witness);
    }
    const n = heights.length;
    if (!n) continue;
    const bytes = Buffer.alloc(12 + 5 * n);
    const [xx, yy] = key.split("-").map(Number);
    bytes.write("PC02");
    bytes.writeUInt16LE(xx, 4);
    bytes.writeUInt16LE(yy, 6);
    bytes.writeUInt32LE(n, 8);
    for (let i = 0; i < n; i++) bytes.writeUInt32LE(heights[i], 12 + 4 * i);
    bytes.set(flags, 12 + 4 * n);
    decodePeaks(key, bytes, n);
    const zipped = gzipSync(bytes, { level: 9 });
    writeFileSync(output + "/" + key + ".bin", zipped);
    manifest[key] = [n, zipped.length, digest(bytes)];
    sizes[key] = n;
  }
  assert.equal(pixels.length, cursor);
  writeFileSync(index, JSON.stringify(sizes, null, 2) + "\n");
  writeFileSync(
    output + "/sources.json",
    JSON.stringify(manifest, null, 2) + "\n",
  );
  const lengths = Object.values(manifest).map(([n, sz]) => sz);
  console.log({
    pages: lengths.length,
    classes,
    candidates: locations.length - classes[0],
    bytes: lengths.reduce((a, b) => a + b),
    peak: Math.max(...lengths),
  });
  process.exit(0);
}
const neighbourhoods = new Map();
let samples = [];
for (const [id, n] of Object.entries(counts)) {
  const page = project
    ? rawPage(id, n)
    : decodePeaks(id, read("park-canopy/" + id), n);
  const list = [];
  localPeaks(page, 0, 0, 1e6, list);
  assert.equal(n, list.length);
  const land = read("land/" + id);
  const coarse = read("canopy/" + id);
  for (const { x, z, code, photo, adjacent } of list) {
    const k = coverCell(x / 69, z / 69);
    const col = Math.floor(x / 276),
      row = Math.floor(z / 276);
    let tile = neighbourhoods.get(col + ":" + row);
    if (!tile)
      neighbourhoods.set(
        col + ":" + row,
        (tile = { cx: col * 276 + 138, cz: row * 276 + 138, points: [] }),
      );
    tile.points.push({
      x,
      z,
      code,
      photo,
      adjacent,
      land: land[k],
      coarse: coarse[k],
    });
  }
}
const plots = new Map(
  readdirSync("public/plots")
    .filter((f) => f.endsWith(".bin"))
    .map((f) => {
      const key = f.slice(0, -4);
      return [key, decodePlots(key, JSON.parse(read("plots/" + key)))];
    }),
);
const spaces = spaceCoverage();
const map = new Uint8Array(plotSize ** 2),
  tex = new Uint16Array(map.length);
for (const { cx, cz, points } of neighbourhoods.values()) {
  const sheets = [];
  for (let i = Math.floor((cx - 192) / 8832); i <= (cx + 192) / 8832; i++)
    for (let j = Math.floor((cz - 192) / 8832); j <= (cz + 192) / 8832; j++) {
      const sheet = plots.get(3504 + i + "-" + (1736 + j));
      if (sheet) sheets.push(sheet);
    }
  paintPlots(map, plotsInRange(sheets, cx, cz).land, cx, cz);
  spaces.paint(sites, cx, cz, map, tex);
  for (const p of points) {
    const u = p.x - cx,
      v = p.z - cz;
    const site = spaces.use(u, v);
    if (site !== PARK && site !== CAMPUS) continue;
    samples.push({ ...p, site, plot: plotCell(map, u, v) });
  }
}
// Only imagery blocks with actual centres in the park and campus mask.
if (task === "--plan") {
  const blocks = new Set();
  for (const { x, z } of samples)
    blocks.add(
      "17/" +
        Math.floor((x17 + (x * 64) / 69) / 256) +
        "/" +
        Math.floor((z17 + (z * 64) / 69) / 256),
    );
  writeFileSync(output, JSON.stringify([...blocks].sort()));
  console.log(blocks.size);
  process.exit(0);
}
const accepted = [];
const totals = {};
for (const p of samples) {
  const { site, code, land, plot, x, z, coarse, photo, adjacent } = p;
  if (!eligiblePeak(code, site, plot, land, photo, adjacent)) continue;
  const lon = ((3504 + x / 8832) / 4096) * 360 - 180;
  const lat =
    (Math.atan(Math.sinh((1 - (1736 + z / 8832) / 2048) * Math.PI)) * 180) /
    Math.PI;
  const area = areaOf({ lat, lon });
  assert.ok(site !== CAMPUS || (photo > 0 && photo < 4 && adjacent >= 2));
  const group = (totals[area] ??= {
    parks: 0,
    campuses: 0,
    shade: 0,
    withoutCoarseHeight: 0,
  });
  if (site === PARK) group.parks++;
  else group.campuses++;
  if (photo === 4) group.shade++;
  if (crownHeight(coarse) < 3) group.withoutCoarseHeight++;
  accepted.push({
    ...p,
    lat,
    lon,
    area,
    photo,
    adjacent,
    h: crownHeight(code),
  });
}
console.log(
  JSON.stringify({
    sites: sites.filter((s) => s.kind <= 2).length,
    siteCentres: samples.length,
    eligible: accepted.length,
    totals,
  }),
);
assert.ok([0, 1, 2, 3].every((k) => totals[k]?.parks > 0));
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(accepted));
