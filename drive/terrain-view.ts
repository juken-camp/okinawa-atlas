import * as T from "three";

// The local DEM is much denser than the landscape visible through a
// vertical phone screen. Reject short strips before submitting to GL.
// Do not change a single position, normal, triangle order or UV.
export function terrainView(g: T.BufferGeometry, x: number, z: number) {
  const source = g.index?.array,
    p = g.getAttribute("position");
  if (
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
      const b = Math.min(end, a + 6 * 24);
      const box = new T.Box3();
      for (let j = a; j < b; j++)
        box.expandByPoint(point.fromBufferAttribute(p, source[j]));
      first.push(a);
      bounds.push(box.translate(origin).expandByScalar(0.002));
    }
  }
  first.push(source.length);
  const selected = new Uint8Array(bounds.length);
  const data = source.slice();
  const stream = new T.BufferAttribute(data, 1).setUsage(T.DynamicDrawUsage);
  let ready = false;
  return (eye: T.Frustum) => {
    let changed = !ready;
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
