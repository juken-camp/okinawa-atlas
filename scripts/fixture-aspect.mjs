// Reproducible scenery hint only. Read the committed OSM graphs without
// touching vertices, routing weights, link flags or street geometry.
// stdin/out: the rows used by amenities.py. Slot 5 is always the original
// bearing. Slot 6 is a *separate* inferred frontage, or -1 when unknown.
import { gunzipSync } from "node:zlib";
import { readFileSync } from "node:fs";
import { areaOf } from "../map-state.ts";
import { Network, structure, steps } from "../foot.ts";

const rows = JSON.parse(readFileSync(0, "utf8"));
const points = rows
  .filter((r) => ["自販機", "ポスト", "ベンチ"].includes(r[0]))
  .map((row) => {
    row[6] = -1;
    const [, lon, lat] = row;
    return { row, lon, lat, area: areaOf({ lon, lat }), cost: Infinity };
  });
const byCell = (x, y) => Math.floor(x * 1000) * 100000 + Math.floor(y * 1000);

for (let region = 0; region < 4; region++) {
  const cells = new Map();
  for (const p of points) {
    if (p.area !== region || p.row[5] >= 0) continue;
    const key = byCell(p.lon, p.lat);
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push(p);
  }
  if (!cells.size) continue;
  for (const mode of ["walk", "car"]) {
    const bytes = gunzipSync(readFileSync(`public/${mode}-${region}.bin`));
    const net = new Network(
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
      mode,
    );
    for (let a = 0; a < net.n; a++) {
      const A = net.coord(a);
      for (let i = net.offsets[a]; i < net.offsets[a + 1]; i++) {
        const b = net.edges[i];
        if (
          mode === "walk" &&
          (a > b || net.attributes[i] & (structure | steps))
        )
          continue;
        const B = net.coord(b);
        const x1 = Math.floor((Math.min(A.lon, B.lon) - 0.00021) * 1000);
        const x2 = Math.floor((Math.max(A.lon, B.lon) + 0.00021) * 1000);
        const y1 = Math.floor((Math.min(A.lat, B.lat) - 0.00021) * 1000);
        const y2 = Math.floor((Math.max(A.lat, B.lat) + 0.00021) * 1000);
        for (let ix = x1; ix <= x2; ix++)
          for (let iy = y1; iy <= y2; iy++) {
            const list = cells.get(ix * 100000 + iy);
            if (!list) continue;
            for (const p of list) {
              const sx = 111320 * Math.cos((p.lat * Math.PI) / 180);
              const ax = (A.lon - p.lon) * sx,
                ay = (A.lat - p.lat) * 111320;
              const dx = (B.lon - A.lon) * sx,
                dy = (B.lat - A.lat) * 111320;
              const len = dx * dx + dy * dy;
              if (len < 0.25) continue;
              const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len));
              const x = ax + t * dx,
                y = ay + t * dy;
              const distance = Math.hypot(x, y);
              if (distance < 0.65 || distance > 18) continue;
              // A narrow path has a poor perpendicular when the marker
              // lies directly on it. Prefer an adjacent street in that case.
              const cost =
                distance +
                (distance < 1.2 ? 3 : 0) +
                (t === 0 || t === 1 ? 1.2 : 0) +
                (mode === "walk" && p.row[0] !== "ベンチ" ? 3.5 : 0);
              if (cost >= p.cost) continue;
              p.cost = cost;
              p.row[6] =
                (360 + Math.round((Math.atan2(x, y) * 180) / Math.PI)) % 360;
            }
          }
      }
    }
  }
}
process.stdout.write(JSON.stringify(rows));
