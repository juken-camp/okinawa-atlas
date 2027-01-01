import { actorChecksum } from "./actor-surface.ts";

// Sparse changes to the *rest* vertex normals, not positions or skin colours.
// Accept an entire matching export or use the normal morphs as before.
export function readHeadDetail(body: ArrayBuffer, data?: ArrayBuffer) {
  if (!data || data.byteLength < 24 || data.byteLength > 16384) return [];
  const file = new DataView(data),
    mesh = new DataView(body);
  if (
    file.getUint32(0, true) !== 0x314d5244 || // DRM1
    file.getUint32(4, true) !== actorChecksum(body, new Uint8Array(data, 8))
  )
    return [];
  const results: Int8Array[] = [];
  let base = 0,
    offset = 8;
  for (let style = 0; style < 4; style++) {
    if (offset + 4 > data.byteLength || base + 8 > body.byteLength) return [];
    const n = file.getUint16(offset, true),
      samples = file.getUint16(offset + 2, true);
    const end = base + 8 + 12 * n + mesh.getUint32(base + 4, true) * 2;
    offset += 4;
    if (
      !n ||
      n !== mesh.getUint32(base, true) ||
      !samples ||
      samples > n ||
      end > body.byteLength ||
      offset + 5 * samples > data.byteLength
    )
      return [];
    const extra = new Int8Array(data, offset, 5 * samples);
    let last = -1;
    for (let i = 0; i < samples; i++, offset += 5) {
      const vertex = file.getUint16(offset, true);
      const pos = base + 8 + 12 * vertex;
      if (
        vertex <= last ||
        vertex >= n ||
        mesh.getUint8(pos + 11) !== 0 ||
        mesh.getInt16(pos + 2, true) < (style % 2 ? 13710 : 14710)
      )
        return [];
      last = vertex;
      const x = file.getInt8(offset + 2),
        y = file.getInt8(offset + 3),
        z = file.getInt8(offset + 4);
      if (x * x + y * y + z * z > 100 * 100) return [];
    }
    results.push(extra);
    base = end;
  }
  return offset === data.byteLength && base === body.byteLength ? results : [];
}

// XYZ in 1/112 units, W is the part (skin, fabric, hair, shoes, eyes,
// brows, lashes). The sparse source stays shared across trips.
export function putHeadDetail(attr: Int8Array, changes?: Int8Array) {
  if (!changes?.length) return false;
  for (let i = 0; i < changes.length; i += 5) {
    const k = 4 * ((changes[i] & 255) + ((changes[i + 1] & 255) << 8));
    attr[k] = changes[i + 2];
    attr[k + 1] = changes[i + 3];
    attr[k + 2] = changes[i + 4];
  }
  return true;
}

export function headDetail(parts: Uint8Array, changes?: Int8Array) {
  const detail = new Int8Array(4 * parts.length);
  for (let i = 0; i < parts.length; i++) detail[4 * i + 3] = parts[i];
  putHeadDetail(detail, changes);
  return detail;
}

// Rotate the small rest-space correction with the animated normal. The first
// order rotation is adequate for the few degrees of head tilt in walkPose.
export const poseDetail = `
#include <morphnormal_vertex>
vec3 relief=headFinish.xyz*(1./112.);
objectNormal+=relief+cross(cross(normal,objectNormal),relief);
`;
