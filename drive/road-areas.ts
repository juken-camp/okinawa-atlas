import pages from "./tran.json";
import { packed } from "../locality.ts";
import { preparing } from "./drive-assets";

// PLATEAU tran:Road, including interior rings. Coordinates in decimetres.
// Only the paved envelope is known. Lines, drainage and kerbs are inferred.
export type Area = [number, number, number, number, number[][]];
export function roadSurvey(refresh: () => void) {
  const cache = new Map<string, Promise<Area[]>>();
  let active = "",
    near: Area[] = [];
  return (x: number, z: number) => {
    const ids: string[] = [];
    for (
      let u = Math.floor((x - 180) / 2208);
      u <= Math.floor((x + 180) / 2208);
      u++
    )
      for (
        let v = Math.floor((z - 180) / 2208);
        v <= Math.floor((z + 180) / 2208);
        v++
      ) {
        const id = 14016 + u + "-" + (6944 + v);
        if (pages.includes(id)) ids.push(id);
      }
    const key = ids.join();
    if (key !== active) {
      active = key;
      for (const id of cache.keys()) if (!ids.includes(id)) cache.delete(id);
      if (!ids.length) near = [];
      else
        preparing(
          Promise.all(
            ids.map((id) => {
              if (!cache.has(id))
                cache.set(
                  id,
                  packed<Area[]>("tran/" + id).catch(() => []),
                );
              return cache.get(id)!;
            }),
          ),
        ).then((result) => {
          if (key === active) {
            near = result.flat();
            refresh();
          }
        });
    }
    return near;
  };
}

export function drawSurvey(
  ctx: CanvasRenderingContext2D,
  areas: Area[],
  ox: number,
  oz: number,
) {
  let n = 0;
  ctx.fillStyle = "#ff0";
  for (const [a, b, c, d, rings] of areas) {
    if (
      a > (ox + 90) * 10 ||
      c < (ox - 90) * 10 ||
      b > (oz + 90) * 10 ||
      d < (oz - 90) * 10
    )
      continue;
    ctx.beginPath();
    for (const ring of rings) {
      ctx.moveTo(ring[0] / 10 - ox, ring[1] / 10 - oz);
      for (let i = 2; i < ring.length; i += 2)
        ctx.lineTo(ring[i] / 10 - ox, ring[i + 1] / 10 - oz);
      ctx.closePath();
    }
    ctx.fill("evenodd");
    n++;
  }
  return n;
}
