import { pathToFileURL } from "node:url";
import { selected } from "./courses.mjs";
import { inspectCourse, ribbonFilter } from "./geometry.mjs";
import { armLevels } from "./arm-levels.mjs";
import { levelAt } from "../../drive/roads/spans.ts";
import { surfaceAt, foundationGap } from "./contact.mjs";

import { streetGrid } from "../../drive/verge.ts";
import { shoreDistance } from "../../drive/roads/foreshore.ts";

// Use the actual camera-centred ground mesh, including partial squares
// at the edge of a DEM tile. Sample the whole section beyond the trip.
function bridgeCover({ g, height, at, length }, t) {
  const p = at(t);
  const area = new Map();
  const { deck } = g.userData;
  const shore = shoreDistance(deck);
  const result = { checked: 0, covered: 0, peak: 0, at: 0, water: 0 };
  function sample(x, z, y, m) {
    const u = p.x + x / 69,
      v = p.z + z / 69;
    const a = Math.floor(u / 128) * 128,
      b = Math.floor(v / 128) * 128;
    const id = a + "/" + b;
    if (!area.has(id)) {
      const grid = streetGrid(
        a,
        b,
        Math.round(p.x / 2) * 2,
        Math.round(p.z / 2) * 2,
        height,
        { at, length, t, deck },
      );
      area.set(id, surfaceAt(grid, p.x, p.z, a, b, 140));
      grid.dispose();
    }
    const ground = area.get(id)(x, z);
    if (ground == null) throw new Error("No terrain at " + m);
    const delta = ground - y;
    result.checked++;
    if (delta > 0.01) {
      result.covered++;
      if (shore?.(u, v) > 0) result.water++;
    }
    if (delta > result.peak) {
      result.peak = round(delta);
      result.at = round(m);
    }
  }
  return { sample, result };
}

