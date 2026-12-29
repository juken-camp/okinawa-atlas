// Compile a sparse correction to the island *texture's* datum.
// Keep this file independent of street assets or camera choices.
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";
import { MathUtils } from "three";
import { terrain } from "./geometry.mjs";
import { groundRows } from "../../drive/roads/ground.ts";
import { shoreEdges } from "../../drive/roads/foreshore.ts";
import { tide } from "../../drive/roads/tide.ts";
import { levelAt, readSpans } from "../../drive/roads/spans.ts";

const { smoothstep, clamp } = MathUtils;
const [cache, out, ...args] = process.argv.slice(2);
if (!cache || !out) throw Error("Use DEM_CACHE and a fresh output directory");
const load = (name) =>
  JSON.parse(gunzipSync(readFileSync("public/roads/" + name + ".bin")));
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const pixel = 69 / 16;
const cell = (x, z) => Math.floor(x) * 65536 + Math.floor(z);
function neighbours(points) {
  const areas = new Set();
  const ocean = new Set();
  for (const [i, j] of points) {
    const x = (i + 0.5) / 16,
      z = (j + 0.5) / 16;
    ocean.add(cell(x, z));
    const a = Math.floor(x / 64),
      b = Math.floor(z / 64);
    areas.add(a * 65536 + b);
  }
  const rows = new Map();
  for (const file of readdirSync("public/roads/h1")) {
    const id = file.slice(0, -4);
    const [a, b] = id.split("-").map(Number);
    const key = (a - 7008) * 65536 + b - 3472;
    if (
      ![-1, 0, 1].some((i) =>
        [-1, 0, 1].some((j) => areas.has(key + i * 65536 + j)),
      )
    )
      continue;
    const page = groundRows(id, load("h1/" + id));
    if (!page) throw Error(id);
    rows.set(id, page);
  }
  return tide(shoreEdges(rows), ocean);
}

function corridor(banks) {
  const closest = new Map();
  const margin = Math.ceil(99 / pixel);
  for (const bank of banks) {
    const L = bank.line.at(-1)[2];
    for (let k = 1; k < bank.line.length; k++) {
      const [x, z, m] = bank.line[k - 1],
        [X, Z, n] = bank.line[k];
      const u = (x - 4) / 8,
        v = (z - 4) / 8,
        U = (X - 4) / 8,
        V = (Z - 4) / 8;
      const dx = U - u,
        dz = V - v,
        span = dx * dx + dz * dz;
      for (
        let j = Math.floor(Math.min(v, V)) - margin;
        j <= Math.ceil(Math.max(v, V)) + margin;
        j++
      )
        for (
          let i = Math.floor(Math.min(u, U)) - margin;
          i <= Math.ceil(Math.max(u, U)) + margin;
          i++
        ) {
          const t = clamp(((i - u) * dx + (j - v) * dz) / span, 0, 1);
          const r = Math.hypot(i - u - dx * t, j - v - dz * t) * pixel;
          const tag = i + "/" + j;
          if (r >= 99 || r >= (closest.get(tag)?.r ?? Infinity)) continue;
          const s = m + (n - m) * t;
          const fade = bank.to ? 1 : smoothstep(L - s, 0, 145);
          closest.set(tag, {
            i,
            j,
            r,
            weight: fade * (1 - smoothstep(r, 81, 99)),
            pavement: levelAt(bank, s) - 0.138,
          });
        }
    }
  }
  return [...closest.values()].sort((a, b) => a.j - b.j || a.i - b.i);
}

function compile(area, banks) {
  const base = terrain(area);
  const data = corridor(banks);
  const points = data.map(({ i, j }) => [i, j]);
  const heights = JSON.parse(
    execFileSync(
      process.env.PYTHON || "python3",
      ["scripts/roads/earthwork-samples.py", cache, ...args],
      { input: JSON.stringify(points), maxBuffer: 8 * 1024 * 1024 },
    ),
  );
  if (heights.length !== data.length) throw Error("Incomplete samples");
  const shore = neighbours(points);
  // Some mapped shorelines clip the ends of the approach embankment.
  // Only extend across that line with neighbouring above-water DEM
  // returns on the land side. Never fill a hole from an isolated point.
  const support = new Set();
  for (const [k, [i, j]] of points.entries()) {
    if (heights[k] > 1.2 && -shore.signed((i + 0.5) / 16, (j + 0.5) / 16) > 0)
      support.add(cell(i, j));
  }
  function shoulder(i, j) {
    let matches = 0;
    for (let x = i - 1; x <= i + 1; x++)
      for (let z = j - 1; z <= j + 1; z++) {
        if ((x !== i || z !== j) && support.has(cell(x, z))) matches++;
      }
    return matches >= 2;
  }
  for (let pass = 0; pass < 2; pass++) {
    const more = [];
    for (const [k, [i, j]] of points.entries()) {
      if (heights[k] > 1.2 && !support.has(cell(i, j)) && shoulder(i, j))
        more.push(cell(i, j));
    }
    for (const key of more) support.add(key);
  }
  const runs = [];
  for (const [k, { i, j, weight, pavement }] of data.entries()) {
    if (heights[k] == null || heights[k] <= 0.3) continue;
    const x = (i + 0.5) / 16,
      z = (j + 0.5) / 16;
    const dry = -shore.signed(x, z);
    if (!Number.isFinite(dry)) continue;
    const onLand = Math.max(
      smoothstep(dry, 1.2, 5),
      dry < 5 && heights[k] > 1.2 && shoulder(i, j)
        ? smoothstep(heights[k], 1.2, 1.9)
        : 0,
    );
    if (!onLand) continue;
    const ground = base(x, z) * 69;
    if (ground > pavement + 0.2) continue;
    const h = Math.min(pavement, heights[k]);
    const shift = Math.round(20 * Math.max(0, h - ground) * weight * onLand);
    if (shift > 254) throw Error("Out-of-range earthwork");
    let run = runs.at(-1);
    if (!run || run[0] !== j || run[1] + run.length - 2 !== i) {
      run = [j, i];
      runs.push(run);
    }
    run.push(shift);
  }
  return runs;
}
const catalog = {};
mkdirSync(out);
for (const f of readdirSync("public/roads/b2").sort()) {
  const id = f.slice(0, -4);
  const packet = load("b2/" + id);
  if (!packet[3].some((s) => s.banks)) continue;
  const [a, b] = id.split("-").map(Number);
  const rows = gunzipSync(readFileSync("public/lanes/" + f));
  const spans = await readSpans(
    Uint8Array.from(rows).buffer,
    JSON.parse(rows),
    a - 3504,
    b - 1736,
    packet,
  );
  if (!spans) throw Error("Stale road layout: " + id);
  const area = 0; // Current paired approaches are on the main island.
  const runs = compile(
    area,
    spans.flatMap((s) => s.banks ?? []),
  );
  const xs = runs.flatMap(([, x, ...row]) => [x, x + row.length - 1]);
  const zs = runs.map(([z]) => z);
  const bounds = [
    Math.min(...xs),
    Math.min(...zs),
    Math.max(...xs),
    Math.max(...zs),
  ];
  const page = gzipSync(JSON.stringify([1, id, area, runs, packet]), {
    level: 9,
  });
  catalog[id] = { area, bounds, sha256: hash(page) };
  writeFileSync(out + "/" + f, page);
  console.log(
    id,
    bounds,
    runs.length,
    runs.reduce((s, a) => s + a.length - 2, 0),
    page.length,
  );
}
writeFileSync(out + "/index.json", JSON.stringify(catalog) + "\n");
