// A nibble per original vertex, in the same order as walkers.bin. Tie the
// sidecar to the complete export and its contents, not just the vertex count.
export function actorChecksum(body: ArrayBuffer, values: Uint8Array) {
  let sum = 0x811c9dc5;
  for (const a of [new Uint8Array(body), values])
    for (let i = 0; i < a.length; i++) sum = Math.imul(sum ^ a[i], 0x01000193);
  return sum >>> 0;
}

export function readActorShade(body: ArrayBuffer, data?: ArrayBuffer) {
  if (!data || data.byteLength < 16 || data.byteLength > 16384) return [];
  const head = new DataView(data);
  if (
    head.getUint32(0, true) !== 0x314f414d || // MAO1
    head.getUint32(4, true) !== actorChecksum(body, new Uint8Array(data, 8))
  )
    return [];
  const parts: Uint8Array[] = [];
  let offset = 16;
  for (let style = 0; style < 4; style++) {
    const n = head.getUint16(8 + 2 * style, true);
    if (!n || offset + Math.ceil(n / 2) > data.byteLength) return [];
    const shade = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const byte = head.getUint8(offset + (i >> 1));
      shade[i] = (byte >> ((i & 1) * 4)) & 15;
    }
    parts.push(shade);
    offset += Math.ceil(n / 2);
  }
  return offset === data.byteLength ? parts : [];
}

// Skin, clothes, hair, shoes, eyes, brows and lashes. Keep the original
// cloth finish while allowing a broader highlight on skin than on hair.
const roughnessScale = [214, 255, 210, 222, 155, 247, 247];

// Keep at least 41% of the bounced light even deep under a collar.
// The roughness channel must not change when the light record arrives.
export function putActorShade(surface: Uint8Array, shade?: Uint8Array) {
  if (!shade || shade.length * 2 !== surface.length) return false;
  for (let i = 0; i < shade.length; i++) surface[2 * i] = shade[i] * 10;
  return true;
}

export function actorSurface(tags: Uint8Array, shade?: Uint8Array) {
  const surface = new Uint8Array(2 * tags.length);
  for (let i = 0; i < tags.length; i++)
    surface[2 * i + 1] = roughnessScale[tags[i]] ?? 255;
  putActorShade(surface, shade);
  return surface;
}
