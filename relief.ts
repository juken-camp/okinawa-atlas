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
        tex.needsUpdate = true;
        refresh();
      }
    });
  return {
    tex,
    dispose() {
      alive = false;
      tex.dispose();
    },
  };
}
