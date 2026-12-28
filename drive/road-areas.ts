import pages from "./tran.json" with { type: "json" };
import { packed } from "../locality.ts";
import { preparing } from "./drive-assets";

// PLATEAU tran:Road, including interior rings. Coordinates in decimetres.
// Only the paved envelope is known. Lines, drainage and kerbs are inferred.
export type Area = [number, number, number, number, number[][]];

// The ground mask and the travelled road use the same nearby polygons.
// Share the in-flight request, decode once, and drop unsuccessful responses.
const pagesNear = new Map<string, Promise<Area[]>>();
function read(id: string) {
  const old = pagesNear.get(id);
  if (old) pagesNear.delete(id);
  const page =
    old ??
    packed<Area[]>("tran/" + id)
      .then((areas) => {
        if (
          !Array.isArray(areas) ||
          areas.some(
            (a) =>
              !Array.isArray(a) ||
              a.length !== 5 ||
              !a.slice(0, 4).every(Number.isSafeInteger) ||
              a[0] > a[2] ||
              a[1] > a[3] ||
              a[2] - a[0] > 25000 ||
              a[3] - a[1] > 25000 ||
              !Array.isArray(a[4]) ||
              !a[4].length ||
              a[4].some(
                (r) =>
                  !Array.isArray(r) ||
                  r.length < 6 ||
                  r.length % 2 ||
                  !r.every(Number.isSafeInteger),
              ),
          )
        )
          throw Error(id);
        return areas;
      })
      .catch((): Area[] => {
        if (pagesNear.get(id) === page) pagesNear.delete(id);
        return [];
      });
  pagesNear.set(id, page);
  while (pagesNear.size > 6) pagesNear.delete(pagesNear.keys().next().value!);
  return page;
}
export function roadSurvey(refresh: () => void) {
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
      near = [];
      if (ids.length)
        preparing(Promise.all(ids.map(read))).then((result) => {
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
