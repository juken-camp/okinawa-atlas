import { BufferAttribute, PlaneGeometry } from "three";

// A host may swap g.index for a compact visible stream. A later recut
// still needs every face, including the side currently behind the eye.
// Keep the producer's live array, not a copy or the changing draw range.
const splitOrder = new WeakMap<PlaneGeometry, ArrayLike<number>>();

// Same PlaneGeometry contract. Building a second copy of the flat quad
// grid as JS number arrays only to replace every element was a sizeable
// part of the 138 m terrain refresh. Both the positions and the complete
// triangle order are written by streetGrid and terrainOrder.
export function streetPatch(
  cols: number,
  rows: number,
  extra = 0,
  indicesExtra = 0,
) {
  const g = new PlaneGeometry(128, 128);
  Object.assign(g.parameters, {
    widthSegments: cols - 1,
    heightSegments: rows - 1,
  });
  const n = rows * cols + extra;
  const indices = n > 65535 ? Uint32Array : Uint16Array;
  g.setIndex(
    new BufferAttribute(
      new indices(6 * (cols - 1) * (rows - 1) + indicesExtra),
      1,
    ),
  );
  if (extra) splitOrder.set(g, g.index!.array);
  for (const name of ["position", "normal", "uv"]) {
    const size = name === "uv" ? 2 : 3;
    g.setAttribute(name, new BufferAttribute(new Float32Array(n * size), size));
  }
  return g;
}

// Sum the two unnormalised triangle normals of each XZ cell in row
// order, independently of the painter's order. Never use a centred
// difference here: grid spacing varies by 40x across the same tile.
export function terrainNormals(g: PlaneGeometry) {
  const cols = g.parameters.widthSegments + 1;
  const pos = g.getAttribute("position").array;
  const normal = g.getAttribute("normal");
  const n = normal.array;
  n.fill(0);
  const stride = cols * 3;
  const last = n.length - stride;
  if (normal.count > cols * (g.parameters.heightSegments + 1)) {
    // Irregular cells on raised shores have additional points. Follow
    // the actual indices, retaining area weighting and the same buffers.
    const indices = splitOrder.get(g) ?? g.index!.array;
    for (let k = 0; k < indices.length; k += 3) {
      const a = indices[k] * 3,
        b = indices[k + 1] * 3,
        c = indices[k + 2] * 3;
      const u = pos[b] - pos[a],
        v = pos[b + 1] - pos[a + 1],
        w = pos[b + 2] - pos[a + 2];
      const p = pos[c] - pos[a],
        q = pos[c + 1] - pos[a + 1],
        r = pos[c + 2] - pos[a + 2];
      const x = v * r - w * q,
        y = w * p - u * r,
        z = u * q - v * p;
      n[a] += x;
      n[b] += x;
      n[c] += x;
      n[a + 1] += y;
      n[b + 1] += y;
      n[c + 1] += y;
      n[a + 2] += z;
      n[b + 2] += z;
      n[c + 2] += z;
    }
  } else
    for (let row = 0; row < last; row += stride) {
      const dz = pos[row + stride + 2] - pos[row + 2];
      for (let a = row; a < row + stride - 3; a += 3) {
        const b = a + stride,
          c = b + 3,
          d = a + 3;
        const dx = pos[d] - pos[a];
        const y = dx * dz;
        // (a,b,d) and (b,c,d), all six contributions share an area in XZ.
        const x0 = dz * (pos[a + 1] - pos[d + 1]);
        const z0 = dx * (pos[a + 1] - pos[b + 1]);
        const x1 = dz * (pos[b + 1] - pos[c + 1]);
        const z1 = dx * (pos[d + 1] - pos[c + 1]);
        n[a] += x0;
        n[a + 1] += y;
        n[a + 2] += z0;
        n[b] += x0 + x1;
        n[b + 1] += 2 * y;
        n[b + 2] += z0 + z1;
        n[c] += x1;
        n[c + 1] += y;
        n[c + 2] += z1;
        n[d] += x0 + x1;
        n[d + 1] += 2 * y;
        n[d + 2] += z0 + z1;
      }
    }
  for (let i = 0; i < n.length; i += 3) {
    const x = n[i],
      y = n[i + 1],
      z = n[i + 2];
    const s = 1 / Math.sqrt(x * x + y * y + z * z);
    n[i] = x * s;
    n[i + 1] = y * s;
    n[i + 2] = z * s;
  }
  normal.needsUpdate = true;
}
