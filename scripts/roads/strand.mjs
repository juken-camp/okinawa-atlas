// Offline. Reuse directed shore fragments only in the vicinity of network
// observations. These are hints for the direction of a roadside slope,
// never water depth, a surveyed datum or a replacement shoreline.
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import pages from "../../drive/wayside.json" with { type: "json" };
const pack = (x, z) => x * 65536 + z;
export function strands(tiles) {
  const near = new Set();
  for (const [id, rows] of tiles) {
    const [u, v] = id.split("-").map(Number);
    for (const k of rows.keys()) {
      const a = (u - 7008) * 64 + (k >> 6),
        b = (v - 3472) * 64 + (k & 63);
      for (let i = a - 2; i <= a + 2; i++)
        for (let j = b - 2; j <= b + 2; j++) near.add(pack(i, j));
    }
  }
  const out = new Map(),
    seen = new Set();
  let total = 0;
  for (const page of pages) {
    const lines = JSON.parse(
      gunzipSync(readFileSync("public/wayside/" + page + ".bin")),
    );
    for (const [kind, a, b, c, d] of lines) {
      if (kind !== "coast") continue;
      const n = Math.max(1, Math.ceil(Math.hypot(c - a, d - b) / 68));
      let x = a / 69,
        z = b / 69;
      for (let i = 1; i <= n; i++) {
        const r = (a + ((c - a) * i) / n) / 69,
          s = (b + ((d - b) * i) / n) / 69;
        const p = (x + r) * 0.5,
          q = (z + s) * 0.5;
        const u = Math.floor(p / 64),
          v = Math.floor(q / 64);
        const id = u + 7008 + "-" + (v + 3472);
        const ax = Math.round((x - u * 64) * 32),
          az = Math.round((z - v * 64) * 32);
        const dx = Math.round((r - u * 64) * 32) - ax,
          dz = Math.round((s - v * 64) * 32) - az;
        x = r;
        z = s;
        if (
          !tiles.has(id) ||
          !near.has(pack(Math.floor(p), Math.floor(q))) ||
          (!dx && !dz)
        )
          continue;
        const key = id + "/" + ax + "/" + az + "/" + dx + "/" + dz;
        if (seen.has(key)) continue;
        seen.add(key);
        if (!out.has(id)) out.set(id, []);
        out.get(id).push(ax, az, dx, dz);
        total++;
      }
    }
  }
  console.log({ coastTiles: out.size, coast: total });
  return out;
}
