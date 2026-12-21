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

// Local z17 photography, independent of the user's optional remote map layer.
// One shared 3 × 3 atlas follows the traveller. Keep the previous atlas
// georeferenced until the replacement is ready, including during rapid seeks.
export const streetPhoto = {
  detailPhoto: { value: null as T.CanvasTexture | null },
  photoOrigin: { value: new T.Vector2() },
};
let current = "",
  coverage = 0;
let cached = new Map<string, Promise<HTMLImageElement>>();
export function updateStreetPhoto(
  x: number,
  z: number,
  active: boolean,
  redraw: () => void,
) {
  if (!active) {
    if (current) {
      current = "";
      coverage = 0;
      cached.clear();
      streetPhoto.detailPhoto.value?.dispose();
      streetPhoto.detailPhoto.value = null;
    }
    return 0;
  }
  const i = Math.floor(x / 4) - 1,
    j = Math.floor(z / 4) - 1;
  const key = i + ":" + j;
  if (current === key) return coverage;
  current = key;
  const next = new Map<string, Promise<HTMLImageElement>>();
  const work: Promise<{ img: HTMLImageElement; u: number; v: number }>[] = [];
  for (let u = 0; u < 3; u++)
    for (let v = 0; v < 3; v++) {
      const name = "17/" + (112128 + i + u) + "/" + (55552 + j + v);
      if (!available.has(name)) continue;
      let item = cached.get(name);
      if (!item) {
        const img = new Image();
        img.src = "./ortho/" + name + ".jpg";
        item = img.decode().then(() => img);
      }
      next.set(name, item);
      work.push(item.then((img) => ({ img, u, v })));
    }
  cached = next;
  preparing(Promise.allSettled(work)).then((result) => {
    if (current !== key || cached !== next) return;
    const loaded = result.filter((r) => r.status === "fulfilled");
    coverage = loaded.length;
    if (!coverage) {
      streetPhoto.detailPhoto.value?.dispose();
      streetPhoto.detailPhoto.value = null;
    } else {
      if (!streetPhoto.detailPhoto.value) {
        const c = document.createElement("canvas");
        c.width = c.height = 768;
        const t = new T.CanvasTexture(c);
        t.flipY = false;
        t.colorSpace = T.SRGBColorSpace;
        streetPhoto.detailPhoto.value = t;
      }
      const tex = streetPhoto.detailPhoto.value;
      const ctx = (tex.image as HTMLCanvasElement).getContext("2d")!;
      ctx.clearRect(0, 0, 768, 768);
      for (const {
        value: { img, u, v },
      } of loaded)
        ctx.drawImage(img, u * 256, v * 256, 256, 256);
      streetPhoto.photoOrigin.value.set(i * 4, j * 4);
      tex.needsUpdate = true;
    }
    redraw();
  });
  return coverage;
}
