// Probe the actual meshes, CPU terrain cut and lateral trace used by tour.ts.
// Requires ImageMagick for the 8 bit grayscale height field (read-only).
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { MathUtils } from "three";
import { gunzipSync } from "node:zlib";
import { withEarthwork } from "../../drive/roads/earthwork-field.ts";
import {
  decodeEarthwork,
  earthworkTiles,
} from "../../drive/roads/earthwork.ts";
import earthIndex from "../../drive/roads/earthwork-index.json" with { type: "json" };
import { pathToFileURL } from "node:url";
import { houseModel } from "./house-model.mjs";
import { runModel, winding } from "./model.mjs";
import { surfaceAt } from "./contact.mjs";
import { plan, selected, station, pathAt } from "./courses.mjs";
import { groundRows } from "../../drive/roads/ground.ts";
import { reliefPlan, withRelief } from "../../drive/roads/shared-height.ts";
import { BRIDGE } from "../../drive/street-profile.ts";
import { streetGrid } from "../../drive/verge.ts";
import tiles from "../../tiles.json" with { type: "json" };

const utilities = JSON.parse(readFileSync("public/power.json"));
const memo = new Map();
export function terrain(area) {
  if (memo.has(area)) return memo.get(area);
  const file = "public/" + area + ".png";
  const data = readFileSync(file);
  const a = data.readUInt32BE(16),
    b = data.readUInt32BE(20);
  const pixels = execFileSync("magick", [file, "-depth", "8", "gray:-"]);
  if (pixels.length !== a * b) throw Error("Height field size");
  const [x, y, w, h] = tiles[area];
  const mult =
    (Math.cosh((1 - (y + h / 512) / 1024) * Math.PI) * 524288) / 40075017;
  const heights = Float32Array.from(pixels, (n) => (n / 11) ** 2 * mult);
  const sample = (wx, wz) => {
    const u = ((wx - (x - 1752) * 256) / w) * (a - 1),
      v = ((wz - (y - 868) * 256) / h) * (b - 1);
    if (u < 0 || v < 0 || u >= a - 1 || v >= b - 1) return 0;
    const i = Math.floor(u),
      j = Math.floor(v);
    const row = (k) => MathUtils.lerp(heights[k], heights[k + 1], u - i);
    return MathUtils.lerp(row(j * a + i), row(j * a + i + a), v - j);
  };
  memo.set(area, sample);
  return sample;
}

// Read the optional host adapter's pages offline for a controlled
// comparison. Tests of the default road build use the original field.
const enhanced = new Map();
export function fittedTerrain(area, grades = true) {
  const key = 2 * area + Number(grades);
  if (!enhanced.has(key)) {
    const base = terrain(area);
    const fields = Object.entries(earthIndex)
      .filter(([, s]) => s.area === area)
      .map(([id]) => {
        const sample = decodeEarthwork(
          id,
          JSON.parse(
            gunzipSync(readFileSync("public/roads/f1/" + id + ".bin")),
          ),
        );
        if (!sample) throw Error("invalid earthwork: " + id);
        return grades ? sample : (x, z) => sample(x, z);
      });
    enhanced.set(key, withEarthwork(base, fields));
  }
  return enhanced.get(key);
}

export function sharedTerrain(area, path, preload = [], options = {}) {
  if (earthworkTiles(area, path).length) return fittedTerrain(area);
  const base = terrain(area);
  const plan = reliefPlan(area, path);
  if (!plan) return base;
  const rows = new Map(
    plan.ids.map((id) => {
      preload.push("roads/h1/" + id + ".bin");
      const page = groundRows(
        id,
        JSON.parse(gunzipSync(readFileSync("public/roads/h1/" + id + ".bin"))),
      );
      if (!page) throw Error("Invalid ground tile: " + id);
      return [id, page];
    }),
  );
  return withRelief(base, rows, plan.cover, path, options);
}

