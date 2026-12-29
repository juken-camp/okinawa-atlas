// Build a compact carry table for continuous strokes which enter and
// leave a tile more than once. Store neither coordinates nor geometry.
// node scripts/roads/paint-seams.mjs [--write]
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { pathToFileURL } from "node:url";
import { paintStrokes, runSignature } from "../../drive/roads/paint-phase.ts";
import { laneCount } from "../../drive/street-profile.ts";

export function* pages() {
  const folder = "public/lanes/";
  for (const name of readdirSync(folder)
    .filter((x) => x.endsWith(".bin"))
    .sort()) {
    const tile = name.slice(0, -4);
    const [i, j] = tile.split("-").map(Number),
      u = (i - 3504) * 128,
      v = (j - 1736) * 128;
    const rows = JSON.parse(gunzipSync(readFileSync(folder + name))).map(
      ([k, x, z, X = x, Z = z, bits = 0]) => [
        k,
        u + x / 128,
        v + z / 128,
        u + X / 128,
        v + Z / 128,
        bits,
      ],
    );
    yield [tile, rows];
  }
}

// Both outward coordinates at a shared end must sum to zero modulo 8 m.
// Chain only unambiguous, nearly straight, same-count tile continuations.
export function carries(source) {
  const tips = new Map(),
    groups = [];
  const cycle = (x) => x - 8 * Math.round(x / 8);
  for (const [tile, rows] of source) {
    for (const run of paintStrokes(rows)) {
      const items = run.map((k) => rows[Math.abs(k) - 1]);
      const len = items.reduce(
        (s, [, x, z, X, Z]) => s + 69 * Math.hypot(X - x, Z - z),
        0,
      );
      const group = {
        tile,
        first: run[0],
        signature: runSignature(rows, run),
        peers: [],
      };
      groups.push(group);
      function add(at, sign) {
        const [, x, z, X, Z, bits] = items.at(at);
        const forward = Math.sign(run.at(at)) * sign > 0;
        const p = forward ? [x, z] : [X, Z];
        const id = p.join(",");
        const d = (forward ? 1 : -1) * Math.hypot(X - x, Z - z);
        if (!tips.has(id)) tips.set(id, []);
        tips.get(id).push({
          group,
          lanes: laneCount(bits),
          dx: (X - x) / d,
          dz: (Z - z) / d,
          sign,
          base: sign > 0 ? 0 : -len,
        });
      }
      add(0, 1);
      add(-1, -1);
    }
  }
  for (const list of tips.values()) {
    if (list.length !== 2) continue;
    const [a, b] = list;
    if (
      a.group.tile === b.group.tile ||
      a.lanes !== b.lanes ||
      a.dx * b.dx + a.dz * b.dz > -0.89
    )
      continue;
    a.group.peers.push([a, b]);
    b.group.peers.push([b, a]);
  }
  const result = {};
  for (const start of groups) {
    if (!start.peers.length || start.shift != null) continue;
    const part = [start];
    start.shift = 0;
    start.dir = 1;
    for (const c of part)
      for (const [a, b] of c.peers) {
        const q = b.group;
        const shift = cycle(-b.sign * (a.sign * c.shift + a.base + b.base));
        if (q.shift != null) {
          if (Math.abs(cycle(q.shift - shift)) > 0.0001)
            throw Error("Unclosed cyclic stroke");
          continue;
        }
        q.shift = shift;
        q.dir = -b.sign * a.sign * c.dir;
        part.push(q);
      }
    // Choose the equivalent origin that leaves the largest number of
    // locally computed phases untouched. Prefer zero in a tie.
    const votes = new Map();
    let best = 0,
      score = 0;
    for (const c of part) {
      const origin = Math.round(cycle(-c.shift * c.dir) * 1024);
      const n = 1 + (votes.get(origin) ?? 0);
      votes.set(origin, n);
      if (n > score || (n === score && origin === 0)) {
        best = origin;
        score = n;
      }
    }
    for (const c of part) {
      const shift = Math.round(cycle(c.shift + (best * c.dir) / 1024) * 1024);
      if (!shift) continue;
      (result[c.tile] ??= []).push([c.first, c.signature, shift]);
    }
  }
  return result;
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const path = "drive/roads/paint-index.json";
  const index = carries(pages());
  const data = JSON.stringify(index) + "\n";
  if (process.argv.includes("--write")) writeFileSync(path, data);
  else if (readFileSync(path, "utf8") !== data)
    throw Error("Regenerate " + path);
  console.log({
    tiles: Object.keys(index).length,
    offsets: Object.values(index).flat().length,
    bytes: data.length,
  });
}
