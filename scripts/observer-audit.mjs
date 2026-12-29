// Run from the repository root with Node 24. Uses the bundled lane, school,
// building and network data only. This is a CPU check on sight lines, not FPS.
import { readFileSync as read, existsSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import assert from "node:assert/strict";
import { createServer } from "vite";
import { Scene, Vector3, Line3 } from "three";
import { Network } from "../foot.ts";
import { areaOf } from "../map-state.ts";
import { sightline } from "../drive/sightline.ts";
import { corridor } from "../drive/clearance.ts";
import { roadGeometry } from "../drive/roads/ribbon.ts";
import { bearings, cameraPath } from "../drive/journey-camera.ts";
import schools from "../schools.json" with { type: "json" };

// The browser textures have no effect on ribbon width. Feed the real
// junction code the same gzip bytes, without a public API or live server.
const vite = await createServer({
  configFile: false,
  appType: "custom",
  optimizeDeps: { noDiscovery: true },
  server: { watch: null, middlewareMode: true, hmr: false },
});
const { junctions } = await vite.ssrLoadModule("/drive/junctions.ts");
const { project } = await vite.ssrLoadModule("/terrain.ts");
const { assetsPending } = await vite.ssrLoadModule("/drive/drive-assets.ts");
const requests = new Set(),
  errors = [];
globalThis.Image = class {
  async decode() {}
};
globalThis.document = {
  createElement: () => ({ getContext: () => ({ fillRect() {} }) }),
};
globalThis.fetch = async (f) => {
  if (!/^\.\/lanes\/\d{4}-\d{4}\.bin$/.test(f)) throw new Error(f);
  requests.add(f);
  try {
    return new Response(read("public/" + f));
  } catch {
    errors.push(f);
    return new Response(null, { status: 404 });
  }
};
const street = junctions(
  new Scene(),
  () => 0,
  () => {},
);
async function enrich(at, length, g, t) {
  street.update(at, length, t, g);
  while (assetsPending()) await new Promise((f) => setImmediate(f));
  street.update(at, length, t, g);
}
const blocks = new Map();
function witnesses(centre) {
  const rows = [];
  for (
    let i = Math.floor((centre.x - 6) / 128);
    i <= Math.floor((centre.x + 6) / 128);
    i++
  )
    for (
      let j = Math.floor((centre.z - 6) / 128);
      j <= Math.floor((centre.z + 6) / 128);
      j++
    ) {
      const file = `public/blocks/${3504 + i}-${1736 + j}.bin`;
      if (!existsSync(file)) continue;
      if (!blocks.has(file)) {
        if (blocks.size >= 6) blocks.delete(blocks.keys().next().value);
        blocks.set(file, JSON.parse(gunzipSync(read(file))));
      }
      for (const row of blocks.get(file)) {
        const x = i * 128 + row[1] / 128 - centre.x,
          z = j * 128 + row[2] / 128 - centre.z;
        if (x * x + z * z <= 36) rows.push([row, i * 128, j * 128]);
      }
    }
  return rows;
}
// Second, independent check. Compare the true offset eye against the
// actual surviving polygons with Three's closest-point implementation.
function inspector(nearby, blocked, stats) {
  const grid = new Map();
  const key = (a, b) => a * 1048576 + b;
  for (let i = 0; i < nearby.length; i++) {
    if (blocked[i]) continue;
    const [row, u, v] = nearby[i];
    const lines = [];
    let x0 = Infinity,
      x1 = -Infinity,
      z0 = Infinity,
      z1 = -Infinity;
    const at = (i) =>
      new Vector3((u + row[i] / 128) * 69, 0, (v + row[i + 1] / 128) * 69);
    let a = at(row.length - 2);
    for (let j = 1; j < row.length; j += 2) {
      const b = at(j);
      // Adjacent points can quantize to the same grid position.
      if (!a.equals(b)) lines.push(new Line3(a, b));
      x0 = Math.min(x0, b.x);
      x1 = Math.max(x1, b.x);
      z0 = Math.min(z0, b.z);
      z1 = Math.max(z1, b.z);
      a = b;
    }
    for (let j = Math.floor((x0 - 2) / 12); j <= Math.floor((x1 + 2) / 12); j++)
      for (
        let k = Math.floor((z0 - 2) / 12);
        k <= Math.floor((z1 + 2) / 12);
        k++
      ) {
        const cell = key(j, k);
        if (!grid.has(cell)) grid.set(cell, []);
        grid.get(cell).push(lines);
      }
  }
  const p = new Vector3(),
    q = new Vector3();
  return (x, z) => {
    const wall = grid.get(key(Math.floor(x / 12), Math.floor(z / 12)));
    if (!wall) return;
    p.set(x, 0, z);
    for (const polygon of wall) {
      let inside = false;
      for (const line of polygon) {
        const a = line.start,
          b = line.end;
        if (
          a.z > z !== b.z > z &&
          x < a.x + ((b.x - a.x) * (z - a.z)) / (b.z - a.z)
        )
          inside = !inside;
        line.closestPointToPoint(p, true, q);
        stats.minGap = Math.min(stats.minGap, p.distanceTo(q));
      }
      stats.inside += +inside;
    }
  };
}
function approach(g, to, index) {
  // Fixed bearings independent of the success of the visibility tests.
  // Use the first connected approach. No road or camera through a courtyard.
  for (let j = 0; j < 20; j++) {
    const a = (index + j) * 2.399963229728653,
      d = j < 9 ? 232 : 137;
    const q = {
      lon: to.lon + (Math.cos(a) * d) / 100000,
      lat: to.lat + (Math.sin(a) * d) / 110800,
    };
    const r = g.route(q, { ...to, campus: true });
    if (r && r.length > 32 && r.length < 1650 && r.path.length > 1) return r;
  }
}
async function scan(trip, walk, stats, name) {
  const length = trip.length;
  const { at, lengths } = cameraPath(
    trip.path.map((p) => project(p.lon, p.lat)),
  );
  const g = roadGeometry(at, length, walk, () => 0);
  const fractions = Math.ceil(length / 325);
  const visible = sightline(at, length, walk, g, lengths);
  const old = corridor(at, length, walk ? 5.85 / 69 : undefined);

  for (let i = 0; i < fractions; i++)
    await enrich(at, length, g, (i + 0.5) / fractions);
  // The input can change after the original display, for example when
  // crossing the next block or loading a lane tile on a paused screen.
  const o = g.getAttribute("offsetM");
  const nearby = witnesses(at(0.5));
  let a = 0,
    b = 0,
    c = 0;
  const ms = performance.now();
  const hit = nearby.map(([row, u, v]) => visible(row, u, v));
  stats.initial.push(performance.now() - ms);
  const start = performance.now();
  // Mimic three identical lane refreshes to measure revalidation separately.
  for (let j = 0; j < 3; j++) {
    o.needsUpdate = true;
    visible.update();
    for (let i = 0; i < nearby.length; i++) {
      const [row, u, v] = nearby[i];
      if (visible(row, u, v) !== hit[i]) throw Error("unstable exclusion");
    }
  }
  stats.refresh.push((performance.now() - start) / 3);
  for (let i = 0; i < nearby.length; i++) {
    const [row, u, v] = nearby[i];
    const after = hit[i],
      before = old(row, u, v);
    if (before) a++;
    if (after) b++;
    if (before && !after) c++;
  }
  stats.tested += nearby.length;
  stats.old += a;
  stats.blocked += b;
  stats.restored += c;

  const inspect = inspector(nearby, hit, stats);
  const steps = Math.ceil(length / 0.125);
  const slider = { at, length };
  for (let i = 0; i <= steps; i++) {
    const t = i / steps,
      p = at(t);
    const { lane } = bearings(slider, t, !walk, walk ? 4.8 : 30, 0);
    const j = t * (o.count / 2 - 1),
      s =
        o.getX(Math.floor(j) * 2) * (1 - (j % 1)) +
        o.getX(Math.ceil(j) * 2) * (j % 1);
    const offset = s + (walk ? 0.03312 * Math.sin(t * length * 4.25) : 0);
    inspect(p.x * 69 + offset * lane.z, p.z * 69 - offset * lane.x);
    // Sensor, near plane and the far edge of a 79 cm projecting gallery
    // during a vertical lift. Probe both sides; this is not collision
    // detection against a cadastral or personally surveyed data set.
    for (const side of [
      offset,
      offset - 0.18,
      offset + 0.18,
      offset - 0.98,
      offset + 0.98,
    ]) {
      const x = (p.x + (side * lane.z) / 69) * 128,
        z = (p.z - (side * lane.x) / 69) * 128;
      const wall = [
        7,
        x - 0.005,
        z - 0.005,
        x + 0.005,
        z - 0.005,
        x + 0.005,
        z + 0.005,
        x - 0.005,
        z + 0.005,
      ];
      if (!visible(wall, 0, 0)) {
        if (stats.failures < 5)
          console.error({ name, walk, t, x, z, offset, side });
        stats.failures++;
      }
      stats.probes++;
    }
  }
  g.dispose();
  stats.length += length;
  stats.routes++;
}
try {
  for (const mode of ["walk", "car"]) {
    const stats = {
      mode,
      routes: 0,
      length: 0,
      probes: 0,
      minGap: 2,
      inside: 0,
      failures: 0,
      tested: 0,
      old: 0,
      blocked: 0,
      restored: 0,
      initial: [],
      refresh: [],
    };
    for (let area = 0; area < 4; area++) {
      const g = new Network(
        Uint8Array.from(gunzipSync(read(`public/${mode}-${area}.bin`))).buffer,
        mode,
      );
      for (const [i, p] of schools.entries()) {
        if (areaOf(p) !== area) continue;
        const r = approach(g, p, i);
        assert.ok(r, mode + " " + p.name);
        await scan(r, mode === "walk", stats, p.name);
      }
    }
    stats.length = Math.round(stats.length);
    for (const key of ["initial", "refresh"]) {
      const samples = stats[key].sort((a, b) => a - b);
      stats[key] = [0.5, 0.95, 1].map((q) =>
        Number(samples[Math.ceil(q * samples.length) - 1].toFixed(2)),
      );
    }
    console.log(JSON.stringify(stats));
    assert.equal(stats.routes, schools.length);
    assert.equal(stats.inside, 0);
    assert.ok(stats.minGap > 1.06);
    assert.equal(stats.failures, 0);
  }
  assert.deepEqual(errors, []);
  console.log(requests.size, "distinct lane tiles");
} finally {
  street.dispose();
  await vite.close();
}
