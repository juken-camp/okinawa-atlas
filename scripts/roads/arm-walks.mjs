// Offline cross-check of side streets missed by a route-centred sample.
// node scripts/roads/arm-walks.mjs [path-to-reference-cache]
// DETAIL=1 includes the sampled cross sections, even when GSI has no pair.
// s1 and tran are inputs. Only GSI is a separate reference here. Its road
// edges describe the full right of way, not the width of the motor lanes.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { pathToFileURL } from "node:url";
import { inspectCourse } from "./geometry.mjs";
import { localSurfaces } from "./branch-contact.mjs";
import { surfaceAt } from "./contact.mjs";
import { courses } from "./courses.mjs";
import { sideSegments } from "../../drive/roads/sidewalks.ts";
import { readSides } from "../../drive/roads/supplement.ts";
import { sectionOutline } from "../../drive/roads/outline.ts";
import { laneCount, BRIDGE, NO_WALK } from "../../drive/street-profile.ts";

export const junctionSites = [
  ["chatan", 52.5, [196]],
  ["itoman", 34.5, [254, 345]],
  ["ishigaki", 165, [148]],
  ["naha", 331, [106, 212]],
  ["yaeyama", 53, [218]],
];
const near = (x, y) => Math.abs(((x - y + 540) % 360) - 180);
const compass = (x, z) => ((Math.atan2(x, -z) / Math.PI) * 180 + 360) % 360;
const mm = (v) => (Number.isFinite(v) ? +v.toFixed(3) : null);
const hyp = (a, b) => Math.hypot(a.x - b.x, a.z - b.z) * 69;
const page = (k) =>
  existsSync(k) ? JSON.parse(gunzipSync(readFileSync(k))) : undefined;
