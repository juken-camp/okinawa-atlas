import * as T from "three";
import { preparing } from "./drive-assets.ts";

const pool = new Map<string, T.DataArrayTexture>();

// Split the four swatches once on the device. The hardware can then
// filter each slice independently, including its edges, mipmaps and the
// highly anisotropic footprint of a pedestrian looking down a field.
// Y is flipped per slice to keep the artist's original bottom-left origin.
export function sliceOffsets(side: number) {
  if (!Number.isInteger(side) || side < 1 || side > 1024)
    throw Error("地表の画像サイズに誤りがあります");
  return [
    [0, side],
    [side, side],
    [0, 0],
    [side, 0],
  ] as const;
}

export function terrainSwatches(
  path: string,
  fallback: number,
  refresh: () => void,
  colour = false,
) {
  const map = pool.get(path);
  if (map) return map;
  const rgba = [fallback >> 16, (fallback >> 8) & 255, fallback & 255, 255];
  const tex = new T.DataArrayTexture(
    new Uint8Array([...rgba, ...rgba, ...rgba, ...rgba]),
    1,
    1,
    4,
  );
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.magFilter = T.LinearFilter;
  tex.minFilter = T.LinearMipmapLinearFilter;
  tex.anisotropy = 4;
  tex.generateMipmaps = true;
  if (colour) tex.colorSpace = T.SRGBColorSpace;
  tex.needsUpdate = true;
  pool.set(path, tex);
  const image = new Image();
  image.src = "./" + path;
  preparing(
    image
      .decode()
      .then(() => {
        if (image.naturalHeight !== image.naturalWidth) return;
        const size = image.naturalWidth / 2;
        const cells = sliceOffsets(size);
        const page = document.createElement("canvas");
        page.width = size;
        page.height = size * 4;
        const ctx = page.getContext("2d");
        if (!ctx) return;
        ctx.scale(1, -1);
        cells.forEach(([x, y], i) =>
          ctx.drawImage(
            image,
            x,
            y,
            size,
            size,
            0,
            -size * (i + 1),
            size,
            size,
          ),
        );
        const data = ctx.getImageData(0, 0, page.width, page.height).data;
        page.width = page.height = 1;
        tex.dispose();
        tex.image = {
          data: new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
          width: size,
          height: size,
          depth: 4,
        };
        tex.needsUpdate = true;
      })
      .catch(() => {}),
  ).then(refresh);
  return tex;
}

export const soilSwatches = (refresh: () => void) =>
  terrainSwatches("street/soil.webp", 0x817d6a, refresh, true);
