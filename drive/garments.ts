// MakeHuman's exported atlas groups the upper and lower garments together.
// Keep UV islands whole: the waist overlaps the bottom of a shirt, and
// recolouring by world height produces an unintentional gradient on both.
export function garmentParts(
  base: Float32Array,
  tags: Uint8Array,
  faces: Uint16Array,
) {
  const n = tags.length;
  if (base.length !== n * 3 || faces.length % 3)
    throw Error("人物の頂点データが正しくありません");
  const sets = new Uint32Array(n);
  for (let i = 0; i < n; i++) sets[i] = i;
  function root(i: number) {
    while (i !== sets[i]) {
      sets[i] = sets[sets[i]];
      i = sets[i];
    }
    return i;
  }
  for (let i = 0; i < faces.length; i += 3) {
    const a = faces[i],
      b = faces[i + 1],
      c = faces[i + 2];
    if (tags[a] !== 1 || tags[b] !== 1 || tags[c] !== 1) continue;
    const head = root(a);
    sets[root(b)] = head;
    sets[root(c)] = head;
  }
  const high = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    if (tags[i] !== 1) continue;
    const j = root(i);
    high[j] = Math.max(high[j], base[i * 3 + 1]);
  }
  const out = new Int8Array(n);
  for (let i = 0; i < n; i++) {
    if (tags[i] !== 1) continue;
    out[i] = high[root(i)] > 1.04 ? 1 : -1;
  }
  return out;
}

// Accumulate the area-weighted face normal of each absolute walking pose.
// Use the full original indices only. Reduced, shadow-only faces must never
// contribute to lighting. Byte normals keep the CPU copy small.
export function gaitNormals(
  xyz: Float32Array,
  faces: Uint16Array,
  accum: Float32Array,
) {
  accum.fill(0);
  for (let i = 0; i < faces.length; i += 3) {
    const a = 3 * faces[i],
      b = 3 * faces[i + 1],
      c = 3 * faces[i + 2];
    const ax = xyz[b] - xyz[a],
      ay = xyz[b + 1] - xyz[a + 1],
      az = xyz[b + 2] - xyz[a + 2];
    const bx = xyz[c] - xyz[a],
      by = xyz[c + 1] - xyz[a + 1],
      bz = xyz[c + 2] - xyz[a + 2];
    const x = ay * bz - az * by,
      y = az * bx - ax * bz,
      z = ax * by - ay * bx;
    for (let j = i; j < i + 3; j++) {
      const k = 3 * faces[j];
      accum[k] += x;
      accum[k + 1] += y;
      accum[k + 2] += z;
    }
  }
  const normals = new Int8Array(xyz.length);
  for (let i = 0; i < accum.length; i += 3) {
    const x = accum[i],
      y = accum[i + 1],
      z = accum[i + 2];
    const m = x * x + y * y + z * z;
    if (m < 1e-25) continue;
    const a = 127 / Math.sqrt(m);
    normals[i] = Math.round(a * x);
    normals[i + 1] = Math.round(a * y);
    normals[i + 2] = Math.round(a * z);
  }
  return normals;
}
