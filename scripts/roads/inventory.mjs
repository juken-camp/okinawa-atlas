// Row counts, not deduplicated ways, distances or coverage on the ground.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { BRIDGE, ONE_WAY, SIDEWALK, NO_WALK, laneCount } from "../../drive/street-profile.ts";
import keys from "../../map-index.json" with { type: "json" };
import tran from "../../drive/tran.json" with { type: "json" };

const read = (kind, key) =>
  JSON.parse(gunzipSync(readFileSync(`public/${kind}/${key}.bin`)));
const counts = {
  tiles: keys.length, segments: 0, lanes: 0, sidewalk: 0, noWalk: 0,
  bridges: 0, tunnels: 0, oneWay: 0, signals: 0, crossings: 0,
  collapsed: 0, tranTiles: tran.length, areas: 0, holes: 0,
};
for (const key of keys) {
  for (const [kind, x, z, u, v, bits = 0] of read("lanes", key)) {
    if (kind < 0) {
      counts[kind === -1 ? "signals" : "crossings"]++;
      continue;
    }
    counts.segments++;
    if (x === u && z === v) counts.collapsed++;
    if (kind > 10) counts.tunnels++;
    if (bits & BRIDGE) counts.bridges++;
    if (bits & ONE_WAY) counts.oneWay++;
    if (laneCount(bits)) counts.lanes++;
    if (bits & SIDEWALK) counts.sidewalk++;
    if (bits & NO_WALK) counts.noWalk++;
  }
}
for (const key of tran) {
  for (const row of read("tran", key)) {
    counts.areas++;
    counts.holes += row[4].length - 1;
  }
}
console.log(JSON.stringify(counts, null, 2));
assert.deepEqual(
  [counts.tiles, counts.segments, counts.lanes, counts.sidewalk, counts.areas],
  [103, 594889, 111552, 4594, 31641],
);
