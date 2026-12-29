// Offline compilation of sparse terrain controls from the existing GSI
// ground samples. An edge on a bridge or in a tunnel is not a deck survey.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { gzipSync, gunzipSync } from "node:zlib";
import assert from "node:assert/strict";
import { Network, steps, structure } from "../../foot.ts";
import { strands } from "./strand.mjs";
import { project } from "./courses.mjs";

import lanes from "../../map-index.json" with { type: "json" };
import files from "../../drive/roads/tiles.json" with { type: "json" };
const target = process.argv[2];
if (!target) throw Error("Supply a new output directory");
mkdirSync(target, { recursive: true });
const unpack = (name) =>
  Uint8Array.from(gunzipSync(readFileSync("public/" + name + ".bin"))).buffer;
const tiles = new Map();
const counts = {
  nodes: 0,
  voids: 0,
  excluded: 0,
  kept: 0,
  cells: 0,
  bytes: 0,
  largest: 0,
};
for (let area = 0; area < 4; area++) {
  const net = new Network(unpack("walk-" + area));
  const levels = new Int16Array(unpack("elevation-" + area));
  assert.equal(levels.length, net.n);
  counts.nodes += net.n;
  for (let i = 0; i < net.n; i++) {
    const h = levels[i];
    if (h === -32768) {
      counts.voids++;
      continue;
    }
    let structureNear = false;
    for (let k = net.offsets[i]; k < net.offsets[i + 1]; k++)
      if (net.attributes[k] & (steps | structure)) structureNear = true;
    if (structureNear || h < -500 || h > 5500) {
      counts.excluded++;
      continue;
    }
    const { x, z } = project(net.coord(i));
    const u = Math.floor(x / 64),
      v = Math.floor(z / 64);
    const id = 7008 + u + "-" + (3472 + v);
    const a = x - 64 * u,
      b = z - 64 * v;
    const cell = Math.floor(a) * 64 + Math.floor(b);
    if (!tiles.has(id)) tiles.set(id, new Map());
    const page = tiles.get(id);
    const entry = page.get(cell) ?? [0, 0, 0, 0];
    entry[0] += a;
    entry[1] += b;
    entry[2] += h;
    entry[3]++;
    counts.kept++;
    page.set(cell, entry);
  }
}
// Mark cells tied to independent structures, including the *lower* road.
// Presentation data only. Do not add nodes to the routing graph.
function constraints() {
  const anchors = new Map();
  function point(x, z, rank) {
    const u = Math.floor(x / 64),
      v = Math.floor(z / 64);
    const id = 7008 + u + "-" + (3472 + v);
    const cell = Math.floor(x - u * 64) * 64 + Math.floor(z - v * 64);
    if (!anchors.has(id)) anchors.set(id, new Map());
    const map = anchors.get(id);
    map.set(cell, Math.max(rank, map.get(cell) ?? 0));
  }
  function run(x, z, u, v, rank) {
    const n = Math.max(1, Math.ceil(Math.hypot(x - u, z - v) * 3));
    for (let k = 0; k <= n; k++)
      point(x + ((u - x) * k) / n, z + ((v - z) * k) / n, rank);
  }
  const [low, tall] = JSON.parse(readFileSync("public/power.json"));
  for (const [x, z] of low) point(x, z, 1);
  for (const [x, z, u, v] of tall) {
    point(x, z, 1);
    point(u, v, 1);
  }
  for (const k of ["b2", "t1", "v2"]) {
    for (const id of files[k]) {
      const doc = JSON.parse(
        gunzipSync(readFileSync("public/roads/" + k + "/" + id + ".bin")),
      );
      if (k === "v2") {
        const [x, z] = id.split("-").map(Number);
        for (const [a, b, c, d] of doc[6])
          run(
            128 * (x - 3504) + a / 1024,
            128 * (z - 1736) + b / 1024,
            128 * (x - 3504) + c / 1024,
            128 * (z - 1736) + d / 1024,
            1,
          );
      } else
        for (const { line } of doc[3]) {
          for (let i = 1; i < line.length; i++)
            run(
              line[i - 1][0] / 128,
              line[i - 1][1] / 128,
              line[i][0] / 128,
              line[i][1] / 128,
              3,
            );
        }
    }
  }
  // Only protect actual non-nodal crossings at bridges. A short span
  // over a stream does not reserve the whole adjoining street.
  const cells = new Map();
  const bridges = [];
  for (const id of lanes) {
    const [u, v] = id.split("-").map(Number);
    const rows = JSON.parse(
      gunzipSync(readFileSync("public/lanes/" + id + ".bin")),
    );
    for (const [kind, a, b, c, d, bits] of rows) {
      if (kind <= 0 || kind > 10 || (a === c && b === d)) continue;
      const p = [a + 16384 * (u - 3504), b + 16384 * (v - 1736), c - a, d - b];
      if (bits & 1) bridges.push(p);
      const [x, z, dx, dz] = p;
      for (
        let i = Math.floor(Math.min(x, x + dx) / 256);
        i <= Math.floor(Math.max(x, x + dx) / 256);
        i++
      )
        for (
          let j = Math.floor(Math.min(z, z + dz) / 256);
          j <= Math.floor(Math.max(z, z + dz) / 256);
          j++
        ) {
          const key = i * 65536 + j;
          if (!cells.has(key)) cells.set(key, []);
          cells.get(key).push(p);
        }
    }
  }
  for (const [x, z, dx, dz] of bridges) {
    for (
      let i = Math.floor(Math.min(x, x + dx) / 256);
      i <= Math.floor(Math.max(x, x + dx) / 256);
      i++
    )
      for (
        let j = Math.floor(Math.min(z, z + dz) / 256);
        j <= Math.floor(Math.max(z, z + dz) / 256);
        j++
      )
        for (const [a, b, r, s] of cells.get(i * 65536 + j)) {
          if (
            (a === x && b === z) ||
            (a === x + dx && b === z + dz) ||
            (a + r === x && b + s === z) ||
            (a + r === x + dx && b + s === z + dz)
          )
            continue;
          const det = dx * s - dz * r;
          if (!det) continue;
          const t = ((a - x) * s - (b - z) * r) / det,
            u = ((a - x) * dz - (b - z) * dx) / det;
          if (t >= 0 && t <= 1 && u >= 0 && u <= 1)
            point((x + t * dx) / 128, (z + t * dz) / 128, 2);
        }
  }
  return anchors;
}
const anchors = constraints();
const shores = strands(tiles);
for (const id of anchors.keys()) if (!tiles.has(id)) tiles.set(id, new Map());
// Each control represents the centroid of observed ground, not the height
// at a fixed grid vertex in the sea or on a cliff. Preserve its sub-cell
// position at 1/8 scene units. Index deltas keep sparse stretches small.
for (const [id, page] of tiles) {
  let last = -1;
  const data = [];
  for (const [cell, [a, b, h, n]] of [...page].sort((u, v) => u[0] - v[0])) {
    const x = Math.floor((a / n) * 8) % 8,
      z = Math.floor((b / n) * 8) % 8;
    const index = cell * 64 + x * 8 + z;
    data.push(index - last, Math.round(h / n));
    counts.cells++;
    last = index;
  }
  const fixed = Array.from(
    anchors.get(id) ?? [],
    ([cell, rank]) => cell * 4 + rank,
  ).sort((a, b) => a - b);
  counts.fixed = (counts.fixed ?? 0) + fixed.length;
  const bytes = gzipSync(
    JSON.stringify([1, id, data, fixed, shores.get(id) ?? []]),
    { level: 9 },
  );
  writeFileSync(target + "/" + id + ".bin", bytes);
  counts.bytes += bytes.length;
  counts.largest = Math.max(counts.largest, bytes.length);
}
console.log({ tiles: tiles.size, ...counts });
