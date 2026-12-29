// Rasterise the branch deck and opaque supporting steel into separate
// 24-bit depth buffers. This is a diagnostic for fragments that an offset
// could hide. No buildings, alpha tests, MSAA, glare or vegetation here.
// Check the ray result against the browser images in the same poses.
import { pathToFileURL } from "node:url";
import { readFileSync } from "node:fs";
import { Matrix4, PerspectiveCamera, Vector3 } from "three";
import { inspectCourse } from "./geometry.mjs";
import { selected } from "./courses.mjs";
const scale = 2 ** 24 - 1;

export function raster(
  mesh,
  camera,
  width,
  height,
  bias,
  units,
  front = false,
  // Optional signed triangle IDs for diagnosing visible undersides.
  faces,
  accept,
) {
  const count = width * height;
  const actual = new Uint32Array(count).fill(scale);
  const biased = actual.slice();
  mesh.updateMatrixWorld();
  const transform = new Matrix4()
    .multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    .multiply(mesh.matrixWorld);
  const {
    index,
    attributes: { position },
  } = mesh.geometry;
  const xyz = new Float64Array(3 * position.count);
  const inverseDepth = accept && new Float64Array(position.count);
  const v = new Vector3();
  for (let i = 0; i < position.count; i++) {
    v.fromBufferAttribute(position, i);
    if (inverseDepth) {
      const e = transform.elements;
      inverseDepth[i] = 1 / (e[3] * v.x + e[7] * v.y + e[11] * v.z + e[15]);
    }
    v.applyMatrix4(transform);
    xyz[3 * i] = (1 + v.x) * width * 0.5 - 0.5;
    xyz[3 * i + 1] = (1 - v.y) * height * 0.5 - 0.5;
    xyz[3 * i + 2] = (v.z + 1) * 0.5 * scale;
  }
  const countIndices = Math.min(index.count, mesh.geometry.drawRange.count);
  for (let k = 0; k < countIndices; k += 3) {
    const a = 3 * index.getX(k),
      b = 3 * index.getX(k + 1),
      c = 3 * index.getX(k + 2);
    const x = xyz[a],
      y = xyz[a + 1],
      z = xyz[a + 2];
    if (
      Math.min(z, xyz[b + 2], xyz[c + 2]) < 0 ||
      Math.max(z, xyz[b + 2], xyz[c + 2]) >= scale
    )
      continue;
    const x0 = Math.max(0, Math.ceil(Math.min(x, xyz[b], xyz[c]))),
      x1 = Math.min(width - 1, Math.floor(Math.max(x, xyz[b], xyz[c])));
    if (x0 > x1) continue;
    const y0 = Math.max(0, Math.ceil(Math.min(y, xyz[b + 1], xyz[c + 1]))),
      y1 = Math.min(
        height - 1,
        Math.floor(Math.max(y, xyz[b + 1], xyz[c + 1])),
      );
    if (y0 > y1) continue;
    const dx = xyz[b] - x,
      dy = xyz[b + 1] - y,
      dz = xyz[b + 2] - z;
    const ex = xyz[c] - x,
      ey = xyz[c + 1] - y,
      ez = xyz[c + 2] - z;
    const det = dx * ey - ex * dy;
    if (Math.abs(det) < 1e-8 || (front && det >= 0)) continue;
    const slope =
      Math.max(Math.abs(dz * ey - ez * dy), Math.abs(ez * dx - dz * ex)) /
      Math.abs(det);
    const lift = slope * bias + units;
    for (let j = y0; j <= y1; j++)
      for (let i = x0; i <= x1; i++) {
        const t = ((i - x) * ey - (j - y) * ex) / det,
          u = (dx * (j - y) - dy * (i - x)) / det;
        if (Math.min(t, u, 1 - t - u) < -1e-7) continue;
        const h = j * width + i,
          d = z + t * dz + u * ez;
        if (accept) {
          // Screen barycentric coordinates need 1/w before interpolating
          // the ribbon's cross-section like the fragment shader.
          const l = (1 - t - u) * inverseDepth[a / 3],
            m = t * inverseDepth[b / 3],
            n = u * inverseDepth[c / 3],
            sum = l + m + n;
          if (!accept(h, a / 3, b / 3, c / 3, l / sum, m / sum, n / sum))
            continue;
        }
        actual[h] = Math.min(actual[h], Math.round(d));
        const candidate = Math.round(d + lift);
        if (faces && candidate <= biased[h])
          faces[h] = det > 0 ? -(k + 1) : k + 1;
        biased[h] = Math.min(biased[h], candidate);
      }
  }
  return { actual, biased };
}
export function slabDepth({ scene }, pose, offset) {
  const branch = scene.children.find((o) => o.geometry?.attributes.carriage);
  const steel = scene.getObjectByName("road-steel");
  const [width, height] = pose.buffer;
  const cam = new PerspectiveCamera(pose.fov, width / height, 0.002, 12);
  cam.position.fromArray(pose.camera);
  cam.rotation.set(...pose.euler, "YXZ");
  cam.updateMatrixWorld();
  const m = branch.material;
  const factor = offset ?? (m.polygonOffset ? m.polygonOffsetFactor : 0);
  const { actual, biased } = raster(
    branch,
    cam,
    width,
    height,
    factor,
    m.polygonOffset ? m.polygonOffsetUnits : 0,
  );
  const bed = raster(steel, cam, width, height, 0, 0).actual;
  let samples = 0,
    hidden = 0;
  let example;
  for (let i = 0; i < actual.length; i++) {
    if (actual[i] >= bed[i] || bed[i] >= scale) continue;
    samples++;
    if (biased[i] > bed[i]) {
      hidden++;
      if (!example)
        example = [
          i % width,
          Math.floor(i / width),
          actual[i],
          bed[i],
          biased[i],
        ];
    }
  }
  return { factor, samples, hidden, example };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  for (const c of selected()) {
    const stats = JSON.parse(
      readFileSync(process.argv[2] + "/" + c.id + "/stats.json"),
    );
    const pose = stats.views[process.env.VIEW || "flank"];
    await inspectCourse({ ...c, metres: pose.metres }, async (ctx) => {
      await ctx.update(pose.metres / ctx.length);
      for (const f of process.argv.length > 3
        ? process.argv.slice(3).map(Number)
        : [undefined])
        console.log(JSON.stringify({ id: c.id, ...slabDepth(ctx, pose, f) }));
    });
  }
}
