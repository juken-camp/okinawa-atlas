// A controlled 9 m square of road. Exercise both real materials without
// paint, canopy, a navigation guide or a changing exposure. Use captures
// from actual journeys as a separate test of the complete scene.
import * as T from "three";
import { roadMaterial } from "../../drive/road.ts";
import { roadGeometry } from "../../drive/roads/ribbon.ts";
import { junctions } from "../../drive/junctions.ts";
import { assetsPending } from "../../drive/drive-assets.ts";
import { wet } from "../../drive/light.ts";

export async function sample({
  size,
  x,
  z,
  weather,
  recenter = false,
  cement = 0,
  samples = 0,
}) {
  const renderer = new T.WebGLRenderer({ preserveDrawingBuffer: true });
  renderer.debug.onShaderError = (gl, program, vs, fs) => {
    throw Error(
      [
        gl.getProgramInfoLog(program),
        gl.getShaderInfoLog(vs),
        gl.getShaderInfoLog(fs),
      ].join("\n"),
    );
  };
  renderer.setSize(size, size);
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  const sky = new T.HemisphereLight(0xf5faff, 0xc5b592, 1.24);
  const sun = new T.DirectionalLight(0xfff3dc, 2.16);
  sun.position.set(1, 0.85, -0.33);
  const scene = new T.Scene();
  scene.add(sun, sky);
  const branchScene = new T.Scene();
  const plain = () => 0;
  const streets = junctions(branchScene, plain, plain);
  const side = branchScene.children.find(
    (o) => o.renderOrder === 2 && o.material?.isMeshStandardMaterial,
  )?.material;
  if (!side) throw Error("missing background street material");
  const half = 4.5 / 69;
  const cam = new T.OrthographicCamera(-half, half, half, -half, 0.01, 5);
  cam.up.set(0, 0, -1);
  cam.position.set(x, 14 / 69, z);
  cam.lookAt(x, 0, z);
  const routes = {};
  for (const [name, sign, lead] of [
    ["along", 1, 0],
    ["shift", 1, 13.875],
    ["back", -1, 0],
  ]) {
    const pos = (t) => new T.Vector3(x, 0, z + ((t * 18 - 9) * sign) / 69);
    const road = roadMaterial(plain, false, pos(-lead / 18));
    road.guide.value = 0;
    const geom = roadGeometry(pos, 18, false, plain);
    const a = geom.attributes,
      n = a.position.count;
    geom.setAttribute(
      "carriage",
      new T.BufferAttribute(new Float32Array(n * 4), 4),
    );
    geom.setAttribute(
      "markings",
      new T.BufferAttribute(new Float32Array(n * 4), 4),
    );
    // For the two-lane slab check use the same joint 2.5 m before
    // the patch centre, independent of which end was used as station 0.
    const seam = cement === 2;
    const shift = seam ? (2.5 * sign - 9 - lead) % 8 : 0;
    for (let i = 0; i < n; i++) {
      a.uv.setY(i, a.uv.getY(i) + lead);
      a.roadWidth.setX(i, 12);
      a.streetInfo.setXYZW(i, seam ? 2 : 1, 1, 0, 0);
      a.markM.setXYZW(i, -90, -90, 0, 8 + 32 * Math.round(1024 * shift));
      a.junction.setXY(i, 1, 1);
      a.carriage.setXYZW(i, (i % 2 ? 1 : -1) * 8.4, a.uv.getY(i) + shift, 6, 0);
      a.markings.setXYZW(i, seam ? 2 : 1, 8, 0, seam ? 5 : cement ? 4 : 0);
      if (seam) a.paving.setZ(i, 1);
      if (cement) a.paving.setW(i, 1);
    }
    routes[name] = new T.Mesh(geom, road.m);
  }
  routes.side = new T.Mesh(routes.along.geometry, side);
  const result = {};
  const frame = async () =>
    new Promise((resolve) => requestAnimationFrame(resolve));
  for (const patch of Object.values(routes)) {
    scene.add(patch);
    renderer.render(scene, cam);
    scene.remove(patch);
  }
  while (assetsPending()) await frame();
  const map = routes.along.material.map;
  if (map.image.width !== 768) throw Error("asphalt not ready");
  // Cross X and Z block boundaries without moving the sampled square:
  // shift the orthographic frustum in the opposite direction.
  if (recenter) {
    routes.rebase = routes.along;
    // Also force a neighbouring, route-fixed tile origin. A new path
    // through the same patch might have its midpoint one cell away.
    if (routes.along.geometry.userData.asphaltOrigin)
      routes.adjacent = routes.along;
  }
  const target = document.createElement("canvas");
  target.width = target.height = size;
  const ctx = target.getContext("2d", { willReadFrequently: true });
  for (const w of weather) {
    const rain = w === "rain";
    wet.value = rain ? 1 : 0;
    sun.intensity = rain ? 0.75 : 2.16;
    sun.color.set(0xfff3dc);
    const ref = {};
    for (const [name, patch] of Object.entries(routes)) {
      const shift = name === "rebase" ? 0.125 : 0;
      const origin = patch.geometry.userData.asphaltOrigin;
      if (name === "adjacent") origin.addScalar(-5);
      cam.position.set(x + shift, 14 / 69, z + shift);
      cam.left = -half - shift;
      cam.right = half - shift;
      cam.top = half + shift;
      cam.bottom = -half + shift;
      cam.updateProjectionMatrix();
      scene.add(patch);
      renderer.render(scene, cam);
      // Optional throughput check. The pixel read includes shading and GPU
      // completion. Exclude setup and shader compilation via a warm draw.
      const times = [];
      if (samples && (name === "along" || name === "side")) {
        const gl = renderer.getContext();
        const pixel = new Uint8Array(4);
        const sync = () =>
          gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
        sync();
        for (let i = -1; i < samples; i++) {
          const start = performance.now();
          renderer.render(scene, cam);
          sync();
          if (i >= 0) times.push(performance.now() - start);
        }
      }
      scene.remove(patch);
      if (name === "adjacent") origin.addScalar(5);
      if (renderer.getContext().isContextLost()) throw Error("lost context");
      ctx.drawImage(renderer.domElement, 0, 0);
      const rgba = ctx.getImageData(0, 0, size, size).data;
      const y = new Float32Array(size * size);
      let sum = 0,
        sq = 0;
      for (let j = 0; j < y.length; j++) {
        const v =
          0.2126 * rgba[4 * j] +
          0.7152 * rgba[4 * j + 1] +
          0.0722 * rgba[4 * j + 2];
        y[j] = v;
        sum += v;
        sq += v * v;
      }
      const mean = sum / y.length,
        sd = Math.sqrt(sq / y.length - mean * mean);
      if (mean < 8 || mean > 245 || sd < 0.8)
        throw Error("unexpected road response " + mean + " " + sd);
      const delta = [],
        diff = {};
      if (name === "along") ref.y = y;
      for (let j = 0; j < y.length; j++) delta.push(Math.abs(y[j] - ref.y[j]));
      diff.mean = delta.reduce((a, b) => a + b, 0) / delta.length;
      delta.sort((a, b) => a - b);
      diff.p95 = delta[Math.ceil(delta.length * 0.95) - 1];
      diff.pixels = delta.filter((v) => v > 8).length;
      if (cement === 2) {
        // The two seams meet 2.5 m behind the centre. Check that
        // direction invariance was not obtained by omitting them.
        const seamContrast = (axis, row) => {
          function stripe(i) {
            let s = 0;
            for (let k = 0; k < size; k++)
              s += y[row ? i * size + k : k * size + i];
            return s / size;
          }
          const base =
            (stripe(axis - 4) +
              stripe(axis - 3) +
              stripe(axis + 2) +
              stripe(axis + 3)) *
            0.25;
          return base - 0.5 * (stripe(axis - 1) + stripe(axis));
        };
        diff.transverse = seamContrast(Math.round((size * 2) / 9), true);
        diff.centre = seamContrast(size / 2, false);
        if (diff.transverse < 3 || diff.centre < 1.5)
          throw Error("missing slab joint");
      }
      result[w + "-" + name] = {
        mean,
        sd,
        n: y.length,
        diff,
        ...(times.length ? { times } : {}),
        image: target.toDataURL(),
      };
    }
  }
  streets.dispose();
  for (const mesh of [routes.along, routes.back, routes.shift]) {
    mesh.geometry.dispose();
    mesh.material.dispose();
  }
  renderer.dispose();
  renderer.forceContextLoss();
  return result;
}
