import { plotHabitat } from "./plots";
import * as T from "three";
import {
  coverCell,
  coverKey,
  coverPixels,
  coverSize,
  habitat,
  photoCover,
} from "./cover";
import ortho from "../ortho.json";
import colour from "./ground-colour.json";
import { preparing } from "./drive-assets";

const available = new Set(ortho);
const zones: Record<string, number> = colour;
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
  const surface = { value: null as T.DataTexture | null };
  const mask: Field = {};
  masks.set(maskKey, mask);
  const key = coverKey(x / 128, z / 128);
  preparing(
    (async () => {
      const file = await fetch("./land/" + key + ".bin");
      if (!file.ok || !file.body || !alive) return;
      const raw = new Uint8Array(
        await new Response(
          file.body.pipeThrough(new DecompressionStream("gzip")),
        ).arrayBuffer(),
      );
      if (!alive) return;
      const layer = new T.DataTexture(
        coverPixels(raw),
        coverSize,
        coverSize,
        T.RGBAFormat,
        T.UnsignedShort4444Type,
      );
      layer.generateMipmaps = true;
      layer.magFilter = T.LinearFilter;
      layer.minFilter = T.LinearMipmapLinearFilter;
      layer.needsUpdate = true;
      surface.value = layer;
      mask.world = raw;
      landRevision++;
      refresh();
    })().catch(() => {
      /* Continue with OSM and local GSI imagery. */
    }),
  );
  // A single local WebP for the district replaces up to 16 individual
  // z14 requests. WorldCover and fine z17 stay independent.
  const fill = (source: "region" | "local") => {
    if (!alive) return;
    mask.coarse = photoCover(ctx.getImageData(0, 0, 1024, 1024).data);
    mask.source = source;
    landRevision++;
    tex.needsUpdate = true;
    refresh();
  };
  const photos = async () => {
    if (zones[key]) {
      const atlas = new Image();
      atlas.src = "./ground-colour/" + key + ".webp";
      try {
        await atlas.decode();
        if (!alive) return;
        if (atlas.naturalWidth === 1024 && atlas.naturalHeight === 1024) {
          ctx.drawImage(atlas, 0, 0);
          fill("region");
          return;
        }
      } catch {
        /* An offline or incomplete install can still have map tiles. */
      }
    }
    if (!alive) return;
    const work: Promise<void>[] = [];
    for (let i = 0; i < 4; i++)
      for (let j = 0; j < 4; j++) {
        const tile = "14/" + (x / 32 + 14016 + i) + "/" + (z / 32 + 6944 + j);
        if (!available.has(tile)) continue;
        const photo = new Image();
        photo.src = "./ortho/" + tile + ".jpg";
        work.push(
          photo.decode().then(() => {
            if (alive) ctx.drawImage(photo, i * 256, j * 256, 256, 256);
          }),
        );
      }
    if (
      work.length &&
      (await Promise.allSettled(work)).some((r) => r.status === "fulfilled")
    )
      fill("local");
  };
  preparing(photos());
  return {
    tex,
    surface,
    dispose() {
      if (masks.get(maskKey) === mask) masks.delete(maskKey);
      surface.value?.dispose();
      alive = false;
      tex.dispose();
    },
  };
}

// Resolve hierarchy locally, including negative map coordinates on other islands.
type Field = {
  source?: "region" | "local";
  coarse?: Uint8Array;
  world?: Uint8Array;
};
const masks = new Map<string, Field>();
let localGreen: Uint8Array | undefined;
export let landRevision = 0;
const fieldAt = (x: number, z: number) =>
  masks.get(Math.floor(x / 128) + ":" + Math.floor(z / 128));
// A decoded district alone doesn't imply coverage at the camera: some
// shore and inter-island districts have only one observed subtile.
export function colourAt(x: number, z: number) {
  const field = fieldAt(x, z);
  return field?.source && field.coarse?.[coverCell(x, z)] !== 255
    ? field.source
    : "none";
}
export function coverAt(x: number, z: number) {
  return fieldAt(x, z)?.world?.[coverCell(x, z)] ?? 0;
}
export function photoAt(x: number, z: number) {
  const u = Math.floor((x - streetPhoto.photoOrigin.value.x) * 64);
  const v = Math.floor((z - streetPhoto.photoOrigin.value.y) * 64);
  return localGreen && u >= 0 && v >= 0 && u < 768 && v < 768
    ? localGreen[u + v * 768]
    : 255;
}
export function vegetationAt(x: number, z: number, plot = 0) {
  const field = fieldAt(x, z),
    index = coverCell(x, z);
  const key = field?.world?.[index] ?? 0,
    coarse = field?.coarse?.[index] ?? 255;
  const detail = photoAt(x, z);
  return plotHabitat(
    plot,
    habitat(key, coarse === 255 ? 0 : coarse, detail === 255 ? -1 : detail),
    key === 80,
    detail,
  );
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
      localGreen = undefined;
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
      localGreen = undefined;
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
      localGreen = photoCover(ctx.getImageData(0, 0, 768, 768).data, 768);
      streetPhoto.photoOrigin.value.set(i * 4, j * 4);
      tex.needsUpdate = true;
    }
    landRevision++;
    redraw();
  });
  return coverage;
}
