import type { BufferGeometry } from "three";
import { BRIDGE } from "../street-profile.ts";
import type { Link } from "./network.ts";
import { shoreDistance, setShoreSupport } from "./foreshore.ts";
import type { Details } from "./details.ts";
import type { Station } from "./openings.ts";

type Row = { s: Station; side: number; y: number; outer: number; back: number };
export type ShoreBanks = Row[][];
export type ShoreSupport = (
  e: Link,
  x: number,
  z: number,
  margin: number,
) => boolean;

// A finished bank backs the outer five metres of the pavement. Release
// only the seaward part, leaving the centre and adjacent roads alone.
// Use actual strips with two ends, never a lone eligible sample.
function supported(banks: ShoreBanks): ShoreSupport {
  const byRoad = new Map<Link, Row[]>();
  for (const run of banks)
    for (const row of run) {
      // Keep a full grid diagonal plus the last sample interval at each
      // cap. A branch can continue beyond the active route on raw soil.
      if (row.s.m - run[0].s.m < 7 || run[run.length - 1].s.m - row.s.m < 7)
        continue;
      const e = row.s.link;
      if (!e) continue;
      const local = byRoad.get(e);
      if (local) local.push(row);
      else byRoad.set(e, [row]);
    }
  return (e, x, z, margin) => {
    function covers(q: Link) {
      const rows = byRoad.get(q);
      if (!rows) return false;
      for (const { s, side, outer } of rows) {
        const a = (x - s.x) * 69,
          b = (z - s.z) * 69;
        if (
          Math.abs(a * s.dx + b * s.dz) < 2 &&
          side * (a * s.nx + b * s.nz) > outer - 3.9
        )
          return true;
      }
      return false;
    }
    if (covers(e)) return true;
    const live = byRoad.has(e);
    // At the far end of a way a round search radius extends behind
    // the actual asphalt. For a connecting side road keep its entire
    // mouth and kerb, even where the through bank already joins it.
    if (!live && margin <= 1.5) return false;
    const end = live ? 0 : e.width * 0.5;
    const m = ((x - e.a.x) * e.dx + (z - e.a.z) * e.dz) * 69;
    const node = m < -end ? e.a : m > e.metres + end ? e.b : undefined;
    return !!node?.links.some(covers);
  };
}

// Compute before buildBranches recuts any existing terrain. The same
// strips then generate the visible taper without another shore lookup.
export function shoreBanks(g: BufferGeometry, rows: Station[], at: number) {
  const banks: ShoreBanks = [];
  const distance = shoreDistance(g.userData.deck);
  if (!distance) return banks;
  const { under } = g.userData;
  for (const side of [-1, 1]) {
    let run: Row[] = [];
    function finish() {
      if (run.length >= 2) banks.push(run);
      run = [];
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
      const y = g.attributes.position.getY(s.index * 2) * 69;
      if (
        back > 14.5 ||
        // Allow the shore to cross one terrain cell of the shoulder
        // only where the centreline itself is safely inland.
        back < -3.45 ||
        y < 0.1 ||
        -distance(s.x, s.z) < (back < -2.5 ? 0.85 : back + 0.85)
      ) {
        finish();
        continue;
      }
      run.push({ s, side, y, outer, back });
    }
    finish();
  }
  if (banks.length) setShoreSupport(g.userData.deck, supported(banks));
  return banks;
}

// The waterline can be just one or two terrain cells from the shoulder.
// Carry the existing edge on a tapered fill below the live road.
export function shoreFill(b: Details, banks: ShoreBanks) {
  let segments = 0;
  for (const run of banks) {
    let last = -1;
    for (const { s, side, y, outer, back } of run) {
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
      b.shores.push(row, s.m, outer - inboard + toe * 0.5);
      if (last >= 0) {
        b.strip(last, row, 8);
        segments++;
      } else b.cap(row, 8);
      last = row;
    }
    b.cap(last, 8);
  }
  return segments;
}
