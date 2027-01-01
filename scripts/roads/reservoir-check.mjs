// Surface heights on and beside Matakina bridge. The OSM outline
// and WorldCover are selectors and guards, not independent height truth.
// Run: node scripts/roads/reservoir-check.mjs [--sweep]
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import assert from "node:assert/strict";
import { inspectCourse } from "./geometry.mjs";
import { surfaceAt } from "./contact.mjs";
import { approachRoutes } from "./approach-routes.mjs";
import { streetGrid } from "../../drive/verge.ts";

const page = (name) =>
  gunzipSync(readFileSync("public/" + name + "/3504-1733.bin"));
const ring = JSON.parse(page("map")).data.water[14];
const land = page("land");
const ox = 10700 / 128,
  oz = -34997 / 128,
  n = Math.hypot(325, 214),
  dx = -325 / n,
  dz = -214 / n;
const course = approachRoutes().find((c) => c.id === "approach-takuji");
const marks = process.argv.includes("--sweep")
  ? [0, 55, 83, 211, 258, 403, 435, 483, 520, 600, 609, 667, 900]
  : [83, 483, 609];
function inside(x, z) {
  let water = false;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const a = ring[i + 1],
      b = ring[j + 1];
    if (
      a > z !== b > z &&
      x < ring[i] + ((z - a) * (ring[j] - ring[i])) / (b - a)
    )
      water = !water;
  }
  return water;
}
const pixels = [];
for (let s = -66; s <= 276; s++)
  for (let t = -176; t <= 176; t++) {
    const x = s * dx + t * dz,
      z = s * dz - t * dx;
    const u = ox + x / 69,
      v = 384 + oz + z / 69;
    const code = land[1024 * Math.floor(v * 8) + Math.floor(u * 8)];
    const wet = inside(u * 32, v * 32);
    pixels.push({
      x,
      z,
      wet,
      code,
      selected:
        wet &&
        code === 80 &&
        s >= 0 &&
        s <= 209 &&
        Math.abs(t) >= 10 &&
        Math.abs(t) <= 145,
    });
  }
const count = pixels.filter((p) => p.selected).length;
assert.equal(count, 49224);
function values(a) {
  const heights = [];
  let flat = 0,
    above = 0,
    steep = 0;
  for (let i = 0; i < a.length; i++) {
    if (!pixels[i].selected) continue;
    heights.push(a[i]);
    if (Math.abs(a[i] - 65) < 0.01) flat++;
    if (a[i] > 67) above++;
    if (Math.hypot(a[i + 1] - a[i - 1], a[i + 353] - a[i - 353]) > 0.4) steep++;
  }
  heights.sort((a, b) => a - b);
  return {
    median: +((heights[count / 2] + heights[count / 2 - 1]) / 2).toFixed(2),
    peak: +heights.at(-1).toFixed(2),
    flat,
    above,
    steep,
  };
}
async function probe(sharedHeight, enabled) {
  const rows = [];
  await inspectCourse(
    { ...course, metres: marks[0] },
    async ({ at, height, length, update, g, requests }) => {
      for (const m of marks) {
        const t = m / length;
        await update(t);
        const p = at(t),
          cx = 2 * Math.round(p.x / 2),
          cz = 2 * Math.round(p.z / 2);
        const grid = streetGrid(0, -384, cx, cz, height, {
          at,
          t,
          deck: g.userData.deck,
          length,
        });
        const read = surfaceAt(grid, ox, oz, 0, -384, 420);
        const heights = Float32Array.from(pixels, (q) => read(q.x, q.z));
        assert.ok(heights.every(Number.isFinite));
        assert.equal(grid.hasAttribute("lakeBank"), enabled);
        rows.push({
          m,
          cx,
          cz,
          heights,
          vertices: grid.attributes.position.count,
        });
        grid.dispose();
      }
      assert.equal(
        requests.filter((path) => path.startsWith("roads/l1/")).length,
        1,
      );
    },
    {
      sharedHeight,
      hillside: true,
      portalPairs: true,
      offline: enabled ? [] : ["roads/l1/"],
    },
  );
  return rows;
}
function motion(a, b) {
  const distance = (r, q) =>
    Math.hypot(q.x + (ox - r.cx) * 69, q.z + (oz - r.cz) * 69);
  let n = 0,
    jumps = 0,
    max = 0;
  for (let i = 0; i < pixels.length; i++) {
    const q = pixels[i];
    if (!q.selected || Math.min(distance(a, q), distance(b, q)) >= 335)
      continue;
    const d = Math.abs(a.heights[i] - b.heights[i]);
    n++;
    if (d > 0.5) jumps++;
    max = Math.max(max, d);
  }
  return { from: a.m, to: b.m, n, jumps, max: +max.toFixed(3) };
}
for (const sharedHeight of [false, true]) {
  const baseline = await probe(sharedHeight, false),
    trial = await probe(sharedHeight, true);
  for (let i = 0; i < trial.length; i++) {
    const { m, cx, cz, heights, vertices } = trial[i];
    const before = values(baseline[i].heights),
      after = values(heights);
    let changed = 0,
      protectedChanges = 0;
    for (let k = 0; k < heights.length; k++) {
      if (Math.abs(heights[k] - baseline[i].heights[k]) <= 0.001) continue;
      changed++;
      const { wet, code } = pixels[k];
      if (!wet || (code !== 80 && code !== 50)) protectedChanges++;
    }
    console.log(
      JSON.stringify({
        sharedHeight,
        m,
        count,
        vertices,
        changed,
        protectedChanges,
        before,
        after,
      }),
    );
    assert.equal(protectedChanges, 0);
    if (m <= 609) {
      assert.ok(after.flat > before.flat && after.steep < before.steep);
      assert.equal(after.median, 65);
    }
    if (i && (cx !== trial[i - 1].cx || cz !== trial[i - 1].cz))
      console.log(
        JSON.stringify({
          sharedHeight,
          original: motion(baseline[i - 1], baseline[i]),
          updated: motion(trial[i - 1], trial[i]),
        }),
      );
  }
}