export function inspectCourse(c, inspect, extra = {}) {
  const { route } = plan(c),
    { length } = route;
  const { at, size, points } = pathAt(route),
    t = station(c, route).seek / 10000;
  const preload = [];
  const height =
    extra.height ??
    (extra.sharedHeight || process.env.SHARED_HEIGHT === "1"
      ? sharedTerrain(c.area, points, preload, {
          hillside: extra.hillside ?? process.env.HILLSIDE === "1",
          portalPairs: extra.portalPairs ?? process.env.PORTAL_PAIRS === "1",
        })
      : process.env.EARTHWORK === "1"
        ? fittedTerrain(c.area)
        : terrain(c.area));
  return runModel({
    withRibbon: true,
    at,
    length,
    walking: c.mode === "walk",
    t,
    height,
    utilities,
    houseWalls: process.env.NO_FACADES
      ? undefined
      : houseModel(at, length, c.mode === "walk", t),
    inspect: (o) => inspect({ ...o, route, height, t, size, c, preload }),
    ...extra,
  });
}
export function ribbonFilter(g, measure) {
  const { uv } = g.attributes;
  return function visible(a, b, c, u, v, w) {
    const lerp = (attr, get = "getX") =>
      attr[get](a) * u + attr[get](b) * v + attr[get](c) * w;
    let width = lerp(g.attributes.roadWidth),
      stationShift = 0;
    const gradient = g.attributes.stationChange;
    let dx = (lerp(uv) - 0.5) * 16.8;
    const { crossAxis: axis, sweepChange: d } = g.attributes;
    if (axis && d) {
      // Recover local metres from the same bilinear cell the fragment
      // sees. Linear interpolation alone can miss a narrow inside verge.
      const f = (k) => (uv.getX(k) - 0.5) * 16.8;
      const mix = (key) =>
        axis[key](a) * f(a) * u +
        axis[key](b) * f(b) * v +
        axis[key](c) * f(c) * w;
      const px = mix("getX"),
        pz = mix("getY");
      let nx = lerp(axis),
        nz = lerp(axis, "getY");
      const x = d.getX(c),
        z = d.getY(c),
        sx = d.getZ(c),
        sz = d.getW(c);
      const A = z * sx - x * sz,
        B = px * sz - pz * sx - x * nz + z * nx,
        C = px * nz - pz * nx;
      const s = MathUtils.clamp(
        (-2 * C) /
          Math.max(0.001, B + Math.sqrt(Math.max(0, B * B - 4 * A * C))),
        -2,
        2,
      );
      stationShift = s;
      if (gradient) width += s * gradient.getY(c);
      nx += s * sx;
      nz += s * sz;
      dx =
        ((px - s * x) * nx + (pz - s * z) * nz) /
        Math.max(0.001, nx * nx + nz * nz);
    }
    const flag = (i) => {
      const value = g.attributes.streetInfo.getZ(i);
      return value === 2 ? -1 : value;
    };
    const why = flag(a) * u + flag(b) * v + flag(c) * w;
    const narrow = why > 0.5 || lerp(g.attributes.streetInfo, "getW") > 0.5;
    const lip = g.attributes.vergeM
      ? lerp(g.attributes.vergeM, dx < 0 ? "getX" : "getY") +
        (gradient
          ? stationShift * (dx < 0 ? gradient.getZ(c) : gradient.getW(c))
          : 0)
      : width < 2.6
        ? 0.16
        : narrow
          ? g.userData.walk
            ? 1.29
            : 0.64
          : width < 4.5 && !g.userData.walk && why > -0.5
            ? 0.45
            : 1.95;
    if (process.env.TRACE && Math.abs(dx) > width / 2 + lip - 0.05)
      console.error("edge", dx.toFixed(3), (width / 2 + lip).toFixed(3));
    const hit = Math.abs(dx) <= width / 2 + lip;
    if (hit && measure)
      measure(c, dx, lerp(uv, "getY") + stationShift, width, lip);
    return hit;
  };
}

