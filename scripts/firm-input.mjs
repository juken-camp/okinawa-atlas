// Offline companion for firm-buildings.py. Preserve original row identity.
// The street detail geometry is used for verification only, never modified.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { gzipSync, gunzipSync } from "node:zlib";
import { decodeStreets, buildings } from "../street-source.ts";
import { readSettlement } from "../drive/settlements.ts";
import { attachStructures, structure } from "../drive/structure-use.ts";
import { attachStores, storeAt } from "../drive/store-survey.ts";
import {
  attachFinishes,
  readFinishes,
  roofFinish,
  fingerprint,
} from "../drive/roof-finish.ts";

const cache = process.argv[2];
if (!cache) throw Error("Supply a working directory for the offline survey.");
const json = (name) => JSON.parse(readFileSync(name));
const write = (name, data) =>
  writeFileSync(
    resolve(cache, name + ".json.gz"),
    gzipSync(JSON.stringify(data), { level: 2 }),
  );
const plateau = json("scripts/plateau-audit.json");
const settled = json("scripts/settlements-audit.json").files;
const uses = json("drive/structure-uses.json");
const stores = json("drive/store-survey.json");
const finishes = json("drive/roof-finish.json");
const digest = (f) => createHash("sha256").update(f).digest("hex");
function unpack(layer, key, expected) {
  const file = readFileSync("public/" + layer + "/" + key + ".bin");
  if (expected) assert.equal(digest(file), expected);
  return gunzipSync(file);
}

function streets() {
  const wanted = new Set([...buildings, "schoolyard"]);
  const seen = new Map(),
    osm = [],
    sites = [],
    schoolFills = [];
  for (const key of json("detail-index.json")) {
    const tile = Uint8Array.from(unpack("streets", key)).buffer;
    for (const row of decodeStreets(key, tile)) {
      if (!wanted.has(row.kind)) continue;
      // The renderer exposes coordinates divided by 512. Recover the exact
      // ODV1 integer grid, at four ticks per public/blocks unit.
      const coords = Array.from(row.points, (v) => Math.round(v * 512));
      const item = [row.id, row.kind, row.measure, coords];
      if (seen.has(row.id)) {
        assert.deepEqual(seen.get(row.id), item);
        continue;
      }
      seen.set(row.id, item);
      if (row.kind === "gsi") schoolFills.push(coords);
      else if (row.kind === "schoolyard") sites.push(coords);
      else osm.push(item);
    }
  }
  write("firm-detail", osm);
  write("firm-schools", [sites, schoolFills]);
}

function inventory() {
  const groups = {},
    obstacles = {};
  for (const key of json("map-index.json")) {
    const base = JSON.parse(unpack("blocks", key, plateau[key]?.sha256));
    const [n, extra, styles] = JSON.parse(unpack("frontage", key));
    assert.equal(n, base.length);
    assert.equal(n + extra.length, styles.length);
    const attached = attachStructures(key, base, plateau[key]?.rows ?? 0);
    assert.equal(attached, uses[key] ? (uses[key].length - 2) / 2 : 0);
    const roof = finishes[key]
      ? readFinishes(key, JSON.parse(unpack("roof-finish", key)))
      : undefined;
    groups[key] = [base, extra].map((rows, group) => {
      const shops = stores[key]?.[group];
      assert.equal(
        attachStores(key, group, rows),
        shops ? (shops.length - 2) / 2 : 0,
      );
      if (roof?.[group + 2])
        assert.equal(
          attachFinishes(roof, group, rows).length,
          roof[group + 2][2].length / 4,
        );
      const protectedRows = [];
      rows.forEach((row, index) => {
        const use = styles[(group ? n : 0) + index] & 7;
        if (
          structure(row) ||
          storeAt(row) ||
          (roofFinish(row)?.form ?? 0) >= 2 ||
          [1, 4, 7].includes(use)
        )
          protectedRows.push(index);
      });
      return [rows.length, fingerprint(rows), protectedRows];
    });
    if (settled[key]) {
      const [count, , sha] = settled[key];
      const buf = Uint8Array.from(unpack("settlements", key, sha)).buffer;
      obstacles[key] = readSettlement(buf, key, count, () => {}).map((b) =>
        b.slice(1),
      );
    }
  }
  write("firm-groups", groups);
  write("firm-obstacles", obstacles);
}
streets();
inventory();
