// Offline traffic.ts replay. Use the actual poses and meshes; replace only
// the two local GLB requests and browser texture I/O while preparing them.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import * as T from "three";

const scene = new T.Scene(),
  fleet = new Map();
async function prepare() {
  const hook = registerHooks({
    resolve(path, ctx, next) {
      if (
        path.startsWith(".") &&
        ctx.parentURL?.startsWith("file:") &&
        existsSync(new URL(path + ".ts", ctx.parentURL))
      )
        return next(path + ".ts", ctx);
      return next(path, ctx);
    },
  });
  const saved = {
    document: globalThis.document,
    Image: globalThis.Image,
    fetch: globalThis.fetch,
  };
  const loader = GLTFLoader.prototype;
  const original = Object.getOwnPropertyDescriptor(loader, "loadAsync");
  try {
    const { traffic } = await import("../../drive/traffic.ts");
    const { assetsPending } = await import("../../drive/drive-assets.ts");
    globalThis.document = {
      createElement: () => ({ getContext: () => ({ fillRect() {} }) }),
    };
    globalThis.Image = class {
      async decode() {}
    };
    globalThis.fetch = async (url) => {
      assert.match(url, /^\.\/street\/(cabins|silhouettes)\.bin$/);
      return new Response(readFileSync("public/" + url.slice(2)));
    };
    loader.loadAsync = async function (url) {
      assert.match(url, /^\.\/street\/(kei|taxi|hatch)\.glb$/);
      const bytes = readFileSync("public/" + url.slice(2));
      const result = await this.parseAsync(Uint8Array.from(bytes).buffer, "");
      fleet.set(url.slice(1), bytes.length);
      return result;
    };
    const cars = traffic(scene, () => {});
    while (assetsPending()) await new Promise((done) => setImmediate(done));
    assert.ok(scene.children.find((o) => o.isGroup)?.children.length);
    if (fleet.has("/street/hatch.glb")) {
      const { loadCabins } = await import("../../drive/cabin.ts");
      await loadCabins();
    }
    return cars;
  } finally {
    hook.deregister();
    if (original) Object.defineProperty(loader, "loadAsync", original);
    else delete loader.loadAsync;
    for (const [k, v] of Object.entries(saved))
      if (v === undefined) delete globalThis[k];
      else globalThis[k] = v;
  }
}
const cars = await prepare();
const timed = fleet.has("/street/hatch.glb");
const sun = timed
  ? (await import("../../drive/sun.ts")).sunDirection(false, false)
  : new T.Vector3(-1.6, 2.7, -1.2).normalize();

// The older two-model build advances traffic by route distance. The three-
// model build uses simulated seconds, including following vehicles on foot.
export function verifyFleet(resources) {
  const mismatch = "Capture and analysis use different traffic models";
  assert.equal(
    resources.some(([p]) => p === "/street/hatch.glb"),
    timed,
    mismatch,
  );
  for (const [path, bytes] of fleet)
    assert.equal(resources.find(([p]) => p === path)?.[2], bytes, mismatch);
  return timed ? "clock" : "distance";
}

// Contact opacity from traffic.ts. Ignore the faint fringe below 8%.
// The secondary daylight ray is approximate; no filtered shadow map here.
function contact({ uv, object }) {
  const x = Math.abs(uv.x * 2 - 1),
    z = Math.abs(uv.y * 2 - 1);
  const fade = (a, b, x) => 1 - T.MathUtils.smoothstep(x, a, b);
  const body = fade(0.55, 1, Math.hypot(x * 0.99, z * 1.02));
  const tyre = fade(0.028, 0.156, Math.hypot(x - 0.55, (z - 0.43) * 1.55));
  return object.material.opacity * Math.max(0.94 * body, tyre) > 0.08;
}

