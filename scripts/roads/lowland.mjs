// Generate a conservative downward offset for the optional shared terrain.
// The source is the same GSI DEM5A derivative as level-ground, never queried
// on the network at runtime. Every nonzero knot needs independent headroom
// at all finer samples that receive any contribution from it.
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { execFileSync } from "node:child_process";
import { MathUtils } from "three";
import tiles from "../../tiles.json" with { type: "json" };
import { groundField, groundRows } from "../../drive/roads/ground.ts";
import { shoreEdges } from "../../drive/roads/foreshore.ts";
import { tide } from "../../drive/roads/tide.ts";
import levels from "../../drive/roads/level-ground.json" with { type: "json" };
import files from "../../drive/roads/tiles.json" with { type: "json" };

const left = -496,
  top = 288,
  width = 1536,
  height = 1280;
const key = (x, z) => x * 65536 + z;
// The same decoder as terrain(0) in geometry.mjs, kept independent of
// the road runtime so a missing generated lowland table can be rebuilt.
function island() {
  const file = "public/0.png";
  const image = readFileSync(file);
  const w = image.readUInt32BE(16),
    h = image.readUInt32BE(20);
  const pixels = execFileSync("magick", [file, "-depth", "8", "gray:-"]);
  if (pixels.length !== w * h) throw Error("unexpected height image");
  const [left, top, a, b] = tiles[0];
  const factor =
    (Math.cosh((1 - (top + b / 512) / 1024) * Math.PI) * 524288) / 40075017;
  const field = Float32Array.from(pixels, (v) => (v / 11) ** 2 * factor);
  return (x, z) => {
    const u = ((x - (left - 1752) * 256) / a) * (w - 1);
    const v = ((z - (top - 868) * 256) / b) * (h - 1);
    const i = Math.floor(u),
      j = Math.floor(v);
    if (i < 0 || j < 0 || i >= w - 1 || j >= h - 1) return 0;
    const row = (k) => MathUtils.lerp(field[k], field[k + 1], u - i);
    return MathUtils.lerp(row(j * w + i), row((j + 1) * w + i), v - j);
  };
}
function controls() {
  const rows = new Map();
  for (const id of files.h1) {
    const [i, j] = id.split("-").map(Number);
    const x = (i - 7008) * 64,
      z = (j - 3472) * 64;
    if (
      x > left + width / 8 + 8 ||
      x + 72 < left ||
      z > top + height / 8 + 8 ||
      z + 72 < top
    )
      continue;
    const page = groundRows(
      id,
      JSON.parse(gunzipSync(readFileSync("public/roads/h1/" + id + ".bin"))),
    );
    if (!page) throw Error("invalid h1 page " + id);
    rows.set(id, page);
  }
  const edges = shoreEdges(rows);
  const signed = tide(edges, new Set(edges.keys())).signed;
  const { strength, heightAt } = groundField(rows);
  const ground = island();
  const data = gunzipSync(readFileSync("public/naha-dem.bin"));
  if (data.length !== width * height * 2)
    throw Error("unexpected urban DEM dimensions");
  const grid = new Int16Array(data.buffer, data.byteOffset, width * height);
  for (let i = 1; i < grid.length; i++) if (i % width) grid[i] += grid[i - 1];
  function allowed(x, z) {
    // With bilinear interpolation a 34.5 m grid can reach <49 m from
    // a nonzero knot. Keep that support inland and off guarded objects.
    if (strength(x, z) < 1 || signed(x, z) > -120) return 0;
    const a = (x - left) * 8,
      b = (z - top) * 8;
    if (a < 4 || a > width - 4 || b < 4 || b > height - 4) return 0;
    let low = Infinity,
      high = -Infinity;
    let limit = 8;
    const sx = ground(x + 0.5, z) - ground(x - 0.5, z),
      sz = ground(x, z + 0.5) - ground(x, z - 0.5);
    if (Math.hypot(sx, sz) > 0.02) return 0;
    // Leave a cell of margin around corrections already admitted by
    // h1 or steep original terrain. A sharp reversal here can raise
    // the edges of a side street above its adjoining footway.
    for (let u = -1; u <= 1; u += 0.5)
      for (let v = -1; v <= 1; v += 0.5) {
        if (u * u + v * v > 1) continue;
        const base = ground(x + u, z + v) * 69;
        if (Math.abs(heightAt(x + u, z + v, base) ?? 0) > 2.5) return 0;
      }
    for (let i = -4; i < 4; i++)
      for (let j = -4; j < 4; j++) {
        const h = grid[(b + j) * width + a + i] * 0.1;
        if (h < 1 || h > 18) return 0;
        low = Math.min(h, low);
        high = Math.max(h, high);
        if (high - low > 2.5) return 0;
        const raw = ground(x + (i + 0.5) / 8, z + (j + 0.5) / 8) * 69;
        limit = Math.min(limit, raw - h - 0.2);
        if (limit <= 0) return 0;
      }
    return limit;
  }
  return allowed;
}

