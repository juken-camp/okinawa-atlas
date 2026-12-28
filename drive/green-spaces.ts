import {
  type Plot,
  paintPlots,
  plotSize,
  plotWidth,
  plotCell,
} from "./plots.ts";

// Closed OSM rings from street-source, at their original 1/512 map unit.
// Kept separate from the survey of plots that controls the road profile.
export type GreenSite = Plot & { id: number };
const scale = 69 / 512;
export function readSpaces(rows: readonly number[][]): GreenSite[] {
  return rows.map(([kind, id, ...ring]) => {
    if (
      !(kind >= 1 && kind <= 5 && Number.isInteger(kind)) ||
      !Number.isSafeInteger(id) ||
      ring.length < 6 ||
      ring.length % 2
    )
      throw Error("緑地の形式が正しくありません");
    let left = Infinity,
      right = -Infinity,
      top = Infinity,
      bottom = -Infinity,
      x = 0,
      z = 0;
    for (let i = 0; i < ring.length; i += 2) {
      x += ring[i];
      z += ring[i + 1];
      if (
        !Number.isInteger(x) ||
        !Number.isInteger(z) ||
        Math.max(Math.abs(x), Math.abs(z)) > 1e7
      )
        throw Error("緑地の座標が正しくありません");
      const u = (ring[i] = x * scale),
        v = (ring[i + 1] = z * scale);
      left = Math.min(left, u);
      right = Math.max(right, u);
      top = Math.min(top, v);
      bottom = Math.max(bottom, v);
    }
    return { kind, id, left, right, top, bottom, rings: [ring], height: 0 };
  });
}

// Open grass and private grounds are not interchangeable. Neither tells
// us there is a tree here. School grounds require extra imagery evidence.
export const PARK = 1,
  CAMPUS = 2;
export const excludedSpace = (use: number) => use >= 3;
export function spaceCoverage() {
  const cells = new Uint8Array(plotSize ** 2);
  let active = 0,
    greens = 0;
  function paint(
    sites: GreenSite[],
    x: number,
    z: number,
    plots: Uint8Array,
    pixels: Uint16Array,
  ) {
    const r = plotWidth / 2;
    const local = sites.filter(
      (s) =>
        s.right >= x - r &&
        s.left <= x + r &&
        s.top <= z + r &&
        s.bottom >= z - r,
    );
    active = local.length;
    greens = 0;
    if (!active) return;
    // A pool, pitch or car park can contain a smaller park perimeter or
    // cross it. Protect these surfaces last, whatever the relative sizes.
    local.sort((a, b) => a.kind - b.kind);
    paintPlots(cells, local, x, z);
    for (const site of local)
      if (site.kind === PARK || site.kind === CAMPUS) greens++;
    if (!greens) return;
    for (let i = 0; i < cells.length; i++) {
      // R+G>1 is an unused combination in plotPixels. This flag lets the
      // surface shader recover low saturation grass *where a photo agrees*.
      if (!plots[i] && cells[i] === PARK) pixels[i] = 0xff00;
    }
  }
  return {
    paint,
    get greens() {
      return greens;
    },
    use: (x: number, z: number) => (active ? plotCell(cells, x, z) : 0),
  };
}