function inputs(p) {
  const sides = [],
    areas = [];
  for (
    let i = Math.floor((p.x - 3) / 32);
    i <= Math.floor((p.x + 3) / 32);
    i++
  ) {
    for (
      let j = Math.floor((p.z - 3) / 32);
      j <= Math.floor((p.z + 3) / 32);
      j++
    ) {
      const id = 14016 + i + "-" + (6944 + j);
      const data = page("public/roads/s1/" + id + ".bin");
      if (data)
        sides.push(...sideSegments(readSides(id, data), 32 * i, 32 * j));
      areas.push(...(page("public/tran/" + id + ".bin") ?? []));
    }
  }
  return { sides, areas };
}
// Across > 0 faces the left shoulder when looking out from the junction.
export function transect(p, dx, dz) {
  return (a, b, u, v, parallel = 0.75) => {
    const w = dx * u + dz * v;
    if (w * w < parallel * (u * u + v * v) || Math.abs(w) < 1e-10) return;
    const t = ((p.x - a) * dx + (p.z - b) * dz) / w;
    if (t < 0 || t > 1) return;
    return ((a + t * u - p.x) * dz - (b + t * v - p.z) * dx) * 69;
  };
}
function mapped(cut, sides) {
  const left = [],
    right = [];
  for (const { x, z, u, v, code } of sides) {
    const d = cut(x, z, u, v, 0.91);
    if (d == null || Math.abs(d) > 10) continue;
    const out = d > 0 ? left : right;
    if (!out.some((a) => a.code === code && Math.abs(a.x - Math.abs(d)) < 0.01))
      out.push({ x: mm(Math.abs(d)), code });
  }
  return { left, right };
}
export function reference(cut, lines, scale) {
  const axes = [],
    edges = [];
  for (const { level, ftCode, orgGILvl, rnkWidth, xy } of lines) {
    const out =
      level === 15 && [2701, 2703, 2704].includes(ftCode)
        ? axes
        : level === 16 &&
            [2201, 2203, 2204, 2241, 2243, 2244, 2401, 2403].includes(ftCode)
          ? edges
          : null;
    if (!out) continue;
    for (let k = 1; k < xy.length; k++) {
      const [x, z] = xy[k - 1];
      const d = cut(x, z, xy[k][0] - x, xy[k][1] - z);
      if (d != null && Math.abs(d * scale) < 15)
        out.push({ x: d * scale, level: Number(orgGILvl), rank: rnkWidth });
    }
  }
  const closer = (a, b) => Math.abs(a.x) - Math.abs(b.x);
  const center = axes.sort(closer)[0]?.x;
  if (
    center == null ||
    Math.abs(center) > 6 ||
    axes.some(
      (v) => Math.abs(v.x - center) > 1 && Math.abs(v.x) < Math.abs(center) + 3,
    )
  )
    return;
  edges.sort(closer);
  const l = edges.find((e) => e.x > 0),
    r = edges.find((e) => e.x < 0);
  if (
    !l ||
    !r ||
    l.x - r.x < 2 ||
    l.x - r.x > 26 ||
    center > l.x - 0.5 ||
    center < r.x + 0.5 ||
    Math.abs((l.x + r.x) / 2 - center) > 2
  )
    return;
  return {
    centre: mm(center),
    left: mm(l.x),
    right: mm(-r.x),
    width: mm(l.x - r.x),
    levels: [l.level, r.level],
    rank: axes[0].rank,
  };
}
function follow(node, arm) {
  const legs = [{ e: arm, p: node, s: 0 }];
  for (let j = 0; j < 20; j++) {
    const { e, p, s } = legs.at(-1),
      n = e.a === p ? e.b : e.a;
    const next = n.links
      .filter((z) => z !== e)
      .map((z) => ({
        e: z,
        p: n,
        s: s + e.metres,
        d:
          (e.dx * z.dx + e.dz * z.dz) *
          (e.a === p ? 1 : -1) *
          (z.a === n ? 1 : -1),
      }))
      .sort((a, b) => b.d - a.d);
    if (!next.length || next[0].d < 0.83 || next[0].s >= 45 || next[1]?.d > 0.8)
      break;
    legs.push(next[0]);
  }
  return legs;
}
// The surveyed path may meet a simulated facade. Record the first wall hit
// on either side. Do not use this to prove that a real building is present.
export function corridor(ctx, node) {
  const lines = [];
  for (const obj of ctx.scene.children) {
    const { footprints, walkWalls: w } = obj.userData;
    if (!Array.isArray(footprints) || !Array.isArray(w)) continue;
    for (let i = 0; i + 3 < w.length; i += 4) {
      const x = w[i],
        z = w[i + 1],
        a = w[i + 2],
        b = w[i + 3];
      if (
        Math.min(x, a) > node.x + 1 ||
        Math.max(x, a) < node.x - 1 ||
        Math.min(z, b) > node.z + 1 ||
        Math.max(z, b) < node.z - 1
      )
        continue;
      lines.push([x, z, a - x, b - z]);
    }
  }
  return (cut) => {
    let left = Infinity,
      right = Infinity;
    for (const [x, z, u, v] of lines) {
      const t = cut(x, z, u, v, 0);
      if (t > 0 && t < 15) left = Math.min(left, t);
      if (t < 0 && t > -15) right = Math.min(right, -t);
    }
    return { left: mm(left), right: mm(right) };
  };
}
function painted(batch, legs) {
  const { crossPaint: axis, markings: paint } = batch.attributes;
  const points = new Map();
  for (const { e, p, s } of legs) {
    const rec = batch.userData.arms.find((a) => a.e === e);
    if (!rec) continue;
    const sign = e.a === p ? 1 : -1;
    for (let k = rec.first; k < rec.last; k += 3) {
      const i = batch.index.getX(k + 2),
        code = Math.floor(paint.getZ(i) / 2);
      if (code < 2) continue;
      const x = axis.getX(i),
        z = axis.getY(i),
        u = axis.getZ(i),
        v = axis.getW(i);
      const along = sign * ((x - p.x) * e.dx + (z - p.z) * e.dz) * 69;
      points.set(x + ":" + z, {
        d: mm(s + along),
        code,
        half: mm(Math.hypot(u, v)),
        axis: mm(compass(u, v)),
      });
    }
  }
  return [...points.values()];
}
function survey(ctx, node, arm, grounded, inputs, ref, options) {
  const { p, batch, route, visible, branches, ground, details } = grounded;
  const { sides, areas, paving, top } = inputs;
  const scale = ref?.p.metresPerUnit / 69 || 1;
  const legs = follow(node, arm);
  const sign = arm.a === node ? 1 : -1;
  const heading = compass(arm.dx * sign, arm.dz * sign);
  const walls = corridor(ctx, node);
  const landed = new Set(batch.userData.arms.map((a) => a.e));
  const rows = [];
  const from = options.from ?? 8,
    to = options.to ?? 36,
    step = options.step ?? 4;
  assert(from >= 0 && to <= 45 && step >= 0.1);
  for (let d = from; d <= to + 0.001; d += step) {
    const { p: q, e, s } = legs.findLast((z) => z.s <= d);
    if (s + e.metres < d || !landed.has(e)) continue;
    const direction = e.a === q ? 1 : -1,
      dx = e.dx * direction,
      dz = e.dz * direction;
    const x = q.x + (dx * (d - s)) / 69,
      z = q.z + (dz * (d - s)) / 69;
    const sx = (x - p.x) * 69,
      sz = (z - p.z) * 69;
    const cut = transect({ x, z }, dx, dz);
    const limits = walls(cut);
    const targets = mapped(cut, sides);
    const envelope = sectionOutline(areas, { x, z, nx: dz, nz: -dx });
    const gsi = ref && reference(cut, ref.lines, scale);
    const projection = (a) => [sx + dz * a, sz - dx * a];
    const center = branches(sx, sz);
    const record = {
      d: mm(d),
      axis: [x, z, dx, dz],
      land:
        !e.structure &&
        !e.fill &&
        !(e.bits & (BRIDGE | NO_WALK)) &&
        !e.detail?.layer,
      lanes: laneCount(e.bits),
      width: mm(e.width),
      center: mm(center),
      ground: mm(ground(sx, sz)),
      active: route(sx, sz, visible) != null,
      plateau: envelope && [mm(envelope.left), mm(envelope.right)],
      gsi,
    };
    for (const key of ["left", "right"]) {
      const side = key === "left" ? 1 : -1;
      let edge = 0,
        raw = 0,
        active = 0,
        walk = 0,
        conflicts = 0,
        exposed = 0;
      // Probe actual contiguous support from the vehicle centre outwards.
      // Use deck UV to separate path finish from foundations and soil.
      for (let j = 0; j < 240; j++) {
        const [a, b] = projection(side * j * 0.05);
        const ribbon = route(a, b, visible),
          deck = branches(a, b),
          bed = paving?.(a, b) ?? top?.(a, b);
        if (
          ribbon == null &&
          deck == null &&
          bed == null &&
          details?.(a, b) == null
        )
          break;
        edge = (j + 0.5) * 0.05;
        if (ribbon != null) active++;
        if (bed != null) walk++;
        if (ribbon != null || deck != null) raw = edge;
        if (j * 0.05 >= e.width * 0.5 - 0.2 || deck == null) continue;
        if (bed != null && bed > deck + 0.01) conflicts++;
        if (bed != null && ribbon == null && bed > ground(a, b)) exposed++;
      }
      const curb = projection(side * (e.width * 0.5 - 0.2));
      const edgeY = branches(...curb);
      const marks = targets[key].map(({ x, code }) => {
        const [a, b] = projection(side * x);
        const y = paving?.(a, b) ?? top?.(a, b);
        const soil = ground(a, b),
          road = branches(a, b),
          main = route(a, b, visible);
        const covered = Math.max(soil, road ?? -Infinity, main ?? -Infinity);
        return {
          x,
          code,
          wallGap: limits[key] == null ? null : mm(limits[key] - x),
          ground: mm(soil),
          road: mm(road),
          ribbon: mm(main),
          bed: mm(y),
          clear: mm(y - covered),
          exposed: y != null && y >= covered - 0.005,
          delta: mm(soil - edgeY),
        };
      });
      record[key] = {
        edge: mm(edge),
        wall: limits[key],
        surface: mm(raw),
        edgeY: mm(edgeY),
        soil: mm(ground(...curb)),
        active,
        walk,
        conflicts,
        exposed,
        marks,
      };
    }
    record.actual = mm((record.left.edge + record.right.edge) * scale);
    rows.push(record);
  }
  return {
    heading: mm(heading),
    painted: painted(batch, legs),
    kind: arm.kind,
    bits: arm.bits,
    layer: arm.detail?.layer ?? 0,
    lanes: laneCount(arm.bits),
    width: arm.width,
    links: legs.map(({ e, s, p }) => [mm(s), mm(e.metres), p.links.length]),
    rows,
  };
}
export function armWalks(ctx, m, bearings, ref, options = {}) {
  const state = localSurfaces(ctx, m, 76);
  const { batch, p } = state;
  const target = [
    ...new Set(batch.userData.arms.flatMap(({ e }) => [e.a, e.b])),
  ]
    .filter((n) => n.links.length >= 3)
    .sort((a, b) => hyp(a, p) - hyp(b, p))[0];
  assert.ok(target && hyp(target, p) < 8, "no matching road junction");
  const { areas, sides } = inputs(target);
  const mesh = ctx.scene.getObjectByName("road-details");
  let paving;
  if (mesh?.visible) {
    const g = mesh.geometry,
      uv = g.attributes.uv;
    const path = surfaceAt(
      g,
      p.x,
      p.z,
      mesh.position.x,
      mesh.position.z,
      76,
      mesh.scale.x * 69,
    );
    paving = (u, v) =>
      path(
        u,
        v,
        (a, b, c, x, y, z) =>
          uv.getY(a) * x + uv.getY(b) * y + uv.getY(c) * z > 15.5,
      );
  }
  const sheet = ctx.scene.getObjectByName("road-pavement");
  const top = sheet && surfaceAt(sheet.geometry, p.x, p.z, 0, 0, 76);
  const arms = [];
  for (const bearing of bearings) {
    const matches = target.links.filter((e) => {
      const sign = e.a === target ? 1 : -1;
      return near(compass(e.dx * sign, e.dz * sign), bearing) < 5;
    });
    assert.equal(matches.length, 1, "missing or ambiguous arm " + bearing);
    arms.push(
      survey(
        ctx,
        target,
        matches[0],
        state,
        { areas, sides, paving, top },
        ref,
        options,
      ),
    );
  }
  let nearest = m,
    error = hyp(p, target);
  for (let n = -900; n <= 900; n++) {
    const s = m + n * 0.01;
    const gap = hyp(ctx.at(s / ctx.length), target);
    if (gap < error) {
      nearest = s;
      error = gap;
    }
  }
  const q = ctx.at(nearest / ctx.length);
  return {
    course: ctx.c.id,
    pivot: m,
    metres: mm(nearest),
    node: [target.x, target.z],
    offset: [mm((target.x - q.x) * 69), mm((target.z - q.z) * 69)],
    gap: mm(error),
    unit: ref?.p.metresPerUnit ?? 69,
    arms,
  };
}
function brief(arm) {
  const { rows, ...header } = arm;
  const range = (list) => {
    const finite = list.filter(Number.isFinite);
    return finite.length
      ? [mm(Math.min(...finite)), mm(Math.max(...finite))]
      : null;
  };
  const paired = rows.filter((r) =>
    r.gsi?.levels.every((v) => [2500, 5000].includes(v)),
  );
  const errors = paired
    .map((r) => Math.abs(r.actual - r.gsi.width))
    .sort((a, b) => a - b);
  const quantile = (q) => mm(errors[Math.ceil(q * errors.length) - 1]);
  const result = {
    ...header,
    n: rows.length,
    active: rows.filter((r) => r.active).length,
    center: range(rows.map((r) => r.center)),
    paired: paired.length,
    envelope: range(paired.map((r) => r.gsi.width)),
    rendered: range(paired.map((r) => r.actual)),
    absWidthError: [quantile(0.5), quantile(0.95)],
  };
  for (const [i, key] of ["left", "right"].entries()) {
    const marks = rows.flatMap((r) => r[key].marks);
    result[key] = {
      plateau: range(rows.map((r) => r.plateau?.[i])),
      edge: range(rows.map((r) => r[key].edge)),
      wall: range(rows.map((r) => r[key].wall)),
      gap: range(marks.map((v) => v.wallGap)),
      edgeY: range(rows.map((r) => r[key].edgeY)),
      conflicts: rows.reduce((n, r) => n + r[key].conflicts, 0),
      n: marks.length,
      visible: marks.filter((r) => r.exposed).length,
      s1: range(marks.map((r) => r.x)),
      code: [...new Set(marks.map((r) => r.code))],
      groundMinusEdge: range(marks.map((r) => r.delta)),
      clear: range(marks.map((r) => r.clear)),
    };
  }
  return result;
}
if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  const reference = process.argv[2];
  for (const [id, m, bearings] of junctionSites) {
    if (process.env.COURSES && !process.env.COURSES.split(",").includes(id))
      continue;
    const c = courses.find((v) => v.id === id);
    const ref =
      reference && JSON.parse(readFileSync(reference + "/" + id + ".json"));
    const opts =
      process.env.DENSE === "1" ? { from: 1, to: 42, step: 0.5 } : {};
    await inspectCourse(
      { ...c, metres: m },
      (ctx) => {
        const o = armWalks(ctx, m, bearings, ref, opts);
        console.log(
          JSON.stringify({
            ...o,
            arms: o.arms.map((arm) => ({
              ...brief(arm),
              ...(process.env.DETAIL === "1" ? { rows: arm.rows } : {}),
            })),
          }),
        );
      },
      { trackArms: true },
    );
  }
}