export function audit({
  c,
  g,
  at,
  length,
  height,
  t,
  size,
  scene,
  requests,
  roads,
}) {
  const { position: p, roadWidth: w, offsetM: offset, junction } = g.attributes;
  const count = p.count / 2 - 1,
    mid = t * length;
  const first = Math.max(0, Math.floor(((mid - 90) / length) * count));
  const last = Math.min(count, Math.ceil(((mid + 90) / length) * count));
  const origin = at(t);
  const { deck } = g.userData;
  const road = surfaceAt(g, origin.x, origin.z);
  const details = scene.getObjectByName("road-details");
  const support = details?.visible
    ? surfaceAt(
        details.geometry,
        origin.x,
        origin.z,
        details.position.x,
        details.position.z,
        140,
        69 * details.scale.x,
      )
    : undefined;
  const surfaces = new Map();
  const branch = scene.children.find((o) => o.geometry?.attributes.carriage);
  const results = {
    id: c.id,
    triangles: winding(g, first, last),
    route: winding(g),
    maxWidthStep: 0,
    maxOffsetStep: 0,
    minSpan: Infinity,
    openings: [[], []],
    controls: [...roads.controls],
    points: 0,
    offMesh: 0,
    deckMismatch: 0,
    maxCameraGap: 0,
    buried: 0,
    deepCut: 0,
    bridgeGap: 0,
    approachGap: 0,
    otherGap: 0,
    supported: 0,
    unsupported: 0,
    gradeMax: 0,
    maxDepth: 0,
    approach: 0,
    jump: 0,
    maxJump: 0,
    requests: requests.length,
  };
  function ground(x, z) {
    const a = Math.floor((origin.x + x / 69) / 128) * 128,
      b = Math.floor((origin.z + z / 69) / 128) * 128;
    const id = a + ":" + b;
    if (!surfaces.has(id)) {
      const grid = streetGrid(
        a,
        b,
        Math.round(origin.x / 2) * 2,
        Math.round(origin.z / 2) * 2,
        height,
        { at, length, t, deck },
      );
      surfaces.set(id, surfaceAt(grid, origin.x, origin.z, a, b));
      grid.dispose();
    }
    return surfaces.get(id)(x, z);
  }
  const visible = ribbonFilter(g);
  const lane = branch && surfaceAt(branch.geometry, origin.x, origin.z);
  for (let i = first; i <= last; i++) {
    const m = (i * length) / count,
      j = i * 2;
    const d =
      Math.hypot(p.getX(j + 1) - p.getX(j), p.getZ(j + 1) - p.getZ(j)) * 69;
    results.minSpan = Math.min(results.minSpan, d);
    if (i > first) {
      results.maxOffsetStep = Math.max(
        results.maxOffsetStep,
        Math.abs(offset.getX(j) - offset.getX(j - 2)),
      );
      results.maxWidthStep = Math.max(
        results.maxWidthStep,
        Math.abs(w.getX(j) - w.getX(j - 2)),
      );
      results.gradeMax = Math.max(
        results.gradeMax,
        (Math.abs(p.getY(j) - p.getY(j - 2)) * 69 * count) / length,
      );
    }
    for (let side = 0; side < 2; side++) {
      const value = side ? junction.getY(j) : junction.getX(j);
      if (value <= 0.5) continue;
      const prev = results.openings[side].at(-1);
      if (prev && m - prev[1] < 1.6) prev[1] = m;
      else results.openings[side].push([m, m]);
      const factor = ((side ? 1 : -1) * w.getX(j)) / 2 / d;
      const x =
        ((p.getX(j + 1) + p.getX(j)) / 2 -
          origin.x +
          (p.getX(j + 1) - p.getX(j)) * factor) *
        69;
      const z =
        ((p.getZ(j + 1) + p.getZ(j)) / 2 -
          origin.z +
          (p.getZ(j + 1) - p.getZ(j)) * factor) *
        69;
      const y = lane?.(x, z);
      if (y !== undefined) {
        const diff = Math.abs(y - p.getY(j) * 69);
        results.approach++;
        if (diff > 0.12) results.jump++;
        results.maxJump = Math.max(results.maxJump, diff);
      }
    }
  }
  // Interpolate between sections too. A high local slope can produce an
  // error at the actual player even if both vertices agree with the deck.
  // Keep the 0.5 m bins centred: Float32 roundoff at the exact open end
  // is not a hole. Check endpoints themselves in the contract tests.
  for (
    let m = (first * length) / count + 0.25;
    m <= (last * length) / count;
    m += 0.5
  ) {
    const t = m / length,
      index = t * count;
    const delta = 0.095 / size;
    const dir = at(t + delta)
      .sub(at(t - delta * 0.55))
      .normalize();
    const r = at(t).sub(origin).multiplyScalar(69);
    const off = MathUtils.lerp(
      offset.getX(2 * Math.floor(index)),
      offset.getX(2 * Math.ceil(index)),
      index % 1,
    );
    const x = r.x + dir.z * off,
      z = r.z - dir.x * off;
    const surface = road(x, z, visible),
      y = deck(t) * 69;
    results.points++;
    if (surface === undefined) {
      if (process.env.TRACE)
        console.error(
          c.id,
          m,
          "off",
          x,
          z,
          off,
          road(x, z),
          w.getX(2 * Math.round(index)),
        );
      results.offMesh++;
    } else {
      const diff = Math.abs(surface - y);
      if (diff > 0.12) results.deckMismatch++;
      results.maxCameraGap = Math.max(results.maxCameraGap, diff);
    }
    const level = ground(x, z);
    if (level === undefined) throw Error("No terrain " + m);
    const depth = (surface ?? y) - level;
    if (depth < -0.01) results.buried++;
    if (depth > 0.6) {
      results.deepCut++;
      const span = !!(g.userData.tags?.[Math.round(index)] & BRIDGE);
      const ramp =
        g.userData.graded && y - g.userData.initialDeck(t) * 69 > 0.12;
      results[span ? "bridgeGap" : ramp ? "approachGap" : "otherGap"]++;
      // The field below an elevated deck is expected to be far away.
      // Cast a second ray against the real slab/embankment triangles.
      const footing = support?.(x, z);
      const gap = (surface ?? y) - footing;
      if (gap >= -0.035 && gap <= 0.23) results.supported++;
      else results.unsupported++;
    }
    results.maxDepth = Math.max(results.maxDepth, depth);
  }
  return results;
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  for (const c of selected()) {
    console.log(
      JSON.stringify(await inspectCourse(c, audit), (_, v) =>
        typeof v === "number" ? +v.toFixed(4) : v,
      ),
    );
  }
}
