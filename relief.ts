import * as T from "three";
import ortho from "./ortho.json";
import { preparing } from "./drive-assets";

const available = new Set(ortho);
// Local GSI tiles only. A city cell spans four z14 tiles per axis.
// Use the alpha channel for coverage. No guessed imagery across missing tiles.
export function landColour(x: number, z: number, refresh: () => void) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1024;
  const ctx = canvas.getContext("2d")!;
  const tex = new T.CanvasTexture(canvas);
  tex.colorSpace = T.SRGBColorSpace;
  const maskKey = x / 128 + ":" + z / 128;
  let alive = true;
  const work: Promise<void>[] = [];
  for (let i = 0; i < 4; i++)
    for (let j = 0; j < 4; j++) {
      const key = "14/" + (x / 32 + 14016 + i) + "/" + (z / 32 + 6944 + j);
      if (!available.has(key)) continue;
      const photo = new Image();
      photo.src = "./ortho/" + key + ".jpg";
      work.push(
        photo.decode().then(() => {
          if (alive) ctx.drawImage(photo, i * 256, j * 256, 256, 256);
        }),
      );
    }
  if (work.length)
    preparing(Promise.allSettled(work)).then(() => {
      if (alive) {
        classify(ctx, maskKey);
        tex.needsUpdate = true;
        refresh();
      }
    });
  return {
    tex,
    dispose() {
      masks.delete(maskKey);
      alive = false;
      tex.dispose();
    },
  };
}

// A single z14 pixel covers roughly 8.6 m. Treat greenness as a land-cover
// hint, not an inventory of individual trees. Unknown photographs yield zero.
const masks = new Map<string, Uint8Array>();
export let landRevision = 0;
export function vegetationAt(x: number, z: number) {
  const i = Math.floor(x / 128),
    j = Math.floor(z / 128);
  return (
    masks.get(i + ":" + j)?.[
      Math.floor((x - i * 128) * 8) + 1024 * Math.floor((z - j * 128) * 8)
    ] ?? 0
  );
}
function classify(ctx: CanvasRenderingContext2D, key: string) {
  const pixels = ctx.getImageData(0, 0, 1024, 1024).data;
  const cover = new Uint8Array(1024 * 1024);
  for (let k = 0; k < cover.length; k++) {
    const i = k * 4,
      r = pixels[i],
      g = pixels[i + 1],
      b = pixels[i + 2];
    if (pixels[i + 3] && g > 42 && g > r + 4 && g > b + 7 && g < 180)
      cover[k] = g < 123 ? 2 : 1;
  }
  masks.set(key, cover);
  landRevision++;
}
