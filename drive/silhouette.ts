import * as T from "three";
import { indexLevel } from "./index-level.ts";

type Stream = Map<number, Uint16Array>;

// Identify the *post axle split* geometry, not a material or a mesh ordinal.
// Wheel webs can have identical counts on two different cars.
export function identity(g: T.BufferGeometry) {
  const { position: p } = g.attributes;
  const triangles = g.index!;
  let key = Math.imul(p.count, 16777619);
  for (const v of triangles.array) key = Math.imul(key ^ v, 16777619);
  for (let k = 0; k < p.count; k++) {
    key = Math.imul(key ^ p.getX(k), 16777619);
    key = Math.imul(key ^ p.getY(k), 16777619);
    key = Math.imul(key ^ p.getZ(k), 16777619);
  }
  return key >>> 0;
}

export function readSilhouettes(data: ArrayBuffer): Stream {
  const list: Stream = new Map();
  if (data.byteLength % 2 || data.byteLength > 256000) return list;
  const words = new Uint16Array(data);
  for (let j = 0; j < words.length;) {
    if (j + 4 > words.length) return new Map();
    const key = words[j++] + words[j++] * 65536;
    const size = words[j++],
      length = words[j++];
    if (
      !size ||
      !length ||
      length % 3 ||
      j + length > words.length ||
      list.has(key)
    )
      return new Map();
    for (let i = j; i < j + length; i++) if (words[i] >= size) return new Map();
    list.set(key, words.subarray(j - 2, j + length));
    j += length;
  }
  return list;
}

let table: Promise<Stream> | undefined;
export function silhouettes() {
  // No additional vertex attributes or textures. A stale or failed cache
  // entry simply uses the original geometry in both passes.
  return (table ??= fetch("./street/silhouettes.bin", {
    signal: AbortSignal.timeout?.(3000),
  })
    .then(async (r) =>
      r.ok ? readSilhouettes(await r.arrayBuffer()) : new Map(),
    )
    .catch(() => new Map()));
}
export function attachSilhouette(
  g: T.BufferGeometry,
  streams: Stream,
  limit: number,
) {
  if (!g.index || g.index.count < 900 || !streams.size) return;
  const stream = streams.get(identity(g));
  if (
    !stream ||
    stream[0] !== g.attributes.position.count ||
    stream[1] >= g.index.count
  )
    return;
  const full = g.index.count,
    n = stream[1];
  const faces = new Uint16Array(full + n);
  faces.set(g.index.array);
  faces.set(stream.subarray(2), full);
  g.setIndex(new T.BufferAttribute(faces, 1));
  g.setDrawRange(0, full);
  return (mesh: T.InstancedMesh) => indexLevel(mesh, full, n, limit);
}
