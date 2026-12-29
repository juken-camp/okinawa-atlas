import { MathUtils } from "three";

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

// Fit the local copy of the four existing exports, in metres. These
// offsets leave all UV seams, the shoe soles and the face unchanged.
export function fitOutfit(
  base: Float32Array,
  tags: Uint8Array,
  clothes: Int8Array,
  style: number,
) {
  const smooth = MathUtils.smoothstep;
  const shoulder = style % 2 ? 1.29 : 1.37;
  for (let i = 0; i < tags.length; i++) {
    const j = 3 * i,
      x = base[j],
      y = base[j + 1],
      z = base[j + 2];
    if (clothes[i] > 0) {
      // The back of the sleeve can cut through the upper arm as the
      // elbow swings forward. Add a few millimetres of ease.
      const ease =
        0.0035 *
        smooth(Math.abs(x), 0.08, 0.15) *
        smooth(y, shoulder - 0.16, shoulder - 0.09) *
        (1 - smooth(y, shoulder + 0.04, shoulder + 0.13));
      base[j] += Math.sign(x) * ease;
      base[j + 2] += MathUtils.clamp((z - 0.012) / 0.042, -1, 1) * ease;
    }
    // Only the second export has both tall socks under close-fitting
    // trousers and long hair crossing the face.
    if (style !== 1) continue;
    if (clothes[i] < 0 && y < 0.34) {
      // Leave room around the ankle and taper back to the calf.
      const room = 0.24 * (1 - smooth(y, 0.22, 0.34));
      base[j] += (x - Math.sign(x) * 0.096) * room;
      base[j + 2] += (z - 0.005) * room;
    }
    if (tags[i] === 3 && y > 0.12) {
      const sock = 0.18 * smooth(y, 0.12, 0.16);
      base[j] -= (x - Math.sign(x) * 0.096) * sock;
      base[j + 2] -= (z - 0.005) * sock;
    }
    if (tags[i] === 2) {
      // Sweep the front locks around the forehead. Leave the crown
      // and back of the head anchored.
      const u = z - 0.028;
      const angle = Math.abs(Math.atan2(x, u));
      const weight =
        (1 - smooth(angle, 0.32, 1.86)) * (1 - smooth(y, 1.51, 1.665));
      const c = Math.cos(0.77 * weight),
        s = Math.sin(0.77 * weight);
      base[j] = c * x - s * u;
      base[j + 1] += 0.011 * weight;
      base[j + 2] = c * u + s * x + 0.028;
    }
  }
}
