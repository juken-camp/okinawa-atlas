import index from "../../map-index.json" with { type: "json" };
import paths from "./tiles.json" with { type: "json" };
import { preparing } from "../drive-assets";
import { UNPAVED } from "../street-profile.ts";
import type { Segment } from "./network.ts";
import { optionalPage, readDetails, readPaths } from "./supplement.ts";

type Cells = Map<number, Segment[]>;
type Tile = { roads: Cells; paths?: Cells; rails: Segment[] };
const cell = (x: number, z: number) => Math.floor(x) * 65536 + Math.floor(z);

function insert(cells: Cells, row: Segment) {
  const [, x, z, X, Z] = row;
  for (let i = Math.floor(Math.min(x, X)); i <= Math.max(x, X); i++)
    for (let j = Math.floor(Math.min(z, Z)); j <= Math.max(z, Z); j++) {
      const id = cell(i, j);
      let values = cells.get(id);
      if (!values) cells.set(id, (values = []));
      values.push(row);
    }
}

// A driver may seek between islands or switch from the car to a walk
// without reloading the scene. Bound both caches, ignore late responses,
// and keep the visible set independent of which tiles were seen before.
export function roadPages(refresh: () => void) {
  const known = new Set(index);
  const cache = new Map<string, Tile>();
  async function lanes(id: string, u: number, v: number, page: Tile) {
    const packet = optionalPage("v1", id);
    try {
      const response = await fetch("./lanes/" + id + ".bin");
      if (!response.ok || !response.body || cache.get(id) !== page) return;
      const data = await new Response(
        response.body.pipeThrough(new DecompressionStream("gzip")),
      ).arrayBuffer();
      const rows: number[][] = JSON.parse(new TextDecoder().decode(data));
      const extra = await readDetails(data, rows, await packet).catch(
        () => undefined,
      );
      if (cache.get(id) !== page) return;
      for (let i = 0; i < rows.length; i++) {
        const [k, a, b, c = a, d = b, flags = 0] = rows[i];
        const row: Segment = [
          k,
          u * 128 + a / 128,
          v * 128 + b / 128,
          u * 128 + c / 128,
          v * 128 + d / 128,
          flags,
        ];
        const detail = extra?.details.get(i);
        if (detail) row[6] = detail;
        insert(page.roads, row);
      }
      for (const [x, z, X, Z] of extra?.rails ?? [])
        page.rails.push([
          0,
          u * 128 + x / 1024,
          v * 128 + z / 1024,
          u * 128 + X / 1024,
          v * 128 + Z / 1024,
          0,
        ]);
      refresh();
    } catch {
      // No retry loop on a missing source tile. Keep the route fallback.
    }
  }
  async function walk(id: string, u: number, v: number, page: Tile) {
    const rows = readPaths(id, await optionalPage("w1", id));
    if (cache.get(id) !== page || !rows.length) return;
    for (const [a, b, dx, dz, bits] of rows) {
      const x = u * 128 + a / 256,
        z = v * 128 + b / 256;
      insert(page.paths!, [
        2,
        x,
        z,
        x + dx / 256,
        z + dz / 256,
        bits & 8 ? UNPAVED : 0,
        { foot: bits & 7 },
      ]);
    }
    refresh();
  }
  function around(x: number, z: number, walking: boolean) {
    const near = new Set<Segment>(),
      withinReach = new Set<Segment>(),
      foot = new Set<Segment>(),
      rails: Segment[] = [];
    const centre = cell(x, z);
    for (
      let u = Math.floor((x - 13) / 128);
      u <= Math.floor((x + 13) / 128);
      u++
    ) {
      for (
        let v = Math.floor((z - 13) / 128);
        v <= Math.floor((z + 13) / 128);
        v++
      ) {
        const id = 3504 + u + "-" + (1736 + v);
        if (!known.has(id) && !(walking && paths.w1.includes(id))) continue;
        let page = cache.get(id);
        if (!page) {
          page = { roads: new Map(), rails: [] };
          cache.set(id, page);
          if (known.has(id)) void preparing(lanes(id, u, v, page));
        } else {
          cache.delete(id);
          cache.set(id, page);
        }
        if (walking && !page.paths && paths.w1.includes(id)) {
          page.paths = new Map();
          void preparing(walk(id, u, v, page));
        }
        for (let i = -11; i <= 11; i++)
          for (let j = -11; j <= 11; j++) {
            const k = centre + i * 65536 + j;
            for (const row of page.roads.get(k) ?? []) {
              if (Math.abs(i) <= 5 && Math.abs(j) <= 5) near.add(row);
              withinReach.add(row);
            }
            if (walking && page.paths)
              for (const row of page.paths.get(k) ?? []) foot.add(row);
          }
        for (const row of page.rails)
          if (Math.abs(row[1] - x) < 4 && Math.abs(row[2] - z) < 4)
            rails.push(row);
      }
    }
    // At most four tiles intersect the window. Keep neighbours warm on
    // a boundary without retaining a full cross-island route's data.
    while (cache.size > 6) cache.delete(cache.keys().next().value!);
    return { near, withinReach, foot, rails };
  }
  return { around, dispose: () => cache.clear() };
}
