import * as T from "three";

// The map has one renderer. Track only the scene being prepared. A stalled
// request must never leave the driver trapped behind a loading screen.
const pending = new Set<Promise<unknown>>();
let revision = 0;
export const assetRevision = () => revision;
export function preparing<T>(job: Promise<T>) {
  pending.add(job);
  const clear = () => {
    if (pending.delete(job)) revision++;
  };
  job.then(clear, clear);
  return job;
}
export const assetsPending = () => pending.size > 0;

const textures = new Map<string, T.Texture>();
export function streetImage(
  path: string,
  fallback: string,
  redraw: () => void,
  color = true,
) {
  const cached = textures.get(path);
  if (cached) return cached;
  // Valid pixels even if the server times out. Never sample an empty WebGL texture.
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 8;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = fallback;
  ctx.fillRect(0, 0, 8, 8);
  const map = new T.CanvasTexture(canvas);
  if (color) map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  textures.set(path, map);
  const img = new Image();
  img.src = "./" + path;
  preparing(
    img
      .decode()
      .then(() => {
        // A stalled image may have already allocated an 8 x 8 fallback.
        // Reallocate immutable WebGL storage before uploading the real size.
        map.dispose();
        map.image = img;
        map.needsUpdate = true;
      })
      .catch(() => {
        /* Retain the local swatch for offline use. */
      }),
  ).then(redraw);
  return map;
}
export function dashboard(redraw: () => void) {
  const img = new Image();
  img.src = "./dash.webp";
  preparing(img.decode().catch(() => {})).then(redraw);
}
