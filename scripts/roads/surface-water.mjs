// Inspect vertices AND triangle centres in the rendered camera frustum.
// This locates faces that a 25 m station interval or a single line of
// sight can miss. No depth/occlusion claim, nor a second map reference.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { PerspectiveCamera, Vector3 } from "three";
import { streetGrid } from "../../drive/verge.ts";
import { shoreDistance } from "../../drive/roads/foreshore.ts";
import { shoreContact } from "./shore-contact.mjs";
import { selected } from "./courses.mjs";
import { inspectCourse } from "./geometry.mjs";

const mm = (x) => +x.toFixed(3);
export function waterFaces({ at, g, height, length }, m, pose, radius = 120) {
  const deck = g.userData.deck,
    water = shoreDistance(deck);
  if (!water) return;
  const t = m / length,
    p = at(t),
    anchor = pose?.gridEye ?? pose?.camera ?? [p.x, 0, p.z];
  const cx = 2 * Math.round(anchor[0] / 2),
    cz = 2 * Math.round(anchor[2] / 2);
  let camera;
  if (pose) {
    const [w, h] = pose.buffer;
    camera = new PerspectiveCamera(pose.fov, w / h, 0.002, 12);
    camera.position.fromArray(pose.camera);
    camera.rotation.set(...pose.euler, "YXZ");
    camera.updateMatrixWorld();
  }
  const coord = new Vector3();
  function tally() {
    return { n: 0, high: 0, peak: 0 };
  }
  const vertices = tally(),
    centres = tally(),
    strip = tally();
  function test(a, x, y, z, cutoff) {
    if ((x - anchor[0]) ** 2 + (z - anchor[2]) ** 2 > (radius / 69) ** 2)
      return;
    if (camera) {
      const q = coord.set(x, y, z).project(camera);
      if (Math.abs(q.x) > 1 || Math.abs(q.y) > 1 || Math.abs(q.z) > 1) return;
    }
    const d = water(x, z);
    if (d < cutoff || (a === strip && d >= 3.5)) return;
    a.n++;
    if (y * 69 > 0.25) a.high++;
    if (y * 69 > a.peak) {
      a.peak = y * 69;
      a.point = [(x - p.x) * 69, (z - p.z) * 69, d].map(mm);
    }
  }
  const cells = (value) => Math.floor(value / 128) * 128;
  const r = radius / 69;
  for (let x = cells(anchor[0] - r); x <= anchor[0] + r; x += 128)
    for (let z = cells(anchor[2] - r); z <= anchor[2] + r; z += 128) {
      const geo = streetGrid(x, z, cx, cz, height, { at, length, t, deck });
      const pos = geo.attributes.position,
        idx = geo.index;
      for (let i = 0; i < pos.count; i++) {
        const u = pos.getX(i),
          v = pos.getZ(i);
        if (u >= 128 || v >= 128) continue;
        test(vertices, x + u, pos.getY(i), z + v, 0.25);
      }
      for (let j = 0; j < idx.count; j += 3) {
        const a = idx.getX(j),
          b = idx.getX(j + 1),
          c = idx.getX(j + 2);
        // A centre can still see an inland vertex across a grid diagonal.
        const X = x + (pos.getX(a) + pos.getX(b) + pos.getX(c)) / 3;
        if (Math.abs(X - anchor[0]) > r) continue;
        const Z = z + (pos.getZ(a) + pos.getZ(b) + pos.getZ(c)) / 3;
        const y = (pos.getY(a) + pos.getY(b) + pos.getY(c)) / 3;
        test(centres, X, y, Z, 3.5);
        if ((X - anchor[0]) ** 2 + (Z - anchor[2]) ** 2 > (r + 0.06) ** 2)
          continue;
        // Ten interior samples. The nearest vertices can be dry even when
        // water is being drawn over most of a diagonal.
        for (let l = 1; l <= 4; l++)
          for (let k = 1; k < 6 - l; k++) {
            const read = (axis) =>
              (pos[axis](a) * l +
                pos[axis](b) * k +
                pos[axis](c) * (6 - l - k)) /
              6;
            test(strip, x + read("getX"), read("getY"), z + read("getZ"), 0.75);
          }
      }
      geo.dispose();
    }
  vertices.peak = mm(vertices.peak);
  centres.peak = mm(centres.peak);
  strip.peak = mm(strip.peak);
  return { vertices, centres, strip };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const dir = process.argv[2];
  const { SITES, PROFILE, RADIUS } = process.env;
  if ([dir, SITES, PROFILE].filter(Boolean).length !== 1)
    throw Error(
      "Supply a capture directory, SITES or a shore-profile JSONL via PROFILE",
    );
  const radius = Number(RADIUS ?? (PROFILE ? 80 : 120));
  if (!(radius > 0 && radius <= 300))
    throw Error("Radius in metres, up to 300");
  // Re-use stations chosen on the original shore, without consulting
  // today's rendered heights. Include all the preselected road regions.
  const surveys = new Map();
  if (PROFILE) {
    for (const line of readFileSync(PROFILE, "utf8").trim().split("\n")) {
      const { id, rows } = JSON.parse(line);
      const values = [];
      for (const { m } of rows)
        if (!values.length || m - values.at(-1) >= 85) values.push(m);
      surveys.set(id, values);
    }
  }
  for (const c of selected()) {
    const sites = PROFILE ? surveys.get(c.id) : SITES?.split(",");
    if (PROFILE && !sites?.length) continue;
    const stats =
      dir && JSON.parse(readFileSync(dir + "/" + c.id + "/stats.json"));
    const views = stats
      ? (process.env.VIEWS ?? "left")
          .split(",")
          .map((k) => [k, stats.views[k] ?? stats.rows[Number(k)]])
      : sites.map((r) => [r, null]);
    await inspectCourse(
      { ...c, metres: views[0][1]?.metres ?? Number(views[0][0]) },
      async (ctx) => {
        for (const [view, pose] of views) {
          if (pose === undefined) throw Error("Unknown view " + view);
          const m = pose?.metres ?? Number(view);
          await ctx.update(m / ctx.length);
          console.log(
            JSON.stringify({
              id: c.id,
              m,
              view,
              ...waterFaces(ctx, m, pose, radius),
              ...(PROFILE ? shoreContact(ctx, m / ctx.length, radius) : {}),
            }),
          );
        }
      },
    );
  }
}
