// node scripts/roads/span-walk-audit.mjs [--partial|--joints|--short] [name]  (Node 24, offline)
// OpenStreetMap contributors. Public walking graph endpoints in the
// development set. Include the bridge, the continuing footway and the
// observed trip from the approach roads. No lane-end route shortcuts.
import { readFileSync, readdirSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { inspectCourse, ribbonFilter } from "./geometry.mjs";
import { surfaceAt } from "./contact.mjs";
import { levelAt } from "../../drive/roads/spans.ts";
import { BRIDGE } from "../../drive/street-profile.ts";
import links from "../../drive/roads/span-footways.json" with { type: "json" };

import { coord, plan, pathAt } from "./courses.mjs";
import { bridgeWalks } from "./bridge-walks.mjs";

const spans = new Map();
for (const name of readdirSync("public/roads/b2")) {
  const page = JSON.parse(gunzipSync(readFileSync("public/roads/b2/" + name)));
  for (const s of page[3]) spans.set(s.way, s);
}

// Independent projection onto the registered roadway, with unclamped
// end stations to avoid credit for a route on the landward approach.
function frame(q, span) {
  const x = q.x * 128,
    z = q.z * 128,
    line = span.line;
  let out,
    low = Infinity;
  for (let j = 1; j < line.length; j++) {
    const [a, b, start] = line[j - 1],
      [u, v, end] = line[j];
    const dx = u - a,
      dz = v - b,
      size = Math.hypot(dx, dz);
    const t = ((x - a) * dx + (z - b) * dz) / (size * size);
    const k = Math.max(0, Math.min(1, t));
    const gap = Math.hypot(x - a - k * dx, z - b - k * dz);
    if (gap > low) continue;
    low = gap;
    const f = (t < 0 && j === 1) || (t > 1 && j + 1 === line.length) ? t : k;
    const r = (((x - a) * dz - (z - b) * dx) * 69) / (size * 128);
    out = { m: start + f * (end - start), r, nx: dz / size, nz: -dx / size };
  }
  return out;
}
function distance(w, x, z) {
  let best = Infinity;
  for (let i = 0; i < w.length; i += 4) {
    const a = w[i],
      b = w[i + 1],
      u = w[i + 2] - a,
      v = w[i + 3] - b;
    const t = Math.max(
      0,
      Math.min(1, ((x - a) * u + (z - b) * v) / (u * u + v * v || 1)),
    );
    best = Math.min(best, (x - a - u * t) ** 2 + (z - b - v * t) ** 2);
  }
  return Math.sqrt(best);
}

export async function checkSpanWalk(c, sharedHeight) {
  const span = spans.get(links.find((w) => w.way === c.way).road);
  const [width, l, r, L, R] = span.section,
    end = span.line.at(-1)[2],
    side = L ? 1 : -1;
  const inner = width / 2 + (L ? l : r),
    outer = inner + L + R;
  const result = {
    id: c.id,
    sharedHeight,
    count: 0,
    tagged: 0,
    free: Infinity,
    problems: {},
  };
  const bad = (name, u) => {
    const k = (result.problems[name] ??= { first: u, count: 0 });
    k.count++;
  };
  await inspectCourse(
    c,
    async ({ at, g, scene, update, length, size }) => {
      const { position, offsetM, roadWidth, vergeM } = g.attributes;
      const visible = ribbonFilter(g);
      for (let start = 0; start < length; start += 194) {
        const stop = Math.min(length, start + 194),
          t = ((start + stop) * 0.5) / length;
        await update(t);
        const p = at(t),
          detail = scene.getObjectByName("road-details");
        const w = (detail?.userData.walkWalls ?? []).map(
          (v, i) => (v - (i % 2 ? p.z : p.x)) * 69,
        );
        const surface = (o) =>
          o?.visible
            ? surfaceAt(
                o.geometry,
                p.x,
                p.z,
                o.position.x,
                o.position.z,
                126,
                69 * o.scale.x,
              )
            : () => undefined;
        const top = surface(detail),
          steel = surface(scene.getObjectByName("road-steel"));
        const branch = surface(
          scene.children.find((o) => o.geometry?.attributes?.carriage),
        );
        const guide = surfaceAt(g, p.x, p.z, 0, 0, 126);
        for (let u = start + 0.125; u < stop; u += 0.25) {
          const t = u / length,
            q = at(t),
            j = t * (position.count / 2 - 1);
          const { m, r, nx, nz } = frame(q, span);
          if (
            m < 0.05 ||
            m > end - 0.05 ||
            r * side < inner - 0.4 ||
            r * side > outer + 0.4
          )
            continue;
          result.count++;
          if (g.userData.tags[Math.round(j)] & BRIDGE) result.tagged++;
          const read = (a, key = "getX") => {
            const k = Math.floor(j),
              s = j - k;
            return a[key](2 * k) * (1 - s) + a[key](2 * Math.ceil(j)) * s;
          };
          const dir = at(t + 0.095 / size)
            .sub(at(t - (0.095 * 0.55) / size))
            .normalize();
          const x = (q.x - p.x) * 69,
            z = (q.z - p.z) * 69,
            a = x - r * nx,
            b = z - r * nz;
          const off = read(offsetM),
            px = x + off * dir.z,
            pz = z - off * dir.x;
          const along = dir.z * nx - dir.x * nz,
            place = (r + off * along) * side;
          const left = read(roadWidth) * 0.5 + read(vergeM, "getY");
          const right = read(roadWidth) * 0.5 + read(vergeM);
          const edge = r * side + (along * side > 0 ? left : right);
          const curb = r * side - (along * side > 0 ? right : left);
          const wall = (d) => distance(w, a + nx * side * d, b + nz * side * d);
          const free = distance(w, px, pz);
          result.free = Math.min(result.free, free);
          const y = levelAt(span, m),
            centre = branch(a, b),
            base = top(px, pz);
          const rail = top(
            a + nx * side * (outer + 0.03),
            b + nz * side * (outer + 0.03),
          );
          if (free < 0.485) bad("hit", u);
          if (wall(outer - 0.035) > 0.08) bad("walls", u);
          if (wall(inner - 0.1) < 0.5) bad("side", u);
          if (rail == null || rail - y < 0.96) bad("rail", u);
          if (outer - place < 0.52 || place - inner < 0.4) bad("clearance", u);
          if (edge > outer + 0.04 || curb < inner - 0.04) bad("outside", u);
          if (centre == null || Math.abs(centre - y) > 0.18) bad("crossing", u);
          if (base == null || Math.abs(base - y) > 0.2) bad("unsupported", u);
          if (guide(px, pz, visible) - base > 0.048) bad("exposed", u);
          for (const h of [-0.26, 0, 0.26]) {
            const X = px + dir.z * h,
              Z = pz - dir.x * h;
            const Y = guide(X, Z, visible),
              D = top(X, Z),
              S = steel(X, Z),
              B = branch(X, Z);
            if (!Number.isFinite(Y)) bad("missing", u);
            if (D != null && D > Y - 0.001) bad("buried", u);
            if (
              (S != null && S > Y + 0.001 && S < Y + 2.5) ||
              (B != null && B > Y)
            )
              bad("blocked", u);
          }
        }
      }
    },
    { sharedHeight },
  );
  return result;
}
// Move the public search endpoints and submit each direction independently.
// The graph can route back onto the roadway for a partial crossing.
function additionalWalks(set) {
  const all = bridgeWalks();
  const runs = [];
  for (const path of all) {
    if (!path.id.startsWith("path-") || path.id.endsWith("-rev")) continue;
    if (set === "joints" && !path.id.startsWith("path-coast11963965")) continue;
    const outer = all.find(
      (q) =>
        q.id.startsWith("outer-") &&
        !q.id.endsWith("-rev") &&
        q.way === path.way,
    );
    const { route } = plan(path);
    const { at } = pathAt(route);
    const name = path.id.slice(5);
    const pin = (f) => ({ ...coord(at(f)), name });
    const add = (key, from, to) => {
      const id = key + "-" + name;
      runs.push(
        { ...path, id, from, to },
        { ...path, id: id + "-rev", reverse: true, from: to, to: from },
      );
    };
    switch (set) {
      case "joints":
        for (const f of [0.318, 0.447, 0.56, 0.68, 0.785, 0.926]) {
          add("entry" + f, outer.from, pin(f));
          add("exit" + f, pin(1 - f), outer.to);
        }
        break;
      case "partial":
        add("entry", outer.from, pin(0.62673));
        add("exit", pin(0.21917), outer.to);
        add("part", pin(0.2573), pin(0.83551));
        add("near", pin(0.513), pin(0.513 + Math.min(0.1, 6.8 / route.length)));
        break;
      case "short":
        for (const m of [3.25, 4.25, 5.5, 6.5, 8.75, 10.5, 11.9]) {
          add("start" + m, outer.from, pin(m / route.length));
          add("end" + m, pin(1 - m / route.length), outer.to);
        }
        break;
      default:
        throw Error("Unknown walking audit set: " + set);
    }
  }
  return runs;
}

// A mapped footway can start before its physical span. A trip ending
// on that approach is not a deck test. Establish separation independently
// of the renderer: all path vertices and all deck stations must lie on
// opposite sides of a bearing plane. This also separates every segment.
function outsideSpan(c) {
  const span = spans.get(links.find((w) => w.way === c.way).road);
  const { points } = pathAt(plan(c).route);
  const line = span.line;
  for (const i of [0, line.length - 1]) {
    const [x, z] = line[i],
      [u, v] = line[i === 0 ? 1 : i - 1];
    const d = Math.hypot(u - x, v - z);
    const project = (a, b) => ((a - x) * (u - x) + (b - z) * (v - z)) / d;
    if (!line.every(([a, b]) => project(a, b) >= 0)) continue;
    let gap = Infinity;
    for (const p of points)
      gap = Math.min(gap, (-project(p.x * 128, p.z * 128) * 69) / 128);
    if (gap > 0.05) return gap;
  }
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const option = args[0]?.startsWith("--") ? args.shift().slice(2) : "";
  const runs = (option ? additionalWalks(option) : bridgeWalks()).filter((c) =>
    c.id.includes(args[0] ?? ""),
  );
  if (!runs.length) throw Error("No matching development walk");
  const modes =
    process.env.SHARED_HEIGHT == null
      ? [false, true]
      : [process.env.SHARED_HEIGHT === "1"];
  let count = 0,
    outside = 0,
    tagged = 0,
    free = Infinity,
    failed = 0;
  for (const shared of modes)
    for (const run of runs) {
      const approach = option === "short" && outsideSpan(run);
      if (approach) {
        console.log(
          JSON.stringify({
            id: run.id,
            sharedHeight: shared,
            approachOnlyMetres: approach,
          }),
        );
        outside++;
        continue;
      }
      const r = await checkSpanWalk(run, shared);
      console.log(JSON.stringify(r));
      count += r.count;
      tagged += r.tagged;
      free = Math.min(free, r.free);
      if (!r.count || !r.tagged || Object.keys(r.problems).length) failed++;
    }
  console.error(
    JSON.stringify({
      runs: runs.length * modes.length - outside,
      ...(option === "short" ? { outside } : {}),
      count,
      tagged,
      free,
      failed,
    }),
  );
  if (failed || !count) process.exitCode = 1;
}
