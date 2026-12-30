import type { BufferGeometry } from "three";
import { shoreSide, type CoastEdge } from "./tide.ts";
import type { Located } from "./spans.ts";

type Deck = (t: number) => number;
type Coast = Map<number, CoastEdge[]>;
type Source = {
  coast?: Coast;
  under?: Set<number>;
  checked?: Set<number>;
  wet?: Set<number>;
  pending?: Set<() => void>;
};
const byRoad = new WeakMap<Deck, Source>();
function source(deck: Deck) {
  let s = byRoad.get(deck);
  if (!s) byRoad.set(deck, (s = {}));
  return s;
}

const stride = 65536;
export const seaCell = (x: number, z: number) =>
  Math.floor(x * 4) * stride + Math.floor(z * 4);

// The local terrain cut must stop near the shoreline. A distant
// sea-level cell beneath a surveyed bridge can still be water. Test
// its entire half-diagonal plus the six metre land guard against the
// directed coast *without* extending the physical terrain field.
function join(s: Source) {
  if (!s.coast || !s.under) return;
  const checked = (s.checked ??= new Set());
  const prior = s.wet?.size ?? 0;
  let a = 0,
    b = 0,
    reach = 0,
    sea = false;
  for (const id of s.under) {
    if (checked.has(id)) continue;
    checked.add(id);
    // Z stays within the signed lower 16 bits in the scene frame.
    const i = Math.round(id / stride),
      x = (i + 0.5) / 4,
      z = (id - i * stride + 0.5) / 4;
    // Reuse a proven coast-free disk along long crossings. A cell
    // must fit entirely within that disk to use its centre's side.
    if ((x - a) ** 2 + (z - b) ** 2 >= reach * reach) {
      let d = Infinity;
      sea = false;
      for (const group of s.coast.values())
        for (const e of group) {
          const u = x - e.x,
            v = z - e.z;
          const t = Math.max(0, Math.min(1, (u * e.u + v * e.v) / e.len));
          const q = (u - t * e.u) ** 2 + (v - t * e.v) ** 2;
          if (q >= d) continue;
          d = q;
          sea = shoreSide(e, u, v) > 0;
        }
      a = x;
      b = z;
      // 0.28 * 69 m exceeds half the diagonal of a 17.25 m square
      // plus the shore guard. Never touch a cell that meets land.
      reach = Math.max(0, Math.sqrt(d) - 0.28);
    }
    if (sea && reach) (s.wet ??= new Set()).add(id);
  }
  if (s.pending && s.wet && s.wet.size > prior)
    for (const update of s.pending) update();
}

export function shoreCells(deck: Deck, coast: Coast) {
  const s = source(deck);
  s.coast = coast;
  join(s);
}

export function bridgeCells(g: BufferGeometry, marks: Map<number, Located>) {
  const s = source(g.userData.deck);
  const cells = (s.under ??= new Set());
  const p = g.attributes.position;
  const prior = cells.size;
  for (const [j, site] of marks) {
    if (
      site.span.bearings &&
      (site.m < site.span.bearings[0] || site.m > site.span.bearings[1])
    )
      continue;
    const k = 2 * j;
    if (p.getY(k) * 69 < 2.5) continue;
    const id = seaCell(
      (p.getX(k) + p.getX(k + 1)) * 0.5,
      (p.getZ(k) + p.getZ(k + 1)) * 0.5,
    );
    // Cover a map stroke including its filtered outline. The source
    // bridge way is narrower than this 17.25 m halo on either side.
    for (let u = -1; u <= 1; u++)
      for (let v = -1; v <= 1; v++) cells.add(id + u * stride + v);
  }
  if (prior !== cells.size) join(s);
}

export const offshore = (deck: Deck) => byRoad.get(deck)?.wet;
export function lateBridge(deck: Deck, update: () => void) {
  const listeners = (source(deck).pending ??= new Set());
  listeners.add(update);
  return () => listeners.delete(update);
}
