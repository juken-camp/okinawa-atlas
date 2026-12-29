import type { BufferGeometry } from "three";
import { BRIDGE } from "../street-profile.ts";
import { shoreDistance } from "./foreshore.ts";
import type { Details } from "./details.ts";
import type { Station } from "./openings.ts";

// The waterline can be just one or two terrain cells from the shoulder.
// A height field alone cannot put a flat footway and a flat sea on that
// diagonal. Carry the existing pavement edge on a tapered fill instead.
// Its top stays below the live road. Nothing changes the navigation mesh.
export function shoreFill(
  b: Details,
  g: BufferGeometry,
  rows: Station[],
  at: number,
  height: (s: Station) => number,
) {
  const distance = shoreDistance(g.userData.deck);
  if (!distance) return 0;
  const { under } = g.userData;
  let segments = 0;
  for (const side of [-1, 1]) {
    let last = -1,
      joined = false;
    function finish() {
      if (joined) b.cap(last, 8);
      last = -1;
      joined = false;
    }
    for (const s of rows) {
      if (
        Math.abs(s.m - at) > 245 ||
        s.span ||
        s.bits & BRIDGE ||
        s.link?.detail?.layer ||
        under[s.index]
      ) {
        finish();
        continue;
      }
      const outer = Math.min(
        8.4,
        s.width * 0.5 + (side > 0 ? s.vergeL : s.vergeR),
      );
      const nx = (s.nx * side) / 69,
        nz = (s.nz * side) / 69;
      const back = -distance(s.x + nx * outer, s.z + nz * outer);
      const y = height(s);
      if (
        back > 14.5 ||
        back < -2.5 ||
        y < 0.1 ||
        -distance(s.x, s.z) < back + 0.85
      ) {
        finish();
        continue;
      }
      const drop = Math.max(0.82, y + 0.27);
      const toe = Math.max(0.5, Math.min(4.8, back - 0.6, drop * 0.91));
      const inboard = Math.max(0.12, outer - 5);
      const row = b.row(s, y, [
        [side * (outer + toe), -drop, 0x565447],
        [side * (outer + 0.56 * toe), -0.36 * drop, 0x847e6b],
        [side * (outer + 0.23), -0.27, 0x776f65],
        [side * (outer + 0.08), -0.095, 0x55564d],
        [side * inboard, -0.095, 0x54524e],
        [side * inboard, -0.26, 0x655f56],
        [side * inboard, -0.36 * drop, 0x655f56],
        [side * inboard, -drop, 0x4e4c44],
      ]);
      b.banks.push(row);
      if (last >= 0) {
        if (!joined) b.cap(last, 8);
        joined = true;
        b.strip(last, row, 8);
        segments++;
      }
      last = row;
    }
    finish();
  }
  return segments;
}
