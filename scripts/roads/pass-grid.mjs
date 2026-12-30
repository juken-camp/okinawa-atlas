// Offline only. Pipe to pass-cuts.py. Include the approaches of a
// reliable pair only if the island field, t1 and h1 all agree that
// both mouths of this isolated pass are substantially too high.
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import files from "../../drive/roads/tiles.json" with { type: "json" };
import { terrain } from "./geometry.mjs";
import { portalLevels } from "../../drive/roads/bores.ts";
import { groundRows, groundField } from "../../drive/roads/ground.ts";

const page = (field, id) =>
  JSON.parse(
    gunzipSync(readFileSync("public/roads/" + field + "/" + id + ".bin")),
  );
function structures(field) {
  const unique = new Map();
  for (const id of files[field]) {
    for (const item of page(field, id)[3])
      unique.set(item.line[0].join(","), item);
  }
  return [...unique.values()];
}
const bores = structures("t1");
const fixed = [...bores, ...structures("b2")];
const mm = (x) => +x.toFixed(3);
// Always check the whole span. Endpoints alone can miss a crossing.
function nearby([x, z], line) {
  for (let i = 1; i < line.length; i++) {
    const [a, b] = line[i - 1],
      [u, v] = line[i];
    const dx = u - a,
      dz = v - b,
      t = Math.max(
        0,
        Math.min(1, ((x - a) * dx + (z - b) * dz) / (dx * dx + dz * dz || 1)),
      );
    if ((Math.hypot(x - a - t * dx, z - b - t * dz) * 69) / 128 <= 700)
      return true;
  }
  return false;
}
function pass(b) {
  const mouths = [b.line[0], b.line.at(-1)];
  if (
    mouths[1][2] < 280 ||
    b.terrain.some(
      (t) => !t || t[1] > 2 || t[0] < 25 || t[2] > 1 || Math.abs(t[3]) > 6,
    )
  )
    return;
  const area = files.heightBounds.findIndex(([l, t, r, b]) =>
    mouths.every(
      ([x, z]) => x / 128 >= l && x / 128 < r && z / 128 >= t && z / 128 < b,
    ),
  );
  if (
    area < 0 ||
    fixed.some(
      (other) => other !== b && mouths.some((p) => nearby(p, other.line)),
    )
  )
    return;
  const base = terrain(area),
    levels = portalLevels(b, base);
  if (!levels?.reliable) return;
  const bias = mouths.map((p, i) => mm(levels.road(p[2]) - b.terrain[i][0]));
  const residual = Math.min(...bias);
  if (residual < 10 || Math.abs(bias[0] - bias[1]) >= 0.5) return;
  const pages = new Map();
  for (const id of files.h1) {
    const [a, b] = id.split("-").map(Number);
    const x = (a - 7008) * 64,
      z = (b - 3472) * 64;
    if (
      mouths.some(
        ([u, v]) =>
          u / 128 >= x - 16 &&
          u / 128 < x + 80 &&
          v / 128 >= z - 16 &&
          v / 128 < z + 80,
      )
    )
      pages.set(id, groundRows(id, page("h1", id)));
  }
  const field = groundField(pages);
  const crossings = [...pages.values()].flatMap((p) =>
    p.fixed.filter((q) => q.y === 2),
  );
  const ends = [],
    grid = new Map();
  for (const [k, [u, v]] of mouths.entries()) {
    const x = u / 128,
      z = v / 128,
      raw = mm(base(x, z) * 69);
    const shift = field.heightAt(x, z, raw);
    if (
      shift == null ||
      shift >= -5 ||
      crossings.some((a) => Math.hypot(x - a.x, z - a.z) * 69 <= 700)
    )
      return;
    // Limit the lateral reach to 600 m, reserving at least 100 m
    // to the next structural guard. The outer band fades to zero.
    const cap = Math.min(58, 0.93 * Math.max(residual, raw - b.terrain[k][0]));
    const radius = Math.min(600, Math.max(200, (cap + 20) * 11));
    ends.push([u, v, Math.round(raw * 10)]);
    for (
      let i = Math.floor(4 * (x - radius / 69));
      i <= 4 * (x + radius / 69);
      i++
    )
      for (
        let j = Math.floor(4 * (z - radius / 69));
        j <= 4 * (z + radius / 69);
        j++
      ) {
        const d = Math.hypot(x - i / 4, z - j / 4) * 69;
        if (d >= radius) continue;
        const t = Math.max(0, (d / radius - 0.65) / 0.35);
        const key = i * 65536 + j;
        const row = grid.get(key) ?? [i, j, mm(69 * base(i / 4, j / 4))];
        row.push(cap, 1 - t * t * (3 - 2 * t));
        grid.set(key, row);
      }
  }
  return { ends, source: b.terrain[0][1], knots: [...grid.values()] };
}
const groups = bores.map(pass).filter(Boolean);
const profiles = {};
for (const id of files.t1) {
  const packet = page("t1", id);
  if (
    packet[3].some((b) =>
      groups.some(
        ({ ends: [[u, v]] }) => b.line[0][0] === u && b.line[0][1] === v,
      ),
    )
  )
    profiles[id] = packet;
}
console.log(JSON.stringify({ groups, profiles }));
