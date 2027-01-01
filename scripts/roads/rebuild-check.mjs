// Compare the geometry across a performance-only change. Run from the
// newer working tree. The argument is a separate, trusted older checkout
// using the same static data, tools and dependencies.
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { realpathSync } from "node:fs";
import { strict as assert } from "node:assert";
import { createHash } from "node:crypto";
import { selected } from "./courses.mjs";

assert(process.argv[2], "Pass the root of the earlier tree");
const file = pathToFileURL(
  realpathSync(resolve(process.argv[2], "scripts/roads/geometry.mjs")),
);
assert.notEqual(file.href, new URL("./geometry.mjs", import.meta.url).href);
const a = await import(file.href),
  b = await import("./geometry.mjs");
const crs = {
  shuri: 1190,
  naha: 508.5,
  kume: 448.2,
  ishigaki: 169.2,
  nago: 925.9,
  itoman: 585,
  chatan: 194.7,
  route58: 502.1,
  kurima: 1208,
  "miyako-bars": 46.1,
};
process.env.COURSES ??= Object.keys(crs).join(",");
assert(process.env.COURSES.split(",").every((k) => Object.hasOwn(crs, k)));
// Byte hashes avoid rounding away a one-vertex difference.
const pack = (v) => Buffer.from(v.buffer, v.byteOffset, v.byteLength);
function snapshot(scene, roads, g, requests) {
  const hash = createHash("sha256");
  let bytes = 0,
    arrays = 0,
    meshes = 0;
  const tag = (x) => hash.update(JSON.stringify(x) + "\n");
  const array = (key, v) => {
    if (!v || !ArrayBuffer.isView(v)) return;
    tag([key, v.constructor.name, v.byteLength]);
    hash.update(pack(v));
    arrays++;
    bytes += v.byteLength;
  };
  scene.traverseVisible((o) => {
    const f = o.geometry;
    if (!f) return;
    meshes++;
    tag([o.name, o.type, f.drawRange]);
    for (const key of Object.keys(f.attributes).sort()) {
      const attr = f.attributes[key];
      tag([key, attr.itemSize, attr.normalized]);
      array(key, attr.array);
    }
    array("index", f.index?.array);
    array("instances", o.instanceMatrix?.array);
  });
  for (const k of [
    "walkSides",
    "tags",
    "under",
    "source",
    "terrainShift",
    "relief",
  ])
    array(k, g.userData[k]);
  tag([...roads.controls]);
  tag([...roads.mouths]);
  return {
    hash: hash.digest("hex"),
    bytes,
    arrays,
    meshes,
    relief: g.userData.reliefStatus,
    walk: g.userData.walkPlanStatus,
    requests: [...requests].sort(),
  };
}
for (const c of selected()) {
  assert(!c.holdout);
  const failures = ["shuri", "naha", "kume"].includes(c.id)
    ? ["roads/", "lanes/", "missing", "terrain", "noWalls"]
    : [];
  for (const omit of ["normal", ...failures]) {
    const offline =
      omit === "normal" || omit === "noWalls"
        ? []
        : omit === "missing"
          ? ["roads/", "lanes/", "tran/"]
          : omit === "terrain"
            ? ["roads/a1/", "roads/h1/"]
            : [omit];
    const input = { ...c, metres: crs[c.id] };
    const probe = (reader) =>
      reader.inspectCourse(
        input,
        async ({ g, requests, scene, roads, update, t, length }) => {
          const collection = [snapshot(scene, roads, g, requests)];
          if (t * length + 70 < length) {
            await update(t + 70 / length);
            collection.push(snapshot(scene, roads, g, requests));
            await update(t);
            collection.push(snapshot(scene, roads, g, requests));
          }
          return collection;
        },
        { offline, ...(omit === "noWalls" ? { houseWalls: [] } : {}) },
      );
    const orig = await probe(a),
      after = await probe(b);
    assert.deepStrictEqual(after, orig, c.id + " " + omit);
    console.log(
      JSON.stringify([
        c.id,
        omit,
        orig.map(({ requests, ...rest }) => ({
          ...rest,
          requests: requests.length,
        })),
      ]),
    );
  }
}
