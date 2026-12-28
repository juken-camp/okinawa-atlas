import { BRIDGE } from "./street-profile";
import type { Batch } from "./palm";
type V = [number, number, number];
type Deck = {
  x: number;
  z: number;
  dx: number;
  dz: number;
  y: number;
  w: number;
  tags: number;
  under: number;
};

// The neighbourhood caller still reports the number of nearby 2 m
// intervals. The geometry and the obstacles for free exploration now
// share the actual verge offsets in roads/parapets.ts, on road-details.
// Building either again here would put a second rail inside wide paths.
export function bridgeRails(
  _trim: Batch,
  at: (m: number) => Deck,
  station: number,
  length: number,
  _walk: boolean,
  _boundary: (a: V, b: V) => void,
) {
  let spans = 0;
  const start = Math.max(0, Math.floor((station - 155) / 2) * 2);
  const end = Math.min(length, station + 173);
  for (let m = start; m < end; m += 2) {
    const a = at(m);
    if (!(a.tags & BRIDGE) || a.under) continue;
    const b = at(Math.min(m + 2, length));
    if (!b.under && a.dx * b.dx + a.dz * b.dz >= 0.6) spans++;
  }
  return spans;
}