export function lowlandCuts() {
  // Within 276 m of a disputed cell, cap the change itself at 1.5%,
  // before smoothing and quantisation to whole decimetres.
  const slope = 0.015,
    reach = 4,
    passes = 2,
    minCut = 0.1;
  const n = 2,
    step = 69 / n;
  const allowed = controls();
  const knots = new Map();
  for (const code in levels) {
    const a = Math.floor(code / 65536),
      b = code - a * 65536;
    for (let i = -n * reach; i <= n * reach; i++)
      for (let j = -n * reach; j <= n * reach; j++) {
        if (Math.hypot(i, j) >= n * reach) continue;
        const x = n * (a + 0.5) + i,
          z = n * (b + 0.5) + j,
          id = key(x, z);
        if (!knots.has(id)) knots.set(id, allowed(x / n, z / n));
      }
  }
  // Compute the largest permissible cut that cannot change by more than
  // the grade budget between cardinal and diagonal neighbours.
  const offsets = [];
  for (const i of [-1, 0, 1])
    for (const j of [-1, 0, 1])
      if (i || j) offsets.push([key(i, j), Math.hypot(i, j) * step * slope]);
  for (let round = 0; round < Math.ceil(8 / (step * slope)); round++) {
    let changed = false;
    for (const [id, h] of knots)
      if (h) {
        let v = h;
        for (const [k, rise] of offsets)
          v = Math.min(v, (knots.get(id + k) ?? 0) + rise);
        if (v < h) {
          knots.set(id, v);
          changed = true;
        }
      }
    if (!changed) break;
  }
  // Only reduce, never let a smooth transition spread into an excluded cell.
  for (let p = 0; p < passes; p++)
    for (const axis of [1, 65536]) {
      const before = new Map(knots);
      for (const [id, v] of before)
        if (v)
          knots.set(
            id,
            Math.min(
              v,
              (v * 2 +
                (before.get(id - axis) ?? 0) +
                (before.get(id + axis) ?? 0)) *
                0.25,
            ),
          );
    }
  // Require contiguous support covering at least the area of four
  // source elevation-image cells (about 207 m x 207 m apiece).
  // Smaller components almost entirely comprise the transition itself.
  const seen = new Set();
  for (const [id, h] of knots) {
    if (h < minCut || seen.has(id)) continue;
    const area = [id];
    seen.add(id);
    for (const k of area)
      for (const shift of [1, -1, 65536, -65536]) {
        const q = k + shift;
        if (seen.has(q) || (knots.get(q) ?? 0) < minCut) continue;
        seen.add(q);
        area.push(q);
      }
    if (area.length < (6 * n) ** 2) for (const k of area) knots.set(k, 0);
  }
  const data = [];
  for (const [id, h] of knots)
    if (h >= minCut) {
      const x = Math.floor(id / 65536),
        z = id - x * 65536;
      data.push({ x, z, q: Math.floor(h * 10 + 1e-6) });
    }
  const rows = [];
  let last;
  for (const { x, z, q } of data.sort((a, b) => a.z - b.z || a.x - b.x)) {
    const id = key(x, z);
    if (last !== id - 65536) rows.push([id]);
    rows.at(-1).push(q);
    last = id;
  }
  return [n, rows];
}
if (import.meta.main) console.log(JSON.stringify(lowlandCuts()));
