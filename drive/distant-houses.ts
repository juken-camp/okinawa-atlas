import {shelter} from "./open-sided.ts";
import { regionalHeight } from "./settlements.ts";
import * as T from "three";
import { distantView } from "./distant-view.ts";
type Height = (x: number, z: number) => number;
export type Neighbours = {
  revision: number;
  rows: (x: number, z: number) => number[][] | undefined;
};

// Reuse whole survey footprints that are already in memory beyond the
// detailed 3×3 cells. No synthetic towers or new tile requests. Above ~300 m
// the viewer can distinguish the skyline better than individual balconies.
export function settlement(
  a: number,
  b: number,
  data: Neighbours,
  height: Height,
  budget: number,
) {
  const x = Math.floor(a / 4),
    z = Math.floor(b / 4);
  const candidates: {
    ring: number[];
    left: number;
    top: number;
    key: number;
  }[] = [];
  for (let i = x - 3; i <= x + 3; i++)
    for (let j = z - 3; j <= z + 3; j++) {
      if (Math.abs(i - x) <= 1 && Math.abs(j - z) <= 1) continue;
      const rows = data.rows(i, j);
      if (!rows?.length) continue;
      const left = Math.floor(i / 32) * 128,
        top = Math.floor(j / 32) * 128;
      for (const r of rows) {
        const metres = regionalHeight(r);
        if (metres < 3 || r.length < 7 || r.length > 191 || shelter(r)) continue;
        const d2 = (left + r[1] / 128 - a) ** 2 + (top + r[2] / 128 - b) ** 2;
        if (d2 > 13 * 13 || metres * metres < d2 * 0.18) continue;
        candidates.push({ ring: r, left, top, key: d2 / (6 + metres * metres) });
      }
    }
  const pos: number[] = [],
    colors: number[] = [];
  const col = new T.Color();
  const ends: number[] = [];
  const emit = (v: T.Vector2, h: number) => {
    pos.push(v.x, h, v.y);
    colors.push(col.r, col.g, col.b);
  };
  let count = 0;
  for (const { ring: r, left, top } of candidates.sort(
    (u, v) => u.key - v.key,
  )) {
    if (count >= budget) break;
    const ring: T.Vector2[] = [];
    for (let k = 1; k < r.length; k += 2)
      ring.push(new T.Vector2(left + r[k] / 128, top + r[k + 1] / 128));
    const y = height(ring[0].x, ring[0].y);
    const cap = y + Math.min(120, regionalHeight(r)) / 69;
    const seed = ((r[1] * 7349) ^ (r[2] * 10541)) >>> 0;
    col.set([0xc0b8a7, 0xb6ad9e, 0x9e9f9a, 0xa4a098][seed % 4]);
    const roof = T.ShapeUtils.triangulateShape(ring, []);
    if (!roof.length) continue;
    for (const tri of roof) for (const k of tri) emit(ring[k], cap);
    const base = [0xcec9be, 0xadafae, 0xe3dcca, 0xc2b7a7, 0xaba398, 0x9aa8b3][
      (seed >>> 3) % 6
    ];
    for (let k = 0; k < ring.length; k++) {
      const v = ring[k],
        w = ring[(k + 1) % ring.length];
      if (v.distanceToSquared(w) < 1e-8) continue;
      const bottom = Math.min(y, height(v.x, v.y), height(w.x, w.y)) - 0.055;
      col.set(base);
      emit(v, bottom);
      emit(v, cap);
      emit(w, cap);
      emit(v, bottom);
      emit(w, cap);
      emit(w, bottom);
    }
    ends.push(pos.length / 3);
    count++;
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  geometry.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  const Index = pos.length / 3 > 65535 ? Uint32Array : Uint16Array;
  const indices = new Index(pos.length / 3);
  for (let k = 0; k < indices.length; k++) indices[k] = k;
  geometry.setIndex(new T.BufferAttribute(indices, 1));
  const view = distantView(geometry);
  view.rebuild(indices.length, ends);
  return { geometry, count, select: view.select };
}
