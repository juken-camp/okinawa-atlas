// Node 24 geometry runner. Load the same TS modules as Vite, resolving the
// extensionless imports, and replace only DOM image I/O and the HTTP transport.
import { registerHooks } from "node:module";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { Mesh, Object3D, Scene, Vector3 } from "three";
import { roadGeometry } from "../../drive/roads/ribbon.ts";

const hook = registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith(".") && context.parentURL?.startsWith("file:")) {
      if (specifier.endsWith(".json"))
        return {
          ...next(specifier, context),
          importAttributes: { type: "json" },
        };
      if (
        !specifier.endsWith(".ts") &&
        existsSync(new URL(specifier + ".ts", context.parentURL))
      )
        return next(specifier + ".ts", context);
    }
    return next(specifier, context);
  },
});
const { junctions } = await import("../../drive/junctions.ts");
const { assetsPending } = await import("../../drive/drive-assets.ts");
hook.deregister();

export const centre = 64;
export const testPath = (t) =>
  new Vector3(
    centre + ((Math.min(1, Math.max(0, t)) - 0.5) * 90) / 69,
    0,
    centre,
  );
export function segment(kind, x, z, u, v, tags = 0) {
  const code = (m) => Math.round((centre + m / 69) * 128);
  return kind < 0
    ? [kind, code(x), code(z)]
    : [kind, code(x), code(z), code(u), code(v), tags];
}

export async function runModel({
  rows,
  details,
  paths,
  sides,
  survey,
  utilities,
  houseWalls,
  at = testPath,
  length = 90,
  walking = false,
  withRibbon = false,
  t = 0.5,
  height = () => 0,
  offline = [],
  delayPacketMs = 0,
  trackArms = false,
  inspect = () => {},
} = {}) {
  const saved = {
    document: globalThis.document,
    Image: globalThis.Image,
    fetch: globalThis.fetch,
  };
  const requests = [];
  globalThis.document = {
    createElement: () => ({ getContext: () => ({ fillRect() {} }) }),
  };
  globalThis.Image = class {
    async decode() {}
  };
  globalThis.fetch = async (url) => {
    const path = String(url).replace(/^\.\//, "");
    requests.push(path);
    if (offline.some((dir) => path.startsWith(dir)))
      return new Response(null, { status: 404 });
    if (rows) {
      const encode = (v) => new Response(gzipSync(JSON.stringify(v)));
      if (path.startsWith("lanes/")) return encode(rows);
      if (details && path.startsWith("roads/v2/")) {
        if (delayPacketMs)
          await new Promise((done) => setTimeout(done, delayPacketMs));
        const digest = createHash("sha256")
          .update(JSON.stringify(rows))
          .digest("hex");
        return encode([2, digest, rows.length, ...details]);
      }
      if (paths && path.startsWith("roads/w1/"))
        return encode([1, path.split("/").pop().slice(0, -4), paths]);
      if (sides && path.startsWith("roads/s1/")) {
        const id = path.split("/").pop().slice(0, -4);
        return encode([1, id, sides(id)]);
      }
      if (survey && path.startsWith("tran/")) return encode(survey);
      return new Response(null, { status: 404 });
    }
    if (!/^(lanes|tran|roads)\/[a-zA-Z0-9/-]+\.bin$/.test(path))
      throw Error("Unexpected request " + path);
    const file = "public/" + path;
    return existsSync(file)
      ? new Response(readFileSync(file))
      : new Response(null, { status: 404 });
  };
  const g = roadGeometry(at, length, walking, height);
  if (trackArms) g.userData.trackArms = true;
  if (utilities) g.userData.utilities = utilities;
  const scene = new Scene();
  const ribbon = withRibbon ? new Mesh(g) : undefined;
  if (ribbon) scene.add(ribbon);
  if (houseWalls?.length) {
    const city = new Object3D();
    city.userData.footprints = [];
    city.userData.walkWalls = houseWalls;
    scene.add(city);
  }
  const pending = [];
  const roads = junctions(
    scene,
    height,
    () => {},
    (job) => pending.push(job),
  );
  const update = async (fraction) => {
    let i = 0;
    do {
      roads.update(at, length, fraction, g);
      if (!assetsPending() && !pending.length) break;
      if (++i > 12) throw Error("Unstable road loader");
      while (assetsPending()) await new Promise((ok) => setImmediate(ok));
      await Promise.all(pending.splice(0));
      await new Promise((ok) => setImmediate(ok));
    } while (true);
  };
  try {
    await update(t);
    return await inspect({ g, roads, at, length, scene, requests, update });
  } finally {
    roads.dispose();
    ribbon?.material.dispose();
    ribbon?.removeFromParent();
    g.dispose();
    for (const [k, v] of Object.entries(saved))
      if (v === undefined) delete globalThis[k];
      else globalThis[k] = v;
  }
}

// Express area in scene m². Ignore degeneracy separately, count both
// triangles independently. Winding of the first straight sets the reference.
export function winding(g, first = 0, end = g.index.count / 6) {
  const p = g.attributes.position,
    index = g.index;
  let positive = 0,
    negative = 0,
    flat = 0;
  for (let j = first * 6; j < end * 6; j += 3) {
    const a = index.getX(j),
      b = index.getX(j + 1),
      c = index.getX(j + 2);
    const area =
      (((p.getX(b) - p.getX(a)) * (p.getZ(c) - p.getZ(a)) -
        (p.getZ(b) - p.getZ(a)) * (p.getX(c) - p.getX(a))) *
        69 *
        69) /
      2;
    if (Math.abs(area) < 0.0001) flat++;
    else if (area < 0) negative++;
    else positive++;
  }
  return {
    flipped: Math.min(positive, negative),
    flat,
    triangles: positive + negative + flat,
  };
}
