// Cut a side road perpendicular to its original graph line and compare
// its actual triangles to the cached GSI axes and margins. Never use
// the reference as a rendering input.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BRIDGE, UNPAVED } from "../../drive/street-profile.ts";
import { inspectCourse } from "./geometry.mjs";
import { selected } from "./courses.mjs";
import { transect, reference, corridor } from "./arm-walks.mjs";
const mm = (v) => +v.toFixed(3);
const refDir = process.argv[2];
const pins =
  process.argv[3] &&
  readFileSync(process.argv[3], "utf8").trim().split("\n").map(JSON.parse);
function edgeCuts(g, arm, d) {
  const {
    e: {
      a: { x, z },
      dx,
      dz,
    },
    first,
    last,
  } = arm;
  const axis = { x: x + (d * dx) / 69, z: z + (d * dz) / 69 };
  const cut = transect(axis, dx, dz);
  const { position: p } = g.attributes;
  let l = -Infinity,
    r = Infinity;
  for (let i = first; i < last; i += 3)
    for (let j = 0; j < 3; j++) {
      const a = g.index.getX(i + j),
        b = g.index.getX(i + ((j + 1) % 3));
      const hit = cut(
        p.getX(a),
        p.getZ(a),
        p.getX(b) - p.getX(a),
        p.getZ(b) - p.getZ(a),
        0,
      );
      if (hit != null) {
        l = Math.max(l, hit);
        r = Math.min(r, hit);
      }
    }
  assert.ok(l > r && Number.isFinite(l + r));
  return { axis: [axis.x, axis.z, dx, dz], cut, l, r };
}
// Choose this panel from the source graph, including unchanged roads.
// Do not use a fitted displacement or its success as an inclusion rule.
function neighbourhood(e, centre) {
  return (
    e.kind >= 3 &&
    e.kind <= 5 &&
    e.metres >= 14 &&
    e.metres < 96 &&
    !(e.bits & (BRIDGE | UNPAVED)) &&
    !e.detail?.layer &&
    !e.detail?.foot &&
    !e.fill &&
    !e.structure &&
    Math.hypot(
      (e.a.x + e.b.x) * 0.5 - centre.x,
      (e.a.z + e.b.z) * 0.5 - centre.z,
    ) *
      69 <=
      95
  );
}
for (const c of selected()) {
  const ref = refDir && JSON.parse(readFileSync(refDir + "/" + c.id + ".json"));
  const unit = ref?.p.metresPerUnit ?? 69,
    scale = unit / 69;
  const target = process.env.STATION
    ? { ...c, metres: Number(process.env.STATION) }
    : c;
  await inspectCourse(
    target,
    ({ scene, t, length, at }) => {
      const centre = at(t);
      const g = scene.children.find(
        (o) => o.geometry?.attributes.carriage,
      ).geometry;
      const found = [];
      const previous = pins?.find(
        (r) => r.id === c.id && r.station === mm(t * length),
      )?.arms;
      if (pins) assert.ok(previous);
      for (const arm of g.userData.arms) {
        const { a, b, metres } = arm.e;
        const key = [a.x, a.z, b.x, b.z].join(",");
        if (
          previous
            ? !previous.some((row) => row.key === key)
            : process.env.PANEL === "1"
              ? !neighbourhood(arm.e, centre)
              : !arm.outset
        )
          continue;
        const walls =
          process.env.DETAIL &&
          corridor({ scene }, { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 });
        const rows = [];
        for (let d = 2; d < metres - 1; d++) {
          const { l, r, cut, axis } = edgeCuts(g, arm, d);
          const geo = ref && reference(cut, ref.lines, scale);
          const pair = geo?.levels.every((v) => v === 2500 || v === 5000);
          rows.push({
            d,
            axis: process.env.DETAIL ? axis : undefined,
            walls: process.env.DETAIL ? walls(cut) : undefined,
            left: mm(l * scale),
            right: mm(-r * scale),
            width: mm((l - r) * scale),
            centre: mm((l + r) * 0.5 * scale),
            gsi: pair ? geo : undefined,
          });
        }
        found.push({ key, metres: mm(metres), rows });
      }
      if (previous) assert.equal(found.length, previous.length);
      console.log(
        JSON.stringify({
          id: c.id,
          station: mm(t * length),
          unit,
          arms: found,
        }),
      );
    },
    { trackArms: true },
  );
}
