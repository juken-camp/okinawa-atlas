import { VectorTile } from "@mapbox/vector-tile";
import { PbfReader } from "pbf";

// GSI z15 tiles cover four 276 m street cells on each axis. Keep the
// downloaded polygons separate from the bundled PLATEAU / OSM geometry.
type Rows = number[][];
type Box = [number, number, number, number];
function box(r: number[], x: number, z: number): Box {
  let a = Infinity,
    b = Infinity,
    c = -Infinity,
    d = -Infinity;
  for (let i = 1; i < r.length; i += 2) {
    a = Math.min(a, r[i]);
    b = Math.min(b, r[i + 1]);
    c = Math.max(c, r[i]);
    d = Math.max(d, r[i + 1]);
  }
  return [a + x, b + z, c + x, d + z];
}
export function bounds(rows: Rows, x: number, z: number) {
  return rows.map((r) => box(r, x * 128, z * 128));
}
export function overlaps([a, b, c, d]: Box, existing: Box[]) {
  return existing.some(([l, t, r, f]) => l < c && r > a && f > b && t < d);
}
export function outlines(bytes: Uint8Array, u: number, v: number) {
  const layer = new VectorTile(new PbfReader(bytes)).layers.building;
  const cells = new Map<string, Rows>();
  if (!layer) return cells;
  for (let i = 0; i < layer.length; i++) {
    const f = layer.feature(i);
    if (f.type !== 3) continue;
    const rings = f.loadGeometry();
    if (rings.length !== 1) continue;
    const ring = rings[0].slice(0, -1);
    if (ring.length < 3) continue;
    const scale = 2048 / f.extent;
    const row = [0, ...ring.flatMap((p) => [p.x * scale, p.y * scale])];
    const [a, b, c, d] = box(row, 0, 0);
    if (Math.min(c - a, d - b) < 5 || Math.max(c - a, d - b) > 150) continue;
    let area = 0;
    for (let j = 0; j < ring.length; j++) {
      const p = ring[j],
        q = ring[(j + 1) % ring.length];
      area += p.x * q.y - p.y * q.x;
    }
    const metres = Math.abs(area) * 0.5 * ((scale * 69) / 128) ** 2;
    if (metres < 17) continue;
    // No measured storey count. Deliberately conservative height by floor area.
    row[0] = metres < 85 ? 3.3 : metres < 305 ? 6.6 : 9.9;
    const id =
      4 * u +
      Math.floor((a + c) / 1024) +
      ":" +
      (4 * v + Math.floor((b + d) / 1024));
    if (!cells.has(id)) cells.set(id, []);
    cells.get(id)!.push(row);
  }
  return cells;
}
export function supplement(redraw: () => void) {
  const tiles = new Map<string, Map<string, Rows>>(),
    pending = new Map<string, AbortController>();
  let desired = new Set<string>(),
    version = 0;
  const missing = new Set<string>();
  function update(x: number, z: number, on: boolean) {
    desired = new Set();
    if (on)
      for (let i = x - 1; i <= x + 1; i++)
        for (let j = z - 1; j <= z + 1; j++)
          desired.add(Math.floor(i / 4) + ":" + Math.floor(j / 4));
    for (const [k, c] of pending)
      if (!desired.has(k)) {
        c.abort();
        pending.delete(k);
      }
    if (!on) {
      tiles.clear();
      missing.clear();
      return;
    }
    for (const key of desired) {
      if (tiles.has(key) || pending.has(key) || pending.size >= 2) continue;
      const [u, v] = key.split(":").map(Number);
      const ctrl = new AbortController();
      pending.set(key, ctrl);
      const timer = setTimeout(() => ctrl.abort(), 8000);
      fetch(
        "https://cyberjapandata.gsi.go.jp/xyz/experimental_bvmap/15/" +
          (28032 + u) +
          "/" +
          (13888 + v) +
          ".pbf",
        { signal: ctrl.signal, referrerPolicy: "no-referrer" },
      )
        .then(async (r) => {
          if (!r.ok) throw Error("GSI " + r.status);
          const data = await r.arrayBuffer();
          if (pending.get(key) === ctrl)
            tiles.set(key, outlines(new Uint8Array(data), u, v));
        })
        .catch(() => {
          if (pending.get(key) === ctrl) {
            tiles.set(key, new Map());
            missing.add(key);
          }
        })
        .finally(() => {
          clearTimeout(timer);
          if (pending.get(key) !== ctrl) return;
          pending.delete(key);
          if (tiles.size > 9)
            for (const id of tiles.keys())
              if (!desired.has(id)) {
                tiles.delete(id);
                missing.delete(id);
                break;
              }
          version++;
          redraw();
        });
    }
  }
  return {
    update,
    get version() {
      return version;
    },
    get status() {
      return pending.size
        ? "読込中"
        : [...desired].some((k) => missing.has(k))
          ? "一部未取得"
          : "入";
    },
    rows: (u: number, v: number, id: string) =>
      tiles.get(u + ":" + v)?.get(id) ?? [],
  };
}