// Are both shoes / wheels above a visible surface at the expansion
// joint? Include the raised footway, shoulders and concrete abutment.
// Probe 0.5 m either side as the endpoint can fall between two mitres.
export function bearingContacts({ at, size, g, length, scene, c }, end) {
  const p = at(end),
    deck = g.userData.deck(end) * 69;
  const d = at(end + 0.095 / size)
    .sub(at(end - 0.05225 / size))
    .normalize();
  const { offsetM } = g.attributes;
  const offset = offsetM.getX(end * (offsetM.count - 2));
  const road = surfaceAt(g, p.x, p.z),
    visible = ribbonFilter(g);
  const batch = scene.children.find(
    (o) => o.geometry?.attributes?.carriage,
  ).geometry;
  const street = surfaceAt(batch, p.x, p.z);
  const slab = scene.getObjectByName("road-details");
  const concrete = surfaceAt(
    slab.geometry,
    p.x,
    p.z,
    slab.position.x,
    slab.position.z,
    34,
    69 * slab.scale.x,
  );
  const raised = scene.getObjectByName("road-pavement");
  const walk = raised && surfaceAt(raised.geometry, p.x, p.z);
  let gaps = 0,
    n = 0,
    worst = 0,
    step = 0;
  const misses = [];
  for (const side of [-1, -0.5, 0, 0.5, 1]) {
    const r = offset + (c.mode === "car" ? 0.84 : 0.27) * side;
    let last;
    for (let j = -5; j <= 5; j++) {
      const x = d.z * r + d.x * j * 0.1,
        z = -d.x * r + d.z * j * 0.1;
      const y = Math.max(
        road(x, z, visible) ?? -Infinity,
        street(x, z) ?? -Infinity,
        walk?.(x, z) ?? -Infinity,
        (concrete(x, z) ?? -Infinity) + 69 * slab.position.y,
      );
      n++;
      worst = Math.max(worst, Math.abs(y - deck));
      if (last != null) step = Math.max(step, Math.abs(y - last));
      if (!Number.isFinite(y) || Math.abs(y - deck) > 0.149) {
        gaps++;
        if (misses.length < 8) misses.push([side, j, round(y - deck)]);
      }
      last = y;
    }
  }
  return { n, gaps, worst: round(worst), step: round(step), misses };
}
const round = (v) => Number(v.toFixed(3));
// Sample the deck outside the trip and the dry approach. Deck levels
// are relative engineering targets, not independent observations.
export async function landing(c) {
  const end = +(/uruma/.test(c.id) !== c.id.endsWith("-rev"));
  return inspectCourse(
    { ...c, metres: 0 },
    async (ctx) => {
      const { at, g, length, scene, update } = ctx;
      await update(end);
      const p = at(end),
        t = end * length;
      const batch = scene.children.find(
        (o) => o.geometry?.attributes?.carriage,
      )?.geometry;
      const near = armLevels(ctx, t, 3).sort(
        (a, b) => Math.hypot(a.dx, a.dz) - Math.hypot(b.dx, b.dz),
      );
      const surfaces = surfaceAt(batch, p.x, p.z);
      const slab = foundationGap(scene, p, 140, "road-details");
      const bridge = batch.userData.arms.find(
        ({ e }) =>
          e.structure &&
          [e.a, e.b].some((n) => Math.hypot(n.x - p.x, n.z - p.z) * 69 < 3),
      );
      if (!bridge) return { id: c.id, missing: true, near };
      const { e } = bridge;
      const { span } = e.structure;
      const dir =
        Math.hypot(e.a.x - p.x, e.a.z - p.z) <
        Math.hypot(e.b.x - p.x, e.b.z - p.z)
          ? 1
          : -1;
      const m = dir > 0 ? e.structure.start : e.structure.end;
      const soil = bridgeCover(ctx, end);
      const limit = levelAt(span, m),
        level = g.userData.deck(end) * 69;
      let n = 0,
        unsupported = 0,
        miss = 0,
        peak = 0,
        distance = 0;
      for (const { e: q } of batch.userData.arms) {
        if (q.structure?.span.way !== span.way) continue;
        const { start, end } = q.structure;
        for (let k = 0.75; k < q.metres; k += 1.5) {
          const s = start + ((end - start) * k) / q.metres;
          if (Math.abs(s - m) > 100) continue;
          const x = (q.a.x - p.x) * 69 + k * q.dx,
            z = (q.a.z - p.z) * 69 + k * q.dz;
          n++;
          const top = surfaces(x, z);
          if (top == null) {
            miss++;
            continue;
          }
          const [w, l, r, h, j] = span.section;
          for (const d of [
            -(w * 0.5 + r + j - 0.22),
            -w * 0.41,
            0,
            w * 0.41,
            w * 0.5 + l + h - 0.22,
          ]) {
            const lateral = start < end ? d : -d;
            soil.sample(
              x + q.dz * lateral,
              z - q.dx * lateral,
              top,
              Math.abs(s - m),
            );
          }
          const gap = slab(x, z, top, -10);
          if (gap > 0.55) unsupported++;
          if (gap > peak) {
            peak = gap;
            distance = Math.abs(s - m);
          }
        }
      }
      const intervals = g.attributes.position.count / 2 - 1;
      let fullGrade = 0,
        change = 0,
        previous = 0;
      for (let k = 1; k <= intervals; k++) {
        const grade =
          ((g.userData.deck(k / intervals) -
            g.userData.deck((k - 1) / intervals)) *
            6900 *
            intervals) /
          length;
        fullGrade = Math.max(fullGrade, Math.abs(grade));
        if (k > 1) change = Math.max(change, Math.abs(grade - previous));
        previous = grade;
      }
      let rise = 0;
      for (let k = 0; k < Math.min(240, length - 1); k++) {
        const a = end + ((end ? -1 : 1) * k) / length;
        const b = end + ((end ? -1 : 1) * (k + 1)) / length;
        rise = Math.max(
          rise,
          Math.abs(g.userData.deck(b) - g.userData.deck(a)) * 6900,
        );
      }
      return {
        id: c.id,
        length: round(length),
        end,
        way: span.way,
        m: round(m),
        distance: round(Math.hypot(near[0].dx, near[0].dz)),
        target: round(limit),
        level: round(level),
        gap: round(near[0].gap),
        bearing: bearingContacts(ctx, end),
        cover: soil.result,
        peakGrade: round(rise),
        fullGrade: round(fullGrade),
        change: round(change),
        piers: g.userData.piers,
        n,
        miss,
        unsupported,
        peak: round(peak),
        at: round(distance),
        approaches: g.userData.landings ?? 0,
      };
    },
    { trackArms: true },
  );
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  for (const c of selected()) console.log(JSON.stringify(await landing(c)));
}
