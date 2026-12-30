import type { Coord } from "./foot";
type Ring = [number, number][];
type District = [string, number[], Ring[]];
let data: District[] = [];
export async function packed<T>(file: string): Promise<T> {
  const response = await fetch("./" + file + ".bin");
  if (!response.ok || !response.body) throw Error(file);
  return new Response(
    response.body.pipeThrough(new DecompressionStream("gzip")),
  ).json();
}
// The street player and the ordinary place index can start together.
// Keep a single fetch and decompression per document. A failed attempt
// must still be retryable, including when the response is truncated.
let districtLoad: Promise<void> | undefined;
export function loadDistricts() {
  return (districtLoad ??= packed<District[]>("districts")
    .then((items) => {
      if (!Array.isArray(items) || !items.length) throw Error("districts");
      data = items;
    })
    .catch((e) => {
      districtLoad = undefined;
      throw e;
    }));
}
function inside(x: number, y: number, ring: Ring) {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [a, b] = ring[i],
      [c, d] = ring[j];
    if (b > y !== d > y && x < ((c - a) * (y - b)) / (d - b) + a) hit = !hit;
  }
  return hit;
}
const cache = new WeakMap<Coord, string>();
export function district(p: Coord) {
  if (!data.length) return "";
  const old = cache.get(p);
  if (old !== undefined) return old;
  const { lon: x, lat: y } = p;
  let result = "";
  for (const [name, [a, b, c, d], rings] of data) {
    if (x < a || x > c || y < b || y > d) continue;
    if (
      inside(x, y, rings[0]) &&
      !rings.slice(1).some((r) => inside(x, y, r))
    ) {
      result = name;
      break;
    }
  }
  cache.set(p, result);
  return result;
}
