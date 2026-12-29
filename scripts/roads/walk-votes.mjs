// Offline only. Reduce existing street evidence to a sparse, route-wide
// side preference. Keep the physical width, paving, direction and access
// decisions in their respective render/route models.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { gzipSync, gunzipSync } from "node:zlib";
import { BRIDGE, NO_WALK, UNPAVED } from "../../drive/street-profile.ts";
import { readDetails, readSides } from "../../drive/roads/supplement.ts";
import { network } from "../../drive/roads/network.ts";
import { fitSides, sideSegments } from "../../drive/roads/sidewalks.ts";
import { readSpans } from "../../drive/roads/spans.ts";
import { verges } from "../../drive/roads/placement.ts";
import tiles from "../../drive/roads/tiles.json" with { type: "json" };
import lanes from "../../map-index.json" with { type: "json" };

const out = process.argv[2];
if (!out) throw Error("Supply a new output directory");
mkdirSync(out, { recursive: true });
const read = (kind, id) =>
  JSON.parse(
    gunzipSync(readFileSync("public/roads/" + kind + "/" + id + ".bin")),
  );
const cells = new Map();
const key = (x, z) => x * 65536 + z;
for (const id of tiles.s1) {
  const [u, v] = id.split("-").map(Number);
  const a = readSides(id, read("s1", id));
  assert.ok(a.length);
  for (const s of sideSegments(a, (u - 14016) * 32, (v - 6944) * 32)) {
    for (
      let i = Math.floor(s.x + Math.min(0, s.u) - 0.15);
      i <= s.x + Math.max(0, s.u) + 0.15;
      i++
    )
      for (
        let j = Math.floor(s.z + Math.min(0, s.v) - 0.15);
        j <= s.z + Math.max(0, s.v) + 0.15;
        j++
      ) {
        const k = key(i, j);
        if (!cells.has(k)) cells.set(k, []);
        cells.get(k).push(s);
      }
  }
}
const weight = (k) => (k === 2 ? 4 : k === 4 ? 2 : k === 1 ? -2 : 0);
const vote = (s) => Math.sign(weight(s.sideL) - weight(s.sideR));
function sides(graph, e) {
  const bare = { link: e, width: e.width, bits: e.bits, forward: true };
  verges(bare);
  const signed = vote(bare);
  if (signed !== 0) return signed * 2;
  if (
    e.kind < 5 ||
    e.kind > 9 ||
    e.metres < 4.5 ||
    e.width < 3.6 ||
    e.bits & (NO_WALK | UNPAVED)
  )
    return 0;
  const cuts = Math.ceil(e.metres / 1.5);
  const pool = new Set();
  for (let k = 0; k <= cuts; k += 4) {
    const f = k / cuts;
    const cell = cells.get(
      key(
        Math.floor(e.a.x + e.dx * (e.metres / 69) * f),
        Math.floor(e.a.z + e.dz * (e.metres / 69) * f),
      ),
    );
    if (cell) for (const edge of cell) pool.add(edge);
  }
  if (!pool.size) return 0;
  const s = Array.from({ length: cuts + 1 }, (_, i) => ({
    ...bare,
    index: i,
    x: e.a.x + (e.dx * e.metres * i) / (cuts * 69),
    z: e.a.z + (e.dz * e.metres * i) / (cuts * 69),
    nx: e.dz,
    nz: -e.dx,
  }));
  const a = new Uint8Array(s.length);
  const { ambiguous } = fitSides(s, [...pool], a, a.slice(), graph);
  let l = 0,
    r = 0;
  for (let i = 0; i < s.length; i++) {
    if (ambiguous[i]) continue;
    const q = vote(s[i]);
    if (q > 0) l++;
    if (q < 0) r++;
  }
  if (l && r) return 0;
  if (Math.max(l, r) < Math.max(4, s.length * 0.55)) return 0;
  return l ? 1 : -1;
}
const summary = {
  pages: 0,
  bytes: 0,
  largest: 0,
  counts: [0, 0, 0, 0],
  segments: 0,
};
for (const id of lanes.slice().sort()) {
  const [x, z] = id.split("-").map(Number),
    u = x - 3504,
    v = z - 1736;
  const bytes = Uint8Array.from(
    gunzipSync(readFileSync("public/lanes/" + id + ".bin")),
  ).buffer;
  const rows = JSON.parse(new TextDecoder().decode(bytes));
  const more = tiles.v2.includes(id)
    ? await readDetails(bytes, rows, read("v2", id))
    : undefined;
  if (tiles.v2.includes(id)) assert.ok(more);
  const signedSpan = new Map();
  if (tiles.b2.includes(id)) {
    const spans = await readSpans(bytes, rows, u, v, read("b2", id));
    assert.ok(spans);
    for (const span of spans) {
      const [, , , l, r] = span.section;
      for (const [i, k] of span.rows) {
        const p = span.line[k],
          q = rows[i],
          sign =
            q[1] + u * 16384 === p[0] && q[2] + v * 16384 === p[1] ? 1 : -1;
        signedSpan.set(i, sign * (Number(l > 0) - Number(r > 0)) * 3);
      }
    }
  }
  const links = rows.map(([k, a, b, c = a, d = b, bits = 0], i) => [
    k,
    128 * u + a / 128,
    128 * v + b / 128,
    128 * u + c / 128,
    128 * v + d / 128,
    bits,
    more?.details.get(i),
  ]);
  const graph = network(links),
    votes = [];
  for (let i = 0; i < rows.length; i++) {
    const e = graph.links.get(links[i]);
    const [kind, a, b, c, d] = rows[i];
    if (e) {
      summary.segments++;
      const side = signedSpan.get(i) ?? sides(graph, e);
      if (!side) continue;
      votes.push([i, side, a, b, c - a, d - b]);
      summary.counts[Math.abs(side)]++;
    } else if (kind < 0 && graph.paint.byPoint.has(links[i])) {
      const paint = graph.paint.byPoint.get(links[i]);
      const angle = Math.round((Math.atan2(paint.v, paint.u) * 180) / Math.PI);
      votes.push([i, 0, a, b, (angle + 180) % 180]);
      summary.counts[0]++;
    }
  }
  if (!votes.length) continue;
  const hash = createHash("sha256").update(new Uint8Array(bytes)).digest("hex");
  // Quarter each source tile by midpoint, retaining the parent grid
  // and source row indices. Only fetch quadrants touched by the route.
  const groups = new Map();
  for (const row of votes) {
    const [, sign, a, b, c, d] = row;
    const i = 2 * x + Number(a + (sign ? c * 0.5 : 0) >= 8192);
    const j = 2 * z + Number(b + (sign ? d * 0.5 : 0) >= 8192);
    const name = i + "-" + j;
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(row);
  }
  for (const [name, part] of groups) {
    const file = gzipSync(JSON.stringify([1, name, hash, part]), { level: 9 });
    summary.pages++;
    summary.bytes += file.length;
    summary.largest = Math.max(summary.largest, file.length);
    writeFileSync(out + "/" + name + ".bin", file, { flag: "wx" });
  }
}
console.log(summary);
