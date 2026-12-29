// Inspect actual terrain triangles seaward of a road. The intersection
// with a directed OSM coastline is only a sampling line. It does not tell
// us the height of breakwaters, vegetation or other obstructions.
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { pathToFileURL } from "node:url";
import { inspectCourse } from "./geometry.mjs";
import { surfaceAt } from "./contact.mjs";
import { selected } from "./courses.mjs";
import { streetGrid } from "../../drive/verge.ts";
import { BRIDGE } from "../../drive/street-profile.ts";
import pages from "../../drive/wayside.json" with { type: "json" };

const cells = new Map();
const bucket = (x, z) => x * 65536 + z;
function insert(a, b, c, d) {
  for (
    let i = Math.floor(Math.min(a, c) / 80);
    i <= Math.floor(Math.max(a, c) / 80);
    i++
  )
    for (
      let j = Math.floor(Math.min(b, d) / 80);
      j <= Math.floor(Math.max(b, d) / 80);
      j++
    ) {
      const key = bucket(i, j);
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push([a, b, c - a, d - b]);
    }
}
function lines() {
  if (cells.size) return;
  for (const id of pages) {
    const rows = JSON.parse(
      gunzipSync(readFileSync("public/wayside/" + id + ".bin")),
    );
    for (const [k, ...coords] of rows) if (k === "coast") insert(...coords);
  }
}
function closest(x, z, nx, nz) {
  let t = Infinity;
  const back = [];
  for (let i = Math.floor(x / 80) - 3; i <= Math.floor(x / 80) + 3; i++)
    for (let j = Math.floor(z / 80) - 3; j <= Math.floor(z / 80) + 3; j++) {
      for (const [a, b, u, v] of cells.get(bucket(i, j)) ?? []) {
        const den = u * nz - v * nx;
        if (Math.abs(den) < 1e-6) continue;
        const s = ((x - a) * nz - (z - b) * nx) / den;
        if (s < 0 || s >= 1) continue;
        const d = (a + u * s - x) * nx + (b + v * s - z) * nz;
        if (d * den > 0 && Math.abs(d) < Math.abs(t)) t = d;
        else if (d * den < 0) back.push(d);
      }
    }
  return [
    t,
    Math.min(
      ...back
        .filter((d) => d * t > 0 && Math.abs(d) > Math.abs(t))
        .map(Math.abs),
    ),
  ];
}
const round = (x) => +x.toFixed(3);
export function transect(ctx, m) {
  lines();
  const { at, length, g, height } = ctx;
  const t = m / length,
    p = at(t);
  const v = at(Math.min(1, (m + 2) / length))
    .sub(at(Math.max(0, (m - 2) / length)))
    .normalize();
  const { deck, under, tags } = g.userData;
  const sample = Math.round((g.attributes.position.count / 2 - 1) * t);
  if (under[sample] || tags[sample] & BRIDGE) return;
  const nx = v.z,
    nz = -v.x;
  const [d, opposite] = closest(p.x * 69, p.z * 69, nx, nz);
  if (Math.abs(d) > 65 || Math.abs(d) < 11) return;
  const ground = new Map();
  function read(r) {
    const x = r * nx * Math.sign(d),
      z = r * nz * Math.sign(d);
    const left = Math.floor((p.x + x / 69) / 128) * 128,
      top = Math.floor((p.z + z / 69) / 128) * 128;
    const id = left + ":" + top;
    if (!ground.has(id)) {
      const grid = streetGrid(
        left,
        top,
        Math.round(p.x / 2) * 2,
        Math.round(p.z / 2) * 2,
        height,
        { at, length, t, deck },
      );
      ground.set(id, surfaceAt(grid, p.x, p.z, left, top, 209));
      grid.dispose();
    }
    return ground.get(id)(x, z);
  }
  const base = deck(t) * 69,
    section = [];
  let peak = -Infinity,
    angle = -Infinity;
  for (let r = 8; r < Math.abs(d) + 8; r++) {
    const h = read(r);
    if (!Number.isFinite(h)) throw Error("outside sample");
    section.push(round(h));
    peak = Math.max(peak, h - base);
    angle = Math.max(angle, (h - base - 1.5) / r);
  }
  const beyond = [];
  let ocean = -Infinity;
  for (
    let r = Math.ceil(Math.abs(d)) + 8;
    r < Math.min(204, opposite - 5);
    r += 4
  ) {
    const y = read(r);
    if (!Number.isFinite(y)) throw Error("outside sample");
    ocean = Math.max(ocean, (y - base - 1.5) / r);
    beyond.push(round(y));
  }
  const attr = g.attributes;
  const roadWidth = attr.roadWidth.getX(sample * 2);
  const lip =
    d > 0 ? attr.vergeM.getY(sample * 2) : attr.vergeM.getX(sample * 2);
  const edge = Math.min(8.4, roadWidth * 0.5 + lip);
  const atEdge = Math.max(0, edge - 0.12),
    atLane = Math.max(0, roadWidth * 0.5 - 0.2);

  // Keep the raw terrain distance too, even under a constructed slab.
  let supporting;
  const gap = (r) => {
    const u = r * nx * Math.sign(d),
      w = r * nz * Math.sign(d);
    const terrain = read(r);
    if (base - terrain <= 0.25) return round(base - terrain);
    const mesh = ctx.scene.getObjectByName("road-details");
    if (!mesh?.visible) return round(base - terrain);
    const pos = mesh.geometry.attributes.position;
    const scale = mesh.scale.y * 69;
    supporting ??= surfaceAt(
      mesh.geometry,
      p.x,
      p.z,
      mesh.position.x,
      mesh.position.z,
      10,
      scale,
    );
    const above = supporting(
      u,
      w,
      (i, j, k, x, y, z) =>
        (pos.getY(i) * x + pos.getY(j) * y + pos.getY(k) * z) * scale <=
        base + 0.003,
    );
    return round(base - Math.max(terrain, above ?? -Infinity));
  };
  return {
    m,
    margin: [
      round(edge),
      round(base - read(atLane)),
      round(base - read(atEdge)),
      gap(atLane),
      gap(atEdge),
    ],
    horizon: beyond.length ? round((Math.atan(ocean) * 180) / Math.PI) : null,
    beyond,
    d: round(d),
    y: round(base),
    peak: round(peak),
    angle: round((Math.atan(angle) * 180) / Math.PI),
    water: round(read(Math.abs(d) + 3)),
    // The host shader colours water even if the terrain is still
    // steep. Estimate rise/run across the first water-coloured cells.
    foreshore: [0.75, 1.75, 2.75, 3.75, 4.75, 5.75].map((r) =>
      round(read(Math.abs(d) + r)),
    ),
    section,
  };
}
export async function coastline(c, step = 25, first = 15, last = Infinity) {
  return inspectCourse({ ...c, metres: first }, async (ctx) => {
    const rows = [];
    for (let m = first; m < Math.min(last, ctx.length); m += step) {
      const a = ctx.at(m / ctx.length);
      lines();
      if (
        !cells.size ||
        ![...[-1, 0, 1]].some((i) =>
          [-1, 0, 1].some((j) =>
            cells.has(
              bucket(
                Math.floor((a.x * 69) / 80) + i,
                Math.floor((a.z * 69) / 80) + j,
              ),
            ),
          ),
        )
      )
        continue;
      await ctx.update(m / ctx.length);
      const r = transect(ctx, m);
      if (r) rows.push(r);
    }
    return { id: c.id, rows };
  });
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  for (const c of selected()) {
    const r = await coastline(
      c,
      +(process.env.STEP ?? 25),
      +(process.env.FIRST ?? 15),
      +(process.env.LAST ?? Infinity),
    );
    console.log(JSON.stringify(r));
  }
}
