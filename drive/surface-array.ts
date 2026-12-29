import {
  DataArrayTexture,
  RepeatWrapping,
  LinearFilter,
  LinearMipmapLinearFilter,
} from "three";
import { preparing } from "./drive-assets.ts";

// Three monochrome planes side by side. Two layers per family, four
// channels per texel on the GPU (one spare). No Canvas colour-space
// conversion or premultiplication of data stored in an alpha channel.
const size = 256,
  count = 16;
export function unpackLayer(
  data: Uint8ClampedArray,
  layer: number,
  out: Uint8Array,
) {
  if (
    !Number.isInteger(layer) ||
    layer < 0 ||
    layer >= count ||
    data.length !== size * size * 3 * 4 ||
    out.length !== size * size * count * 4
  )
    throw Error("外装材データの寸法が一致しません");
  let p = layer * size * size * 4;
  for (let j = 0; j < size; j++) {
    let i = j * size * 3 * 4;
    for (let x = 0; x < size; x++, i += 4) {
      out[p++] = data[i];
      out[p++] = data[i + size * 4];
      out[p++] = data[i + size * 8];
      out[p++] = 255;
    }
  }
}

// The fallback object is a complete WebGL array even while images are
// pending. Texture views are shared by every block. The map UI never
// needs these measurements until someone enters the 3D street view.
const empty = new DataArrayTexture(
  new Uint8Array([128, 128, 128, 255]),
  1,
  1,
  1,
);
empty.needsUpdate = true;
export const sheets = {
  surfacePack: { value: empty },
  surfaceReady: { value: 0 },
};
let pending = false;
export function loadSheets(redraw: () => void) {
  if (pending || sheets.surfaceReady.value > 0) return;
  pending = true;
  preparing(decode())
    .then(
      (texture) => {
        sheets.surfacePack.value = texture;
        sheets.surfaceReady.value = 1;
        empty.dispose();
        redraw();
      },
      () => {
        // Keep the original plaster, zinc and shutter shaders available offline.
        sheets.surfaceReady.value = -1;
        redraw();
      },
    )
    .finally(() => {
      pending = false;
    });
}
async function decode() {
  const img = new Image();
  img.src = "./surfaces.webp";
  await img.decode();
  if (img.naturalWidth !== size * 6 || img.naturalHeight !== size * 8)
    throw Error("外装材の画像サイズが不正です");
  const canvas = document.createElement("canvas");
  canvas.width = size * 3;
  canvas.height = size;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw Error("外装材を展開できません");
  const bytes = new Uint8Array(size * size * count * 4);
  for (let layer = 0; layer < count; layer++) {
    ctx.drawImage(
      img,
      (layer % 2) * canvas.width,
      (layer >> 1) * size,
      canvas.width,
      size,
      0,
      0,
      canvas.width,
      size,
    );
    unpackLayer(ctx.getImageData(0, 0, canvas.width, size).data, layer, bytes);
  }
  canvas.width = canvas.height = 0;
  const texture = new DataArrayTexture(bytes, size, size, count);
  texture.name = "Okinawa painted and corrugated surfaces";
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 2;
  texture.needsUpdate = true;
  return texture;
}

export const sheetSampling = /*glsl*/ `
uniform highp sampler2DArray surfacePack;
uniform float surfaceReady;
struct Sheet { float albedo; float oxide; float metal; vec2 slope; float rough; };
Sheet panelAt(float index,vec2 p){
  vec2 dx=dFdx(p);
  vec2 dy=dFdy(p);
  vec3 wash=textureGrad(surfacePack,vec3(p,2.*index),dx,dy).rgb;
  vec3 nr=textureGrad(surfacePack,vec3(p,2.*index+1.),dx,dy).rgb;
  vec2 slope=nr.xy*2.-1.;
  // Length of the projection drops towards zero after mip filtering.
  // Do not normalize the XY pair alone or distant ribs shimmer in motion.
  float z=sqrt(max(.23,1.-dot(slope,slope)));
  return Sheet(clamp(wash.r*2.04,.28,1.61),wash.g,wash.b,slope/z,nr.z);
}
`;
