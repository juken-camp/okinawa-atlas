import { shorePaint } from "./shore-paint.ts";
import type { BufferAttribute, PlaneGeometry } from "three";
type Focus = { x: number; z: number };
type Deck = (t: number) => number;
const active = new WeakMap<Deck, Set<(eye: Focus) => void>>();

// CPU order and GPU upload ranges are independent. A crop may
// leave a full re-upload pending for another camera, even when
// only the suffix of the original index has actually moved.
const reordered = new WeakMap<
  BufferAttribute,
  { start: number; version: number }
>();
export function orderStart(index: BufferAttribute) {
  const last = reordered.get(index);
  return last?.version === index.version ? last.start : 0;
}

// A terrain tile shares the transparent street material. It does not write
// depth while driving. Along any eye ray both grid coordinates move
// monotonically away from the eye. Visit each half of each axis from its
// outside edge inward. This also works looking behind or across the road.
function splitAxis(axis: number[], center: number) {
  const far: number[] = [];
  let a = 0,
    b = axis.length - 1;
  // The street tile is replaced when the camera leaves a two-unit square.
  // Keep a margin for the lateral eye offset and lag at a crest.
  while (a < b && axis[a + 1] <= center - 1.35) far.push(a++);
  while (a < b && axis[b - 1] >= center + 1.35) far.push(--b);
  const near: number[] = new Array(b - a);
  let previous = -1;
  return {
    far,
    near,
    move(x: number) {
      let i = a;
      while (i < b && axis[i + 1] <= x) i++;
      if (i === previous) return false;
      previous = i;
      for (let k = a; k < i; k++) near[k - a] = k;
      for (let k = i; k < b; k++) near[k - a] = b - 1 - (k - i);
      return true;
    },
  };
}

export function terrainOrder(
  g: PlaneGeometry,
  xs: number[],
  zs: number[],
  left: number,
  top: number,
  cx: number,
  cz: number,
  deck: Deck,
  first: Focus,
  splits?: ReadonlyMap<number, readonly number[]>,
) {
  shorePaint(g, deck, left, top, cx, cz);
  const x = splitAxis(xs, cx - left),
    z = splitAxis(zs, cz - top);
  const width = xs.length,
    index = g.index!,
    data = index.array;
  // A narrow shoreline may touch a few hundred cells of a sixty
  // thousand cell grid. Reject the ordinary cells with one byte before
  // looking up a split, including when the camera changes direction.
  const irregular = splits && new Uint8Array(width * zs.length);
  if (irregular && splits) for (const k of splits.keys()) irregular[k] = 1;
  function fill(cols: number[], rows: number[], k: number) {
    for (let j = 0; j < rows.length; j++) {
      const n = rows[j] * width;
      for (let i = 0; i < cols.length; i++) {
        const a = n + cols[i];
        const patch = irregular?.[a] && splits?.get(a);
        if (patch) {
          for (let s = 0; s < patch.length; s++) data[k++] = patch[s];
          continue;
        }
        // Preserve the original diagonal, orientation and vertex IDs.
        data[k++] = a;
        data[k++] = a + width;
        data[k++] = a + 1;
        data[k++] = a + width;
        data[k++] = a + width + 1;
        data[k++] = a + 1;
      }
    }
    return k;
  }
  // A ray leaving the central rectangle can only enter a side region
  // and then a corner. The four corners never have to be uploaded again.
  const fixed = fill(x.far, z.far, 0);
  if (fixed === index.count) return;
  const change = { start: fixed, version: -1 };
  reordered.set(index, change);
  function order({ x: u, z: v }: Focus) {
    const dx = x.move(u - left),
      dz = z.move(v - top);
    if (!dx && !dz) return;
    const i = fill(x.near, z.far, fixed);
    const j = fill(x.far, z.near, i);
    fill(x.near, z.near, j);
    if (index.updateRanges[0]?.start !== 0) {
      index.clearUpdateRanges();
      index.addUpdateRange(fixed, index.count - fixed);
    }
    index.needsUpdate = true;
    change.version = index.version;
  }
  order(first);
  if (!deck) return;
  let lastX = first.x,
    lastZ = first.z;
  function follow(p: Focus) {
    // Skip short movements. Updating the draw order does not invalidate
    // surface normals, the cut profile or any shared street data.
    if (Math.max(Math.abs(p.x - lastX), Math.abs(p.z - lastZ)) < 0.12) return;
    lastX = p.x;
    lastZ = p.z;
    order(p);
  }
  const set = active.get(deck) ?? new Set<(p: Focus) => void>();
  set.add(follow);
  active.set(deck, set);
  g.addEventListener("dispose", () => set.delete(follow));
}

export function focusTerrain(deck: Deck, eye: Focus) {
  const set = active.get(deck);
  if (set) for (const f of set) f(eye);
}
