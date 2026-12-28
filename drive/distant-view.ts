import * as T from "three";

// Compact spatially adjacent batches, preserving the full mesh on the CPU.
// Do not replace the WebGL index attribute when the camera crosses a cell.
export function distantView(g: T.BufferGeometry, bend = false) {
  const positions = g.getAttribute("position");
  const indices = g.index!;
  indices.setUsage(T.DynamicDrawUsage);
  const source = indices.array.slice();
  const boxes: T.Box3[] = [];
  const visible = new Uint8Array(indices.count);
  const starts: number[] = [];
  const volume = new T.Frustum();
  const transform = new T.Matrix4();
  const point = new T.Vector3();
  let last = -1;
  function group(from: number, to: number, drop: number) {
    const box = boxes[starts.length] ?? new T.Box3();
    box.makeEmpty();
    for (let j = from; j < to; j++)
      box.expandByPoint(point.fromBufferAttribute(positions, source[j]));
    box.expandByScalar(0.002);
    box.min.y -= drop;
    boxes[starts.length] = box;
    starts.push(from);
  }
  function rebuild(count: number, ends?: number[], x = 0, z = 0) {
    source.set(indices.array.subarray(0, count));
    starts.length = 0;
    if (ends) {
      let from = 0;
      for (const to of ends) {
        group(from, to, 0);
        from = to;
      }
    } else {
      // Martini triangles in each sub-tree are contiguous. Use conservative
      // bounds for the depression below the local tangent plane, including
      // the camera's full travel before the next grid origin.
      for (let k = 0; k < count; k += 96) {
        group(k, Math.min(k + 96, count), 0);
        if (bend) {
          const box = boxes[starts.length - 1];
          const a = Math.max(x - box.min.x, box.max.x - x) + 9;
          const b = Math.max(z - box.min.z, box.max.z - z) + 9;
          box.min.y -= ((a * a + b * b) * 69) / (2 * 6371000);
        }
      }
    }
    starts.push(count);
    last = -1;
  }
  function select(cam: T.Camera) {
    volume.setFromProjectionMatrix(
      transform.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse),
    );
    // The horizon material puts distant terrain in a reserved depth range.
    if (bend) volume.planes[4].constant += 1000;
    let changed = last === -1;
    const n = starts.length - 1;
    for (let i = 0; i < n; i++) {
      const next = +volume.intersectsBox(boxes[i]);
      if (next !== visible[i]) {
        visible[i] = next;
        changed = true;
      }
    }
    if (!changed) return;
    let out = 0;
    for (let i = 0; i < n; i++) {
      if (!visible[i]) continue;
      const from = starts[i];
      while (i + 1 < n && visible[i + 1]) i++;
      const to = starts[i + 1];
      indices.array.set(source.subarray(from, to), out);
      out += to - from;
    }
    last = out;
    g.setDrawRange(0, out);
    indices.clearUpdateRanges();
    if (out) {
      indices.addUpdateRange(0, out);
      indices.needsUpdate = true;
    }
  }
  return { rebuild, select };
}
