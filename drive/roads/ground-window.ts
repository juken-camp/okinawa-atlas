import { Frustum, Matrix4, type BufferGeometry, type Camera } from "three";
import { orderStart } from "./visibility.ts";

// A road tile is a single draw, including both side views, everything
// behind the eye, and the whole skirt of distant coarse triangles. Keep
// the established back-to-front order. Skip a run only if a clip plane
// excludes its entire box, including the highest vertex on a slope.
const step = 24 * 3; // indices per run
export function groundWindow(g: BufferGeometry) {
  const index = g.index!,
    source = index.array,
    position = g.getAttribute("position");
  if (source.length < 4096 || !("version" in position)) return;
  const p = position.array;
  const output = source.slice();
  const bounds = new Float32Array(6 * Math.ceil(source.length / step));
  const clip = new Matrix4(),
    lens = new Frustum();
  let lastOrder = -1,
    lastSurface = -1,
    showing = false;
  function refresh(start: number) {
    let q = (start / step) * 6;
    for (let i = start; i < source.length; i += step) {
      let x = Infinity,
        y = Infinity,
        z = Infinity,
        X = -Infinity,
        Y = -Infinity,
        Z = -Infinity;
      const end = Math.min(source.length, i + step);
      for (let j = i; j < end; j++) {
        const k = source[j] * 3;
        x = Math.min(x, p[k]);
        X = Math.max(X, p[k]);
        y = Math.min(y, p[k + 1]);
        Y = Math.max(Y, p[k + 1]);
        z = Math.min(z, p[k + 2]);
        Z = Math.max(Z, p[k + 2]);
      }
      bounds[q++] = x;
      bounds[q++] = y;
      bounds[q++] = z;
      bounds[q++] = X;
      bounds[q++] = Y;
      bounds[q++] = Z;
    }
  }
  function outside(q: number) {
    // Pad the plane by 13.8 cm in model units for edge roundoff.
    for (const plane of lens.planes) {
      const { x, y, z } = plane.normal;
      const d =
        x * bounds[x < 0 ? q : q + 3] +
        y * bounds[y < 0 ? q + 1 : q + 4] +
        z * bounds[z < 0 ? q + 2 : q + 5] +
        plane.constant;
      if (d < -0.002) return true;
    }
    return false;
  }
  function draw(camera: Camera, model: Matrix4) {
    if (
      showing ||
      g.index !== index ||
      index.array !== source ||
      g.drawRange.start !== 0 ||
      g.drawRange.count !== Infinity ||
      g.attributes.position !== position ||
      position.array !== p ||
      !("version" in position)
    )
      return;
    if (lastOrder !== index.version || lastSurface !== position.version) {
      // terrainOrder only permutes a suffix when the eye crosses
      // a grid line. Keep its fixed corners. Missing or intervening
      // updates, or a height change, invalidate all bounds.
      const changed =
        lastOrder >= 0 &&
        lastOrder + 1 === index.version &&
        lastSurface === position.version
          ? orderStart(index)
          : 0;
      refresh(Math.floor(changed / step) * step);
      lastOrder = index.version;
      lastSurface = position.version;
    }
    clip
      .multiplyMatrices(camera.matrixWorldInverse, model)
      .premultiply(camera.projectionMatrix);
    lens.setFromProjectionMatrix(clip);
    let out = 0,
      run = -1;
    for (let q = 0, i = 0; i < source.length; i += step, q += 6) {
      if (outside(q)) {
        if (run >= 0) {
          output.set(source.subarray(run, i), out);
          out += i - run;
          run = -1;
        }
      } else if (run < 0) run = i;
    }
    if (run >= 0) {
      output.set(source.subarray(run), out);
      out += source.length - run;
    }
    if (out === source.length) return;
    showing = true;
    g.setDrawRange(0, out);
    if (!out) return;
    // Three r180 updates the index after onBeforeRender. Keep a single
    // GPU allocation, of the original type and capacity. The complete
    // CPU index is never overwritten or handed to the draw in part.
    index.array = output;
    index.clearUpdateRanges();
    index.addUpdateRange(0, out);
    index.needsUpdate = true;
  }
  function restore() {
    if (!showing) return;
    showing = false;
    g.setDrawRange(0, Infinity);
    if (index.array === output) {
      index.array = source;
      index.clearUpdateRanges();
      // Keep the full restore pending even if the next focus change
      // reorders only a suffix before a map or another camera draws.
      index.addUpdateRange(0, index.count);
      index.needsUpdate = true;
      lastOrder = index.version;
    }
  }
  return { draw, restore };
}
