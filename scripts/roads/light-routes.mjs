import { readFileSync, readdirSync } from "node:fs";
import { gunzipSync } from "node:zlib";
export function mappedLamps() {
  const lamps = [];
  for (const file of readdirSync("public/wayside")
    .filter((f) => f.endsWith(".bin"))
    .sort()) {
    const rows = JSON.parse(gunzipSync(readFileSync("public/wayside/" + file)));
    rows.forEach(([kind, x, z], i) => {
      if (kind === "light")
        lamps.push({ id: file.slice(0, -4) + "/" + i, x, z });
    });
  }

  return lamps;
}
// Deterministic public endpoints on different lamp-lined streets.
// Lamp coordinates only choose the nearest public walk-network nodes.
export function lightRoutes(plan, coord) {
  const lamps = mappedLamps();
  const groups = new Map();
  for (const p of lamps) {
    const tile = p.id.split("/")[0];
    const n = groups.get(tile) || [];
    n.push(p);
    groups.set(tile, n);
  }
  const out = [];
  for (const [key, points] of groups) {
    if (points.length < 8) continue;
    const area = key.startsWith("34") ? 1 : 0;
    let seed = 1371728;
    const draw = () =>
      points[
        (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) % points.length
      ];
    const used = [];
    for (
      let i = 0;
      i < 800 && used.length < (points.length > 500 ? 8 : 2);
      i++
    ) {
      const a = draw(),
        b = draw(),
        r = Math.hypot(a.x - b.x, a.z - b.z);
      if (
        r < 260 ||
        r > 1700 ||
        used.some((p) => Math.hypot(p.x - a.x, p.z - a.z) < 300)
      )
        continue;
      const pin = (p) => ({
        ...coord({ x: p.x / 69, z: p.z / 69 }),
        name: "街灯付近",
      });
      const t = {
        from: pin(a),
        to: pin(b),
        id: "waylight-" + key + "-" + used.length,
        area,
        mode: "walk",
        region: area ? "久米島" : "沖縄本島",
        holdout: false,
        metres: 2,
      };
      let path;
      try {
        path = plan(t).route;
      } catch {
        continue;
      }
      if (path.length > r * 1.9 || path.length < r * 0.85) continue;
      used.push(a);
      out.push(t, {
        ...t,
        id: t.id + "-rev",
        from: t.to,
        to: t.from,
        reverse: true,
      });
    }
  }
  return out;
}