export function trafficRays(row, viewport, samples, at, length) {
  const camera = new T.PerspectiveCamera(
    row.fov,
    viewport.width / viewport.height,
    0.0001,
    100,
  );
  camera.position.fromArray(row.camera);
  camera.rotation.set(...row.euler, "YXZ");
  camera.updateMatrixWorld();
  const index = (m) => (m - samples[0][0]) / (samples[1][0] - samples[0][0]);
  const column = (k) => (m) => samples[Math.round(index(m))]?.[k] ?? 0;
  const traffic = row.traffic;
  assert.equal(
    Boolean(traffic),
    timed,
    "Check build; record timed traffic with WALKERS=1",
  );
  if (timed) assert.ok(Number.isFinite(traffic.seconds));
  const motion = cars.update(
    at,
    length,
    row.metres / length,
    column(7),
    column(11),
    (t) => {
      const i = index(t * length),
        k = Math.floor(i);
      return T.MathUtils.lerp(samples[k]?.[2], samples[k + 1]?.[2], i - k);
    },
    traffic?.seconds,
    traffic?.walk,
    column(8),
  );
  const parts = [],
    decals = [],
    origin = camera.position;
  if (timed) {
    const near = (x, z) =>
      Math.hypot(x - origin.x * 69, z - origin.z * 69) < 47;
    const actual = motion.passing.filter((p) => near(p.x, p.z));
    const expected = traffic.cars.filter(([, x, , z]) => near(x, z));
    assert.equal(actual.length, expected.length, "Vehicle count mismatch");
    for (const [id, x, y, z, model] of expected) {
      const p = actual.find((car) => car.id === id);
      assert.ok(
        p &&
          model === p.reflection?.model &&
          Math.hypot(x - p.x, y - p.y, z - p.z) < 0.025,
        "Vehicle pose mismatch",
      );
    }
  }
  scene.updateMatrixWorld(true);
  // Snapshot this frame before the next call updates the shared instances.
  scene.traverse((o) => {
    if (!o.isInstancedMesh || !o.count) return;
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    for (let i = 0; i < o.count; i++) {
      const mesh = new T.Mesh(o.geometry, o.material);
      o.getMatrixAt(i, mesh.matrixWorld);
      mesh.matrixWorld.premultiply(o.matrixWorld);
      const p = new T.Vector3().setFromMatrixPosition(mesh.matrixWorld);
      if (!(p.distanceTo(origin) * 69 < 47)) continue;
      (o.geometry instanceof T.CircleGeometry ? decals : parts).push(mesh);
    }
  });
  const ray = new T.Raycaster(),
    [w, h] = row.buffer;
  const aim = (u, v, depth) =>
    new T.Vector3(
      (2 * (u + 0.5)) / w - 1,
      1 - (2 * (v + 0.5)) / h,
      depth,
    ).unproject(camera);
  const intersects = (meshes) => ray.intersectObjects(meshes, false).length > 0;
  function hit(target) {
    const dir = target.clone().sub(origin);
    ray.far = dir.length();
    ray.set(origin, dir.normalize());
    return intersects(parts);
  }
  return (xz, [u, v]) => {
    // Invert the recorded projection at the sampled XZ (uv rounded to .001 px).
    const d = aim(u, v, 0.5).sub(origin);
    const t =
      ((xz.x - origin.x) * d.x + (xz.z - origin.z) * d.z) /
      (d.x ** 2 + d.z ** 2);
    const p = origin.clone().addScaledVector(d, t);
    assert.ok(
      t > 0 && Math.hypot(xz.x - p.x, xz.z - p.z) * 69 < 0.005,
      "Capture pose mismatch",
    );
    if (!parts.length) return {};
    p.x = xz.x;
    p.z = xz.z;
    const body = hit(p);
    const disc = ray.intersectObjects(decals, false).some(contact);
    ray.set(p, sun);
    ray.far = 8 / 69;
    const cast = intersects(parts);
    const depth = p.project(camera).z;
    let tap = false;
    for (const i of [Math.floor(u), Math.ceil(u)])
      for (const j of [Math.floor(v), Math.ceil(v)])
        tap ||= hit(aim(i, j, depth));
    return { body, tap, disc, cast };
  };
}
