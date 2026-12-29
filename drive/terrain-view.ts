import * as T from "three";

// The local DEM is much denser than the landscape visible through a
// vertical phone screen. Reject short strips before submitting to GL.
// Do not change a single position, normal, triangle order or UV.
export function terrainView(g: T.BufferGeometry, x: number, z: number) {
  const sourceIndex = g.index,
    source = sourceIndex?.array,
    p = g.getAttribute("position");
  if (
    !sourceIndex ||
    !p ||
    !(source instanceof Uint16Array || source instanceof Uint32Array) ||
    source.length < 9000 ||
    g.groups.length
  )
    return;
  const row =
    g instanceof T.PlaneGeometry
      ? g.parameters.widthSegments * 6
      : source.length;
  const bounds: T.Box3[] = [];
  const first: number[] = [];
  const point = new T.Vector3(),
    origin = new T.Vector3(x, 0, z);
  for (let i = 0; i < source.length; i += row) {
    const end = Math.min(source.length, i + row);
    // OpenGL's post-transform cache benefits from adjacent strips of
    // short runs. Round conservatively near the edge of the frustum.
    for (let a = i; a < end; a += 6 * 24) {
      first.push(a);
      bounds.push(new T.Box3());
    }
  }
  first.push(source.length);
  const positions = "data" in p ? p.data : p;
  // An active terrain producer can reorder the original index after the
  // visible stream replaces it on g. The same slot may then be on the
  // other side of the camera. Test it against the *new* bounds even when
  // paused. Never sort, clear update ranges or mutate the producer's data.
  const measure = (from: number, to: number) => {
    for (let i = 0; i < bounds.length; i++) {
      if (first[i + 1] <= from) continue;
      if (first[i] >= to) break;
      const box = bounds[i].makeEmpty();
      for (let j = first[i]; j < first[i + 1]; j++) {
        box.expandByPoint(point.fromBufferAttribute(p, source[j]));
      }
      box.translate(origin).expandByScalar(0.002);
    }
  };
  let orderVersion = sourceIndex.version,
    heightVersion = positions.version;
  measure(0, source.length);
  const selected = new Uint8Array(bounds.length);
  const data = source.slice();
  const stream = new T.BufferAttribute(data, 1).setUsage(T.DynamicDrawUsage);
  let ready = false;
  return (eye: T.Frustum) => {
    const shifted = orderVersion !== sourceIndex.version;
    const deformed = heightVersion !== positions.version;
    let changed = !ready || shifted;
    if (shifted || deformed) {
      const ranges = sourceIndex.updateRanges;
      if (
        deformed ||
        orderVersion + 1 !== sourceIndex.version ||
        ranges.length !== 1
      ) {
        measure(0, source.length);
      } else {
        const { start, count } = ranges[0];
        measure(start, start + count);
      }
      orderVersion = sourceIndex.version;
      heightVersion = positions.version;
    }
    for (let i = 0; i < bounds.length; i++) {
      const bit = +eye.intersectsBox(bounds[i]);
      if (bit !== selected[i]) {
        selected[i] = bit;
        changed = true;
      }
    }
    if (!changed) return;
    if (!ready) {
      g.setIndex(stream);
      ready = true;
    }
    let out = 0;
    // Retain the original rasterisation order on transparent terrain.
    for (let i = 0; i < bounds.length; i++) {
      if (!selected[i]) continue;
      const a = first[i];
      while (i + 1 < bounds.length && selected[i + 1]) i++;
      const b = first[i + 1];
      data.set(source.subarray(a, b), out);
      out += b - a;
    }
    g.setDrawRange(0, out);
    stream.clearUpdateRanges();
    if (out) {
      stream.addUpdateRange(0, out);
      stream.needsUpdate = true;
    }
  };
}
